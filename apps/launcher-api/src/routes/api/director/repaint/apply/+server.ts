import { error, json } from '@sveltejs/kit';
import { requireDirectorAccess } from '$lib/server/director/access';
import { NO_STORE, answering } from '$lib/server/director/api';
import { applyRepaint, undoRepaint } from '$lib/server/director/repaintApply';
import { repaintScope } from '$lib/server/director/repaintScope';
import { userGrants } from '$lib/server/http';
import { requireProjectScope } from '$lib/server/toolScope';
import type { RequestHandler } from './$types';

/**
 * The repaint on the original game (ADR-0016 §5), for a person who may edit its screens:
 *
 *   POST   /api/director/repaint/apply?project=<game>   put the copy's new art on the game
 *   DELETE /api/director/repaint/apply?project=<game>   give the game its own art back
 *
 * Both answer `{applied, left}`: what is on the game now, and the pieces left alone because
 * somebody changed their art since. Nothing is published.
 */
async function editor(locals: App.Locals) {
	const user = await requireDirectorAccess(locals);
	const grants = await userGrants(user);
	if (!grants.hasTool('editor')) {
		throw error(403, 'Changing the game needs access to the Invisible Scene Editor.');
	}
	// A pack game's wrappers and card back are in its config, which is Game Config's to write.
	return { user, mayConfig: grants.hasTool('gameConfig') };
}

export const POST: RequestHandler = (event) =>
	answering(async () => {
		const { mayConfig } = await editor(event.locals);
		return json(await applyRepaint(await repaintScope(event), mayConfig), { headers: NO_STORE });
	});

export const DELETE: RequestHandler = ({ locals, url }) =>
	answering(async () => {
		const { user, mayConfig } = await editor(locals);
		const project = url.searchParams.get('project')?.trim();
		if (!project) throw error(400, 'Name the project.');
		const source = await requireProjectScope(user, project);
		return json(await undoRepaint(user, source, mayConfig), { headers: NO_STORE });
	});
