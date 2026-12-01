/**
 * GAME INFO — the in-game info pages (paytable, paylines, rules) as ONE resolved content doc,
 * generated from the game's own config (`docs/design/game-info-pages.md`).
 *
 * {@link resolveGameInfo} is pure and reads every feature through its `resolve*` helper, so the same
 * function feeds the coded info overlay, the Scene Editor's info screens, `/config`'s preview and the
 * `/localization` harvest. Figures that a NEW block states are inlined into its copy as plain digits —
 * never a `{placeholder}` (the i18n resolver blanks one it gets no value for) and never in the
 * player's number format (the source text IS the catalog key, so a locale-formatted number would
 * make a key no catalog holds). The blocks the rules page already had keep their copy word for word
 * and their figure beside the heading, so their translations still match.
 *
 * `GameConfigDoc.info` ({@link GameInfoConfig}) is the author's SPARSE override on top: reword, hide,
 * reorder, add blocks and pages, theme. It never changes a figure, and the blocks a regulator
 * requires cannot be hidden ({@link REQUIRED_INFO_BLOCKS}).
 */

import { resolveBetModes } from './betModes';
import { resolveBonusModes } from './bonusGames';
import { resolveExpandingSymbol, DEFAULT_EXPAND_MIN_REELS } from './expandingSymbol';
import { resolveExpandingWilds } from './expandingWilds';
import { resolveFamily } from './family';
import {
	describeFreeSpinsAwards,
	freeSpinsTriggerIsDefault,
	resolveFreeSpins,
	type ResolvedFreeSpins,
} from './freeSpins';
import { resolveGrowingWild } from './growingWild';
import type { HoldAndWinJackpot } from './holdAndWin';
import { symbolsInPlay } from './inPlay';
import { infoPageFigures } from './infoFigures';
import { resolveCascade } from './mechanics';
import { gameModeById, spinsModeDecls } from './modes';
import { hexColor, isObject } from './normalizeParts';
import { resolveMeters } from './potsOverlay';
import { inPlayScatterSymbol, isScatterSymbol } from './serverPaytable';
import { spinsGameView } from './spinsGame';
import type { FreeSpinsAward, GameConfigDoc, GrowingWildPattern } from './types';
import type { GameConfigIssue } from './validate';
import { resolveWinModel } from './winModel';

// ─── resolved content ─────────────────────────────────────────────────────────────────────────

export type GameInfoSectionKind = 'paytable' | 'paylines' | 'rules';

/** A figure printed beside a block's heading: `value` already formatted and never translated, `unit`
 *  a source string translated like the heading. Only the blocks the rules page had before this
 *  module carry one (so their copy, and its translations, stayed unchanged); new blocks inline. */
export type GameInfoFigure = { value: string; unit?: string };

export type GameInfoBlock = {
	/** Stable: a generated id (`wild`, `freeSpins.award`, …) or an author block's `custom-<n>`. */
	id: string;
	heading: string;
	body: string;
	/** A config symbol id whose static art is drawn beside the block. */
	icon?: string;
	figure?: GameInfoFigure;
	/** `false` for an author block. A reworded generated block is still generated. */
	generated: boolean;
	/** A reworded generated block: the text it was generated with, for `/config` to show beside it. */
	original?: { heading: string; body: string };
};

export type GameInfoSection = {
	/** `paytable` | `paylines` | `rules` | an author page's `custom-<n>`. */
	id: string;
	kind: GameInfoSectionKind;
	title: string;
	/** Empty for `paytable` / `paylines`: those pages are drawn from the math. */
	blocks: GameInfoBlock[];
};

export type GameInfoTheme = {
	fontFamily?: string;
	titleColor?: string;
	textColor?: string;
	accentColor?: string;
};

export type GameInfo = { sections: GameInfoSection[]; theme: GameInfoTheme };

// ─── author overrides (`GameConfigDoc.info`) ──────────────────────────────────────────────────

export type GameInfoBlockOverride = {
	hidden?: true;
	heading?: string;
	body?: string;
	icon?: string;
	/** The generated text ({@link gameInfoBasis}) the override was written against. When the
	 *  generated text no longer matches it (a figure moved), the override is stale. */
	basis?: string;
};

export type GameInfoCustomBlock = { id: string; heading: string; body: string; icon?: string };

export type GameInfoSectionConfig = {
	hidden?: true;
	title?: string;
	blocks?: Record<string, GameInfoBlockOverride>;
	blockOrder?: string[];
	custom?: GameInfoCustomBlock[];
};

export type GameInfoConfig = {
	/** Section ids, in page order. Unlisted sections follow in their default order. */
	order?: string[];
	sections?: Record<string, GameInfoSectionConfig>;
	/** Extra rules pages, after the generated rules page (before paylines). Their blocks are their
	 *  section's `custom`. */
	customSections?: { id: string; title: string }[];
	theme?: GameInfoTheme;
};

/** What only the runtime knows. The harvest and the validator use {@link HARVEST_INFO_CTX}. */
export type GameInfoContext = {
	/** The operator's `showTheoreticalPayback` — the RTP block appears only with it. */
	displayRTP: boolean;
	showBuyBonusPayback?: boolean;
	showHighChancePayback?: boolean;
	/** The launch forbids buying a feature: no buy block, no buy RTP. */
	disabledBuyFeature?: boolean;
	/** The player's number format, for the figures printed beside a heading (the max win). */
	formatNumber: (n: number) => string;
	/** Already-formatted operator figures (`showBetRanges`, `showCreditValue`); absent ⇒ no block. */
	betRange?: string;
	creditValue?: string;
	/** The symbols the game deals, when the server declares them; absent ⇒ the strips. */
	symbolsInPlay?: readonly string[];
	/** The ways the board on screen pays (its RGS-reconciled grid); absent ⇒ the doc's `numRows`. */
	waysCount?: number;
};

/** The most permissive context: every block that can appear does, so every string is harvested. */
export const HARVEST_INFO_CTX: GameInfoContext = {
	displayRTP: true,
	showBuyBonusPayback: true,
	showHighChancePayback: true,
	disabledBuyFeature: false,
	formatNumber: (n) => String(n),
	betRange: '…',
	creditValue: '…',
};

// ─── copy ─────────────────────────────────────────────────────────────────────────────────────

/**
 * The rules copy the info page had before this module, word for word: the source text is the
 * catalog key, so a lines game's translations keep matching. The ONE copy — `engine-layout`'s
 * `UI_INFO_RULES` and its siblings (the coded rows `/localization` lists) are built from it.
 */
export const LEGACY_INFO_COPY = {
	wild: {
		heading: 'WILD',
		body: 'The Wild substitutes for all paying symbols to complete winning lines.',
	},
	scatter: {
		heading: 'SCATTER',
		body: 'The Scatter is paid anywhere on the reels. 3 or more trigger the Free Spins feature.',
	},
	scatterPaysOnly: 'The Scatter is paid anywhere on the reels.',
	paylines: {
		heading: 'PAYLINES & BET',
		body: 'Line wins pay left to right on adjacent reels. Total bet = bet per line × the number of lines.',
	},
	maxWin: {
		heading: 'MAX WIN',
		body: 'If the total win of a round reaches the win cap, the round ends and the win is awarded up to the cap.',
	},
	freeSpins: {
		heading: 'FREE SPINS',
		body: 'Landing this many or more anywhere on the reels triggers the Free Spins feature.',
	},
	expandingSymbol: {
		heading: 'EXPANDING SYMBOL',
		body: 'When Free Spins start, one symbol is chosen at random to be the expanding symbol. During Free Spins, when it lands on enough reels it expands to fill each of them and pays on every line.',
	},
	rtp: {
		heading: 'RTP',
		body: 'The theoretical return to player: the share of all stakes the game is designed to pay back over a very large number of rounds.',
	},
	buyRtp: {
		heading: 'BUY FEATURE RTP',
		body: 'The theoretical return to player when the feature is bought.',
	},
	anteRtp: {
		heading: 'HIGH CHANCE RTP',
		body: 'The theoretical return to player while the higher-chance bet is active.',
	},
	betRange: {
		heading: 'BET RANGE',
		body: 'The lowest and highest total bet this game offers.',
	},
	creditValue: {
		heading: 'CREDIT VALUE',
		body: 'The value of one credit.',
	},
	/** The unit beside MAX WIN's figure (`engine-layout` `UI_TEXT.bet`). */
	betUnit: 'BET',
	payTable: 'PAYTABLE',
	payLines: 'PAYLINES',
	gameRules: 'GAME RULES',
} as const;

/** WILD on a game that pays by ways, clusters or anywhere: it completes combinations, not lines
 *  (a lines game keeps {@link LEGACY_INFO_COPY}'s wording and its translations). */
export const WILD_COMBINATIONS_BODY =
	'The Wild substitutes for all paying symbols to complete winning combinations.';

const GROW_PATTERN: Record<GrowingWildPattern, string> = {
	plus: 'the cells above, below, left and right of it',
	vertical: 'the cells above and below it',
	horizontal: 'the cells left and right of it',
	all8: 'all eight cells around it',
};

/** The blocks a regulator requires: the validator refuses hiding one, and the resolver ignores it. */
export const REQUIRED_INFO_BLOCKS: readonly string[] = ['maxWin', 'rtp', 'malfunction'];

/** The section that holds the required blocks, so it cannot be hidden either. */
export const RULES_SECTION_ID = 'rules';

/** The two pages drawn from the math: hidden, reordered or retitled only, never text-edited. */
export const MATH_SECTION_IDS: readonly string[] = ['paytable', 'paylines'];

export const CUSTOM_INFO_ID = /^custom-[A-Za-z0-9_-]+$/;

// ─── generator ────────────────────────────────────────────────────────────────────────────────

/** `[2]` ⇒ `reel 3`; `[1, 2, 3]` ⇒ `reels 2, 3 and 4` (1-based, as a player counts them). */
const reelsPhrase = (reels: readonly number[]): string => {
	const named = reels.map((reel) => String(reel + 1));
	if (named.length === 1) return `reel ${named[0]}`;
	return `reels ${named.slice(0, -1).join(', ')} and ${named.at(-1)}`;
};

/** `3+` ⇒ `3 or more`; `3–4` ⇒ `3 to 4`. */
const countsPhrase = (counts: string): string =>
	counts.endsWith('+') ? `${counts.slice(0, -1)} or more` : counts.replace('–', ' to ');

/** `10` ⇒ `10 free spins`; `8–12` ⇒ `a random 8 to 12 free spins`. */
const spinsPhrase = (spins: string, more: boolean): string => {
	const noun = `${more ? 'more ' : ''}free spin${spins === '1' ? '' : 's'}`;
	return spins.includes('–')
		? `a random ${spins.replace('–', ' to ')} ${noun}`
		: `${spins} ${noun}`;
};

const awardSentences = (
	table: readonly FreeSpinsAward[],
	free: ResolvedFreeSpins,
	symbol: string,
	more: boolean,
): string =>
	describeFreeSpinsAwards(table, free.triggerCount, free.randomAwards)
		.map(
			({ counts, spins }) =>
				`${more ? 'During Free Spins, ' : ''}${countsPhrase(counts)} ${symbol} award ${spinsPhrase(spins, more)}.`,
		)
		.join(' ');

/** A symbol as the rules name it: by the heading of its role where it has one, else its id. */
const roleOf = (doc: GameConfigDoc, name: string): 'scatter' | 'wild' | undefined => {
	const entry = doc.symbols[name];
	if (isScatterSymbol(entry)) return 'scatter';
	return entry?.special_properties?.includes('wild') ? 'wild' : undefined;
};
const symbolLabel = (doc: GameConfigDoc, name: string): string => {
	const role = roleOf(doc, name);
	return role === 'scatter' ? 'SCATTER' : role === 'wild' ? 'WILD' : name;
};

type Generated = Omit<GameInfoBlock, 'generated'>;

const block = (
	id: string,
	copy: { heading: string; body: string },
	extra: Pick<Generated, 'icon' | 'figure'> = {},
): Generated => ({ id, heading: copy.heading, body: copy.body, ...extra });

/** The LINE WINS block's copy for a game of `lines` paylines. */
export const lineWinsCopy = (lines: number): { heading: string; body: string } => ({
	heading: 'LINE WINS',
	body: `The game has ${lines} paylines. Only the highest win on each line is paid, and wins on different lines are added together.`,
});

/**
 * Every payline count the config can put on the LINE WINS block: the base game's and each lines
 * spins bonus mode's (the runtime states the count of the board on screen). A count only the server
 * declares (`availablePayLines`) is not in the config, so it cannot be listed here.
 */
export function gameInfoLineCounts(doc: GameConfigDoc): number[] {
	const counts = new Set<number>();
	if (resolveWinModel(doc).type === 'lines') counts.add(Object.keys(doc.paylines).length);
	for (const mode of spinsModeDecls(doc)) {
		const view = spinsGameView(doc, mode.spins);
		if (view.winModel.type === 'lines') counts.add(Object.keys(view.paylines).length);
	}
	counts.delete(0);
	return [...counts];
}

function howWinsPay(doc: GameConfigDoc, ctx: GameInfoContext): Generated[] {
	const model = resolveWinModel(doc);
	switch (model.type) {
		case 'lines': {
			const lines = Object.keys(doc.paylines).length;
			return [
				block('howWinsPay', LEGACY_INFO_COPY.paylines),
				...(lines ? [block('lineWins', lineWinsCopy(lines))] : []),
			];
		}
		case 'ways': {
			const ways = ctx.waysCount ?? doc.numRows.reduce((product, rows) => product * rows, 1);
			const from =
				model.direction === 'both' ? 'the leftmost or the rightmost reel' : 'the leftmost reel';
			return [
				block('howWinsPay', {
					heading: 'WAYS',
					body: `${ways} ways to win. Matching symbols on ${model.minKind} or more adjacent reels, starting from ${from}, pay in any row.`,
				}),
			];
		}
		case 'cluster': {
			const joined =
				model.adjacency === 'diagonal'
					? 'horizontally, vertically or diagonally'
					: 'horizontally or vertically';
			return [
				block('howWinsPay', {
					heading: 'CLUSTER PAYS',
					body: `A cluster of ${model.minCluster} or more matching symbols connected ${joined} pays.`,
				}),
			];
		}
		case 'scatter':
			return [
				block('howWinsPay', {
					heading: 'SCATTER PAYS',
					body: `${model.minCount} or more matching symbols anywhere on the reels pay.`,
				}),
			];
		case 'match3':
			return [
				block('howWinsPay', {
					heading: 'MATCHES',
					body: `${model.minRun} or more matching symbols in a row or column pay.`,
				}),
			];
	}
}

function freeSpinsBlocks(
	doc: GameConfigDoc,
	free: ResolvedFreeSpins,
	scatter: string | undefined,
): Generated[] {
	const symbol = free.triggerSymbol;
	if (!free.enabled || !symbol) return [];
	const out: Generated[] = [];
	if (!freeSpinsTriggerIsDefault(doc)) {
		const role = roleOf(doc, symbol);
		out.push(
			block('freeSpins', LEGACY_INFO_COPY.freeSpins, {
				icon: symbol,
				figure: role
					? { value: `${free.triggerCount}+`, unit: symbolLabel(doc, symbol) }
					: { value: `${free.triggerCount}+ ${symbol}` },
			}),
		);
	}
	const label = symbolLabel(doc, symbol);
	const icon = symbol === scatter ? {} : { icon: symbol };
	out.push(
		block(
			'freeSpins.award',
			{ heading: 'FREE SPINS AWARD', body: awardSentences(free.awards, free, label, false) },
			icon,
		),
	);
	if (retriggerIsKnown(doc)) {
		out.push(
			block(
				'freeSpins.retrigger',
				{ heading: 'RETRIGGER', body: awardSentences(free.retriggerAwards, free, label, true) },
				icon,
			),
		);
	}
	return out.filter((b) => b.body);
}

/**
 * Whether the retrigger the game deals can be read off the config. An authored table always can.
 * An un-authored one is the KIND's default — +5 for lines, +10 for a Book-of game
 * (`freeSpinsDefaultsFor`) — and the kind is not in the doc. A game whose free spins draw an
 * expanding symbol may be an un-migrated Book-of game, so its default is not stated.
 */
const retriggerIsKnown = (doc: GameConfigDoc): boolean =>
	Boolean(doc.freeSpins?.retriggerAwards?.length) || !resolveExpandingSymbol(doc);

function expandingSymbolBlocks(doc: GameConfigDoc): Generated[] {
	const special = resolveExpandingSymbol(doc);
	if (!special) return [];
	const out = [block('expandingSymbol', LEGACY_INFO_COPY.expandingSymbol)];
	const { candidates } = special;
	if (!candidates.length) return out;
	const usual = candidates.some((c) => c.minReels === DEFAULT_EXPAND_MIN_REELS)
		? DEFAULT_EXPAND_MIN_REELS
		: candidates[0].minReels;
	const others = candidates.filter((c) => c.minReels !== usual);
	const exceptions = others.map((c) => `${c.symbol} expands on ${c.minReels} or more.`).join(' ');
	out.push(
		block('expandingSymbol.minReels', {
			heading: 'EXPANDING SYMBOL REELS',
			body: `The expanding symbol expands when it lands on ${usual} or more reels.${exceptions ? ` ${exceptions}` : ''}`,
		}),
	);
	return out;
}

function wildFeatureBlocks(doc: GameConfigDoc): Generated[] {
	const out: Generated[] = [];
	const expanding = resolveExpandingWilds(doc);
	if (expanding) {
		out.push(
			block(
				'expandingWilds',
				{
					heading: 'EXPANDING WILD',
					body: 'When an expanding Wild lands, it fills its whole reel before any win is counted.',
				},
				{ icon: expanding.symbols[0].symbol },
			),
		);
	}
	const growing = resolveGrowingWild(doc);
	if (growing) {
		const sameReels = growing.freeSpinReels.join() === growing.reels.join();
		const free = sameReels
			? ''
			: ` In Free Spins it lands on ${reelsPhrase(growing.freeSpinReels)}.`;
		out.push(
			block(
				'growingWild',
				{
					heading: 'GROWING WILD',
					body: `When the growing Wild lands, it copies itself onto ${GROW_PATTERN[growing.pattern]} before any win is counted. It lands on ${reelsPhrase(growing.reels)}.${free}`,
				},
				{ icon: growing.symbol },
			),
		);
	}
	return out;
}

function bonusBlocks(doc: GameConfigDoc): Generated[] {
	const trigger = doc.coinOverlay?.trigger;
	const out: Generated[] = [];
	for (const bonus of resolveBonusModes(doc)) {
		const game = bonus.holdAndWin;
		if (!game) continue;
		const id = bonus.mode.id;
		const sentences: string[] = [];
		if (trigger?.count?.mode === id) {
			sentences.push(`Landing ${trigger.count.min} or more bonus symbols starts the feature.`);
		}
		if (trigger?.pattern?.mode === id) {
			sentences.push('Bonus symbols landing on the required reels start the feature.');
		}
		if (trigger?.randomMetre?.mode === id || trigger?.luckySpin?.mode === id) {
			sentences.push('The feature can also start at random on any spin.');
		}
		const resets =
			game.respins.reset === 'anyCoin' ? 'coin or jackpot' : 'coin, jackpot or special symbol';
		sentences.push(
			`The feature starts with ${game.respins.start} respins. Each new ${resets} that lands sets them back to ${game.respins.start}.`,
		);
		if (game.respins.cap) sentences.push(`At most ${game.respins.cap} respins are played.`);
		if (game.stickiness === 'allCoins') {
			sentences.push('Every coin and jackpot that lands stays in place.');
		} else {
			sentences.push('Only collectors stay in place; every other symbol clears after each respin.');
		}
		sentences.push('The feature ends when no respins are left.');
		if (game.boardEnd.type === 'fullBoardJackpot') {
			sentences.push(`Filling every cell awards the ${game.boardEnd.jackpot} jackpot.`);
		} else if (game.boardEnd.type === 'columnLetters') {
			sentences.push(
				`Filling a whole reel lights its letter; lighting every letter awards the ${game.boardEnd.jackpot} jackpot.`,
			);
		}
		if (game.jackpots.length) sentences.push(jackpotsSentence(game.jackpots));
		out.push(
			block(`holdAndWin.${id}`, {
				heading: (bonus.mode.label ?? id).toUpperCase(),
				body: sentences.join(' '),
			}),
		);
	}
	const meters = resolveMeters(doc);
	if (meters.length) {
		const body = meters
			.map((meter) => {
				const mode = gameModeById(doc, meter.bonus.mode);
				return `Every ${meter.symbol} collected fills the ${meter.label ?? meter.id} pot; a full pot starts ${mode?.label ?? meter.bonus.mode}.`;
			})
			.join(' ');
		out.push(block('pots', { heading: 'POTS', body }, { icon: meters[0].symbol }));
	}
	return out;
}

/** `Jackpots: MINI 15×, MAJOR 50× the total bet.`; with a progressive tier each fixed one carries
 *  its own `× the total bet`; all progressive ⇒ `Progressive jackpots: MINI, GRAND.` */
function jackpotsSentence(jackpots: readonly HoldAndWinJackpot[]): string {
	if (jackpots.every((j) => !j.fixed)) {
		return `Progressive jackpots: ${jackpots.map((j) => j.name).join(', ')}.`;
	}
	if (jackpots.every((j) => j.fixed)) {
		return `Jackpots: ${jackpots.map((j) => `${j.name} ${j.multiplier}×`).join(', ')} the total bet.`;
	}
	const tiers = jackpots.map((j) =>
		j.fixed ? `${j.name} ${j.multiplier}× the total bet` : `${j.name} progressive`,
	);
	return `Jackpots: ${tiers.join(', ')}.`;
}

function betModeBlocks(doc: GameConfigDoc, ctx: GameInfoContext): Generated[] {
	const modes = resolveBetModes(doc);
	const out: Generated[] = [];
	const buys = ctx.disabledBuyFeature ? [] : modes.filter((m) => m.kind === 'buy');
	if (buys.length) {
		const body = buys
			.map(
				(m) =>
					`${m.title} costs ${m.costMultiplier}× the bet and starts the feature straight away.`,
			)
			.join(' ');
		out.push(block('buyFeature', { heading: 'BUY FEATURE', body }));
	}
	const antes = modes.filter((m) => m.kind === 'ante');
	if (antes.length) {
		const body = antes
			.map(
				(m) =>
					`${m.title} raises the stake to ${m.costMultiplier}× the bet for a higher chance of triggering the feature.`,
			)
			.join(' ');
		out.push(block('ante', { heading: 'HIGH CHANCE', body }));
	}
	return out;
}

/** The generated rules blocks, in page order, before any author override. */
function generatedRules(doc: GameConfigDoc, ctx: GameInfoContext): Generated[] {
	const family = resolveFamily(doc);
	const board = family === 'slot' || family === 'match3';
	const figures = {
		...infoPageFigures(doc, ctx.displayRTP, ctx.formatNumber, {
			buy: ctx.showBuyBonusPayback === true && !ctx.disabledBuyFeature,
			ante: ctx.showHighChancePayback === true,
		}),
		...(ctx.betRange ? { betRange: ctx.betRange } : {}),
		...(ctx.creditValue ? { creditValue: ctx.creditValue } : {}),
	};
	const out: Generated[] = [];
	if (board) {
		const inPlay = ctx.symbolsInPlay ?? symbolsInPlay(doc);
		const wild = inPlay.find((name) => doc.symbols[name]?.special_properties?.includes('wild'));
		const scatter = inPlayScatterSymbol(doc.symbols, inPlay);
		const free = resolveFreeSpins(doc);
		const scatterTriggers = free.enabled && freeSpinsTriggerIsDefault(doc);
		if (wild) {
			const body =
				resolveWinModel(doc).type === 'lines' ? LEGACY_INFO_COPY.wild.body : WILD_COMBINATIONS_BODY;
			out.push(block('wild', { heading: LEGACY_INFO_COPY.wild.heading, body }, { icon: wild }));
		}
		out.push(...wildFeatureBlocks(doc));
		if (scatter) {
			const body = scatterTriggers
				? LEGACY_INFO_COPY.scatter.body
				: LEGACY_INFO_COPY.scatterPaysOnly;
			out.push(block('scatter', { heading: 'SCATTER', body }, { icon: scatter }));
		}
		out.push(...freeSpinsBlocks(doc, free, scatter));
		out.push(...expandingSymbolBlocks(doc));
		if (resolveCascade(doc)) {
			out.push(
				block('cascade', {
					heading: 'TUMBLE',
					body: 'After every win, the winning symbols are removed and the symbols above fall into the gaps, with new symbols falling in from the top. This repeats for as long as new wins form.',
				}),
			);
		}
		out.push(...bonusBlocks(doc));
		out.push(...betModeBlocks(doc, ctx));
		out.push(...howWinsPay(doc, ctx));
		if (resolveWinModel(doc).type !== 'lines') {
			out.push(
				block('betting', {
					heading: 'BET',
					body: 'The total bet is the amount staked on each spin.',
				}),
			);
		}
	}
	if (figures.maxWin) {
		out.push(
			block('maxWin', LEGACY_INFO_COPY.maxWin, {
				figure: { value: `${figures.maxWin}×`, unit: LEGACY_INFO_COPY.betUnit },
			}),
		);
	}
	if (figures.rtp) out.push(block('rtp', LEGACY_INFO_COPY.rtp, { figure: { value: figures.rtp } }));
	for (const key of ['buyRtp', 'anteRtp', 'betRange', 'creditValue'] as const) {
		const value = figures[key];
		if (value) out.push(block(key, LEGACY_INFO_COPY[key], { figure: { value } }));
	}
	out.push(
		block('malfunction', {
			heading: 'MALFUNCTION',
			body: 'Malfunction voids all pays and plays.',
		}),
	);
	return out;
}

/**
 * The pages before any author override, in their default order: paytable, rules, the author's own
 * rules pages, then paylines (a lines game). INFO opens on its first page, so by default on the
 * rules, as it always has, with PAYLINES after them.
 */
function defaultSections(doc: GameConfigDoc, ctx: GameInfoContext): GameInfoSection[] {
	const family = resolveFamily(doc);
	const board = family === 'slot' || family === 'match3';
	const lines = resolveWinModel(doc).type === 'lines' && Object.keys(doc.paylines).length > 0;
	const custom: GameInfoSection[] = (doc.info?.customSections ?? []).map((s) => ({
		id: s.id,
		kind: 'rules',
		title: s.title,
		blocks: [],
	}));
	return [
		...(board
			? [
					{
						id: 'paytable',
						kind: 'paytable' as const,
						title: LEGACY_INFO_COPY.payTable,
						blocks: [],
					},
				]
			: []),
		{
			id: RULES_SECTION_ID,
			kind: 'rules',
			title: LEGACY_INFO_COPY.gameRules,
			blocks: generatedRules(doc, ctx).map((b) => ({ ...b, generated: true })),
		},
		...custom,
		...(board && lines
			? [
					{
						id: 'paylines',
						kind: 'paylines' as const,
						title: LEGACY_INFO_COPY.payLines,
						blocks: [],
					},
				]
			: []),
	];
}

/** `items` in `order` first (ids it does not hold are skipped), then the rest as they were. */
const ordered = <T extends { id: string }>(
	items: T[],
	order: readonly string[] | undefined,
): T[] => {
	if (!order?.length) return items;
	const byId = new Map(items.map((item) => [item.id, item]));
	const first = order.flatMap((id) => {
		const item = byId.get(id);
		byId.delete(id);
		return item ? [item] : [];
	});
	return [...first, ...items.filter((item) => byId.has(item.id))];
};

function applyBlockOverrides(
	blocks: GameInfoBlock[],
	config: GameInfoSectionConfig,
): GameInfoBlock[] {
	const shown = blocks.flatMap((b): GameInfoBlock[] => {
		const over = config.blocks?.[b.id];
		if (!over) return [b];
		if (over.hidden && !REQUIRED_INFO_BLOCKS.includes(b.id)) return [];
		const heading = over.heading ?? b.heading;
		const body = over.body ?? b.body;
		const reworded = heading !== b.heading || body !== b.body;
		return [
			{
				...b,
				heading,
				body,
				...(over.icon ? { icon: over.icon } : {}),
				...(reworded ? { original: { heading: b.heading, body: b.body } } : {}),
			},
		];
	});
	const custom = (config.custom ?? []).map((c): GameInfoBlock => ({
		id: c.id,
		heading: c.heading,
		body: c.body,
		...(c.icon ? { icon: c.icon } : {}),
		generated: false,
	}));
	return ordered([...shown, ...custom], config.blockOrder);
}

/**
 * The info pages this game shows: the generated pages with the author's `doc.info` applied. Pure —
 * the runtime, `/config`'s preview and the harvest all call it, each with its own `ctx`.
 */
export function resolveGameInfo(doc: GameConfigDoc, ctx: GameInfoContext): GameInfo {
	const info = doc.info;
	const sections = defaultSections(doc, ctx).flatMap((section) => {
		const config = info?.sections?.[section.id];
		if (!config) return [section];
		if (config.hidden && section.id !== RULES_SECTION_ID) return [];
		const blocks = section.kind === 'rules' ? applyBlockOverrides(section.blocks, config) : [];
		return [{ ...section, title: config.title ?? section.title, blocks }];
	});
	return { sections: ordered(sections, info?.order), theme: { ...info?.theme } };
}

/** The generated text an override is written against — what `GameInfoBlockOverride.basis` stores.
 *  Context-free: no generated heading or body depends on the context's formatter or figures. */
export const gameInfoBasis = (b: Pick<GameInfoBlock, 'heading' | 'body'>): string =>
	`${b.heading}\n${b.body}`;

// ─── normalize ────────────────────────────────────────────────────────────────────────────────

/** A non-blank string, kept EXACTLY (source-as-key: it is a catalog key, so it is never trimmed). */
const text = (v: unknown): string | undefined =>
	typeof v === 'string' && v.trim() ? v : undefined;

const ids = (v: unknown): string[] | undefined => {
	const list = Array.isArray(v) ? [...new Set(v.filter((id) => text(id)))] : [];
	return list.length ? (list as string[]) : undefined;
};

const compact = <T extends object>(o: T): T | undefined =>
	Object.values(o).some((v) => v !== undefined)
		? (Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T)
		: undefined;

function normalizeBlockOverride(raw: unknown): GameInfoBlockOverride | undefined {
	if (!isObject(raw)) return undefined;
	const over = compact<GameInfoBlockOverride>({
		hidden: raw.hidden === true ? true : undefined,
		heading: text(raw.heading),
		body: text(raw.body),
		icon: text(raw.icon)?.trim(),
	});
	if (!over) return undefined;
	const basis = text(raw.basis);
	return basis && (over.heading || over.body) ? { ...over, basis } : over;
}

function normalizeCustomBlocks(raw: unknown): GameInfoCustomBlock[] | undefined {
	if (!Array.isArray(raw)) return undefined;
	const seen = new Set<string>();
	const out = raw.flatMap((entry): GameInfoCustomBlock[] => {
		if (!isObject(entry)) return [];
		const id = typeof entry.id === 'string' ? entry.id : '';
		const body = text(entry.body);
		if (!CUSTOM_INFO_ID.test(id) || seen.has(id) || !body) return [];
		seen.add(id);
		const icon = text(entry.icon)?.trim();
		return [
			{
				id,
				heading: typeof entry.heading === 'string' ? entry.heading : '',
				body,
				...(icon ? { icon } : {}),
			},
		];
	});
	return out.length ? out : undefined;
}

function normalizeSectionConfig(id: string, raw: unknown): GameInfoSectionConfig | undefined {
	if (!isObject(raw)) return undefined;
	const head = {
		hidden: raw.hidden === true ? (true as const) : undefined,
		title: text(raw.title),
	};
	if (MATH_SECTION_IDS.includes(id)) return compact<GameInfoSectionConfig>(head);
	const blocks = isObject(raw.blocks)
		? Object.fromEntries(
				Object.entries(raw.blocks).flatMap(([blockId, over]) => {
					const normalized = blockId ? normalizeBlockOverride(over) : undefined;
					return normalized ? [[blockId, normalized]] : [];
				}),
			)
		: {};
	return compact<GameInfoSectionConfig>({
		...head,
		blocks: Object.keys(blocks).length ? blocks : undefined,
		blockOrder: ids(raw.blockOrder),
		custom: normalizeCustomBlocks(raw.custom),
	});
}

/** The `info` block as stored: sparse, junk dropped; `undefined` when it says nothing. */
export function normalizeGameInfoConfig(raw: unknown): GameInfoConfig | undefined {
	if (!isObject(raw)) return undefined;
	const sections = isObject(raw.sections)
		? Object.fromEntries(
				Object.entries(raw.sections).flatMap(([id, section]) => {
					const normalized = id ? normalizeSectionConfig(id, section) : undefined;
					return normalized ? [[id, normalized]] : [];
				}),
			)
		: {};
	const seen = new Set<string>();
	const customSections = (Array.isArray(raw.customSections) ? raw.customSections : []).flatMap(
		(entry): { id: string; title: string }[] => {
			if (!isObject(entry)) return [];
			const id = typeof entry.id === 'string' ? entry.id : '';
			const title = text(entry.title);
			if (!CUSTOM_INFO_ID.test(id) || seen.has(id) || !title) return [];
			seen.add(id);
			return [{ id, title }];
		},
	);
	const theme = isObject(raw.theme)
		? compact<GameInfoTheme>({
				fontFamily: text(raw.theme.fontFamily)?.trim(),
				titleColor: hexColor(raw.theme.titleColor),
				textColor: hexColor(raw.theme.textColor),
				accentColor: hexColor(raw.theme.accentColor),
			})
		: undefined;
	return compact<GameInfoConfig>({
		order: ids(raw.order),
		sections: Object.keys(sections).length ? sections : undefined,
		customSections: customSections.length ? customSections : undefined,
		theme,
	});
}

// ─── validate ─────────────────────────────────────────────────────────────────────────────────

/**
 * The `info` block against the generated pages: a required block (or the page holding them) hidden
 * is an error; a stale override, or one naming a block or page the game does not have, warns.
 */
export function validateGameInfo(doc: GameConfigDoc): GameConfigIssue[] {
	const info = doc.info;
	if (!info) return [];
	const issues: GameConfigIssue[] = [];
	const { info: _authored, ...bare } = doc;
	const generated = resolveGameInfo(bare, HARVEST_INFO_CTX).sections;
	const known = new Set([
		...generated.map((s) => s.id),
		...(info.customSections ?? []).map((s) => s.id),
	]);
	for (const [sectionId, config] of Object.entries(info.sections ?? {})) {
		const path = `info.sections.${sectionId}`;
		if (!known.has(sectionId)) {
			issues.push({ severity: 'warning', path, message: `This game has no "${sectionId}" info page, so these settings do nothing.` }); // prettier-ignore
			continue;
		}
		if (sectionId === RULES_SECTION_ID && config.hidden) {
			issues.push({ severity: 'error', path: `${path}.hidden`, message: 'The rules page holds the max win, RTP and malfunction rules a regulator requires, so it cannot be hidden.' }); // prettier-ignore
		}
		const blocks = new Map(
			(generated.find((s) => s.id === sectionId)?.blocks ?? []).map((b) => [b.id, b]),
		);
		for (const [blockId, over] of Object.entries(config.blocks ?? {})) {
			const at = `${path}.blocks.${blockId}`;
			if (over.hidden && REQUIRED_INFO_BLOCKS.includes(blockId)) {
				issues.push({ severity: 'error', path: `${at}.hidden`, message: `The "${blockId}" rule is required on the info page and cannot be hidden.` }); // prettier-ignore
			}
			const generatedBlock = blocks.get(blockId);
			if (!generatedBlock) {
				issues.push({ severity: 'warning', path: at, message: `This game generates no "${blockId}" rule, so this override does nothing.` }); // prettier-ignore
			} else if (over.basis !== undefined && over.basis !== gameInfoBasis(generatedBlock)) {
				issues.push({ severity: 'warning', path: `${at}.basis`, message: `The generated "${generatedBlock.heading}" rule has changed since this wording was written — re-read it against the new text.` }); // prettier-ignore
			}
		}
	}
	return issues;
}
