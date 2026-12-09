import { error, fail, redirect } from '@sveltejs/kit';
import { roleHasTool } from '$lib/roles';
import { SESSION_COOKIE, setActiveProjectKey } from '$lib/server/auth';
import { partnerButtons } from '$lib/partnerLaunch';
import { ENV } from '$lib/server/env';
import {
	DEFAULT_PROJECT_KEY,
	canAccessProject,
	getOrMintReadToken,
	getPartnerLaunch,
} from '$lib/server/projects';
import { withGameServerLinks } from '$lib/server/gameLinks';
import type { Game } from '$lib/server/db/schema';
import { listGamesForProject } from '$lib/server/games';
import { partnerProfileIds } from '$lib/server/partnerRgs';
import { getInstallPaths, setInstallPath } from '$lib/server/toolInstalls';
import { getRoleOverrides } from '$lib/server/roleToolAccess';
import { getToolOverrides } from '$lib/server/userToolAccess';
import type { Actions, PageServerLoad } from './$types';

/** A game's partner card: where its ▶ Partner launch goes and what it is played as there. */
export interface HomePartnerCard {
	href: string;
	profile: string;
	gameId: string;
}

/**
 * The partner card of each game whose project is set to play on a partner (Game Maker's
 * "Partner…"), the same launch as Game Maker's ▶ Partner. A card that exists is published, and a
 * failed read only leaves that game without a partner card.
 */
async function partnerCards(list: readonly Game[]): Promise<Record<string, HomePartnerCard>> {
	const profiles = partnerProfileIds(ENV.PARTNER_RGS);
	if (!profiles.length) return {};
	const out: Record<string, HomePartnerCard> = {};
	await Promise.all(
		list.map(async (game) => {
			if (!game.projectKey) return;
			const partner = await getPartnerLaunch(game.projectKey).catch(() => null);
			const buttons = partnerButtons({
				key: game.key,
				partner,
				profiles,
				published: true,
				latestDelivery: null,
			});
			if (!partner || !buttons) return;
			out[game.key] = {
				href: buttons.card.href,
				profile: partner.profile ?? profiles[0],
				gameId: partner.gameId,
			};
		}),
	);
	return out;
}

export const load: PageServerLoad = async ({ locals, parent }) => {
	if (!locals.user) throw redirect(303, '/login');
	// Reuse the layout's resolved + access-checked active project to scope games.
	const { activeProjectKey } = await parent();
	const games = await listGamesForProject(activeProjectKey);
	return {
		installPaths: await getInstallPaths(locals.user.id),
		games: await withGameServerLinks(games),
		// Keyed by game key: a second card that plays the game on its partner's RGS.
		partnerCards: await partnerCards(games),
		// The ACTIVE PROJECT's public read token, ridden along on game URLs (`&k=`)
		// so the game can fetch its scenes. Never the shared build/deploy token —
		// that grants read on every project, and this value reaches the page source
		// of every signed-in user regardless of role. Empty for an unknown project.
		gameReadToken: (await getOrMintReadToken(activeProjectKey)) ?? '',
	};
};

export const actions: Actions = {
	saveInstallPath: async ({ request, locals }) => {
		if (!locals.user) throw redirect(303, '/login');

		const data = await request.formData();
		const toolKey = String(data.get('toolKey') ?? '');
		const installPath = String(data.get('installPath') ?? '');

		if (!toolKey) return fail(400, { error: 'Missing tool.' });
		const roleOverrides = await getRoleOverrides(locals.user.role);
		const overrides = await getToolOverrides(locals.user.id);
		if (!roleHasTool(locals.user.role, toolKey, roleOverrides, overrides)) {
			throw error(403, 'Your role does not have access to that tool.');
		}

		await setInstallPath(locals.user.id, toolKey, installPath);
		return { saved: toolKey };
	},

	setProject: async ({ request, locals, cookies }) => {
		if (!locals.user) throw redirect(303, '/login');

		const data = await request.formData();
		const projectKey = String(data.get('projectKey') ?? '');

		if (!(await canAccessProject(locals.user.id, locals.user.role, projectKey))) {
			return fail(400, { action: 'setProject', error: 'No access to that project.' });
		}

		// Store null for the default so an unset session resolves to it naturally.
		const stored = projectKey === DEFAULT_PROJECT_KEY ? null : projectKey;
		await setActiveProjectKey(cookies.get(SESSION_COOKIE), stored);
		return { action: 'setProject', activeProjectKey: projectKey };
	},
};
