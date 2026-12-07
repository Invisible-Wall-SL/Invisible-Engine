import {
	infoShotsStale,
	isInfoShotJobActive,
	type InfoShotCaptureStatus,
	type InfoShotJobReason,
	type InfoShotJobResult,
	type InfoShotJobView,
} from '$lib/infoShotCapture';
import type { InfoShotJob } from './db/schema';
import { createHttpDraftPlayer } from './director/draftJobs';
import { newDraftJobRef } from './director/drafts';
import { ENV } from './env';
import {
	activeInfoShotJobProjects,
	claimInfoShotJob,
	expireInfoShotJobs,
	finishInfoShotJob,
	getInfoShotJob,
	insertInfoShotJob,
	latestInfoShotJobRow,
	markInfoShotJobPlaying,
	releaseInfoShotJob,
	retargetInfoShotJob,
	touchInfoShotJob,
	type InfoShotJobHold,
} from './infoShotJobsStore';
import {
	InfoShotPlayRefusal,
	applyInfoShotReport,
	discardInfoShotStaging,
	infoShotBasis,
	planInfoShotSlots,
	startInfoShotPlay,
	type InfoShotReport,
	type InfoShotScope,
	type InfoShotSource,
} from './infoShotPlay';
import { restageInfoShots } from './infoShotsRestage';
import { listInfoShots } from './infoShotsStorage';
import { projectGameType } from './projects';
import { livePointer } from './publishedRuntime';
import { invalidateRuntimeBundle } from './runtimeBundleCache';

/**
 * THE CAPTURE JOB (`docs/design/game-info-pages.md` §8.2): a project's feature pictures taken by
 * one play on the draft player, as a row of `info_shot_jobs`. Both callers go through here — the
 * `/config` button (`/api/game-config/info-shots/capture`) and Publish (§8.3) — and nothing in it
 * reads a request or waits for a play:
 *
 *   requestInfoShotCapture    start one (or answer the one already running)
 *   completeInfoShotCapture   the play's outcome in, from the player's callback or a `/progress` read;
 *                             a Publish capture's pictures then reach the published game
 *   resumeInfoShotCapture     ask the player about a play whose callback has not come
 *   latestInfoShotJob         the project's newest job, expired first when it is too old
 *   infoShotCaptureStatus     that job, whether a capture can run, and whether the pictures are stale
 *   readInfoShotCapture       the status a page polls: the one above, after a resume
 *
 *   queued ──► playing ──► applied | failed
 *      └──────────┴──────► expired            (too old; its staging is deleted)
 *
 * `queued` is the row before the play is handed over (the freeze and the signed `/play` run after
 * the request has answered), `playing` once the player took it. One job per project is active;
 * the table refuses a second. The play itself — the freeze, the slots, the files — is
 * `infoShotPlay.ts`; the statements are `infoShotJobsStore.ts`.
 */

export const INFO_SHOT_CALLBACK_PATH = '/api/game-config/info-shots/capture/callback';
/** A play is 2–11 minutes behind at most one other; past this it is given up on. */
export const INFO_SHOT_JOB_CEILING_MS = 20 * 60_000;
/** A job not handed to the player in this long never will be (its request's process is gone). */
export const INFO_SHOT_QUEUED_CEILING_MS = 5 * 60_000;
/** Between `/progress` reads of one job: late enough that the callback usually lands first. */
export const INFO_SHOT_PROGRESS_EVERY_MS = 30_000;
/** A settle that has not finished in this long died; its claim can be taken again. */
export const INFO_SHOT_CLAIM_LAPSE_MS = 2 * 60_000;
const PLAYER_READ_TIMEOUT_MS = 5_000;
/** Times a settle re-stages for the snapshot a publish has just re-pointed its job at. */
const RESTAGE_ROUNDS = 3;
/** Times a publish tries to take a running job for its snapshot (`adoptInfoShotCapture`). */
const ADOPT_ATTEMPTS = 3;

export interface InfoShotPlayer {
	url: string;
	secret: string;
	fetch?: typeof fetch;
}

/** What the fixture replaces: the player and the clock. */
export interface InfoShotCaptureDeps {
	player?: InfoShotPlayer;
	now?: () => Date;
}

const playerOf = (deps: InfoShotCaptureDeps): InfoShotPlayer =>
	deps.player ?? { url: ENV.DRAFT_PLAYER_URL ?? '', secret: ENV.DRAFT_PLAYER_SECRET ?? '' };
const nowOf = (deps: InfoShotCaptureDeps): Date => deps.now?.() ?? new Date();
const scopeOf = (job: InfoShotJob): InfoShotScope => ({
	clientKey: job.clientKey,
	projectKey: job.projectKey,
});

/** Whether a capture service is deployed for this launcher: its URL and the shared secret. */
export function infoShotCaptureConfigured(deps: InfoShotCaptureDeps = {}): boolean {
	const player = playerOf(deps);
	return Boolean(player.url && player.secret);
}

/** Whether Publish captures, and a landed capture moves a published pointer (`ENV`'s flag). */
export const infoShotPublishCaptureOn = (): boolean => ENV.INFO_SHOT_PUBLISH_CAPTURE;

/** The one URL a job's play calls back. The token binds it, so the job ref is signed too. */
export function infoShotCallbackUrl(jobRef: string): string {
	return `${ENV.ORIGIN.replace(/\/$/, '')}${INFO_SHOT_CALLBACK_PATH}?job=${encodeURIComponent(jobRef)}`;
}

/** Why this game kind gets no automatic pictures, or null when it has a capture script. */
export const infoShotUnsupported = (kind: string): string | null =>
	planInfoShotSlots(kind, { contract: {}, config: null }).unsupported;

export function infoShotJobView(job: InfoShotJob): InfoShotJobView {
	return {
		jobRef: job.jobRef,
		state: job.state,
		reason: job.reason,
		source: job.source,
		snapshotId: job.snapshotId,
		slots: job.slots,
		createdAt: job.createdAt.toISOString(),
		finishedAt: job.finishedAt?.toISOString() ?? null,
		result: job.result,
		error: job.error,
	};
}

/** Drop a play that is no longer wanted: its staged files, and the play itself on the player.
 *  Best-effort on both; neither failure may keep the job from ending. The player is told without
 *  waiting for its answer, so a player that does not answer delays no reader and no publish. */
async function abandon(job: InfoShotJob, deps: InfoShotCaptureDeps): Promise<void> {
	await discardInfoShotStaging(scopeOf(job), job.jobRef).catch((e) =>
		console.error(`info-shot job ${job.jobRef}: its staging was not deleted:`, e),
	);
	if (!infoShotCaptureConfigured(deps)) return;
	void Promise.resolve()
		.then(() => createHttpDraftPlayer(readerOf(deps)).cancel?.(job.jobRef))
		.catch((e) => console.error(`info-shot job ${job.jobRef}: the player's /cancel failed:`, e));
}

/** The player for the short reads (`/progress`, `/cancel`): bounded, so a status read never hangs
 *  on a player that does not answer. */
function readerOf(deps: InfoShotCaptureDeps): InfoShotPlayer {
	const player = playerOf(deps);
	const send = player.fetch ?? fetch;
	return {
		...player,
		fetch: ((input, init) =>
			send(input, {
				...init,
				signal: AbortSignal.timeout(PLAYER_READ_TIMEOUT_MS),
			})) as typeof fetch,
	};
}

/** A job whose settle is under way (claimed, and the claim has not lapsed) is not expired: the
 *  settle is reading the staging an expiry deletes. */
async function expireOldJobs(projectKey: string, deps: InfoShotCaptureDeps): Promise<void> {
	const at = nowOf(deps);
	const lapsedBefore = new Date(at.getTime() - INFO_SHOT_CLAIM_LAPSE_MS);
	const expired = [
		...(await expireInfoShotJobs(
			projectKey,
			'queued',
			new Date(at.getTime() - INFO_SHOT_QUEUED_CEILING_MS),
			'It was never handed to the capture service.',
			at,
			lapsedBefore,
		)),
		...(await expireInfoShotJobs(
			projectKey,
			'playing',
			new Date(at.getTime() - INFO_SHOT_JOB_CEILING_MS),
			`It did not finish within ${INFO_SHOT_JOB_CEILING_MS / 60_000} minutes.`,
			at,
			lapsedBefore,
		)),
	];
	for (const job of expired) await abandon(job, deps);
}

/** The project's newest job. An active one past its ceiling is expired first, and its staging
 *  deleted, so it neither shows as running nor blocks the next. */
export async function latestInfoShotJob(
	scope: InfoShotScope,
	deps: InfoShotCaptureDeps = {},
): Promise<InfoShotJob | null> {
	await expireOldJobs(scope.projectKey, deps);
	return latestInfoShotJobRow(scope.projectKey);
}

export interface InfoShotCaptureRequest {
	/** False when the project already had an active job: `job` is that one, nothing was started. */
	started: boolean;
	job: InfoShotJob;
	/**
	 * The hand-over to the player, running after this has answered: resolves to the job once it is
	 * `playing`, or already final (nothing to take; the start was refused). Never rejects. Null when
	 * nothing was started. A caller answers without awaiting it.
	 */
	submission: Promise<InfoShotJob> | null;
}

/**
 * Start a capture of the project's feature pictures and answer at once.
 *
 * Refuses (`InfoShotPlayRefusal`, no row written) when no capture service is deployed (503
 * `no_player`) and when the game kind has no capture script (409 `unsupported_kind`). When the
 * project already has an active job, that job is answered and no second one starts. Otherwise a
 * `queued` row is written and the play is handed over in `submission`; whatever stops it there —
 * a project with its own desktop build, no released runtime, a player that does not answer — ends
 * the job `failed` with the reason, on the row.
 */
export async function requestInfoShotCapture(
	scope: InfoShotScope,
	input: {
		source: InfoShotSource;
		reason: InfoShotJobReason;
		userId: string | null;
		/**
		 * The art the pictures are taken on, when the caller read it before the source was made:
		 * Publish reads `infoShotBasis` before it assembles the snapshot, so an edit made while it
		 * assembled reads as stale. Without it the basis is the project's at the hand-over.
		 */
		basis?: string;
	},
	deps: InfoShotCaptureDeps = {},
): Promise<InfoShotCaptureRequest> {
	if (!infoShotCaptureConfigured(deps)) {
		throw new InfoShotPlayRefusal(
			503,
			'no_player',
			'No capture service is deployed for this launcher.',
		);
	}
	const unsupported = infoShotUnsupported(await projectGameType(scope.projectKey));
	if (unsupported) throw new InfoShotPlayRefusal(409, 'unsupported_kind', unsupported);

	await expireOldJobs(scope.projectKey, deps);
	const job = await insertInfoShotJob(
		{
			jobRef: newDraftJobRef(),
			clientKey: scope.clientKey,
			projectKey: scope.projectKey,
			source: input.source.kind,
			snapshotId: input.source.kind === 'snapshot' ? input.source.snapshotId : null,
			reason: input.reason,
			requestedBy: input.userId,
			basis: input.basis ?? null,
		},
		nowOf(deps),
	);
	if (!job) {
		const running = await latestInfoShotJobRow(scope.projectKey);
		if (!running) throw new Error(`info-shot jobs: ${scope.projectKey} has no job to answer`);
		return { started: false, job: running, submission: null };
	}
	const submission = handOver(job, input.source, deps).catch((e) => {
		console.error(`info-shot job ${job.jobRef}: its hand-over was not recorded:`, e);
		return job;
	});
	return { started: true, job, submission };
}

const NOTHING_TAKEN: InfoShotJobResult = { taken: 0, unchanged: 0, skipped: [] };

/** Freeze the source, submit the play, and record what came of it on the row. */
async function handOver(
	job: InfoShotJob,
	source: InfoShotSource,
	deps: InfoShotCaptureDeps,
): Promise<InfoShotJob> {
	let started: Awaited<ReturnType<typeof startInfoShotPlay>>;
	try {
		started = await startInfoShotPlay(
			scopeOf(job),
			{ jobRef: job.jobRef, source, callbackUrl: infoShotCallbackUrl(job.jobRef) },
			playerOf(deps),
		);
	} catch (e) {
		const refused = e instanceof InfoShotPlayRefusal;
		if (!refused) {
			console.error(`info-shot job ${job.jobRef}: not started:`, e);
			// A submit that timed out or lost its answer may have reached the player all the same.
			await abandon(job, deps);
		}
		const error = refused ? e.message : 'The capture could not be started. Try again.';
		return (await finishInfoShotJob(job.jobRef, { state: 'failed', error }, nowOf(deps))) ?? job;
	}
	const basis = job.basis ?? started.basis;
	if (!started.submitted) {
		const end = { state: 'applied' as const, result: NOTHING_TAKEN, basis, slots: 0 };
		return (await finishInfoShotJob(job.jobRef, end, nowOf(deps))) ?? job;
	}
	const play = { basis, draftId: started.draftId, slots: started.plan.slots.length };
	let playing: InfoShotJob | null;
	try {
		playing = await markInfoShotJobPlaying(job.jobRef, play, nowOf(deps)).catch(() =>
			markInfoShotJobPlaying(job.jobRef, play, nowOf(deps)),
		);
	} catch (e) {
		// The player took the play and the row could not say so: its callback would be refused as
		// `not_playing` until the job expired. Drop the play instead, and say why on the row.
		await abandon(job, deps);
		await finishInfoShotJob(
			job.jobRef,
			{ state: 'failed', error: 'The capture was started but could not be recorded. Try again.' },
			nowOf(deps),
		).catch(() => undefined);
		throw e;
	}
	if (playing) return playing;
	// The job ended while it was being handed over: nobody will read this play.
	await abandon(job, deps);
	return (await getInfoShotJob(job.jobRef)) ?? job;
}

/** The outcome of a play, as the player's callback and its `/progress` both state it. */
export interface InfoShotPlayOutcome {
	status: 'finished' | 'failed';
	report?: unknown;
	error?: unknown;
}

export type InfoShotCaptureDone =
	| { recorded: true; job: InfoShotJob }
	| {
			recorded: false;
			/**
			 * `unknown_job`: no such job. `finished`: it already ended (a redelivery, or a play that
			 * outlived its job). `not_playing`: its hand-over has not been recorded yet. `claimed`:
			 * another settle is applying it now. The last two are worth asking again.
			 */
			reason: 'unknown_job' | 'finished' | 'not_playing' | 'claimed';
	  };

const reportOf = (raw: unknown): InfoShotReport =>
	raw !== null && typeof raw === 'object' && Array.isArray((raw as InfoShotReport).slots)
		? { slots: (raw as InfoShotReport).slots }
		: {};

/** Why a play that stored nothing failed: the one reason every slot gives, when they agree. */
function nothingStored(result: InfoShotJobResult): string {
	const reasons = new Set(result.skipped.map((skip) => skip.reason));
	return reasons.size === 1 ? `No picture was taken: ${[...reasons][0]}` : 'No picture was taken.';
}

/** A play that was given slots and reported on none: what a capture service built before it knew
 *  this capture answers (it plays its regression screens instead). */
const NO_SLOT_REPORTED =
	'The capture service reported on no picture. It is probably an old build that does not know ' +
	'this capture: redeploy the draft player, then capture again.';

/**
 * Settle a `playing` job with its play's outcome, once. A finished play has its report applied
 * (`applyInfoShotReport`: each picture checked, stored and indexed at the job's basis, the staging
 * deleted) and ends `applied` — or `failed` when no picture came of it; a failed play ends
 * `failed` and its staging is deleted. A job that is unknown or already final changes nothing and
 * touches no file, so a redelivered callback is harmless. Of two settles at once, the one that
 * takes the claim applies the report, and only the claim's holder can end the job: a settle that
 * outlived its claim, and whose job another has taken since, moves nothing.
 *
 * A Publish capture that stored a picture then gives it to the published game
 * (`restageInfoShots`, §8.3), before the job ends: a failure there, or in ending the job, leaves
 * it `playing` and the claim free, so the player's next delivery, or the next status read, tries
 * again.
 */
export async function completeInfoShotCapture(
	jobRef: string,
	outcome: InfoShotPlayOutcome,
	deps: InfoShotCaptureDeps = {},
): Promise<InfoShotCaptureDone> {
	const known = await getInfoShotJob(jobRef);
	if (!known) return { recorded: false, reason: 'unknown_job' };
	if (!isInfoShotJobActive(known.state)) return { recorded: false, reason: 'finished' };
	if (known.state !== 'playing') return { recorded: false, reason: 'not_playing' };
	const at = nowOf(deps);
	const job = await claimInfoShotJob(jobRef, at, new Date(at.getTime() - INFO_SHOT_CLAIM_LAPSE_MS));
	if (!job?.claimedAt) {
		const again = await getInfoShotJob(jobRef);
		return { recorded: false, reason: again?.state === 'playing' ? 'claimed' : 'finished' };
	}
	const hold: InfoShotJobHold = { claimedAt: job.claimedAt };

	const scope = scopeOf(job);
	let finished: InfoShotJob | null;
	try {
		if (outcome.status === 'failed') {
			await discardInfoShotStaging(scope, jobRef);
			const why = typeof outcome.error === 'string' ? outcome.error.trim().slice(0, 300) : '';
			const error = `The capture service could not play the game${why ? `: ${why}` : '.'}`;
			finished = await finishInfoShotJob(jobRef, { state: 'failed', error }, nowOf(deps), hold);
		} else {
			const summary = await applyInfoShotReport(scope, jobRef, reportOf(outcome.report), {
				basis: job.basis ?? '',
				now: () => nowOf(deps),
			});
			const result: InfoShotJobResult = {
				taken: summary.taken.length,
				unchanged: summary.unchanged.length,
				skipped: summary.skipped,
			};
			if (result.taken) invalidateRuntimeBundle(job.projectKey);
			const stored = result.taken + result.unchanged > 0;
			if (stored && job.reason === 'publish' && infoShotPublishCaptureOn()) {
				finished = await finishRestaged(job, result, hold, deps);
			} else if (stored) {
				finished = await finishInfoShotJob(jobRef, { state: 'applied', result }, nowOf(deps), hold);
			} else if (result.skipped.length) {
				const end = { state: 'failed' as const, result, error: nothingStored(result) };
				finished = await finishInfoShotJob(jobRef, end, nowOf(deps), hold);
			} else {
				const end = job.slots
					? { state: 'failed' as const, error: NO_SLOT_REPORTED }
					: { state: 'applied' as const, result };
				finished = await finishInfoShotJob(jobRef, end, nowOf(deps), hold);
			}
		}
	} catch (e) {
		await releaseInfoShotJob(jobRef, nowOf(deps), hold.claimedAt).catch(() => undefined);
		throw e;
	}
	if (finished) return { recorded: true, job: finished };
	const again = await getInfoShotJob(jobRef);
	return { recorded: false, reason: again?.state === 'playing' ? 'claimed' : 'finished' };
}

/**
 * Give a Publish capture's pictures to the published game and end the job `applied`. The snapshot
 * is the one the row names NOW, not the one read with the claim: a publish of the same art may
 * have taken the job for its own snapshot since (`adoptInfoShotCapture`). The finish is pinned to
 * the snapshot that was re-staged, so one that takes the job between the two is re-staged for in
 * the next round rather than told its pictures landed.
 */
async function finishRestaged(
	job: InfoShotJob,
	result: InfoShotJobResult,
	hold: InfoShotJobHold,
	deps: InfoShotCaptureDeps,
): Promise<InfoShotJob | null> {
	const holds = (row: InfoShotJob | null): row is InfoShotJob =>
		row?.state === 'playing' && row.claimedAt?.getTime() === hold.claimedAt.getTime();
	let row = await getInfoShotJob(job.jobRef);
	for (let round = 0; holds(row) && row.snapshotId && round < RESTAGE_ROUNDS; round++) {
		const snapshotId = row.snapshotId;
		result.restage = await restageInfoShots(scopeOf(job), snapshotId);
		const end = { state: 'applied' as const, result };
		const finished = await finishInfoShotJob(job.jobRef, end, nowOf(deps), { ...hold, snapshotId });
		if (finished) return finished;
		row = await getInfoShotJob(job.jobRef);
	}
	if (!holds(row)) return null;
	return finishInfoShotJob(job.jobRef, { state: 'applied', result }, nowOf(deps), hold);
}

/**
 * The fallback for a callback that never came (the launcher was restarting, the player could not
 * reach it): ask the player about the project's `playing` job, at most once per
 * {@link INFO_SHOT_PROGRESS_EVERY_MS}, and settle it when the play has ended. A player that no
 * longer knows the play (it restarted) fails the job. One bounded read; whoever reads the job's
 * status calls this, so nothing has to be armed again when the launcher restarts.
 */
export async function resumeInfoShotCapture(
	scope: InfoShotScope,
	deps: InfoShotCaptureDeps = {},
): Promise<InfoShotJob | null> {
	const job = await latestInfoShotJob(scope, deps);
	if (job?.state !== 'playing' || !infoShotCaptureConfigured(deps)) return job;
	const at = nowOf(deps);
	const turn = await touchInfoShotJob(
		job.jobRef,
		at,
		new Date(at.getTime() - INFO_SHOT_PROGRESS_EVERY_MS),
	);
	if (!turn) return job;
	// A read that fails is tried again on the next turn; it never settles the job by itself.
	const view = await Promise.resolve(
		createHttpDraftPlayer(readerOf(deps)).progress?.(job.jobRef),
	).catch(() => undefined);
	if (!view) return job;
	if (view.status === 'finished' || view.status === 'failed') {
		await completeInfoShotCapture(job.jobRef, { ...view, status: view.status }, deps);
	} else if (view.status === 'unknown') {
		// Under the settle's claim: a callback that is applying this play now keeps its staging.
		const held = await claimInfoShotJob(
			job.jobRef,
			at,
			new Date(at.getTime() - INFO_SHOT_CLAIM_LAPSE_MS),
		);
		if (held?.claimedAt) {
			await discardInfoShotStaging(scope, job.jobRef);
			await finishInfoShotJob(
				job.jobRef,
				{
					state: 'failed',
					error: 'The capture service restarted and lost the play. Capture again.',
				},
				nowOf(deps),
				{ claimedAt: held.claimedAt },
			);
		}
	}
	return latestInfoShotJobRow(scope.projectKey);
}

/**
 * What `/config` and Publish read: the project's latest job, whether a capture can run here, how
 * many captured pictures the project holds, and whether they are stale — the newest one's
 * `basis` is not `infoShotBasis(scope)` now. Not judged while a job is active: its pictures are
 * about to be replaced.
 */
export async function infoShotCaptureStatus(
	scope: InfoShotScope,
	deps: InfoShotCaptureDeps = {},
): Promise<InfoShotCaptureStatus> {
	const [job, kind, shots] = await Promise.all([
		latestInfoShotJob(scope, deps),
		projectGameType(scope.projectKey),
		listInfoShots(scope.clientKey, scope.projectKey),
	]);
	const captures = shots.filter((shot) => shot.source === 'capture');
	const running = job !== null && isInfoShotJobActive(job.state);
	return {
		configured: infoShotCaptureConfigured(deps),
		unsupported: infoShotUnsupported(kind),
		job: job && infoShotJobView(job),
		captured: captures.length,
		stale: captures.length > 0 && !running && infoShotsStale(captures, await infoShotBasis(scope)),
	};
}

/**
 * The status a page polls (`/config`, Game Maker): {@link infoShotCaptureStatus}, and while a job
 * is playing the player is asked about it first ({@link resumeInfoShotCapture}), so a callback
 * that never came still lands for whoever is watching.
 */
export async function readInfoShotCapture(
	scope: InfoShotScope,
	deps: InfoShotCaptureDeps = {},
): Promise<InfoShotCaptureStatus> {
	const status = await infoShotCaptureStatus(scope, deps);
	if (status.job?.state !== 'playing') return status;
	const job = await resumeInfoShotCapture(scope, deps).catch((e) => {
		console.error(`info-shot job ${status.job?.jobRef}: not resumed:`, e);
		return null;
	});
	return job !== null && job.state !== 'playing' ? infoShotCaptureStatus(scope, deps) : status;
}

/** The projects with a capture running now: Game Maker shows its line on these when it opens. */
export async function capturingProjects(): Promise<Set<string>> {
	return new Set(await activeInfoShotJobProjects());
}

/**
 * A publish found `job` running. When it is a Publish capture of the same art (`basis`), its
 * pictures are as right for the new snapshot as for the one being played, so the job is pointed
 * at `snapshotId` and gives ITS game the pictures when it lands. Only the snapshot players are on
 * takes a job, and by a compare-and-swap on the one it names: an older publish that gets here
 * later cannot take it back. Any other job is left as it is, and its pictures ship with the next
 * publish. Answers whether the job now names `snapshotId`.
 */
export async function adoptInfoShotCapture(
	scope: InfoShotScope,
	job: InfoShotJob,
	snapshotId: string,
	basis: string,
): Promise<boolean> {
	if (job.reason !== 'publish') return false;
	let row: InfoShotJob | null = job;
	for (let attempt = 0; row && attempt < ADOPT_ATTEMPTS; attempt++) {
		if (!isInfoShotJobActive(row.state) || !row.snapshotId || row.basis !== basis) return false;
		if (row.snapshotId === snapshotId) return true;
		const pointer = await livePointer(scope.clientKey, scope.projectKey);
		if (pointer?.current !== snapshotId) return false;
		if (await retargetInfoShotJob(row.jobRef, row.snapshotId, snapshotId, basis)) return true;
		row = await getInfoShotJob(row.jobRef);
	}
	return false;
}
