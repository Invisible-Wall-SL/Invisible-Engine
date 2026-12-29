import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Role } from '$lib/roles';
import { getDb } from './db';
import { pipelineApprovals, users, type PipelineApproval } from './db/schema';

/**
 * Postgres access for diff approvals (ADR-0007, `pipeline_approvals`). Kept to this one module so
 * the pipeline-changes fixture can replace the database at a single seam.
 */

export type { PipelineApproval };

export interface NewApproval {
	diffId: string;
	prNumber: number;
	headSha: string;
	approverId: string;
	approver: string;
	note: string | null;
}

export interface ApproverAccount {
	role: Role;
	active: boolean;
	expiresAt: Date | null;
}

/** Every approval on this head, newest first. A head the harness never ran on has none. */
export async function listApprovals(headSha: string): Promise<PipelineApproval[]> {
	return getDb()
		.select()
		.from(pipelineApprovals)
		.where(eq(pipelineApprovals.headSha, headSha))
		.orderBy(desc(pipelineApprovals.at));
}

/** The accounts behind approvals, as they stand now, by id; a deleted account is absent. */
export async function getApprovers(userIds: string[]): Promise<Map<string, ApproverAccount>> {
	if (!userIds.length) return new Map();
	const rows = await getDb()
		.select({ id: users.id, role: users.role, active: users.active, expiresAt: users.expiresAt })
		.from(users)
		.where(inArray(users.id, userIds));
	return new Map(rows.map(({ id, ...account }) => [id, account]));
}

/**
 * Record approvals on one head by one approver, in the order given. One row per diff per approver:
 * the same approver's second click returns their first row unchanged, while another approver adds a
 * row of their own. One statement, so a set lands whole or not at all.
 */
export async function recordApprovals(inputs: NewApproval[]): Promise<PipelineApproval[]> {
	if (!inputs.length) return [];
	const db = getDb();
	await db
		.insert(pipelineApprovals)
		.values(inputs)
		.onConflictDoNothing({ target: [pipelineApprovals.diffId, pipelineApprovals.approverId] });
	const rows = await db
		.select()
		.from(pipelineApprovals)
		.where(
			and(
				inArray(
					pipelineApprovals.diffId,
					inputs.map((i) => i.diffId),
				),
				eq(pipelineApprovals.approverId, inputs[0].approverId),
			),
		);
	const byDiff = new Map(rows.map((r) => [r.diffId, r]));
	return inputs.map(({ diffId }) => {
		const row = byDiff.get(diffId);
		if (!row) throw new Error(`approval of ${diffId} vanished between insert and read`);
		return row;
	});
}
