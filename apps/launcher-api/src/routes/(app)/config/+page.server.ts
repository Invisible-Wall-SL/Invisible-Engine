import { error, redirect } from '@sveltejs/kit';
import { defaultPartnerAlias, type PartnerLaunch } from '$lib/partnerLaunch';
import { pickSheetsFrom } from '$lib/pickSheets';
import { roleHasTool } from '$lib/roles';
import { SESSION_COOKIE } from '$lib/server/auth';
import { listComponents } from '$lib/server/componentStorage';
import { loadDocWithEtag } from '$lib/server/editorStorage';
import { ENV } from '$lib/server/env';
import { partnerRgsRefusal } from '$lib/server/familyGate';
import { loadRenderableFonts } from '$lib/server/fonts';
import { listInfoShots } from '$lib/server/infoShotsStorage';
import { listClips } from '$lib/server/flipbookStorage';
import { getGame } from '$lib/server/games';
import {
	gameConfigDefaultFor,
	gameConfigPresetsFor,
	resolveGameConfig,
	templateIsBuiltIn,
} from '$lib/server/gameConfigDefaults';
import { partnerProfileIds } from '$lib/server/partnerRgs';
import { listProjectAssets } from '$lib/server/projectAssets';
import { getPartnerLaunch, projectGameType, projectName } from '$lib/server/projects';
import { fetchServerPaylines, projectServerGameKeys } from '$lib/server/rgsConfig';
import { getRoleOverrides } from '$lib/server/roleToolAccess';
import { loadPublishedSymbolDefaults, symbolDefaultsFor } from '$lib/server/symbolDefaults';
import { loadSymbolsDoc } from '$lib/server/symbolsStorage';
import { loadTestServerManifest } from '$lib/server/testServerManifest';
import { resolveToolScope } from '$lib/server/toolScope';
import { getToolOverrides } from '$lib/server/userToolAccess';
import { configSectionsOf } from 'game-config';
import type { PageServerLoad } from './$types';
import { infoImageOf, infoSymbolArt, type InfoImage, type InfoSymbolArt } from './infoPictures';

/** The project's partner launch as `/config` shows it, read-only: the Game Maker card owns it. */
export interface ConfigPartnerView {
	/** The stored launch, or null when the project is not set to play on a partner. */
	launch: PartnerLaunch | null;
	/** The `PARTNER_RGS` profile a launch uses: the stored one, else the only one configured. */
	profile: string | null;
	/** The delivery alias `on=partner` looks up: the stored one, else the card's name. */
	alias: string;
	/** Why a ▶ Partner launch of this config is refused, or null. */
	refusal: string | null;
}
import { pageIssues, screensProjection } from './pageDoc';

/**
 * Invisible Game Config (`/config`) — author the project's GAME MATH CONTRACT: the symbol
 * dictionary + paytable, paylines, grid, bet modes, and identity/RTP.
 * It replaces the ONE compiled `apps/lines/src/game/config.ts` that every online project shares.
 *
 * Paylines are server-authoritative at runtime, so the Paylines panel PREVIEWS the RGS's real line
 * set (`serverPaylines`, fetched best-effort below) instead of the saved doc; only the per-line
 * colour is authored. Reel strips are server-defined / auto-generated at runtime and no longer shown.
 *
 * The page opens on the RESOLVED config: the project's authored doc if it has one, otherwise its
 * game-type template default. `source` tells the author which they are looking at (so "edit" vs
 * "adopt the template" is never ambiguous), and `etag` is the save precondition — `null` when the
 * project has never authored, which correctly asks R2 to CREATE rather than overwrite on first save.
 *
 * See `docs/design/invisible-game-config.md`.
 */
export const load: PageServerLoad = async ({ locals, cookies, parent, url }) => {
	if (!locals.user) throw redirect(303, '/login');
	const { tools } = await parent();
	// Defensive parity with the other tool routes: the parent layout already resolved the effective
	// manifest, but re-check with overrides so a per-user revoke is honoured.
	const roleOverrides = await getRoleOverrides(locals.user.role);
	const userOverrides = await getToolOverrides(locals.user.id);
	if (!roleHasTool(locals.user.role, 'gameConfig', roleOverrides, userOverrides)) {
		throw error(403, 'Your role does not have access to Invisible Game Config.');
	}

	const { clientKey, projectKey } = await resolveToolScope({
		url,
		sessionToken: cookies.get(SESSION_COOKIE),
		user: locals.user,
	});

	const gameType = await projectGameType(projectKey);
	// The fonts the Game info section's coded page can be drawn in: the project's web fonts and the
	// library's, by CSS family (the name the game's font loader registers each face under). The
	// font export ships the same list. A bitmap font cannot draw the coded page's `<Text>`.
	const infoFontsRead = loadRenderableFonts(clientKey, projectKey).then(
		(rows) =>
			[
				...new Set((rows ?? []).filter((r) => r.font.kind === 'web').map((r) => r.font.name)),
			].sort(),
		() => [],
	);

	const configRead = resolveGameConfig(clientKey, projectKey, gameType);
	// Each symbol's static art, for the Game info card's picture thumbnails (a rule's picture is a
	// symbol or an atlas region): the symbols doc's static cell over the project's published
	// defaults, else its kind's — what Invisible Symbols shows. Only a config with that card (the
	// slots) pays the two reads, which start as soon as the config is read, beside the listings
	// below; a failed read leaves the thumbnails as the symbols' ids.
	const symbolArtRead = configRead
		.then(async ({ doc: config }): Promise<Record<string, InfoSymbolArt>> => {
			if (!config || !configSectionsOf(config).has('paylines')) return {};
			const [authored, published] = await Promise.all([
				loadSymbolsDoc(clientKey, projectKey),
				loadPublishedSymbolDefaults(clientKey, projectKey),
			]);
			return infoSymbolArt(
				Object.keys(config.symbols),
				(published ?? symbolDefaultsFor(gameType)).symbols,
				authored.symbols,
			);
		})
		.catch((): Record<string, InfoSymbolArt> => ({}));
	// The project's info images, for the same card's picture picker (its Images tab), for the
	// captured feature shots its rules default to and for the warning on a rule whose image is
	// gone. One read of the folder's index, started with the reads above; `null` when it fails,
	// so the page neither lists nor warns from a guess.
	const infoImagesRead = configRead
		.then(async ({ doc: config }): Promise<InfoImage[] | null> => {
			if (!config || !configSectionsOf(config).has('paylines')) return [];
			const shots = await listInfoShots(clientKey, projectKey);
			return shots.flatMap((shot) => infoImageOf(shot) ?? []);
		})
		.catch((): InfoImage[] | null => null);

	const [{ doc, source, etag }, name, components, assets, partnerLaunch, card] = await Promise.all([
		configRead,
		projectName(projectKey),
		// The component palette (built-ins + shared + this project's, project shadowing shared) — the
		// SAME source the Scene Editor lists, so the per-mode "Card" picker offers exactly the ids a
		// scene can mount (e.g. the built-in `featureCard`). Read-only; slimmed to id/name so the page
		// never ships the whole authored trees.
		listComponents({ projectKey }),
		// The project's editor assets — same read-only source the Scene Editor uses — so the per-mode
		// "Card graphics" section can offer the SAME visual pickers: an art/region picker for `image`
		// params (atlas-manifest + sheet frames) and a rig-bundle picker for `spine` params. The R2
		// reads are the shared `listProjectAssets` helper; we slim the result to what the pickers need.
		listProjectAssets(clientKey, projectKey),
		// The partner launch is read at every ▶ Partner click, never baked, so a failed read only
		// hides the card here.
		getPartnerLaunch(projectKey).catch(() => null),
		// The game card's key IS the project key (`publishGame.ts`); its name is the default alias.
		getGame(projectKey).catch(() => undefined),
	]);

	const partnerProfiles = partnerProfileIds(ENV.PARTNER_RGS);
	const partner: ConfigPartnerView | null =
		partnerLaunch || partnerProfiles.length
			? {
					launch: partnerLaunch,
					profile:
						partnerLaunch?.profile ?? (partnerProfiles.length === 1 ? partnerProfiles[0] : null),
					alias: partnerLaunch?.alias ?? defaultPartnerAlias(card?.name ?? name ?? projectKey),
					refusal: partnerRgsRefusal(doc),
				}
			: null;

	// What a character sheet's view is checked against: the projection of the project's screens,
	// read as Invisible Characters reads it (`/api/characters/whole`). Only an arcade config can
	// hold a sheet, so no other project pays the read; a layout that cannot be read means the view
	// is not checked against a screen, as in the save.
	const projection = doc?.arcade
		? await loadDocWithEtag(clientKey, projectKey).then(
				(layout) => (layout.corrupt ? undefined : screensProjection(layout.doc.scenes)),
				() => undefined,
			)
		: undefined;

	// The Flipbook clips a zone family may be drawn with (the Zone art card): only an arcade config
	// has zones, so no other project pays the listing. A failed listing offers no clip.
	const clips = doc?.arcade
		? await listClips(clientKey, projectKey).then(
				(rows) =>
					rows.map((c) => ({
						id: c.id,
						name: c.name,
						assetKey: c.assetKey,
						firstFrame: c.firstFrame,
					})),
				() => [],
			)
		: [];

	// The template default the "Reset to template default" action restores. Sent even when the
	// project is already on it (source === 'template') so the button works after any edit without a
	// round-trip. Null only if the generated defaults are broken (see `gameConfigDefaults.ts`).
	const templateDefault = gameConfigDefaultFor(gameType);

	// The game is server-authoritative for paylines at runtime, so the Paylines panel previews the
	// RGS's REAL lines instead of the saved doc's. The game key IS the project key verbatim (see
	// `publishGame.ts`). Only probe when the project actually has a mock RGS registered in the test-
	// server manifest — otherwise there's nothing to reach, so skip and let the page fall back to the
	// saved doc. Best-effort: `fetchServerPaylines` never throws and returns `null` on any failure, so
	// this can't block or fail the page.
	//
	// `serverGameKeys` — every published game whose RGS plays this project's math — only decides
	// whether the paytable's "Import from server" button is live; the import itself re-resolves them.
	let serverPaylines: number[][] | null = null;
	let serverGameKeys: string[] = [];
	try {
		const manifest = await loadTestServerManifest();
		if (manifest.games[projectKey]) {
			serverPaylines = await fetchServerPaylines(projectKey);
		}
		serverGameKeys = await projectServerGameKeys(projectKey, manifest).catch(() => []);
	} catch {
		// A manifest read hiccup must never break the config page — keep the saved-doc fallback.
		serverPaylines = null;
	}

	const infoImages = await infoImagesRead;

	return {
		clientKey,
		projectKey,
		projectName: name,
		gameType,
		tools,
		doc,
		source,
		etag,
		templateDefault,
		// Whether a never-saved project already plays that template — the banner says which.
		templateIsBuiltIn: templateIsBuiltIn(gameType),
		// A kind with several starting configs (`holdAndWin`: Pots / Classic / Collector) offers each
		// as a "Reset to preset"; empty for every other kind.
		presets: gameConfigPresetsFor(gameType),
		// The RGS's real payline set (server-authoritative at runtime), or `null` when the project has
		// no mock / the RGS was unreachable — the page renders the saved doc's lines in that case.
		serverPaylines,
		serverGameKeys,
		// Read-only here: which partner game ▶ Partner plays this project as (set on Game Maker's
		// card). Null when no partner is configured on this launcher and none is stored.
		partner,
		// id/name/category + PARAMS — the dropdown needs id/name/category; the per-mode card-param editor
		// needs each component's declared params (key/kind/label/group/options/default/engineProvided) so
		// it can render a typed input per authorable param and write chosen values into `cardParams`. The
		// node trees are still dropped (never shipped to the page).
		components: components.map((c) => ({
			id: c.id,
			name: c.name,
			category: c.category,
			params: c.params ?? [],
		})),
		// The prop components a zone family may be drawn with (the Zone art card): the project's and
		// the shared library's defs with a `prop` block, never an engine-internal seed (a project
		// starts from one with Save a copy).
		props: components
			.filter((c) => c.prop && !c.internal)
			.map((c) => ({ id: c.id, name: c.name, version: c.version, zoneKind: c.prop!.zoneKind })),
		// The region-picker source for `image` card params — the SAME list the editor, the component
		// editor and the symbols tool build, so the four writers of scoped frame refs cannot drift.
		pickSheets: pickSheetsFrom(assets),
		// The rig-bundle source for `spine` card params (project + shared bundles). `{ name, key,
		// shared }` — `name` is the value a `spine` param stores; `key` is the R2 prefix the animation
		// dropdown keys its `/api/editor/rig/meta` fetch by.
		spines: assets.spines.map((s) => ({ name: s.name, key: s.key, shared: s.shared })),
		clips,
		infoFonts: await infoFontsRead,
		symbolArt: await symbolArtRead,
		infoImages,
		projection,
		// Validate server-side too, so the page shows issues on FIRST paint (before any edit fires
		// the client validator) — a pasted-in config that lies is visible immediately.
		issues: doc
			? pageIssues(doc, gameType, { projection, infoImages: infoImages?.map((i) => i.key) })
			: [],
	};
};
