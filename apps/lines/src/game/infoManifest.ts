import type { InfoManifest, InfoSymbolIcon, InfoTheme } from 'components-ui-pixi';
import {
	featureShotsFromIndex,
	resolveGameInfo,
	type GameConfigDoc,
	type GameInfo,
} from 'game-config';
import { DEFAULT_DENOM } from 'delivery-profile';
import { stateConfig, stateI18n, stateOperator } from 'state-shared';
import { numberToCurrencyString } from 'utils-shared/amount';

import { bakedInfoShots } from '../editor-scenes';
import {
	activePaytableInputs,
	activeWaysCount,
	getActiveGameConfig,
	getNumRows,
	getPaylines,
	paylineColor,
} from './gameConfig';
import { numLines, paytable } from './paytable';
import { getSymbolInfo } from './utils';
import { SYMBOL_SIZE } from 'engine-game';
import type { SymbolName } from './types';

// Build the symbol-id -> static icon map for the symbols shown in the paytable and beside a rules
// block (its symbol `picture`), from the game's own getSymbolInfo. This is the only game-specific glue; the shared <InfoOverlay>
// stays generic.
//
// LAZY by design: a `get symbols()` accessor, NOT a top-level loop. In live runtime mode
// (Invisible Game Maker) the symbol overrides arrive via an async fetch that resolves AFTER
// module evaluation, so reading `getSymbolInfo` at import time would capture the coded
// template bindings (and also memoise the symbol map to them — see `symbolMap.ts`). The
// overlay reads `manifest.symbols` only when the info page opens (a user action, long after
// the runtime bundle is applied), so deferring the build to access time resolves the
// authored bindings. Recomputed per access (the paytable is small); no memo to go stale.
function buildSymbols(): Record<string, InfoSymbolIcon> {
	const names = new Set(paytable().map((entry) => entry.on.of));
	for (const section of gameInfo().sections) {
		for (const block of section.blocks)
			if (block.picture?.kind === 'symbol') names.add(block.picture.id);
	}
	const symbols: Record<string, InfoSymbolIcon> = {};
	for (const name of names) {
		const info = getSymbolInfo({ rawSymbol: { name: name as SymbolName }, state: 'static' }) as {
			type?: string;
			assetKey?: string;
			animationName?: string;
			sizeRatios: { width: number; height: number };
		};
		// A symbol with no static sprite or rig bound draws nothing beside its row or block.
		if ((info.type !== 'sprite' && info.type !== 'spine') || !info.assetKey) continue;
		symbols[name] = {
			type: info.type,
			assetKey: info.assetKey,
			animationName: info.animationName,
			sizeRatios: info.sizeRatios,
		};
	}
	return symbols;
}

/**
 * The operator's money figures: the bet range (the ladder the player can actually pick from, after
 * any operator clamp) and what one credit is worth. Each only when the operator asked for it.
 */
const operatorFigures = (): { betRange?: string; creditValue?: string } => {
	const levels = stateConfig.betAmountOptions.filter((level) => level > 0);
	const betRange =
		stateOperator.showBetRanges && levels.length
			? `${numberToCurrencyString(Math.min(...levels))} – ${numberToCurrencyString(Math.max(...levels))}`
			: undefined;
	const denom = stateOperator.denom ?? DEFAULT_DENOM;
	// A credit may be worth less than a cent (0.001), and printing it to the cent would state a
	// wrong value on a regulated surface — so it gets as many decimals as it has (a valid denom has
	// at most six).
	const creditDecimals = Math.min(6, `${denom}`.split('.')[1]?.length ?? 0);
	const creditValue = stateOperator.showCreditValue
		? numberToCurrencyString(denom, creditDecimals)
		: undefined;
	return { ...(betRange ? { betRange } : {}), ...(creditValue ? { creditValue } : {}) };
};

/** The active config with the paylines the board plays (the server's declared lines when it is
 *  authoritative, a spins mode's own while it is on top), so the rules state the count the
 *  paylines page draws. */
const playedDoc = (): GameConfigDoc => ({
	...getActiveGameConfig(),
	paylines: Object.fromEntries(getPaylines().map((line, i) => [String(i + 1), line])),
});

/**
 * The info pages, generated from the active config by `game-config`'s `resolveGameInfo` with the
 * author's `info` overrides applied. Each payback appears only where the operator allows it: the RTP
 * on `jurisdiction.displayRTP` (the Play4Fun facade sets it from the embed page's
 * `showTheoreticalPayback`), a bought feature's on `showBuyBonusPayback` — and neither the buy block
 * nor its RTP while the launch forbids buying one — and the ante's on `showHighChancePayback`. The
 * symbols the rules name are the ones the board on screen deals (`activePaytableInputs`: the
 * server's declared set when it is authoritative, a spins bonus mode's own strips while it is on
 * top), as the paytable's are, and the ways count is the board's (`activeWaysCount`: the grid the
 * RGS declares), as the paytable's per-way stake is. A rule's default picture is its captured
 * feature shot where the game ships one: the shipped info-image index names the rule each shot
 * pictures (`featureShotsFromIndex`, the reading `/config` and the export make of the project's).
 */
const gameInfo = (): GameInfo =>
	resolveGameInfo(playedDoc(), {
		displayRTP: stateConfig.jurisdiction.displayRTP,
		showBuyBonusPayback: stateOperator.showBuyBonusPayback,
		showHighChancePayback: stateOperator.showHighChancePayback,
		disabledBuyFeature: stateConfig.jurisdiction.disabledBuyFeature,
		formatNumber: (n) => stateI18n.i18n.number(n),
		symbolsInPlay: activePaytableInputs().inPlay,
		waysCount: activeWaysCount(),
		featureShots: featureShotsFromIndex(bakedInfoShots()),
		...operatorFigures(),
	});

const colour = (hex: string | undefined): number | undefined =>
	hex ? Number.parseInt(hex.slice(1), 16) : undefined;

/** `info.theme`'s font, `#rrggbb` colours, dim, page bottom and right edge as the overlay's numeric
 *  theme; unset ⇒ its defaults. The opacity is clamped here: the validator reports one out of range, but
 *  a stored one still draws. */
const theme = ({
	fontFamily,
	titleColor,
	textColor,
	accentColor,
	headingColor,
	backgroundColor,
	backgroundAlpha,
	bottom,
	right,
}: GameInfo['theme']): InfoTheme => {
	const out: InfoTheme = {
		fontFamily,
		titleColor: colour(titleColor),
		textColor: colour(textColor),
		accentColor: colour(accentColor),
		headingColor: colour(headingColor),
		dimColor: colour(backgroundColor),
		dimAlpha: backgroundAlpha === undefined ? undefined : Math.min(1, Math.max(0, backgroundAlpha)),
		bottom,
		right,
	};
	return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
};

// Every config-derived field is an ACCESSOR, for the same reason `symbols` already was: this
// module is imported at boot, long before the live runtime bundle's async fetch resolves, so a
// plain value here would capture the compiled template's paytable, line count and paylines and the
// info page would show the sample game's numbers forever. Deferring to access time — the overlay
// only reads these when the player opens the info page — resolves the authored config.
export const infoManifest: InfoManifest = {
	get paytable() {
		return paytable();
	},
	get numLines() {
		return numLines();
	},
	get paylines() {
		return getPaylines();
	},
	// The authored per-line colours (Invisible Game Config), aligned to `paylines` by declaration
	// index — the SAME index `paylineColor` maps to a line id — so the rules-page grid draws each
	// line in the colour its win line uses. `undefined` for an un-coloured line ⇒ the grid falls
	// back to the theme accent, keeping an un-coloured game byte-identical to before.
	get paylineColors() {
		return getPaylines().map((_line, i) => paylineColor(i));
	},
	get numRows() {
		return getNumRows();
	},
	symbolSize: SYMBOL_SIZE,
	get symbols() {
		return buildSymbols();
	},
	// Source-as-key copy: the overlay renders it through `translate()`, and `/localization` harvests
	// the same `resolveGameInfo` output (`harvestGameInfoText`).
	get sections() {
		return gameInfo().sections;
	},
	get theme() {
		return theme(gameInfo().theme);
	},
};
