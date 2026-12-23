import { error, json } from '@sveltejs/kit';
import { conflictResponse } from '$lib/server/conflict';
import { objectOrNull, readJson, requireTool } from '$lib/server/http';
import {
	loadPoseLibraryWithEtag,
	PoseLibraryError,
	savePoseLibrary,
} from '$lib/server/poseStorage';
import { requireProjectScope } from '$lib/server/toolScope';
import { writeBaseEtagJson } from '$lib/server/writeGuard';
import type { RequestHandler } from './$types';

/**
 * Invisible Poser's project library (`/poser`, `docs/design/invisible-poser.md`).
 *
 * Session-gated on the `poser` tool, the gate the page uses, then scoped by `requireProjectScope`,
 * which 403s a `?project=` the user cannot open.
 */
const gate = (locals: App.Locals) => requireTool(locals, 'poser', 'Invisible Poser');

export const GET: RequestHandler = async ({ url, locals }) => {
	const user = await gate(locals);
	const { clientKey, projectKey } = await requireProjectScope(
		user,
		url.searchParams.get('project'),
	);
	try {
		const { doc, etag } = await loadPoseLibraryWithEtag(clientKey, projectKey);
		return json({ clientKey, projectKey, doc, etag });
	} catch {
		throw error(502, 'Failed to load the pose library.');
	}
};

/**
 * Body: `{ doc, baseEtag?, force? }`. The write is conditional on `baseEtag`, the ETag the page
 * loaded, so two artists on one project cannot overwrite each other's poses without seeing it;
 * `force: true` drops the precondition. A body with neither is a 400 (`writeBaseEtagJson`).
 */
export const PUT: RequestHandler = async ({ request, url, locals }) => {
	const user = await gate(locals);
	const { clientKey, projectKey } = await requireProjectScope(
		user,
		url.searchParams.get('project'),
	);
	const body = objectOrNull(await readJson(request, 'Invalid JSON body.'));
	const baseEtag = writeBaseEtagJson(body);
	try {
		const { doc, etag } = await savePoseLibrary(clientKey, projectKey, body?.doc, baseEtag);
		return json({ clientKey, projectKey, doc, etag });
	} catch (e) {
		const conflict = conflictResponse(
			e,
			'Someone else saved poses in this project while you were posing. ' +
				'Your poses are still here — reload to get theirs first.',
		);
		if (conflict) return conflict;
		if (e instanceof PoseLibraryError) throw error(400, e.message);
		throw error(502, 'Failed to save the pose library.');
	}
};
