import { error, redirect } from '@sveltejs/kit';
import { roleHasTool } from '$lib/roles';
import { SESSION_COOKIE } from '$lib/server/auth';
import { gameConfigDefaultFor, resolveGameConfig } from '$lib/server/gameConfigDefaults';
import { projectFamily, projectGameType, projectName } from '$lib/server/projects';
import { getRoleOverrides } from '$lib/server/roleToolAccess';
import { resolveToolScope } from '$lib/server/toolScope';
import { getToolOverrides } from '$lib/server/userToolAccess';
import type { PageServerLoad } from './$types';

/**
 * Invisible Pack Lab (`/packs`, `docs/design/pack-template.md` §6): a pack game's shelf, rarity
 * ladder, look, words and opening, which are the `pack` block of the game config. The page opens the
 * same resolved doc `/config` does and saves it through the same `PUT /api/game-config` under the
 * same lease (`gameConfig`), so the load demands the Game Config grant as well as this tool's.
 *
 * For a project of another family the load still runs (the `(app)` layout only swaps what renders
 * for its hidden-tool notice), so it returns no config and reads nothing.
 */
export const load: PageServerLoad = async ({ locals, cookies, parent, url }) => {
	if (!locals.user) throw redirect(303, '/login');
	const { tools } = await parent();
	const roleOverrides = await getRoleOverrides(locals.user.role);
	const userOverrides = await getToolOverrides(locals.user.id);
	if (!roleHasTool(locals.user.role, 'packs', roleOverrides, userOverrides)) {
		throw error(403, 'Your role does not have access to Invisible Pack Lab.');
	}
	if (!roleHasTool(locals.user.role, 'gameConfig', roleOverrides, userOverrides)) {
		throw error(
			403,
			'Invisible Pack Lab edits the game config, which needs access to Invisible Game Config.',
		);
	}

	const { clientKey, projectKey } = await resolveToolScope({
		url,
		sessionToken: cookies.get(SESSION_COOKIE),
		user: locals.user,
	});

	const gameType = await projectGameType(projectKey);
	const base = { clientKey, projectKey, gameType, tools };
	if (projectFamily(projectKey, gameType) !== 'pack') {
		return {
			...base,
			projectName: projectKey,
			doc: null,
			source: 'template' as const,
			etag: null,
			templateDefault: null,
		};
	}
	const [{ doc, source, etag }, name] = await Promise.all([
		resolveGameConfig(clientKey, projectKey, gameType),
		projectName(projectKey),
	]);

	return {
		...base,
		projectName: name,
		doc,
		source,
		etag,
		templateDefault: gameConfigDefaultFor(gameType),
	};
};
