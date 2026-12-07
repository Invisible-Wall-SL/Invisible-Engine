/**
 * A CAPTURE OF FEATURE PICTURES as its callers read it (`docs/design/game-info-pages.md` §8.2):
 * the job's states, what `/api/game-config/info-shots/capture` answers, and what `/config` says of
 * it. Pure and dependency-free: the server module, the page and the fixture share it.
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

/** What a finished job did. `unchanged` are pictures an earlier reading of the same report had
 *  already stored, so they are this job's too. */
export interface InfoShotJobResult {
	taken: number;
	unchanged: number;
	skipped: InfoShotJobSkip[];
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
		const reasons = new Set(job.result?.skipped.map((skip) => skip.reason));
		const said = reasons.size === 1 && why?.includes([...reasons][0]);
		return {
			tone: 'error',
			text: why ? `${head}: ${why}` : head,
			details: said ? [] : details,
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
		const captured = infoShotJobCaptured(job.result);
		const skipped = job.result?.skipped.length ?? 0;
		const text =
			captured || skipped
				? `${captured} captured${skipped ? `, ${skipped} skipped` : ''}`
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
