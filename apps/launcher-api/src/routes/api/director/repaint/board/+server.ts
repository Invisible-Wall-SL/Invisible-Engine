import { error, json } from '@sveltejs/kit';
import { NO_STORE, answering } from '$lib/server/director/api';
import { useBoard } from '$lib/server/director/repaintBoard';
import { repaintScope } from '$lib/server/director/repaintScope';
import { jsonBody, userGrants } from '$lib/server/http';
import type { RequestHandler } from './$types';

/**
 * The game's concept board as its repaint's guide:
 *
 *   POST /api/director/repaint/board?project=<game> {owned: true}
 *
 * Copies the pictures of the board's marked sections onto the repaint copy as style pictures, and
 * sets the main and UI styles from them. `owned` is the person's word that the pictures are ours or
 * the client's; without it nothing is stored. It takes the `board` tool too, since it reads the board.
 */
export const POST: RequestHandler = (event) =>
	answering(async () => {
		const scope = await repaintScope(event);
		if (!(await userGrants(scope.user)).hasTool('board')) {
			throw error(403, 'Using the board needs access to Invisible Concept Board.');
		}
		const body = (await jsonBody(event.request)) as { owned?: unknown };
		return json(await useBoard(scope, body.owned === true), { headers: NO_STORE });
	});
