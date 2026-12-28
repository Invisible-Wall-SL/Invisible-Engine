import { error, json } from '@sveltejs/kit';
import { requireDirectorAccess } from '$lib/server/director/access';
import { NO_STORE, answering } from '$lib/server/director/api';
import { currentRepaint, saveRepaintDoc, startRepaint } from '$lib/server/director/repaint';
import { RunError } from '$lib/server/director/runs';
import { jsonBody, userGrants } from '$lib/server/http';
import { requireProjectScope } from '$lib/server/toolScope';
import { writeBaseEtagJson } from '$lib/server/writeGuard';
import type { RequestHandler } from './$types';

/**
 * The Repaint tab's choices (ADR-0016 §2), session-gated on the `director` tool and on the project
 * the request names:
 *
 *   POST /api/director/repaint?project=<game>               make the game's repaint copy, once
 *   PUT  /api/director/repaint?project=<game> {doc, baseEtag}   save the choices on that copy
 *
 * `project` is always the GAME; the copy is looked up, so a request can't write another project's.
 */

const named = (url: URL): string => {
	const project = url.searchParams.get('project')?.trim();
	if (!project) throw error(400, 'Name the project.');
	return project;
};

export const POST: RequestHandler = ({ url, locals }) =>
	answering(async () => {
		const user = await requireDirectorAccess(locals);
		// The copy is a new project, made the way Game Maker's Duplicate makes one.
		if (!(await userGrants(user)).hasTool('gameMaker')) {
			throw error(403, 'Copying a game needs access to Invisible Game Maker.');
		}
		const { projectKey } = await requireProjectScope(user, named(url));
		return json(await startRepaint(user, projectKey), { headers: NO_STORE });
	});

export const PUT: RequestHandler = ({ url, locals, request }) =>
	answering(async () => {
		const user = await requireDirectorAccess(locals);
		const { projectKey } = await requireProjectScope(user, named(url));
		const body = await jsonBody(request);
		const baseEtag = writeBaseEtagJson(body);
		if (baseEtag === undefined) throw error(400, 'A repaint save needs its baseEtag.');
		const repaint = await currentRepaint(projectKey);
		if (!repaint?.ready) throw new RunError(409, 'no_copy', 'This game has no repaint copy yet.');
		const copy = await requireProjectScope(user, repaint.copyKey);
		return json(
			await saveRepaintDoc(
				copy.clientKey,
				copy.projectKey,
				(body as { doc?: unknown }).doc,
				baseEtag,
			),
			{ headers: NO_STORE },
		);
	});
