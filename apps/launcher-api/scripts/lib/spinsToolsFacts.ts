/**
 * The tool and info facts `check:spins-modes-tools` pins for every CURRENT doc (bonus-games Phase 8c):
 * the Scene Editor's scene set and add-on screens, the Flow add-ons, grafted starter flow and publish
 * verdict, the Win Text lines and Localization sections, the `/symbols` page data and the info page's
 * paytable / paylines / grid. Built from APIs `main` already had, so the same module run on a `main`
 * tree measures the digests the gate compares against (`--print`) — save the borut sample's pots
 * edit, which goes through the split-form writers (`main` wrote its `potsOverlay` mirror).
 */

import { createHash } from 'node:crypto';
import { freshDrivenSeedDoc, graftAddOnSteps } from 'engine-flow-v2';
import {
	addOnSceneIds,
	engineOwnedOnly,
	getFullSceneSet,
	resolveWinText,
	resolveWinTextForMode,
	type Scene,
	type WinTextDoc,
} from 'engine-layout';
import {
	HOLD_AND_WIN_PRESETS,
	HOLD_AND_WIN_TEMPLATES,
	addPotsOverlay,
	bookOfThermopylaePreset,
	flowAddOnsOf,
	normalizeGameConfigDoc,
	potsOverlayOf,
	respinModeIds,
	setOverlayPots,
	shownPaytable,
	symbolsInPlay,
	type GameConfigDoc,
	type PotsOverlayPresetId,
} from 'game-config';
import { createGameConfig } from '../../../../packages/engine-game/src/game/gameConfig.ts';
import { sceneSetOptionsFor } from '../../src/lib/addOns.ts';
import { validateFlowV2Against } from '../../src/lib/server/flowV2Validation.ts';
import { gameConfigDefaultFor } from '../../src/lib/server/gameConfigDefaults.ts';
import { harvestProjectWinText } from '../../src/lib/server/localizationHarvest.ts';
import { symbolDefaultsFor, symbolGrid } from '../../src/lib/server/symbolDefaults.ts';
import { symbolsPageConfig } from '../../src/lib/server/symbolsPageConfig.ts';

export const normalize = (raw: unknown): GameConfigDoc => {
	const doc = normalizeGameConfigDoc(structuredClone(raw));
	if (!doc) throw new Error('config did not normalize');
	return doc;
};

export const withOverlay = (doc: GameConfigDoc, id: PotsOverlayPresetId): GameConfigDoc => {
	const result = addPotsOverlay(doc, id);
	if (!result.ok) throw new Error(result.reason);
	return normalize(result.doc);
};

export const EMPTY_LIBRARY = { version: 2 as const, functions: [] };

export const scenesFor = (kind: string, doc: GameConfigDoc | null): Scene[] =>
	engineOwnedOnly(getFullSceneSet(kind, sceneSetOptionsFor(kind, doc))!).scenes;

/** An authored Win Text doc every current doc's lines are read through. */
export const AUTHORED_WIN_TEXT: WinTextDoc = {
	version: 1,
	lineMessage: { default: '{count} {symbolName}', byCount: { '5': 'FIVE!' } },
	winLevels: { big: 'BIG WIN' },
	jackpots: { award: '{jackpot}!' },
	respins: { counter: '{count} LEFT' },
};

/** Every current doc the gate holds byte-identical: [name, kind, doc]. */
export function currentDocs(): [string, string, GameConfigDoc | null][] {
	const lines = normalize(gameConfigDefaultFor('lines'));
	const book = normalize(bookOfThermopylaePreset());
	const borut = withOverlay(book, 'threePots');
	const pots = potsOverlayOf(borut)!;
	setOverlayPots(borut, {
		...pots,
		pots: pots.pots.map((p) => (p.id === 'green' ? { ...p, bonus: { mode: 'freeSpins' } } : p)),
	});
	return [
		['no config', 'lines', null],
		['lines', 'lines', lines],
		['ways', 'ways', normalize(gameConfigDefaultFor('ways'))],
		['cluster', 'cluster', normalize(gameConfigDefaultFor('cluster'))],
		['a Book-of game', 'lines', book],
		...Object.entries(HOLD_AND_WIN_PRESETS).map(([id, doc]): [string, string, GameConfigDoc] => [
			`hw-${id}-sample`,
			'holdAndWin',
			normalize(doc),
		]),
		...Object.entries(HOLD_AND_WIN_TEMPLATES).map(([id, doc]): [string, string, GameConfigDoc] => [
			`holdAndWin template ${id}`,
			'holdAndWin',
			normalize(doc),
		]),
		...(['threePots', 'potsToFreeSpins'] as PotsOverlayPresetId[]).map(
			(id): [string, string, GameConfigDoc] => [`lines + ${id}`, 'lines', withOverlay(lines, id)],
		),
		['borut-pots-sample', 'lines', borut],
	];
}

export const digest = (value: unknown): string =>
	createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

/** The info page's data for `doc` with no mode bound (the base game): its paytable rows, paylines,
 *  grid and divisor, read through the engine's own config accessors. */
export function baseInfoData(doc: GameConfigDoc) {
	const config = createGameConfig<string>({ bakedConfig: () => doc, compiledConfig: doc });
	return {
		paytable: shownPaytable(doc.symbols, symbolsInPlay(doc)),
		paylines: config.getPaylines(),
		board: config.boardDimensions(),
		rows: config.getNumRows(),
		divisor: config.payoutDivisor(),
	};
}

/** The scene-set facts of `doc` over only the screens `keep` passes (all of them by default), each
 *  screen through `edit` (as it is by default). */
export function sceneFactsOf(
	kind: string,
	doc: GameConfigDoc | null,
	keep: (sceneId: string) => boolean = () => true,
	edit: (scene: Scene) => Scene = (scene) => scene,
): { scenes: string; addOnScreens: string } {
	const options = sceneSetOptionsFor(kind, doc);
	const set = getFullSceneSet(kind, options)!;
	return {
		scenes: digest({ ...set, scenes: set.scenes.filter((scene) => keep(scene.id)).map(edit) }),
		addOnScreens: digest(addOnSceneIds(kind, options).filter(keep)),
	};
}

/**
 * The `/symbols` fact of `doc` without what the per-row states (2026-10-23) added — each row's
 * `plays`, the `holdAndWinRows` group and that group's place at the end of `symbols` — and without
 * `coinLabelSymbols` (2026-12-04, pinned by `check:bonus-modes-tools`), so the rest is still compared with
 * `main`.
 */
export function symbolsFactAsMain(kind: string, doc: GameConfigDoc | null): string {
	const defaults = symbolDefaultsFor(kind);
	const {
		spinsModes: _spins,
		plays: _plays,
		holdAndWinRows: _rows,
		coinLabelSymbols: _coinLabelSymbols,
		...page
	} = symbolsPageConfig(kind, defaults, { doc, source: 'authored', etag: null });
	return digest({ ...page, symbols: symbolGrid(defaults, doc).symbols });
}

/**
 * The collector bonus's Win Text (Hold and Win Phase 14b, 2026-11-09): four feature lines and the
 * enhancement names, the same defaults for every doc, pinned by engine-layout's
 * `test-win-text-hold-and-win.mjs`; and the partner's surprise trigger's "SURPRISE!" (2026-11-13).
 * Left out of the Win Text and Localization facts, which stay main's.
 */
const ENHANCEMENT_FEATURE_KEYS = [
	'enhancementsActive',
	'superBonus',
	'boostHit',
	'multiplyHit',
	'enhancementNames',
	'featureTopUp',
] as const;
const ENHANCEMENT_SOURCES = new Set([
	'{enhancements} ACTIVE',
	'SUPER BONUS',
	'+{amount}',
	'×{count}',
	'EXPAND',
	'BOOST',
	'MULTIPLY',
	'RESPIN',
	'SURPRISE!',
]);
const withoutEnhancementText = (feature: Record<string, unknown>) =>
	Object.fromEntries(
		Object.entries(feature).filter(
			([key]) => !(ENHANCEMENT_FEATURE_KEYS as readonly string[]).includes(key),
		),
	);

/** Every fact of `doc`, digested. */
export function factsOf(kind: string, doc: GameConfigDoc | null): Record<string, string> {
	const addOns = flowAddOnsOf(doc);
	const seed = graftAddOnSteps(freshDrivenSeedDoc(kind), addOns).doc;
	// `spinsModes` is Phase 8c's own key (always empty here, pinned by the gate) and `coinLabelSymbols`
	// (2026-12-04) is pinned by `check:bonus-modes-tools`; the rest is main's.
	const {
		spinsModes: _spins,
		coinLabelSymbols: _coinLabelSymbols,
		...symbols
	} = symbolsPageConfig(kind, symbolDefaultsFor(kind), {
		doc,
		source: 'authored',
		etag: null,
	}) as ReturnType<typeof symbolsPageConfig> & { spinsModes?: unknown };
	const respinModes = doc ? respinModeIds(doc) : [];
	return {
		...sceneFactsOf(kind, doc),
		flowAddOns: digest(addOns),
		flowSeed: digest(seed),
		flowVerdict: digest(
			validateFlowV2Against(seed, scenesFor(kind, doc), null, EMPTY_LIBRARY, [], addOns),
		),
		// `featurePlacement` (2026-10-26) is the same defaults for every doc, pinned by engine-layout's
		// `test-win-text-hold-and-win.mjs`, and so is `toast.symbolImageSize` (2026-10-28), pinned by
		// `check:win-text-doc`; the rest is main's.
		winText: digest(
			[
				resolveWinText(AUTHORED_WIN_TEXT),
				...respinModes.map((mode) => resolveWinTextForMode(AUTHORED_WIN_TEXT, mode)),
			].map(({ featurePlacement: _placement, ...resolved }) => {
				const { symbolImageSize: _size, ...toast } = resolved.toast;
				return { ...resolved, toast, feature: withoutEnhancementText(resolved.feature) };
			}),
		),
		localization: digest(
			harvestProjectWinText(AUTHORED_WIN_TEXT, kind, doc).map((section) => ({
				...section,
				items: section.items.filter((item) => !ENHANCEMENT_SOURCES.has(item.source)),
			})),
		),
		symbols: digest(symbols),
		info: doc ? digest(baseInfoData(doc)) : 'none',
	};
}

/** Run directly: print every current doc's facts (to measure `main`'s). */
if (process.argv[1]?.endsWith('spinsToolsFacts.ts')) {
	const out: Record<string, string> = {};
	for (const [name, kind, doc] of currentDocs()) {
		for (const [fact, value] of Object.entries(factsOf(kind, doc)))
			out[`${name} · ${fact}`] = value;
	}
	console.log(JSON.stringify(out, null, '\t'));
}
