import { isSelfMountedBannerScreen } from '../holdAndWinBanners';
import type { LayoutDoc, LayoutNode, Scene } from '../types';
import { arcadeReferenceLayout } from './arcade';
import { cardReferenceLayout } from './card';
import { bookofReferenceLayout } from './bookof';
import { clusterReferenceLayout } from './cluster';
import {
	HOLD_AND_WIN_BOARD,
	HOLD_AND_WIN_MODE,
	holdAndWinReferenceLayout,
	POT_BANNER_SCREENS,
	POTS_SCREEN,
	type HoldAndWinTemplateOptions,
} from './holdAndWin';
import { defaultLayout } from './lines';
import { match3ReferenceLayout, match3RgsReferenceLayout } from './match3';
import { packReferenceLayout } from './pack';
import { scatterReferenceLayout } from './scatter';
import { waysReferenceLayout } from './ways';

export { defaultLayout } from './lines';
export { bookofReferenceLayout } from './bookof';

/** The id of the Book-of reference set (Book of Borut's look on a lines game). */
export const BOOK_OF_REFERENCE_SET = 'bookOfBorut';
export { waysReferenceLayout } from './ways';
export { clusterReferenceLayout } from './cluster';
export { scatterReferenceLayout } from './scatter';
export { match3ReferenceLayout, match3RgsReferenceLayout, MATCH3_BOARD } from './match3';
export { arcadeReferenceLayout, ARCADE_FIELD, ARCADE_SAMPLE_COMPONENTS } from './arcade';
export { FIELD_DRAWINGS, salmonsRiverNode, type SalmonsRiverDrawing } from './salmonsRiver';
export { SALMONS_CHARACTER_CLIPS } from './salmonsClips';
export {
	cardReferenceLayout,
	CARD_FRAME_BODY,
	CARD_FRAME_ID,
	CARD_FRAME_PLACEHOLDER_DEF,
	CARD_FRAME_SIZE,
	CARD_HEROES,
	CARD_ZONES,
} from './card';
export {
	holdAndWinReferenceLayout,
	HOLD_AND_WIN_BOARD,
	HOLD_AND_WIN_HOTFIRE_BOARD,
	HOLD_AND_WIN_MODE,
	POT_BANNER_SCREENS,
	POTS_SCREEN,
	EXPANDING_BLOCK_SHARE,
	expandingBoardLiftRows,
	expandingBoardReserve,
	expandingBoardReserved,
	reserveExpandingBoard,
	type ExpandingRowsAt,
	type HoldAndWinTemplateOptions,
} from './holdAndWin';
// The game HUD as editor scenes (identical across game types) — used by the
// editor's "Add HUD layer" action + a game's fallback doc.
export {
	hudScenes,
	hudBarScene,
	hudCornersScene,
	HUD_SCENE_IDS,
	isHudScene,
	HUD_DEFAULT_TEXT,
	defaultHudText,
} from './hud';

/**
 * The canonical FULL scene sets — the complete screen list a game has (loading/logo, background,
 * basegame, overlays, free-spins, HUD). The editor's "Add missing screens" action diffs one against
 * a project's doc and appends only the scenes the doc LACKS (by id), non-destructively.
 *
 * A set is keyed by its id. Most are a KIND's own set (the id is the kind); a REFERENCE set
 * (`kind: false`) is a named look of another kind — its doc's `gameType` — and never a kind itself.
 *
 * Two readers, two projections of this ONE source (§19.3):
 * - "New game from kind" (`listFullSceneSets` → scaffold/`engineOwnedOnly`) — the kinds, art
 *   dropped.
 * - "Import composed reference" (`listImportableKinds` → filled, project-aware rewrite) — every
 *   `filled` set, kinds and references alike, which carry board-frame art.
 *
 * Returns `undefined` for an unknown id.
 */
const FULL_SCENE_SOURCES: Record<
	string,
	{
		name: string;
		build: (options?: SceneSetOptions) => LayoutDoc;
		filled?: true;
		/** A reference set, not a kind: offered for import and scaffolding, never as a kind. Its
		 *  kind is its doc's `gameType` (see {@link referenceLoadsAs}). */
		kind?: false;
	}
> = {
	// `filled` sets ship a board-frame-bearing layout — so "Import composed
	// reference" (§19.6) is meaningful for them (the filled doc carries art). The
	// project-aware import endpoint rewrites their bare frame names to the active
	// project's atlas region. The non-filled engine-skeleton kinds have no art, so
	// importing them would equal scaffolding — pointless, hence not importable.
	lines: { name: 'Lines', build: () => defaultLayout('lines'), filled: true },
	// Book of Borut's look, a reference for a LINES game: a Book-of game is lines plus the expanding
	// symbol (`docs/design/book-feature.md`). The Book of Thermopylae preset scaffolds from it.
	[BOOK_OF_REFERENCE_SET]: {
		name: 'Book of Borut (reference)',
		build: () => bookofReferenceLayout(),
		filled: true,
		kind: false,
	},
	// Engine-skeleton kinds (§19.8): no filled `import`, but offered in the
	// "New game from kind" picker via the scaffold projection.
	// `ways` is FILLED: it shares the reference art + board geometry with `lines`, so its layout is
	// worth importing (see `referenceLayouts/ways.ts`). `cluster`/`scatter` stay engine-skeleton —
	// neither template is being built, and both would need a tumble mechanic the runtime lacks.
	ways: { name: 'Ways', build: () => waysReferenceLayout(), filled: true },
	cluster: { name: 'Cluster', build: () => clusterReferenceLayout() },
	scatter: { name: 'Scatter', build: () => scatterReferenceLayout() },
	// Hold and Win (Phase 6): the respin feature's screens on the engine skeleton — one set for
	// all three reference games. Engine pieces only (no art), so scaffold-only like the skeletons.
	holdAndWin: {
		name: 'Hold and Win',
		build: (options) => holdAndWinReferenceLayout(undefined, options),
	},
	// Match-3 (game-families P10.5): the board that never spins, its HUD and its round screens; an
	// RGS-decided game (P10.6, `outcome: 'rgs'`) has the moves readout and the slot HUD instead.
	// Engine pieces only, so scaffold-only like the skeletons.
	match3: {
		name: 'Match-3',
		build: (options) =>
			options?.outcome === 'rgs' ? match3RgsReferenceLayout() : match3ReferenceLayout(),
	},
	// Arcade (game-families P10.8): the play field (a spawn layer the arcade loop moves), its HUD and
	// the round-over screen. Engine pieces only, so scaffold-only like the skeletons.
	arcade: { name: 'Arcade', build: () => arcadeReferenceLayout() },
	// Card (card-games C3): the table (the zones as spawn layers, the heroes, the readouts, End Turn),
	// the deck pick and the result screens. Engine pieces only, so scaffold-only like arcade.
	card: { name: 'Card', build: () => cardReferenceLayout() },
	// Pack (pack-template S3): the shop, the opening, the keep-or-sell and the collection. Its
	// components and their timelines are `engine-layout/pack-starter`, seeded beside it.
	pack: { name: 'Pack', build: () => packReferenceLayout() },
};

/** A declared respin mode the scene set seeds screens for: its id, the name the tools show it by,
 *  and the rows its board grows to. */
export type RespinModeScreens = {
	id: string;
	label?: string;
	maxRows?: number;
	/** Its board's added rows draw above the base grid, or alternate below and above (its Game
	 *  Config `addRowsAt`). */
	addRowsAt?: 'above' | 'split';
};

/** A declared SPINS bonus mode (`GameModeDecl.spins`, bonus-games Phase 8) the scene set seeds
 *  screens for: its id and the name the tools show it by. */
export type SpinsModeScreens = { id: string; label?: string };

/**
 * The free-spin screens a spins mode plays its spins with: it plays as free spins inside its own
 * mode (`freeSpinTrigger.mode` / `freeSpinEnd.mode`), so it gets its own intro, counter and outro.
 */
export const SPINS_MODE_SCREENS: readonly string[] = [
	'freeSpinIntro',
	'freeSpinCounter',
	'freeSpinOutro',
];

/**
 * Scene-set options: the Hold and Win template's (`maxRows`, `potIds`) plus the project's add-on
 * capabilities (docs/design/pots-overlay.md §4). On any kind but `holdAndWin`, `potsOverlay` or
 * `holdAndWin` merges the add-on screens into the kind's set; the `holdAndWin` kind already has
 * them, so there the flags change nothing.
 *
 * `respinModes` names every declared respin mode (docs/design/bonus-games.md §2.4): each gets its
 * own copy of the reference respin screens, tagged `modeId: <its id>` and laid out for its own
 * `maxRows`. Absent ⇒ the one mode `holdAndWin` at `maxRows`, as before.
 */
export type SceneSetOptions = HoldAndWinTemplateOptions & {
	holdAndWin?: boolean;
	potsOverlay?: boolean;
	respinModes?: readonly RespinModeScreens[];
	/** Every spins mode: each gets its own copy of the kind's {@link SPINS_MODE_SCREENS}, tagged
	 *  `modeId: <its id>`. Absent or empty ⇒ none, so the set is the kind's own. */
	spinsModes?: readonly SpinsModeScreens[];
	/** Who decides a match-3 game's rounds: `rgs` picks the RGS-decided set
	 *  ({@link match3RgsReferenceLayout}). Absent ⇒ the rules set, as before; other kinds ignore it. */
	outcome?: 'rgs' | 'rules';
};

/**
 * A respin mode's copy of a reference mode screen. The `holdAndWin` mode keeps the reference's
 * screen; any other mode suffixes the screen's and every node's ids (children too) with its own,
 * so two modes' screens never share an id, and names the mode after the screen's name.
 */
function screenForMode(scene: Scene, mode: RespinModeScreens): Scene {
	if (mode.id === HOLD_AND_WIN_MODE) return scene;
	return modeCopy(scene, mode);
}

/** `scene` as mode `mode`'s own: its id and every node's id suffixed `-<mode id>`, tagged
 *  `role: 'mode'` + `modeId`, named after the mode. */
function modeCopy(scene: Scene, mode: { id: string; label?: string }): Scene {
	const suffix = (id: string) => `${id}-${mode.id}`;
	const suffixed = (node: LayoutNode): LayoutNode =>
		node.kind === 'container'
			? { ...node, id: suffix(node.id), children: node.children.map(suffixed) }
			: { ...node, id: suffix(node.id) };
	return {
		...scene,
		id: suffix(scene.id),
		name: `${scene.name} (${mode.label ?? mode.id})`,
		role: 'mode',
		modeId: mode.id,
		nodes: scene.nodes.map(suffixed),
	};
}

/** The reference scenes laid out for `mode`'s rows — `reference` itself when they are its own. */
const laidOutFor = (
	reference: Scene[],
	options: SceneSetOptions,
	{ maxRows, addRowsAt }: RespinModeScreens,
): Scene[] =>
	maxRows === options.maxRows && addRowsAt === options.addRowsAt
		? reference
		: holdAndWinReferenceLayout(HOLD_AND_WIN_BOARD, {
				potIds: options.potIds,
				maxRows,
				...(addRowsAt ? { addRowsAt } : {}),
				...(options.jackpotBar === false ? { jackpotBar: false } : {}),
				...(options.coinBoard ? { coinBoard: true } : {}),
				...(options.enhancements ? { enhancements: true } : {}),
				...(options.collectorRoll ? { collectorRoll: true } : {}),
			}).scenes;

/** The respin modes `options` seeds screens for. */
const respinModesIn = (options: SceneSetOptions): readonly RespinModeScreens[] =>
	options.respinModes ?? [
		{
			id: HOLD_AND_WIN_MODE,
			...(options.maxRows ? { maxRows: options.maxRows } : {}),
			...(options.addRowsAt ? { addRowsAt: options.addRowsAt } : {}),
		},
	];

/**
 * The Hold and Win reference's screens with every `holdAndWin` mode screen replaced by one copy per
 * respin mode, in mode order — each from the reference laid out for that mode's `maxRows`.
 */
function referenceWithModes(
	options: SceneSetOptions,
	modes: readonly RespinModeScreens[],
): Scene[] {
	const { potIds, maxRows, addRowsAt, jackpotBar, coinBoard, enhancements, collectorRoll } =
		options;
	const reference = holdAndWinReferenceLayout(HOLD_AND_WIN_BOARD, {
		potIds,
		maxRows,
		...(addRowsAt ? { addRowsAt } : {}),
		...(jackpotBar === false ? { jackpotBar } : {}),
		...(coinBoard ? { coinBoard } : {}),
		...(enhancements ? { enhancements } : {}),
		...(collectorRoll ? { collectorRoll } : {}),
	}).scenes;
	const perMode = modes.map((mode) => ({
		mode,
		scenes: laidOutFor(reference, options, mode),
	}));
	return reference.flatMap((scene, at) =>
		scene.role === 'mode' && scene.modeId === HOLD_AND_WIN_MODE
			? perMode.map(({ mode, scenes }) => screenForMode(scenes[at], mode))
			: [scene],
	);
}

/** Respin modes the `holdAndWin` kind's own set lacks: every one but its own `holdAndWin`. */
const extraKindModes = (options: SceneSetOptions): readonly RespinModeScreens[] =>
	(options.respinModes ?? []).filter((mode) => mode.id !== HOLD_AND_WIN_MODE);

/** The base game's banner screens a Hold and Win bonus brings; the pot-full one comes with the Pots
 *  screen, for either add-on. */
const HOLD_AND_WIN_BASE_BANNERS: ReadonlySet<string> = new Set([
	'instantWinBanner',
	'randomMetreBanner',
	'platformJackpotBanner',
]);

/**
 * The add-on screens, in the Hold and Win reference's order: the Pots screen and its pot-full banner
 * for either add-on; with a Hold and Win bonus also the Jackpot bar, the base game's banners and
 * every respin mode's mode screens. Lucky Spin is left out — it is an error on an overlay host's
 * bonus. On the `holdAndWin` kind, which has all of these for its own mode, only the other respin
 * modes' screens.
 */
function addOnScenes(
	gameType: string,
	options: SceneSetOptions,
): { reference: Scene[]; ids: string[] } {
	const kindOwn = gameType === 'holdAndWin';
	const modes = kindOwn
		? extraKindModes(options)
		: options.holdAndWin
			? respinModesIn(options)
			: [];
	const modeIds = new Set(modes.map((mode) => mode.id));
	const reference = referenceWithModes(options, kindOwn ? respinModesIn(options) : modes);
	const ids = reference
		.filter(
			(scene) =>
				(scene.role === 'mode' && scene.modeId !== undefined && modeIds.has(scene.modeId)) ||
				(!kindOwn &&
					(scene.id === POTS_SCREEN ||
						POT_BANNER_SCREENS.includes(scene.id) ||
						(options.holdAndWin &&
							(scene.id === 'jackpotBar' || HOLD_AND_WIN_BASE_BANNERS.has(scene.id))))),
		)
		.map((scene) => scene.id);
	return { reference, ids };
}

const hasAddOn = (gameType: string, options: SceneSetOptions): boolean =>
	gameType === 'holdAndWin'
		? extraKindModes(options).length > 0
		: Boolean(options.holdAndWin || options.potsOverlay);

/**
 * The `holdAndWin` kind's set with its own mode's screens laid out for that mode's `maxRows`: the
 * kind is built at the tallest respin board (the base grid reserves it), and the own mode keeps the
 * layout it has alone.
 */
function ownModeScenes(scenes: Scene[], options: SceneSetOptions): Scene[] {
	const own = options.respinModes?.find((mode) => mode.id === HOLD_AND_WIN_MODE);
	if (!own || own.maxRows === options.maxRows) return scenes;
	const laidOut = holdAndWinReferenceLayout(undefined, { ...options, maxRows: own.maxRows }).scenes;
	return scenes.map((scene) =>
		scene.role === 'mode' && scene.modeId === HOLD_AND_WIN_MODE
			? (laidOut.find((ref) => ref.id === scene.id) ?? scene)
			: scene,
	);
}

/**
 * `scenes` with each spins mode's copy of a free-spin screen ({@link SPINS_MODE_SCREENS}) right after
 * the screen it copies, in mode order, so a mode's intro layers where the base game's does. A kind
 * without free-spin screens gets none. No spins mode ⇒ `scenes` itself.
 */
function withSpinsModes(scenes: Scene[], modes: readonly SpinsModeScreens[]): Scene[] {
	if (!modes.length) return scenes;
	return scenes.flatMap((scene) =>
		scene.role !== 'mode' && SPINS_MODE_SCREENS.includes(scene.id)
			? [scene, ...modes.map((mode) => modeCopy(scene, mode))]
			: [scene],
	);
}

/**
 * `current` with the `reference` scenes named by `ids` merged in — each right after the nearest
 * scene that precedes it in `reference` and is already present (else first), in `reference` order,
 * so the layer order follows the game's own set. A scene whose id `current` already has is skipped;
 * the existing scenes are never edited, so a second merge adds nothing.
 */
export function mergeMissingScreens(
	current: readonly Scene[],
	reference: readonly Scene[],
	ids: readonly string[],
): Scene[] {
	const next = [...current];
	reference.forEach((ref, refIdx) => {
		if (!ids.includes(ref.id) || next.some((scene) => scene.id === ref.id)) return;
		let at = 0;
		for (let i = refIdx - 1; i >= 0; i--) {
			const prev = next.findIndex((scene) => scene.id === reference[i].id);
			if (prev !== -1) {
				at = prev + 1;
				break;
			}
		}
		next.splice(at, 0, structuredClone(ref));
	});
	return next;
}

/** {@link addOnScenes}' ids without the banner screens. */
function addOnIdsWithoutBanners(gameType: string, options: SceneSetOptions): string[] {
	const { reference, ids } = addOnScenes(gameType, options);
	const banners = new Set(reference.filter(isSelfMountedBannerScreen).map((scene) => scene.id));
	return ids.filter((id) => !banners.has(id));
}

/**
 * The ids of the add-on screens `getFullSceneSet(gameType, options)` merges into the kind's set — what
 * adding the add-on merges into a stored layout. The banner screens are left out: an author adds
 * each for its own popup.
 */
export function addOnSceneIds(gameType: string, options: SceneSetOptions = {}): string[] {
	const source = FULL_SCENE_SOURCES[gameType];
	if (!source) return [];
	const ids = hasAddOn(gameType, options) ? addOnIdsWithoutBanners(gameType, options) : [];
	const spins = options.spinsModes ?? [];
	if (!spins.length) return ids;
	const copies = withSpinsModes(source.build(options).scenes, spins).filter(
		(scene) => scene.role === 'mode' && spins.some((mode) => mode.id === scene.modeId),
	);
	return [...ids, ...copies.map((scene) => scene.id)];
}

/**
 * The full scene set for `gameType`. `options.maxRows` — a Hold and Win project whose Game Config
 * expands its respin board — reserves the grown board's area (the other kinds ignore it);
 * `options.potIds` names the pots screen's pots. The add-on flags merge the add-on screens into
 * any other kind's set ({@link SceneSetOptions}); with none set the set is the kind's own.
 */
export function getFullSceneSet(
	gameType: string,
	options: SceneSetOptions = {},
): LayoutDoc | undefined {
	const doc = FULL_SCENE_SOURCES[gameType]?.build(options);
	const spins = options.spinsModes ?? [];
	if (!doc || (!hasAddOn(gameType, options) && !spins.length)) return doc;
	let scenes = doc.scenes;
	if (hasAddOn(gameType, options)) {
		const { reference, ids } = addOnScenes(gameType, options);
		const own = gameType === 'holdAndWin' ? ownModeScenes(scenes, options) : scenes;
		scenes = mergeMissingScreens(own, reference, ids);
	}
	return { ...doc, scenes: withSpinsModes(scenes, spins) };
}

/**
 * The placed `LayoutDoc` for a set id, or `undefined` if it ships no FILLED
 * (board-frame-bearing) layout. Backs "Import composed reference": only the
 * `filled` sets carry art worth importing. The project-aware import endpoint
 * rewrites their bare frame names to the active project's atlas region (§19.6).
 */
export function getReferenceLayout(gameType: string): LayoutDoc | undefined {
	const src = FULL_SCENE_SOURCES[gameType];
	return src?.filled ? src.build() : undefined;
}

/**
 * The KINDS that have a full scene set (for the editor's "New game from kind" picker and every
 * kind picker). Broader than {@link listImportableKinds} in kinds — it includes the engine-skeleton
 * kinds (`ways`/`cluster`/`scatter`) too, because the scaffold projection (`engineOwnedOnly`) drops
 * art so even art-less kinds are scaffoldable — and narrower in sets: a reference set is not a kind.
 */
export function listFullSceneSets(): { gameType: string; name: string }[] {
	return Object.entries(FULL_SCENE_SOURCES)
		.filter(([, src]) => src.kind !== false)
		.map(([gameType, { name }]) => ({ gameType, name }));
}

/**
 * The game type a set loads AS: its kind — for a reference set, its doc's `gameType` (the Book-of
 * set loads as `lines`). A load into a project of another kind is a cross-type load, which the
 * editor confirms and never autosaves.
 */
export function referenceLoadsAs(setId: string): string {
	const src = FULL_SCENE_SOURCES[setId];
	return src?.kind === false ? (src.build().gameType ?? setId) : setId;
}

/**
 * The sets offered in the editor's "Import composed reference" group — every set with a FILLED
 * (art-bearing) layout: `lines`, `ways` and the Book-of reference set. The engine-skeleton kinds
 * have no art, so for them import == scaffold; they are deliberately omitted (§19.6). Returned as
 * `{ id, name }` for the picker.
 */
export function listImportableKinds(): { id: string; name: string }[] {
	return Object.entries(FULL_SCENE_SOURCES)
		.filter(([, src]) => src.filled)
		.map(([id, { name }]) => ({ id, name }));
}
