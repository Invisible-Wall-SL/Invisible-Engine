import { and, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import {
	INFO_SHOT_ACTIVE_STATES,
	type InfoShotJobReason,
	type InfoShotJobResult,
	type InfoShotJobState,
} from '$lib/infoShotCapture';
import { getDb } from './db';
import { infoShotJobs, type InfoShotJob } from './db/schema';

/**
 * The `info_shot_jobs` table (`docs/design/game-info-pages.md` §8.2), one statement per function.
 * Every transition is conditional on the state it leaves, so of two writers one moves the row and
 * the other gets `null`; every time is the caller's (`now`), so `infoShotJobs.ts` and its fixture
 * decide what "20 minutes ago" is. No rule lives here: that module holds them.
 */

const active = inArray(infoShotJobs.state, [...INFO_SHOT_ACTIVE_STATES]);

export interface NewInfoShotJob {
	jobRef: string;
	clientKey: string;
	projectKey: string;
	source: 'project' | 'snapshot';
	snapshotId: string | null;
	reason: InfoShotJobReason;
	requestedBy: string | null;
	/** Set when the caller already knows the art the pictures are taken on (Publish, §8.3). */
	basis?: string | null;
}

/** Insert a `queued` job, or `null` when the project already has an active one (the partial
 *  unique index refuses it, so two requests at once cannot both insert). */
export async function insertInfoShotJob(
	row: NewInfoShotJob,
	now: Date,
): Promise<InfoShotJob | null> {
	const [job] = await getDb()
		.insert(infoShotJobs)
		.values({ ...row, state: 'queued', createdAt: now, updatedAt: now })
		.onConflictDoNothing({
			target: infoShotJobs.projectKey,
			where: sql`${infoShotJobs.state} in ('queued', 'playing')`,
		})
		.returning();
	return job ?? null;
}

export async function getInfoShotJob(jobRef: string): Promise<InfoShotJob | null> {
	const [job] = await getDb().select().from(infoShotJobs).where(eq(infoShotJobs.jobRef, jobRef));
	return job ?? null;
}

/** The project's newest job, whatever its state. */
export async function latestInfoShotJobRow(projectKey: string): Promise<InfoShotJob | null> {
	const [job] = await getDb()
		.select()
		.from(infoShotJobs)
		.where(eq(infoShotJobs.projectKey, projectKey))
		.orderBy(desc(infoShotJobs.createdAt))
		.limit(1);
	return job ?? null;
}

/** The projects that have an active job. */
export async function activeInfoShotJobProjects(): Promise<string[]> {
	const found = await getDb()
		.select({ projectKey: infoShotJobs.projectKey })
		.from(infoShotJobs)
		.where(active);
	return found.map((row) => row.projectKey);
}

/**
 * Point an active Publish capture at another snapshot of the same art: the one its pictures are
 * for when it lands. A compare-and-swap on the snapshot it names now (`from`), so of two publishes
 * the one that read the row first cannot undo the other's; only a job whose `basis` is `basis`
 * moves. Answers the row when it did. `updated_at` is left alone: it is the clock of the
 * `/progress` turn ({@link touchInfoShotJob}).
 */
export async function retargetInfoShotJob(
	jobRef: string,
	from: string,
	to: string,
	basis: string,
): Promise<InfoShotJob | null> {
	const [job] = await getDb()
		.update(infoShotJobs)
		.set({ snapshotId: to })
		.where(
			and(
				eq(infoShotJobs.jobRef, jobRef),
				active,
				eq(infoShotJobs.reason, 'publish'),
				eq(infoShotJobs.source, 'snapshot'),
				eq(infoShotJobs.snapshotId, from),
				eq(infoShotJobs.basis, basis),
			),
		)
		.returning();
	return job ?? null;
}

/** `queued` → `playing`, with what the play was handed over at. */
export async function markInfoShotJobPlaying(
	jobRef: string,
	play: { basis: string; draftId: string; slots: number },
	now: Date,
): Promise<InfoShotJob | null> {
	const [job] = await getDb()
		.update(infoShotJobs)
		.set({ ...play, state: 'playing', updatedAt: now })
		.where(and(eq(infoShotJobs.jobRef, jobRef), eq(infoShotJobs.state, 'queued')))
		.returning();
	return job ?? null;
}

/**
 * Take the right to settle a `playing` job: sets `claimed_at`, and answers the row only to the
 * caller that set it. A claim older than `lapsedBefore` was left by a settle that died, and can
 * be taken again.
 */
export async function claimInfoShotJob(
	jobRef: string,
	now: Date,
	lapsedBefore: Date,
): Promise<InfoShotJob | null> {
	const [job] = await getDb()
		.update(infoShotJobs)
		.set({ claimedAt: now, updatedAt: now })
		.where(
			and(
				eq(infoShotJobs.jobRef, jobRef),
				eq(infoShotJobs.state, 'playing'),
				or(isNull(infoShotJobs.claimedAt), lt(infoShotJobs.claimedAt, lapsedBefore)),
			),
		)
		.returning();
	return job ?? null;
}

/** What a settle holds while it finishes a job: its claim, and the snapshot it re-staged for. */
export interface InfoShotJobHold {
	/** The `claimed_at` its {@link claimInfoShotJob} set: the row must still carry it. */
	claimedAt: Date;
	/** With it, the row must still name this snapshot (a publish may have re-pointed the job). */
	snapshotId?: string | null;
}

const held = (hold: InfoShotJobHold) =>
	and(
		eq(infoShotJobs.claimedAt, hold.claimedAt),
		hold.snapshotId === undefined
			? undefined
			: hold.snapshotId === null
				? isNull(infoShotJobs.snapshotId)
				: eq(infoShotJobs.snapshotId, hold.snapshotId),
	);

/**
 * An active job → a final state, once. With `hold`, only while the row still carries the caller's
 * claim: a settle that outlived its claim's lapse, and whose job another settle has since taken,
 * moves nothing.
 */
export async function finishInfoShotJob(
	jobRef: string,
	end: {
		state: Exclude<InfoShotJobState, 'queued' | 'playing'>;
		result?: InfoShotJobResult | null;
		error?: string | null;
		basis?: string;
		slots?: number;
	},
	now: Date,
	hold?: InfoShotJobHold,
): Promise<InfoShotJob | null> {
	const [job] = await getDb()
		.update(infoShotJobs)
		.set({ ...end, updatedAt: now, finishedAt: now })
		.where(and(eq(infoShotJobs.jobRef, jobRef), active, hold && held(hold)))
		.returning();
	return job ?? null;
}

/** Give the caller's claim back, so a settle that could not finish can be tried again at once. */
export async function releaseInfoShotJob(
	jobRef: string,
	now: Date,
	claimedAt: Date,
): Promise<void> {
	await getDb()
		.update(infoShotJobs)
		.set({ claimedAt: null, updatedAt: now })
		.where(
			and(
				eq(infoShotJobs.jobRef, jobRef),
				eq(infoShotJobs.state, 'playing'),
				eq(infoShotJobs.claimedAt, claimedAt),
			),
		);
}

/**
 * Expire the project's job in `state` when it was created before `before`. A job a settle holds
 * (claimed since `lapsedBefore`) is left to that settle: expiring it would delete the staging it
 * is reading. Answers what it expired.
 */
export async function expireInfoShotJobs(
	projectKey: string,
	state: (typeof INFO_SHOT_ACTIVE_STATES)[number],
	before: Date,
	error: string,
	now: Date,
	lapsedBefore: Date,
): Promise<InfoShotJob[]> {
	return getDb()
		.update(infoShotJobs)
		.set({ state: 'expired', error, updatedAt: now, finishedAt: now })
		.where(
			and(
				eq(infoShotJobs.projectKey, projectKey),
				eq(infoShotJobs.state, state),
				lt(infoShotJobs.createdAt, before),
				or(isNull(infoShotJobs.claimedAt), lt(infoShotJobs.claimedAt, lapsedBefore)),
			),
		)
		.returning();
}

/**
 * Take the turn to ask the player about a `playing` job: moves `updated_at` to `now` when it was
 * before `idleBefore`, and answers the row only then. So the job is asked about at most once per
 * interval, whoever reads its status.
 */
export async function touchInfoShotJob(
	jobRef: string,
	now: Date,
	idleBefore: Date,
): Promise<InfoShotJob | null> {
	const [job] = await getDb()
		.update(infoShotJobs)
		.set({ updatedAt: now })
		.where(
			and(
				eq(infoShotJobs.jobRef, jobRef),
				eq(infoShotJobs.state, 'playing'),
				lt(infoShotJobs.updatedAt, idleBefore),
			),
		)
		.returning();
	return job ?? null;
}
