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

async function expireOldJobs(projectKey: string, deps: InfoShotCaptureDeps): Promise<void> {
	const at = nowOf(deps);
	const expired = [
		...(await expireInfoShotJobs(
			projectKey,
			'queued',
			new Date(at.getTime() - INFO_SHOT_QUEUED_CEILING_MS),
			'It was never handed to the capture service.',
			at,
		)),
		...(await expireInfoShotJobs(
			projectKey,
			'playing',
			new Date(at.getTime() - INFO_SHOT_JOB_CEILING_MS),
			`It did not finish within ${INFO_SHOT_JOB_CEILING_MS / 60_000} minutes.`,
			at,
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
		if (!refused) console.error(`info-shot job ${job.jobRef}: not started:`, e);
		const error = refused ? e.message : 'The capture could not be started. Try again.';
		return (await finishInfoShotJob(job.jobRef, { state: 'failed', error }, nowOf(deps))) ?? job;
	}
	const basis = job.basis ?? started.basis;
	if (!started.submitted) {
		const end = { state: 'applied' as const, result: NOTHING_TAKEN, basis, slots: 0 };
		return (await finishInfoShotJob(job.jobRef, end, nowOf(deps))) ?? job;
	}
	const playing = await markInfoShotJobPlaying(
		job.jobRef,
		{ basis, draftId: started.draftId, slots: started.plan.slots.length },
		nowOf(deps),
	);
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

/**
 * Settle a `playing` job with its play's outcome, once. A finished play has its report applied
 * (`applyInfoShotReport`: each picture checked, stored and indexed at the job's basis, the staging
 * deleted) and ends `applied` — or `failed` when no picture came of it; a failed play ends
 * `failed` and its staging is deleted. A job that is unknown or already final changes nothing and
 * touches no file, so a redelivered callback is harmless. Of two settles at once, the one that
 * takes the claim applies the report.
 *
 * A Publish capture that stored a picture then gives it to the published game
 * (`restageInfoShots`, §8.3), before the job ends: a failure there leaves the job `playing` and
 * the claim free, so the player's next delivery, or the next status read, tries again.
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
	if (!job) {
		const again = await getInfoShotJob(jobRef);
		return { recorded: false, reason: again?.state === 'playing' ? 'claimed' : 'finished' };
	}

	const scope = scopeOf(job);
	let end: Parameters<typeof finishInfoShotJob>[1];
	try {
		if (outcome.status === 'failed') {
			await discardInfoShotStaging(scope, jobRef);
			const why = typeof outcome.error === 'string' ? outcome.error.trim().slice(0, 300) : '';
			end = {
				state: 'failed',
				error: `The capture service could not play the game${why ? `: ${why}` : '.'}`,
			};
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
			if (stored && job.reason === 'publish' && job.snapshotId) {
				result.restage = await restageInfoShots(scope, job.snapshotId);
			}
			end =
				stored || !result.skipped.length
					? { state: 'applied', result }
					: { state: 'failed', result, error: nothingStored(result) };
		}
	} catch (e) {
		await releaseInfoShotJob(jobRef, nowOf(deps)).catch(() => undefined);
		throw e;
	}
	const finished = await finishInfoShotJob(jobRef, end, nowOf(deps));
	return finished ? { recorded: true, job: finished } : { recorded: false, reason: 'finished' };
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
		await discardInfoShotStaging(scope, job.jobRef);
		await finishInfoShotJob(
			job.jobRef,
			{
				state: 'failed',
				error: 'The capture service restarted and lost the play. Capture again.',
			},
			nowOf(deps),
		);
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
 * at `snapshotId` and gives ITS game the pictures when it lands. Any other job is left as it is:
 * its pictures ship with the next publish. Answers whether the job was adopted.
 */
export async function adoptInfoShotCapture(
	job: InfoShotJob,
	snapshotId: string,
	basis: string,
): Promise<boolean> {
	if (job.reason !== 'publish') return false;
	return (await retargetInfoShotJob(job.jobRef, snapshotId, basis)) !== null;
}
