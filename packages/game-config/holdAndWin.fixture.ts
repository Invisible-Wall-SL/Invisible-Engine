/**
 * Offline fixture for the Hold and Win block and its three presets (`docs/design/hold-and-win.md`).
 *   pnpm check:all --only holdAndWin.fixture
 *
 * Pins three things: every preset normalizes to a fixed point with NO blocking issue (a preset that
 * saves and comes back changed, or that the bake refuses, would seed every new project broken); a
 * config without the block is untouched (parity for every other kind); and the validator names each
 * impossible config instead of letting the mock try to generate a round from it.
 */

import { normalizeGameConfigDoc } from './src/normalize.ts';
import { gameConfigErrors, validateGameConfigDoc } from './src/validate.ts';
import {
	HOLD_AND_WIN_ENHANCEMENTS_TEMPLATE,
	HOLD_AND_WIN_PRESETS,
	HOLD_AND_WIN_PRESET_IDS,
	HOLD_AND_WIN_TEST_FIXTURES,
} from './src/holdAndWinPresets.ts';
import {
	ADD_ROWS_AT,
	MAX_OPEN_STAGGER_MS,
	ROW_OPEN_STYLES,
	addedRowSeat,
	enhancementStops,
	configuredSpecials,
	holdAndWinServerRules,
	jackpotLadder,
	respinBoardMaxRows,
	symbolsWithRole,
} from './src/holdAndWin.ts';
import { holdAndWinMockInputs } from './src/holdAndWinMock.ts';
import {
	inPlayStripKeys,
	potsOverlayOf,
	primaryHoldAndWin,
	respinStripKeys,
} from './src/bonusGames.ts';
import type { GameConfigDoc, LegacyBonusKeys, RawGameConfig } from './src/types.ts';

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown): void => {
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) {
		console.log(`  ok  ${label}`);
		return;
	}
	failures += 1;
	console.log(`FAIL  ${label}\n        expected ${e}\n        actual   ${a}`);
};

const normalize = (raw: unknown): GameConfigDoc => {
	const doc = normalizeGameConfigDoc(raw);
	if (!doc) throw new Error('config did not normalize');
	return doc;
};

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

type LegacyDoc = GameConfigDoc & LegacyBonusKeys;

/** The doc with its legacy views as the legacy keys, which normalize applies over the split form:
 *  an edit to them is the edit a legacy-shaped writer makes. */
const mirrored = (doc: GameConfigDoc): LegacyDoc => {
	const out: LegacyDoc = clone(doc);
	const holdAndWin = primaryHoldAndWin(doc);
	const potsOverlay = potsOverlayOf(doc);
	if (holdAndWin) out.holdAndWin = holdAndWin;
	if (potsOverlay) out.potsOverlay = potsOverlay;
	return out;
};

console.log('\npresets — normalize fixed point, no errors, block survives intact');
for (const id of HOLD_AND_WIN_PRESET_IDS) {
	const raw = HOLD_AND_WIN_PRESETS[id];
	const doc = normalize(raw);
	check(`${id}: re-normalizing is a fixed point`, normalize(clone(doc)), doc);
	check(
		`${id}: no legacy key is stored`,
		['holdAndWin', 'potsOverlay'].filter((k) => k in doc),
		[],
	);
	check(`${id}: the block round-trips unchanged`, primaryHoldAndWin(doc), raw.holdAndWin);
	check(`${id}: no blocking issues`, gameConfigErrors(doc), []);
	check(`${id}: no warnings either`, validateGameConfigDoc(doc), []);
}

const pots = normalize(HOLD_AND_WIN_PRESETS.pots);
const classic = normalize(HOLD_AND_WIN_PRESETS.classic);
const collector = normalize(HOLD_AND_WIN_PRESETS.collector);
check(
	'pots: decimals survive',
	primaryHoldAndWin(pots)
		?.coins.slice(0, 4)
		.map((c) => c.kind === 'cash' && c.value),
	[1, 1.5, 2, 2.5],
);
check('pots: every special configured', configuredSpecials(primaryHoldAndWin(pots)!), [
	'collector',
	'multiplier',
	'payer',
	'mystery',
]);
check(
	'pots: three meters',
	primaryHoldAndWin(pots)?.meters?.map((m) => `${m.symbol}→${m.activates}`),
	['BOOST→payer', 'COLLECT→collector', 'MULTI→multiplier'],
);
check('classic: letters board end', primaryHoldAndWin(classic)?.boardEnd.type, 'columnLetters');
check(
	'classic: buy tiers priced by their bet modes',
	primaryHoldAndWin(classic)?.trigger.buy?.map((b) => classic.betModes[b.mode].cost),
	[70, 300],
);
check('collector: collectors only', primaryHoldAndWin(collector)?.stickiness, 'collectorsOnly');
check('collector: COLLECT is the collector symbol', symbolsWithRole(collector, 'collector'), [
	'COLLECT',
]);

console.log('\npresets — none configures the Phase 11a specials (they play as before)');
for (const id of HOLD_AND_WIN_PRESET_IDS) {
	const doc = normalize(HOLD_AND_WIN_PRESETS[id]);
	check(
		`${id}: no add-respins or upgrade configured`,
		[primaryHoldAndWin(doc)?.specials.addRespins, primaryHoldAndWin(doc)?.specials.upgrade],
		[undefined, undefined],
	);
	check(
		`${id}: no symbol carries their roles`,
		[...symbolsWithRole(doc, 'addRespins'), ...symbolsWithRole(doc, 'upgrade')],
		[],
	);
}
check(
	'pots-extra is not a preset id',
	(HOLD_AND_WIN_PRESET_IDS as readonly string[]).includes('pots-extra'),
	false,
);

console.log('\ntest fixture — pots-extra validates clean');
const potsExtra = normalize(HOLD_AND_WIN_TEST_FIXTURES['pots-extra']);
check('potsExtra: re-normalizing is a fixed point', normalize(clone(potsExtra)), potsExtra);
check(
	'potsExtra: the block round-trips unchanged',
	primaryHoldAndWin(potsExtra),
	HOLD_AND_WIN_TEST_FIXTURES['pots-extra'].holdAndWin,
);
check('potsExtra: no issues at all', validateGameConfigDoc(potsExtra), []);
check('potsExtra: every special configured', configuredSpecials(primaryHoldAndWin(potsExtra)!), [
	'collector',
	'multiplier',
	'payer',
	'mystery',
	'addRespins',
	'upgrade',
]);
check(
	'potsExtra: ADD and UPG carry the roles',
	[symbolsWithRole(potsExtra, 'addRespins'), symbolsWithRole(potsExtra, 'upgrade')],
	[['ADD'], ['UPG']],
);
check('potsExtra: both active at entry', primaryHoldAndWin(potsExtra)?.activeModifiers.atEntry, [
	'mystery',
	'addRespins',
	'upgrade',
]);
const extraOrder = primaryHoldAndWin(potsExtra)!.applyOrder;
check(
	'potsExtra: both apply after the payer',
	[extraOrder.indexOf('addRespins'), extraOrder.indexOf('upgrade')].map(
		(at) => at > extraOrder.indexOf('payer'),
	),
	[true, true],
);
check(
	'potsExtra: the mystery may reveal both',
	primaryHoldAndWin(potsExtra)?.specials.mystery?.reveals.flatMap((r) =>
		r.type === 'special' && (r.special === 'addRespins' || r.special === 'upgrade')
			? [r.special]
			: [],
	),
	['addRespins', 'upgrade'],
);

console.log('\njackpot ladder — lowest prize first');
const potsBlock = primaryHoldAndWin(normalize(HOLD_AND_WIN_PRESETS.pots))!;
check('pots: the ladder', jackpotLadder(potsBlock), ['MINI', 'MINOR', 'MAJOR', 'GRAND']);
check(
	'sorted by multiplier, not listed order',
	jackpotLadder({
		jackpots: [
			{ name: 'GRAND', multiplier: 2000, fixed: true },
			{ name: 'MINI', multiplier: 15, fixed: true },
		],
	}),
	['MINI', 'GRAND'],
);

console.log('\nparity — a config without the block is untouched');
const { holdAndWin: _drop, winLevels: _tiers, ...plain } = clone(HOLD_AND_WIN_PRESETS.classic);
check(
	'no holdAndWin key or respin mode appears',
	['holdAndWin' in normalize(plain), primaryHoldAndWin(normalize(plain))],
	[false, undefined],
);

console.log('\nnormalize — structural drops, defaults, tolerated shorthand');
const lax = normalize({
	...clone(HOLD_AND_WIN_PRESETS.classic),
	holdAndWin: {
		coins: [{ value: 2 }, { jackpot: 'MINI' }, { value: -1 }, { value: 'x' }, { kind: 'jackpot' }],
		jackpots: [{ name: 'MINI', multiplier: 15 }],
		specials: { payer: { values: [{ value: 3 }] } },
		trigger: { count: { min: 6, roles: ['coin', 'nonsense', 'coin'] } },
	},
});
check('weightless coins default to weight 1, garbage dropped', primaryHoldAndWin(lax)?.coins, [
	{ kind: 'cash', value: 2, weight: 1 },
	{ kind: 'jackpot', jackpot: 'MINI', weight: 1 },
]);
check('jackpot defaults to fixed', primaryHoldAndWin(lax)?.jackpots[0].fixed, true);
check('respins default to 3 resetting on a coin', primaryHoldAndWin(lax)?.respins, {
	start: 3,
	reset: 'anyCoin',
});
check('stickiness defaults to allCoins', primaryHoldAndWin(lax)?.stickiness, 'allCoins');
check('unknown roles dropped, duplicates collapsed', primaryHoldAndWin(lax)?.trigger.count?.roles, [
	'coin',
]);
check('absent apply order = the configured specials', primaryHoldAndWin(lax)?.applyOrder, [
	'payer',
]);
check('board end defaults to none', primaryHoldAndWin(lax)?.boardEnd, { type: 'none' });

const laxExtra = normalize({
	...clone(HOLD_AND_WIN_PRESETS.classic),
	holdAndWin: {
		...clone(HOLD_AND_WIN_PRESETS.classic.holdAndWin),
		applyOrder: undefined,
		specials: {
			upgrade: {
				targets: [
					{ target: 'all' },
					{ target: 'nope', weight: 1 },
					{ target: 'all', weight: 3 },
					{ target: 'jackpotTier', weight: 2 },
				],
				values: [{ value: 0.5 }, { value: 0 }],
			},
			addRespins: {
				values: [{ value: 2 }, { value: -1 }],
				raisesCap: 'yes',
				sticky: true,
				reels: [2, 1, 2],
			},
			multiplier: clone(HOLD_AND_WIN_PRESETS.classic.holdAndWin!.specials.multiplier),
			mystery: {
				reveals: [
					{ type: 'special', special: 'addRespins' },
					{ type: 'special', special: 'upgrade' },
				],
			},
		},
	},
});
check(
	'add-respins: garbage values dropped, flags strict, reels sorted and unique',
	primaryHoldAndWin(laxExtra)?.specials.addRespins,
	{
		values: [{ value: 2, weight: 1 }],
		raisesCap: false,
		sticky: true,
		landsInBaseGame: false,
		reels: [1, 2],
	},
);
check(
	'upgrade: unknown rules dropped, the first of a repeated rule kept',
	primaryHoldAndWin(laxExtra)?.specials.upgrade,
	{
		targets: [
			{ target: 'all', weight: 1 },
			{ target: 'jackpotTier', weight: 2 },
		],
		values: [{ value: 0.5, weight: 1 }],
		landsInBaseGame: false,
	},
);
check(
	'a mystery may reveal either',
	primaryHoldAndWin(laxExtra)?.specials.mystery?.reveals.map(
		(r) => r.type === 'special' && r.special,
	),
	['addRespins', 'upgrade'],
);
check(
	'absent apply order appends them in the canonical order',
	primaryHoldAndWin(laxExtra)?.applyOrder,
	['multiplier', 'mystery', 'addRespins', 'upgrade'],
);

console.log('\nvalidate — impossible configs are named');
const issuePaths = (doc: GameConfigDoc) => gameConfigErrors(doc).map((i) => i.path);
const withBlock = (base: GameConfigDoc, edit: (doc: LegacyDoc) => void): GameConfigDoc => {
	const doc = mirrored(base);
	edit(doc);
	return normalize(doc);
};

check('a stepped grid', issuePaths(withBlock(collector, (d) => (d.numRows = [3, 4, 3]))), [
	'holdAndWin.grid',
]);
check(
	'a pattern needing a reel that does not exist',
	issuePaths(
		withBlock(collector, (d) =>
			d.holdAndWin!.trigger.pattern!.push({ reel: 3, roles: ['coin'], min: 1 }),
		),
	),
	['holdAndWin.trigger.pattern.3.reel'],
);
check(
	'a pattern needing a coin on a reel no coin lands on',
	issuePaths(withBlock(collector, (d) => (d.holdAndWin!.trigger.pattern![1].roles = ['coin']))),
	['holdAndWin.trigger.pattern.1.reel'],
);
check(
	'a pattern needing more symbols than the reel has rows',
	issuePaths(withBlock(collector, (d) => (d.holdAndWin!.trigger.pattern![0].min = 4))),
	['holdAndWin.trigger.pattern.0.min'],
);
check(
	'collectorsOnly with no collector',
	issuePaths(
		withBlock(collector, (d) => {
			delete d.holdAndWin!.specials.collector;
			d.holdAndWin!.applyOrder = [];
			d.holdAndWin!.activeModifiers.atEntry = [];
			delete d.holdAndWin!.wheel;
		}),
	),
	['holdAndWin.stickiness'],
);
check(
	'a coin naming an unknown jackpot',
	issuePaths(
		withBlock(pots, (d) =>
			d.holdAndWin!.coins.push({ kind: 'jackpot', jackpot: 'MEGA', weight: 1 }),
		),
	),
	['holdAndWin.coins.11.jackpot'],
);
check(
	'letters that do not match the reel count',
	issuePaths(
		withBlock(
			classic,
			(d) =>
				(d.holdAndWin!.boardEnd = {
					type: 'columnLetters',
					letters: 'GRANDE',
					jackpot: 'GRAND',
					clearOnComplete: true,
				}),
		),
	),
	['holdAndWin.boardEnd.letters'],
);
check(
	'a buy tier on a missing bet mode',
	issuePaths(withBlock(classic, (d) => (d.holdAndWin!.trigger.buy![0].mode = 'nope'))),
	['holdAndWin.trigger.buy.0.mode'],
);
check(
	'a buy tier on a non-buy bet mode',
	issuePaths(withBlock(classic, (d) => (d.holdAndWin!.trigger.buy![0].mode = 'base'))),
	['holdAndWin.trigger.buy.0.mode'],
);
check(
	'a count trigger larger than the board',
	issuePaths(
		withBlock(collector, (d) => (d.holdAndWin!.trigger = { count: { min: 10, roles: ['coin'] } })),
	),
	['holdAndWin.trigger.count.min'],
);
check('no trigger at all', issuePaths(withBlock(classic, (d) => (d.holdAndWin!.trigger = {}))), [
	'holdAndWin.trigger',
]);
check(
	'a meter activating an unconfigured special',
	issuePaths(
		withBlock(
			classic,
			(d) =>
				(d.holdAndWin!.meters = [
					{ id: 'x', symbol: 'BOOST', maxLevel: 12, sizeStages: [5], activates: 'payer' },
				]),
		),
	),
	['holdAndWin.meters.0.activates'],
);
check(
	'a size stage past the meter max',
	issuePaths(withBlock(pots, (d) => (d.holdAndWin!.meters![0].sizeStages = [5, 12]))),
	['holdAndWin.meters.0.sizeStages'],
);
check(
	'an extra-collect prize past the collector max',
	issuePaths(
		withBlock(collector, (d) =>
			d.holdAndWin!.wheel!.prizes.push({ type: 'extraCollect', count: 3, weight: 1 }),
		),
	),
	['holdAndWin.wheel.prizes.7.count'],
);
check(
	'a configured special with no tagged symbol',
	issuePaths(withBlock(classic, (d) => (d.symbols.BOOST = {}))),
	['holdAndWin.trigger.buy.1.guaranteed', 'holdAndWin.specials.multiplier'],
);
check(
	'a configured special missing from the apply order',
	issuePaths(
		withBlock(pots, (d) => (d.holdAndWin!.applyOrder = ['payer', 'multiplier', 'collector'])),
	),
	['holdAndWin.applyOrder'],
);
check(
	'a mystery revealing an unconfigured special',
	issuePaths(
		withBlock(classic, (d) => {
			d.symbols.MYSTERY = { special_properties: ['mystery'] };
			d.paddingReels.respin[0].push({ name: 'MYSTERY' });
			d.holdAndWin!.specials.mystery = {
				reveals: [{ type: 'special', special: 'payer', weight: 1 }],
				unlocksInactive: false,
			};
			d.holdAndWin!.applyOrder.push('mystery');
		}),
	),
	['holdAndWin.specials.mystery.reveals.0.special'],
);
check(
	'a Hold and Win base game that does not pay by lines',
	issuePaths(
		withBlock(pots, (d) => (d.winModel = { type: 'ways', direction: 'ltr', minKind: 3 })),
	).includes('winModel'),
	true,
);
check(
	'a special restricted to a reel off the grid',
	issuePaths(withBlock(collector, (d) => (d.holdAndWin!.specials.collector!.reels = [1, 5]))),
	['holdAndWin.specials.collector.reels'],
);

check(
	'collectorsOnly with a collector that does not stick',
	issuePaths(withBlock(collector, (d) => (d.holdAndWin!.specials.collector!.sticky = false))),
	['holdAndWin.stickiness'],
);
check(
	'a blank counting toward the trigger',
	issuePaths(withBlock(pots, (d) => d.holdAndWin!.trigger.count!.roles.push('blank'))),
	['holdAndWin.trigger.count.roles'],
);
check(
	'a blank filling the full board',
	issuePaths(
		withBlock(
			pots,
			(d) =>
				d.holdAndWin!.boardEnd.type === 'fullBoardJackpot' &&
				d.holdAndWin!.boardEnd.roles.push('blank'),
		),
	),
	['holdAndWin.boardEnd.roles'],
);
check(
	'a collector starting above its max level is kept and named',
	issuePaths(
		withBlock(collector, (d) => {
			d.holdAndWin!.specials.collector!.level = 3;
			d.holdAndWin!.specials.collector!.maxLevel = 2;
			delete d.holdAndWin!.wheel;
		}),
	),
	['holdAndWin.specials.collector.level'],
);
check(
	'collectorsOnly collecting only at the end warns',
	validateGameConfigDoc(
		withBlock(collector, (d) => (d.holdAndWin!.specials.collector!.collects = 'atEnd')),
	).map((i) => i.path),
	['holdAndWin.specials.collector.collects'],
);

console.log('\nprogressive tiers (11c) — a pool per fixed:false tier, fixed tiers untouched');
const progressive = normalize(HOLD_AND_WIN_TEST_FIXTURES['pots-progressive']);
check('the progressive fixture has no blocking issue', issuePaths(progressive), []);
check(
	'the progressive fixture is a normalize fixed point',
	normalize(clone(progressive)),
	progressive,
);
check(
	'a fixed tier carries no pool; a progressive one keeps its seed, contribution and cap',
	primaryHoldAndWin(progressive)?.jackpots.map((j) => j.progressive ?? null),
	[
		null,
		{ seed: 30, contribution: 1, cap: 40 },
		{ seed: 100, contribution: 0.2 },
		{ seed: 2000, contribution: 1 },
	],
);
check(
	'no preset has a progressive tier',
	HOLD_AND_WIN_PRESET_IDS.flatMap((id) =>
		primaryHoldAndWin(normalize(HOLD_AND_WIN_PRESETS[id]))!.jackpots.filter((j) => !j.fixed),
	),
	[],
);
check(
	'a bare fixed:false tier is a pool that starts at its multiplier and never grows (pre-11c pay)',
	primaryHoldAndWin(
		withBlock(pots, (d) => {
			d.holdAndWin!.jackpots = [{ name: 'MINI', multiplier: 15, fixed: false }];
		}),
	)?.jackpots[0],
	{ name: 'MINI', multiplier: 15, fixed: false, progressive: { seed: 15, contribution: 0 } },
);
check(
	'a cap under the seed is an error; a pool nobody contributes to warns',
	validateGameConfigDoc(
		withBlock(progressive, (d) => {
			d.holdAndWin!.jackpots[1].progressive = { seed: 30, contribution: 0.05, cap: 20 };
			d.holdAndWin!.jackpots[2].progressive = { seed: 100, contribution: 0 };
		}),
	).map((i) => `${i.severity}:${i.path}`),
	[
		'error:holdAndWin.jackpots.1.progressive.cap',
		'warning:holdAndWin.jackpots.2.progressive.contribution',
	],
);

console.log('\nvalidate — the Phase 11a specials');
const extraWith = (edit: (doc: LegacyDoc) => void) => issuePaths(withBlock(potsExtra, edit));
check(
	'an add-respins worth a fraction of a respin',
	extraWith((d) => (d.holdAndWin!.specials.addRespins!.values = [{ value: 1.5, weight: 1 }])),
	['holdAndWin.specials.addRespins.values.0.value'],
);
check(
	'an add-respins with no values',
	extraWith((d) => (d.holdAndWin!.specials.addRespins!.values = [])),
	['holdAndWin.specials.addRespins.values'],
);
check(
	'an add-respins with no symbol tagged',
	extraWith((d) => (d.symbols.ADD = {})),
	['holdAndWin.specials.addRespins'],
);
check(
	'an upgrade with no target rule',
	extraWith((d) => (d.holdAndWin!.specials.upgrade!.targets = [])),
	['holdAndWin.specials.upgrade.targets'],
);
check(
	'an upgrade whose rules all weigh 0',
	extraWith((d) => d.holdAndWin!.specials.upgrade!.targets.forEach((t) => (t.weight = 0))),
	['holdAndWin.specials.upgrade.targets'],
);
check(
	'a cash upgrade with no step',
	extraWith((d) => (d.holdAndWin!.specials.upgrade!.values = [])),
	['holdAndWin.specials.upgrade.values'],
);
check(
	'a tier-only upgrade needs no step',
	extraWith((d) => {
		d.holdAndWin!.specials.upgrade!.targets = [{ target: 'jackpotTier', weight: 1 }];
		d.holdAndWin!.specials.upgrade!.values = [];
	}),
	[],
);
check(
	'a tier upgrade with a single jackpot tier',
	issuePaths(
		withBlock(collector, (d) => {
			d.symbols.UPG = { special_properties: ['upgrade'] };
			d.holdAndWin!.jackpots = [{ name: 'GRAND', multiplier: 1000, fixed: true }];
			d.holdAndWin!.coins = d.holdAndWin!.coins.filter((c) => c.kind === 'cash');
			delete d.holdAndWin!.wheel;
			d.holdAndWin!.specials.upgrade = {
				targets: [{ target: 'jackpotTier', weight: 1 }],
				values: [],
				landsInBaseGame: false,
			};
			d.holdAndWin!.applyOrder.push('upgrade');
		}),
	),
	['holdAndWin.specials.upgrade.targets'],
);
check(
	'a mystery revealing an upgrade that is not configured',
	extraWith((d) => {
		delete d.holdAndWin!.specials.upgrade;
		delete d.symbols.UPG;
		d.paddingReels.respin = d.paddingReels.respin.map((reel) =>
			reel.filter((s) => s.name !== 'UPG'),
		);
		d.holdAndWin!.applyOrder = d.holdAndWin!.applyOrder.filter((k) => k !== 'upgrade');
		d.holdAndWin!.activeModifiers.atEntry = ['mystery', 'addRespins'];
	}),
	['holdAndWin.specials.mystery.reveals.7.special'],
);
check(
	'an add-respins missing from the apply order',
	extraWith(
		(d) => (d.holdAndWin!.applyOrder = d.holdAndWin!.applyOrder.filter((k) => k !== 'addRespins')),
	),
	['holdAndWin.applyOrder'],
);

console.log('\nboard expansion (11b) — one fixture per rule, every impossible config named');
for (const id of ['pots-expansion-fullrow', 'pots-expansion-unlock', 'pots-expansion-count']) {
	const raw = HOLD_AND_WIN_TEST_FIXTURES[id];
	const doc = normalize(raw);
	check(`${id}: re-normalizing is a fixed point`, normalize(clone(doc)), doc);
	check(
		`${id}: no legacy key is stored`,
		['holdAndWin', 'potsOverlay'].filter((k) => k in doc),
		[],
	);
	check(`${id}: the block round-trips unchanged`, primaryHoldAndWin(doc), raw.holdAndWin);
	check(`${id}: no issues`, validateGameConfigDoc(doc), []);
	check(`${id}: the respin board reaches 6 rows`, respinBoardMaxRows(doc), 6);
}
check(
	'no preset expands; an unexpanded board reaches the grid rows',
	HOLD_AND_WIN_PRESET_IDS.map((id) => {
		const doc = normalize(HOLD_AND_WIN_PRESETS[id]);
		return [Boolean(primaryHoldAndWin(doc)?.expansion), respinBoardMaxRows(doc)];
	}),
	[
		[false, 3],
		[false, 3],
		[false, 3],
	],
);
const fullRow = normalize(HOLD_AND_WIN_TEST_FIXTURES['pots-expansion-fullrow']);
const unlockRule = normalize(HOLD_AND_WIN_TEST_FIXTURES['pots-expansion-unlock']);
const countRule = normalize(HOLD_AND_WIN_TEST_FIXTURES['pots-expansion-count']);
check(
	'only the chosen rule keeps its own field; resetsRespins defaults on',
	primaryHoldAndWin(
		normalize({
			...clone(HOLD_AND_WIN_PRESETS.pots),
			holdAndWin: {
				...clone(HOLD_AND_WIN_PRESETS.pots.holdAndWin),
				expansion: {
					startRows: 3,
					maxRows: 5,
					rule: 'fullRow',
					thresholds: [1, 2],
					unlockReels: [0],
					rowJackpots: [{ rows: 5 }],
				},
			},
		}),
	)?.expansion,
	{ startRows: 3, maxRows: 5, rule: 'fullRow', resetsRespins: true },
);
check(
	'an unreadable expansion is dropped, not half-kept',
	primaryHoldAndWin(
		normalize({
			...clone(HOLD_AND_WIN_PRESETS.pots),
			holdAndWin: { ...clone(HOLD_AND_WIN_PRESETS.pots.holdAndWin), expansion: { rule: 'nope' } },
		}),
	)?.expansion,
	undefined,
);
const expansionIssues = (doc: GameConfigDoc) =>
	validateGameConfigDoc(doc)
		.filter((i) => i.path.startsWith('holdAndWin.expansion'))
		.map((i) => `${i.severity}:${i.path}`);
check(
	'startRows must be the grid rows; maxRows below it is an error, equal a warning',
	[
		expansionIssues(withBlock(fullRow, (d) => (d.holdAndWin!.expansion!.startRows = 4))),
		expansionIssues(
			withBlock(fullRow, (d) => {
				d.holdAndWin!.expansion!.maxRows = 2;
				delete d.holdAndWin!.expansion!.rowJackpots;
			}),
		),
		expansionIssues(
			withBlock(fullRow, (d) => {
				d.holdAndWin!.expansion!.maxRows = 3;
				delete d.holdAndWin!.expansion!.rowJackpots;
			}),
		),
	],
	[
		['error:holdAndWin.expansion.startRows'],
		['error:holdAndWin.expansion.maxRows'],
		['warning:holdAndWin.expansion.maxRows'],
	],
);
check(
	'a row jackpot must name a tier, a row that unlocks, and each row once',
	expansionIssues(
		withBlock(fullRow, (d) => {
			d.holdAndWin!.expansion!.rowJackpots = [
				{ rows: 3, jackpot: 'MAJOR' },
				{ rows: 6, jackpot: 'NOPE' },
				{ rows: 6, jackpot: 'GRAND' },
			];
		}),
	),
	[
		'error:holdAndWin.expansion.rowJackpots.0.rows',
		'error:holdAndWin.expansion.rowJackpots.1.jackpot',
		'error:holdAndWin.expansion.rowJackpots.2.rows',
	],
);
check(
	'count thresholds: one per row, ascending, each reachable on the rows open before it',
	[
		expansionIssues(withBlock(countRule, (d) => (d.holdAndWin!.expansion!.thresholds = [8, 12]))),
		expansionIssues(
			withBlock(countRule, (d) => (d.holdAndWin!.expansion!.thresholds = [8, 8, 26])),
		),
	],
	[
		['error:holdAndWin.expansion.thresholds'],
		['error:holdAndWin.expansion.thresholds.1', 'error:holdAndWin.expansion.thresholds.2'],
	],
);
check(
	'the unlock rule needs an unlock symbol on the grid; an unused unlock symbol warns',
	[
		expansionIssues(
			withBlock(unlockRule, (d) => {
				delete d.symbols.UNLOCK;
				d.holdAndWin!.expansion!.unlockReels = [7];
			}),
		),
		expansionIssues(
			withBlock(fullRow, (d) => (d.symbols.UNLOCK = { special_properties: ['unlock'] })),
		),
	],
	[
		['error:holdAndWin.expansion.rule', 'error:holdAndWin.expansion.unlockReels'],
		['warning:holdAndWin.expansion'],
	],
);
check(
	'a row cannot fill when coins clear; letters need a fixed column height',
	[
		issuePaths(withBlock(fullRow, (d) => (d.holdAndWin!.stickiness = 'collectorsOnly'))),
		issuePaths(
			withBlock(classic, (d) => {
				d.holdAndWin!.expansion = {
					startRows: 3,
					maxRows: 4,
					rule: 'fullRow',
					resetsRespins: true,
				};
			}),
		),
	],
	[['holdAndWin.expansion.rule'], ['holdAndWin.expansion']],
);

console.log('\nadded rows and row opening — split, openStyle, openStagger (presentation only)');
{
	const raw = (fields: Record<string, unknown>) =>
		primaryHoldAndWin(
			normalize({
				...clone(HOLD_AND_WIN_PRESETS.pots),
				holdAndWin: {
					...clone(HOLD_AND_WIN_PRESETS.pots.holdAndWin),
					expansion: { startRows: 3, maxRows: 6, rule: 'fullRow' },
					...fields,
				},
			}),
		);
	const plain = raw({});
	check(
		'every addRowsAt, open style and a stagger are kept as written, on the block',
		[
			...ADD_ROWS_AT.map((addRowsAt) => raw({ addRowsAt })?.addRowsAt),
			...ROW_OPEN_STYLES.map((openStyle) => raw({ openStyle })?.openStyle),
			raw({ openStyle: 'component', openStagger: 120 })?.openStagger,
			raw({ openStagger: 0 })?.openStagger,
		],
		['below', 'above', 'split', 'fade', 'component', 120, 0],
	);
	check(
		'an unknown style, or a stagger that is not a non-negative number, is dropped (the rest kept)',
		[
			raw({ openStyle: 'explode' }),
			raw({ openStagger: -5 }),
			raw({ openStagger: '80' }),
			raw({ addRowsAt: 'sideways' }),
		].map((block) => JSON.stringify(block)),
		[plain, plain, plain, plain].map((block) => JSON.stringify(block)),
	);
	check(
		'inside `expansion` they are not read (they live on the block)',
		JSON.stringify(
			raw({
				expansion: {
					startRows: 3,
					maxRows: 6,
					rule: 'fullRow',
					grow: 'split',
					openStyle: 'component',
					openStagger: 100,
				},
			}),
		),
		JSON.stringify(plain),
	);

	const issuesFor = (fields: Record<string, unknown>) =>
		validateGameConfigDoc(withBlock(fullRow, (d) => Object.assign(d.holdAndWin!, fields)))
			.filter((i) => i.path.endsWith('openStagger') || i.path.endsWith('addRowsAt'))
			.map((i) => `${i.severity}:${i.path}`);
	check(
		'the validator accepts every addRowsAt and a component stagger; refuses a stagger past the cap and names one the fade ignores',
		[
			...ADD_ROWS_AT.map((addRowsAt) => issuesFor({ addRowsAt })),
			issuesFor({ openStyle: 'component', openStagger: 300 }),
			issuesFor({ openStyle: 'component', openStagger: MAX_OPEN_STAGGER_MS }),
			issuesFor({ openStyle: 'component', openStagger: MAX_OPEN_STAGGER_MS + 1 }),
			issuesFor({ openStagger: 300 }),
		],
		[[], [], [], [], [], ['error:holdAndWin.openStagger'], ['warning:holdAndWin.openStagger']],
	);
	check(
		'the presentation fields change no issue of any other field',
		validateGameConfigDoc(
			withBlock(fullRow, (d) =>
				Object.assign(d.holdAndWin!, { addRowsAt: 'split', openStyle: 'component' }),
			),
		).map((i) => `${i.severity}:${i.path}`),
		validateGameConfigDoc(fullRow).map((i) => `${i.severity}:${i.path}`),
	);

	const styled = withBlock(fullRow, (d) =>
		Object.assign(d.holdAndWin!, { openStyle: 'component', openStagger: 200 }),
	);
	check(
		'the mock deals the same block with or without openStyle / openStagger',
		JSON.stringify(holdAndWinMockInputs(styled)),
		JSON.stringify(holdAndWinMockInputs(fullRow)),
	);
	const plainBlock = primaryHoldAndWin(fullRow)!;
	check(
		'a block without them reaches the server untouched (the same object)',
		holdAndWinServerRules(plainBlock) === plainBlock,
		true,
	);
	for (const id of HOLD_AND_WIN_PRESET_IDS) {
		const block = primaryHoldAndWin(normalize(HOLD_AND_WIN_PRESETS[id]));
		check(
			`preset ${id}: no openStyle / openStagger`,
			[block?.openStyle, block?.openStagger],
			[undefined, undefined],
		);
	}
	const template = primaryHoldAndWin(normalize(clone(HOLD_AND_WIN_ENHANCEMENTS_TEMPLATE)));
	check(
		'the collector template sets no openStyle / openStagger',
		[template?.openStyle, template?.openStagger],
		[undefined, undefined],
	);

	// The seat map: a respin row → the seat row the board draws it at (B = 3 base rows, M = 7).
	const seats = (addRowsAt: (typeof ADD_ROWS_AT)[number] | undefined) =>
		Array.from({ length: 7 }, (_, row) => addedRowSeat(row, 3, addRowsAt));
	check('seats: absent ⇒ every row is its own seat', seats(undefined), [0, 1, 2, 3, 4, 5, 6]);
	check('seats: below ⇒ every row is its own seat', seats('below'), [0, 1, 2, 3, 4, 5, 6]);
	check(
		'seats: above ⇒ the base rows stay, the k-th added row sits at -k (#1669: base - 1 - row)',
		seats('above'),
		[0, 1, 2, -1, -2, -3, -4],
	);
	check(
		'seats: split ⇒ odd k below (B + (k-1)/2), even k above (-k/2)',
		seats('split'),
		[0, 1, 2, 3, -1, 4, -2],
	);
	for (const addRowsAt of ADD_ROWS_AT) {
		const all = seats(addRowsAt);
		check(
			`seats: ${addRowsAt} seats every row once, and the drawn block is contiguous`,
			[new Set(all).size, Math.max(...all) - Math.min(...all) + 1],
			[7, 7],
		);
	}
}

console.log('\nin play — a line symbol stays off the respin strips');
for (const id of HOLD_AND_WIN_PRESET_IDS) {
	const doc = normalize(HOLD_AND_WIN_PRESETS[id]);
	const respin = respinStripKeys(doc);
	const line = Object.keys(doc.symbols).find(
		(name) => !doc.symbols[name].special_properties?.length,
	)!;
	const coin = symbolsWithRole(doc, 'coin')[0];
	check(
		`${id}: a line symbol goes on every strip but the respin ones`,
		inPlayStripKeys(doc, line),
		Object.keys(doc.paddingReels).filter((key) => !respin.has(key)),
	);
	check(
		`${id}: a coin goes on every strip`,
		inPlayStripKeys(doc, coin),
		Object.keys(doc.paddingReels),
	);
	check(
		`${id}: no line symbol sits on its respin strips`,
		validateGameConfigDoc(doc).filter((i) => i.path.startsWith('paddingReels.')),
		[],
	);
}
{
	const doc = clone(classic);
	doc.symbols.H9 = { paytable: [{ '3': 1 }] };
	for (const reel of doc.paddingReels.respin) reel.push({ name: 'H9' });
	check(
		'a line symbol on the respin strip is named',
		validateGameConfigDoc(doc)
			.filter((i) => i.path.startsWith('paddingReels.'))
			.map((i) => `${i.severity}:${i.path}`),
		['warning:paddingReels.respin'],
	);
}

console.log('\nwhere a growing board draws its added rows (addRowsAt)');
{
	check(
		'no preset says, so every board draws them below as before',
		HOLD_AND_WIN_PRESET_IDS.map(
			(id) => primaryHoldAndWin(normalize(clone(HOLD_AND_WIN_PRESETS[id])))?.addRowsAt,
		),
		HOLD_AND_WIN_PRESET_IDS.map(() => undefined),
	);
	check(
		'Game Maker’s collector + enhancements template (Getting Hot) adds them on top',
		primaryHoldAndWin(normalize(clone(HOLD_AND_WIN_ENHANCEMENTS_TEMPLATE)))?.addRowsAt,
		'above',
	);
	const withAt = (addRowsAt: unknown) =>
		primaryHoldAndWin(
			normalize({
				...clone(HOLD_AND_WIN_PRESETS.classic),
				holdAndWin: { ...clone(HOLD_AND_WIN_PRESETS.classic).holdAndWin, addRowsAt },
			}),
		)?.addRowsAt;
	check('`above` is kept', withAt('above'), 'above');
	check('junk is dropped (draws below)', [withAt('left'), withAt(1)], [undefined, undefined]);
}

console.log('\nthe collector roll (collectorRoll)');
{
	const enhanced = () => clone(HOLD_AND_WIN_ENHANCEMENTS_TEMPLATE);
	const withRoll = (raw: RawGameConfig, collectorRoll: unknown) => ({
		...raw,
		holdAndWin: { ...(raw.holdAndWin as Record<string, unknown>), collectorRoll },
	});
	const rollIssues = (raw: RawGameConfig) =>
		validateGameConfigDoc(normalize(raw))
			.filter((i) => i.path.includes('collectorRoll'))
			.map((i) => `${i.severity}:${i.path}`);
	check(
		'no preset has one, so every current game stores and deals what it did',
		HOLD_AND_WIN_PRESET_IDS.map((id) =>
			JSON.stringify(normalize(clone(HOLD_AND_WIN_PRESETS[id]))).includes('collectorRoll'),
		),
		HOLD_AND_WIN_PRESET_IDS.map(() => false),
	);
	const table = {
		outcomes: [
			{ kind: 'none', weight: 6 },
			{ kind: 'add', value: 1, weight: 4 },
			{ kind: 'multiply', factor: 2, weight: 3 },
			{ kind: 'multiply', factor: 5, weight: 1 },
		],
	};
	check(
		'Game Maker’s collector + enhancements template has none: the roll is off by default',
		primaryHoldAndWin(normalize(enhanced()))?.collectorRoll,
		undefined,
	);
	check(
		'a table on it reads back in its order and validates clean',
		[
			primaryHoldAndWin(normalize(withRoll(enhanced(), table)))?.collectorRoll,
			rollIssues(withRoll(enhanced(), table)),
		],
		[table, []],
	);
	check(
		'junk stops are dropped, a missing weight is 1',
		primaryHoldAndWin(
			normalize(
				withRoll(enhanced(), {
					outcomes: [
						{ kind: 'add', value: 2 },
						{ kind: 'add', value: -1, weight: 1 },
						{ kind: 'multiply', weight: 1 },
						{ kind: 'spin', weight: 1 },
						'x5',
					],
				}),
			),
		)?.collectorRoll,
		{ outcomes: [{ kind: 'add', value: 2, weight: 1 }] },
	);
	check(
		'not an object ⇒ no roll',
		[true, [], 'x5'].map(
			(junk) => primaryHoldAndWin(normalize(withRoll(enhanced(), junk)))?.collectorRoll,
		),
		[undefined, undefined, undefined],
	);
	check(
		'a factor outside ×2 to ×5, or a fractional one, is refused',
		rollIssues(
			withRoll(enhanced(), {
				outcomes: [
					{ kind: 'multiply', factor: 6, weight: 1 },
					{ kind: 'multiply', factor: 1, weight: 1 },
					{ kind: 'multiply', factor: 2.5, weight: 1 },
					{ kind: 'multiply', factor: 5, weight: 1 },
				],
			}),
		),
		[
			'error:holdAndWin.collectorRoll.outcomes.0.factor',
			'error:holdAndWin.collectorRoll.outcomes.1.factor',
			'error:holdAndWin.collectorRoll.outcomes.2.factor',
		],
	);
	check(
		'no stop, no weight, only blanks, and a stop listed twice are named',
		[
			{ outcomes: [] },
			{ outcomes: [{ kind: 'add', value: 1, weight: 0 }] },
			{ outcomes: [{ kind: 'none', weight: 1 }] },
			{
				outcomes: [
					{ kind: 'add', value: 1, weight: 1 },
					{ kind: 'add', value: 1, weight: 2 },
				],
			},
		].map((roll) => rollIssues(withRoll(enhanced(), roll))),
		[
			['error:holdAndWin.collectorRoll.outcomes'],
			['error:holdAndWin.collectorRoll.outcomes'],
			['warning:holdAndWin.collectorRoll.outcomes'],
			['error:holdAndWin.collectorRoll.outcomes.1'],
		],
	);
	check(
		'it needs a collector bonus: refused where every coin sticks',
		rollIssues(withRoll(clone(HOLD_AND_WIN_PRESETS.classic), table)),
		['error:holdAndWin.collectorRoll'],
	);
	{
		const raw = withRoll(enhanced(), table);
		delete (raw.holdAndWin as Record<string, unknown>).enhancements;
		check('…and the collector + enhancements game, the one a mock deals it for', rollIssues(raw), [
			'error:holdAndWin.collectorRoll',
		]);
	}
}

console.log('\nwhat Boost adds and Multiply multiplies by (enhancementValues)');
{
	const enhanced = () => clone(HOLD_AND_WIN_ENHANCEMENTS_TEMPLATE);
	const withValues = (raw: RawGameConfig, enhancementValues: unknown) => ({
		...raw,
		holdAndWin: { ...(raw.holdAndWin as Record<string, unknown>), enhancementValues },
	});
	const blockOf = (raw: RawGameConfig) => primaryHoldAndWin(normalize(raw));
	const valueIssues = (raw: RawGameConfig) =>
		validateGameConfigDoc(normalize(raw))
			.filter((i) => i.path.includes('enhancementValues'))
			.map((i) => `${i.severity}:${i.path}`);
	check(
		'no preset has them, so every current game stores and deals what it did',
		HOLD_AND_WIN_PRESET_IDS.map((id) =>
			JSON.stringify(normalize(clone(HOLD_AND_WIN_PRESETS[id]))).includes('enhancementValues'),
		),
		HOLD_AND_WIN_PRESET_IDS.map(() => false),
	);
	check(
		'Game Maker’s collector + enhancements template: Boost 1, 3, 6, 10 × the bet, Multiply ×2 to ×5',
		[
			enhancementStops(blockOf(enhanced()), 'boost'),
			enhancementStops(blockOf(enhanced()), 'multiply'),
		],
		[
			[1, 3, 6, 10],
			[2, 3, 4, 5],
		],
	);
	check('…and validates clean', valueIssues(enhanced()), []);
	check(
		'a game with no table rolls through the same default stops',
		[enhancementStops(undefined, 'boost'), enhancementStops({}, 'multiply')],
		[
			[1, 3, 6, 10],
			[2, 3, 4, 5],
		],
	);
	check(
		'a value that cannot land (weight 0) is not a stop; junk is dropped',
		enhancementStops(
			blockOf(
				withValues(enhanced(), {
					boost: [{ value: 2, weight: 0 }, { value: 4 }, { value: -1, weight: 1 }, 'x'],
				}),
			),
			'boost',
		),
		[4],
	);
	check(
		'not an object, or neither table ⇒ none',
		[true, [], {}, { boost: 3 }].map(
			(junk) => blockOf(withValues(enhanced(), junk))?.enhancementValues,
		),
		[undefined, undefined, undefined, undefined],
	);
	check(
		'a Multiply outside ×2 to ×5, a value listed twice and a table that cannot land are named',
		valueIssues(
			withValues(enhanced(), {
				boost: [
					{ value: 1, weight: 1 },
					{ value: 1, weight: 2 },
				],
				multiply: [
					{ value: 6, weight: 0 },
					{ value: 2.5, weight: 0 },
				],
			}),
		),
		[
			'error:holdAndWin.enhancementValues.boost.1',
			'error:holdAndWin.enhancementValues.multiply',
			'error:holdAndWin.enhancementValues.multiply.0.value',
			'error:holdAndWin.enhancementValues.multiply.1.value',
		],
	);
	{
		const raw = enhanced();
		delete (raw.holdAndWin as Record<string, unknown>).enhancements;
		check('they need a feature whose server draws enhancements', valueIssues(raw), [
			'error:holdAndWin.enhancementValues',
		]);
	}
}

console.log(failures === 0 ? '\nAll Hold and Win assertions passed.\n' : `\n${failures} FAILED\n`);
process.exit(failures === 0 ? 0 : 1);
