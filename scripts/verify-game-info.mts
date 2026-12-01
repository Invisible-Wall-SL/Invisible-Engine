// Offline fixture for the in-game info pages generated from the config — `game-config`'s
// `resolveGameInfo` / `normalizeGameInfoConfig` / `validateGameInfo`
// (`docs/design/game-info-pages.md` Phase 1). The launcher's `harvestGameInfoText` is held by
// `apps/launcher-api/scripts/check-game-info-harvest.ts`, which the same gate runs.
//
//   pnpm check:game-info
//
// WHAT IT PROVES:
//   1. the copy `game-config` generates for the blocks the rules page already had is, literal for
//      literal, `engine-layout`'s (`UI_INFO_RULES` …), so a lines game's translations keep matching;
//   2. PARITY: a lines doc with no `info` produces today's `infoRulesWithFigures` page — same
//      headings, bodies and figures, in the same order — plus only additive blocks;
//   3. each kind says how its wins pay (lines / ways / cluster / scatter), and each feature its block:
//      the free-spins award (random range) and retrigger, the expanding symbol, expanding and growing
//      wilds, tumbles, Hold and Win, pots, buy and ante;
//   4. the operator gates add or drop the RTP, buy RTP, ante RTP, bet range and credit value blocks;
//   5. overrides reword, hide, reorder, add a block and a page — and never touch a figure; the
//      normalizer keeps the block sparse and drops junk;
//   6. a stale override is flagged and a required block (or the rules page) cannot be hidden;
//   7. no generated string carries a `{placeholder}`.

import {
	UI_INFO_EXPANDING_SYMBOL_RULE,
	UI_INFO_FREE_SPINS_RULE,
	UI_INFO_OPERATOR_RULES,
	UI_INFO_RULES,
	UI_INFO_RTP_RULE,
	UI_INFO_SCATTER_PAYS_ONLY_BODY,
	UI_TEXT,
	infoRulesWithFigures,
	type InfoRuleOptions,
	type UiInfoRule,
} from '../packages/engine-layout/src/lib/uiText.ts';
import { bookOfThermopylaePreset } from '../packages/game-config/src/bookOfPresets.ts';
import {
	HARVEST_INFO_CTX,
	LEGACY_INFO_COPY,
	gameInfoBasis,
	normalizeGameInfoConfig,
	resolveGameInfo,
	validateGameInfo,
	withGameInfo,
	type GameInfoBlock,
	type GameInfoContext,
} from '../packages/game-config/src/gameInfo.ts';
import { HOLD_AND_WIN_PRESETS } from '../packages/game-config/src/holdAndWinPresets.ts';
import { infoPageFigures } from '../packages/game-config/src/infoFigures.ts';
import { normalizeGameConfigDoc } from '../packages/game-config/src/normalize.ts';
import type { GameConfigDoc, RawGameConfig } from '../packages/game-config/src/types.ts';
import { addPotsOverlay } from '../packages/game-config/src/addOns.ts';

let failures = 0;
const check = (name: string, ok: boolean, extra: unknown = '') => {
	if (!ok) failures += 1;
	const detail =
		extra === '' ? '' : ` — ${typeof extra === 'string' ? extra : JSON.stringify(extra)}`;
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : detail}`);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const en = (n: number) => new Intl.NumberFormat('en-US').format(n);
const ctx = (over: Partial<GameInfoContext> = {}): GameInfoContext => ({
	displayRTP: false,
	formatNumber: en,
	...over,
});

const reel = (names: string[]) => names.map((name) => ({ name }));
const LINES: RawGameConfig = {
	providerName: '',
	gameName: 'lines',
	gameID: 'lines',
	rtp: 0.965,
	numReels: 5,
	numRows: [3, 3, 3, 3, 3],
	betModes: { base: { cost: 1, feature: true, buyBonus: false, rtp: 0.965, max_win: 5000 } },
	paylines: { '1': [1, 1, 1, 1, 1], '2': [0, 0, 0, 0, 0], '3': [2, 2, 2, 2, 2] },
	symbols: {
		H1: { paytable: [{ '3': 5 }, { '4': 20 }, { '5': 100 }] },
		L1: { paytable: [{ '3': 1 }, { '4': 5 }, { '5': 20 }] },
		W: { paytable: [{ '5': 500 }], special_properties: ['wild'] },
		S: { special_properties: ['scatter'] },
	},
	paddingReels: {
		basegame: Array.from({ length: 5 }, () => reel(['H1', 'L1', 'W', 'S'])),
		freegame: Array.from({ length: 5 }, () => reel(['H1', 'L1', 'W', 'S'])),
	},
};
const make = (over: Partial<RawGameConfig> = {}, raw: RawGameConfig = LINES): GameConfigDoc => {
	const input = { ...structuredClone(raw), ...structuredClone(over) };
	const doc = normalizeGameConfigDoc(input);
	if (!doc) throw new Error('fixture does not normalize');
	return withGameInfo(doc, input);
};
const rules = (doc: GameConfigDoc, c: GameInfoContext = ctx()): GameInfoBlock[] =>
	resolveGameInfo(doc, c).sections.find((s) => s.id === 'rules')?.blocks ?? [];
const byId = (blocks: GameInfoBlock[], id: string) => blocks.find((b) => b.id === id);
const asRule = (b: GameInfoBlock): UiInfoRule => ({
	heading: b.heading,
	body: b.body,
	...(b.figure ? { figure: b.figure } : {}),
});

/** The blocks that are NEW with this module: on a lines doc, anything else must be today's. */
const ADDITIVE = new Set([
	'freeSpins.award',
	'freeSpins.retrigger',
	'expandingSymbol.minReels',
	'lineWins',
	'buyFeature',
	'ante',
	'cascade',
	'expandingWilds',
	'growingWild',
	'pots',
	'malfunction',
]);

// --- 1. THE LEGACY COPY IS engine-layout's -------------------------------------------------------
{
	const pairs: [string, unknown, unknown][] = [
		['WILD', LEGACY_INFO_COPY.wild, UI_INFO_RULES[0]],
		['SCATTER', LEGACY_INFO_COPY.scatter, UI_INFO_RULES[1]],
		['PAYLINES & BET', LEGACY_INFO_COPY.paylines, UI_INFO_RULES[2]],
		['MAX WIN', LEGACY_INFO_COPY.maxWin, UI_INFO_RULES[3]],
		['scatter pays only', LEGACY_INFO_COPY.scatterPaysOnly, UI_INFO_SCATTER_PAYS_ONLY_BODY],
		['FREE SPINS', LEGACY_INFO_COPY.freeSpins, UI_INFO_FREE_SPINS_RULE],
		['EXPANDING SYMBOL', LEGACY_INFO_COPY.expandingSymbol, UI_INFO_EXPANDING_SYMBOL_RULE],
		['RTP', LEGACY_INFO_COPY.rtp, UI_INFO_RTP_RULE],
		['BUY FEATURE RTP', LEGACY_INFO_COPY.buyRtp, UI_INFO_OPERATOR_RULES.buyRtp],
		['HIGH CHANCE RTP', LEGACY_INFO_COPY.anteRtp, UI_INFO_OPERATOR_RULES.anteRtp],
		['BET RANGE', LEGACY_INFO_COPY.betRange, UI_INFO_OPERATOR_RULES.betRange],
		['CREDIT VALUE', LEGACY_INFO_COPY.creditValue, UI_INFO_OPERATOR_RULES.creditValue],
		['BET unit', LEGACY_INFO_COPY.betUnit, UI_TEXT.bet],
		['PAYTABLE', LEGACY_INFO_COPY.payTable, UI_TEXT.payTable],
		['PAYLINES', LEGACY_INFO_COPY.payLines, UI_TEXT.payLines],
		['GAME RULES', LEGACY_INFO_COPY.gameRules, UI_TEXT.gameRules],
	];
	for (const [name, ours, theirs] of pairs) {
		check(`legacy copy "${name}" equals engine-layout's`, same(ours, theirs), { ours, theirs });
	}
	check('engine-layout still has exactly the four default rules', UI_INFO_RULES.length === 4);
}

// --- 2. PARITY WITH today's infoRulesWithFigures -------------------------------------------------
{
	/** Today's page for `doc` under `c`, as `infoManifest` derives its options. */
	const today = (doc: GameConfigDoc, options: InfoRuleOptions, c: GameInfoContext) =>
		infoRulesWithFigures(
			{
				...infoPageFigures(doc, c.displayRTP, c.formatNumber, {
					buy: c.showBuyBonusPayback === true && !c.disabledBuyFeature,
					ante: c.showHighChancePayback === true,
				}),
				...(c.betRange ? { betRange: c.betRange } : {}),
				...(c.creditValue ? { creditValue: c.creditValue } : {}),
			},
			options,
		);
	const parity = (name: string, doc: GameConfigDoc, options: InfoRuleOptions, c = ctx()) => {
		const ours = rules(doc, c);
		const kept = ours.filter((b) => !ADDITIVE.has(b.id)).map(asRule);
		const expected = today(doc, options, c);
		check(`parity: ${name}`, same(kept, expected), { kept, expected });
		return ours;
	};
	const plain = parity('default lines doc', make(), {});
	check(
		'…its additive blocks are award, retrigger, line wins and malfunction',
		same(
			plain.filter((b) => ADDITIVE.has(b.id)).map((b) => b.id),
			['freeSpins.award', 'freeSpins.retrigger', 'lineWins', 'malfunction'],
		),
		plain.map((b) => b.id),
	);
	check('…and malfunction closes the page', plain.at(-1)?.id === 'malfunction');
	parity('every operator figure on', make(), {}, ctx({ displayRTP: true, showBuyBonusPayback: true, showHighChancePayback: true, betRange: '€0.20 – €100.00', creditValue: '€0.01' })); // prettier-ignore
	parity('free spins off', make({ freeSpins: { enabled: false } }), { freeSpins: false });
	parity('a departing trigger (4+ S)', make({ freeSpins: { triggerCount: 4 } }), {
		freeSpinsTrigger: { count: 4, symbol: 'S', role: 'scatter' },
	});
	parity('a trigger on a role-less symbol (3+ H1)', make({ freeSpins: { triggerSymbol: 'H1' } }), {
		freeSpinsTrigger: { count: 3, symbol: 'H1' },
	});
	const noWild = make({
		paddingReels: { basegame: Array.from({ length: 5 }, () => reel(['H1', 'L1', 'S'])) },
	});
	parity('a wild kept in the dictionary but never dealt', noWild, { wildInPlay: false });
	parity('the server declares the in-play set', make(), { wildInPlay: false }, ctx({ symbolsInPlay: ['H1', 'L1', 'S'] })); // prettier-ignore
	const book = make({}, bookOfThermopylaePreset());
	parity('the Book of Thermopylae preset (expanding symbol, buy)', book, { expandingSymbol: true }, ctx({ displayRTP: true, showBuyBonusPayback: true })); // prettier-ignore
}

// --- 3. HOW WINS PAY, PER KIND --------------------------------------------------------------------
{
	const lines = rules(make());
	check('lines: PAYLINES & BET kept', byId(lines, 'howWinsPay')?.heading === 'PAYLINES & BET');
	check(
		'lines: the line count',
		byId(lines, 'lineWins')?.body ===
			'The game has 3 paylines. Only the highest win on each line is paid, and wins on different lines are added together.',
		byId(lines, 'lineWins')?.body,
	);
	check('lines: no generic BET block', !byId(lines, 'betting'));
	const info = resolveGameInfo(make(), ctx()).sections.map((s) => s.id);
	check(
		'lines: paytable, paylines, rules pages',
		same(info, ['paytable', 'paylines', 'rules']),
		info,
	);

	const ways = rules(make({ winModel: { type: 'ways', direction: 'ltr', minKind: 3 } }));
	check(
		'ways: ways count and adjacency',
		byId(ways, 'howWinsPay')?.body ===
			'243 ways to win. Matching symbols on 3 or more adjacent reels, starting from the leftmost reel, pay in any row.',
		byId(ways, 'howWinsPay')?.body,
	);
	check('ways: a total-bet block, no line copy', !!byId(ways, 'betting') && !ways.some((b) => b.heading === 'PAYLINES & BET')); // prettier-ignore
	const bothWays = rules(make({ winModel: { type: 'ways', direction: 'both', minKind: 2 } }));
	check('ways both: both directions', byId(bothWays, 'howWinsPay')?.body.includes('the leftmost or the rightmost reel') === true); // prettier-ignore
	check('ways: no paylines page', !resolveGameInfo(make({ winModel: { type: 'ways', direction: 'ltr', minKind: 3 } }), ctx()).sections.some((s) => s.id === 'paylines')); // prettier-ignore

	const cluster = rules(make({ winModel: { type: 'cluster', minCluster: 5, adjacency: 'orthogonal' } })); // prettier-ignore
	check(
		'cluster: min size and adjacency',
		byId(cluster, 'howWinsPay')?.body ===
			'A cluster of 5 or more matching symbols connected horizontally or vertically pays.',
		byId(cluster, 'howWinsPay')?.body,
	);
	check('cluster: tumbles by default', !!byId(cluster, 'cascade'));
	const diag = rules(make({ winModel: { type: 'cluster', minCluster: 4, adjacency: 'diagonal' } }));
	check('cluster diagonal', byId(diag, 'howWinsPay')?.body.includes('horizontally, vertically or diagonally') === true); // prettier-ignore

	const scatter = rules(make({ winModel: { type: 'scatter', minCount: 8 } }));
	check(
		'scatter pays: count anywhere',
		byId(scatter, 'howWinsPay')?.body === '8 or more matching symbols anywhere on the reels pay.',
		byId(scatter, 'howWinsPay')?.body,
	);
	check('lines: no tumble block by default', !byId(lines, 'cascade'));
	check('a lines game that tumbles says so', !!byId(rules(make({ cascade: true })), 'cascade'));
}

// --- 4. FREE SPINS, EXPANDING SYMBOL, WILDS ------------------------------------------------------
{
	const plain = rules(make());
	check('award: default 10', byId(plain, 'freeSpins.award')?.body === '3 or more SCATTER award 10 free spins.', byId(plain, 'freeSpins.award')?.body); // prettier-ignore
	check('retrigger: default +5', byId(plain, 'freeSpins.retrigger')?.body === 'During Free Spins, 3 or more SCATTER award 5 more free spins.', byId(plain, 'freeSpins.retrigger')?.body); // prettier-ignore
	const tables = rules(
		make({
			freeSpins: {
				randomAwards: true,
				awards: [
					{ count: 3, spins: 8, maxSpins: 12 },
					{ count: 4, spins: 15 },
					{ count: 5, spins: 20, maxSpins: 25 },
				],
				retriggerAwards: [{ count: 3, spins: 1 }],
			},
		}),
	);
	check(
		'award table with a random range',
		byId(tables, 'freeSpins.award')?.body ===
			'3 SCATTER award a random 8 to 12 free spins. 4 SCATTER award 15 free spins. 5 or more SCATTER award a random 20 to 25 free spins.',
		byId(tables, 'freeSpins.award')?.body,
	);
	check('retrigger of one spin is singular', byId(tables, 'freeSpins.retrigger')?.body === 'During Free Spins, 3 or more SCATTER award 1 more free spin.', byId(tables, 'freeSpins.retrigger')?.body); // prettier-ignore
	const ranged = rules(make({ freeSpins: { awards: [{ count: 3, spins: 8, maxSpins: 12 }] } }));
	check('a range is ignored with random awards off', byId(ranged, 'freeSpins.award')?.body === '3 or more SCATTER award 8 free spins.', byId(ranged, 'freeSpins.award')?.body); // prettier-ignore
	const off = rules(make({ freeSpins: { enabled: false } }));
	check('free spins off ⇒ no award or retrigger', !byId(off, 'freeSpins.award') && !byId(off, 'freeSpins.retrigger')); // prettier-ignore
	const h1 = rules(make({ freeSpins: { triggerSymbol: 'H1', triggerCount: 4 } }));
	check('a role-less trigger names its id', byId(h1, 'freeSpins.award')?.body === '4 or more H1 award 10 free spins.' && byId(h1, 'freeSpins.award')?.icon === 'H1', byId(h1, 'freeSpins.award')); // prettier-ignore

	const book = rules(make({}, bookOfThermopylaePreset()));
	check('book: retrigger +10 from its table', byId(book, 'freeSpins.retrigger')?.body === 'During Free Spins, 3 or more SCATTER award 10 more free spins.'); // prettier-ignore
	check('book: expanding symbol block', byId(book, 'expandingSymbol')?.body === UI_INFO_EXPANDING_SYMBOL_RULE.body); // prettier-ignore
	check(
		'book: expanding reels, with its exception',
		byId(book, 'expandingSymbol.minReels')?.body ===
			'The expanding symbol expands when it lands on 3 or more reels. H1 expands on 2 or more.',
		byId(book, 'expandingSymbol.minReels')?.body,
	);
	check('book: the buy, priced', byId(book, 'buyFeature')?.body === 'BONUS costs 100× the bet and starts the feature straight away.', byId(book, 'buyFeature')?.body); // prettier-ignore
	check('no expanding symbol ⇒ no block', !byId(plain, 'expandingSymbol') && !byId(plain, 'expandingSymbol.minReels')); // prettier-ignore

	const wilds = rules(
		make({
			expandingWilds: { symbols: ['W'] },
			growingWild: { symbol: 'W', reels: [1, 2, 3], freeSpinReels: [2], pattern: 'vertical' },
		}),
	);
	check('expanding wild block', byId(wilds, 'expandingWilds')?.icon === 'W');
	check(
		'growing wild: pattern and reels',
		byId(wilds, 'growingWild')?.body ===
			'When the growing Wild lands, it copies itself onto the cells above and below it before any win is counted. It lands on reels 2, 3 and 4. In Free Spins it lands on reel 3.',
		byId(wilds, 'growingWild')?.body,
	);
}

// --- 5. BONUSES, BUY AND ANTE ---------------------------------------------------------------------
{
	const classic = make({}, HOLD_AND_WIN_PRESETS.classic);
	const hw = rules(classic).filter((b) => b.id.startsWith('holdAndWin.'));
	check(
		'Hold and Win: a block per respin mode',
		hw.length === 1,
		rules(classic).map((b) => b.id),
	);
	check('…stating its respins and jackpots', !!hw[0] && /starts with \d+ respins/.test(hw[0].body) && hw[0].body.includes('Jackpots:'), hw[0]?.body); // prettier-ignore
	const potsHost = addPotsOverlay(make(), 'threePots');
	if (!potsHost.ok) throw new Error(potsHost.reason);
	const pots = byId(rules(potsHost.doc), 'pots');
	check('pots: one sentence per pot', !!pots && (pots.body.match(/pot;/g) ?? []).length >= 2, pots?.body); // prettier-ignore

	const modes = make({
		betModes: {
			base: { cost: 1, feature: true, buyBonus: false, rtp: 0.96, max_win: 5000 },
			bonus: { cost: 100, feature: false, buyBonus: true, rtp: 0.962, max_win: 20000 },
			ante: { cost: 1.25, feature: true, buyBonus: false, rtp: 0.961, max_win: 5000 },
		},
		betModePresentation: { ante: { kind: 'ante', text: { title: 'DOUBLE CHANCE' } } },
	});
	const all = rules(modes, ctx({ displayRTP: true, showBuyBonusPayback: true, showHighChancePayback: true })); // prettier-ignore
	check('buy block', byId(all, 'buyFeature')?.body === 'BONUS costs 100× the bet and starts the feature straight away.'); // prettier-ignore
	check('ante block', byId(all, 'ante')?.body === 'DOUBLE CHANCE raises the stake to 1.25× the bet for a higher chance of triggering the feature.', byId(all, 'ante')?.body); // prettier-ignore
	const disabled = rules(modes, ctx({ showBuyBonusPayback: true, disabledBuyFeature: true }));
	check('a disabled buy drops the buy block and its RTP', !byId(disabled, 'buyFeature') && !byId(disabled, 'buyRtp')); // prettier-ignore

	// --- operator gates
	check('no gate ⇒ no RTP', !byId(rules(modes), 'rtp'));
	check('displayRTP ⇒ RTP with its figure', same(byId(all, 'rtp')?.figure, { value: '96.50%' })); // prettier-ignore
	check('buy and ante RTP each on their own gate', !!byId(all, 'buyRtp') && !!byId(all, 'anteRtp') && !byId(rules(modes, ctx({ displayRTP: true })), 'buyRtp')); // prettier-ignore
	const money = rules(modes, ctx({ betRange: '€0.20 – €100.00', creditValue: '€0.01' }));
	check('bet range and credit value', same(byId(money, 'betRange')?.figure, { value: '€0.20 – €100.00' }) && !!byId(money, 'creditValue')); // prettier-ignore
	check('max win figure in the player\'s format, × BET', same(byId(all, 'maxWin')?.figure, { value: '5,000×', unit: 'BET' })); // prettier-ignore
	const noCap = rules(make({ betModes: { base: { cost: 1, feature: true, buyBonus: false, rtp: 0.96, max_win: 0 } } })); // prettier-ignore
	check('no cap ⇒ no MAX WIN block', !byId(noCap, 'maxWin'));
}

// --- 6. OVERRIDES ----------------------------------------------------------------------------------
{
	const generated = rules(make());
	const award = byId(generated, 'freeSpins.award');
	if (!award) throw new Error('no award block');
	const doc = make({
		info: {
			order: ['rules', 'custom-history', 'paytable'],
			sections: {
				paytable: { title: 'PAYS', blocks: { x: { body: 'dropped' } } },
				paylines: { hidden: true },
				rules: {
					blocks: {
						wild: { body: 'The Wild stands in for every paying symbol.', basis: gameInfoBasis(byId(generated, 'wild')!) }, // prettier-ignore
						lineWins: { hidden: true },
						maxWin: { heading: 'BIGGEST WIN' },
						scatter: { icon: 'H1' },
					},
					blockOrder: ['custom-1', 'maxWin'],
					custom: [{ id: 'custom-1', heading: 'ABOUT', body: 'A game by Invisible Wall.' }],
				},
				'custom-history': {
					custom: [{ id: 'custom-a', heading: 'LEGEND', body: 'Long ago…', icon: 'H1' }],
				},
			},
			customSections: [{ id: 'custom-history', title: 'STORY' }],
			theme: { fontFamily: ' Cinzel ', titleColor: '#FC0', textColor: 'nope' },
		},
	} as Partial<RawGameConfig>);
	const info = resolveGameInfo(doc, ctx());
	check('page order: authored first, the rest after', same(info.sections.map((s) => s.id), ['rules', 'custom-history', 'paytable']), info.sections.map((s) => s.id)); // prettier-ignore
	check('a page retitled', info.sections.find((s) => s.id === 'paytable')?.title === 'PAYS');
	const blocks = info.sections[0].blocks;
	check('block order: authored first, custom placed', same(blocks.slice(0, 2).map((b) => b.id), ['custom-1', 'maxWin']), blocks.map((b) => b.id)); // prettier-ignore
	check('a custom block is not generated', byId(blocks, 'custom-1')?.generated === false);
	const wild = byId(blocks, 'wild');
	check('a reword replaces the body and keeps the original', wild?.body === 'The Wild stands in for every paying symbol.' && wild?.original?.body === LEGACY_INFO_COPY.wild.body && wild.generated); // prettier-ignore
	check('a hidden block is gone', !byId(blocks, 'lineWins'));
	const maxWin = byId(blocks, 'maxWin');
	check('an override never changes a figure', maxWin?.heading === 'BIGGEST WIN' && same(maxWin?.figure, { value: '5,000×', unit: 'BET' })); // prettier-ignore
	check('an icon override', byId(blocks, 'scatter')?.icon === 'H1');
	const story = info.sections.find((s) => s.id === 'custom-history');
	check('a custom page with its blocks', story?.kind === 'rules' && story.title === 'STORY' && story.blocks[0]?.id === 'custom-a'); // prettier-ignore
	check('theme: trimmed font, expanded colour, junk dropped', same(info.theme, { fontFamily: 'Cinzel', titleColor: '#ffcc00' }), info.theme); // prettier-ignore
	check('math pages carry no text overrides', same(doc.info?.sections?.paytable, { title: 'PAYS' }), doc.info?.sections?.paytable); // prettier-ignore
	check('no issue on a clean override set', validateGameInfo(doc).length === 0, validateGameInfo(doc)); // prettier-ignore

	// --- normalizer
	check('normalize: nothing ⇒ undefined', normalizeGameInfoConfig({ sections: { rules: { blocks: { wild: {} } } }, order: [], theme: {} }) === undefined); // prettier-ignore
	check('normalize: idempotent', same(normalizeGameInfoConfig(doc.info), doc.info));
	const junk = normalizeGameInfoConfig({
		order: ['rules', 'rules', 7, ''],
		sections: { rules: { hidden: 'yes', blocks: { wild: { hidden: false, body: '   ' }, scatter: { hidden: true, basis: 'x' } }, custom: [{ id: 'nope', heading: 'A', body: 'B' }, { id: 'custom-1', heading: 'A', body: 'B' }, { id: 'custom-1', heading: 'C', body: 'D' }] } }, // prettier-ignore
		customSections: [{ id: 'custom-x' }, { id: 'custom-y', title: 'Y' }],
	});
	check('normalize: junk dropped, duplicates kept once, basis only beside a reword', same(junk, { order: ['rules'], sections: { rules: { blocks: { scatter: { hidden: true } }, custom: [{ id: 'custom-1', heading: 'A', body: 'B' }] } }, customSections: [{ id: 'custom-y', title: 'Y' }] }), junk); // prettier-ignore
	check('normalize: copy kept exactly (source-as-key)', normalizeGameInfoConfig({ sections: { rules: { blocks: { wild: { body: ' Spaced. ' } } } } })?.sections?.rules.blocks?.wild.body === ' Spaced. '); // prettier-ignore
	check('the normalizer drops info, withGameInfo carries it', normalizeGameConfigDoc({ ...LINES, info: { order: ['rules'] } })?.info === undefined && same(make({ info: { order: ['rules'] } } as Partial<RawGameConfig>).info, { order: ['rules'] })); // prettier-ignore

	// --- stale + required
	const stale = make({
		freeSpins: { awards: [{ count: 3, spins: 12 }] },
		info: { sections: { rules: { blocks: { 'freeSpins.award': { body: 'Three scatters: ten spins!', basis: gameInfoBasis(award) } } } } }, // prettier-ignore
	} as Partial<RawGameConfig>);
	const staleIssues = validateGameInfo(stale);
	check('a stale override warns (the award moved 10 → 12)', same(staleIssues.map((i) => `${i.severity}:${i.path}`), ['warning:info.sections.rules.blocks.freeSpins.award.basis']), staleIssues); // prettier-ignore
	const fresh = make({ info: { sections: { rules: { blocks: { 'freeSpins.award': { body: 'Three scatters: ten spins!', basis: gameInfoBasis(award) } } } } } } as Partial<RawGameConfig>); // prettier-ignore
	check('…and is quiet while the figure stands', validateGameInfo(fresh).length === 0);
	const hidden = make({
		info: { sections: { rules: { hidden: true, blocks: { maxWin: { hidden: true }, rtp: { hidden: true }, malfunction: { hidden: true }, nope: { body: 'x' } } } } }, // prettier-ignore
	} as Partial<RawGameConfig>);
	const refused = validateGameInfo(hidden).map((i) => `${i.severity}:${i.path}`);
	check('required blocks and the rules page cannot be hidden', same(refused, ['error:info.sections.rules.hidden', 'error:info.sections.rules.blocks.maxWin.hidden', 'error:info.sections.rules.blocks.rtp.hidden', 'error:info.sections.rules.blocks.malfunction.hidden', 'warning:info.sections.rules.blocks.nope']), refused); // prettier-ignore
	const shown = resolveGameInfo(hidden, ctx({ displayRTP: true }));
	check('…and the resolver shows them anyway', ['maxWin', 'rtp', 'malfunction'].every((id) => shown.sections.find((s) => s.id === 'rules')?.blocks.some((b) => b.id === id))); // prettier-ignore
	check('an unknown page warns', validateGameInfo(make({ info: { sections: { ghost: { title: 'X' } } } } as Partial<RawGameConfig>)).some((i) => i.path === 'info.sections.ghost')); // prettier-ignore
}

// --- 7. NO PLACEHOLDERS ---------------------------------------------------------
{
	const docs = [
		make(),
		make({}, bookOfThermopylaePreset()),
		make({}, HOLD_AND_WIN_PRESETS.classic),
		make({ winModel: { type: 'cluster', minCluster: 5, adjacency: 'orthogonal' } }),
	];
	const strings = docs.flatMap((d) =>
		resolveGameInfo(d, HARVEST_INFO_CTX).sections.flatMap((s) => [
			s.title,
			...s.blocks.flatMap((b) => [b.heading, b.body]),
		]),
	);
	check('no generated string carries a {placeholder}', strings.every((s) => !/\{[^}]*\}/.test(s)), strings.filter((s) => /\{/.test(s))); // prettier-ignore
}

console.log(failures ? `\n${failures} FAILED` : '\nall game-info checks passed');
process.exit(failures ? 1 : 0);
