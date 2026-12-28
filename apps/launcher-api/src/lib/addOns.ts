import type { SceneSetOptions } from 'engine-layout';
import {
	bonusCapabilityInputs,
	flowAddOnsOf,
	holdAndWinMaxRows,
	resolveExpandingSymbol,
	resolveFamily,
	resolveMeters,
	resolveOutcome,
	respinModeDecls,
	spinsModeDecls,
	type GameConfigDoc,
	type GameOutcome,
} from 'game-config';

/** What a project's Game Config adds to its kind (docs/design/pots-overlay.md §4, bonus-games.md
 *  §2.4): a declared respin mode (`holdAndWin`), the pots overlay's block, and the Book-of expanding
 *  special (docs/design/book-feature.md §3.3) — the `KindCapabilityConfig` flags the kind-gated
 *  editor surfaces read. All `false` without a config, which `kindCapabilities` answers exactly as
 *  it does with no config at all. A config of another family than a slot (game-families.md §6.1)
 *  adds its `family` and `outcome`; a slot's carries neither, so its answers are unchanged. */
export type ProjectAddOns = {
	holdAndWin: boolean;
	potsOverlay: boolean;
	expandingSymbol: boolean;
	family?: string;
	outcome?: GameOutcome;
};

type AddOnDoc =
	| Pick<
			GameConfigDoc,
			| 'coinOverlay'
			| 'modes'
			| 'freeSpins'
			| 'symbols'
			| 'paddingReels'
			| 'coinBoard'
			| 'family'
			| 'outcome'
	  >
	| null
	| undefined;

/** A declared respin mode, as the Scene Editor and Invisible Symbols show it. */
export type RespinModeInfo = {
	id: string;
	/** The name the tools show: the mode's label, else its id. */
	label: string;
	/** Its board grows to this many rows (its rules' `expansion`, or the rows its enhancements can
	 *  open). */
	maxRows?: number;
	/** Its board's added rows draw above the base grid, or alternate below and above (its rules'
	 *  `addRowsAt`); absent ⇒ below. */
	addRowsAt?: 'above' | 'split';
	/** Its rules' jackpot tiers, in order. */
	jackpotTiers: string[];
	/** The server draws entry enhancements for it (its rules' `enhancements`). */
	enhancements?: true;
	/** It rolls a text reel over each collector (its rules' `collectorRoll`). */
	collectorRoll?: true;
};

/**
 * Every respin mode with rules the project declares (design bonus-games.md §2.1), read through the
 * split form so a legacy doc lists the mode its block implies. A rule-less respin mode is inert
 * (`/config` → Bonus modes gives it rules), so no tool shows it. The primary respin mode (the one
 * the legacy `holdAndWin` key mirrors) comes first, then the rest in declaration order.
 */
export function respinModesOf(doc: AddOnDoc): RespinModeInfo[] {
	if (!doc) return [];
	return respinModeDecls(doc).map((mode) => {
		const enhancements = mode.holdAndWin.enhancements === true;
		const at = mode.holdAndWin.addRowsAt;
		const rowsAt = at === 'above' || at === 'split' ? at : undefined;
		const maxRows = holdAndWinMaxRows(mode.holdAndWin);
		return {
			id: mode.id,
			label: mode.label ?? mode.id,
			...(maxRows ? { maxRows } : {}),
			...(maxRows && rowsAt ? { addRowsAt: rowsAt } : {}),
			jackpotTiers: (mode.holdAndWin.jackpots ?? []).map((jackpot) => jackpot.name),
			...(enhancements ? { enhancements: true as const } : {}),
			...(mode.holdAndWin.collectorRoll ? { collectorRoll: true as const } : {}),
		};
	});
}

/**
 * The project's add-ons, plus the pot ids its pots screen shows: every resolved meter, the Hold
 * and Win block's first. Both add-ons come from the split form (game-config's
 * `bonusCapabilityInputs`): the respin feature when a declared respin mode has rules, the pots
 * overlay when the coin overlay drops tokens. Coin roles follow the respin feature alone
 * (`kindCapabilities().coinSymbols`), so a pots-only host's valueless tokens add none. The meters
 * are read through `flowAddOnsOf`, the one reader Invisible Flow composes from too. `potIds` is
 * null when no config resolves, so the scene set keeps its built-in pots.
 */
export function projectAddOns(doc: AddOnDoc): {
	addOns: ProjectAddOns;
	potIds: string[] | null;
} {
	const { meters } = flowAddOnsOf(doc);
	const bonus = doc ? bonusCapabilityInputs(doc) : undefined;
	const holdAndWin = bonus?.respinMode ?? false;
	const potsOverlay = bonus?.potsOverlay ?? false;
	const expandingSymbol = resolveExpandingSymbol(doc ?? undefined) !== undefined;
	const family = resolveFamily(doc);
	return {
		addOns: {
			holdAndWin,
			potsOverlay,
			expandingSymbol,
			...(family !== 'slot' ? { family, outcome: resolveOutcome(doc) } : {}),
		},
		potIds: doc ? meters : null,
	};
}

/** No respin mode has a jackpot tier (a plain Hold and Win with Jackpots off): the scene set leaves
 *  out the Jackpot bar. False without a respin mode, so every other set is unchanged. */
export const noJackpotTiers = (modes: readonly RespinModeInfo[]): boolean =>
	modes.length > 0 && modes.every((mode) => mode.jackpotTiers.length === 0);

/** The tallest board any respin mode grows to — the rows the base reel grid reserves. */
export function respinMaxRows(modes: readonly RespinModeInfo[]): number | undefined {
	const rows = Math.max(0, ...modes.map((mode) => mode.maxRows ?? 0));
	return rows || undefined;
}

/** Where the tallest respin board draws its added rows — above the base grid (the base reel grid's
 *  reserve lowers it instead of lifting it) or alternating (`split`); `undefined` ⇒ below. */
export const respinRowsAt = (modes: readonly RespinModeInfo[]): RespinModeInfo['addRowsAt'] => {
	const rows = respinMaxRows(modes);
	return modes.find((mode) => mode.maxRows === rows && mode.addRowsAt)?.addRowsAt;
};

/**
 * The scene-set options a project's layout is seeded from. A Hold and Win kind's own block is its
 * base game, so only an overlay names its pots there; every other kind gets the add-on screens
 * whenever its config carries either. `maxRows` is the tallest respin board, and `respinModes`
 * names every respin mode with its own `maxRows`, so each gets its own screens; `spinsModes` names
 * every spins mode, so each gets its own free-spin screens. Without an add-on or a spins mode the
 * result is what the scaffold has always passed (`maxRows` alone, read by the Hold and Win kind
 * only), so its layout is unchanged. A Hold and Win coin board (`coinBoard`) gets the coin-board
 * template's screens. A Hold and Win whose respin mode draws enhancements gets the Enhancements
 * screen and its two banners (`enhancements`).
 */
export function sceneSetOptionsFor(gameType: string, doc: AddOnDoc): SceneSetOptions {
	const { addOns, potIds } = projectAddOns(doc);
	const modes = respinModesOf(doc);
	const spins = doc ? spinsModeDecls(doc) : [];
	const maxRows = respinMaxRows(modes);
	const rowsAt = respinRowsAt(modes);
	const addOn =
		gameType === 'holdAndWin' ? addOns.potsOverlay : addOns.holdAndWin || addOns.potsOverlay;
	return {
		...(maxRows ? { maxRows } : {}),
		...(maxRows && rowsAt ? { addRowsAt: rowsAt } : {}),
		...(noJackpotTiers(modes) ? { jackpotBar: false as const } : {}),
		...(gameType === 'holdAndWin' && doc?.coinBoard ? { coinBoard: true as const } : {}),
		...(gameType === 'holdAndWin' && modes.some((mode) => mode.enhancements)
			? { enhancements: true as const }
			: {}),
		...(gameType === 'holdAndWin' && modes.some((mode) => mode.collectorRoll)
			? { collectorRoll: true as const }
			: {}),
		...(modes.length
			? {
					respinModes: modes.map(({ id, label, maxRows, addRowsAt }) => ({
						id,
						label,
						...(maxRows ? { maxRows } : {}),
						...(addRowsAt ? { addRowsAt } : {}),
					})),
				}
			: {}),
		...(spins.length
			? { spinsModes: spins.map((mode) => ({ id: mode.id, label: mode.label ?? mode.id })) }
			: {}),
		...(addOn
			? {
					holdAndWin: addOns.holdAndWin,
					potsOverlay: addOns.potsOverlay,
					...(potIds ? { potIds } : {}),
				}
			: {}),
	};
}

/** Each pots overlay token → the pots it fills. Tokens are never on a strip, so the in-play set
 *  misses them and a tool lists them from here. Empty without the block. */
export function overlayTokenPots(doc: AddOnDoc): Record<string, string[]> {
	const tokens: Record<string, string[]> = {};
	for (const meter of doc ? resolveMeters(doc) : []) {
		if (meter.source === 'overlay') (tokens[meter.symbol] ??= []).push(meter.id);
	}
	return tokens;
}
