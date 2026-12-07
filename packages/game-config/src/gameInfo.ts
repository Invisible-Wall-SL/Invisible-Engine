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
import { symbolsWithRole, type HoldAndWinJackpot } from './holdAndWin';
import { symbolsInPlay } from './inPlay';
import { infoPageFigures } from './infoFigures';
import { resolveCascade } from './mechanics';
import { gameModeById, spinsModeDecls } from './modes';
import { hexColor, isObject, num } from './normalizeParts';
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

/** What a block's picture shows: a config symbol's static art, one region of the project's
 *  atlases — `key` is the scoped frame ref `<manifest key>::<region>` the region picker stores — or
 *  a plain image file shipped with the game (a screenshot), `key` its file name
 *  ({@link INFO_IMAGE_KEY}) in the project's info-shots folder. */
export type GameInfoPictureRef =
	{ kind: 'symbol'; id: string } | { kind: 'art'; key: string } | { kind: 'image'; key: string };
/** A stored picture: a ref, or `none` — the author removed a generated block's default picture. */
export type GameInfoPicture = GameInfoPictureRef | { kind: 'none' };

export const GAME_INFO_PICTURE_SIZES = ['small', 'medium', 'large'] as const;
export type GameInfoPictureSize = (typeof GAME_INFO_PICTURE_SIZES)[number];
export const GAME_INFO_PICTURE_SIDES = ['left', 'right', 'above'] as const;
export type GameInfoPictureSide = (typeof GAME_INFO_PICTURE_SIDES)[number];

/** Absent size / side ⇒ these: the picture the coded rules page always drew beside a block. */
export const DEFAULT_INFO_PICTURE_SIZE: GameInfoPictureSize = 'medium';
export const DEFAULT_INFO_PICTURE_SIDE: GameInfoPictureSide = 'left';
/** …but an `image` picture draws large and above its text: a screenshot is unreadable as a
 *  thumbnail beside it. */
export const DEFAULT_INFO_IMAGE_SIZE: GameInfoPictureSize = 'large';
export const DEFAULT_INFO_IMAGE_SIDE: GameInfoPictureSide = 'above';
/** Each size against `medium` (the coded page's and the `infoRuleBlock` card's icon box). */
export const INFO_PICTURE_SCALE: Record<GameInfoPictureSize, number> = {
	small: 0.65,
	medium: 1,
	large: 1.6,
};

/** An `image` picture's key: a file name in the project's info-shots folder. */
export const INFO_IMAGE_KEY = /^[a-z0-9][a-z0-9_-]{0,62}\.(png|webp|jpg)$/;
export const isInfoImageKey = (key: unknown): key is string =>
	typeof key === 'string' && INFO_IMAGE_KEY.test(key);
/** A captured feature shot's key starts with this; an upload never takes it. */
export const INFO_SHOT_AUTO_PREFIX = 'auto-';
/** The longest slug {@link INFO_IMAGE_KEY} leaves room for after the prefix. */
const INFO_SHOT_SLUG_MAX = 63 - INFO_SHOT_AUTO_PREFIX.length;

/**
 * A rule's block id as the slug of its captured shot's file name: lower case, every character
 * outside `[a-z0-9_-]` a `-`, runs of `-` collapsed, none at either end — `freeSpins.award` ⇒
 * `freespins-award`. Cut to what the key takes; an id with no usable character slugs to `rule`.
 * Two ids can share a slug (`a.b` and `a-b`): the file name is only where a shot is stored — the
 * index entry's `block` says which rule it pictures ({@link featureShotsFromIndex}).
 */
export const infoShotAutoSlug = (blockId: string): string =>
	blockId
		.toLowerCase()
		.replace(/[^a-z0-9_-]+/g, '-')
		.replace(/-{2,}/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, INFO_SHOT_SLUG_MAX)
		.replace(/-+$/, '') || 'rule';

/** The key the capture stores block `blockId`'s shot under: `auto-<slug>.webp`, always a valid
 *  {@link INFO_IMAGE_KEY}. */
export const infoShotAutoKey = (blockId: string): string =>
	`${INFO_SHOT_AUTO_PREFIX}${infoShotAutoSlug(blockId)}.webp`;

export const isInfoShotAutoKey = (key: unknown): key is string =>
	isInfoImageKey(key) && key.startsWith(INFO_SHOT_AUTO_PREFIX);

/** What a project's info-shots folder holds at most, and each image in it. */
export const INFO_IMAGE_MAX_COUNT = 24;
export const INFO_IMAGE_MAX_BYTES = 1_000_000;
/** An image's longer edge, in pixels. */
export const INFO_IMAGE_MAX_EDGE = 1600;

/** The info images a game ships, by key, each with its pixel size — `deploy/info-shots/index.json`
 *  and the runtime bundle's `infoShots`. The size is what lets a page reserve the picture's room
 *  before the file has loaded. `block` is on a captured feature shot only: the rule it pictures by
 *  default ({@link featureShotsFromIndex}). */
export type InfoShotsIndex = Record<string, { w: number; h: number; block?: string }>;

/** A shipped index as read: only well-formed keys with a positive whole size; `undefined` when it
 *  holds none. */
export function normalizeInfoShotsIndex(raw: unknown): InfoShotsIndex | undefined {
	if (!isObject(raw)) return undefined;
	const out: InfoShotsIndex = {};
	for (const [key, entry] of Object.entries(raw)) {
		if (!isInfoImageKey(key) || !isObject(entry)) continue;
		const w = num(entry.w);
		const h = num(entry.h);
		if (!w || !h || w <= 0 || h <= 0) continue;
		const block = typeof entry.block === 'string' && entry.block ? entry.block : undefined;
		out[key] = { w: Math.round(w), h: Math.round(h), ...(block ? { block } : {}) };
	}
	return Object.keys(out).length ? out : undefined;
}

/** What {@link featureShotsFromIndex} reads of one index entry. A project's index states each
 *  image's `source` and a capture's `capturedAt`; a shipped index ({@link InfoShotsIndex}) neither. */
export type FeatureShotEntry = { block?: string; source?: string; capturedAt?: string };

/**
 * The captured feature shots of an index as `{ [blockId]: imageKey }` — what
 * {@link GameInfoContext.featureShots} takes. An entry is a rule's shot when it names its `block`
 * and, where the index states sources, its `source` is `capture`: an upload never is one, and the
 * shipped index carries `block` only on the shots the export marked. The ONE reading of both
 * indexes, so `/config`, the export and the game agree on which rule a shot pictures. Two entries
 * naming one block: the newest `capturedAt` wins, an entry without one loses to one with, and the
 * lower key breaks a tie — never the order the index happens to list them in.
 */
export function featureShotsFromIndex(
	shots: Readonly<Record<string, FeatureShotEntry>> | null | undefined,
): Record<string, string> {
	const newest = new Map<string, { key: string; at: number }>();
	for (const key of Object.keys(shots ?? {}).sort()) {
		const entry = shots?.[key];
		if (!isInfoImageKey(key) || !isObject(entry)) continue;
		const { block, source, capturedAt } = entry;
		if (typeof block !== 'string' || !block) continue;
		if (source !== undefined && source !== 'capture') continue;
		const parsed = typeof capturedAt === 'string' ? Date.parse(capturedAt) : Number.NaN;
		const at = Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
		const held = newest.get(block);
		if (!held || at > held.at) newest.set(block, { key, at });
	}
	return Object.fromEntries([...newest].map(([block, { key }]) => [block, key]));
}

export type GameInfoBlock = {
	/** Stable: a generated id (`wild`, `freeSpins.award`, …) or an author block's `custom-<n>`. */
	id: string;
	heading: string;
	body: string;
	/** Drawn beside (or above) the block; absent ⇒ none. */
	picture?: GameInfoPictureRef;
	/** Absent ⇒ the picture kind's default ({@link infoPictureLayout}). */
	pictureSize?: GameInfoPictureSize;
	/** Absent ⇒ the picture kind's default ({@link infoPictureLayout}). */
	pictureSide?: GameInfoPictureSide;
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

/** The coded layouts the info page's height is authored per (`constants-shared` `CodedLayoutKind`,
 *  what `stateLayoutDerived.layoutKind()` answers). */
export const INFO_LAYOUT_KINDS = ['desktop', 'landscape', 'tablet', 'portrait'] as const;
export type InfoLayoutKind = (typeof INFO_LAYOUT_KINDS)[number];

/**
 * The top of the stock coded HUD (`components-ui-pixi` `Layout*.svelte`), in design pixels up from
 * the bottom of the main (standard) layout, per layout: the highest edge of anything it draws along
 * the bottom — the buttons AND the Balance / Win / Bet readouts. This package cannot import the
 * HUD, whose geometry is inline in its four layouts, so these are MEASURED on the lines dev game
 * (stock config, the drawn bounds of every HUD element, rounded up):
 *
 *  - desktop 253.5 — the readout boxes, above the button row (whose top is 137.5);
 *  - landscape 272.5 — the MENU / BUY BONUS / − / + row, above the readouts (138.5). Its
 *    AUTO SPIN / BET / TURBO column beside the board is not along the bottom (it reaches 740, past
 *    any page bottom a 1080-high layout takes): the page stops LEFT of it instead
 *    ({@link INFO_STOCK_HUD_SIDE});
 *  - tablet 337.5 — the readout boxes, above the button row (172.5);
 *  - portrait 690 — the Win readout, the top of the stacked rows (the button row's top is 475).
 *
 * Change a coded HUD layout and re-measure: `scripts/verify-game-info.mts` pins the figures.
 */
export const INFO_STOCK_HUD_TOP: Record<InfoLayoutKind, number> = {
	desktop: 254,
	landscape: 273,
	tablet: 338,
	portrait: 690,
};
/** The gap the info page keeps above the stock HUD. */
export const INFO_PAGE_HUD_MARGIN = 24;

/**
 * Where the info page and its dim stop, in design pixels up from the bottom of the main (standard)
 * layout, per layout: just above the WHOLE stock HUD ({@link INFO_STOCK_HUD_TOP} + the margin), so
 * a game nobody has themed already shows its bar and its readouts undimmed under the page.
 * `info.theme.bottom` overrides it per layout.
 */
export const INFO_PAGE_DEFAULT_BOTTOM: Record<InfoLayoutKind, number> = {
	desktop: INFO_STOCK_HUD_TOP.desktop + INFO_PAGE_HUD_MARGIN,
	landscape: INFO_STOCK_HUD_TOP.landscape + INFO_PAGE_HUD_MARGIN,
	tablet: INFO_STOCK_HUD_TOP.tablet + INFO_PAGE_HUD_MARGIN,
	portrait: INFO_STOCK_HUD_TOP.portrait + INFO_PAGE_HUD_MARGIN,
};
/** The highest `info.theme.bottom` any layout takes. A layout's own limit is
 *  {@link infoPageBottomMax}, which is lower on a short one. */
export const INFO_PAGE_BOTTOM_MAX = 900;
/** The share of a layout's height the info page always keeps: its bottom never rises past it. */
export const INFO_PAGE_MIN_SHARE = 0.5;
/** The height of each layout's reference box (`constants-shared` `DEFAULT_LAYOUT_PROFILE`; this
 *  package cannot import it — `scripts/verify-game-info.mts` holds the two together). What the
 *  validator measures a bottom against; the runtime passes the height of the box on screen. */
export const INFO_LAYOUT_HEIGHT: Record<InfoLayoutKind, number> = {
	desktop: 1080,
	landscape: 1080,
	tablet: 1920,
	portrait: 1920,
};

/**
 * The highest page bottom layout `kind` takes: the page keeps {@link INFO_PAGE_MIN_SHARE} of the
 * layout's `height`, and no layout goes past {@link INFO_PAGE_BOTTOM_MAX} — 540 on the 1080-high
 * desktop and landscape boxes, 900 on tablet and portrait.
 */
export const infoPageBottomMax = (
	kind: InfoLayoutKind,
	height: number = INFO_LAYOUT_HEIGHT[kind],
): number => Math.min(INFO_PAGE_BOTTOM_MAX, Math.floor(height * (1 - INFO_PAGE_MIN_SHARE)));

/**
 * How far the stock coded HUD reaches in from the RIGHT edge of the main (standard) layout, in
 * design pixels, per layout — the left edge of what it draws beside the board. Only landscape has
 * such a column (AUTO SPIN / BET / TURBO): 202.5, MEASURED like {@link INFO_STOCK_HUD_TOP} and
 * rounded up. The column sits in the standard box, which is centred across the window as the page
 * is, so the figure is the same on every landscape window (measured at 844×390, 932×380, 640×470
 * and 740×480). 0 ⇒ nothing beside the board. `scripts/verify-game-info.mts` pins the figures.
 */
export const INFO_STOCK_HUD_SIDE: Record<InfoLayoutKind, number> = {
	desktop: 0,
	landscape: 203,
	tablet: 0,
	portrait: 0,
};
const sideDefault = (kind: InfoLayoutKind): number =>
	INFO_STOCK_HUD_SIDE[kind] > 0 ? INFO_STOCK_HUD_SIDE[kind] + INFO_PAGE_HUD_MARGIN : 0;

/**
 * Where the info page stops on its RIGHT, in design pixels in from the right edge of the main
 * (standard) layout, per layout — `info.theme.bottom`'s twin across: the page's dim, its content
 * and its own controls all stay left of the line, and the strip right of it is undimmed and takes
 * its own presses. Default: left of the stock HUD's side column ({@link INFO_STOCK_HUD_SIDE} + the
 * margin) on landscape, and 0 elsewhere — no right edge: the page fills the window, as it always
 * did. `info.theme.right` overrides it per layout.
 */
export const INFO_PAGE_DEFAULT_RIGHT: Record<InfoLayoutKind, number> = {
	desktop: sideDefault('desktop'),
	landscape: sideDefault('landscape'),
	tablet: sideDefault('tablet'),
	portrait: sideDefault('portrait'),
};
/** The share of a layout's width the info page always keeps: its right edge never comes in past it. */
export const INFO_PAGE_MIN_WIDTH_SHARE = 0.6;
/** The width of each layout's reference box (`constants-shared` `DEFAULT_LAYOUT_PROFILE`, held to
 *  it by `scripts/verify-game-info.mts`, as {@link INFO_LAYOUT_HEIGHT} is). */
export const INFO_LAYOUT_WIDTH: Record<InfoLayoutKind, number> = {
	desktop: 1920,
	landscape: 1920,
	tablet: 1920,
	portrait: 1080,
};

/**
 * The furthest in a page's right edge may come on layout `kind`: the page keeps
 * {@link INFO_PAGE_MIN_WIDTH_SHARE} of the layout's `width` — 768 on the 1920-wide desktop,
 * landscape and tablet boxes, 432 on portrait.
 */
export const infoPageRightMax = (
	kind: InfoLayoutKind,
	width: number = INFO_LAYOUT_WIDTH[kind],
): number => Math.floor(width * (1 - INFO_PAGE_MIN_WIDTH_SHARE));

/** The page's dim when `info.theme` sets none: the coded page's. */
export const INFO_PAGE_DEFAULT_BACKGROUND = '#000000';
export const INFO_PAGE_DEFAULT_BACKGROUND_ALPHA = 0.92;

export type GameInfoTheme = {
	fontFamily?: string;
	/** The page title. Absent ⇒ the accent. */
	titleColor?: string;
	textColor?: string;
	/** Buttons and the scrollbar. */
	accentColor?: string;
	/** The rule headings. Absent ⇒ the title colour. */
	headingColor?: string;
	/** The dim behind the page (`#rrggbb`) and its opacity (0–1). Absent ⇒ the defaults above. */
	backgroundColor?: string;
	backgroundAlpha?: number;
	/** Per layout, where the page stops (see {@link INFO_PAGE_DEFAULT_BOTTOM}). */
	bottom?: Partial<Record<InfoLayoutKind, number>>;
	/** Per layout, where the page stops on its right (see {@link INFO_PAGE_DEFAULT_RIGHT}). */
	right?: Partial<Record<InfoLayoutKind, number>>;
};

export type GameInfo = { sections: GameInfoSection[]; theme: GameInfoTheme };

// ─── author overrides (`GameConfigDoc.info`) ──────────────────────────────────────────────────

/** Where and how big a block's picture is drawn — on an override and on an author block. */
export type GameInfoPictureLayout = {
	pictureSize?: GameInfoPictureSize;
	pictureSide?: GameInfoPictureSide;
};

export type GameInfoBlockOverride = GameInfoPictureLayout & {
	hidden?: true;
	heading?: string;
	body?: string;
	/** Replaces the generated picture; `{ kind: 'none' }` removes it. An old doc's `icon: 'S'` is
	 *  read as `{ kind: 'symbol', id: 'S' }`. */
	picture?: GameInfoPicture;
	/** The generated text ({@link gameInfoBasis}) the override was written against. When the
	 *  generated text no longer matches it (a figure moved), the override is stale. */
	basis?: string;
};

export type GameInfoCustomBlock = GameInfoPictureLayout & {
	id: string;
	heading: string;
	body: string;
	picture?: GameInfoPictureRef;
};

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
	/** `false` ⇒ no rule defaults to its captured feature shot ({@link GameInfoContext.featureShots}):
	 *  every rule keeps its symbol default. Stored only when `false`. */
	autoShots?: boolean;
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
	/** The captured feature shots, `{ [blockId]: imageKey }` ({@link featureShotsFromIndex}): a
	 *  generated rule with one defaults to it instead of its symbol, unless `info.autoShots` is
	 *  `false`. Absent ⇒ every default is the symbol's, as before captures. */
	featureShots?: Readonly<Record<string, string>>;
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
	extra: Pick<Generated, 'picture' | 'figure'> = {},
): Generated => ({ id, heading: copy.heading, body: copy.body, ...extra });

/** A generated block's default picture: `symbol`'s art, only when the board deals it. */
type PictureOf = (symbol: string | undefined) => Pick<Generated, 'picture'>;

/** `symbol`'s art as a default picture whatever the board on screen deals: for a block the CONFIG
 *  puts on the page (a feature naming its symbol), which would otherwise lose its picture whenever
 *  the in-play set is narrower than the config (a spins mode on top, a server-declared set). */
const pictureOfSymbol = (symbol: string): Pick<Generated, 'picture'> => ({
	picture: { kind: 'symbol', id: symbol },
});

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

/** `scatter`: the symbol the SCATTER block pictures. When it is also the trigger, that block alone
 *  carries the picture — AWARD and RETRIGGER under it would repeat the same symbol down the page. */
function freeSpinsBlocks(
	doc: GameConfigDoc,
	free: ResolvedFreeSpins,
	scatter: string | undefined,
): Generated[] {
	const symbol = free.triggerSymbol;
	if (!free.enabled || !symbol) return [];
	const out: Generated[] = [];
	const picture = symbol === scatter ? {} : pictureOfSymbol(symbol);
	if (!freeSpinsTriggerIsDefault(doc)) {
		const role = roleOf(doc, symbol);
		out.push(
			block('freeSpins', LEGACY_INFO_COPY.freeSpins, {
				...pictureOfSymbol(symbol),
				figure: role
					? { value: `${free.triggerCount}+`, unit: symbolLabel(doc, symbol) }
					: { value: `${free.triggerCount}+ ${symbol}` },
			}),
		);
	}
	const label = symbolLabel(doc, symbol);
	out.push(
		block(
			'freeSpins.award',
			{ heading: 'FREE SPINS AWARD', body: awardSentences(free.awards, free, label, false) },
			picture,
		),
	);
	if (retriggerIsKnown(doc)) {
		out.push(
			block(
				'freeSpins.retrigger',
				{ heading: 'RETRIGGER', body: awardSentences(free.retriggerAwards, free, label, true) },
				picture,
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

/** The expanding symbol's picture: the one candidate when there is one, else the book (the free
 *  spins trigger) that draws it. */
function expandingSymbolBlocks(
	doc: GameConfigDoc,
	free: ResolvedFreeSpins,
	pictureOf: PictureOf,
): Generated[] {
	const special = resolveExpandingSymbol(doc);
	if (!special) return [];
	const { candidates } = special;
	const pictured = candidates.length === 1 ? candidates[0].symbol : free.triggerSymbol;
	const out = [block('expandingSymbol', LEGACY_INFO_COPY.expandingSymbol, pictureOf(pictured))];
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
				pictureOfSymbol(expanding.symbols[0].symbol),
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
				pictureOfSymbol(growing.symbol),
			),
		);
	}
	return out;
}

function bonusBlocks(doc: GameConfigDoc, pictureOf: PictureOf, inPlay: Set<string>): Generated[] {
	const trigger = doc.coinOverlay?.trigger;
	const out: Generated[] = [];
	const coin = symbolsWithRole(doc, 'coin').find((name) => inPlay.has(name));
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
			block(
				`holdAndWin.${id}`,
				{ heading: (bonus.mode.label ?? id).toUpperCase(), body: sentences.join(' ') },
				pictureOf(coin),
			),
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
		out.push(block('pots', { heading: 'POTS', body }, pictureOfSymbol(meters[0].symbol)));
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
		const dealt = new Set(inPlay);
		const pictureOf: PictureOf = (symbol) =>
			symbol && dealt.has(symbol) ? { picture: { kind: 'symbol', id: symbol } } : {};
		const wild = inPlay.find((name) => doc.symbols[name]?.special_properties?.includes('wild'));
		const scatter = inPlayScatterSymbol(doc.symbols, inPlay);
		const free = resolveFreeSpins(doc);
		const scatterTriggers = free.enabled && freeSpinsTriggerIsDefault(doc);
		if (wild) {
			const body =
				resolveWinModel(doc).type === 'lines' ? LEGACY_INFO_COPY.wild.body : WILD_COMBINATIONS_BODY;
			out.push(block('wild', { heading: LEGACY_INFO_COPY.wild.heading, body }, pictureOf(wild)));
		}
		out.push(...wildFeatureBlocks(doc));
		if (scatter) {
			const body = scatterTriggers
				? LEGACY_INFO_COPY.scatter.body
				: LEGACY_INFO_COPY.scatterPaysOnly;
			out.push(block('scatter', { heading: 'SCATTER', body }, pictureOf(scatter)));
		}
		out.push(...freeSpinsBlocks(doc, free, scatter));
		out.push(...expandingSymbolBlocks(doc, free, pictureOf));
		if (resolveCascade(doc)) {
			out.push(
				block('cascade', {
					heading: 'TUMBLE',
					body: 'After every win, the winning symbols are removed and the symbols above fall into the gaps, with new symbols falling in from the top. This repeats for as long as new wins form.',
				}),
			);
		}
		out.push(...bonusBlocks(doc, pictureOf, dealt));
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
 * A generated rule's DEFAULT picture with the captured feature shots applied: the rule's shot
 * (`ctx.featureShots`) in place of whatever {@link generatedRules} gave it — a symbol or nothing.
 * Off for the whole game with `info.autoShots: false`. The author's own picture (or `none`) is
 * applied after this, so it still wins ({@link applyBlockOverrides}).
 */
function withFeatureShot(b: Generated, doc: GameConfigDoc, ctx: GameInfoContext): Generated {
	const shots = doc.info?.autoShots === false ? undefined : ctx.featureShots;
	const key = shots && Object.hasOwn(shots, b.id) ? shots[b.id] : undefined;
	return isInfoImageKey(key) ? { ...b, picture: { kind: 'image', key } } : b;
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
			blocks: generatedRules(doc, ctx).map((b) => ({
				...withFeatureShot(b, doc, ctx),
				generated: true,
			})),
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
		const { picture: _generated, ...rest } = b;
		const picture = over.picture ?? b.picture;
		return [
			{
				...rest,
				heading,
				body,
				...(picture && picture.kind !== 'none' ? { picture } : {}),
				...pictureLayoutOf(over),
				...(reworded ? { original: { heading: b.heading, body: b.body } } : {}),
			},
		];
	});
	const custom = (config.custom ?? []).map((c): GameInfoBlock => ({
		id: c.id,
		heading: c.heading,
		body: c.body,
		...(c.picture ? { picture: c.picture } : {}),
		...pictureLayoutOf(c),
		generated: false,
	}));
	return ordered([...shown, ...custom], config.blockOrder);
}

const pictureLayoutOf = (from: GameInfoPictureLayout): GameInfoPictureLayout => ({
	...(from.pictureSize ? { pictureSize: from.pictureSize } : {}),
	...(from.pictureSide ? { pictureSide: from.pictureSide } : {}),
});

/**
 * A block's picture size and side, defaults applied — what every surface draws it by. The defaults
 * are the picture kind's: an `image` is large and above its text, every other picture (and a block
 * with none) medium and left.
 */
export const infoPictureLayout = (
	b: GameInfoPictureLayout & { picture?: GameInfoPicture },
): Required<GameInfoPictureLayout> => {
	const image = b.picture?.kind === 'image';
	return {
		pictureSize: b.pictureSize ?? (image ? DEFAULT_INFO_IMAGE_SIZE : DEFAULT_INFO_PICTURE_SIZE),
		pictureSide: b.pictureSide ?? (image ? DEFAULT_INFO_IMAGE_SIDE : DEFAULT_INFO_PICTURE_SIDE),
	};
};

/**
 * Where the info page stops on layout `kind`: `bottom`'s value, else {@link INFO_PAGE_DEFAULT_BOTTOM},
 * brought inside 0 – {@link infoPageBottomMax} — a stored value the validator refused (a pasted
 * config) still leaves a page. `height` is the layout box on screen, when the caller has one.
 */
export const infoPageBottom = (
	bottom: GameInfoTheme['bottom'] | undefined,
	kind: InfoLayoutKind,
	height?: number,
): number =>
	Math.max(
		0,
		Math.min(infoPageBottomMax(kind, height), bottom?.[kind] ?? INFO_PAGE_DEFAULT_BOTTOM[kind]),
	);

/**
 * Where the info page stops on its right on layout `kind`: `right`'s value, else
 * {@link INFO_PAGE_DEFAULT_RIGHT}, brought inside 0 – {@link infoPageRightMax}, as
 * {@link infoPageBottom} does for the foot. `width` is the layout box on screen, when the caller
 * has one. 0 ⇒ the page has no right edge.
 */
export const infoPageRight = (
	right: GameInfoTheme['right'] | undefined,
	kind: InfoLayoutKind,
	width?: number,
): number =>
	Math.max(
		0,
		Math.min(infoPageRightMax(kind, width), right?.[kind] ?? INFO_PAGE_DEFAULT_RIGHT[kind]),
	);

/** A scoped frame ref (`<manifest key>::<region>`): the form an `art` picture's key must take, so
 *  the export can ship the sheet that packs it (mirrors `engine-layout` `parseScopedFrameRef`). */
export const parseInfoArtKey = (key: string): { assetKey: string; region: string } | undefined => {
	const at = key.indexOf('::');
	if (at <= 0) return undefined;
	const assetKey = key.slice(0, at);
	const region = key.slice(at + 2);
	return assetKey.includes('/') && assetKey.endsWith('.json') && region
		? { assetKey, region }
		: undefined;
};

/** The captured feature shots a caller knows ({@link GameInfoContext.featureShots}), for the
 *  functions that list what the pages picture. */
export type GameInfoShots = Pick<GameInfoContext, 'featureShots'>;

/**
 * Every picture the info pages can show: the blocks of the pages resolved under the most permissive
 * context ({@link HARVEST_INFO_CTX}, what the harvest reads) with the caller's feature shots. A
 * hidden block or page shows none, nor does an override no generated block answers.
 */
const shownInfoPictures = (doc: GameConfigDoc, shots: GameInfoShots = {}): GameInfoPictureRef[] =>
	resolveGameInfo(doc, { ...HARVEST_INFO_CTX, featureShots: shots.featureShots }).sections.flatMap(
		(section) => section.blocks.flatMap((b) => (b.picture ? [b.picture] : [])),
	);

/** Every `art` picture the info pages show ({@link shownInfoPictures}), as the sheet and the frame
 *  (rule 8: `editorArtExport` ships them though no scene places them). Distinct, in page order; a
 *  malformed key is skipped (the validator reports it). An art picture is always the author's own,
 *  which a feature shot never replaces, so this takes no shots. */
export function gameInfoArtRefs(doc: GameConfigDoc): { assetKey: string; region: string }[] {
	const out: { assetKey: string; region: string }[] = [];
	for (const picture of doc.info ? shownInfoPictures(doc) : []) {
		const ref = picture.kind === 'art' ? parseInfoArtKey(picture.key) : undefined;
		if (ref && !out.some((r) => r.assetKey === ref.assetKey && r.region === ref.region))
			out.push(ref);
	}
	return out;
}

/** Every symbol the info pages show as a block's picture ({@link shownInfoPictures}) — a generated
 *  default or a hand-picked one, which may be a symbol the board never deals. The game draws each in
 *  its `static` art, so the stock-asset filter counts them as used. Distinct, in page order. With
 *  `shots`, a rule that defaults to its feature shot no longer pictures its symbol. */
export function gameInfoPictureSymbols(doc: GameConfigDoc, shots: GameInfoShots = {}): string[] {
	return [
		...new Set(shownInfoPictures(doc, shots).flatMap((p) => (p.kind === 'symbol' ? [p.id] : []))),
	];
}

/** Every `image` picture the info pages show ({@link shownInfoPictures}), by key — the files the
 *  export ships (rule 8). Distinct, in page order; a malformed key is skipped (the validator
 *  reports it). With `shots`, the feature shots shown rules default to are among them. */
export function gameInfoImageRefs(doc: GameConfigDoc, shots: GameInfoShots = {}): string[] {
	// No authored pages and no captured picture: every picture is a generated symbol default.
	const captured = Object.keys(shots.featureShots ?? {}).length > 0;
	const pictures = doc.info || captured ? shownInfoPictures(doc, shots) : [];
	return [
		...new Set(
			pictures.flatMap((p) => (p.kind === 'image' && isInfoImageKey(p.key) ? [p.key] : [])),
		),
	];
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

/** A stored picture: `{ kind: 'symbol', id }`, `{ kind: 'art', key }`, `{ kind: 'image', key }`
 *  (a well-formed file name only) or `{ kind: 'none' }`; a doc from before pictures carries
 *  `icon: '<symbol id>'`, read as the symbol picture — also when the stored picture is unusable. */
function normalizePicture(raw: Record<string, unknown>): GameInfoPicture | undefined {
	const picture = raw.picture;
	if (isObject(picture)) {
		if (picture.kind === 'none') return { kind: 'none' };
		const id = text(picture.id)?.trim();
		if (picture.kind === 'symbol' && id) return { kind: 'symbol', id };
		const key = text(picture.key)?.trim();
		if (picture.kind === 'art' && key) return { kind: 'art', key };
		if (picture.kind === 'image' && isInfoImageKey(key)) return { kind: 'image', key };
	}
	// No usable picture (none stored, an unknown kind, an empty id or key, a malformed image file
	// name): the old `icon`, if any.
	const icon = text(raw.icon)?.trim();
	return icon ? { kind: 'symbol', id: icon } : undefined;
}

const oneOf = <T extends string>(options: readonly T[], v: unknown): T | undefined =>
	options.includes(v as T) ? (v as T) : undefined;

const normalizePictureLayout = (raw: Record<string, unknown>): GameInfoPictureLayout => ({
	pictureSize: oneOf(GAME_INFO_PICTURE_SIZES, raw.pictureSize),
	pictureSide: oneOf(GAME_INFO_PICTURE_SIDES, raw.pictureSide),
});

function normalizeBlockOverride(raw: unknown): GameInfoBlockOverride | undefined {
	if (!isObject(raw)) return undefined;
	const over = compact<GameInfoBlockOverride>({
		hidden: raw.hidden === true ? true : undefined,
		heading: text(raw.heading),
		body: text(raw.body),
		picture: normalizePicture(raw),
		...normalizePictureLayout(raw),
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
		const picture = normalizePicture(entry);
		const layout = compact(normalizePictureLayout(entry));
		return [
			{
				id,
				heading: typeof entry.heading === 'string' ? entry.heading : '',
				body,
				...(picture && picture.kind !== 'none' ? { picture } : {}),
				...layout,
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

/** An opacity: a finite number, brought inside 0–1 (a seed bakes it into a scene as stored). */
const unit = (v: unknown): number | undefined => {
	const value = num(v);
	return value === undefined ? undefined : Math.max(0, Math.min(1, value));
};

/** `theme.bottom` / `theme.right`: a finite, non-negative number per known layout; unknown keys
 *  dropped. */
function normalizePerLayout(raw: unknown): Partial<Record<InfoLayoutKind, number>> | undefined {
	if (!isObject(raw)) return undefined;
	return compact(
		Object.fromEntries(
			INFO_LAYOUT_KINDS.map((kind) => {
				const value = num(raw[kind]);
				return [kind, value !== undefined && value >= 0 ? value : undefined];
			}),
		),
	);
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
				headingColor: hexColor(raw.theme.headingColor),
				backgroundColor: hexColor(raw.theme.backgroundColor),
				backgroundAlpha: unit(raw.theme.backgroundAlpha),
				bottom: normalizePerLayout(raw.theme.bottom),
				right: normalizePerLayout(raw.theme.right),
			})
		: undefined;
	return compact<GameInfoConfig>({
		order: ids(raw.order),
		sections: Object.keys(sections).length ? sections : undefined,
		customSections: customSections.length ? customSections : undefined,
		theme,
		autoShots: raw.autoShots === false ? false : undefined,
	});
}

/**
 * The doc as the generator alone states its pages: without the author's overrides, pages and theme,
 * and with the one `info` setting that is the generator's own — `autoShots`. What an override is
 * measured against (its stale check, `/config`'s "default" picture).
 */
export function withoutInfoOverrides(doc: GameConfigDoc): GameConfigDoc {
	const { info, ...bare } = doc;
	return info?.autoShots === false ? { ...bare, info: { autoShots: false } } : bare;
}

// ─── validate ─────────────────────────────────────────────────────────────────────────────────

/**
 * The `info` block against the generated pages: a required block (or the page holding them) hidden
 * is an error; a stale override, or one naming a block or page the game does not have, warns.
 */
export function validateGameInfo(doc: GameConfigDoc): GameConfigIssue[] {
	const info = doc.info;
	if (!info) return [];
	const issues: GameConfigIssue[] = [...validateTheme(info.theme), ...validatePictures(doc)];
	if (info.autoShots !== undefined && typeof info.autoShots !== 'boolean') {
		issues.push({ severity: 'error', path: 'info.autoShots', message: 'Use captured pictures is either on or off (true or false).' }); // prettier-ignore
	}
	const generated = resolveGameInfo(withoutInfoOverrides(doc), HARVEST_INFO_CTX).sections;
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

function validateTheme(theme: GameInfoTheme | undefined): GameConfigIssue[] {
	const issues: GameConfigIssue[] = [];
	const alpha = theme?.backgroundAlpha;
	if (alpha !== undefined && (alpha < 0 || alpha > 1)) {
		issues.push({ severity: 'error', path: 'info.theme.backgroundAlpha', message: `The info page background opacity must be between 0 and 1 (it is ${alpha}).` }); // prettier-ignore
	}
	for (const kind of INFO_LAYOUT_KINDS) {
		const value = theme?.bottom?.[kind];
		const max = infoPageBottomMax(kind);
		if (value !== undefined && value > max) {
			issues.push({ severity: 'error', path: `info.theme.bottom.${kind}`, message: `The info page on ${kind} stops ${value} px from the bottom — at most ${max} there, or the page has no room left.` }); // prettier-ignore
		}
	}
	for (const kind of INFO_LAYOUT_KINDS) {
		const value = theme?.right?.[kind];
		const max = infoPageRightMax(kind);
		if (value !== undefined && value > max) {
			issues.push({ severity: 'error', path: `info.theme.right.${kind}`, message: `The info page on ${kind} stops ${value} px from the right — at most ${max} there, or the page has no room left.` }); // prettier-ignore
		}
	}
	return issues;
}

/** Every picture the `info` block stores — on an override and on an author block, shown or not —
 *  with the path an issue about it is reported at. */
function storedPictures(doc: GameConfigDoc): { path: string; picture: GameInfoPicture }[] {
	return Object.entries(doc.info?.sections ?? {}).flatMap(([sectionId, section]) =>
		[
			...Object.entries(section.blocks ?? {}).map(
				([id, over]): [string, GameInfoPicture | undefined] => [`blocks.${id}`, over.picture],
			),
			...(section.custom ?? []).map((c, i): [string, GameInfoPicture | undefined] => [
				`custom.${i}`,
				c.picture,
			]),
		].flatMap(([at, picture]) =>
			picture ? [{ path: `info.sections.${sectionId}.${at}.picture`, picture }] : [],
		),
	);
}

/** An `art` picture must name its sheet (`<manifest key>::<region>`) and an `image` picture a
 *  well-formed file name, or neither can ship; a symbol picture should name a symbol of the
 *  dictionary. */
function validatePictures(doc: GameConfigDoc): GameConfigIssue[] {
	const issues: GameConfigIssue[] = [];
	for (const { path, picture } of storedPictures(doc)) {
		if (picture.kind === 'art' && !parseInfoArtKey(picture.key)) {
			issues.push({ severity: 'error', path, message: `The picture "${picture.key}" names no atlas — pick it again so it carries its sheet (<manifest>.json::<region>), or it cannot ship.` }); // prettier-ignore
		} else if (picture.kind === 'image' && !isInfoImageKey(picture.key)) {
			issues.push({ severity: 'error', path, message: `The picture "${picture.key}" is not an info image file name (lower-case letters, digits, - and _, ending .png, .webp or .jpg), so it cannot ship.` }); // prettier-ignore
		} else if (picture.kind === 'symbol' && !Object.hasOwn(doc.symbols, picture.id)) {
			issues.push({ severity: 'warning', path, message: `The picture names the symbol "${picture.id}", which this game does not have, so it draws nothing.` }); // prettier-ignore
		}
	}
	return issues;
}

/**
 * A warning for every stored `image` picture whose file is not among `keys` — the project's info
 * images, which only the caller knows (`/config` reads the project's index; the config validator
 * takes the doc alone). Such a picture draws nothing in the game. A malformed key is
 * {@link validateGameInfo}'s error, not repeated here.
 */
export function unknownInfoImages(doc: GameConfigDoc, keys: Iterable<string>): GameConfigIssue[] {
	const known = new Set(keys);
	return storedPictures(doc).flatMap(({ path, picture }): GameConfigIssue[] =>
		picture.kind === 'image' && isInfoImageKey(picture.key) && !known.has(picture.key)
			? [{ severity: 'warning', path, message: `The image "${picture.key}" is not found in this project, so the picture draws nothing — upload it again or pick another.` }] // prettier-ignore
			: [],
	);
}
