/**
 * A CAPTURE OF FEATURE PICTURES as its callers read it (`docs/design/game-info-pages.md` §8.2):
 * the job's states, what `/api/game-config/info-shots/capture` answers, what `/config` says of it,
 * and what Publish decides and Game Maker says (§8.3). Pure and dependency-free: the server
 * modules, the pages and the fixtures share it.
 */

export const INFO_SHOT_JOB_STATES = ['queued', 'playing', 'applied', 'failed', 'expired'] as const;
export type InfoShotJobState = (typeof INFO_SHOT_JOB_STATES)[number];

/** The states a job blocks a second one in. Every other state is final. */
export const INFO_SHOT_ACTIVE_STATES = ['queued', 'playing'] as const;
export const isInfoShotJobActive = (state: string): boolean =>
	(INFO_SHOT_ACTIVE_STATES as readonly string[]).includes(state);

export const INFO_SHOT_JOB_REASONS = ['manual', 'publish'] as const;
export type InfoShotJobReason = (typeof INFO_SHOT_JOB_REASONS)[number];

/** A picture the play was asked for and did not store, and why. */
export interface InfoShotJobSkip {
	block: string;
	scenario: string;
	screen: string;
	reason: string;
}

/**
 * What became of a Publish capture's pictures in the published game (§8.3): `live` — players now
 * boot a copy of that version with them; `unchanged` — the version already shipped these exact
 * files; `superseded` — players are on another version by now, so they ship with the next publish.
 */
export type InfoShotRestage = 'live' | 'unchanged' | 'superseded';

/** What a finished job did. `unchanged` are pictures an earlier reading of the same report had
 *  already stored, so they are this job's too. `restage` is on a Publish capture that stored one. */
export interface InfoShotJobResult {
	taken: number;
	unchanged: number;
	skipped: InfoShotJobSkip[];
	restage?: InfoShotRestage;
}

/** A job as a caller sees it: no key, no URL, no secret. */
export interface InfoShotJobView {
	jobRef: string;
	state: InfoShotJobState;
	reason: InfoShotJobReason;
	source: 'project' | 'snapshot';
	snapshotId: string | null;
	slots: number | null;
	createdAt: string;
	finishedAt: string | null;
	result: InfoShotJobResult | null;
	error: string | null;
}

export interface InfoShotCaptureStatus {
	/** False when no capture service is deployed for this launcher. */
	configured: boolean;
	/** Why this game kind gets no automatic pictures, or null when it does. */
	unsupported: string | null;
	/** The project's latest job, or null when it never had one. */
	job: InfoShotJobView | null;
	/** How many captured pictures the project holds. */
	captured: number;
	/** True when those pictures were taken before the game's art last changed. */
	stale: boolean;
}

/** How many pictures a finished job left in the project. */
export const infoShotJobCaptured = (result: InfoShotJobResult | null): number =>
	(result?.taken ?? 0) + (result?.unchanged ?? 0);

/**
 * Whether the project's captured pictures are older than its art: the newest capture's `basis`
 * is not the project's now. The newest one, because a rule the game no longer has keeps its old
 * picture, and that must not read as stale for ever. No capture ⇒ nothing to be stale.
 */
export function infoShotsStale(
	shots: readonly { source?: string; basis?: string; capturedAt?: string }[],
	basisNow: string,
): boolean {
	let newest: { basis?: string; capturedAt?: string } | undefined;
	for (const shot of shots) {
		if (shot.source !== 'capture') continue;
		if (!newest || (shot.capturedAt ?? '') > (newest.capturedAt ?? '')) newest = shot;
	}
	return newest !== undefined && newest.basis !== basisNow;
}

export type InfoShotCaptureTone = 'idle' | 'busy' | 'done' | 'warn' | 'error' | 'off';

/** What `/config` shows beside the capture button. */
export interface InfoShotCaptureView {
	tone: InfoShotCaptureTone;
	/** The status line; `''` when there is nothing to say. */
	text: string;
	/** What stands behind the status, one line each: the pictures not taken and why. */
	details: string[];
	/** Why the button cannot be pressed; `''` when it can. */
	blocked: string;
}

const pictures = (n: number): string => `${n} picture${n === 1 ? '' : 's'}`;
const skipLines = (result: InfoShotJobResult | null): string[] =>
	(result?.skipped ?? []).map((skip) => `${skip.block}: ${skip.reason}`);
/** A failed job's skipped slots, unless its error already gives the one reason they share. */
function unsaidSkipLines(job: InfoShotJobView): string[] {
	const reasons = new Set(job.result?.skipped.map((skip) => skip.reason));
	const said = reasons.size === 1 && job.error?.includes([...reasons][0]);
	return said ? [] : skipLines(job.result);
}

/**
 * The button's state from the status the server answered and the page's own: read-only, a start
 * request in flight, a status that could not be read (`unread`, its reason) or a start the server
 * refused (`refused`, its reason).
 */
export function infoShotCaptureView(
	status: InfoShotCaptureStatus | null,
	page: { readOnly: boolean; starting: boolean; unread?: string; refused?: string },
): InfoShotCaptureView {
	if (!status) {
		return page.unread
			? { tone: 'error', text: page.unread, details: [], blocked: page.unread }
			: { tone: 'idle', text: '', details: [], blocked: 'Reading the capture status.' };
	}
	const { job } = status;
	const details = skipLines(job?.result ?? null);
	if (!status.configured) {
		return {
			tone: 'off',
			text: 'Capture is not set up',
			details: [],
			blocked:
				'The capture service is not set up on this launcher, so no pictures can be taken here. Images added by hand still work.',
		};
	}
	if (status.unsupported) {
		return { tone: 'off', text: '', details: [], blocked: status.unsupported };
	}
	if (page.starting || (job && isInfoShotJobActive(job.state))) {
		const text =
			!job || job.state === 'queued' || page.starting
				? 'Preparing the capture…'
				: job.slots
					? `Capturing ${pictures(job.slots)}…`
					: 'Capturing…';
		return { tone: 'busy', text, details: [], blocked: 'A capture is running.' };
	}
	const blocked = page.readOnly ? 'Another author is editing this config — take over first.' : '';
	if (page.refused) {
		return { tone: 'error', text: `Capture not started: ${page.refused}`, details: [], blocked };
	}
	if (job?.state === 'failed' || job?.state === 'expired') {
		const why = job.error?.trim();
		const head = job.state === 'expired' ? 'Capture timed out' : 'Capture failed';
		return {
			tone: 'error',
			text: why ? `${head}: ${why}` : head,
			details: unsaidSkipLines(job),
			blocked,
		};
	}
	if (status.stale) {
		return {
			tone: 'warn',
			text: "Pictures are older than the game's art — capture again",
			details: [],
			blocked,
		};
	}
	if (job?.state === 'applied') {
		// How many the project holds is the card's own count, beside this: it is not said twice.
		const skipped = job.result?.skipped.length ?? 0;
		const text =
			infoShotJobCaptured(job.result) || skipped
				? `Up to date${skipped ? `, ${skipped} skipped` : ''}`
				: 'This game has no feature to picture';
		return { tone: 'done', text, details, blocked };
	}
	return { tone: 'idle', text: '', details: [], blocked };
}

/** Why a start or a status read was refused, for the page: the server's own words (`message`),
 *  else the status alone. */
export function infoShotCaptureRefusal(status: number, body: unknown): string {
	const message =
		body !== null && typeof body === 'object' && 'message' in body ? body.message : undefined;
	return typeof message === 'string' && message.trim()
		? message.trim()
		: `The server refused it (HTTP ${status}).`;
}

const isResult = (v: unknown): v is InfoShotJobResult =>
	v !== null &&
	typeof v === 'object' &&
	typeof (v as InfoShotJobResult).taken === 'number' &&
	typeof (v as InfoShotJobResult).unchanged === 'number' &&
	Array.isArray((v as InfoShotJobResult).skipped);

/** The status an answer of the capture route carries, or null when it is not one. */
export function infoShotCaptureStatusFrom(body: unknown): InfoShotCaptureStatus | null {
	if (body === null || typeof body !== 'object') return null;
	const raw = body as Partial<InfoShotCaptureStatus>;
	if (typeof raw.configured !== 'boolean') return null;
	const job = raw.job;
	const known =
		job !== null &&
		typeof job === 'object' &&
		typeof job.jobRef === 'string' &&
		(INFO_SHOT_JOB_STATES as readonly string[]).includes(job.state);
	return {
		configured: raw.configured,
		unsupported: typeof raw.unsupported === 'string' && raw.unsupported ? raw.unsupported : null,
		job: known && job ? { ...job, result: isResult(job.result) ? job.result : null } : null,
		captured: typeof raw.captured === 'number' ? raw.captured : 0,
		stale: raw.stale === true,
	};
}

/** The job a status names as running, or null. */
export const infoShotActiveJob = (status: InfoShotCaptureStatus | null): string | null =>
	status?.job && isInfoShotJobActive(status.job.state) ? status.job.jobRef : null;

export const INFO_SHOT_POLL_MS = 4000;
export const INFO_SHOT_RETRY_MS = 15_000;

/**
 * What a page watching a capture does with one reading of its status (`next`, null when it could
 * not be read) after the one it held: whether a job it saw running has ended (`landed`), and in
 * how long to read again — only while a job is active, or until a first reading succeeds.
 */
export function infoShotWatchStep(
	held: InfoShotCaptureStatus | null,
	next: InfoShotCaptureStatus | null,
): { landed: boolean; again: number | null } {
	if (!next) return { landed: false, again: held ? INFO_SHOT_POLL_MS : INFO_SHOT_RETRY_MS };
	const was = infoShotActiveJob(held);
	const now = infoShotActiveJob(next);
	return { landed: was !== null && now !== was, again: now ? INFO_SHOT_POLL_MS : null };
}

// ── Publish (§8.3) ──────────────────────────────────────────────────────────────────────────────

/**
 * What a publish did about the game's feature pictures:
 *  - `unsupported` — the kind has no capture script; `off` — the game has "Use captured pictures"
 *    off; `nothing` — no shown rule would take a captured picture;
 *  - `not-configured` — no capture service is deployed for this launcher;
 *  - `fresh` — nothing to capture: every picture the game would take is there, taken on this
 *    art, but for `untaken` rules the last play on this art could not picture;
 *  - `started` — a capture of the published version was queued (`why`: pictures were missing, or
 *    older than the art); `attached` — one was already running, and none was added (`adopted`:
 *    it now captures for this version, so this version gets its pictures);
 *  - `not-started` — the capture could not be queued. The publish itself is not affected.
 */
export type InfoShotPublishCapture =
	| { state: 'unsupported' | 'off' | 'nothing' | 'not-configured' }
	| { state: 'fresh'; captured: number; untaken: number }
	| { state: 'started'; jobRef: string; why: 'missing' | 'stale' }
	| { state: 'attached'; jobRef: string; adopted: boolean }
	| { state: 'not-started'; message: string };

const PUBLISH_CAPTURE_STATES = [
	'unsupported',
	'off',
	'nothing',
	'not-configured',
	'fresh',
	'started',
	'attached',
	'not-started',
] as const;

/** The decision a publish answer carries (`featurePictures`), or null when it carries none. */
export function infoShotPublishCaptureFrom(body: unknown): InfoShotPublishCapture | null {
	if (body === null || typeof body !== 'object') return null;
	const raw = body as Record<string, unknown>;
	const state = PUBLISH_CAPTURE_STATES.find((known) => known === raw.state);
	if (!state) return null;
	const jobRef = typeof raw.jobRef === 'string' ? raw.jobRef : '';
	const count = (v: unknown): number => (typeof v === 'number' ? v : 0);
	if (state === 'fresh') {
		return { state, captured: count(raw.captured), untaken: count(raw.untaken) };
	}
	if (state === 'started') {
		return { state, jobRef, why: raw.why === 'stale' ? 'stale' : 'missing' };
	}
	if (state === 'attached') return { state, jobRef, adopted: raw.adopted === true };
	if (state === 'not-started') {
		return { state, message: typeof raw.message === 'string' ? raw.message : '' };
	}
	return { state };
}

/**
 * Whether a publish must capture, rule by rule over the ones that would take a captured picture
 * (`wanted`): a rule with no picture is `missing`, one whose picture was taken on other art than
 * `basis` is `stale` (`missing` wins when both occur) — unless the project's last play already
 * tried that rule on this art and could not take it (`lastJob`: its basis and the slots it
 * skipped). Those are `untaken`, and are not asked for again until the art changes, so a picture
 * that cannot be taken does not start a capture at every publish. A play that failed outright,
 * or expired, tried nothing.
 */
export function infoShotPublishNeed(input: {
	wanted: readonly string[];
	shots: readonly { source?: string; block?: string; basis?: string }[];
	basis: string;
	lastJob: { basis: string | null; result: InfoShotJobResult | null } | null;
}): { need: 'fresh' | 'missing' | 'stale'; untaken: string[] } {
	const taken = new Map(
		input.shots.flatMap((shot) =>
			shot.source === 'capture' && shot.block ? [[shot.block, shot.basis] as const] : [],
		),
	);
	const tried = new Set(
		input.lastJob?.basis === input.basis
			? input.lastJob.result?.skipped.map((skip) => skip.block)
			: [],
	);
	const untaken: string[] = [];
	let need: 'fresh' | 'missing' | 'stale' = 'fresh';
	for (const block of input.wanted) {
		if (taken.get(block) === input.basis) continue;
		if (tried.has(block)) untaken.push(block);
		else if (!taken.has(block)) need = 'missing';
		else if (need === 'fresh') need = 'stale';
	}
	return { need, untaken };
}

/** What Game Maker says of a game's feature pictures, under its publish result. */
export interface InfoShotPublishLine {
	tone: InfoShotCaptureTone;
	/** `''` when there is nothing to say. */
	text: string;
	/** The reason behind a failure, or the pictures not taken and why: a tooltip, one line each. */
	details: string[];
}

const NO_LINE: InfoShotPublishLine = { tone: 'idle', text: '', details: [] };
const NOT_UNTIL_ART_CHANGES =
	'Publish tries again when the game\'s art changes. "Capture feature pictures" in Game Config tries now.';
const featurePictures = (n: number): string => `${n} feature picture${n === 1 ? '' : 's'}`;

/**
 * The line from what the publish decided (`decision`, null on a page that did not publish — it
 * then follows a capture found running) and the capture's status as last read (`status`).
 */
export function infoShotPublishLine(
	decision: InfoShotPublishCapture | null,
	status: InfoShotCaptureStatus | null,
): InfoShotPublishLine {
	if (decision?.state === 'not-configured') {
		return {
			tone: 'off',
			text: 'Feature pictures: capture is not set up',
			details: [
				'The capture service is not set up on this launcher, so the game was published with the pictures it already had.',
			],
		};
	}
	if (decision?.state === 'not-started') {
		return {
			tone: 'error',
			text: 'Feature pictures not captured',
			details: [decision.message || 'The capture could not be queued.', 'The game is published.'],
		};
	}
	if (decision?.state === 'fresh') {
		if (!decision.untaken) {
			return {
				tone: 'done',
				text: `${featurePictures(decision.captured)}, up to date`,
				details: [],
			};
		}
		return {
			tone: 'warn',
			text: `${featurePictures(decision.captured)}, ${decision.untaken} could not be captured`,
			details: [
				`The last capture could not picture ${decision.untaken === 1 ? 'one rule' : `${decision.untaken} rules`} on this art, so none was started.`,
				NOT_UNTIL_ART_CHANGES,
			],
		};
	}
	if (decision && decision.state !== 'started' && decision.state !== 'attached') return NO_LINE;
	const job = status?.job;
	if (!job)
		return decision ? { tone: 'busy', text: 'Capturing feature pictures…', details: [] } : NO_LINE;
	if (isInfoShotJobActive(job.state)) {
		return { tone: 'busy', text: 'Capturing feature pictures…', details: [] };
	}
	const details = skipLines(job.result);
	if (job.state === 'applied') {
		const captured = infoShotJobCaptured(job.result);
		if (!captured) return NO_LINE;
		// A capture Game Config started is of the project: nothing published was given its pictures.
		if (job.reason !== 'publish') {
			return {
				tone: 'warn',
				text: `${featurePictures(captured)} captured in Game Config`,
				details: ['The published game does not have them yet. Publish to ship them.', ...details],
			};
		}
		return job.result?.restage === 'superseded'
			? {
					tone: 'warn',
					text: `${featurePictures(captured)} captured for an earlier version`,
					details: [
						'Players are on another version by now. Publish again to ship them.',
						...details,
					],
				}
			: { tone: 'done', text: `${featurePictures(captured)} captured`, details };
	}
	const why = job.error?.trim();
	return {
		tone: 'error',
		text: 'Feature pictures not captured',
		details: [
			...(why ? [why] : []),
			...unsaidSkipLines(job),
			'The published game keeps the pictures it had.',
			// A play that ran and could take nothing is not repeated on the same art
			// (`infoShotPublishNeed`); one that never ran is.
			job.result ? NOT_UNTIL_ART_CHANGES : 'The next publish tries again.',
		],
	};
}
