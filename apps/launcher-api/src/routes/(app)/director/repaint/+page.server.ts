import { error, redirect } from '@sveltejs/kit';
import { DEFAULT_GAME_KIND } from 'constants-shared/gameKinds';
import { emptyRepaintDoc } from '$lib/repaint';
import { resolvePack } from 'game-config';
import { isApplied } from '$lib/repaintApply';
import { takeOffCards } from '$lib/repaintCards';
import { emptyRepaintPaint } from '$lib/repaintPaint';
import {
	keyComponentDefaultsById,
	listComponentDefaults,
} from '$lib/server/componentDefaultsStorage';
import { currentRepaint, loadRepaintDoc } from '$lib/server/director/repaint';
import { readLights } from '$lib/server/director/repaintLights';
import { readBoardOffer } from '$lib/server/director/repaintBoard';
import { readOriginal } from '$lib/server/director/repaintOriginal';
import { loadPaint } from '$lib/server/director/repaintPaint';
import { repaintCopies, repaintSourceOf } from '$lib/server/director/repaintStore';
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

/** The game's soft lights and shadows, which only their pixels tell. */
const lightsOf = async ({ doc, components, componentDefaults, root }: Stage): Promise<string[]> => [
	...(await readLights({
		scenes: doc.scenes,
		components: new Map(components.map((c) => [c.id, c])),
		componentDefaults,
		root,
	})),
];

type Stage = Awaited<ReturnType<typeof readStage>>;

/** What the canvas needs to draw a project; a repaint applied to it is read past. */
async function readStage(clientKey: string, projectKey: string, kind: string) {
	const [
		{ doc, components: componentEntries, applied },
		assets,
		storedDefaults,
		symbolsDoc,
		publishedSymbolDefaults,
		customElementFx,
	] = await Promise.all([
		readOriginal(clientKey, projectKey, kind),
		listProjectAssets(clientKey, projectKey),
		listComponentDefaults(projectKey),
		loadSymbolsDoc(clientKey, projectKey),
		loadPublishedSymbolDefaults(clientKey, projectKey),
		loadCustomElementFx(clientKey, projectKey),
	]);
	const gameType = doc.gameType ?? kind;
	const { doc: gameConfig } = await resolveGameConfig(clientKey, projectKey, gameType);
	const components = componentEntries.map((e) => e.def);
	return {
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
		/** A pack game's wrappers and card back, as its config had them before a repaint. */
		pack:
			gameConfig?.family === 'pack'
				? resolvePack(takeOffCards(gameConfig.pack, applied?.cards).block)
				: null,
		applied: isApplied(applied) ? applied : null,
	};
}

/**
 * Director's Repaint tab (ADR-0016 §1). It is about the GAME, whose pieces it lists; the choices and
 * the paint are kept on the game's repaint copy. The canvas draws the game ("Before") or, with
 * `?view=after` on the copy's own link, the copy. A plain link to a copy opens the game.
 */
export const load: PageServerLoad = async ({ locals, cookies, parent, url }) => {
	const { user } = locals;
	if (!user) throw redirect(303, '/login');
	const { tools } = await parent();
	if (!tools.some((t) => t.id === 'director')) {
		throw error(403, 'Your role does not have access to Invisible Director.');
	}
	const opened = await resolveToolScope({
		url,
		sessionToken: cookies.get(SESSION_COOKIE),
		user,
	});
	const source = await repaintSourceOf(opened.projectKey);
	const isCopy = source !== null && (await canAccessProject(user.id, user.role, source));
	const after = isCopy && url.searchParams.get('view') === 'after';
	if (isCopy && !after) {
		throw redirect(303, `/director/repaint?project=${encodeURIComponent(source)}`);
	}
	const { clientKey, projectKey } = after ? await requireProjectScope(user, source) : opened;

	const kind = (await storedProjectGameType(projectKey)) ?? DEFAULT_GAME_KIND;
	const canBoard = tools.some((t) => t.id === 'board');
	const [game, copyStage, inherited, repaint, projects, copies, board] = await Promise.all([
		readStage(clientKey, projectKey, kind),
		after ? readStage(opened.clientKey, opened.projectKey, kind) : null,
		resolveLayoutProfile(),
		currentRepaint(projectKey),
		accessibleProjectsWithClient(user.id, user.role),
		repaintCopies(),
		canBoard ? readBoardOffer(clientKey, projectKey) : [],
	]);
	const [lights, copy] = await Promise.all([
		lightsOf(game),
		repaint?.ready ? requireProjectScope(user, repaint.copyKey) : null,
	]);
	const [saved, { paint }] = copy
		? await Promise.all([
				loadRepaintDoc(copy.clientKey, copy.projectKey),
				loadPaint(copy.clientKey, copy.projectKey),
			])
		: [{ doc: emptyRepaintDoc(), etag: null }, { paint: emptyRepaintPaint() }];

	return {
		clientKey,
		projectKey,
		game,
		lights,
		/** What the canvas draws: the game, or its copy. */
		stage: copyStage ?? game,
		after,
		layoutProfile: game.doc.layoutProfile ?? inherited.profile,
		copyKey: copy?.projectKey ?? null,
		/** Apply and Undo change the game's screens, as the Scene Editor does. */
		canApply: tools.some((t) => t.id === 'editor'),
		/** Making the copy makes a project, which takes Game Maker as its Duplicate does. */
		canCopy: tools.some((t) => t.id === 'gameMaker'),
		repaint: saved,
		paint,
		/** The sections of the game's concept board that are marked for a repaint. */
		board,
		canBoard,
		games: projects
			.filter((p) => !copies.has(p.key))
			.map((p) => ({ key: p.key, name: p.name, client: p.clientName })),
	};
};
