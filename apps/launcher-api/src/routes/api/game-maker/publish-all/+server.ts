import { json } from '@sveltejs/kit';
import { isOwnerRole } from '$lib/launcherGates';
import { engineStalenessIndex } from '$lib/server/engineStaleness';
import { listGames } from '$lib/server/games';
import { canPublishFromGameMaker } from '$lib/server/gameMakerAccess';
import { accessibleProjectsWithClient } from '$lib/server/projects';
import {
	PublishAllBusyError,
	currentPublishAllJob,
	requestPublishAllCancel,
	startPublishAllJob,
	type PublishAllJob,
} from '$lib/server/publishAllJob';
import type { RequestHandler } from './$types';

const NO_STORE = { 'cache-control': 'no-store' };

/**
 * Bulk re-publish for the Invisible Game Maker — "the engine shipped, reconcile every game"
 * in one action instead of one project at a time.
 *
 *   POST   { scope: 'stale' | 'published', projects?: string[] }  → start (202 + job)
 *   GET                                                          → current/last job
 *   DELETE                                                       → ask the run to stop
 *
 * The run itself is a background job (see `publishAllJob.ts`); this route only resolves
 * WHICH games it covers. Gated exactly like the single-project publish (the `gameMaker` tool and
 * `gamePublish`), and the target list is always intersected with the caller's accessible projects
 * — an explicit `projects` list narrows the scope, it can never widen it.
 *
 * There is one job for the whole studio, so what a caller reads of it is cut to their own reach:
 * the games of projects they can open (the rest are a count), and only its starter or an admin
 * may stop it.
 */
type User = NonNullable<App.Locals['user']>;

/** What `user` may see and do of the one job: an admin everything, a starter their own run. */
async function viewerOf(
	user: User,
	job: PublishAllJob,
): Promise<{ sees: (key: string) => boolean; mayStop: boolean }> {
	if (isOwnerRole(user.role)) return { sees: () => true, mayStop: true };
	const reach = new Set((await accessibleProjectsWithClient(user.id, user.role)).map((p) => p.key));
	return { sees: (key) => reach.has(key), mayStop: job.startedById === user.id };
}

/** The job as the page reads it: the caller's items + a progress line rolled up from them. */
async function jobPayload(job: PublishAllJob | null, user: User) {
	if (!job) return { job: null };
	const viewer = await viewerOf(user, job);
	const items = job.items.filter((i) => viewer.sees(i.key));
	const done = items.filter((i) => i.status !== 'pending' && i.status !== 'running').length;
	return {
		job: {
			id: job.id,
			scope: job.scope,
			startedAt: job.startedAt,
			finishedAt: job.finishedAt,
			startedBy: job.startedBy,
			cancelRequested: job.cancelRequested,
			running: job.finishedAt === null,
			canCancel: viewer.mayStop,
			total: items.length,
			hidden: job.items.length - items.length,
			done,
			ok: items.filter((i) => i.status === 'ok').length,
			failed: items.filter((i) => i.status === 'error').length,
			skipped: items.filter((i) => i.status === 'skipped').length,
			current: items.find((i) => i.status === 'running')?.key ?? null,
			items,
		},
	};
}

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
	if (!(await canPublishFromGameMaker(locals.user))) {
		return json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
	}
	return json(await jobPayload(currentPublishAllJob(), locals.user), { headers: NO_STORE });
};

export const POST: RequestHandler = async ({ request, locals, url }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
	if (!(await canPublishFromGameMaker(locals.user))) {
		return json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
	}

	let body: { scope?: unknown; projects?: unknown };
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON' }, { status: 400, headers: NO_STORE });
	}
	const scope = body.scope === 'published' ? 'published' : 'stale';
	const only =
		Array.isArray(body.projects) && body.projects.length > 0
			? new Set(body.projects.filter((p): p is string => typeof p === 'string'))
			: null;

	// Only PUBLISHED games can be re-published, so the candidate set is "accessible projects
	// that already have a registered game", narrowed by the scope. Staleness is resolved by the
	// same shared index the page's badge uses, so the button's count and the run always agree.
	const [accessible, games, staleness] = await Promise.all([
		accessibleProjectsWithClient(locals.user.id, locals.user.role),
		listGames(),
		engineStalenessIndex(),
	]);
	const publishedKeys = new Set(games.map((g) => g.key));

	const targets = accessible
		.filter((p) => publishedKeys.has(p.key))
		.filter((p) => !only || only.has(p.key))
		.filter((p) => scope === 'published' || staleness.for(p.key, true).stale)
		.map((p) => ({ key: p.key, name: p.name }));

	if (targets.length === 0) {
		return json(
			{ error: 'Nothing to republish — no published game matches that scope.' },
			{ status: 400, headers: NO_STORE },
		);
	}

	try {
		const job = startPublishAllJob({
			targets,
			scope,
			launcherOrigin: url.origin,
			startedBy: locals.user.email,
			startedById: locals.user.id,
		});
		return json(await jobPayload(job, locals.user), { status: 202, headers: NO_STORE });
	} catch (e) {
		if (e instanceof PublishAllBusyError) {
			return json(
				{ error: e.message, ...(await jobPayload(currentPublishAllJob(), locals.user)) },
				{ status: 409, headers: NO_STORE },
			);
		}
		throw e;
	}
};

export const DELETE: RequestHandler = async ({ locals }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
	if (!(await canPublishFromGameMaker(locals.user))) {
		return json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
	}
	const payload = await jobPayload(currentPublishAllJob(), locals.user);
	if (payload.job?.running && !payload.job.canCancel) {
		return json(
			{ error: 'Only the person who started this run, or an admin, can stop it.', ...payload },
			{ status: 403, headers: NO_STORE },
		);
	}
	// The game currently publishing runs to completion — a publish is a multi-step R2 + manifest
	// write, and aborting mid-way is how you get a half-registered game.
	const stopped = requestPublishAllCancel();
	return json(
		{ ok: stopped, ...(await jobPayload(currentPublishAllJob(), locals.user)) },
		{ headers: NO_STORE },
	);
};
