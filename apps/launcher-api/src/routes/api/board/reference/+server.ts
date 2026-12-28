import { error, json } from '@sveltejs/kit';
import { BOARD_NAME_MAX, isBoardRefOf, parseBoardFile } from '$lib/board/boardDoc';
import { boardImageKey, boardRefKey, boardRefPath } from '$lib/server/boardStorage';
import { objectOrNull, readJson, requireTool } from '$lib/server/http';
import { copyObject, deleteObject } from '$lib/server/r2';
import { requireProjectScope } from '$lib/server/toolScope';
import type { RequestHandler } from './$types';

/**
 * Send a board picture to the Atlas Maker, or take it back
 * (`docs/design/invisible-concept-board.md` §4).
 *
 * Body `{ file, name }` copies the picture's original to `<project>/input/refs/board/<name>` and
 * answers `{ ref }`, the path a region's reference field takes. Body `{ file, remove: ref }`
 * deletes that copy. Both keys are built here from the session's project and a validated file; a
 * `remove` is honoured only for a path the board writes for that same picture.
 */
export const POST: RequestHandler = async ({ request, url, locals }) => {
	const user = await requireTool(locals, 'board', 'Invisible Concept Board');
	const { clientKey, projectKey } = await requireProjectScope(
		user,
		url.searchParams.get('project'),
	);
	const body = objectOrNull(await readJson(request, 'Invalid JSON body.'));
	const file = parseBoardFile(body?.file);
	if (!file) throw error(400, 'file must name a board picture.');
	const image = { id: file.id, file: `${file.id}.${file.ext}` };

	if (body?.remove !== undefined) {
		if (!isBoardRefOf(body.remove, image)) {
			throw error(400, 'remove must be the reference this picture was sent as.');
		}
		try {
			await deleteObject(boardRefKey(clientKey, projectKey, body.remove));
		} catch {
			throw error(502, 'Failed to take the picture back from the Atlas Maker.');
		}
		return json({ removed: body.remove });
	}

	const name = typeof body?.name === 'string' ? body.name.slice(0, BOARD_NAME_MAX) : '';
	const ref = boardRefPath({ ...image, name });
	let copied: boolean;
	try {
		copied = await copyObject(
			boardImageKey(clientKey, projectKey, file.id, file.ext),
			boardRefKey(clientKey, projectKey, ref),
		);
	} catch {
		throw error(502, 'Failed to send the picture to the Atlas Maker.');
	}
	if (!copied) throw error(404, 'This picture is no longer in the project.');
	return json({ ref });
};
