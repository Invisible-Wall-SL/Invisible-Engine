/**
 * Mock Play4Fun RGS — the PARTNER'S collector-respin wire (Hold and Win Phase 14, slice 14d).
 *
 * Our other Hold and Win mock (`mock-rgs-server-holdandwin.mjs`) speaks OUR wire, a swap seam. This
 * one answers the way the partner's server answers for their collector respin game (EAGaming /
 * Play4Fun Fortune Vault Force 5, which Getting Hot reskins as their game 8): the same actions,
 * events, shapes and order as the capture, docs/reference/play4fun-collector-respin-capture.md. It
 * exists so the client can be authored and tested without their server.
 *
 * ⚠️ THE NUMBERS ARE PACING, NOT MATH. The partner's server owns every outcome. Every rate, weight
 * and table below ({@link DEFAULT_PARTNER_PACING}, shaped like docs/design/hold-and-win-enhancements.md
 * §3.1–§3.4) only shapes the rounds this mock deals. Never tune a player's game from them.
 *
 * What is the partner's here (captured): `betOptions` [10, 50, 500, 1000] named Base / Powerup /
 * BuyCenterCoin / goldStrike at `gameCost` 10; money in cents; `COIN_<n>` (n × the base bet),
 * `COIN_<TIER>`, `COLLECT` / `COLLECT_<cents>`; whole reel-major boards; the five-bit bonus id
 * (expand, boost, powerFive, multiply, respin); `boostsAwarded` / `boostsEnabled`; `boost` /
 * `multiplier` hits and `"X"` misses on a fresh cash coin only; one `collect` per collector, each
 * taking every coin's full value; `retrigger {games}`; a feature (and a winning base round) closed by
 * the client's `collect`; `config` before the first `bet` (errorCode 110); `seq` as a position.
 *
 * Confirmed by the partner (2026-11-13): `playWindow` is the board before anything happens in the
 * spin and `playedSpin` the board after all of it, so after a collect `playedSpin` equals
 * `collectWindow`, where the collected coins stay beside `COLLECT_<total>`; a collect in a spin with
 * no trigger is `bonusWin {bonus: "winWithoutTrigger"}`, `"initialspin"` when the spin also
 * triggers; their bonus table lists the 15 mixes of expand, boost, multiply and respin, and Force 5
 * alone as `00100`.
 *
 * Their REAL rounds (server log, 2026-11-13; `packages/rgs-translator-eagaming/collectorRespinRealRound.ts`,
 * a surprise trigger into Expand, a natural trigger into `11010`, a Force 5) and what the partner
 * confirmed with them: a surprise trigger (`surpriseTrigger {state}`, `state` the awarded bonus's
 * bits read in binary) tops up a dealt board that would not trigger, the added coins and collector
 * missing from `playWindow` (the collector has no `bonusSymbol`); Force 5 arrives only that way, with
 * `spinTrigger.occurs` 5; `spinTrigger.trigger.from` is `""`; `collect.pay` is the collector's NEW
 * total; `cellPayAmount` carries a coin's value after Boost and Multiply and comes before their
 * events, and Boost applies before Multiply when both hit one coin; a respin's collected coins stay
 * on its `collectWindow` and `playedSpin`; a respin where nothing lands sends no `collectWindow`,
 * `bonusWin` or `retrigger` (the Boost and Multiply misses still come); rows count top-down and the
 * rows Expand and Force 5 open go on top (a base row moves down by the opened rows); `enterBonus` /
 * `playedBonusSpin` carry `bonusTriggers: {"<bits>": 1}`, `bonusPlayed`, `spins`, `state: "main"`,
 * …; the bonus's `spinStart.reels` are filtered display strips and the base game's long ones.
 *
 * What is OURS, because nothing they sent shows it: the five paylines' rows, the surprise trigger's
 * rate, what it adds and how often it is Force 5, Force 5's exact strength (it opens 5×5 at entry
 * here, with Boost and Multiply rolling every respin), the base strips' symbols (their lengths are
 * theirs), and the order of `spinWin` and `cellPayAmount` in a base spin.
 *
 * Forced beats (authoring and tests): `play.context = "force:<token>[,<token>…]"`, or held for a
 * session's next round by `POST …/force?sid=<sid>&beat=<tokens>`. Tokens: `surprise` (a dealt
 * board with no coin and no collector, topped up into the bonus — their real round; with
 * `enhancements:10000` it is that round's Expand), `enhancements:<bits>`, `boostHit`,
 * `multiplyHit`, `superBonus` (Force 5, through a surprise), `twoCollectors`, `trigger`,
 * `jackpot:<TIER>` (a jackpot
 * coin of that tier in the trigger run), `baseCollect` (alone, or `baseCollect,twoCollectors`: two
 * collectors each take the coin), `symbol:<PIC>:<3|4|5>` (that run on the middle line, no coin or
 * collector on the board) and `win:<x>` (the base lines pay at least x × the stake, no coin or
 * collector) ({@link parsePartnerForce}).
 *
 * OUR EXTENSION, not the partner's — the COLLECTOR ROLL (docs/design/hold-and-win-enhancements.md
 * §6). Their server knows nothing of it and never sends it. It is dealt only when the pacing carries
 * a `collectorRoll` table (a Game Config's `holdAndWin.collectorRoll`, or `COLLECTOR_ROLL` here);
 * with none, every answer is what it was. With one: Boost and Multiply are never drawn (the roll
 * replaces them), and every respin sends one `collectorRoll` event after the coins' `cellPayAmount`
 * and before any `collect`, an entry per collector held when the respin started:
 * `{reel, row, kind: "none"}`, `{reel, row, kind: "add", startingPay, add}` (cents; the collector's
 * total before, and what joins it) or `{reel, row, kind: "multiply", multiplier}` (the cash coins
 * that collector gathers on this respin count that many times; a jackpot coin counts once). A
 * multiplier is dealt only on a respin where a cash coin landed. `collect.pay` stays the collector's
 * new total, the roll included. Forced: `roll:none`, `roll:add`, `roll:x2` … `roll:x5`, one per
 * collector in board order on the first respin (the last repeats for the collectors after it).
 *
 * MOCK PACING a Game Config can set — what a Boost adds and a Multiply multiplies by
 * (`holdAndWin.enhancementValues`: `{boost?, multiply?}`, each `[{value, weight}]`; a boost value is
 * × the base bet). With a table, the bonus AND Force 5 hit from it; with none, both keep the tables
 * of {@link DEFAULT_PARTNER_PACING} and every answer is what it was.
 *
 * The test server deals a game with it when its Game Config marks the partner's collector game
 * (`holdAndWin.enhancements`; services/test-server/makeMock.mjs). CLI:
 *   node scripts/mock-rgs-server-holdandwin-partner.mjs   PORT=7798 · SEED=… · START_BALANCE=<cents>
 *   · FORCE=<tokens> · DISABLED_OPTIONS=1,2,3 (the operator switching the ante and buys off)
 *   · COLLECTOR_ROLL=1 (deal the collector roll from {@link DEFAULT_COLLECTOR_ROLL}) or a JSON table
 *   · ENHANCEMENT_VALUES=1 (Boost and Multiply hit from {@link DEFAULT_ENHANCEMENT_VALUES}) or a JSON
 *     `{boost, multiply}` table
 */

import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { symbolWinEntries, winEntries } from './mock-force.mjs';
import { boardPayingAtLeast } from './mock-rgs-server.mjs';

// ---------- the partner's game, as their boot `config` describes it ----------

export const PARTNER_GAME = Object.freeze({
	reels: 5,
	rows: 3,
	gameCost: 10,
	betOptions: [10, 50, 500, 1000],
	betOptionNames: ['Base', 'Powerup', 'BuyCenterCoin', 'goldStrike'],
	maxWinMp: [5000, 5000],
	/** × the base total bet (`gameCost × betPerLine`). */
	jackpots: { MINI: 25, MINOR: 50, MAJOR: 150, GRAND: 1000 },
	lineSymbols: ['PIC1', 'PIC2', 'PIC3', 'PIC4', 'PIC5', 'PIC6', 'PIC7', 'PIC8', 'PIC9'],
	/** × the bet per line, for 3 / 4 / 5 on a line. */
	paytable: {
		PIC1: [400, 600, 1000],
		PIC2: [300, 400, 800],
		PIC3: [200, 300, 400],
		PIC4: [100, 150, 200],
		PIC5: [100, 150, 200],
		PIC6: [30, 50, 80],
		PIC7: [30, 50, 80],
		PIC8: [30, 50, 80],
		PIC9: [10, 20, 30],
	},
	/** Ours: the capture names five lines but not their rows. */
	paylines: [
		[1, 1, 1, 1, 1],
		[0, 0, 0, 0, 0],
		[2, 2, 2, 2, 2],
		[0, 1, 2, 1, 0],
		[2, 1, 0, 1, 2],
	],
	/** Coins land on reels 1, 2, 4, 5; the collector on reel 3 only (0-based). */
	coinReels: [0, 1, 3, 4],
	collectorReel: 2,
});

/** The bonus id's bits, in the partner's order (`boostsAwarded`, `spinTrigger.bonus`). */
export const ENHANCEMENT_BITS = ['expand', 'boost', 'powerFive', 'multiply', 'respin'];
/** Force 5's bonus id: the `powerFive` bit alone, never mixed with the other four. */
export const FORCE_FIVE_BITS = '00100';
/** Our enhancement kinds (design §3.3) for each bit but `powerFive`, which is the super bonus. */
const BIT_KIND = {
	expand: 'extraRow',
	boost: 'boost',
	multiply: 'multiply',
	respin: 'extraRespins',
};

const w = (pairs) => pairs.map(([value, weight]) => ({ value, weight }));
const picWeights = [2, 3, 4, 5, 5, 7, 7, 7, 9];
const reelTable = (extra) => [
	...PARTNER_GAME.lineSymbols.map((symbol, i) => ({ symbol, weight: picWeights[i] })),
	...extra,
];
const coinOnly = (special, weight) => [
	{ symbol: special, weight },
	{ symbol: 'BLANK', weight: 10 - weight },
];

/**
 * MOCK PACING ONLY — the shapes of design §3.1–§3.4, with numbers that make plausible rounds. The
 * partner's server holds the real ones (the boot `config` sends no odds).
 */
export const DEFAULT_PARTNER_PACING = Object.freeze({
	/** §3.4 — the deal set each bet option spins with. */
	betModeStrips: {
		Base: 'basegame',
		Powerup: 'ante',
		BuyCenterCoin: 'centerCoin',
		goldStrike: 'basegame',
	},
	/** Per deal set, one weighted table per reel (a strip set's stand-in), and a guaranteed symbol. */
	strips: {
		basegame: {
			reels: [0, 1, 2, 3, 4].map((reel) =>
				reelTable([{ symbol: reel === 2 ? 'COLLECT' : 'COIN', weight: reel === 2 ? 5 : 9 }]),
			),
		},
		ante: {
			reels: [0, 1, 2, 3, 4].map((reel) =>
				reel === 2 ? coinOnly('COLLECT', 2) : coinOnly('COIN', 3),
			),
		},
		centerCoin: {
			reels: [0, 1, 2, 3, 4].map((reel) =>
				reel === 2 ? coinOnly('COLLECT', 3) : coinOnly('COIN', 3),
			),
			guarantee: { reel: 2, symbol: 'COLLECT' },
		},
	},
	/** Which value a coin carries: a cash multiple of the base bet, or a jackpot tier. */
	coins: {
		cash: w([
			[1, 30],
			[2, 25],
			[3, 15],
			[4, 10],
			[5, 8],
			[8, 5],
			[10, 4],
			[15, 2],
			[20, 1],
		]),
		jackpots: w([
			['MINI', 3],
			['MINOR', 1.5],
			['MAJOR', 0.4],
			['GRAND', 0.1],
		]),
	},
	/** §3.1 — `run`: 3+ adjacent reels showing a coin or collector. */
	trigger: {
		run: { min: 3, roles: ['coin', 'collector'] },
	},
	/** §3.2 — the SURPRISE TRIGGER (their real rounds, 2026-11-13): a base spin that would not
	 *  trigger is topped up to one after the deal — coins and a collector the dealt `playWindow` does
	 *  not show — announced by `surpriseTrigger {state}`, `state` the bonus it awards as its five bits
	 *  read in binary. Force 5 reaches the bonus only this way (`superBonusShare` of the surprises). */
	surprise: { rate: 0.03, superBonusShare: 0.08 },
	/** The respin board: how often a respin lands anything, how many, and the collector's share
	 *  (the capture averaged ~9 respins a bonus). */
	respins: {
		start: 3,
		landRate: 0.4,
		count: w([
			[1, 6],
			[2, 3],
			[3, 1],
		]),
		collectorShare: 0.12,
	},
	/** §3.3 — the bonus: at least one of four enhancements. */
	enhancements: {
		pool: [
			{ kind: 'extraRow', weight: 1, rows: 1 },
			{
				kind: 'boost',
				weight: 1,
				hitRate: 0.35,
				values: w([
					[1, 4],
					[2, 3],
					[3, 2],
					[4, 1],
					[5, 1],
				]),
			},
			{
				kind: 'multiply',
				weight: 1,
				hitRate: 0.3,
				values: w([
					[2, 6],
					[3, 3],
					[4, 1],
					[5, 1],
				]),
			},
			{ kind: 'extraRespins', weight: 1, start: 4 },
		],
		draw: {
			type: 'atLeastOne',
			counts: w([
				[1, 6],
				[2, 3],
				[3, 1.5],
				[4, 0.5],
			]),
		},
	},
	/** §3.3 — the super bonus (Force 5): every enhancement, stronger. */
	superBonus: {
		enhancements: {
			pool: [
				{ kind: 'extraRow', weight: 1, rows: 2 },
				{
					kind: 'boost',
					weight: 1,
					hitRate: 0.5,
					values: w([
						[2, 4],
						[3, 3],
						[5, 2],
						[8, 1],
						[10, 1],
					]),
				},
				{
					kind: 'multiply',
					weight: 1,
					hitRate: 0.45,
					values: w([
						[2, 5],
						[3, 3],
						[5, 2],
						[10, 1],
					]),
				},
				{ kind: 'extraRespins', weight: 1, start: 5 },
			],
			draw: { type: 'all' },
		},
	},
});

/**
 * MOCK PACING ONLY — a collector roll's stops when `COLLECTOR_ROLL=1` asks for one with no table of
 * its own: the shape of a Game Config's `holdAndWin.collectorRoll` (`add` × the base bet).
 */
export const DEFAULT_COLLECTOR_ROLL = Object.freeze({
	outcomes: [
		{ kind: 'none', weight: 6 },
		{ kind: 'add', value: 1, weight: 4 },
		{ kind: 'multiply', factor: 2, weight: 3 },
		{ kind: 'add', value: 2, weight: 3 },
		{ kind: 'multiply', factor: 3, weight: 2 },
		{ kind: 'add', value: 5, weight: 1 },
		{ kind: 'multiply', factor: 4, weight: 1 },
		{ kind: 'multiply', factor: 5, weight: 1 },
	],
});

/**
 * MOCK PACING ONLY — what Boost and Multiply hit with when `ENHANCEMENT_VALUES=1` asks for a table
 * with none of its own: the shape of a Game Config's `holdAndWin.enhancementValues`, and the values
 * Game Maker's collector + enhancements template lists (the owner's, 2026-12-28: a Boost of 1, 3, 6
 * or 10 × the base bet, a Multiply of ×2 to ×5).
 */
export const DEFAULT_ENHANCEMENT_VALUES = Object.freeze({
	boost: w([
		[1, 4],
		[3, 3],
		[6, 2],
		[10, 1],
	]),
	multiply: w([
		[2, 4],
		[3, 3],
		[4, 2],
		[5, 1],
	]),
});

/** The kinds a `roll:<token>` force names: `none`, `add`, or `x<factor>`. */
const ROLL_FORCE = /^(none|add|x[2-9])$/;

// ---------- forced beats ----------

const FORCE_FLAGS = [
	'surprise',
	'boostHit',
	'multiplyHit',
	'superBonus',
	'twoCollectors',
	'trigger',
	'baseCollect',
];

/** The tokens `baseCollect` combines with: `twoCollectors` makes both collectors take the coin. */
const BASE_COLLECT_FLAGS = ['baseCollect', 'twoCollectors'];

/** The most the base lines pay, in stakes: every line its top symbol five long. */
export const PARTNER_MAX_LINE_WIN_X =
	(PARTNER_GAME.paylines.length *
		Math.max(...Object.values(PARTNER_GAME.paytable).map((p) => p[2]))) /
	PARTNER_GAME.gameCost;

/**
 * `enhancements:<bits>,boostHit,…` → `{ force }` or `{ errors }`. Every token but `baseCollect`
 * starts the bonus; `baseCollect` pays a collect with no trigger.
 */
export function parsePartnerForce(spec) {
	const errors = [];
	const force = {};
	const tokens = String(spec ?? '')
		.split(',')
		.map((t) => t.trim())
		.filter(Boolean);
	if (!tokens.length) errors.push('an empty force');
	for (const token of tokens) {
		const [name, arg, extra] = token.split(':');
		if (name === 'symbol') {
			const count = Number(extra);
			if (!PARTNER_GAME.lineSymbols.includes(arg ?? '') || ![3, 4, 5].includes(count)) {
				errors.push(`symbol:<PIC>:<3|4|5> takes one of ${PARTNER_GAME.lineSymbols.join(', ')}`);
				continue;
			}
			force.symbolWin = { symbol: arg, count };
		} else if (name === 'win') {
			const x = Number(arg);
			if (!(Number.isFinite(x) && x > 0 && x <= PARTNER_MAX_LINE_WIN_X)) {
				errors.push(`win:<x> takes a multiple of the stake up to ${PARTNER_MAX_LINE_WIN_X}`);
				continue;
			}
			force.winX = x;
		} else if (name === 'enhancements') {
			if (!/^[01]{5}$/.test(arg ?? '')) {
				errors.push(`enhancements:<bits> takes five 0/1 flags (${ENHANCEMENT_BITS.join(', ')})`);
				continue;
			}
			force.bits = arg;
		} else if (name === 'jackpot') {
			if (!Object.hasOwn(PARTNER_GAME.jackpots, arg ?? '')) {
				errors.push(`jackpot:<tier> takes one of ${Object.keys(PARTNER_GAME.jackpots).join(', ')}`);
				continue;
			}
			force.jackpot = arg;
		} else if (name === 'roll') {
			if (!ROLL_FORCE.test(arg ?? '') || extra !== undefined) {
				errors.push('roll:<stop> takes none, add or x2 … x5');
				continue;
			}
			(force.rolls ??= []).push(arg);
		} else if (FORCE_FLAGS.includes(name) && arg === undefined) force[name] = true;
		else errors.push(`unknown force "${token}"`);
	}
	if (force.bits) {
		const on = flagsOf(force.bits);
		if (on.powerFive && force.bits !== FORCE_FIVE_BITS)
			errors.push(`Force 5 is its own set, never mixed: enhancements:${FORCE_FIVE_BITS}`);
		if (!on.powerFive && !['expand', 'boost', 'multiply', 'respin'].some((b) => on[b]))
			errors.push('the bonus draws at least one enhancement');
		if (force.superBonus && force.bits !== FORCE_FIVE_BITS)
			errors.push(`superBonus is enhancements:${FORCE_FIVE_BITS}`);
		if (force.boostHit && !on.boost && !on.powerFive) errors.push('boostHit needs the boost bit');
		if (force.multiplyHit && !on.multiply && !on.powerFive)
			errors.push('multiplyHit needs the multiply bit');
	}
	if (force.baseCollect && Object.keys(force).some((k) => !BASE_COLLECT_FLAGS.includes(k)))
		errors.push('baseCollect pays a collect with no bonus; it takes only twoCollectors');
	const lineWin = Boolean(force.symbolWin) || force.winX !== undefined;
	if (lineWin && tokens.length > 1)
		errors.push('symbol:<PIC>:<n> and win:<x> are base-game line wins, alone');
	force.bonus = !force.baseCollect && !lineWin;
	return errors.length ? { errors } : { force };
}

export const flagsOf = (bits) =>
	Object.fromEntries(ENHANCEMENT_BITS.map((b, i) => [b, bits[i] === '1' ? 1 : 0]));
const bitsOf = (flags) => ENHANCEMENT_BITS.map((b) => (flags[b] ? '1' : '0')).join('');
/** The enhancements a collector roll replaces, and a bonus id with their bits off. */
const ROLLED_KINDS = new Set(['boost', 'multiply']);
const withoutRolled = (bits) =>
	bits === FORCE_FIVE_BITS ? bits : bitsOf({ ...flagsOf(bits), boost: 0, multiply: 0 });

// ---------- the engine: one seeded deal, no HTTP ----------

/**
 * @param {{ seed?: string, rand?: () => number, pacing?: typeof DEFAULT_PARTNER_PACING }} opts
 */
export function createPartnerCollectorEngine(opts = {}) {
	const pacing = { ...DEFAULT_PARTNER_PACING, ...(opts.pacing ?? {}) };
	/** OUR EXTENSION: the collector roll's stops; absent ⇒ the partner's game exactly. */
	const rollTable = pacing.collectorRoll?.outcomes?.some((o) => o.weight > 0)
		? pacing.collectorRoll
		: undefined;
	/** A Game Config's Boost and Multiply values, for the bonus and Force 5 alike; absent ⇒ the
	 *  pool's own. Only a table with something that can land counts. */
	const valuesOf = (entry) => {
		const table = pacing.enhancementValues?.[entry.kind];
		return table?.some((v) => v.weight > 0) ? table : entry.values;
	};
	let state = opts.seed ? hashStr(opts.seed) : Date.now() >>> 0;
	const rand =
		opts.rand ??
		(() => {
			// mulberry32: a plain LCG's low-quality runs dealt exactly one coin on every respin.
			state = (state + 0x6d2b79f5) >>> 0;
			let t = state;
			t = Math.imul(t ^ (t >>> 15), t | 1);
			t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
			return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
		});
	const pick = (items) => items[Math.floor(rand() * items.length)];
	const weighted = (items) => {
		const live = items.filter((i) => i.weight > 0);
		let r = rand() * live.reduce((s, i) => s + i.weight, 0);
		for (const item of live) if ((r -= item.weight) <= 0) return item;
		return live[live.length - 1];
	};
	const G = PARTNER_GAME;
	const { collectorReel, coinReels } = G;

	// ---- cells: { symbol: 'PIC3' | 'BLANK' } · { coin: n | 'MINI' } · { collector: cents } ----
	const drawCoin = () => {
		const cash = pacing.coins.cash.reduce((s, c) => s + c.weight, 0);
		const jp = pacing.coins.jackpots.reduce((s, c) => s + c.weight, 0);
		return rand() * (cash + jp) < jp
			? weighted(pacing.coins.jackpots).value
			: weighted(pacing.coins.cash).value;
	};
	const isJackpot = (coin) => typeof coin === 'string';
	const coinPay = (coin, base) => (isJackpot(coin) ? G.jackpots[coin] : coin) * base;
	const coinName = (coin) => `COIN_${coin}`;
	const cellName = (cell) =>
		'coin' in cell
			? coinName(cell.coin)
			: 'collector' in cell
				? cell.collector > 0
					? `COLLECT_${cell.collector}`
					: 'COLLECT'
				: cell.symbol;
	const windowOf = (board) => board.map((reel) => reel.map(cellName));
	const shows = (board, reel) => board[reel].some((c) => 'coin' in c || 'collector' in c);
	const blankRows = (board, reel, test) =>
		board[reel].map((c, row) => (test(c) ? row : -1)).filter((r) => r >= 0);

	const dealCell = (table) => {
		const { symbol } = weighted(table);
		if (symbol === 'COIN') return { coin: drawCoin() };
		if (symbol === 'COLLECT') return { collector: 0 };
		return { symbol };
	};
	const dealBoard = (stripsKey) => {
		const set = pacing.strips[stripsKey] ?? pacing.strips.basegame;
		const board = set.reels.map((table) => Array.from({ length: G.rows }, () => dealCell(table)));
		const g = set.guarantee;
		if (g && !board[g.reel].some((c) => 'collector' in c))
			board[g.reel][Math.floor(rand() * G.rows)] = { collector: 0 };
		return board;
	};
	/** The longest run of adjacent reels each showing a coin or a collector. */
	const runOf = (board) => {
		let best = [];
		let cur = [];
		for (let reel = 0; reel < board.length; reel++) {
			if (shows(board, reel)) cur.push(reel);
			else cur = [];
			if (cur.length > best.length) best = [...cur];
		}
		return best;
	};
	const placeCoin = (board, reel, test = (c) => !('coin' in c) && !('collector' in c)) => {
		const rows = blankRows(board, reel, test);
		if (rows.length) board[reel][pick(rows)] = { coin: drawCoin() };
	};
	const placeCollector = (board) => {
		const rows = blankRows(board, collectorReel, (c) => !('collector' in c));
		if (rows.length) board[collectorReel][pick(rows)] = { collector: 0 };
	};
	/** Force a trigger run onto a dealt board: a collector on reel 3 and a coin on each other reel of
	 *  a run of three. */
	const satisfyRun = (board) => {
		if (!board[collectorReel].some((c) => 'collector' in c)) placeCollector(board);
		const window = pick([
			[0, 1, 2],
			[1, 2, 3],
			[2, 3, 4],
		]);
		for (const reel of window) if (!shows(board, reel)) placeCoin(board, reel);
	};
	const collectorsOf = (board) =>
		board[collectorReel]
			.map((c, row) => ('collector' in c ? { reel: collectorReel, row, cell: c } : null))
			.filter(Boolean);
	const coinsOf = (board) =>
		board.flatMap((reel, r) =>
			reel.map((c, row) => ('coin' in c ? { reel: r, row, cell: c } : null)).filter(Boolean),
		);

	// The partner's Getting Hot reads a line `any` way (capture 2026-11-13): a run of 3+ of a symbol
	// pays wherever it sits along the line. A line pays its best run once.
	const evaluateLines = (board, betPerLine) => {
		const wins = [];
		G.paylines.forEach((line, p) => {
			const seq = line.map((row, reel) => board[reel][row]?.symbol);
			let best = null;
			for (let start = 0; start < seq.length;) {
				const what = seq[start];
				let end = start + 1;
				while (end < seq.length && seq[end] === what) end++;
				const mult = G.paytable[what]?.[end - start - 3];
				if (mult && (!best || mult > best.mult)) best = { what, occurs: end - start, mult };
				start = end;
			}
			if (!best) return;
			wins.push({
				what: best.what,
				occurs: best.occurs,
				pay: best.mult * betPerLine,
				mode: 'line',
				mpInfo: { mp: 1, replacements: 0 },
				mpBonusInfo: null,
				context: { paylineId: p, payline: line, direction: 'any' },
			});
		});
		return wins;
	};

	const jackpotsEvent = () => ({ event: 'jackpots', context: { ...G.jackpots } });
	/** The bonus's `spinStart.reels`: FILTERED display strips, all `BLANK` but one coin (a collector
	 *  on reel 3), as their real round sends them — not the strips the server deals from. */
	const BONUS_RANGES = [15, 15, 30, 15, 15];
	const bonusStrips = () =>
		BONUS_RANGES.map((length, reel) =>
			Array.from({ length }, (_, i) =>
				i === 14 ? (reel === collectorReel ? 'COLLECT' : 'COIN') : 'BLANK',
			),
		);
	/** The base game's `spinStart.reels`: long strips of their real lengths ([118, 124, 5, 115, 109]),
	 *  laid out from each reel's table. Display only: this mock deals from the weighted tables. */
	const BASE_RANGES = [118, 124, 5, 115, 109];
	const baseStrips = (stripsKey) => {
		const set = pacing.strips[stripsKey] ?? pacing.strips.basegame;
		return BASE_RANGES.map((length, reel) => {
			const table = set.reels[reel];
			const one = table.flatMap(({ symbol, weight }) =>
				Array.from({ length: Math.max(1, Math.round(weight)) }, () => symbol),
			);
			return Array.from({ length }, (_, i) => one[i % one.length]);
		});
	};
	const spinStartEvent = (bonus = false, stripsKey = 'basegame') => ({
		event: 'spinStart',
		context: {
			symbols: [...G.lineSymbols, 'COIN', 'COLLECT', 'BLANK'],
			reels: bonus ? bonusStrips() : baseStrips(stripsKey),
			symbolsPay: { line: [...G.lineSymbols] },
			wildSymbols: [],
			lineAlign: 'any',
			lineCoinciding: false,
			gameCost: G.gameCost,
			betOptions: [...G.betOptions],
			betOptionNames: [...G.betOptionNames],
			maxWinMp: [...G.maxWinMp],
			stops: [],
			ranges: bonus ? [...BONUS_RANGES] : [...BASE_RANGES],
		},
	});
	/** `enterBonus` / `playedBonusSpin` / `playedBonusSpins`, in the real round's shape. */
	const bonusState = (f, { entry = false } = {}) => {
		const trigger = { occurs: [f.occurs], from: f.from };
		return {
			prob: 1,
			additionalPrice: 0,
			triggers: 1,
			played: f.played,
			left: f.left,
			multiplier: {},
			bonusTriggers: { [f.bits]: 1 },
			bonusPlayed: entry
				? {}
				: {
						[f.bits]: {
							count: f.played,
							base: { count: 0, multiplierCount: 0 },
							states: {},
						},
					},
			spins:
				f.left > 0
					? [{ spins: f.left, bonus: f.bits, trigger, ...(entry ? {} : { state: 'main' }) }]
					: [],
			...(entry
				? { triggering: { bonus: f.bits, trigger } }
				: { playing: f.bits, state: 'main', trigger }),
		};
	};
	const bonusSymbols = (events, coins, base) => {
		for (const { reel, row, cell, original } of coins) {
			const from = original ?? cell.coin;
			events.push({
				event: 'bonusSymbol',
				context: {
					reel,
					row,
					symbol: coinName(from),
					win: isJackpot(from) ? from : coinPay(from, base),
				},
			});
		}
	};
	/**
	 * `bonusSymbol` per coin, the board, then `cellPayAmount` per coin (its final value). `dealt`: a
	 * surprise trigger's board as dealt (`playWindow`), before the coins in `added` were put on it;
	 * their `bonusSymbol` waits for the caller (after `surpriseTrigger`).
	 */
	const pushCoins = (events, board, coins, base, dealt = board, added = []) => {
		const late = new Set(added.map((c) => `${c.reel}:${c.row}`));
		bonusSymbols(
			events,
			coins.filter((c) => !late.has(`${c.reel}:${c.row}`)),
			base,
		);
		events.push({ event: 'playWindow', context: windowOf(dealt) });
		return () => {
			for (const { reel, row, cell, original } of coins) {
				const from = original ?? cell.coin;
				events.push({
					event: 'cellPayAmount',
					context: {
						reel,
						row,
						original: from,
						value: cell.coin,
						pay: coinPay(cell.coin, base),
					},
				});
			}
		};
	};
	/** Every collector in view takes the full value of every coin. Returns what they paid. */
	const collectAll = (events, collectors, coins, base, timesOf = () => 1) => {
		const gathered = (times) =>
			coins.reduce(
				(s, c) => s + coinPay(c.cell.coin, base) * (isJackpot(c.cell.coin) ? 1 : times),
				0,
			);
		if (!gathered(1) || !collectors.length) return 0;
		let paid = 0;
		// `collect.pay` is the collector's NEW total (their real round: 80, then 80 + 40 = 120).
		for (const { reel, row, cell } of collectors) {
			const got = gathered(timesOf(reel, row));
			cell.collector += got;
			paid += got;
			events.push({ event: 'collect', context: { reel, row, pay: cell.collector } });
		}
		return paid;
	};

	/** The enhancement set: forced bits, else the draw. Force 5 is its own set. */
	const drawBits = (superBonus, force) => {
		if (force?.bits) return rollTable ? withoutRolled(force.bits) : force.bits;
		if (superBonus) return FORCE_FIVE_BITS;
		const pool = pacing.enhancements.pool.filter((e) => !rollTable || !ROLLED_KINDS.has(e.kind));
		const kinds = new Set();
		const draw = pacing.enhancements.draw;
		const count =
			draw.type === 'all' ? pool.length : Math.min(pool.length, weighted(draw.counts).value);
		while (kinds.size < count) {
			kinds.add(weighted(pool.filter((e) => !kinds.has(e.kind))).kind);
		}
		if (force?.boostHit && !rollTable) kinds.add('boost');
		if (force?.multiplyHit && !rollTable) kinds.add('multiply');
		return bitsOf(
			Object.fromEntries(
				ENHANCEMENT_BITS.map((b) => [b, b !== 'powerFive' && kinds.has(BIT_KIND[b])]),
			),
		);
	};
	const enhancementOf = (pool, kind) => pool.find((e) => e.kind === kind);

	/**
	 * OUR EXTENSION: what the collector roll stops on for each collector held as a respin starts, in
	 * board order. A forced stop (first respin) is taken as named; a drawn multiplier with no cash
	 * coin to multiply is a blank.
	 */
	const rollCollectors = (f, force, cash) => {
		const forced = f.played === 0 ? force?.rolls : undefined;
		return [...f.collectors]
			.sort((a, b) => a.reel - b.reel || a.row - b.row)
			.map(({ reel, row }, i) => {
				const token = forced?.[Math.min(i, forced.length - 1)];
				const drawn = token ? forcedRoll(token) : weighted(rollTable.outcomes);
				const dud = drawn.kind === 'multiply' && !cash.length;
				return { reel, row, ...(dud ? { kind: 'none' } : drawn) };
			});
	};
	const forcedRoll = (token) => {
		if (token === 'none') return { kind: 'none' };
		if (token === 'add')
			return (
				rollTable.outcomes.find((o) => o.kind === 'add' && o.weight > 0) ?? {
					kind: 'add',
					value: 1,
				}
			);
		return { kind: 'multiply', factor: Number(token.slice(1)) };
	};

	/**
	 * The base spin of a round (`round`: betPerLine, base, option, stripsKey, isBuy, force, win). Adds
	 * what it pays to `round.win`; starts `round.feature` on a trigger.
	 */
	/** A forced line win: every coin, collector and blank becomes a picture, then the win is drawn —
	 *  the run on the middle line, or the smallest board paying at least x × the stake. */
	const forceLineWin = (board, force) => {
		const symbols = G.lineSymbols;
		const set = (strings) =>
			strings.forEach((reel, r) => reel.forEach((symbol, row) => (board[r][row] = { symbol })));
		const plain = board.map((reel) =>
			reel.map((c) => (c.symbol && c.symbol !== 'BLANK' ? c.symbol : pick(symbols))),
		);
		if (force.symbolWin) {
			const { symbol, count } = force.symbolWin;
			const others = symbols.filter((n) => n !== symbol);
			let next = 0;
			const cleared = plain.map((reel) =>
				reel.map((n) => (n === symbol ? others[next++ % others.length] : n)),
			);
			G.paylines[0].forEach((row, reel) => {
				if (reel < count) cleared[reel][row] = symbol;
			});
			return set(cleared);
		}
		set(
			boardPayingAtLeast(plain, {
				symbols,
				filler: symbols[symbols.length - 1],
				target: force.winX,
				multipleOf: (strings) =>
					evaluateLines(
						strings.map((reel) => reel.map((symbol) => ({ symbol }))),
						1,
					).reduce((sum, win) => sum + win.pay, 0) / G.gameCost,
			}),
		);
	};

	const playBase = (events, round) => {
		const force = round.force;
		const board = dealBoard(round.stripsKey);
		if (force?.symbolWin || force?.winX !== undefined) forceLineWin(board, force);
		if (force?.baseCollect) {
			for (let reel = 0; reel < G.reels; reel++)
				for (let row = 0; row < G.rows; row++)
					if ('coin' in board[reel][row] || 'collector' in board[reel][row])
						board[reel][row] = { symbol: 'BLANK' };
			board[collectorReel][Math.floor(rand() * G.rows)] = { collector: 0 };
			placeCoin(board, pick([0, 4]));
		}
		const wantsForce5 = Boolean(force?.superBonus || force?.bits === FORCE_FIVE_BITS);
		if ((force?.surprise || wantsForce5) && !round.isBuy) {
			// Their real round: nothing on the dealt board, everything added after it.
			for (let reel = 0; reel < G.reels; reel++)
				for (let row = 0; row < G.rows; row++)
					if (!('symbol' in board[reel][row]) || board[reel][row].symbol === 'BLANK')
						board[reel][row] = { symbol: pick(G.lineSymbols) };
		} else if (round.isBuy || force?.bonus) satisfyRun(board);
		if (force?.jackpot) {
			const run = runOf(board);
			const coins = coinsOf(board);
			const at = coins.find((c) => run.includes(c.reel)) ?? coins[0];
			board[at.reel][at.row] = { coin: force.jackpot };
		}
		if (force?.twoCollectors && collectorsOf(board).length < 2) placeCollector(board);
		const dealtTrigger = !force?.baseCollect && runOf(board).length >= pacing.trigger.run.min;
		const surprise =
			!dealtTrigger &&
			!force?.baseCollect &&
			!round.isBuy &&
			Boolean(force?.surprise || wantsForce5 || (!force && rand() < pacing.surprise.rate));
		// Force 5 comes only through a surprise trigger (their real Force 5 round, `state` 4).
		const superBonus =
			surprise && (wantsForce5 || (!force && rand() < pacing.surprise.superBonusShare));
		const dealt = board.map((reel) => [...reel]);
		// The lines pay on the board as dealt, before a surprise trigger tops it up.
		const wins = evaluateLines(dealt, round.betPerLine);
		if (surprise) {
			// A collector on reel 3, a coin on each other reel of a run of three, and maybe one more:
			// always at least one coin, as in their round.
			satisfyRun(board);
			const coinAdded = () =>
				board.some((reel, r) => reel.some((c, row) => 'coin' in c && c !== dealt[r][row]));
			if (!coinAdded() || rand() < 0.5) placeCoin(board, pick(coinReels), (c) => 'symbol' in c);
		}
		const added = surprise
			? board.flatMap((reel, r) =>
					reel.flatMap((cell, row) => (cell !== dealt[r][row] ? [{ reel: r, row, cell }] : [])),
				)
			: [];
		const addedCoins = added.filter((c) => 'coin' in c.cell);
		const triggered = dealtTrigger || surprise;
		const run = runOf(board);

		const bits = triggered ? drawBits(superBonus, force) : undefined;

		events.push(jackpotsEvent(), spinStartEvent(false, round.stripsKey));
		const coins = coinsOf(board);
		const flushBasePays = pushCoins(events, board, coins, round.base, dealt, addedCoins);
		for (const win of wins) {
			events.push({ event: 'spinWin', context: win });
			round.win += win.pay;
		}
		if (surprise) {
			events.push({ event: 'surpriseTrigger', context: { state: parseInt(bits, 2) } });
			// A collector it adds has no `bonusSymbol`: it shows only through its `collect`.
			bonusSymbols(events, addedCoins, round.base);
		}
		flushBasePays();
		const collectors = collectorsOf(board);
		const paid = collectAll(events, collectors, coins, round.base);
		if (paid) {
			round.win += paid;
			events.push({
				event: 'bonusWin',
				context: {
					bonus: triggered ? 'initialspin' : 'winWithoutTrigger',
					pay: paid,
					isSpinWin: false,
				},
			});
			events.push({ event: 'collectWindow', context: windowOf(board) });
		}
		// The board after everything the spin did: the collectors carry their totals, the coins stay.
		const played = windowOf(board);
		if (!triggered) {
			events.push({ event: 'playedSpin', context: played });
			return;
		}
		const flags = flagsOf(bits);
		const pool = (superBonus ? pacing.superBonus.enhancements : pacing.enhancements).pool;
		const rows =
			G.rows + (flags.expand || superBonus ? (enhancementOf(pool, 'extraRow')?.rows ?? 1) : 0);
		const start =
			flags.respin || superBonus
				? (enhancementOf(pool, 'extraRespins')?.start ?? pacing.respins.start + 1)
				: pacing.respins.start;
		events.push({ event: 'boostsAwarded', context: { ...flags } });
		// Their Force 5 round sends `occurs` 5; a run's is its length. `from` is "" in every real round.
		const occurs = superBonus ? 5 : run.length;
		const from = '';
		events.push({
			event: 'spinTrigger',
			context: {
				spins: [{ prob: 1, spins: start }],
				occurs,
				bonus: bits,
				trigger: { occurs: [3, 4, 5], from },
			},
		});
		events.push({ event: 'playedSpin', context: played });
		// Only the collectors stay, each with what it gathered in this spin. The bonus board numbers
		// the rows Expand (or Force 5) opens FIRST: their real round's collector at row 0 of the
		// 3-row board is at row 1 of the 4-row one.
		const opened = rows - G.rows;
		const keep = collectors.map(({ reel, row, cell }) => ({
			reel,
			row: row + opened,
			total: cell.collector,
		}));
		round.feature = {
			occurs,
			from,
			bits,
			flags,
			superBonus,
			pool,
			rows,
			start,
			left: start,
			played: 0,
			collectors: keep,
			ended: false,
		};
		events.push({ event: 'enterBonus', context: bonusState(round.feature, { entry: true }) });
	};

	/** One respin of the open feature. */
	const playRespin = (events, round) => {
		const f = round.feature;
		const force = round.force;
		const base = round.base;
		const board = Array.from({ length: G.reels }, () =>
			Array.from({ length: f.rows }, () => ({ symbol: 'BLANK' })),
		);
		for (const c of f.collectors) board[c.reel][c.row] = { collector: c.total };
		const landed = [];
		const empty = (reels) =>
			reels.flatMap((reel) =>
				blankRows(board, reel, (c) => 'symbol' in c).map((row) => ({ reel, row })),
			);
		if (rand() < pacing.respins.landRate) {
			const n = weighted(pacing.respins.count).value;
			for (let i = 0; i < n; i++) {
				const asCollector = rand() < pacing.respins.collectorShare;
				const free = empty(asCollector ? [collectorReel] : coinReels);
				if (!free.length) continue;
				const at = pick(free);
				board[at.reel][at.row] = asCollector ? { collector: 0 } : { coin: drawCoin() };
				landed.push(at);
			}
		}
		const wantsCash =
			(force?.boostHit || force?.multiplyHit || force?.rolls?.some((t) => t.startsWith('x'))) &&
			f.played === 0;
		if (wantsCash && !coinsOf(board).some((c) => !isJackpot(c.cell.coin))) {
			const at = pick(empty(coinReels));
			board[at.reel][at.row] = { coin: pick(pacing.coins.cash).value };
			landed.push(at);
		}
		const coins = coinsOf(board).map((c) => ({ ...c, original: c.cell.coin }));
		const cash = coins.filter((c) => !isJackpot(c.cell.coin));
		events.push(jackpotsEvent(), spinStartEvent(true));
		events.push({ event: 'boostsEnabled', context: { ...f.flags } });
		const flushPays = pushCoins(events, board, coins, base);

		const hits = [];
		const roll = (kind, forced) => {
			const e = enhancementOf(f.pool, kind);
			const hit = cash.length > 0 && (forced || rand() < e.hitRate);
			if (!hit) return null;
			return { coin: pick(cash), value: weighted(valuesOf(e)).value };
		};
		// Force 5 rolls Boost and Multiply every respin; its bonus id carries only `powerFive`.
		if (!rollTable && (f.flags.boost || f.superBonus)) {
			const hit = roll('boost', force?.boostHit);
			if (hit) {
				const startingPay = coinPay(hit.coin.cell.coin, base);
				hit.coin.cell.coin += hit.value;
				hits.push({
					event: 'boost',
					context: [
						{ reel: hit.coin.reel, row: hit.coin.row, startingPay, boost: hit.value * base },
					],
				});
			} else hits.push({ event: 'boost', context: { boost: 'X' } });
		}
		if (!rollTable && (f.flags.multiply || f.superBonus)) {
			const hit = roll('multiply', force?.multiplyHit);
			if (hit) {
				const startingPay = coinPay(hit.coin.cell.coin, base);
				hit.coin.cell.coin *= hit.value;
				hits.push({
					event: 'multiplier',
					context: [{ reel: hit.coin.reel, row: hit.coin.row, startingPay, multiplier: hit.value }],
				});
			} else hits.push({ event: 'multiplier', context: { multiplier: 'X' } });
		}
		flushPays();
		events.push(...hits);

		const rolls = rollTable ? rollCollectors(f, force, cash) : [];
		let added = 0;
		if (rolls.length) {
			events.push({
				event: 'collectorRoll',
				context: rolls.map(({ reel, row, kind, value, factor }) => {
					if (kind === 'add') {
						const cell = board[reel][row];
						const startingPay = cell.collector;
						cell.collector += value * base;
						added += value * base;
						return { reel, row, kind, startingPay, add: value * base };
					}
					return kind === 'multiply'
						? { reel, row, kind, multiplier: factor }
						: { reel, row, kind };
				}),
			});
		}
		const timesOf = (reel, row) =>
			rolls.find((r) => r.reel === reel && r.row === row && r.kind === 'multiply')?.factor ?? 1;

		const collectors = collectorsOf(board);
		const paid = added + collectAll(events, collectors, coins, base, timesOf);
		if (paid) {
			round.win += paid;
			events.push({ event: 'bonusWin', context: { bonus: f.bits, pay: paid, isSpinWin: false } });
			// The collected coins STAY on this respin's collectWindow and playedSpin, beside each
			// COLLECT_<total>; the next respin deals them away (only the collectors carry over).
			events.push({ event: 'collectWindow', context: windowOf(board) });
		}
		f.collectors = collectorsOf(board).map(({ reel, row, cell }) => ({
			reel,
			row,
			total: cell.collector,
		}));

		f.left -= 1;
		if (landed.length) {
			events.push({ event: 'retrigger', context: { games: f.start - f.left } });
			f.left = f.start;
		}
		f.played += 1;
		// A respin where nothing lands sends only playWindow, playedSpin and playedBonusSpin.
		events.push({ event: 'playedSpin', context: windowOf(board) });
		events.push({ event: 'playedBonusSpin', context: bonusState(f) });
		if (f.left === 0) {
			f.ended = true;
			events.push({ event: 'playedBonusSpins', context: bonusState(f) });
			events.push({ event: 'gameEnd', context: { win: round.win } });
		}
	};

	const configEvents = () => [
		jackpotsEvent(),
		{
			event: 'config',
			context: {
				symbols: [...G.lineSymbols, 'COIN', 'COLLECT', 'BLANK'],
				symbolsPay: { line: [...G.lineSymbols] },
				wildSymbols: [],
				lineAlign: 'any',
				lineCoinciding: false,
				gameCost: G.gameCost,
				betOptions: [...G.betOptions],
				betOptionNames: [...G.betOptionNames],
				maxWinMp: [...G.maxWinMp],
				window: { reels: G.reels, rows: G.rows },
				availablePayLines: G.paylines.map((l) => [...l]),
				paytable: Object.entries(G.paytable).map(([of, pay]) => ({
					on: { occurs: [3, 4, 5], of, mode: 'line' },
					pay: [...pay],
				})),
			},
		},
	];

	return { pacing, playBase, playRespin, configEvents, dealsRoll: Boolean(rollTable) };
}

/** An env table: unset or `0` → none, `1` → `fallback`, else its JSON. */
const envTable = (label, name, fallback, shape) => {
	const raw = process.env[name];
	if (!raw || raw === '0') return undefined;
	if (raw === '1') return fallback;
	try {
		return JSON.parse(raw);
	} catch {
		throw new Error(`[${label}] ${name} takes 1 or a JSON ${shape} table`);
	}
};

/** `COLLECTOR_ROLL` and `ENHANCEMENT_VALUES` → the pacing they set, or `undefined` with neither. */
const envPacing = (label) => {
	const collectorRoll = envTable(
		label,
		'COLLECTOR_ROLL',
		DEFAULT_COLLECTOR_ROLL,
		'{outcomes: […]}',
	);
	const enhancementValues = envTable(
		label,
		'ENHANCEMENT_VALUES',
		DEFAULT_ENHANCEMENT_VALUES,
		'{boost: […], multiply: […]}',
	);
	return collectorRoll || enhancementValues
		? {
				...(collectorRoll ? { collectorRoll } : {}),
				...(enhancementValues ? { enhancementValues } : {}),
			}
		: undefined;
};

export function hashStr(s) {
	let h = 2166136261 >>> 0;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 16777619) >>> 0;
	}
	return h;
}

// ---------- HTTP plumbing ----------

const corsHeaders = (req) =>
	req.headers.origin
		? {
				'Access-Control-Allow-Origin': req.headers.origin,
				'Access-Control-Allow-Credentials': 'true',
				'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
				'Access-Control-Allow-Headers': 'Content-Type',
				Vary: 'Origin',
			}
		: {
				'Access-Control-Allow-Origin': '*',
				'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
				'Access-Control-Allow-Headers': 'Content-Type',
			};
const sendJson = (req, res, status, body) => {
	const text = JSON.stringify(body);
	res.writeHead(status, {
		'Content-Type': 'application/json',
		...corsHeaders(req),
		'Content-Length': Buffer.byteLength(text),
	});
	res.end(text);
};
const readBody = (req) =>
	new Promise((resolve, reject) => {
		const chunks = [];
		req.on('data', (c) => chunks.push(c));
		req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
		req.on('error', reject);
	});
const pathEndsWith = (pathname, route) => {
	const p = pathname.replace(/\/+$/, '') || '/';
	return p === route || p.endsWith(route);
};

/**
 * @param {{ label?: string, seed?: string, quiet?: boolean, allowForce?: boolean,
 *   startBalance?: number, force?: string, disabledOptions?: number[],
 *   pacing?: typeof DEFAULT_PARTNER_PACING }} opts
 */
export function createMockRgs(opts = {}) {
	const label = opts.label ?? 'mock-hnw-partner';
	const allowForce = opts.allowForce !== false;
	const quiet = opts.quiet === true;
	/** Cents, as the partner's wallet. */
	const startBalance = Number(opts.startBalance ?? process.env.START_BALANCE ?? 1_000_000);
	const seed = opts.seed ?? process.env.SEED;
	const engine = createPartnerCollectorEngine({
		seed,
		pacing: opts.pacing ?? envPacing(label),
	});
	/** A `roll:<stop>` force is refused where no collector roll is dealt, never ignored. */
	const parseForce = (spec) => {
		const parsed = parsePartnerForce(spec);
		return parsed.force?.rolls && !engine.dealsRoll
			? { errors: ['roll:<stop> needs a collector roll (Game Config, or COLLECTOR_ROLL=1)'] }
			: parsed;
	};
	const disabled = new Set(
		(opts.disabledOptions ?? String(process.env.DISABLED_OPTIONS ?? '').split(','))
			.map((n) => String(n).trim())
			.filter(Boolean)
			.map(Number),
	);
	const defaultForce = (() => {
		const spec = opts.force ?? process.env.FORCE;
		if (!spec) return null;
		const parsed = parseForce(spec);
		if (parsed.errors) throw new Error(`[${label}] FORCE: ${parsed.errors.join('; ')}`);
		return parsed.force;
	})();
	let roundCounter = 0;
	const roundId = () => {
		roundCounter += 1;
		return seed
			? `G${hashStr(`${seed}:${roundCounter}`).toString(36)}`
			: `G${Math.random().toString(36).slice(2, 14)}`;
	};

	const sessions = new Map();
	const settled = new Map();
	const getSession = (sid) => {
		if (!sessions.has(sid))
			sessions.set(sid, { balance: startBalance, round: null, configSent: false });
		return sessions.get(sid);
	};
	const platformOf = (session, round) => ({
		balance: session.balance,
		...(round
			? { gameRound: round.closed ? { id: round.id } : { id: round.id, updating: true } }
			: {}),
	});

	const handleEngine = async (req, res, url) => {
		const sid = url.searchParams.get('sid');
		const seq = Number(url.searchParams.get('seq') ?? 0);
		const gid = url.searchParams.get('gid');
		if (!sid)
			return sendJson(req, res, 400, { error: { code: 'ERR_VAL', message: 'missing sid' } });
		const session = getSession(sid);
		let actions;
		try {
			const text = await readBody(req);
			actions = text ? JSON.parse(text) : [];
		} catch {
			return sendJson(req, res, 400, {
				error: { code: 'ERR_VAL', message: 'body must be JSON array' },
			});
		}
		if (!Array.isArray(actions))
			return sendJson(req, res, 400, {
				error: { code: 'ERR_VAL', message: 'body must be an array' },
			});
		if (!quiet)
			console.log(
				`[${label}] sid=${sid} seq=${seq} gid=${gid ?? '-'} actions=${JSON.stringify(actions.map((a) => a?.action))}`,
			);
		if (!actions.length)
			return sendJson(req, res, 200, { events: [], platform: platformOf(session, session.round) });

		// A batch is atomic: a refusal anywhere stores, charges and consumes nothing.
		const saved = structuredClone({
			balance: session.balance,
			round: session.round,
			force: session.force,
			configSent: session.configSent,
		});
		const fail = (error, errorCode = 110) => {
			Object.assign(session, saved);
			return sendJson(req, res, 200, {
				result: 0,
				error,
				errorCode,
				platform: { balance: session.balance },
			});
		};
		const events = [];
		let round = session.round;
		let position = seq;
		for (const a of actions) {
			if (a?.action === 'config') {
				session.configSent = true;
				const [jackpots, config] = engine.configEvents();
				if (round && !round.closed) {
					config.actions = round.stored.map((s) => s.action);
					config.resume = true;
				}
				events.push(jackpots, config);
				continue;
			}
			const target = !gid ? undefined : round?.id === gid ? round : settled.get(`${sid}:${gid}`);
			const stored = target?.stored[position];
			if (stored) {
				if (stored.action.action !== a.action)
					return fail(
						`replay mismatch at ${position}: stored ${stored.action.action}, got ${a.action}`,
					);
				events.push(...stored.events);
				position += 1;
				continue;
			}
			const next = a.action === 'bet' ? 0 : (round?.stored.length ?? 0);
			if (position !== next) return fail(`seq ${position} is not the next position (${next})`);
			if (a.action !== 'bet' && round && gid !== round.id && round.stored.length > 1)
				return fail(`${a.action} under gid ${gid ?? '-'}, but the open round is ${round.id}`);
			const from = events.length;
			switch (a.action) {
				case 'bet': {
					if (!session.configSent)
						return fail('error executing requested actions: unexpected action: bet');
					if (round && !round.closed)
						return fail(
							'error executing requested actions: unexpected action: bet (was expecting: collect)',
						);
					const ctx = Array.isArray(a.context) ? a.context : [0, 1];
					const option = Number(ctx[0]);
					const betPerLine = Number(ctx[1]);
					const G = PARTNER_GAME;
					if (
						!Number.isInteger(option) ||
						option < 0 ||
						option >= G.betOptions.length ||
						disabled.has(option) ||
						!Number.isInteger(betPerLine) ||
						betPerLine <= 0
					)
						return fail('unexpected args for action bet');
					const total = G.betOptions[option] * betPerLine;
					if (session.balance < total) return fail('insufficient balance', 200);
					session.balance -= total;
					const name = G.betOptionNames[option];
					round = {
						id: roundId(),
						option,
						betPerLine,
						total,
						base: G.gameCost * betPerLine,
						stripsKey: engine.pacing.betModeStrips[name] ?? 'basegame',
						isBuy: name === 'goldStrike',
						win: 0,
						feature: null,
						played: false,
						closed: false,
						stored: [],
					};
					events.push({
						event: 'bet',
						context: { total, betPerLine, paylines: G.paylines.map((l) => [...l]) },
					});
					events.push({ event: 'gameStart', context: { totalBet: total, betPerLine } });
					break;
				}
				case 'play': {
					if (!round || round.closed)
						return fail('error executing requested actions: unexpected action: play');
					if (round.feature) {
						if (round.feature.ended)
							return fail(
								'error executing requested actions: unexpected action: play (was expecting: collect)',
							);
						engine.playRespin(events, round);
						break;
					}
					if (round.played)
						return fail(
							'error executing requested actions: unexpected action: play (was expecting: collect)',
						);
					const context = a.context;
					if (typeof context === 'string' && context.startsWith('force:')) {
						if (!allowForce) return fail('forcing is off on this mock', 101);
						const parsed = parseForce(context.slice('force:'.length));
						if (parsed.errors) return fail(`force: ${parsed.errors.join('; ')}`, 101);
						round.force = parsed.force;
					} else if (session.force) {
						round.force = session.force;
						session.force = null;
					} else if (defaultForce) round.force = defaultForce;
					if (round.isBuy && round.force?.baseCollect)
						return fail('force: baseCollect cannot ride a bought bonus', 101);
					round.played = true;
					engine.playBase(events, round);
					if (!round.feature) {
						events.push({ event: 'gameEnd', context: { win: round.win } });
						// A losing round closes in its own batch; anything that paid waits for `collect`.
						if (round.win === 0) {
							round.closed = true;
							events.push({ event: 'gameRoundOver', context: { win: 0 } });
						}
					}
					break;
				}
				case 'collect': {
					if (
						!round ||
						round.closed ||
						round.id !== gid ||
						!round.played ||
						(round.feature && !round.feature.ended)
					)
						return fail('error executing requested actions: unexpected action: collect');
					session.balance += round.win;
					round.closed = true;
					events.push({ event: 'gameRoundOver', context: { win: round.win } });
					break;
				}
				default:
					return fail(`error executing requested actions: unknown action: ${a?.action}`);
			}
			round.stored[position] = { action: a, events: events.slice(from) };
			position += 1;
		}
		if (round?.closed) {
			settled.set(`${sid}:${round.id}`, round);
			if (settled.size > 500) settled.delete(settled.keys().next().value);
		}
		session.round = round && !round.closed ? round : null;
		return sendJson(req, res, 200, { events, platform: platformOf(session, round) });
	};

	/** `…/force?sid=&beat=<tokens>` — held for that session's next round (`beat=` clears it). */
	const handleForce = (req, res, url) => {
		const sid = url.searchParams.get('sid');
		if (!sid) return sendJson(req, res, 400, { error: 'missing sid' });
		if (!allowForce)
			return sendJson(req, res, 403, { ok: false, errors: ['forcing is off on this mock'] });
		const spec = url.searchParams.get('beat') ?? '';
		const session = getSession(sid);
		if (!spec) {
			session.force = null;
			return sendJson(req, res, 200, { ok: true, sid, force: null });
		}
		const parsed = parseForce(spec);
		if (parsed.errors) return sendJson(req, res, 400, { ok: false, errors: parsed.errors });
		session.force = parsed.force;
		session.forceSpec = spec;
		return sendJson(req, res, 200, { ok: true, sid, force: parsed.force });
	};

	/** Every force this wire deals, for the in-game debug window (`scripts/mock-force.mjs`). */
	const forceMenu = () =>
		[
			['Bonus', 'trigger', 'Hold and Win'],
			['Bonus', 'superBonus', 'Super bonus'],
			['Bonus', 'surprise', 'Surprise'],
			['Bonus', 'baseCollect', 'Base-game collect'],
			['Bonus', 'baseCollect,twoCollectors', 'Base-game collect, both collectors'],
			['Specials', 'enhancements:10000', 'Expand'],
			['Specials', 'enhancements:01000,boostHit', 'Boost hits'],
			['Specials', 'enhancements:00010,multiplyHit', 'Multiply hits'],
			['Specials', 'enhancements:00001', 'Extra respins'],
			['Specials', 'twoCollectors', 'Two collectors'],
			['Specials', `enhancements:${FORCE_FIVE_BITS}`, 'Force 5'],
			...(engine.dealsRoll
				? [
						['Specials', 'roll:add', 'Collector roll: add'],
						['Specials', 'roll:x2', 'Collector roll: ×2'],
						['Specials', 'roll:x5', 'Collector roll: ×5'],
						['Specials', 'roll:none', 'Collector roll: blank'],
						['Specials', 'twoCollectors,roll:add,roll:x5', 'Collector roll: two collectors'],
					]
				: []),
			...Object.keys(PARTNER_GAME.jackpots).map((t) => [
				'Jackpots',
				`jackpot:${t}`,
				`Jackpot ${t}`,
			]),
			...symbolWinEntries(
				Object.entries(PARTNER_GAME.paytable).map(([symbol, pays]) => [
					symbol,
					{ 3: pays[0], 4: pays[1], 5: pays[2] },
				]),
				PARTNER_GAME.reels,
			).map((e) => [e.group, e.spec, e.label, e.symbol]),
			...winEntries().map((e) => [e.group, e.spec, e.label]),
		]
			.filter(([, spec]) => !parseForce(spec).errors)
			.map(([group, spec, label, symbol]) => ({
				spec,
				label,
				group,
				...(symbol ? { symbol } : {}),
			}));

	const handle = async (req, res, url) => {
		if (req.method === 'OPTIONS') {
			res.writeHead(204, { ...corsHeaders(req), 'Access-Control-Max-Age': '86400' });
			return res.end();
		}
		if (req.method === 'GET' && pathEndsWith(url.pathname, '/healthz'))
			return sendJson(req, res, 200, {
				ok: true,
				sessions: sessions.size,
				protocol: 'holdAndWinPartner',
			});
		if (req.method === 'GET' && pathEndsWith(url.pathname, '/forces')) {
			const sid = url.searchParams.get('sid');
			if (!sid) return sendJson(req, res, 400, { error: 'missing sid' });
			const session = getSession(sid);
			return sendJson(req, res, 200, {
				ok: true,
				allowed: allowForce,
				menu: allowForce ? forceMenu() : [],
				held: allowForce && session.force ? (session.forceSpec ?? null) : null,
			});
		}
		if (req.method === 'GET' && pathEndsWith(url.pathname, '/state')) {
			const sid = url.searchParams.get('sid');
			if (!sid) return sendJson(req, res, 400, { error: 'missing sid' });
			const { round, ...session } = getSession(sid);
			return sendJson(req, res, 200, {
				...session,
				round: round && { id: round.id, stored: round.stored.length, feature: round.feature },
			});
		}
		if ((req.method === 'POST' || req.method === 'GET') && pathEndsWith(url.pathname, '/force'))
			return handleForce(req, res, url);
		if (req.method === 'POST' && pathEndsWith(url.pathname, '/rgs/engine')) {
			try {
				return await handleEngine(req, res, url);
			} catch (err) {
				console.error(`[${label}] handler error:`, err);
				return sendJson(req, res, 500, { error: { code: 'ERR_UE', message: String(err) } });
			}
		}
		return sendJson(req, res, 404, { error: 'not found' });
	};

	return { handle, sessions, startBalance, seed, parseForce };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	const PORT = Number(process.env.PORT ?? 7798);
	const mock = createMockRgs({ label: 'mock-hnw-partner' });
	createServer((req, res) =>
		mock.handle(req, res, new URL(req.url, `http://${req.headers.host}`)),
	).listen(PORT, () => {
		console.log(
			`[mock-hnw-partner] partner collector-respin wire on http://localhost:${PORT}/rgs/engine  balance=${mock.startBalance}¢ seed=${mock.seed ?? '(time)'}`,
		);
		console.log(
			`[mock-hnw-partner] force a beat: curl "http://localhost:${PORT}/force?sid=<sid>&beat=enhancements:11010,twoCollectors"`,
		);
	});
}
