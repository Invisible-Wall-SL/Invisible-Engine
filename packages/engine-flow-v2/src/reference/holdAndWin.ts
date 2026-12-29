/**
 * Invisible Flow v2 — the `holdAndWin` template vocabulary (`docs/design/hold-and-win.md` §5).
 *
 * A Hold and Win game is the STANDARD shared-runtime vocabulary minus what the kind does not use, plus
 * the respin feature. Transcribed from the runtime's real code, like every other vocabulary:
 *  - **events** — `engine-game` `HoldAndWinEventFields` (`holdAndWin.ts`), field for field. Positions
 *    are VISIBLE 0-based (the respin board has no padding row); a coin's value, jackpot label and
 *    factor ride on its cell's `symbol`; amounts are book-event units, like every other win amount.
 *  - **actions** — the `apps/lines` `flowEffects.ts` Hold and Win effects. Each per-beat effect is the
 *    SAME function the coded handler of its event calls (`holdAndWinPresentation.ts`) and takes the
 *    whole event as `bookEvent` (feed it `$trigger`), so a flow that owns an event presents it exactly
 *    as the coded path does. `flyTo` is the one effect with typed inputs.
 *  - **cues** — `RespinBoard.svelte`'s `EmitterEventRespinBoard` + `engine-game`'s
 *    `EmitterEventFlight`. Each beat broadcasts its own cues, so they are NOTIFICATIONS for authored
 *    sound and FX: firing one does not move the board.
 *  - **values** — `linesEngineReader`'s Hold and Win keys.
 *
 * DROPPED from the standard palette, by {@link HOLD_AND_WIN_KIND_CAPABILITIES} (the kind's
 * `kindCapabilities('holdAndWin')` flags — engine-layout, which this package cannot import, so
 * `check:flow-publish-gate` pins the two together): the free-spin surfaces (`freeSpins: false` — the
 * feature is the respins) and stacked pictures (`stackedPictures: false`). The Book-of, cascade and
 * multiplier-board entries were never part of the standard vocabulary, so a kind built on it does
 * not have them.
 *
 * Folded into other beats rather than declared on their own: the design's `clearColumn` is part of
 * `lightLetter` (a cleared column's coins fly into the Total Win bar), `activateMeter` of
 * `showRespinBoard` (pots drain at a meter entry, unless a `drainPots` already drained them),
 * `countUpTotal` of `hideRespinBoard` (the Total Win bar counts up per coin) and `awardJackpot` of
 * `showJackpotWin`. The per-meter
 * `meter.<id>.*` values are not declared here, because a kind's vocabulary cannot name a project's
 * meters; the pots overlay add-on declares them from the config (`withAddOns`, `addOns.ts`).
 *
 * The respin feature's own parts are {@link HOLD_AND_WIN_FRAGMENT}, which `withAddOns` also composes
 * onto any other kind whose config carries a `holdAndWin` block.
 */

import type { TemplateVocabulary, TypeRef } from '../types';

import {
	SYMBOL,
	INT,
	list,
	insertAfter,
	standardVocabulary,
	STANDARD_CAPABILITY_ENTRIES,
	type VocabFragment,
} from './standardVocab';

const FLOAT: TypeRef = { t: 'float' };
const STRING: TypeRef = { t: 'string' };
const BOOL: TypeRef = { t: 'bool' };
const MS: TypeRef = { t: 'ms' };
const POSITION: TypeRef = { t: 'struct', name: 'Position' };
const CELL: TypeRef = { t: 'struct', name: 'HoldAndWinCell' };
const CELL_AMOUNT: TypeRef = { t: 'struct', name: 'HoldAndWinCellAmount' };
const COIN_CHANGE: TypeRef = { t: 'struct', name: 'HoldAndWinCoinChange' };
const UPGRADE_CHANGE: TypeRef = { t: 'struct', name: 'HoldAndWinUpgradeChange' };
const UPGRADE_TARGET: TypeRef = { t: 'enum', name: 'UpgradeTarget' };
const MYSTERY_CELL: TypeRef = { t: 'struct', name: 'HoldAndWinMysteryCell' };
const METER_LEVEL: TypeRef = { t: 'struct', name: 'HoldAndWinMeterLevel' };
const JACKPOT_LEVEL: TypeRef = { t: 'struct', name: 'HoldAndWinJackpotLevel' };
const WHEEL_PRIZE: TypeRef = { t: 'struct', name: 'HoldAndWinWheelPrize' };
const BOOK_EVENT: TypeRef = { t: 'struct', name: 'BookEvent' };
const CAUSE: TypeRef = { t: 'enum', name: 'HoldAndWinCause' };
const SPECIAL: TypeRef = { t: 'enum', name: 'HoldAndWinSpecial' };
const JACKPOT_SOURCE: TypeRef = { t: 'enum', name: 'HoldAndWinJackpotSource' };
const STICKINESS: TypeRef = { t: 'enum', name: 'Stickiness' };
const ENHANCEMENT: TypeRef = { t: 'enum', name: 'HoldAndWinEnhancement' };
const EXPANSION_RULE: TypeRef = { t: 'enum', name: 'ExpansionRule' };

/** `engine-game` `HoldAndWinCause`. */
export const HOLD_AND_WIN_CAUSES = [
	'count',
	'pattern',
	'meter',
	'luckySpin',
	'randomMetre',
	'buy',
	'run',
];
/** `engine-game` `HoldAndWinEnhancement`. */
export const HOLD_AND_WIN_ENHANCEMENTS = [
	'extraRow',
	'boost',
	'multiply',
	'extraRespins',
	'superBonus',
];
/** `game-config` `HOLD_AND_WIN_SPECIALS`. */
export const HOLD_AND_WIN_SPECIAL_KINDS = [
	'collector',
	'multiplier',
	'payer',
	'mystery',
	'addRespins',
	'upgrade',
];
/** `game-config` `UPGRADE_TARGETS`. */
export const HOLD_AND_WIN_UPGRADE_TARGETS = ['all', 'adjacent', 'jackpotTier'];
/** `engine-game` `HoldAndWinJackpotSource`. */
export const HOLD_AND_WIN_JACKPOT_SOURCES = [
	'coin',
	'collect',
	'column',
	'instantCollect',
	'wheel',
	'letters',
	'fullBoard',
	'row',
];
/** `game-config` `EXPANSION_RULES`. */
export const HOLD_AND_WIN_EXPANSION_RULES = ['fullRow', 'unlockSymbol', 'coinCount'];
/** `game-config` `STICKINESS`. */
export const HOLD_AND_WIN_STICKINESS = ['allCoins', 'collectorsOnly'];

/** The jackpot tiers every preset names — each a `jackpot.<tier>` value. */
const JACKPOT_TIERS = ['mini', 'minor', 'major', 'grand'] as const;

const cell = (name: string, description: string) => ({ name, type: CELL, description });
const cells = (description: string) => ({ name: 'cells', type: list(CELL), description });

const STRUCTS: TemplateVocabulary['structs'] = [
	{
		name: 'HoldAndWinSymbol',
		fields: [
			{ name: 'name', type: SYMBOL },
			{ name: 'value', type: FLOAT },
			{ name: 'jackpot', type: STRING },
			{ name: 'factor', type: FLOAT },
		],
	},
	{
		name: 'HoldAndWinCell',
		fields: [
			{ name: 'reel', type: INT },
			{ name: 'row', type: INT },
			{ name: 'symbol', type: { t: 'struct', name: 'HoldAndWinSymbol' } },
		],
	},
	{
		name: 'HoldAndWinCellAmount',
		fields: [
			{ name: 'reel', type: INT },
			{ name: 'row', type: INT },
			{ name: 'symbol', type: { t: 'struct', name: 'HoldAndWinSymbol' } },
			{ name: 'amount', type: FLOAT },
		],
	},
	{
		name: 'HoldAndWinCoinChange',
		fields: [
			{ name: 'reel', type: INT },
			{ name: 'row', type: INT },
			{ name: 'from', type: FLOAT },
			{ name: 'to', type: FLOAT },
			{ name: 'jackpot', type: STRING },
		],
	},
	// `kind` `none` (a blank), `add` (`value` × total bet joined the collector: `from` → `to`) or
	// `multiply` (the cash it gathers this respin counts `factor` times).
	{
		name: 'HoldAndWinCollectorRoll',
		fields: [
			{ name: 'reel', type: INT },
			{ name: 'row', type: INT },
			{ name: 'kind', type: STRING },
			{ name: 'value', type: FLOAT },
			{ name: 'from', type: FLOAT },
			{ name: 'to', type: FLOAT },
			{ name: 'factor', type: FLOAT },
		],
	},
	// `kind` `value`: `from`/`to` are a cash coin's value (× total bet); `jackpot`: its tier names.
	{
		name: 'HoldAndWinUpgradeChange',
		fields: [
			{ name: 'reel', type: INT },
			{ name: 'row', type: INT },
			{ name: 'kind', type: STRING },
			{ name: 'from', type: STRING },
			{ name: 'to', type: STRING },
		],
	},
	{
		name: 'HoldAndWinMysteryCell',
		fields: [
			{ name: 'reel', type: INT },
			{ name: 'row', type: INT },
			{ name: 'symbol', type: { t: 'struct', name: 'HoldAndWinSymbol' } },
			{ name: 'becomes', type: STRING },
		],
	},
	{
		name: 'HoldAndWinMeterLevel',
		fields: [
			{ name: 'id', type: STRING },
			{ name: 'level', type: INT },
			{ name: 'max', type: INT },
		],
	},
	{
		name: 'HoldAndWinJackpotLevel',
		fields: [
			{ name: 'name', type: STRING },
			{ name: 'value', type: FLOAT },
		],
	},
	{
		name: 'HoldAndWinEntry',
		fields: [
			{ name: 'cells', type: list(CELL) },
			{ name: 'respins', type: INT },
			{ name: 'stickiness', type: STICKINESS },
			{ name: 'activeModifiers', type: list(SPECIAL) },
			{ name: 'meters', type: list(STRING) },
			{ name: 'expansion', type: { t: 'struct', name: 'HoldAndWinExpansion' } },
			{ name: 'enhancements', type: list(ENHANCEMENT) },
		],
	},
	{
		name: 'HoldAndWinExpansion',
		fields: [
			{ name: 'rows', type: INT },
			{ name: 'maxRows', type: INT },
		],
	},
	{
		name: 'HoldAndWinTally',
		fields: [
			{ name: 'cells', type: list(CELL_AMOUNT) },
			{ name: 'banked', type: FLOAT },
		],
	},
	{
		name: 'HoldAndWinSnapshot',
		fields: [
			{ name: 'cells', type: list(CELL) },
			{ name: 'start', type: INT },
			{ name: 'left', type: INT },
			{ name: 'played', type: INT },
			{ name: 'banked', type: FLOAT },
			{ name: 'total', type: FLOAT },
			{ name: 'stickiness', type: STICKINESS },
			{ name: 'activeModifiers', type: list(SPECIAL) },
			{ name: 'collectorLevel', type: INT },
			{ name: 'coinBoost', type: FLOAT },
			{ name: 'lettersLit', type: list(INT) },
			{ name: 'rows', type: INT },
			{ name: 'enhancements', type: list(ENHANCEMENT) },
		],
	},
	{
		name: 'HoldAndWinWheelPrize',
		fields: [
			{ name: 'type', type: STRING },
			{ name: 'multiplier', type: FLOAT },
			{ name: 'count', type: INT },
			{ name: 'jackpot', type: STRING },
		],
	},
	// The whole book event a per-beat action presents — what `$trigger` (no field) carries.
	{ name: 'BookEvent', fields: [{ name: 'type', type: STRING }] },
];

const ENUMS: TemplateVocabulary['enums'] = [
	{ name: 'HoldAndWinCause', values: HOLD_AND_WIN_CAUSES },
	{ name: 'HoldAndWinSpecial', values: HOLD_AND_WIN_SPECIAL_KINDS },
	{ name: 'HoldAndWinJackpotSource', values: HOLD_AND_WIN_JACKPOT_SOURCES },
	{ name: 'Stickiness', values: HOLD_AND_WIN_STICKINESS },
	{ name: 'UpgradeTarget', values: HOLD_AND_WIN_UPGRADE_TARGETS },
	{ name: 'ExpansionRule', values: HOLD_AND_WIN_EXPANSION_RULES },
	{ name: 'HoldAndWinEnhancement', values: HOLD_AND_WIN_ENHANCEMENTS },
];

/** The base-game Hold and Win events — they ride on a base spin, so they follow `reveal`. */
const BASE_EVENTS: TemplateVocabulary['events'] = [
	{
		name: 'luckySpin',
		payload: [],
		category: 'book',
		description:
			'The server announced a Lucky Spin: the next reveal is guaranteed to trigger the feature. Wire it to the "LUCKY SPIN" intro, which also makes that reveal anticipate on every reel and run unskippable.',
	},
	{
		name: 'meterUpdate',
		payload: [
			{ name: 'meter', type: STRING, description: 'The meter (pot) id.' },
			{ name: 'level', type: INT, description: 'Its level after this spin.' },
			{ name: 'max', type: INT, description: 'The level that fills it.' },
			{ name: 'full', type: BOOL, description: 'This update filled it.' },
			{
				name: 'from',
				type: list(CELL),
				description: 'The specials on the base board that fill it (one level each).',
			},
			{
				name: 'forced',
				type: BOOL,
				optional: true,
				description: 'An authoring force set the level one short first.',
			},
		],
		category: 'book',
		description:
			'Specials landed in the base game and fill a persistent meter (pot). Wire it to fly them into their pot, which ticks a level per arrival and pulses when full.',
	},
	{
		name: 'meterLevels',
		payload: [
			{
				name: 'meters',
				type: list(METER_LEVEL),
				description: 'Every meter, as the server holds it.',
			},
		],
		category: 'book',
		description:
			'The server restating every meter after a play. Recorded automatically; nothing to present.',
	},
	{
		name: 'jackpotLevels',
		payload: [
			{
				name: 'jackpots',
				type: list(JACKPOT_LEVEL),
				description: 'Every progressive jackpot pool, × total bet, as the server holds it.',
			},
		],
		category: 'book',
		description:
			'The server restating the progressive jackpot pools after a play. Recorded automatically — the jackpot.<tier> values follow it; nothing to present.',
	},
	{
		name: 'coinInstantCollect',
		payload: [
			{ name: 'specials', type: list(CELL), description: 'The specials that collect.' },
			{ name: 'multiplier', type: FLOAT, description: 'What each collect multiplies by.' },
			{ name: 'times', type: INT, description: 'How many times the coins are collected.' },
			{ name: 'cells', type: list(CELL_AMOUNT), description: 'The coins collected.' },
			{ name: 'amount', type: FLOAT, description: 'What the collect paid.' },
			{
				name: 'collectors',
				type: list(CELL_AMOUNT),
				optional: true,
				description:
					'When each collector takes every coin: each collector, its total after the collect and what it gathered.',
			},
		],
		category: 'book',
		description:
			'A base-game instant collect: a special collects every coin on the board without the feature.',
	},
	{
		name: 'randomMetreTrigger',
		payload: [
			{ name: 'name', type: STRING, description: 'The random metre that fired.' },
			cells('The coins it dropped onto the board.'),
		],
		category: 'book',
		description: 'A random metre fired on a base spin and dropped coins to start the feature.',
	},
	{
		name: 'featureTopUp',
		payload: [
			cells('The coins and collectors the server added after the reels stopped.'),
			{
				name: 'state',
				type: INT,
				optional: true,
				description: 'The server’s own value for the top-up, passed through.',
			},
		],
		category: 'book',
		description:
			'A surprise trigger: after the reels stopped the server added coins and collectors to start the feature.',
	},
];

/** The feature's own events, in the order a round plays them. */
const FEATURE_EVENTS: TemplateVocabulary['events'] = [
	{
		name: 'holdAndWinTrigger',
		payload: [
			{
				name: 'mode',
				type: STRING,
				description: 'The respin mode it opens (`holdAndWin`, `holdAndWin_2`, …).',
			},
			{ name: 'cause', type: CAUSE, description: 'Why the feature started.' },
			{
				name: 'payload',
				type: { t: 'struct', name: 'HoldAndWinEntry' },
				description: 'What sticks, the respins, the stickiness and the active modifiers.',
			},
		],
		category: 'book',
		description:
			'The Hold and Win feature starts. Wire it to swap the reels for the respin board with the triggering coins held (and, for a meter entry, drain the pots that bought it).',
	},
	{
		name: 'holdAndWinWheel',
		payload: [
			{ name: 'segment', type: INT, description: 'The wheel segment it stopped on.' },
			{
				name: 'prize',
				type: { t: 'struct', name: 'HoldAndWinWheelPrize' },
				description: 'What the segment awards.',
			},
		],
		category: 'book',
		description: 'The entry wheel stopped on a prize (a coin boost, extra collects or a jackpot).',
	},
	{
		name: 'respinReveal',
		payload: [
			cells('Every cell after the respin.'),
			{
				name: 'mode',
				type: STRING,
				optional: true,
				description: 'The respin mode it plays in (absent ⇒ the primary respin mode).',
			},
		],
		category: 'book',
		description:
			'One respin: the free cells spin onto what the server named. Wire it to spin the respin board.',
	},
	{
		name: 'coinsLand',
		payload: [cells('The cells that landed and stick.')],
		category: 'book',
		description: 'New coins (or specials) landed on the respin and stick.',
	},
	{
		name: 'mysteryReveal',
		payload: [
			{
				name: 'cells',
				type: list(MYSTERY_CELL),
				description: 'Each mystery and what it became.',
			},
			{
				name: 'activates',
				type: list(SPECIAL),
				description: 'The modifiers it unlocked for the rest of the feature.',
			},
		],
		category: 'book',
		description: 'Mystery symbols opened into coins, jackpots or specials.',
	},
	{
		name: 'coinPay',
		payload: [
			cell('payer', 'The payer.'),
			{ name: 'value', type: FLOAT, description: 'What it adds to each coin, × total bet.' },
			{ name: 'cells', type: list(COIN_CHANGE), description: 'Every coin it changed.' },
		],
		category: 'book',
		description: 'A payer added its value to every coin on the board.',
	},
	{
		name: 'respinsAdded',
		payload: [
			cell('cell', 'The add-respins special.'),
			{ name: 'added', type: INT, description: 'The respins it added.' },
			{ name: 'left', type: INT, description: 'Respins left after adding them.' },
			{
				name: 'total',
				type: INT,
				description: "The counter's cap after it: what a reset fills back to.",
			},
		],
		category: 'book',
		description:
			'An add-respins special applied: its respins joined the counter (and, if the game says so, raised what a reset fills back to). Wire it to fly its "+N" to the respin counter.',
	},
	{
		name: 'coinUpgrade',
		payload: [
			cell('upgrader', 'The upgrade special.'),
			{ name: 'target', type: UPGRADE_TARGET, description: 'The rule it applied.' },
			{
				name: 'step',
				type: FLOAT,
				description: 'What it added to each cash coin, × total bet (0 for a jackpot tier).',
			},
			{ name: 'cells', type: list(UPGRADE_CHANGE), description: 'Every coin it raised.' },
		],
		category: 'book',
		description:
			'An upgrade special applied: every cash coin (`all`), the cash coins around it (`adjacent`) or the lowest jackpot coin one tier up (`jackpotTier`).',
	},
	{
		name: 'coinBoost',
		payload: [
			{
				name: 'source',
				type: STRING,
				description: '`special` (a multiplier symbol) or `wheel`.',
			},
			{
				name: 'booster',
				type: CELL,
				optional: true,
				description: 'The multiplier symbol (absent for the wheel).',
			},
			{ name: 'multiplier', type: FLOAT, description: 'The factor applied.' },
			{ name: 'cells', type: list(COIN_CHANGE), description: 'Every coin it changed.' },
		],
		category: 'book',
		description: 'Every coin on the board was multiplied.',
	},
	{
		name: 'enhancementHit',
		payload: [
			{ name: 'kind', type: STRING, description: '`boost` or `multiply`.' },
			{
				name: 'by',
				type: FLOAT,
				description: 'The cash added (× total bet) for a boost, the factor for a multiply.',
			},
			{ name: 'cells', type: list(COIN_CHANGE), description: 'The landing coins it changed.' },
		],
		category: 'book',
		description: 'A boost or multiply enhancement hit coins that landed this respin.',
	},
	{
		name: 'enhancementMiss',
		payload: [{ name: 'kind', type: STRING, description: '`boost` or `multiply`.' }],
		category: 'book',
		description: 'A boost or multiply enhancement missed this respin: its indicator shows the X.',
	},
	{
		name: 'collectorRollSpin',
		payload: [
			{
				name: 'cells',
				type: list(POSITION),
				description: 'The held collectors whose text reel spins with the respin that follows.',
			},
		],
		category: 'book',
		description: 'A collector roll starts: sent only for a respin whose roll the server dealt.',
	},
	{
		name: 'collectorRoll',
		payload: [
			{
				name: 'rolls',
				type: list({ t: 'struct', name: 'HoldAndWinCollectorRoll' }),
				description: 'What the server dealt each collector: nothing, an add or a multiplier.',
			},
		],
		category: 'book',
		description:
			'The collector roll stops, after the respin’s board landed and before any collect.',
	},
	{
		name: 'specialBecomesCoin',
		payload: [
			{ name: 'reel', type: INT, description: 'The reel (0 = leftmost).' },
			{ name: 'row', type: INT, description: 'The visible row (0 = top).' },
			{
				name: 'symbol',
				type: { t: 'struct', name: 'HoldAndWinSymbol' },
				description: 'The coin it became.',
			},
			{ name: 'from', type: SYMBOL, description: 'The special it was.' },
		],
		category: 'book',
		description: 'A multiplier that applied stays behind as a coin.',
	},
	{
		name: 'coinCollect',
		payload: [
			cell('collector', 'The collector.'),
			{ name: 'level', type: INT, description: 'Its collect level.' },
			{ name: 'cells', type: list(CELL_AMOUNT), description: 'The coins it collected.' },
			{
				name: 'value',
				type: FLOAT,
				description: "The collector's value after collecting, × total bet.",
			},
		],
		category: 'book',
		description: 'A collector took the value of the coins on the board.',
	},
	{
		name: 'cellsCleared',
		payload: [
			{
				name: 'reason',
				type: STRING,
				description:
					'Why they left: `collected` (a streak collect) or `applied` (a special that leaves once applied).',
			},
			{ name: 'cells', type: list(POSITION), description: 'The cells that left the board.' },
		],
		category: 'book',
		description:
			"A streak collector's collected coins, or a non-sticky add-respins that applied, leave the board.",
	},
	{
		name: 'rowsUnlocked',
		payload: [
			{ name: 'from', type: INT, description: 'Open rows before.' },
			{ name: 'rows', type: INT, description: 'Open rows now — the new ones are below.' },
			{
				name: 'cause',
				type: EXPANSION_RULE,
				description: 'What opened them (`fullRow`, `unlockSymbol`, `coinCount`).',
			},
			{
				name: 'unlockers',
				type: list(CELL),
				description: 'The unlock symbols that opened them (`unlockSymbol` only).',
			},
		],
		category: 'book',
		description:
			'An expanding board opened rows. Any respin reset arrives on the respin counter; a row jackpot on Jackpot win.',
	},
	{
		name: 'columnComplete',
		payload: [
			{ name: 'reel', type: INT, description: 'The column.' },
			{ name: 'letter', type: STRING, description: 'Its letter.' },
			{ name: 'newlyLit', type: BOOL, description: 'The letter lit on this respin.' },
			{ name: 'cleared', type: BOOL, description: 'The column was swept clear.' },
			{ name: 'value', type: FLOAT, description: 'What the column was worth, × total bet.' },
			{ name: 'amount', type: FLOAT, description: 'The same, in book-event units.' },
			{ name: 'cells', type: list(POSITION), description: 'The column’s cells.' },
		],
		category: 'book',
		description: 'A column filled: its letter lights and, if the game says so, the column clears.',
	},
	{
		name: 'jackpotWin',
		payload: [
			{ name: 'tier', type: STRING, description: 'The tier (`MINI` … `GRAND`).' },
			{ name: 'amount', type: FLOAT, description: 'What it is worth.' },
			{ name: 'source', type: JACKPOT_SOURCE, description: 'Where it came from.' },
			{
				name: 'banked',
				type: BOOL,
				description:
					'It adds money (full board, letters, wheel). Otherwise it presents money already counted.',
			},
			{
				name: 'cell',
				type: POSITION,
				optional: true,
				description: 'The jackpot coin, when there is one.',
			},
		],
		category: 'book',
		description:
			'A jackpot was won. A banked one (full board, letters, wheel) is a celebration; a coin jackpot lights in the tally.',
	},
	{
		name: 'respinUpdate',
		payload: [
			{ name: 'left', type: INT, description: 'Respins left.' },
			{ name: 'played', type: INT, description: 'Respins played.' },
			{ name: 'start', type: INT, description: 'What the counter resets to.' },
			{ name: 'reset', type: BOOL, description: 'A new coin reset the counter.' },
		],
		category: 'book',
		description: 'The respin counter moved. A reset is its own beat.',
	},
	{
		name: 'holdAndWinState',
		payload: [
			{
				name: 'snapshot',
				type: { t: 'struct', name: 'HoldAndWinSnapshot' },
				description: 'The whole open feature.',
			},
			{
				name: 'mode',
				type: STRING,
				optional: true,
				description: 'The respin mode it plays in (absent ⇒ the primary respin mode).',
			},
		],
		category: 'book',
		description:
			"The server's whole picture of the open feature, after every respin. On a resume it rebuilds the respin board with no intro.",
	},
	{
		name: 'holdAndWinEnd',
		payload: [
			{ name: 'mode', type: STRING, description: 'The respin mode it closes.' },
			{ name: 'total', type: FLOAT, description: 'What the feature won.' },
			{
				name: 'payload',
				type: { t: 'struct', name: 'HoldAndWinTally' },
				description: 'The per-coin tally and the banked jackpots.',
			},
		],
		category: 'book',
		description:
			'The feature ends. Wire it to hold the final board, fly the coins into the Total Win bar as it counts up, then swap back to the reels.',
	},
];

/** A per-beat effect: the coded presentation of `event`, fed that whole event. The game refuses
 *  (with a console error) any other event, since the validator cannot see which chain a node is on. */
/** An action that presents one book event, fed it as `bookEvent` — every Hold and Win beat, and the
 *  pots overlay's. */
export const beat = (name: string, event: string): TemplateVocabulary['actions'][number] => ({
	name,
	params: [
		{
			name: 'bookEvent',
			type: BOOK_EVENT,
			description: `The \`${event}\` event this beat presents: on a \`${event}\` chain, set accessor $trigger with no field. Any other event is refused.`,
		},
	],
	category: 'command',
});

const ACTIONS: TemplateVocabulary['actions'] = [
	beat('showRespinBoard', 'holdAndWinTrigger'),
	beat('spinRespin', 'respinReveal'),
	beat('stickCoins', 'coinsLand'),
	beat('setRespinCounter', 'respinUpdate'),
	beat('restoreRespinBoard', 'holdAndWinState'),
	beat('payCoins', 'coinPay'),
	beat('addRespins', 'respinsAdded'),
	beat('upgradeCoins', 'coinUpgrade'),
	beat('boostCoins', 'coinBoost'),
	beat('hitEnhancement', 'enhancementHit'),
	beat('missEnhancement', 'enhancementMiss'),
	beat('spinCollectorRoll', 'collectorRollSpin'),
	beat('stopCollectorRoll', 'collectorRoll'),
	beat('turnSpecialIntoCoin', 'specialBecomesCoin'),
	beat('collectCoins', 'coinCollect'),
	beat('revealMystery', 'mysteryReveal'),
	beat('clearRespinCells', 'cellsCleared'),
	beat('unlockRows', 'rowsUnlocked'),
	beat('showJackpotWin', 'jackpotWin'),
	beat('hideRespinBoard', 'holdAndWinEnd'),
	beat('fillMeter', 'meterUpdate'),
	beat('lightLetter', 'columnComplete'),
	beat('instantCollect', 'coinInstantCollect'),
	beat('spinWheel', 'holdAndWinWheel'),
	beat('fireRandomMetre', 'randomMetreTrigger'),
	beat('topUpFeature', 'featureTopUp'),
	{ name: 'playLuckySpinIntro', params: [], category: 'command' },
	{
		name: 'flyTo',
		params: [
			{
				name: 'cells',
				type: list(CELL),
				optional: true,
				description: 'The cells each flight leaves from (e.g. `coinsLand` cells).',
			},
			{
				name: 'cellAmounts',
				type: list(CELL_AMOUNT),
				optional: true,
				description:
					'…or cells with their amounts (a collect, an instant collect, the feature tally).',
			},
			{
				name: 'positions',
				type: list(POSITION),
				optional: true,
				description: '…or bare positions (a column, cleared cells).',
			},
			{ name: 'reel', type: INT, optional: true, description: 'One source cell: its reel.' },
			{ name: 'row', type: INT, optional: true, description: 'One source cell: its row.' },
			{
				name: 'target',
				type: STRING,
				optional: true,
				description:
					'A layout node id, or `total` (the default): a Total Win Bar that catches the coins, else the win meter.',
			},
			{
				name: 'flight',
				type: STRING,
				optional: true,
				description: 'The kind reported in each `flightArrive` (default `toTotal`).',
			},
			{
				name: 'avoid',
				type: list(POSITION),
				optional: true,
				description: 'Positions the routes bend around (e.g. a win’s cells).',
			},
			{ name: 'stagger', type: MS, optional: true, description: 'Between two take-offs.' },
			{
				name: 'await',
				type: BOOL,
				optional: true,
				description: 'Hold the flow until the last head lands (default true).',
			},
		],
		category: 'command',
	},
];

const CUES: TemplateVocabulary['cues'] = [
	{ name: 'respinBoardShow', payload: [] },
	{ name: 'respinBoardHide', payload: [] },
	{ name: 'respinBoardSpin', payload: [{ name: 'cells', type: list(CELL) }] },
	{ name: 'respinCoinsLand', payload: [{ name: 'cells', type: list(CELL) }] },
	{ name: 'respinCounterAward', payload: [{ name: 'left', type: INT }] },
	{
		name: 'respinCounterUpdate',
		payload: [
			{ name: 'left', type: INT },
			{ name: 'start', type: INT },
			{ name: 'reset', type: BOOL },
		],
	},
	{
		name: 'respinCoinPay',
		payload: [
			{ name: 'payer', type: CELL },
			{ name: 'value', type: FLOAT },
			{ name: 'cells', type: list(COIN_CHANGE) },
		],
	},
	{
		name: 'respinAddRespins',
		payload: [
			{ name: 'cell', type: CELL },
			{ name: 'added', type: INT },
			{ name: 'left', type: INT },
			{ name: 'total', type: INT },
		],
	},
	{
		name: 'respinCoinUpgrade',
		payload: [
			{ name: 'upgrader', type: CELL },
			{ name: 'target', type: UPGRADE_TARGET },
			{ name: 'step', type: FLOAT },
			{ name: 'cells', type: list(UPGRADE_CHANGE) },
		],
	},
	{
		name: 'respinCoinBoost',
		payload: [
			{ name: 'source', type: STRING },
			{ name: 'booster', type: CELL, optional: true },
			{ name: 'multiplier', type: FLOAT },
			{ name: 'cells', type: list(COIN_CHANGE) },
		],
	},
	{ name: 'enhancementOn', payload: [{ name: 'kind', type: ENHANCEMENT }] },
	{
		name: 'respinEnhancementHit',
		payload: [
			{ name: 'kind', type: STRING },
			{ name: 'by', type: FLOAT },
			{ name: 'cells', type: list(COIN_CHANGE) },
		],
	},
	{ name: 'respinEnhancementMiss', payload: [{ name: 'kind', type: STRING }] },
	// A dial a placed Dial Roll rolls: its strip starts with a respin, and rests on that respin's hit
	// or miss just before `respinEnhancementHit` / `respinEnhancementMiss`.
	{ name: 'respinEnhancementRollStart', payload: [{ name: 'kind', type: STRING }] },
	{
		name: 'respinEnhancementRollStop',
		payload: [
			{ name: 'kind', type: STRING },
			{ name: 'hit', type: BOOL },
		],
	},
	{ name: 'superBonusEnter', payload: [] },
	{ name: 'collectorRollStart', payload: [{ name: 'cells', type: list(POSITION) }] },
	{
		name: 'collectorRollStop',
		payload: [
			{ name: 'cell', type: POSITION },
			{ name: 'kind', type: STRING },
			{ name: 'value', type: FLOAT },
		],
	},
	{
		name: 'respinSpecialBecomesCoin',
		payload: [
			{ name: 'cell', type: CELL },
			// The symbol enum, like `specialBecomesCoin.from`, so the event's field feeds it.
			{ name: 'from', type: SYMBOL },
		],
	},
	{
		name: 'respinCoinCollect',
		payload: [
			{ name: 'collector', type: CELL },
			{ name: 'level', type: INT },
			{ name: 'cells', type: list(CELL_AMOUNT) },
			{ name: 'value', type: FLOAT },
		],
	},
	{
		name: 'respinCollectStep',
		payload: [
			{ name: 'cell', type: CELL },
			{ name: 'collector', type: CELL },
			{ name: 'index', type: INT },
		],
	},
	{
		name: 'respinMysteryReveal',
		payload: [
			{ name: 'cells', type: list(MYSTERY_CELL) },
			{ name: 'activates', type: list(SPECIAL) },
		],
	},
	{ name: 'respinModifierUnlock', payload: [{ name: 'activates', type: list(SPECIAL) }] },
	{
		name: 'respinCellsCleared',
		payload: [
			{ name: 'reason', type: STRING },
			{ name: 'cells', type: list(POSITION) },
		],
	},
	{
		name: 'respinRowsUnlocked',
		payload: [
			{ name: 'from', type: INT },
			{ name: 'rows', type: INT },
			{ name: 'cause', type: EXPANSION_RULE },
			{ name: 'unlockers', type: list(CELL) },
		],
	},
	// Each row an expanding board opens, as it starts and ends opening; `row` is its DATA row.
	{ name: 'rowOpening', payload: [{ name: 'row', type: INT }] },
	{ name: 'rowOpened', payload: [{ name: 'row', type: INT }] },

	{
		name: 'respinJackpotWin',
		payload: [
			{ name: 'tier', type: STRING },
			{ name: 'amount', type: FLOAT },
			{ name: 'source', type: JACKPOT_SOURCE },
			{ name: 'banked', type: BOOL },
		],
	},
	{
		name: 'potFill',
		payload: [
			{ name: 'meter', type: STRING },
			{ name: 'level', type: INT },
			{ name: 'max', type: INT },
			{ name: 'full', type: BOOL },
			{ name: 'cells', type: list(CELL) },
		],
	},
	{
		name: 'potLevelUp',
		payload: [
			{ name: 'meter', type: STRING },
			{ name: 'level', type: INT },
			{ name: 'max', type: INT },
		],
	},
	{
		name: 'potStageUp',
		payload: [
			{ name: 'meter', type: STRING },
			{ name: 'stage', type: INT },
			{ name: 'level', type: INT },
		],
	},
	{ name: 'potFull', payload: [{ name: 'meter', type: STRING }] },
	{
		name: 'potsConsume',
		payload: [
			{ name: 'meters', type: list(STRING) },
			{ name: 'activates', type: list(SPECIAL) },
		],
	},
	{ name: 'luckySpinIntro', payload: [] },
	{
		name: 'randomMetreFire',
		payload: [
			{ name: 'name', type: STRING },
			{ name: 'cells', type: list(CELL) },
		],
	},
	{
		name: 'respinTopUp',
		payload: [
			{ name: 'cells', type: list(CELL) },
			{ name: 'state', type: INT, optional: true },
		],
	},
	{
		name: 'jackpotCelebration',
		payload: [
			{ name: 'tier', type: STRING },
			{ name: 'amount', type: FLOAT },
			{ name: 'source', type: JACKPOT_SOURCE },
		],
	},
	{
		name: 'respinTallyStep',
		payload: [
			{ name: 'index', type: INT },
			{ name: 'amount', type: FLOAT },
			{ name: 'total', type: FLOAT },
		],
	},
	{
		name: 'respinColumnComplete',
		payload: [
			{ name: 'reel', type: INT },
			{ name: 'letter', type: STRING },
			{ name: 'newlyLit', type: BOOL },
			{ name: 'cleared', type: BOOL },
			{ name: 'amount', type: FLOAT },
			{ name: 'cells', type: list(POSITION) },
		],
	},
	{
		name: 'respinColumnStep',
		payload: [
			{ name: 'reel', type: INT },
			{ name: 'index', type: INT },
			{ name: 'total', type: FLOAT },
		],
	},
	{ name: 'wheelShow', payload: [{ name: 'prizes', type: list(WHEEL_PRIZE) }] },
	{
		name: 'wheelSpin',
		payload: [
			{ name: 'segment', type: INT },
			{ name: 'prize', type: WHEEL_PRIZE },
		],
	},
	{
		name: 'wheelLand',
		payload: [
			{ name: 'segment', type: INT },
			{ name: 'prize', type: WHEEL_PRIZE },
		],
	},
	{
		name: 'instantCollectWin',
		payload: [
			{ name: 'specials', type: list(CELL) },
			{ name: 'multiplier', type: FLOAT },
			{ name: 'times', type: INT },
			{ name: 'cells', type: list(CELL_AMOUNT) },
			{ name: 'amount', type: FLOAT },
		],
	},
	{
		name: 'flightArrive',
		payload: [
			{ name: 'flight', type: STRING },
			{ name: 'target', type: STRING },
			{ name: 'index', type: INT },
		],
	},
];

const VALUES: TemplateVocabulary['values'] = [
	{ name: 'respinsLeft', type: INT, description: 'Respins left on the counter.' },
	{
		name: 'respinTotal',
		type: INT,
		description: 'What the respin counter resets to when a coin lands.',
	},
	{
		name: 'featureWorth',
		type: FLOAT,
		description:
			"What the open feature is worth so far (banked jackpots + every held cell), as the server counts it — final from the trigger's chain on, unlike the Total Win bar (the HUD source `featureTotal`), which counts up. Same units as `win`.",
	},
	{
		name: 'enhancements',
		type: list(ENHANCEMENT),
		description:
			'The enhancements the open feature drew (extraRow, boost, multiply, extraRespins, superBonus); empty when it drew none.',
	},
	{
		name: 'activeModifiers',
		type: list(SPECIAL),
		description:
			'The specials active in the feature (payer, multiplier, collector, mystery, add-respins, upgrade).',
	},
	...JACKPOT_TIERS.map((tier) => ({
		name: `jackpot.${tier}`,
		type: FLOAT,
		description: `The ${tier.toUpperCase()} jackpot, in the same units as \`win\` (0 when the game has none). The HUD source \`jackpot.${tier}\` is the same prize in currency at the current bet.`,
	})),
];

/** The Hold and Win kind's answers to the capabilities that gate standard entries
 *  (`kindCapabilities('holdAndWin')`, pinned by `check:flow-publish-gate`). */
export const HOLD_AND_WIN_KIND_CAPABILITIES: Readonly<
	Record<keyof typeof STANDARD_CAPABILITY_ENTRIES, boolean>
> = { freeSpins: false, stackedPictures: false };

const unusedByKind = new Set(
	Object.entries(STANDARD_CAPABILITY_ENTRIES).flatMap(([capability, names]) =>
		HOLD_AND_WIN_KIND_CAPABILITIES[capability as keyof typeof STANDARD_CAPABILITY_ENTRIES]
			? []
			: names,
	),
);

/** The respin feature's own vocabulary: everything the kind adds over the standard one. */
export const HOLD_AND_WIN_FRAGMENT: VocabFragment = {
	structs: STRUCTS,
	enums: ENUMS,
	baseEvents: BASE_EVENTS,
	featureEvents: FEATURE_EVENTS,
	actions: ACTIONS,
	cues: CUES,
	values: VALUES,
};

const standard = standardVocabulary({ templateId: 'holdAndWin' });
const used = <T extends { name: string }>(entries: T[]): T[] =>
	entries.filter((entry) => !unusedByKind.has(entry.name));

export const HOLD_AND_WIN_VOCAB: TemplateVocabulary = {
	...standard,
	structs: [...standard.structs, ...HOLD_AND_WIN_FRAGMENT.structs],
	enums: [...standard.enums, ...HOLD_AND_WIN_FRAGMENT.enums],
	// The base-game events ride on a spin, so they follow `reveal`; the feature's events close the
	// book-event list, in the order a round plays them.
	events: [
		...insertAfter(used(standard.events), 'reveal', HOLD_AND_WIN_FRAGMENT.baseEvents),
		...HOLD_AND_WIN_FRAGMENT.featureEvents,
	],
	actions: [...used(standard.actions), ...HOLD_AND_WIN_FRAGMENT.actions],
	// The feature's cues open the list, as each mechanic's do in its own vocabulary.
	cues: [...HOLD_AND_WIN_FRAGMENT.cues, ...used(standard.cues)],
	values: [...used(standard.values), ...HOLD_AND_WIN_FRAGMENT.values],
};
