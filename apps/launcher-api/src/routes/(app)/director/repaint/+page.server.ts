import { error, redirect } from '@sveltejs/kit';
import { DEFAULT_GAME_KIND } from 'constants-shared/gameKinds';
import { emptyRepaintDoc } from '$lib/repaint';
import {
	keyComponentDefaultsById,
	listComponentDefaults,
} from '$lib/server/componentDefaultsStorage';
import { listComponentsWithEtags } from '$lib/server/componentStorage';
import { currentRepaint, loadRepaintDoc } from '$lib/server/director/repaint';
import { repaintCopies, repaintSourceOf } from '$lib/server/director/repaintStore';
import { loadDocWithEtag } from '$lib/server/editorStorage';
import { resolveGameConfig } from '$lib/server/gameConfigDefaults';
import { gridDimensionsOf } from '$lib/server/gridDimensions';
import { resolveLayoutProfile } from '$lib/server/layoutProfile';
import { listProjectAssets } from '$lib/server/projectAssets';
import { projectPrefix } from '$lib/server/projectPaths';
import {
	accessibleProjectsWithClient,
	canAccessProject,
	storedProjectGameType,
} from '$lib/server/projects';
import { loadCustomElementFx } from '$lib/server/shaderStorage';
import { loadPublishedSymbolDefaults, symbolDefaultsFor } from '$lib/server/symbolDefaults';
import { loadSymbolsDoc } from '$lib/server/symbolsStorage';
import { requireProjectScope, resolveToolScope } from '$lib/server/toolScope';
import { SESSION_COOKIE } from '$lib/server/auth';
import type { PageServerLoad } from './$types';

/** A canvas page, as the Scene Editor's: it is only ever drawn in the browser. */
export const ssr = false;

/**
 * Director's Repaint tab (ADR-0016 §1). It shows the GAME, and its choices come from the game's
 * repaint copy, where they are saved. A link to a copy opens the game it was made from.
 */
export const load: PageServerLoad = async ({ locals, cookies, parent, url }) => {
	const { user } = locals;
	if (!user) throw redirect(303, '/login');
	const { tools } = await parent();
	if (!tools.some((t) => t.id === 'director')) {
		throw error(403, 'Your role does not have access to Invisible Director.');
	}
	const { clientKey, projectKey } = await resolveToolScope({
		url,
		sessionToken: cookies.get(SESSION_COOKIE),
		user,
	});
	const source = await repaintSourceOf(projectKey);
	if (source && (await canAccessProject(user.id, user.role, source))) {
		throw redirect(303, `/director/repaint?project=${encodeURIComponent(source)}`);
	}

	const kind = (await storedProjectGameType(projectKey)) ?? DEFAULT_GAME_KIND;
	const [
		{ doc },
		assets,
		componentEntries,
		storedDefaults,
		symbolsDoc,
		publishedSymbolDefaults,
		customElementFx,
		inherited,
		repaint,
		projects,
		copies,
	] = await Promise.all([
		loadDocWithEtag(clientKey, projectKey, kind),
		listProjectAssets(clientKey, projectKey),
		listComponentsWithEtags({ projectKey }),
		listComponentDefaults(projectKey),
		loadSymbolsDoc(clientKey, projectKey),
		loadPublishedSymbolDefaults(clientKey, projectKey),
		loadCustomElementFx(clientKey, projectKey),
		resolveLayoutProfile(),
		currentRepaint(projectKey),
		accessibleProjectsWithClient(user.id, user.role),
		repaintCopies(),
	]);
	const gameType = doc.gameType ?? kind;
	const { doc: gameConfig } = await resolveGameConfig(clientKey, projectKey, gameType);
	const components = componentEntries.map((e) => e.def);
	const copy = repaint?.ready ? await requireProjectScope(user, repaint.copyKey) : null;
	const saved = copy
		? await loadRepaintDoc(copy.clientKey, copy.projectKey)
		: { doc: emptyRepaintDoc(), etag: null };

	return {
		clientKey,
		projectKey,
		root: `${projectPrefix(clientKey, projectKey)}/`,
		doc,
		assets,
		components,
		componentDefaults: keyComponentDefaultsById(
			storedDefaults,
			components.map((c) => c.id),
		),
		symbolDefaults: publishedSymbolDefaults ?? symbolDefaultsFor(gameType),
		symbolsDoc,
		customElementFx,
		gridDimensions: gridDimensionsOf(gameConfig) ?? null,
		layoutProfile: doc.layoutProfile ?? inherited.profile,
		copyKey: copy?.projectKey ?? null,
		/** Making the copy makes a project, which takes Game Maker as its Duplicate does. */
		canCopy: tools.some((t) => t.id === 'gameMaker'),
		repaint: saved,
		games: projects
			.filter((p) => !copies.has(p.key))
			.map((p) => ({ key: p.key, name: p.name, client: p.clientName })),
	};
};
