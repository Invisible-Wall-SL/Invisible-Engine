import { and, eq, isNull, lt } from 'drizzle-orm';
import { getDb } from '../db';
import { directorRepaints } from '../db/schema';

/** Postgres access for the Repaint tab (ADR-0016 §2): which project is the repaint copy of which. */

export interface RepaintRow {
	copyKey: string;
	/** False while the copy is being made. */
	ready: boolean;
}

/** A copy that has not finished by now died with its request; its claim may be taken over. */
export const STALE_COPY_MS = 15 * 60_000;

export async function getRepaint(source: string): Promise<RepaintRow | null> {
	const [row] = await getDb()
		.select()
		.from(directorRepaints)
		.where(eq(directorRepaints.sourceProjectKey, source));
	return row ? { copyKey: row.copyProjectKey, ready: row.readyAt !== null } : null;
}

/** The game `copy` is the repaint of, or null. */
export async function repaintSourceOf(copy: string): Promise<string | null> {
	const [row] = await getDb()
		.select({ source: directorRepaints.sourceProjectKey })
		.from(directorRepaints)
		.where(eq(directorRepaints.copyProjectKey, copy));
	return row?.source ?? null;
}

export const isRepaintCopy = async (key: string): Promise<boolean> =>
	(await repaintSourceOf(key)) !== null;

/** The key of every repaint copy, for a list of games that leaves them out. */
export async function repaintCopies(): Promise<Set<string>> {
	const rows = await getDb()
		.select({ key: directorRepaints.copyProjectKey })
		.from(directorRepaints);
	return new Set(rows.map((r) => r.key));
}

/** Claim the one repaint of `source`. False when somebody else holds it. */
export async function claimRepaint(claim: {
	source: string;
	copyKey: string;
	ownerUserId: string;
}): Promise<boolean> {
	return getDb().transaction(async (tx) => {
		await tx
			.delete(directorRepaints)
			.where(
				and(
					eq(directorRepaints.sourceProjectKey, claim.source),
					isNull(directorRepaints.readyAt),
					lt(directorRepaints.createdAt, new Date(Date.now() - STALE_COPY_MS)),
				),
			);
		const made = await tx
			.insert(directorRepaints)
			.values({
				sourceProjectKey: claim.source,
				copyProjectKey: claim.copyKey,
				ownerUserId: claim.ownerUserId,
			})
			.onConflictDoNothing()
			.returning({ source: directorRepaints.sourceProjectKey });
		return made.length > 0;
	});
}

export async function finishRepaintCopy(source: string, copyKey: string): Promise<void> {
	await getDb()
		.update(directorRepaints)
		.set({ readyAt: new Date() })
		.where(
			and(
				eq(directorRepaints.sourceProjectKey, source),
				eq(directorRepaints.copyProjectKey, copyKey),
			),
		);
}

export async function releaseRepaint(source: string, copyKey: string): Promise<void> {
	await getDb()
		.delete(directorRepaints)
		.where(
			and(
				eq(directorRepaints.sourceProjectKey, source),
				eq(directorRepaints.copyProjectKey, copyKey),
			),
		);
}
