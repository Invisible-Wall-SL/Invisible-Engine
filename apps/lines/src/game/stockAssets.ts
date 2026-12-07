import {
	SYMBOL_STATES,
	forwardInstanceParams,
	forwardedParams,
	hasAuthoredBackground,
	hasAuthoredBoardGlow,
	parseScopedFrameRef,
	partStandIn,
	repeaterComponentIds,
	resolveBoundValue,
	resolveComponentParams,
	resolveLayoutInstanceParams,
	spawnableComponentIds,
	type ComponentDef,
	type ComponentInstanceNode,
	type LayoutDoc,
	type LayoutNode,
	type LayoutType,
	type RepeaterNode,
	type Scene,
	type SpawnLayerNode,
} from 'engine-layout';
import { createSymbolMap } from 'engine-game/src/game/symbolMap';
import { resolveSymbolState } from 'engine-game/src/game/symbolCell';
import type { SymbolInfoMap } from 'engine-game/src/game/types';
import {
	FREE_SPINS_MODE,
	builtinGameModes,
	gameInfoPictureSymbols,
	resolveBonusModes,
	resolveFreeSpins,
	resolveGameModes,
	symbolsUsed,
	type GameConfigDoc,
} from 'game-config';

import stockTable from './assets';
import { SYMBOL_INFO_MAP } from './constants';
import { modeScreenFor } from './respinModes';
import {
	basegameOverlaysSceneOf,
	basegameSceneOf,
	buyConfirmSceneOf,
	buyFeatureSceneOf,
	freeSpinCounterSceneOf,
	specialBookSceneOf,
	winVisualSceneOf,
} from './sceneSelection';
import {
	ALWAYS_KEPT,
	ANTICIPATION_SWITCHES,
	BOARDLESS_ALWAYS_KEPT,
	FREE_SPIN_PARTS,
	FREE_SPIN_SWITCHES,
	KEPT_TOGETHER,
	PART_NEEDS,
	STOCK_KEYS,
	STOCK_NAMES,
	SYMBOL_RIG_KEYS,
	nameMatches,
	type StockKey,
} from './stockAssetRules';

/**
 * WHICH STOCK ASSETS A PROJECT CAN EVER DRAW.
 *
 * The shared runtime registers the upstream sample game's art and audio (`assets.ts`) for every
 * game, and the loader downloads every registered key. A project that authored its own art paid
 * for all of it: 14.8 MB of the Borut remake's 71 MB boot, most of it never drawn. This decides,
 * from the data the game holds before the loader starts, which stock keys are reachable; the rest
 * are taken off the asset table (`stockAssetBoot.ts`).
 *
 * It is a reachability walk, and every doubt resolves to KEEP:
 * - no layout doc at boot (dev, live-doc) ⇒ every key;
 * - a registered coded part with no rule in `PART_NEEDS`, an unreadable def or node, or any
 *   throw ⇒ every key;
 * - a name is collected wherever it appears in authored data (bar a few fields that are never
 *   asset keys), so over-collecting only ever keeps something.
 *
 * A key is kept when one of these fires:
 * - REFERENCE: a collected name looks it up (`STOCK_NAMES`) — from the mounted scenes and every
 *   def they expand (with each instance's EFFECTIVE params: `resolveComponentParams`, counting a
 *   param only where the def consumes it), the symbols doc, effects, rig FX, the flow docs, the
 *   cinematics, the win text, and the game config (minus the names that are symbol ids there);
 * - PART: a bound coded part it mounts would fall back to it ({@link PART_NEEDS});
 * - MOUNT: a coded mount the game always makes would fall back to it ({@link codedMountNeeds});
 * - SYMBOLS: a symbol the game can show resolves to a coded cell naming it, through the renderer's
 *   own merge and state inheritance (a symbols-doc entry for a symbol the board never shows is not
 *   read);
 * - ALWAYS: it is in `ALWAYS_KEPT`.
 *
 * A game that can never enter free spins ({@link freeSpinsReachable}) mounts the free-spin parts and
 * the board glow without ever drawing them, so they keep nothing (`FREE_SPIN_PARTS`).
 *
 * A BOARDLESS game (a play field or a card table, `StockAssetsInput.boardless`) has no reels, no
 * bet and no book: the slot scenes the game falls back to, the board's coded mounts and the symbol
 * rule draw nothing there, so only its own doc's scenes and what its data names keep a key
 * ({@link reachable}).
 */

type Params = Record<string, unknown>;

/** The authored data a boot holds before the loader starts — `editor-scenes.ts` `bootStockAssetData`. */
export type StockAssetData = {
	/** The layout the game mounts, after `normalizeHudScenes` — what `loadEditorScenes` resolves. */
	doc: LayoutDoc;
	/** The symbols doc (Invisible Symbols): `map`, `highlight`, `boardGlow`, `anticipation`, … */
	symbols?: StockSymbolsDoc;
	effects?: readonly StockEffect[];
	rigFx?: Record<string, readonly { effectId?: string }[]>;
	/** Every other authored doc the game renders from (flow, flow v2 and its library, cinematics,
	 *  win text, flipbooks, …) — read for names only. */
	other?: readonly unknown[];
	/** The project's exported art (`bakedEditorArtAssets`): what {@link editorArtUnused} judges. */
	editorArt?: StockEditorArt;
	/** Every def the bundle carries, the zone art's pinned prop versions included: a def the walk
	 *  never expands keeps every name it holds, since code may mount it. */
	componentDefs?: readonly ComponentDef[];
	/** Data that may name the project's art but never a stock key (its per-component param
	 *  defaults, its shader effects): read only for {@link editorArtUnused}. */
	artReferences?: readonly unknown[];
	/** The captured feature shots the game ships, `{ [blockId]: imageKey }` (`game-config`
	 *  `featureShotsFromIndex` over the bundle's `infoShots`, as `infoManifest.ts` reads it): a rule
	 *  that defaults to one draws no symbol. Absent ⇒ none. */
	featureShots?: Readonly<Record<string, string>>;
};

export type StockEditorArt = {
	/** `names`: the frames a sheet registers; absent in a bundle exported before they were. */
	sheets?: readonly { key: string; json: string; names?: readonly string[] }[];
	images?: readonly { key: string }[];
	spines?: readonly { key: string }[];
};

export type StockSymbolsDoc = {
	map?: SymbolInfoMap;
	highlight?: { assetKey?: string };
	boardGlow?: { assetKey?: string };
	/** The coded parts turned off (`BoardFrame`, `SymbolWinFrame`): they draw nothing, so keep nothing. */
	off?: { highlight?: boolean; boardGlow?: boolean };
	anticipation?: { spineKey?: string };
	/** The project's symbol sheets, each with the bare frame names it registers. */
	index?: { sheets?: readonly { names?: readonly string[] }[] };
	[key: string]: unknown;
};

type StockEffect = {
	id?: string;
	layers?: readonly { placement?: { space?: string; bone?: string } }[];
};

export type StockAssetsInput = {
	/** `undefined` when this boot has no layout doc yet — every key is kept. */
	data: StockAssetData | undefined;
	/** The reference layout the game falls back to (`fallbackLayout.ts`). */
	fallbackDoc: LayoutDoc;
	/** The def an instance renders (`getComponent`, with the built-ins registered later). */
	resolveDef: (id: string) => ComponentDef | undefined;
	/** The project's per-component param defaults (`getComponentDefaults`). */
	componentDefaults: (id: string) => Record<string, unknown> | undefined;
	/** Whether a `bind` name resolves to a registered coded part (`getBoundComponent`). */
	isBoundPart: (name: string) => boolean;
	/** The active game config (`getActiveGameConfig`). */
	config: GameConfigDoc;
	/** The symbols the board deals, server-declared when the RGS is authoritative (`getSymbolsInPlay`). */
	symbolsInPlay: readonly string[];
	/** The game has no reel board: an arcade play field or a card table (`engine-game`
	 *  `GameMechanic.playField` / `cardTable`). Absent ⇒ a board, as every slot and match-3 game. */
	boardless?: boolean;
	/** The game draws its own backdrop where the coded background stands (a play field whose rooms
	 *  have art, `ArcadeBackdrop.svelte`): the coded background mounts nothing. */
	ownBackdrop?: boolean;
};

export type StockAssetsAnalysis = {
	needed: Set<StockKey>;
	/** Set when the walk could not decide and kept every key. */
	keptAllBecause?: string;
	/** For each kept key, where the names that reached it came from (`scene basegame`, `part Win`,
	 *  `symbol W.static`, …). Empty when every key was kept. */
	reasons: Partial<Record<StockKey, string[]>>;
	/** Asset-table keys of the project's exported art nothing the game can draw names
	 *  ({@link editorArtUnused}). Empty when every key was kept. */
	editorArtUnused: string[];
};

/** Every collected name and where it came from. */
type Names = Map<string, Set<string>>;

/** The stock frame sheets: their frames register under bare names (`pixi-svelte` `assetLoad.ts`). */
const FRAME_SHEET_KEYS: ReadonlySet<string> = new Set(
	Object.entries(stockTable)
		.filter(([, entry]) => entry.type === 'sprites')
		.map(([key]) => key),
);

const addName = (names: Names, name: string, origin: string): void => {
	const origins = names.get(name);
	if (origins) origins.add(origin);
	else names.set(name, new Set([origin]));
};

class KeepAll extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The stock names the coded mounts `Game.svelte` always makes fall back to.
 * - `Background` (`Game.svelte` `{#if !suppressCodedBackground}`, `Background.svelte:95-128`) unless
 *   a background scene carries authored content.
 * - The foreground rig hosts every bone-placed effect not bound to a rig (`Effects.svelte:41-63,118-123`).
 * - `BoardFrame` (`{#if !suppressCodedBoardGlow}`, `BoardFrame.svelte:20-21`): the authored glow rig
 *   ?? `reelhouse`, unless the `boardGlow` scene carries authored content, the game never enters
 *   free spins (it is lit only by `boardFrameGlowShow`) or the symbols doc turned it off.
 * - Every winning cell's frame (`Symbol.svelte` `showWinFrame`, `SymbolWinFrame.svelte:30-32`): the
 *   authored highlight ?? `anticipation`, unless the symbols doc turned it off.
 * - The reel anticipation overlay (`Anticipations.svelte:95-96`, `anticipationPresentation.ts:141-142`):
 *   the authored `spineKey` || `anticipation`, when an authored doc can arm it
 *   (`ANTICIPATION_SWITCHES`, {@link firesSwitch}).
 *
 * A boardless game mounts no `BoardFrame`, win frame or anticipation (they are the reel stack's,
 * `Game.svelte` `reelStack`), and its background is the feature one only in a free game, which a
 * flow's free-spin switch alone can start there (`freeSpins`). A game that draws its own backdrop
 * (`ownBackdrop`) mounts no coded background at all.
 */
function codedMountNeeds(
	data: StockAssetData,
	freeSpins: boolean,
	anticipation: boolean,
	boardless: boolean,
	ownBackdrop: boolean,
): string[] {
	const out: string[] = [];
	const { doc, symbols, effects = [], rigFx = {} } = data;
	if (!hasAuthoredBackground(doc.scenes) && !ownBackdrop) {
		out.push('foregroundAnimation');
		if (!boardless || freeSpins) out.push('foregroundFeatureAnimation');
	}
	const rigBound = new Set(
		Object.values(rigFx).flatMap((binds) => (binds ?? []).map((bind) => bind?.effectId)),
	);
	const bonePlaced = effects.some(
		(effect) =>
			!rigBound.has(effect.id) &&
			(effect.layers ?? []).some(
				(layer) => layer?.placement?.space === 'bone' && !!layer.placement.bone,
			),
	);
	if (bonePlaced) out.push('foregroundAnimation');
	if (boardless) return out;
	if (freeSpins && !hasAuthoredBoardGlow(doc.scenes) && symbols?.off?.boardGlow !== true) {
		out.push(symbols?.boardGlow?.assetKey ?? 'reelhouse');
	}
	if (symbols?.off?.highlight !== true) out.push(symbols?.highlight?.assetKey ?? 'anticipation');
	if (anticipation) out.push(anticipationRigKey(data));
	return out;
}

/** The reel anticipation overlay's rig: the authored `spineKey` || the stock `anticipation`. */
const anticipationRigKey = (data: StockAssetData): string =>
	data.symbols?.anticipation?.spineKey || 'anticipation';

/**
 * Whether the `?anticipation=` test param would need a stock rig a walk without it leaves out
 * (`needed`). A pruned build ran that walk with no URL, so its files may be gone.
 */
export function anticipationRigLeftOut(data: StockAssetData, needed: ReadonlySet<string>): boolean {
	const rig = anticipationRigKey(data);
	return (STOCK_KEYS as readonly string[]).includes(rig) && !needed.has(rig);
}

/** Whether an authored doc fires one of `names`, bare or scoped (`signal:boardFrameGlowShow`, which
 *  `FlowV2Cinematics.svelte` broadcasts bare). */
function firesSwitch(authoredNames: Names, names: readonly string[]): boolean {
	const switches = new Set(names);
	for (const name of authoredNames.keys()) {
		if (switches.has(name.slice(name.lastIndexOf(':') + 1))) return true;
	}
	return false;
}

/**
 * Whether a round can ever draw the free-spin presentation: an authored doc fires one of
 * `FREE_SPIN_SWITCHES` — bare, or scoped as a cinematic cue is — or, on a board, the config's
 * free-spins rule is on, a bonus route (a pot, a buy, a meter) starts the built-in free spins, or the
 * project has a reels mode of its own (an imported free spins, `stateModes.svelte.ts`
 * `isFreeGameType`). With free spins off the rules page already tells the player there are none
 * (`infoManifest.ts`), so a server that sends them anyway is out of step with what the game says. A
 * boardless game has no book and no RGS round, so only a flow's switch reaches them there.
 */
function freeSpinsReachable(
	config: GameConfigDoc,
	authoredNames: Names,
	boardless: boolean,
): boolean {
	if (firesSwitch(authoredNames, FREE_SPIN_SWITCHES)) return true;
	if (boardless) return false;
	if (resolveFreeSpins(config).enabled) return true;
	const builtins = new Set(builtinGameModes().map((mode) => mode.id));
	if (resolveGameModes(config).some((mode) => mode.board === 'reels' && !builtins.has(mode.id))) {
		return true;
	}
	return resolveBonusModes(config).some(
		(bonus) => bonus.mode.id === FREE_SPINS_MODE && bonus.routes.length > 0,
	);
}

/**
 * Fields whose string values are never asset keys (ids, labels, text, value feeds, signals,
 * animation names, param names). Skipping them is what stops an animation set called
 * `anticipation` or a feed called `freeSpins` from reading as a reference; anything else counts.
 * Only their STRINGS are skipped: an object under one is walked, because it can hold a real
 * reference — `symbols.winLine.text.font: 'purple'` is the win amount's bitmap font, and skipping
 * the whole `text` object dropped that font from the games that draw with it.
 */
const NON_ASSET_FIELDS = new Set([
	'id',
	'label',
	'text',
	'options',
	'source',
	'visibleSource',
	'signal',
	'completeSignal',
	'hiddenUntilSignal',
	'playOn',
	'animation',
	'animations',
	'animationName',
	'animationSet',
	'defaultAnimation',
	'paramBindings',
	'singular',
	'plural',
]);

/** Deeper than any authored data nests; a walk this deep is not data, so keep everything. */
const MAX_DATA_DEPTH = 64;
/** More nodes than any layout expands to (defs inside defs included); past it, keep everything. */
const MAX_WALKED_NODES = 100_000;

function collectNames(
	value: unknown,
	into: Names,
	origin: string,
	depth = 0,
	stringsAreNames = true,
): void {
	if (depth > MAX_DATA_DEPTH) throw new KeepAll('authored data nests deeper than any doc does');
	if (typeof value === 'string') {
		if (stringsAreNames) addName(into, value, origin);
	} else if (Array.isArray(value)) {
		for (const item of value) collectNames(item, into, origin, depth + 1, stringsAreNames);
	} else if (isRecord(value)) {
		for (const [key, item] of Object.entries(value)) {
			collectNames(item, into, origin, depth + 1, !NON_ASSET_FIELDS.has(key));
		}
	}
}

/**
 * `config` as the name walk reads it: without the info pages' `image` pictures. An image's key is a
 * file of the project's own (`info-shots/<key>`, loaded when its page opens), so one called
 * `w.png` or `freespins.png` names no stock frame and keeps no stock sheet.
 */
function withoutInfoImages(config: GameConfigDoc): unknown {
	const sections = config.info?.sections;
	if (!sections) return config;
	const strip = <T extends { picture?: { kind: string } }>(entry: T): T =>
		entry.picture?.kind === 'image' ? { ...entry, picture: undefined } : entry;
	return {
		...config,
		info: {
			...config.info,
			sections: Object.fromEntries(
				Object.entries(sections).map(([id, section]) => [
					id,
					{
						...section,
						blocks:
							section.blocks &&
							Object.fromEntries(
								Object.entries(section.blocks).map(([b, over]) => [b, strip(over)]),
							),
						custom: section.custom?.map(strip),
					},
				]),
			),
		},
	};
}

/** Every string anywhere in `value`, field names ignored — what a def can consume a param by. */
function collectAllStrings(value: unknown, into: Set<string>, depth = 0): void {
	if (depth > MAX_DATA_DEPTH) throw new KeepAll('a component def nests deeper than any def does');
	if (typeof value === 'string') into.add(value);
	else if (Array.isArray(value)) for (const item of value) collectAllStrings(item, into, depth + 1);
	else if (isRecord(value)) {
		for (const item of Object.values(value)) collectAllStrings(item, into, depth + 1);
	}
}

const RIG_BUNDLE_PATH = /(?:^|\/)spines\/(.+?)\/?$/;
const BUILTIN_PREFIX = 'builtin:';

/**
 * The stock keys `value` looks up: as written; as the region of an atlas-scoped `<sheet>::<frame>`
 * ref (the lookup falls back to the bare frame); as the bundle of an R2 rig prefix
 * (`RigProvider.svelte` resolves `…/spines/<bundle>/` to `<bundle>`); or as a `builtin:` sheet/rig.
 */
export function stockKeysNamedBy(value: string): StockKey[] {
	const forms = new Set([value]);
	const scope = value.lastIndexOf('::');
	if (scope >= 0) forms.add(value.slice(scope + 2));
	const bundle = RIG_BUNDLE_PATH.exec(value)?.[1];
	if (bundle) forms.add(bundle);
	return STOCK_KEYS.filter(
		(key) =>
			value === `${BUILTIN_PREFIX}${key}` ||
			STOCK_NAMES[key].some((name) => [...forms].some((form) => nameMatches(name, form))),
	);
}

const isWellFormedDef = (def: unknown): def is ComponentDef =>
	isRecord(def) &&
	isRecord(def.root) &&
	(def.params === undefined || Array.isArray(def.params)) &&
	(def.root.children === undefined || Array.isArray(def.root.children));

const hasBind = (node: unknown): boolean =>
	isRecord(node) &&
	(isRecord(node.bind) ||
		(Array.isArray(node.children) && node.children.some((child) => hasBind(child))));

/**
 * The params a def CONSUMES: all of them when it binds a coded part (the part reads any param
 * through `getComponentParams`), else every key its nodes bind (`paramBindings`, `params.*` forwards
 * included) or that the def names anywhere outside its param list (a state-machine `{key}` source,
 * a signal scope, …). A default nobody consumes never reaches the screen.
 */
function consumedParams(def: ComponentDef): 'all' | ((key: string) => boolean) {
	if (hasBind(def.root)) return 'all';
	const strings = new Set<string>();
	collectAllStrings({ ...def, params: undefined }, strings);
	const tokens = new Set<string>();
	for (const text of strings) {
		for (const match of text.matchAll(/\{([^{}]+)\}/g)) tokens.add(match[1]);
	}
	return (key) => strings.has(key) || tokens.has(key);
}

/** An instance's own params as the renderer resolves them: the base set and each layout's override
 *  set, each with the enclosing instance's forwarded params overlaid (`ComponentInstance.svelte`). */
function instanceParamSets(node: LayoutNode, enclosing: Params): (Params | undefined)[] {
	const instance = node as ComponentInstanceNode;
	const sets = [forwardInstanceParams(node, instance.params, enclosing)];
	for (const layout of Object.keys(instance.overrides ?? {})) {
		const layoutParams = resolveLayoutInstanceParams(instance, layout as LayoutType);
		if (layoutParams !== instance.params) {
			sets.push(forwardInstanceParams(node, layoutParams, enclosing));
		}
	}
	return sets;
}

/**
 * The scenes the game mounts: every scene of the doc (a flow may show any of them), with the
 * overlays scene as `Game.svelte` mounts it (`basegameOverlaysSceneOf`), plus each reference scene
 * the game falls back to for an id or role the doc lacks.
 */
function mountedScenes(doc: LayoutDoc, fallback: LayoutDoc): Scene[] {
	const scenes = doc.scenes;
	const modeIds = new Set(
		scenes.flatMap((scene) => (scene.role === 'mode' && scene.modeId ? [scene.modeId] : [])),
	);
	const counterIds = new Set([
		modeScreenFor(scenes, undefined, 'freeSpinCounter'),
		...[...modeIds].map((mode) => modeScreenFor(scenes, mode, 'freeSpinCounter')),
	]);
	const selected = [
		basegameSceneOf(scenes, fallback),
		winVisualSceneOf(scenes, fallback),
		...[...counterIds].map((id) => freeSpinCounterSceneOf(scenes, fallback, id)),
		specialBookSceneOf(scenes, fallback),
		buyFeatureSceneOf(scenes, fallback),
		buyConfirmSceneOf(scenes, fallback),
	];
	const out = scenes.filter((scene) => scene.id !== 'basegameOverlays');
	out.push(basegameOverlaysSceneOf(doc, fallback));
	for (const scene of selected) if (scene && !out.includes(scene)) out.push(scene);
	return out;
}

/** The doc's own scenes, and the reference base game when the doc has none (`basegameSceneOf`). */
function withBasegame(doc: LayoutDoc, fallback: LayoutDoc): Scene[] {
	const basegame = basegameSceneOf(doc.scenes, fallback);
	return basegame && !doc.scenes.includes(basegame) ? [...doc.scenes, basegame] : doc.scenes;
}

/** {@link analyseStockAssets}'s answer alone. */
export const stockAssetsNeeded = (input: StockAssetsInput): Set<StockKey> =>
	analyseStockAssets(input).needed;

export function analyseStockAssets(input: StockAssetsInput): StockAssetsAnalysis {
	if (!input.data) {
		return {
			needed: new Set(STOCK_KEYS),
			keptAllBecause: 'no layout doc at boot',
			reasons: {},
			editorArtUnused: [],
		};
	}
	try {
		return reachable(input, input.data);
	} catch (error) {
		return {
			needed: new Set(STOCK_KEYS),
			keptAllBecause: error instanceof KeepAll ? error.message : `the walk threw: ${error}`,
			reasons: {},
			editorArtUnused: [],
		};
	}
}

function reachable(input: StockAssetsInput, data: StockAssetData): StockAssetsAnalysis {
	const { doc, symbols } = data;
	if (!isRecord(doc) || !Array.isArray(doc.scenes))
		throw new KeepAll('the layout doc has no scenes');
	if (doc.scenes.some((scene) => !isRecord(scene) || !Array.isArray(scene.nodes))) {
		throw new KeepAll('a scene of the layout doc has no node list');
	}
	const names: Names = new Map();
	const authoredNames: Names = new Map();
	collectNames(data.other, authoredNames, 'authored docs');
	const boardless = input.boardless === true;
	const freeSpins = freeSpinsReachable(input.config, authoredNames, boardless);
	const drawsNothing = (part: unknown): boolean =>
		!freeSpins && typeof part === 'string' && FREE_SPIN_PARTS.has(part);
	/** `id@version` of every def the walk expanded. */
	const expanded = new Set<string>();
	let walked = 0;

	const visitPart = (name: string, params: Params, props: Params): void => {
		if (drawsNothing(name)) return;
		const needs = PART_NEEDS[name];
		if (needs) for (const need of needs(params, props)) addName(names, need, `part ${name}`);
		else if (input.isBoundPart(name)) throw new KeepAll(`bound part '${name}' has no stock rule`);
	};

	const expandInstance = (
		node: LayoutNode,
		enclosing: Params,
		stack: readonly string[],
		itemParamsUnknown: boolean,
	): void => {
		const id = (node as { componentId?: unknown }).componentId;
		if (typeof id !== 'string' || !id || stack.includes(id)) return;
		const def = input.resolveDef(id);
		// `ComponentInstance.svelte`: an unregistered id renders nothing.
		if (def === undefined) return;
		if (!isWellFormedDef(def)) throw new KeepAll(`component '${id}' is not a readable def`);
		expanded.add(`${def.id}@${def.version}`);
		const consumes = consumedParams(def);
		const projectDefaults = input.componentDefaults(id);
		// A repeater's items carry params from runtime data, and a param forwarded from an enclosing
		// param that holds nothing here is filled at runtime (a live feed) — either way any of the
		// def's params may be live, so every one counts.
		const anyParamLive =
			itemParamsUnknown ||
			forwardedParams(node).some(([, parentKey]) => enclosing[parentKey] === undefined);
		for (const own of instanceParamSets(node, enclosing)) {
			const params = resolveComponentParams(def, own, projectDefaults);
			for (const [key, value] of Object.entries(params)) {
				if (anyParamLive || consumes === 'all' || consumes(key)) {
					collectNames(value, names, `component ${id}`);
				}
			}
			walkNodes([def.root], params, [...stack, id], `component ${id}`, anyParamLive);
			const standIn = partStandIn(def);
			if (standIn) visitPart(standIn, params, {});
		}
	};

	const walkNodes = (
		nodes: unknown,
		params: Params,
		stack: readonly string[],
		origin: string,
		live = false,
	): void => {
		if (!Array.isArray(nodes)) throw new KeepAll('a node list is not a list');
		for (const node of nodes) {
			if (!isRecord(node)) throw new KeepAll('a node is not an object');
			walked += 1;
			if (walked > MAX_WALKED_NODES) throw new KeepAll('the layout expands past the walk budget');
			const { children, ...own } = node;
			const bind = node.bind;
			// A part that never draws reads nothing from its bind's props (`introSpine`, …).
			const silent = isRecord(bind) && drawsNothing(bind.component);
			collectNames(
				{
					...own,
					...(silent ? { bind: undefined } : {}),
					...(live ? {} : unreadOwnFields(node, params)),
				},
				names,
				origin,
			);
			if (isRecord(bind) && typeof bind.component === 'string') {
				visitPart(bind.component, params, isRecord(bind.props) ? bind.props : {});
			}
			if (node.kind === 'componentInstance' || node.kind === 'repeater') {
				expandInstance(node as unknown as LayoutNode, params, stack, node.kind === 'repeater');
			}
			// A count-mode repeater's segment variants draw as its items do.
			if (node.kind === 'repeater') {
				for (const componentId of repeaterComponentIds(node as unknown as RepeaterNode).slice(1)) {
					expandInstance({ kind: 'repeater', componentId } as LayoutNode, params, stack, true);
				}
			}
			// A spawn layer draws any of its spawnables at runtime, each with its def's own params
			// (game-families §3.3).
			if (node.kind === 'spawnLayer') {
				for (const componentId of spawnableComponentIds(node as unknown as SpawnLayerNode)) {
					expandInstance(
						{ kind: 'componentInstance', componentId } as LayoutNode,
						params,
						stack,
						false,
					);
				}
			}
			if (children !== undefined) walkNodes(children, params, stack, origin, live);
		}
	};

	// A boardless game's fallback scenes are the slot's (the win, the buy screens, the book, the
	// counter): each draws only on a win, a bet, a book or a free-spin cue, and the doc's flow fires
	// a win or a transition there only through a cue it names, which keeps that art by its name. A
	// flow's free-spin switch is the one it can fire bare, and keeps them all, as on a board. The base
	// game is the exception: a doc without one mounts the reference's.
	const scenes =
		boardless && !freeSpins
			? withBasegame(doc, input.fallbackDoc)
			: mountedScenes(doc, input.fallbackDoc);
	for (const scene of scenes) {
		walkNodes(scene.nodes, {}, [], `scene ${scene.id}`);
	}

	// A bet mode's buy card is a def named by the config, mounted by the buy screen's repeater.
	const presentation = (input.config as { betModePresentation?: unknown }).betModePresentation;
	for (const mode of Object.values(isRecord(presentation) ? presentation : {})) {
		const card = isRecord(mode) && typeof mode.card === 'string' ? mode.card : undefined;
		if (card) {
			expandInstance({ kind: 'repeater', componentId: card } as LayoutNode, {}, [], true);
		}
	}

	// The symbol map is read below, for the symbols the board can show.
	collectNames({ ...symbols, map: undefined }, names, 'symbols doc');
	collectNames(data.effects, names, 'effects');
	collectNames(data.rigFx, names, 'rig FX');
	for (const [name, origins] of authoredNames) {
		for (const origin of origins) addName(names, name, origin);
	}
	const anticipation = firesSwitch(authoredNames, ANTICIPATION_SWITCHES);
	const ownBackdrop = input.ownBackdrop === true;
	for (const need of codedMountNeeds(data, freeSpins, anticipation, boardless, ownBackdrop)) {
		addName(names, need, 'coded mount');
	}

	// A boardless game draws no symbol cell: a stock symbol rig it names is kept by that name.
	const config = input.config;
	if (!boardless) collectSymbolNames(input, symbols, names, data.featureShots);

	// The config names symbols by the same ids as the symbol rigs; the symbol rule decides those.
	const configNames: Names = new Map();
	collectNames(withoutInfoImages(config), configNames, 'game config');
	for (const key of SYMBOL_RIG_KEYS) configNames.delete(key);

	const reasons: Partial<Record<StockKey, string[]>> = {};
	const keep = (key: StockKey, origins: Iterable<string>): void => {
		reasons[key] = [...new Set([...(reasons[key] ?? []), ...origins])];
	};
	for (const key of boardless ? BOARDLESS_ALWAYS_KEPT : ALWAYS_KEPT) keep(key, ['always']);
	// A frame a project symbol sheet registers under the same bare name draws from that sheet, so it
	// keeps no stock frame sheet: keeping both registered the name twice (Pixi's "[Cache] already has
	// key") and left which one drew to load order. A stock rig or font of that name still keeps its key.
	const projectFrames = new Set(
		(symbols?.index?.sheets ?? []).flatMap((sheet) => sheet.names ?? []),
	);
	for (const [name, origins] of [...names, ...configNames]) {
		for (const key of stockKeysNamedBy(name)) {
			if (projectFrames.has(name) && FRAME_SHEET_KEYS.has(key)) continue;
			keep(
				key,
				[...origins].map((o) => `${o}: ${name}`),
			);
		}
	}
	for (const group of KEPT_TOGETHER) {
		const by = group.find((key) => reasons[key]);
		if (by) for (const key of group) if (!reasons[key]) keep(key, [`kept with ${by}`]);
	}

	// A def the walk never expanded, or one the runtime also mounts from a scene it builds itself, may
	// render with its defaults; a project default may fill any param an instance leaves unset. Every
	// name either holds still counts.
	const artNames = new Set([...names.keys(), ...configNames.keys()]);
	const kept: Names = new Map();
	for (const def of data.componentDefs ?? []) {
		if (
			!isRecord(def) ||
			!expanded.has(`${def.id}@${def.version}`) ||
			CODE_MOUNTED_DEFS.has(def.id)
		) {
			collectNames(def, kept, 'unplaced component');
		}
	}
	collectNames(data.artReferences, kept, 'art references');
	for (const name of kept.keys()) artNames.add(name);
	return {
		needed: new Set(Object.keys(reasons) as StockKey[]),
		reasons,
		editorArtUnused: editorArtUnused(data.editorArt, artNames),
	};
}

/**
 * SYMBOLS: every symbol the board can show, through the renderer's own merge (`symbolMap.ts`) and
 * state resolution (`symbolCell.ts`), for every state it can be asked for.
 */
function collectSymbolNames(
	input: StockAssetsInput,
	symbols: StockSymbolsDoc | undefined,
	names: Names,
	featureShots: StockAssetData['featureShots'],
): void {
	const merged = createSymbolMap({
		codedMap: SYMBOL_INFO_MAP as SymbolInfoMap,
		bakedMap: () => symbols?.map,
	}).getActiveSymbolInfoMap();
	// What the board can show is THE GATE (`game-config` `inPlay.ts`): the strips and the server's
	// declaration, plus the pots overlay's tokens. A dictionary entry nothing deals never draws.
	const config = input.config;
	const shown = new Set([...input.symbolsInPlay, ...symbolsUsed(config)]);
	// `engine-game` `gameConfig.ts` `initialBoard`: a board that deals nothing is padded with the
	// dictionary's first symbol, else `H1`.
	if (shown.size === 0) shown.add(Object.keys(config.symbols ?? {})[0] ?? 'H1');
	for (const name of Object.keys(SYMBOL_INFO_MAP)) if (names.has(name)) shown.add(name);
	for (const name of shown) {
		const states = merged[name];
		if (!states) continue;
		for (const state of new Set<string>([...SYMBOL_STATES, ...Object.keys(states)])) {
			const drawn = resolveSymbolState(states, state);
			if (drawn) collectNames(states[drawn], names, `symbol ${name}.${drawn}`);
		}
	}
	// A rules block's picture (`info`: a default the config names, or a hand-picked one) draws its
	// symbol's static art whether or not the board deals it (`infoManifest.ts` `buildSymbols`) —
	// unless the rule defaults to a feature shot the game ships, which is drawn in the symbol's place.
	for (const name of gameInfoPictureSymbols(config, { featureShots })) {
		const states = merged[name];
		if (shown.has(name) || !states) continue;
		const drawn = resolveSymbolState(states, 'static');
		if (drawn) collectNames(states[drawn], names, `info picture ${name}.${drawn}`);
	}
}

/**
 * The node's own art fields the renderer never reads with these params (`LayoutNodeView`
 * `spriteRef`): a field bound to a param that holds a value draws that value, and a sprite whose
 * frame is a scoped ref (`<sheet>::<frame>`) draws from that sheet whatever its own `assetKey`.
 * A component's static `assetKey`/`region` there is only the default its author picked the frame
 * from.
 */
function unreadOwnFields(node: Record<string, unknown>, params: Params): Record<string, undefined> {
	const bindings = isRecord(node.paramBindings)
		? (node.paramBindings as Record<string, string>)
		: undefined;
	const out: Record<string, undefined> = {};
	const boundKey = resolveBoundValue(bindings, 'assetKey', params);
	if (typeof boundKey === 'string' && boundKey) out.assetKey = undefined;
	if (node.kind !== 'sprite') return out;
	const boundRegion = resolveBoundValue(bindings, 'region', params);
	if (typeof boundRegion === 'string') out.region = undefined;
	const region = typeof boundRegion === 'string' ? boundRegion : node.region;
	if (typeof region === 'string' && parseScopedFrameRef(region).assetKey) out.assetKey = undefined;
	return out;
}

/**
 * The asset-table keys of the project's exported art (`editor-scenes.ts` `bakedEditorArtAssets`)
 * that no name reaches. A sheet is reached by its manifest key, a scoped ref into it, or any of its
 * frame names (its frames also register bare, `pixi-svelte` `assetLoad.ts`) — always, when the bundle
 * predates the export recording them; an image by its key; a
 * rig by its key or its bundle folder (`RigProvider.svelte`). The export ships every default a
 * component declares (`apps/launcher-api` `editorArtExport.ts`), so art only a default names that
 * every placement overrides lands here.
 */
function editorArtUnused(art: StockEditorArt | undefined, names: ReadonlySet<string>): string[] {
	if (!art) return [];
	const sheetRefs = new Set<string>();
	const frames = new Set<string>();
	const bundles = new Set<string>();
	for (const name of names) {
		const scoped = parseScopedFrameRef(name);
		if (scoped.assetKey) sheetRefs.add(scoped.assetKey);
		frames.add(scoped.region);
		bundles.add(rigBundleOf(name));
	}
	const unused: string[] = [];
	for (const sheet of art.sheets ?? []) {
		const tableKey = `editorArt/${sheet.json}`;
		const reached =
			names.has(sheet.key) ||
			names.has(tableKey) ||
			sheetRefs.has(sheet.key) ||
			!Array.isArray(sheet.names) ||
			sheet.names.some((frame) => frames.has(frame));
		if (!reached) unused.push(tableKey);
	}
	for (const image of art.images ?? []) if (!names.has(image.key)) unused.push(image.key);
	for (const rig of art.spines ?? []) {
		if (!names.has(rig.key) && !bundles.has(rigBundleOf(rig.key))) unused.push(rig.key);
	}
	return unused;
}

const rigBundleOf = (value: string): string => RIG_BUNDLE_PATH.exec(value)?.[1] ?? value;

/** Defs placed by scenes the engine builds at runtime rather than reads from the doc
 *  (`engine-layout` `buyFeatureScene.ts`, `hudMenuScenes.ts`, `freeSpinScenes.ts`). */
const CODE_MOUNTED_DEFS: ReadonlySet<string> = new Set([
	'featureCard',
	'button',
	'optionCard',
	'tapToContinue',
]);

/**
 * The asset table without the stock keys `needed` leaves out. A key is removed only while its entry
 * is still the stock one: a project asset registered under the same name replaced it in the table
 * and stays. Compared by type and source rather than identity, because the table the game holds is
 * a `$state` proxy of these entries.
 */
export function withoutStockAssets<T extends Record<string, unknown>>(
	registered: T,
	stock: Record<string, unknown>,
	needed: ReadonlySet<string>,
): { assets: T; skipped: string[] } {
	const skipped = Object.keys(stock).filter(
		(key) => !needed.has(key) && key in registered && sameEntry(registered[key], stock[key]),
	);
	if (skipped.length === 0) return { assets: registered, skipped };
	const assets = { ...registered };
	for (const key of skipped) delete assets[key];
	return { assets, skipped };
}

const sameEntry = (a: unknown, b: unknown): boolean =>
	isRecord(a) &&
	isRecord(b) &&
	a.type === b.type &&
	JSON.stringify(a.src) === JSON.stringify(b.src);
