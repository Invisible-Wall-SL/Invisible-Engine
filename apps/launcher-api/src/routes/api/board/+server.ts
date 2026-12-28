import { error, json } from '@sveltejs/kit';
import { BoardDocError } from '$lib/board/boardDoc';
import { loadBoardWithEtag, saveBoard } from '$lib/server/boardStorage';
import { conflictResponse } from '$lib/server/conflict';
import { objectOrNull, readJson, requireTool } from '$lib/server/http';
import { requireProjectScope } from '$lib/server/toolScope';
import { writeBaseEtagJson } from '$lib/server/writeGuard';
import type { RequestHandler } from './$types';

/**
 * Invisible Concept Board's document (`/board`, `docs/design/invisible-concept-board.md`).
 *
 * Session-gated on the `board` tool, the gate the page uses, then scoped by `requireProjectScope`,
 * which 403s a `?project=` the user cannot open.
 */
const gate = (locals: App.Locals) => requireTool(locals, 'board', 'Invisible Concept Board');

/**
 * The board and its ETag. With `?etag=` naming the ETag the page holds, an unchanged board answers
 * `{ unchanged: true }`, which is what the page's poll for other people's edits reads.
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	const user = await gate(locals);
	const { clientKey, projectKey } = await requireProjectScope(
		user,
		url.searchParams.get('project'),
	);
	try {
		const { doc, etag } = await loadBoardWithEtag(clientKey, projectKey);
		if (etag && url.searchParams.get('etag') === etag) return json({ unchanged: true, etag });
		return json({ clientKey, projectKey, doc, etag });
	} catch {
		throw error(502, 'Failed to load the board.');
	}
};

/**
 * Body: `{ doc, baseEtag?, force? }`. The write is conditional on `baseEtag`, the ETag the page
 * holds. A lost race is a 409: the page then reads the stored board, merges item by item
 * (`mergeBoards`) and saves again, so two people on one board both keep their work. A body with
 * neither `baseEtag` nor `force` is a 400 (`writeBaseEtagJson`).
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
		const { doc, etag } = await saveBoard(clientKey, projectKey, body?.doc, baseEtag);
		return json({ clientKey, projectKey, doc, etag });
	} catch (e) {
		const conflict = conflictResponse(e, 'Someone else changed the board at the same time.');
		if (conflict) return conflict;
		if (e instanceof BoardDocError) throw error(400, e.message);
		throw error(502, 'Failed to save the board.');
	}
};
