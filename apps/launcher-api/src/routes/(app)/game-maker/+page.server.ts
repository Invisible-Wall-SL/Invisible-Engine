import { error, fail, redirect } from '@sveltejs/kit';
import { DEFAULT_GAME_KIND } from 'constants-shared/gameKinds';
import {
	HOLD_AND_WIN_TEMPLATE_BASES,
	HOLD_AND_WIN_TEMPLATE_JACKPOTS,
	POTS_OVERLAY_PRESET_IDS,
	type PotsOverlayPresetId,
} from 'game-config';
import { readTransitionCue, transitionCueStatus } from 'engine-layout';
import { isCustomElementFxKind } from 'constants-shared/elementFx';
import { PROJECT_KEY_WORDS } from '$lib/projectKey';
import {
	ADMIN_PANEL_CAPABILITY,
	GAME_PUBLISH_CAPABILITY,
	roleHasCapability,
	roleHasTool,
} from '$lib/roles';
import { defaultPartnerAlias, SEGMENT_RE } from '$lib/partnerLaunch';
import { ENV } from '$lib/server/env';
import { listSealedVersions } from '$lib/server/partnerDelivery';
import { partnerProfileIds } from '$lib/server/partnerRgs';
import { mayTargetClient } from '$lib/accessRules';
import { SESSION_COOKIE, sessionIdFromToken } from '$lib/server/auth';
import { modeRouteOptions } from '$lib/bonusImport';
import type { AddOnOutcome } from '$lib/potsOverlayAddOn';
import { OWNER_ROLE } from '$lib/launcherGates';
import {
	clientExists,
	clientGrantsOf,
	listClients,
	mayCreateUnderClient,
} from '$lib/server/clients';
import {
	gameConfigDefaultFor,
	gameConfigPresetsFor,
	gameConfigSeedFor,
	holdAndWinCoinBoardSeed,
	holdAndWinEnhancementsSeed,
	holdAndWinTemplateSeed,
	isGameOutcome,
	isLinesPresetId,
	LINES_PRESET_IDS,
	resolveGameConfig,
} from '$lib/server/gameConfigDefaults';
import { offeredGameKinds, RETIRED_GAME_KINDS, selectableGameKinds } from '$lib/server/gameKinds';
import { loadDocWithEtag } from '$lib/server/editorStorage';
import { loadCustomElementFx } from '$lib/server/shaderStorage';
import { flowFiresTransitionWith } from '$lib/transitionCueFlow';
import { loadFlowV2Doc } from '$lib/server/flowV2Storage';
import { loadFlowV2LibraryWithEtag } from '$lib/server/flowV2LibraryStorage';
import type { FunctionLibraryDoc } from 'engine-flow-v2';
import { buildGameProfile } from '$lib/server/gameProfile';
import { mechanicFor } from 'engine-game/src/game/mechanic';
import { publishedOnline } from '$lib/server/gameLinks';
import { gameServerLink } from '$lib/server/onlineLaunch';
import { listGames } from '$lib/server/games';
import { capturingProjects, infoShotPublishCaptureOn } from '$lib/server/infoShotJobs';
import { currentPointer } from '$lib/server/publishedRuntime';
import { ProjectFolderTakenError, UNASSIGNED_CLIENT, editorDocKey } from '$lib/server/projectPaths';
import {
	addOnToolsMissing,
	applyPotsOverlayAddOn,
	cleanOverlayPresets,
} from '$lib/server/projectAddOn';
import { scaffoldProject } from '$lib/server/projectScaffold';
import {
	accessibleProjectsWithClient,
	createProject,
	isValidProjectKey,
	projectExists,
	projectKeyTaken,
} from '$lib/server/projects';
import { listAllObjects } from '$lib/server/r2';
import { getRoleOverrides } from '$lib/server/roleToolAccess';
import { engineStalenessIndex } from '$lib/server/engineStaleness';
import { loadTestServerManifest } from '$lib/server/testServerManifest';
import { loadSymbolsDoc } from '$lib/server/symbolsStorage';
import { getToolOverrides } from '$lib/server/userToolAccess';
import type { Actions, PageServerLoad } from './$types';

/**
 * Last-modified epoch ms of a project's `editor/scenes.json`, or `null` when it
 * doesn't exist yet. One list call per project (the prefix IS the full object key,
 * so it returns at most that single object) — cheap enough for the hub's project
 * list. Drives the publish confirmation's "scenes last edited …" line so a stale
 * publish is obvious. Never throws: an R2 hiccup degrades to `null` (unknown).
 */
async function scenesLastModified(clientKey: string, projectKey: string): Promise<number | null> {
	try {
		const key = editorDocKey(clientKey, projectKey);
		const objs = await listAllObjects(key);
		const hit = objs.find((o) => o.key === key);
		return hit && hit.lastModified > 0 ? hit.lastModified : null;
	} catch {
		return null;
	}
}

/** The newest sealed delivery for an alias, or null — none, an alias that cannot have any, or an R2
 *  error (which costs the ▶ Partner page button its enabled state, not the page). */
async function latestDelivery(alias: string): Promise<string | null> {
	if (!SEGMENT_RE.test(alias)) return null;
	try {
		return (await listSealedVersions(alias)).at(-1) ?? null;
	} catch {
		return null;
	}
}

/** Auth + role gate for the actions (the loader reuses the parent layout's `tools`). */
async function gate(locals: App.Locals): Promise<NonNullable<App.Locals['user']>> {
	if (!locals.user) throw redirect(303, '/login');
	const roleOverrides = await getRoleOverrides(locals.user.role);
	const overrides = await getToolOverrides(locals.user.id);
	if (!roleHasTool(locals.user.role, 'gameMaker', roleOverrides, overrides)) {
		throw error(403, 'Your role does not have access to Invisible Game Maker.');
	}
	return locals.user;
}

/**
 * The overlay presets the Create form offers, keyed like its pickers: a kind, `holdAndWin:on|off`
 * for the Hold and Win template's Jackpots choice, or `lines:<preset>` — what adds cleanly to the
 * config the new game starts from (its seed, else the kind's template, which the add-on resolves to).
 */
function createOverlayPresets(kinds: string[]): Record<string, PotsOverlayPresetId[]> {
	const out: Record<string, PotsOverlayPresetId[]> = {};
	for (const kind of kinds) {
		out[kind] = cleanOverlayPresets(gameConfigSeedFor(kind) ?? gameConfigDefaultFor(kind));
	}
	for (const jackpots of HOLD_AND_WIN_TEMPLATE_JACKPOTS) {
		out[`holdAndWin:${jackpots}`] = cleanOverlayPresets(holdAndWinTemplateSeed(jackpots));
	}
	out['holdAndWin:coinBoard'] = cleanOverlayPresets(holdAndWinCoinBoardSeed());
	out['holdAndWin:enhancements'] = cleanOverlayPresets(holdAndWinEnhancementsSeed());
	for (const preset of LINES_PRESET_IDS) {
		out[`lines:${preset}`] = cleanOverlayPresets(gameConfigSeedFor('lines', preset));
	}
	return out;
}

/** The create action's pots overlay add-on, with the endpoint's tool gate. */
async function createAddOn(
	user: NonNullable<App.Locals['user']>,
	sessionId: string,
	client: string,
	project: string,
	preset: PotsOverlayPresetId,
): Promise<AddOnOutcome> {
	const roleOverrides = await getRoleOverrides(user.role);
	const toolOverrides = await getToolOverrides(user.id);
	const missing = addOnToolsMissing(
		(tool) => roleHasTool(user.role, tool, roleOverrides, toolOverrides),
		false,
	);
	if (missing.length) {
		return {
			ok: false,
			status: 403,
			error: `The pots overlay was not added: it writes docs your role cannot edit (${missing.join(', ')}).`,
		};
	}
	try {
		return await applyPotsOverlayAddOn(client, project, { preset, sessionId });
	} catch (e) {
		console.error('pots overlay add-on on create failed:', e);
		const detail = e instanceof Error ? e.message : String(e);
		return {
			ok: false,
			status: 500,
			error: `The game was created, but the pots overlay was not added: ${detail}`,
		};
	}
}

export const load: PageServerLoad = async ({ locals, parent }) => {
	if (!locals.user) throw redirect(303, '/login');
	const { tools } = await parent();
	if (!tools.some((t) => t.id === 'gameMaker')) {
		throw error(403, 'Your role does not have access to Invisible Game Maker.');
	}
	const { role } = locals.user;

	const [
		clients,
		clientGrants,
		gameKinds,
		accessible,
		games,
		manifest,
		roleOverrides,
		toolOverrides,
		capturing,
	] = await Promise.all([
		listClients(),
		clientGrantsOf(locals.user.id),
		selectableGameKinds(),
		accessibleProjectsWithClient(locals.user.id, locals.user.role),
		listGames(),
		loadTestServerManifest(),
		getRoleOverrides(locals.user.role),
		getToolOverrides(locals.user.id),
		// The games a capture of feature pictures is running for: their card follows it. A list
		// that cannot be read costs that line, not the page.
		infoShotPublishCaptureOn()
			? capturingProjects().catch(() => new Set<string>())
			: new Set<string>(),
	]);

	// The "purge edge cache" fallback lever lives in /admin — only surface the link
	// to users who can actually use it (the same admin-panel capability publish needs).
	const canPurgeCache = roleHasCapability(
		locals.user.role,
		ADMIN_PANEL_CAPABILITY,
		roleOverrides,
		toolOverrides,
	);

	// Who may set a card's partner game: the Publish gate, as `/api/game-maker/partner` checks it.
	const canSetPartner = roleHasCapability(
		locals.user.role,
		GAME_PUBLISH_CAPABILITY,
		roleOverrides,
		toolOverrides,
	);
	// Only the profile KEYS of `PARTNER_RGS` reach the page — never an entry (it holds credentials).
	const partnerProfiles = partnerProfileIds(ENV.PARTNER_RGS);

	// Kind id → display name, for the profile's "what kind of game is this" chip.
	const kindNames = new Map(gameKinds.map((k) => [k.id, k.name]));

	// Engine-staleness signal: each game's last publish vs. the release time of the shared
	// runtime bundle it is served from — the "republish + reconcile, don't chase a ghost"
	// prompt. Resolved through the SHARED index so this badge and the bulk republish endpoint
	// (`/api/game-maker/publish-all`) can never disagree about which games are stale.
	const staleness = await engineStalenessIndex(manifest);

	// Which projects already have a registered (published) game + its launch URL,
	// so the page can show "Re-publish" + the current play link.
	const gamesByKey = new Map(games.map((g) => [g.key, g]));
	// The shared Flow function library, read at most once for the page (a `transition` cue row's
	// chip looks through the functions a flow calls).
	let flowLibrary: Promise<FunctionLibraryDoc | null> | undefined;
	const sharedFlowLibrary = (): Promise<FunctionLibraryDoc | null> =>
		(flowLibrary ??= loadFlowV2LibraryWithEtag()
			.then((r) => r.lib)
			.catch(() => null));
	const projects = await Promise.all(
		accessible.map(async (p) => {
			const game = gamesByKey.get(p.key);
			// Resolve the R2 client slug the same way every tool does (UNASSIGNED_CLIENT
			// when the project has no client) so the scenes-doc key matches the editor.
			const clientKey = p.clientKey ?? UNASSIGNED_CLIENT;

			const entry = manifest.games[p.key];
			const engine = staleness.for(p.key, Boolean(game));

			// The card's "what IS this game" summary. Three extra R2 reads per project (the config,
			// the symbols doc and the layout doc); everything else is already in hand. The loaders
			// degrade to a usable value rather than throwing, so one unreadable doc costs a chip, not
			// the page.
			const [config, symbols, pointer, layout] = await Promise.all([
				resolveGameConfig(clientKey, p.key, p.gameType),
				loadSymbolsDoc(clientKey, p.key),
				// The published snapshots players boot (+ the ones a rollback can return to). Null for
				// a game never published, or last published before snapshots existed.
				game ? currentPointer(clientKey, p.key).catch(() => null) : null,
				// The layout doc, for the transition-cue chips — the plain read,
				// not the ship-path `loadDoc` (which repairs atlas refs on the way); degraded to "no
				// doc" rather than failing the page.
				loadDocWithEtag(clientKey, p.key, p.gameType)
					.then((r) => r.doc)
					.catch(() => null),
			]);
			// The `transition` cue's row names a shader graph: whether it compiles decides the chip, as
			// it decides the game (Invisible Shader Graph 8e) — compiled only for such a project.
			const cueKind = layout ? readTransitionCue(layout)?.kind : undefined;
			const compiledKinds = new Set<string>(
				isCustomElementFxKind(cueKind)
					? (await loadCustomElementFx(clientKey, p.key)).map((e) => e.spec.kind)
					: [],
			);
			// The row plays only if the flow fires `transition`: a stored flow that never does gets a
			// warning chip (read only for a project whose row is on).
			const chips = layout
				? { transitionCue: transitionCueStatus(layout, (kind) => compiledKinds.has(kind)) }
				: null;
			const transitionCueUnfired =
				chips?.transitionCue === 'screen' &&
				(await flowFiresTransitionWith(
					await loadFlowV2Doc(clientKey, p.key).catch(() => null),
					sharedFlowLibrary,
				)) === false;
			const profile = buildGameProfile({
				gameTypeId: p.gameType,
				gameTypeName: kindNames.get(p.gameType) ?? p.gameType,
				config: config.doc,
				configSource: config.source,
				symbols,
				runtimeId: engine.runtimeId,
				protocol: entry?.protocol ?? null,
				layout: chips ? { ...chips, transitionCueUnfired } : null,
			});
			// An online game's links name its game server, or say why they cannot join a room.
			const link = game
				? gameServerLink(
						game.url,
						config.doc,
						p.key,
						mechanicFor(config.doc).room && (await publishedOnline(p.key).catch(() => false)),
						ENV.GAME_SERVER_URL,
					)
				: null;

			return {
				key: p.key,
				name: p.name,
				clientKey: p.clientKey,
				clientName: p.clientName,
				gameType: p.gameType,
				profile,
				// The card offers "＋ Coin overlay" without a dropping one, and "fill in its parts" with one.
				hasPotsOverlay: Boolean(config.doc?.coinOverlay?.drops),
				/** The overlay presets that add cleanly to this game's config. */
				overlayPresets: cleanOverlayPresets(config.doc),
				/** The routes "Add a bonus mode…" can point at the new mode. */
				modeRoutes: modeRouteOptions(config.doc, p.gameType),
				/** Bonuses imported from another project, for "Re-sync". */
				imports: (config.doc?.imports ?? []).map((i) => ({
					mode: i.mode,
					project: i.importedFrom.project,
					at: i.importedFrom.at,
				})),
				published: Boolean(game),
				capturingPictures: capturing.has(p.key),
				url: link?.url ?? null,
				launchRefusal: link?.refusal ?? null,
				partner: p.partnerLaunch,
				/** The alias `on=partner` looks deliveries up under when the card names none. */
				partnerDefaultAlias: defaultPartnerAlias(game?.name ?? p.name),
				/** The newest sealed delivery for that alias — read only for a project with a partner. */
				partnerLatestDelivery: p.partnerLaunch
					? await latestDelivery(p.partnerLaunch.alias ?? defaultPartnerAlias(game?.name ?? p.name))
					: null,
				// Publish-confirmation signal: when the project's scenes were last edited.
				scenesUpdatedAt: await scenesLastModified(clientKey, p.key),
				// Engine-staleness: true when a newer runtime shipped after this game's last
				// publish. `engineComparable` distinguishes "up to date" from "unknown" for the UI.
				engineStale: engine.stale,
				engineComparable: engine.comparable,
				runtimeId: engine.runtimeId,
				runtimeReleasedAt: engine.runtimeReleasedAt,
				publishedAt: engine.publishedAt,
				versions: pointer,
			};
		}),
	);

	return {
		// Only the clients this user may create a game under (the create + duplicate pickers).
		clients: clients
			.filter((c) => mayTargetClient(role, c.key, clientGrants))
			.map((c) => ({ key: c.key, name: c.name })),
		gameKinds,
		/** The kinds Create offers: every kind but a retired one (`bookOf`). */
		createKinds: offeredGameKinds(gameKinds),
		projects,
		canPurgeCache,
		canSetPartner,
		partnerProfiles,
		// A version shipped past the flow gate goes live again only for the owner role (see the
		// rollback route), so the page hides that "Make live" from everyone else.
		isOwner: role === OWNER_ROLE,
		createOverlayPresets: createOverlayPresets(gameKinds.map((k) => k.id)),
		/** A lines game may start from a preset: the Book of Thermopylae (book-feature Phase 5c). */
		linesPresets: gameConfigPresetsFor('lines').map(({ id, label }) => ({ id, label })),
	};
};

export const actions: Actions = {
	create: async ({ request, cookies, locals }) => {
		const user = await gate(locals);
		const data = await request.formData();
		const key = String(data.get('key') ?? '')
			.toLowerCase()
			.trim();
		const name = String(data.get('name') ?? '').trim();
		const rawClient = String(data.get('clientKey') ?? '').trim();
		const clientKey = rawClient === '' ? null : rawClient;
		const rawGameType = String(data.get('gameType') ?? '').trim();
		const rawJackpots = String(data.get('holdAndWinJackpots') ?? '').trim();
		const rawBase = String(data.get('holdAndWinBase') ?? '').trim();
		const rawLinesPreset = String(data.get('linesPreset') ?? '').trim();
		const rawOverlay = String(data.get('potsOverlayPreset') ?? '').trim();
		const rawOutcome = String(data.get('outcome') ?? '').trim();

		if (!isValidProjectKey(key)) {
			return fail(400, { action: 'create', error: PROJECT_KEY_WORDS });
		}
		if (!name) return fail(400, { action: 'create', error: 'Name is required.' });
		const known = new Set((await selectableGameKinds()).map((k) => k.id));
		if (rawGameType !== '' && !known.has(rawGameType)) {
			return fail(400, { action: 'create', error: 'Unknown game kind.' });
		}
		if (RETIRED_GAME_KINDS.has(rawGameType)) {
			return fail(400, {
				action: 'create',
				error: 'A Book-of game is now Lines with the Book of Thermopylae preset.',
			});
		}
		// The kind the project is created as: an empty one is the default kind.
		const kind = rawGameType !== '' ? rawGameType : DEFAULT_GAME_KIND;
		const linesPreset = isLinesPresetId(rawLinesPreset) ? rawLinesPreset : undefined;
		if (rawLinesPreset !== '' && (kind !== 'lines' || !linesPreset)) {
			return fail(400, {
				action: 'create',
				error: kind === 'lines' ? 'Unknown lines preset.' : 'A lines preset needs a Lines game.',
			});
		}
		// Who decides a match-3 game's result (game-families §6.1). None asked ⇒ the rules game, as
		// before, so a caller that sends no outcome gets what it always got.
		const outcome = isGameOutcome(rawOutcome) ? rawOutcome : undefined;
		if (rawOutcome !== '' && (kind !== 'match3' || !outcome)) {
			return fail(400, {
				action: 'create',
				error:
					kind === 'match3'
						? 'The result is decided by the RGS or by the rules.'
						: 'Only a match-3 game asks who decides the result.',
			});
		}
		// The plain Hold and Win (bonus-games §0): jackpots on unless asked off. Pots and Collector are
		// coin overlay styles, added on the card with "＋ Coin overlay…".
		const holdAndWinJackpots = HOLD_AND_WIN_TEMPLATE_JACKPOTS.find((j) => j === rawJackpots);
		if (rawGameType === 'holdAndWin' && rawJackpots !== '' && !holdAndWinJackpots) {
			return fail(400, { action: 'create', error: 'Jackpots must be on or off.' });
		}
		// The base game (hold-and-win-coin-board): a lines game unless asked for the coin board only
		// or the collector bonus with enhancements (hold-and-win-enhancements), whose templates have
		// their jackpots on.
		const holdAndWinBase = HOLD_AND_WIN_TEMPLATE_BASES.find((b) => b === rawBase);
		if (rawGameType === 'holdAndWin' && rawBase !== '' && !holdAndWinBase) {
			return fail(400, {
				action: 'create',
				error: 'Base game must be a lines game, the coin board or collector + enhancements.',
			});
		}
		if (holdAndWinBase === 'coinBoard' && holdAndWinJackpots === 'off') {
			return fail(400, { action: 'create', error: 'The coin board template has its jackpots on.' });
		}
		if (holdAndWinBase === 'enhancements' && holdAndWinJackpots === 'off') {
			return fail(400, {
				action: 'create',
				error: 'The collector + enhancements template has its jackpots on.',
			});
		}
		const potsOverlayPreset = POTS_OVERLAY_PRESET_IDS.find((id) => id === rawOverlay);
		if (rawOverlay !== '' && !potsOverlayPreset) {
			return fail(400, { action: 'create', error: 'Unknown pots overlay preset.' });
		}
		if (await projectExists(key)) {
			return fail(400, { action: 'create', error: 'A project with that key exists.' });
		}
		// A soft-deleted row still holds the primary key — insert would 500. Say why.
		if (await projectKeyTaken(key)) {
			return fail(400, {
				action: 'create',
				error: `"${key}" is a deleted project. An admin can restore or purge it in /admin.`,
			});
		}
		if (clientKey !== null && !(await clientExists(clientKey))) {
			return fail(400, { action: 'create', error: 'Unknown client.' });
		}
		if (!(await mayCreateUnderClient(user.id, user.role, clientKey))) {
			return fail(403, { action: 'create', error: 'You do not have access to that client.' });
		}

		try {
			await createProject(key, name, clientKey, rawGameType !== '' ? rawGameType : undefined);
		} catch (e) {
			if (e instanceof ProjectFolderTakenError) {
				return fail(400, { action: 'create', error: e.message });
			}
			throw e;
		}
		await scaffoldProject(clientKey ?? UNASSIGNED_CLIENT, key, {
			holdAndWinJackpots: rawGameType === 'holdAndWin' ? (holdAndWinJackpots ?? 'on') : undefined,
			holdAndWinBase: rawGameType === 'holdAndWin' ? holdAndWinBase : undefined,
			linesPreset,
			outcome,
		});
		// The add-on runs on the scaffolded project exactly as the card's "＋ Pots overlay" does, so a
		// new game and an existing one get the same parts. The game exists by now, so a refusal or a
		// failure is reported beside it rather than failing the create.
		const addOn = potsOverlayPreset
			? await createAddOn(
					user,
					(await sessionIdFromToken(cookies.get(SESSION_COOKIE))) ?? '',
					clientKey ?? UNASSIGNED_CLIENT,
					key,
					potsOverlayPreset,
				)
			: null;
		return {
			action: 'create',
			ok: `Created project ${key}${addOn?.ok ? ' with the coin overlay' : ''}.`,
			createdKey: key,
			addOn,
		};
	},
};
