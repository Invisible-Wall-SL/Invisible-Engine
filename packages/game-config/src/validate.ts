/**
 * Invisible Game Config — the LOUD half. {@link normalizeGameConfigDoc} silently drops what cannot
 * be interpreted; this reports what is merely wrong, so the author sees it in the tool and the bake
 * can refuse to ship it.
 *
 * The split exists because a canonicalizer runs at SAVE time, when the author may be mid-edit —
 * deleting their half-typed payline would destroy work. A validator runs when it matters (on the
 * page, at bake, at boot) and only ever talks.
 *
 * Severity is the whole point of the return shape:
 *  - `error` — the game will visibly misbehave (a payline pointing off the grid draws off-board).
 *  - `warning` — a config that renders but lies (a paytable row for a symbol no strip deals is the
 *    `W` bug verbatim: an advertised payout nobody can win).
 * Phase 3 turns the boot-time symbol check into the "loud warning for a symbol with no art" the
 * design doc calls for; the same function serves it.
 */

import { validateHoldAndWin } from './holdAndWin';
import { gameTypeForMode, resolveGameModes, validateGameModes } from './modes';
import { winModelIssues } from './spinsGame';
import { validateBonusModes } from './bonusGames';
import { validateCoinBoard } from './coinBoard';
import { validateBonusImports } from './bonusImports';
import { validateExpandingSymbol } from './expandingSymbol';
import { validateExpandingWilds } from './expandingWilds';
import { validateFreeSpins } from './freeSpins';
import { validateGrowingWild } from './growingWild';
import { validatePotsOverlay } from './potsOverlay';
import { symbolsInPlay } from './inPlay';
import { resolveWinLevels } from './winLevels';
import type { GameConfigDoc } from './types';
import { resolveWinModel } from './winModel';

import { resolveGrid } from './grid';
import { swapStyleUsesColumnStagger } from './reelBehaviour';
import { configSectionsOf } from './familySections';
import { validateFamily } from './familyValidate';
import { validateServerSymbolNames } from './serverSymbolNames';
import { validateGameInfo } from './gameInfo';

export type GameConfigIssueSeverity = 'error' | 'warning';

export type GameConfigIssue = {
	severity: GameConfigIssueSeverity;
	/** Dotted path into the doc, e.g. `paylines.7` or `symbols.W.paytable` — the tool uses it to
	 *  jump to the offending field. */
	path: string;
	message: string;
};

/**
 * Check a normalized doc against itself. Everything here is INTERNAL consistency; nothing needs
 * the RGS, the art, or the network, which is what makes it runnable in a fixture and at boot.
 *
 * Deliberately NOT checked: whether a symbol has art. That needs the symbol/asset registry, lives
 * on the other side of the bake, and belongs to the Symbols SM's surface — one fact, one home.
 *
 * Each check runs only where the doc's family shows its section on `/config`
 * (`configSectionsOf`), so a section the page hides never refuses a save. A slot shows every
 * section, so a slot doc is checked exactly as before families existed.
 */
export const validateGameConfigDoc = (doc: GameConfigDoc): GameConfigIssue[] => {
	const issues: GameConfigIssue[] = [];
	const inPlay = new Set(symbolsInPlay(doc));
	const grid = resolveGrid(doc);
	const sections = configSectionsOf(doc);

	if (sections.has('grid')) issues.push(...gridIssues(doc));
	// Non-`lines` win models are not decided by paylines, so a leftover payline table is inert
	// rather than wrong; each other arm gets the bounds check that IS meaningful for it.
	if (sections.has('winModel')) {
		issues.push(...winModelIssues({ ...doc, winModel: resolveWinModel(doc) }));
	}
	if (sections.has('reelBehaviour')) issues.push(...reelBehaviourIssues(doc));
	// STEPPED GRIDS (docs/design/stepped-grid.md).
	//
	// There is deliberately NO warning about a stepped board here beyond the inert-alignment one
	// below. Two were tried and both turned out to be wrong: a stepped CASCADE works (every cascade
	// seat already goes through `getSymbolSeat(reelIndex, ...)` and a drain drops by the COLUMN's own
	// length), and stepped + PERSPECTIVE composes now that the clip is a single compound mask rather
	// than one container per column. A validator that cries wolf is worse than a quiet one -- it
	// teaches an author to skim the panel, which is the panel's only job.
	if (sections.has('grid') && !grid.stepped && doc.gridAlign) {
		// An authored alignment on a rectangular board is inert — there is no slack to place. The
		// normalizer already drops it, so this only fires for a doc that reached the validator without
		// being normalized (a paste-in inspected before save), which is exactly when saying so helps.
		issues.push({
			severity: 'warning',
			path: 'gridAlign',
			message:
				'A column alignment is set but every reel is the same height, so there is nothing to align. Give the reels different row counts for it to do anything.',
		});
	}
	if (sections.has('symbols')) {
		issues.push(...symbolIssues(doc, inPlay));
		issues.push(...validateServerSymbolNames(doc));
	}
	if (sections.has('betModes')) issues.push(...betModeIssues(doc));
	if (sections.has('winLevels')) issues.push(...winLevelIssues(doc));
	if (sections.has('freeSpins')) issues.push(...validateFreeSpins(doc));
	if (sections.has('expandingSymbol')) issues.push(...validateExpandingSymbol(doc));
	if (sections.has('expandingWilds')) issues.push(...validateExpandingWilds(doc));
	if (sections.has('growingWild')) issues.push(...validateGrowingWild(doc));
	if (sections.has('bonusModes')) {
		issues.push(...validateHoldAndWin(doc));
		issues.push(...validatePotsOverlay(doc));
	}
	if (sections.has('gameModes')) issues.push(...validateGameModes(doc));
	if (sections.has('coinBoard')) issues.push(...validateCoinBoard(doc));
	if (sections.has('bonusModes')) {
		issues.push(...validateBonusModes(doc));
		issues.push(...validateBonusImports(doc));
	}
	issues.push(...validateFamily(doc));
	issues.push(...validateGameInfo(doc));

	return issues;
};

function gridIssues(doc: GameConfigDoc): GameConfigIssue[] {
	const issues: GameConfigIssue[] = [];
	const grid = resolveGrid(doc);
	if (doc.numReels <= 0) {
		issues.push({ severity: 'error', path: 'numReels', message: 'Grid has no reels.' });
	}

	// A spins mode on a grid of its own checks its strips against that grid (`./spinsGame`).
	const ownGridTypes = new Set(
		resolveGameModes(doc)
			.filter((mode) => mode.spins?.numReels !== undefined)
			.map(gameTypeForMode),
	);
	for (const [gameType, strips] of Object.entries(doc.paddingReels)) {
		if (ownGridTypes.has(gameType)) continue;
		if (strips.length !== doc.numReels) {
			issues.push({
				severity: 'error',
				path: `paddingReels.${gameType}`,
				message: `${gameType} has ${strips.length} reel strips but the grid is ${doc.numReels} reels wide.`,
			});
		}
		strips.forEach((strip, reel) => {
			// A strip shorter than the visible window cannot fill the column while spinning. Measured
			// against THAT COLUMN's height, not the board's tallest: on a stepped grid a 3-row column
			// is fully served by a 3-cell strip, and flagging it against a 5-row neighbour would report
			// an error about a column that is already full. Uniform grids are unaffected — every
			// column's height IS the max.
			const visible = grid.rowsForReel(reel);
			if (strip.length && strip.length < visible) {
				issues.push({
					severity: 'error',
					path: `paddingReels.${gameType}.${reel}`,
					message: `Reel ${reel + 1} strip has ${strip.length} cells, fewer than the ${visible} visible rows.`,
				});
			}
		});
	}

	return issues;
}

function reelBehaviourIssues(doc: GameConfigDoc): GameConfigIssue[] {
	const issues: GameConfigIssue[] = [];
	// Reel behaviour — every one of these describes a config that SAVES and RENDERS but silently
	// does nothing, which is the class of problem this validator exists to say out loud.
	const behaviour = doc.reelBehaviour;
	if (behaviour && behaviour.swapInPlace !== true) {
		if (behaviour.clearBoard) {
			issues.push({
				severity: 'warning',
				path: 'reelBehaviour.clearBoard',
				message:
					'Clear the board before the drop-in is set, but the board still rolls — a rolling round has no drop-in to clear ahead of, so this does nothing until Swap symbols in place is on.',
			});
		}
		if (behaviour.swapStyle) {
			issues.push({
				severity: 'warning',
				path: 'reelBehaviour.swapStyle',
				message:
					'A swap style is set but the board still rolls — the style only picks HOW a swap presents, so it does nothing until Swap symbols in place is on.',
			});
		}
	}
	// The stagger is live for every style whose columns arrive on their OWN beat, which the schema
	// names once (`swapStyleUsesColumnStagger`) rather than this re-deciding it per literal — the
	// warning below used to read `=== 'columnCascade'`, and a style added beside it would have been
	// told its perfectly live stagger did nothing.
	const staggeredStyle =
		behaviour?.swapStyle !== undefined && swapStyleUsesColumnStagger(behaviour.swapStyle);
	if (staggeredStyle && typeof behaviour?.columnStaggerMs === 'number') {
		// Not a range check — `normalizeReelBehaviour` already clamped the value. What is left to say
		// is what a LEGAL value costs.
		const total = behaviour.columnStaggerMs * Math.max(0, doc.numReels - 1);
		if (total > 1000) {
			issues.push({
				severity: 'warning',
				path: 'reelBehaviour.columnStaggerMs',
				message: `Each column starts ${behaviour.columnStaggerMs} ms after the one before it, so on ${doc.numReels} reels the last column only starts ${total} ms in — every round is that much slower.`,
			});
		}
	} else if (typeof behaviour?.columnStaggerMs === 'number' && behaviour.swapInPlace) {
		issues.push({
			severity: 'warning',
			path: 'reelBehaviour.columnStaggerMs',
			message:
				'A column stagger is set but the swap style is the drop-in, which lands the whole board at once. Choose the column cascade or emerge style for the columns to arrive at different times.',
		});
	}

	return issues;
}

function symbolIssues(doc: GameConfigDoc, inPlay: ReadonlySet<string>): GameConfigIssue[] {
	const issues: GameConfigIssue[] = [];
	// The `W` bug, generalized: a payout advertised for a symbol the game never deals. A pot token is
	// off the strips by design — it drops over a cell — so only a payout on one is worth saying.
	const tokens = new Set(doc.coinOverlay?.pots?.map((p) => p.token));
	for (const [name, symbol] of Object.entries(doc.symbols)) {
		if (inPlay.has(name)) continue;
		if (symbol.paytable?.length) {
			issues.push({
				severity: 'warning',
				path: `symbols.${name}.paytable`,
				message: `${name} pays in the paytable but appears on no reel strip, so the payout can never be won.`,
			});
		} else if (!tokens.has(name)) {
			issues.push({
				severity: 'warning',
				path: `symbols.${name}`,
				message: `${name} is in the dictionary but appears on no reel strip.`,
			});
		}
	}

	// The inverse, and the more dangerous one: the strips deal something the board cannot draw.
	for (const name of inPlay) {
		if (!doc.symbols[name]) {
			issues.push({
				severity: 'error',
				path: `symbols.${name}`,
				message: `${name} appears on a reel strip but has no entry in the symbol dictionary.`,
			});
		}
	}

	return issues;
}

function betModeIssues(doc: GameConfigDoc): GameConfigIssue[] {
	const issues: GameConfigIssue[] = [];
	if (!Object.keys(doc.betModes).length) {
		issues.push({
			severity: 'error',
			path: 'betModes',
			message: 'No bet modes — the bet selector would have nothing to offer.',
		});
	}

	// Bet-mode presentation is optional, but when authored it can contradict the math it decorates.
	for (const [mode, presentation] of Object.entries(doc.betModePresentation ?? {})) {
		const math = doc.betModes[mode];
		// normalize already drops presentation for a non-existent mode, so `math` is present here.
		if (presentation.kind === 'buy' && math && !math.buyBonus) {
			issues.push({
				severity: 'warning',
				path: `betModePresentation.${mode}.kind`,
				message: `${mode} is shown as a "buy" card but its math is not a buyBonus mode — the purchase would not trigger the feature.`,
			});
		}
		if (presentation.kind === 'ante' && !presentation.text?.title) {
			issues.push({
				severity: 'warning',
				path: `betModePresentation.${mode}.text`,
				message: `${mode} is an ante mode with no title — it will fall back to its id in the menu.`,
			});
		}
		if (presentation.toggle && presentation.kind !== 'ante') {
			issues.push({
				severity: 'warning',
				path: `betModePresentation.${mode}.toggle`,
				message: `${mode} is set to show as the HUD ante switch, but its kind is not "ante" — it stays a buy-menu card.`,
			});
		}
		for (const name of presentation.fillerSymbols ?? []) {
			if (!doc.symbols[name]) {
				issues.push({
					severity: 'error',
					path: `betModePresentation.${mode}.fillerSymbols`,
					message: `${mode}'s filler reels list ${name}, which has no entry in the symbol dictionary.`,
				});
			}
		}
	}

	return issues;
}

function winLevelIssues(doc: GameConfigDoc): GameConfigIssue[] {
	const issues: GameConfigIssue[] = [];
	// Win tiers are optional; when authored, the ladder must be internally consistent — the facade
	// emits a level by walking ascending thresholds, and the escalation start must name a real tier.
	const winTiers = resolveWinLevels(doc);
	if (winTiers) {
		const aliases = new Set<string>();
		let previous = -Infinity;
		for (const tier of winTiers) {
			if (aliases.has(tier.alias)) {
				issues.push({
					severity: 'error',
					path: `winLevels.${tier.level}.alias`,
					message: `Duplicate win-tier alias "${tier.alias}" — each tier needs a unique id.`,
				});
			}
			aliases.add(tier.alias);
			if (tier.threshold < previous) {
				issues.push({
					severity: 'error',
					path: `winLevels.${tier.level}.threshold`,
					message: `Tier "${tier.alias}" threshold ${tier.threshold} is below the previous tier — thresholds must ascend.`,
				});
			}
			previous = tier.threshold;
			if (tier.type === 'big' && !tier.animation) {
				issues.push({
					severity: 'warning',
					path: `winLevels.${tier.level}.animation`,
					message: `Big-win tier "${tier.alias}" has no intro/idle/outro animation — it will present as a plain number.`,
				});
			}
		}
		if (doc.escalateFrom && !aliases.has(doc.escalateFrom)) {
			issues.push({
				severity: 'error',
				path: 'escalateFrom',
				message: `escalateFrom "${doc.escalateFrom}" is not a win-tier alias.`,
			});
		}
		if (doc.escalateTiers && !doc.escalateFrom && !winTiers.some((tier) => tier.type === 'big')) {
			issues.push({
				severity: 'warning',
				path: 'escalateTiers',
				message:
					'Escalation is on but no tier is a big-win tier and no escalateFrom is set — nothing will escalate.',
			});
		}
	}

	return issues;
}

/** Only the blocking issues — what a bake or a publish refuses to ship. */
export const gameConfigErrors = (doc: GameConfigDoc): GameConfigIssue[] =>
	validateGameConfigDoc(doc).filter((issue) => issue.severity === 'error');
