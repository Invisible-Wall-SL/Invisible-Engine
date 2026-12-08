// Offline fixture for the in-game info pages generated from the config — `game-config`'s
// `resolveGameInfo` / `normalizeGameInfoConfig` / `validateGameInfo`
// (`docs/design/game-info-pages.md` Phases 1–2). The launcher's `harvestGameInfoText` is held by
// `apps/launcher-api/scripts/check-game-info-harvest.ts`, which the same gate runs.
//
//   pnpm check:game-info
//
// WHAT IT PROVES:
//   1. the page titles and the BET unit equal `engine-layout`'s HUD `UI_TEXT` keys (the rules copy
//      itself is one literal: `UI_INFO_RULES` is built from `LEGACY_INFO_COPY`);
//   2. PARITY: a lines doc with no `info` produces the rules page the coded overlay drew before this
//      module (pinned as fixed expected blocks) — same headings, bodies and figures, in the same
//      order — plus only additive blocks;
//   3. each kind says how its wins pay (lines / ways / cluster / scatter), and each feature its block:
//      the free-spins award (random range) and retrigger, the expanding symbol, expanding and growing
//      wilds, tumbles, Hold and Win, pots, buy and ante;
//   4. the operator gates add or drop the RTP, buy RTP, ante RTP, bet range and credit value blocks;
//   5. overrides reword, hide, reorder, add a block and a page — and never touch a figure; the
//      normalizer keeps the block sparse and drops junk;
//   6. a stale override is flagged and a required block (or the rules page) cannot be hidden;
//   7. no generated string carries a `{placeholder}`;
//   8. Phase 5: default pictures (only symbols the board deals), an old `icon` read as a symbol
//      picture, art / none pictures with size and side, the theme's colours, opacity and bottom per
//      layout, the validator's range and key checks, and the art keys the ship chain collects;
//   9. Phase 6A: the `image` picture kind — its file-name key, its own default size and side, the
//      keys the ship chain collects (shown blocks only), the shipped index as read, and the
//      unknown-image warning `/config` adds;
//  10. Phase 6B: a captured feature shot's key (`auto-<slug>.webp`) and the slug of a block id; a
//      shot as its rule's DEFAULT picture (`ctx.featureShots`) — the author's own picture or none
//      still wins, `info.autoShots: false` turns it off, and without shots in the context every
//      preset resolves exactly as before; the keys and symbols the ship chain then collects; and
//      the one reading of a project's and of a shipped index (`featureShotsFromIndex`).

import {
	UI_INFO_EXPANDING_SYMBOL_RULE,
	UI_TEXT,
	type UiInfoRule,
} from '../packages/engine-layout/src/lib/uiText.ts';
import {
	DEFAULT_LAYOUT_PROFILE,
	resolveBucketBox,
} from '../packages/constants-shared/layoutProfile.ts';
import { bookOfThermopylaePreset } from '../packages/game-config/src/bookOfPresets.ts';
import {
	HARVEST_INFO_CTX,
	LEGACY_INFO_COPY,
	WILD_COMBINATIONS_BODY,
	INFO_LAYOUT_HEIGHT,
	INFO_LAYOUT_KINDS,
	INFO_PAGE_BOTTOM_MAX,
	INFO_LAYOUT_WIDTH,
	INFO_PAGE_DEFAULT_BOTTOM,
	INFO_PAGE_DEFAULT_RIGHT,
	INFO_PAGE_HUD_MARGIN,
	INFO_PAGE_MIN_WIDTH_SHARE,
	INFO_STOCK_HUD_SIDE,
	INFO_STOCK_HUD_TOP,
	INFO_IMAGE_KEY,
	INFO_IMAGE_MAX_BYTES,
	INFO_IMAGE_MAX_COUNT,
	INFO_IMAGE_MAX_EDGE,
	INFO_SHOT_AUTO_PREFIX,
	featureShotsFromIndex,
	gameInfoArtRefs,
	gameInfoBasis,
	gameInfoImageRefs,
	gameInfoLineCounts,
	gameInfoPictureSymbols,
	infoPageBottom,
	infoPageBottomMax,
	infoPageRight,
	infoPageRightMax,
	infoPictureLayout,
	infoShotAutoKey,
	infoShotAutoSlug,
	isInfoImageKey,
	isInfoShotAutoKey,
	lineWinsCopy,
	normalizeGameInfoConfig,
	normalizeInfoShotsIndex,
	resolveGameInfo,
	unknownInfoImages,
	validateGameInfo,
	withoutInfoOverrides,
	type GameInfoBlock,
	type GameInfoContext,
} from '../packages/game-config/src/gameInfo.ts';
import {
	HOLD_AND_WIN_PRESETS,
	HOLD_AND_WIN_TEST_FIXTURES,
} from '../packages/game-config/src/holdAndWinPresets.ts';
import { normalizeGameConfigDoc } from '../packages/game-config/src/normalize.ts';
import { validateGameConfigDoc } from '../packages/game-config/src/validate.ts';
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
	return doc;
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

// --- 1. THE LEGACY COPY's HUD TWINS ---------------------------------------------------------
// The rules copy itself is ONE literal (`engine-layout`'s `UI_INFO_RULES` is built from
// `LEGACY_INFO_COPY`); the page titles and the BET unit are also HUD strings in `UI_TEXT`, so they
// must stay the same key there.
{
	const pairs: [string, unknown, unknown][] = [
		['BET unit', LEGACY_INFO_COPY.betUnit, UI_TEXT.bet],
		['PAYTABLE', LEGACY_INFO_COPY.payTable, UI_TEXT.payTable],
		['PAYLINES', LEGACY_INFO_COPY.payLines, UI_TEXT.payLines],
		['GAME RULES', LEGACY_INFO_COPY.gameRules, UI_TEXT.gameRules],
	];
	for (const [name, ours, theirs] of pairs) {
		check(`legacy copy "${name}" equals engine-layout's UI_TEXT`, same(ours, theirs), {
			ours,
			theirs,
		});
	}
}

// --- 2. PARITY WITH the rules page before this module -------------------------------------------
// The blocks the coded rules page had (`UI_INFO_RULES` and its siblings) keep their copy word for
// word and their figure beside the heading, in the same order, so their translations still match.
// Each case lists that page as it was: [id, the legacy copy, the figure].
{
	type Legacy = { heading: string; body: string };
	type Row = [string, Legacy, GameInfoBlock['figure']?];
	const L = LEGACY_INFO_COPY;
	const scatterPaysOnly = { heading: L.scatter.heading, body: L.scatterPaysOnly };
	const cap = { value: '5,000×', unit: L.betUnit };
	const parity = (name: string, doc: GameConfigDoc, expected: Row[], c = ctx()) => {
		const ours = rules(doc, c);
		const kept = ours.filter((b) => !ADDITIVE.has(b.id)).map((b) => [b.id, asRule(b)]);
		const want = expected.map(([id, copy, figure]) => [
			id,
			{ heading: copy.heading, body: copy.body, ...(figure ? { figure } : {}) },
		]);
		check(`parity: ${name}`, same(kept, want), { kept, want });
		return ours;
	};
	const base: Row[] = [
		['wild', L.wild],
		['scatter', L.scatter],
		['howWinsPay', L.paylines],
		['maxWin', L.maxWin, cap],
	];
	const plain = parity('default lines doc', make(), base);
	check(
		'…its additive blocks are award, retrigger, line wins and malfunction',
		same(
			plain.filter((b) => ADDITIVE.has(b.id)).map((b) => b.id),
			['freeSpins.award', 'freeSpins.retrigger', 'lineWins', 'malfunction'],
		),
		plain.map((b) => b.id),
	);
	check('…and malfunction closes the page', plain.at(-1)?.id === 'malfunction');
	parity('every operator figure on', make(), [...base, ['rtp', L.rtp, { value: '96.50%' }], ['betRange', L.betRange, { value: '€0.20 – €100.00' }], ['creditValue', L.creditValue, { value: '€0.01' }]], ctx({ displayRTP: true, showBuyBonusPayback: true, showHighChancePayback: true, betRange: '€0.20 – €100.00', creditValue: '€0.01' })); // prettier-ignore
	parity('free spins off', make({ freeSpins: { enabled: false } }), [base[0], ['scatter', scatterPaysOnly], base[2], base[3]]); // prettier-ignore
	parity('a departing trigger (4+ S)', make({ freeSpins: { triggerCount: 4 } }), [base[0], ['scatter', scatterPaysOnly], ['freeSpins', L.freeSpins, { value: '4+', unit: 'SCATTER' }], base[2], base[3]]); // prettier-ignore
	parity('a trigger on a role-less symbol (3+ H1)', make({ freeSpins: { triggerSymbol: 'H1' } }), [base[0], ['scatter', scatterPaysOnly], ['freeSpins', L.freeSpins, { value: '3+ H1' }], base[2], base[3]]); // prettier-ignore
	const noWild = make({
		paddingReels: { basegame: Array.from({ length: 5 }, () => reel(['H1', 'L1', 'S'])) },
	});
	parity('a wild kept in the dictionary but never dealt', noWild, base.slice(1));
	parity('the server declares the in-play set', make(), base.slice(1), ctx({ symbolsInPlay: ['H1', 'L1', 'S'] })); // prettier-ignore
	const book = make({}, bookOfThermopylaePreset());
	parity('the Book of Thermopylae preset (expanding symbol, buy)', book, [base[0], base[1], ['expandingSymbol', L.expandingSymbol], base[2], ['maxWin', L.maxWin, { value: '10,000×', unit: L.betUnit }], ['rtp', L.rtp, { value: '96.00%' }], ['buyRtp', L.buyRtp, { value: '96.00%' }]], ctx({ displayRTP: true, showBuyBonusPayback: true })); // prettier-ignore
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
		'lines: paytable, rules, paylines pages (INFO opens on the rules)',
		same(info, ['paytable', 'rules', 'paylines']),
		info,
	);
	const withPage = resolveGameInfo(make({ info: { customSections: [{ id: 'custom-story', title: 'STORY' }] } } as Partial<RawGameConfig>), ctx()).sections.map((s) => s.id); // prettier-ignore
	check('an author page sits after the rules, before the paylines', same(withPage, ['paytable', 'rules', 'custom-story', 'paylines']), withPage); // prettier-ignore
	check('lines: the WILD keeps the legacy line copy', byId(lines, 'wild')?.body === LEGACY_INFO_COPY.wild.body); // prettier-ignore
	const spinsDoc = make({
		modes: [
			{ id: 'base', board: 'reels' },
			{
				id: 'super',
				board: 'reels',
				label: 'SUPER',
				spins: { spins: 8, paylines: { '1': [1, 1, 1, 1, 1] } },
			},
		],
	} as Partial<RawGameConfig>);
	const counts = gameInfoLineCounts(spinsDoc);
	check('line counts: the base game and each lines spins mode', same(counts, [3, 1]), counts);
	check('line counts: a ways game has none', gameInfoLineCounts(make({ winModel: { type: 'ways', direction: 'ltr', minKind: 3 } })).length === 0); // prettier-ignore
	check(
		'line counts feed the LINE WINS copy',
		lineWinsCopy(3).body === byId(lines, 'lineWins')?.body,
	);

	const ways = rules(make({ winModel: { type: 'ways', direction: 'ltr', minKind: 3 } }));
	check(
		'ways: ways count and adjacency',
		byId(ways, 'howWinsPay')?.body ===
			'243 ways to win. Matching symbols on 3 or more adjacent reels, starting from the leftmost reel, pay in any row.',
		byId(ways, 'howWinsPay')?.body,
	);
	check('ways: the runtime\'s reconciled ways count wins', byId(rules(make({ winModel: { type: 'ways', direction: 'ltr', minKind: 3 } }), ctx({ waysCount: 1024 })), 'howWinsPay')?.body.startsWith('1024 ways to win.') === true); // prettier-ignore
	check('ways: the WILD completes combinations, not lines', byId(ways, 'wild')?.body === WILD_COMBINATIONS_BODY); // prettier-ignore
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
	check('a role-less trigger names its id', byId(h1, 'freeSpins.award')?.body === '4 or more H1 award 10 free spins.' && same(byId(h1, 'freeSpins.award')?.picture, { kind: 'symbol', id: 'H1' }), byId(h1, 'freeSpins.award')); // prettier-ignore

	const book = rules(make({}, bookOfThermopylaePreset()));
	check('book: retrigger +10 from its table', byId(book, 'freeSpins.retrigger')?.body === 'During Free Spins, 3 or more SCATTER award 10 more free spins.'); // prettier-ignore
	const unmigrated = make({ freeSpins: { expandingSymbol: {} } });
	check('an expanding symbol with no retrigger table (maybe an un-migrated Book-of game, +10) states no retrigger', !!byId(rules(unmigrated), 'expandingSymbol') && !byId(rules(unmigrated), 'freeSpins.retrigger'), rules(unmigrated).map((b) => b.id)); // prettier-ignore
	check('…its award is still stated', !!byId(rules(unmigrated), 'freeSpins.award'));
	const stated = make({ freeSpins: { expandingSymbol: {}, retriggerAwards: [{ count: 3, spins: 10 }] } }); // prettier-ignore
	check('…and a stated retrigger table is', byId(rules(stated), 'freeSpins.retrigger')?.body === 'During Free Spins, 3 or more SCATTER award 10 more free spins.'); // prettier-ignore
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
	check('expanding wild block', same(byId(wilds, 'expandingWilds')?.picture, { kind: 'symbol', id: 'W' })); // prettier-ignore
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
	check('…all fixed: one "× the total bet"', /Jackpots: MINI \d+×, .* the total bet\./.test(hw[0]?.body ?? ''), hw[0]?.body); // prettier-ignore
	check('…every coin sticks', hw[0]?.body.includes('Every coin and jackpot that lands stays in place.') === true); // prettier-ignore
	const hwOf = (raw: RawGameConfig) => rules(make({}, raw)).find((b) => b.id.startsWith('holdAndWin.'))?.body ?? ''; // prettier-ignore
	const progressive = hwOf(HOLD_AND_WIN_TEST_FIXTURES['pots-progressive']);
	check('progressive tiers: each fixed tier carries its own × the total bet', progressive.includes('Jackpots: MINI 15× the total bet, MINOR progressive, MAJOR progressive, GRAND progressive.'), progressive); // prettier-ignore
	const potsP = HOLD_AND_WIN_TEST_FIXTURES['pots-progressive'];
	const allProgressive = hwOf({ ...potsP, holdAndWin: { ...potsP.holdAndWin, jackpots: [{ name: 'MINI', multiplier: 15, fixed: false }, { name: 'GRAND', multiplier: 2000, fixed: false }] } } as RawGameConfig); // prettier-ignore
	check('all progressive', allProgressive.includes('Progressive jackpots: MINI, GRAND.'), allProgressive); // prettier-ignore
	const collectors = hwOf(HOLD_AND_WIN_PRESETS.collector);
	check('collectorsOnly: only collectors stay, the rest clears', collectors.includes('Only collectors stay in place; every other symbol clears after each respin.') && !collectors.includes('stays in place.'), collectors); // prettier-ignore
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
	check('an old doc\'s icon override reads as a symbol picture', same(byId(blocks, 'scatter')?.picture, { kind: 'symbol', id: 'H1' }), byId(blocks, 'scatter')); // prettier-ignore
	check('…and is stored as one', same(doc.info?.sections?.rules.blocks?.scatter, { picture: { kind: 'symbol', id: 'H1' } }), doc.info?.sections?.rules.blocks?.scatter); // prettier-ignore
	const story = info.sections.find((s) => s.id === 'custom-history');
	check('a custom page with its blocks', story?.kind === 'rules' && story.title === 'STORY' && story.blocks[0]?.id === 'custom-a' && same(story.blocks[0]?.picture, { kind: 'symbol', id: 'H1' })); // prettier-ignore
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
	check('the core normalizer keeps info, sparse', same(normalizeGameConfigDoc({ ...LINES, info: { order: ['rules'], theme: {} } })?.info, { order: ['rules'] }) && normalizeGameConfigDoc({ ...LINES, info: {} })?.info === undefined); // prettier-ignore
	check('the core validator reports info issues', validateGameConfigDoc(make({ info: { sections: { rules: { blocks: { maxWin: { hidden: true } } } } } } as Partial<RawGameConfig>)).some((i) => i.severity === 'error' && i.path === 'info.sections.rules.blocks.maxWin.hidden')); // prettier-ignore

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

// --- 8. PICTURES AND THE PAGE'S LOOK (Phase 5) -------------------------------------------------
{
	const plain = rules(make());
	const sym = (id: string) => ({ kind: 'symbol', id });
	check('default pictures: wild and scatter', same([byId(plain, 'wild')?.picture, byId(plain, 'scatter')?.picture], [sym('W'), sym('S')]), plain.map((b) => [b.id, b.picture])); // prettier-ignore
	check('the scatter triggers: SCATTER alone pictures it, not AWARD and RETRIGGER under it', !!byId(plain, 'freeSpins.award') && !!byId(plain, 'freeSpins.retrigger') && !byId(plain, 'freeSpins.award')?.picture && !byId(plain, 'freeSpins.retrigger')?.picture && plain.filter((b) => same(b.picture, sym('S'))).length === 1, plain.map((b) => [b.id, b.picture])); // prettier-ignore
	const h1Trigger = rules(make({ freeSpins: { triggerSymbol: 'H1', triggerCount: 4 } }));
	check('another trigger: FREE SPINS, AWARD and RETRIGGER picture it, SCATTER its own', same(['freeSpins', 'freeSpins.award', 'freeSpins.retrigger', 'scatter'].map((id) => byId(h1Trigger, id)?.picture), [sym('H1'), sym('H1'), sym('H1'), sym('S')]), h1Trigger.map((b) => [b.id, b.picture])); // prettier-ignore
	check('no default picture on the text-only blocks', ['howWinsPay', 'lineWins', 'maxWin', 'malfunction'].every((id) => !byId(plain, id)?.picture)); // prettier-ignore
	check(
		'no size or side unless authored',
		plain.every((b) => !b.pictureSize && !b.pictureSide),
	);
	const book = rules(make({}, bookOfThermopylaePreset()));
	check('book: the expanding symbol pictures the book (several candidates)', !!byId(book, 'expandingSymbol')?.picture, byId(book, 'expandingSymbol')); // prettier-ignore
	check('book: no picture on the buy', !byId(book, 'buyFeature')?.picture);
	const classic = rules(make({}, HOLD_AND_WIN_PRESETS.classic));
	const hw = classic.find((b) => b.id.startsWith('holdAndWin.'));
	check('Hold and Win pictures a coin symbol', hw?.picture?.kind === 'symbol', hw?.picture);
	const narrowed = rules(make(), ctx({ symbolsInPlay: ['H1', 'L1', 'S'] }));
	check('a symbol the board does not deal is never a default picture', !byId(narrowed, 'wild') && !byId(narrowed, 'expandingWilds')); // prettier-ignore
	const wildsOff = rules(make({ expandingWilds: { symbols: ['W'] } }), ctx({ symbolsInPlay: ['H1', 'L1', 'S'] })); // prettier-ignore
	check('…but a feature the config names keeps its picture when the in-play set is narrower: expanding wild', same(byId(wildsOff, 'expandingWilds')?.picture, sym('W')), byId(wildsOff, 'expandingWilds')); // prettier-ignore
	const growOff = rules(make({ growingWild: { symbol: 'W', reels: [1, 2, 3] } }), ctx({ symbolsInPlay: ['H1', 'L1', 'S'] })); // prettier-ignore
	check('…growing wild', same(byId(growOff, 'growingWild')?.picture, sym('W')), byId(growOff, 'growingWild')); // prettier-ignore
	const potsDoc = addPotsOverlay(make(), 'threePots');
	if (!potsDoc.ok) throw new Error(potsDoc.reason);
	const potToken = potsDoc.doc.coinOverlay?.meters?.[0]?.symbol ?? potsDoc.doc.coinOverlay?.pots?.[0]?.token; // prettier-ignore
	const potsBlock = byId(
		rules(potsDoc.doc, ctx({ symbolsInPlay: ['H1', 'L1', 'W', 'S'] })),
		'pots',
	);
	check('…pots: a token no strip deals', potsBlock?.picture?.kind === 'symbol' && !['H1', 'L1', 'W', 'S'].includes(potsBlock.picture.id), [potToken, potsBlock?.picture]); // prettier-ignore
	const h1Off = rules(make({ freeSpins: { triggerSymbol: 'H1', triggerCount: 4 } }), ctx({ symbolsInPlay: ['L1', 'W', 'S'] })); // prettier-ignore
	check('…the free spins trigger', same(byId(h1Off, 'freeSpins.award')?.picture, sym('H1')), byId(h1Off, 'freeSpins.award')); // prettier-ignore

	const ART = 'invisible_wall/demo/manifests/atlas_manifest_UI.json::coin_gold';
	const doc = make({
		info: {
			sections: {
				rules: {
					blocks: {
						wild: {
							picture: { kind: 'art', key: ART },
							pictureSize: 'large',
							pictureSide: 'above',
						},
						scatter: { picture: { kind: 'none' } },
						maxWin: { pictureSide: 'right', pictureSize: 'huge' },
						malfunction: { picture: { kind: 'symbol', id: 'L1' } },
					},
					custom: [{ id: 'custom-1', heading: 'A', body: 'B', picture: { kind: 'art', key: ART }, pictureSize: 'small', pictureSide: 'left' }, { id: 'custom-2', heading: 'C', body: 'D', picture: { kind: 'none' } }], // prettier-ignore
				},
			},
			theme: { headingColor: '#0f0', backgroundColor: '#FF69B4', backgroundAlpha: 0.7, bottom: { desktop: 240, portrait: 400, cinema: 5, tablet: -1, landscape: 'x' }, right: { landscape: 300, desktop: 120, cinema: 9, tablet: -4, portrait: 'x' } }, // prettier-ignore
		},
	} as Partial<RawGameConfig>);
	const blocks = rules(doc);
	check('an art picture with its size and side', same(byId(blocks, 'wild')?.picture, { kind: 'art', key: ART }) && byId(blocks, 'wild')?.pictureSize === 'large' && byId(blocks, 'wild')?.pictureSide === 'above' && byId(blocks, 'wild')?.body === byId(plain, 'wild')?.body, byId(blocks, 'wild')); // prettier-ignore
	check('none removes a default picture', !!byId(blocks, 'scatter') && !byId(blocks, 'scatter')?.picture); // prettier-ignore
	const sided = rules(make({ info: { sections: { rules: { blocks: { wild: { pictureSide: 'right', pictureSize: 'huge' } } } } } } as Partial<RawGameConfig>)); // prettier-ignore
	check('a side alone keeps the default picture; a junk size is dropped', same(byId(sided, 'wild')?.picture, sym('W')) && byId(sided, 'wild')?.pictureSide === 'right' && !byId(sided, 'wild')?.pictureSize, byId(sided, 'wild')); // prettier-ignore
	check('a side on a block with no picture adds none', !byId(blocks, 'maxWin')?.picture && byId(blocks, 'maxWin')?.pictureSide === 'right'); // prettier-ignore
	check('a custom block\'s picture; none on a custom block is dropped', same(byId(blocks, 'custom-1')?.picture, { kind: 'art', key: ART }) && byId(blocks, 'custom-1')?.pictureSize === 'small' && !byId(blocks, 'custom-2')?.picture); // prettier-ignore
	const theme = resolveGameInfo(doc, ctx()).theme;
	check('theme: heading and background colours, alpha, bottom and right per known layout', same(theme, { headingColor: '#00ff00', backgroundColor: '#ff69b4', backgroundAlpha: 0.7, bottom: { desktop: 240, portrait: 400 }, right: { desktop: 120, landscape: 300 } }), theme); // prettier-ignore
	check('infoPageBottom: authored, else the stop above the stock HUD', infoPageBottom(theme.bottom, 'desktop') === 240 && infoPageBottom(theme.bottom, 'landscape') === INFO_PAGE_DEFAULT_BOTTOM.landscape && infoPageBottom(undefined, 'portrait') === INFO_PAGE_DEFAULT_BOTTOM.portrait); // prettier-ignore
	check('the bottom limit is per layout: half the box, and never past the ceiling', same(INFO_LAYOUT_KINDS.map((kind) => infoPageBottomMax(kind)), [540, 540, 900, 900]) && INFO_PAGE_BOTTOM_MAX === 900 && infoPageBottomMax('desktop', 1440) === 720 && infoPageBottomMax('portrait', 2400) === 900, INFO_LAYOUT_KINDS.map((kind) => infoPageBottomMax(kind))); // prettier-ignore
	check('…measured against the default profile\'s boxes', INFO_LAYOUT_KINDS.every((kind) => INFO_LAYOUT_HEIGHT[kind] === resolveBucketBox(DEFAULT_LAYOUT_PROFILE, kind).height)); // prettier-ignore
	check('every default bottom is inside its layout\'s limit', INFO_LAYOUT_KINDS.every((kind) => INFO_PAGE_DEFAULT_BOTTOM[kind] <= infoPageBottomMax(kind))); // prettier-ignore
	check('infoPageBottom clamps a stored value: too high, negative, and against the box on screen', infoPageBottom({ desktop: 900 }, 'desktop') === 540 && infoPageBottom({ portrait: 5000 }, 'portrait') === 900 && infoPageBottom({ tablet: -40 }, 'tablet') === 0 && infoPageBottom({ desktop: 900 }, 'desktop', 1440) === 720 && infoPageBottom({ desktop: 300 }, 'desktop', 400) === 200); // prettier-ignore
	// Measured on the lines dev game (stock config): the highest drawn edge of the coded HUD along the
	// bottom, in design px up from the standard layout's foot — desktop 253.5 and tablet 337.5 (the
	// readout boxes), landscape 272.5 (the MENU / BUY BONUS / − / + row), portrait 690 (the Win
	// readout). Re-measure when a `components-ui-pixi` `Layout*.svelte` moves, then change both.
	check('the stock HUD tops are the measured ones, rounded up', same(INFO_STOCK_HUD_TOP, { desktop: 254, landscape: 273, tablet: 338, portrait: 690 }), INFO_STOCK_HUD_TOP); // prettier-ignore
	check('the default bottoms clear the whole stock HUD: its top + the margin', INFO_PAGE_HUD_MARGIN === 24 && same(INFO_PAGE_DEFAULT_BOTTOM, { desktop: 278, landscape: 297, tablet: 362, portrait: 714 }) && INFO_LAYOUT_KINDS.every((kind) => INFO_PAGE_DEFAULT_BOTTOM[kind] === INFO_STOCK_HUD_TOP[kind] + INFO_PAGE_HUD_MARGIN), INFO_PAGE_DEFAULT_BOTTOM); // prettier-ignore
	check('…and leave the page more than half of every layout', INFO_LAYOUT_KINDS.every((kind) => INFO_LAYOUT_HEIGHT[kind] - INFO_PAGE_DEFAULT_BOTTOM[kind] > INFO_LAYOUT_HEIGHT[kind] * 0.6)); // prettier-ignore
	// Measured like the tops: the left edge of the landscape HUD's AUTO SPIN / BET / TURBO column is
	// 202.5 design px in from the standard layout's right edge, at 844×390, 932×380, 640×470 and
	// 740×480 alike (the column and the page share the box centred across the window).
	check('the stock HUD side column is the measured one, rounded up; no other layout has one', same(INFO_STOCK_HUD_SIDE, { desktop: 0, landscape: 203, tablet: 0, portrait: 0 }), INFO_STOCK_HUD_SIDE); // prettier-ignore
	check('the default right edge clears it by the margin, and is none where there is no column', same(INFO_PAGE_DEFAULT_RIGHT, { desktop: 0, landscape: 227, tablet: 0, portrait: 0 }) && INFO_PAGE_DEFAULT_RIGHT.landscape === INFO_STOCK_HUD_SIDE.landscape + INFO_PAGE_HUD_MARGIN, INFO_PAGE_DEFAULT_RIGHT); // prettier-ignore
	check('the right limit is per layout: the page keeps 60% of the width', INFO_PAGE_MIN_WIDTH_SHARE === 0.6 && same(INFO_LAYOUT_KINDS.map((kind) => infoPageRightMax(kind)), [768, 768, 768, 432]) && infoPageRightMax('landscape', 2400) === 960, INFO_LAYOUT_KINDS.map((kind) => infoPageRightMax(kind))); // prettier-ignore
	check('…measured against the default profile\'s boxes', INFO_LAYOUT_KINDS.every((kind) => INFO_LAYOUT_WIDTH[kind] === resolveBucketBox(DEFAULT_LAYOUT_PROFILE, kind).width)); // prettier-ignore
	check('every default right edge is inside its layout\'s limit, with room', INFO_LAYOUT_KINDS.every((kind) => INFO_PAGE_DEFAULT_RIGHT[kind] <= infoPageRightMax(kind) / 2)); // prettier-ignore
	check('infoPageRight: authored, else the default', infoPageRight(theme.right, 'landscape') === 300 && infoPageRight(theme.right, 'desktop') === 120 && infoPageRight(theme.right, 'tablet') === 0 && infoPageRight(undefined, 'landscape') === 227 && infoPageRight({ landscape: 0 }, 'landscape') === 0); // prettier-ignore
	check('infoPageRight clamps a stored value: too far in, negative, and against the box on screen', infoPageRight({ landscape: 1500 }, 'landscape') === 768 && infoPageRight({ portrait: 900 }, 'portrait') === 432 && infoPageRight({ tablet: -40 }, 'tablet') === 0 && infoPageRight({ desktop: 900 }, 'desktop', 1000) === 400); // prettier-ignore
	check('infoPictureLayout fills the defaults', same(infoPictureLayout({}), { pictureSize: 'medium', pictureSide: 'left' }) && same(infoPictureLayout({ pictureSide: 'above' }), { pictureSize: 'medium', pictureSide: 'above' })); // prettier-ignore
	check('normalize: idempotent with pictures and theme', same(normalizeGameInfoConfig(doc.info), doc.info)); // prettier-ignore
	check('a clean picture set validates', validateGameInfo(doc).length === 0, validateGameInfo(doc)); // prettier-ignore
	check('ship chain: every art picture, once, as sheet and frame', same(gameInfoArtRefs(doc), [{ assetKey: 'invisible_wall/demo/manifests/atlas_manifest_UI.json', region: 'coin_gold' }]), gameInfoArtRefs(doc)); // prettier-ignore
	check('…none without info', same(gameInfoArtRefs(make()), []));
	const art = (suffix: string) => ({ kind: 'art', key: `${ART}_${suffix}` });
	const unshown = make({ info: { sections: { rules: { blocks: { wild: { picture: art('shown') }, lineWins: { hidden: true, picture: art('hidden') }, nope: { picture: art('orphan') }, maxWin: { hidden: true, picture: art('required') } } } } } } as Partial<RawGameConfig>); // prettier-ignore
	check('…only what is shown: not a hidden block\'s, nor an override no block answers; a required block cannot hide', same(gameInfoArtRefs(unshown).map((r) => r.region).sort(), ['coin_gold_required', 'coin_gold_shown']), gameInfoArtRefs(unshown)); // prettier-ignore
	const hiddenPage = make({
		info: {
			customSections: [{ id: 'custom-story', title: 'STORY' }, { id: 'custom-gone', title: 'GONE' }], // prettier-ignore
			sections: {
				'custom-story': { custom: [{ id: 'custom-a', heading: 'A', body: 'B', picture: { kind: 'art', key: `${ART}_story` } }] }, // prettier-ignore
				'custom-gone': { hidden: true, custom: [{ id: 'custom-b', heading: 'A', body: 'B', picture: { kind: 'art', key: `${ART}_gone` } }, { id: 'custom-c', heading: 'A', body: 'B', picture: { kind: 'symbol', id: 'L1' } }] }, // prettier-ignore
			},
		},
	} as Partial<RawGameConfig>);
	check('…a hidden page ships none of its pictures', same(gameInfoArtRefs(hiddenPage).map((r) => r.region), ['coin_gold_story']), gameInfoArtRefs(hiddenPage)); // prettier-ignore
	check('the symbols pictured: defaults and hand-picked ones shown, in page order', same(gameInfoPictureSymbols(doc), ['L1']) && same(gameInfoPictureSymbols(make()), ['W', 'S']) && same(gameInfoPictureSymbols(hiddenPage), ['W', 'S']), [gameInfoPictureSymbols(doc), gameInfoPictureSymbols(make()), gameInfoPictureSymbols(hiddenPage)]); // prettier-ignore

	const bad = make({
		info: {
			sections: { rules: { blocks: { wild: { picture: { kind: 'art', key: 'coin_gold' } }, scatter: { picture: { kind: 'symbol', id: 'NOPE' } } } } }, // prettier-ignore
			theme: { backgroundAlpha: 1.5, bottom: { desktop: 2000 } },
		},
	} as Partial<RawGameConfig>);
	const issues = validateGameInfo(bad).map((i) => `${i.severity}:${i.path}`);
	check('validator: bottom too high, an unscoped art key, an unknown symbol', same(issues, ['error:info.theme.bottom.desktop', 'error:info.sections.rules.blocks.wild.picture', 'warning:info.sections.rules.blocks.scatter.picture']), issues); // prettier-ignore
	check('an unscoped art key is not shipped', same(gameInfoArtRefs(bad), []));
	check('normalize: an opacity is brought inside 0–1', bad.info?.theme?.backgroundAlpha === 1 && normalizeGameInfoConfig({ theme: { backgroundAlpha: -3 } })?.theme?.backgroundAlpha === 0 && normalizeGameInfoConfig({ theme: { backgroundAlpha: 0.4 } })?.theme?.backgroundAlpha === 0.4 && normalizeGameInfoConfig({ theme: { backgroundAlpha: 'x' } }) === undefined); // prettier-ignore
	const rawAlpha = { ...make(), info: { theme: { backgroundAlpha: 1.5 } } } as GameConfigDoc;
	check('…and the validator still refuses one a doc that was never normalized carries', same(validateGameInfo(rawAlpha).map((i) => i.path), ['info.theme.backgroundAlpha'])); // prettier-ignore
	const perLayout = (bottom: Record<string, number>) => validateGameInfo({ ...make(), info: { theme: { bottom } } } as GameConfigDoc).map((i) => i.path); // prettier-ignore
	const perLayoutRight = (right: Record<string, number>) => validateGameInfo({ ...make(), info: { theme: { right } } } as GameConfigDoc).map((i) => `${i.severity}:${i.path}`); // prettier-ignore
	check('validator: the right limit is each layout\'s own', same(perLayoutRight({ desktop: 769, landscape: 768, tablet: 768, portrait: 433 }), ['error:info.theme.right.desktop', 'error:info.theme.right.portrait']), perLayoutRight({ desktop: 769, landscape: 768, tablet: 768, portrait: 433 })); // prettier-ignore
	check('validator: the bottom limit is each layout\'s own', same(perLayout({ desktop: 541, landscape: 540, tablet: 900, portrait: 901 }), ['info.theme.bottom.desktop', 'info.theme.bottom.portrait']), perLayout({ desktop: 541, landscape: 540, tablet: 900, portrait: 901 })); // prettier-ignore
	const legacy = (over: Record<string, unknown>) => normalizeGameInfoConfig({ sections: { rules: { blocks: { wild: over } } } })?.sections?.rules.blocks?.wild; // prettier-ignore
	check('normalize: an unusable picture falls back to the old icon', same(legacy({ picture: { kind: 'video', id: 'x' }, icon: 'H1' }), { picture: sym('H1') }) && same(legacy({ picture: { kind: 'symbol', id: ' ' }, icon: 'H1' }), { picture: sym('H1') }) && same(legacy({ picture: { kind: 'art', key: '' }, icon: 'H1' }), { picture: sym('H1') }), legacy({ picture: { kind: 'video', id: 'x' }, icon: 'H1' })); // prettier-ignore
	check('…a usable picture wins over the icon, none stays none, and junk with no icon is nothing', same(legacy({ picture: sym('L1'), icon: 'H1' }), { picture: sym('L1') }) && same(legacy({ picture: { kind: 'none' }, icon: 'H1' }), { picture: { kind: 'none' } }) && legacy({ picture: { kind: 'video' } }) === undefined); // prettier-ignore
	const proto = make({ info: { sections: { rules: { blocks: { wild: { picture: { kind: 'symbol', id: 'toString' } }, scatter: { picture: { kind: 'symbol', id: 'constructor' } } } } } } } as Partial<RawGameConfig>); // prettier-ignore
	check('validator: a prototype key is not a symbol', same(validateGameInfo(proto).map((i) => `${i.severity}:${i.path}`), ['warning:info.sections.rules.blocks.wild.picture', 'warning:info.sections.rules.blocks.scatter.picture']), validateGameInfo(proto)); // prettier-ignore
}

// --- 9. IMAGE PICTURES (Phase 6A) ---------------------------------------------------------------
{
	const img = (key: string) => ({ kind: 'image', key });
	const good = ['shot.png', 'fs-trigger_2.webp', '0.jpg', `${'a'.repeat(63)}.png`];
	const bad = ['', 'Shot.png', 'shot.jpeg', 'shot.gif', '-shot.png', '_shot.png', 'a/b.png', '../b.png', 'shot.png ', 'shot', '.png', `${'a'.repeat(64)}.png`, 'shot.PNG', 'a b.png']; // prettier-ignore
	check('an image key is a plain lower-case file name: png, webp or jpg', good.every(isInfoImageKey) && !bad.some(isInfoImageKey) && !isInfoImageKey(7) && !isInfoImageKey(undefined) && INFO_IMAGE_KEY.test('shot.png'), [good.filter((k) => !isInfoImageKey(k)), bad.filter(isInfoImageKey)]); // prettier-ignore
	check('the limits: 24 images, 1 MB and 1600 px on the long edge each', INFO_IMAGE_MAX_COUNT === 24 && INFO_IMAGE_MAX_BYTES === 1_000_000 && INFO_IMAGE_MAX_EDGE === 1600); // prettier-ignore

	const doc = make({
		info: {
			customSections: [{ id: 'custom-story', title: 'STORY' }, { id: 'custom-gone', title: 'GONE' }], // prettier-ignore
			sections: {
				rules: {
					blocks: {
						wild: { picture: img('wild.png') },
						scatter: { picture: img('scatter.webp'), pictureSize: 'small', pictureSide: 'right' },
						lineWins: { hidden: true, picture: img('hidden.png') },
						nope: { picture: img('orphan.png') },
						maxWin: { hidden: true, picture: img('required.jpg') },
					},
					custom: [{ id: 'custom-1', heading: 'A', body: 'B', picture: img('wild.png'), pictureSide: 'left' }], // prettier-ignore
				},
				'custom-story': { custom: [{ id: 'custom-a', heading: 'A', body: 'B', picture: img('story.png') }] }, // prettier-ignore
				'custom-gone': { hidden: true, custom: [{ id: 'custom-b', heading: 'A', body: 'B', picture: img('gone.png') }] }, // prettier-ignore
			},
		},
	} as Partial<RawGameConfig>);
	const blocks = rules(doc);
	const wild = byId(blocks, 'wild');
	const scatter = byId(blocks, 'scatter');
	check('an image picture replaces a default one, with no size or side stored', same(wild?.picture, img('wild.png')) && !wild?.pictureSize && !wild?.pictureSide, wild); // prettier-ignore
	check('…and draws large, above', !!wild && same(infoPictureLayout(wild), { pictureSize: 'large', pictureSide: 'above' }), wild && infoPictureLayout(wild)); // prettier-ignore
	check('…a stored size and side win', !!scatter && same(infoPictureLayout(scatter), { pictureSize: 'small', pictureSide: 'right' }), scatter && infoPictureLayout(scatter)); // prettier-ignore
	const custom = byId(blocks, 'custom-1');
	check('…each alone keeps the other default', !!custom && same(infoPictureLayout(custom), { pictureSize: 'large', pictureSide: 'left' }) && same(infoPictureLayout({ picture: { kind: 'image', key: 'a.png' }, pictureSize: 'medium' }), { pictureSize: 'medium', pictureSide: 'above' }), custom && infoPictureLayout(custom)); // prettier-ignore
	check('symbol, art and no picture keep medium, left', [{ kind: 'symbol', id: 'W' } as const, { kind: 'art', key: 'a.json::b' } as const, { kind: 'none' } as const, undefined].every((picture) => same(infoPictureLayout({ picture }), { pictureSize: 'medium', pictureSide: 'left' }))); // prettier-ignore
	check('normalize: idempotent with image pictures', same(normalizeGameInfoConfig(doc.info), doc.info)); // prettier-ignore
	check('a clean image set validates', validateGameInfo(doc).filter((i) => i.path.endsWith('.picture')).length === 0, validateGameInfo(doc)); // prettier-ignore
	check('ship chain: the image keys shown, once each, in page order — not a hidden block\'s or page\'s, nor an orphan override\'s', same(gameInfoImageRefs(doc), ['wild.png', 'scatter.webp', 'required.jpg', 'story.png']), gameInfoImageRefs(doc)); // prettier-ignore
	check('…none without info, none on a game with symbol and art pictures only', same(gameInfoImageRefs(make()), []) && same(gameInfoImageRefs(make({ info: { sections: { rules: { blocks: { wild: { picture: { kind: 'art', key: 'x/y.json::z' } } } } } } } as Partial<RawGameConfig>)), [])); // prettier-ignore
	check('…and an image is neither an art ref nor a pictured symbol', same(gameInfoArtRefs(doc), []) && same(gameInfoPictureSymbols(doc), [])); // prettier-ignore

	const legacy = (over: Record<string, unknown>) => normalizeGameInfoConfig({ sections: { rules: { blocks: { wild: over } } } })?.sections?.rules.blocks?.wild; // prettier-ignore
	check('normalize: a malformed image key is dropped, falling back to the old icon', legacy({ picture: img('Shot.PNG') }) === undefined && legacy({ picture: img('../a.png') }) === undefined && legacy({ picture: { kind: 'image' } }) === undefined && same(legacy({ picture: img('a.gif'), icon: 'H1' }), { picture: { kind: 'symbol', id: 'H1' } })); // prettier-ignore
	check('…a well-formed one is kept, trimmed', same(legacy({ picture: img(' shot.png '), icon: 'H1' }), { picture: img('shot.png') })); // prettier-ignore
	const customRaw = normalizeGameInfoConfig({ sections: { rules: { custom: [{ id: 'custom-1', heading: 'A', body: 'B', picture: img('BAD.png') }, { id: 'custom-2', heading: 'A', body: 'B', picture: img('ok.jpg') }] } } })?.sections?.rules.custom; // prettier-ignore
	check('…on an author block too', !customRaw?.[0].picture && same(customRaw?.[1].picture, img('ok.jpg')), customRaw); // prettier-ignore

	const raw = { ...make(), info: { sections: { rules: { blocks: { wild: { picture: img('Shot.PNG') } }, custom: [{ id: 'custom-1', heading: 'A', body: 'B', picture: img('a/b.png') }] } } } } as GameConfigDoc; // prettier-ignore
	const issues = validateGameInfo(raw).map((i) => `${i.severity}:${i.path}`);
	check('validator: a malformed image key on a doc never normalized is an error at the picture', same(issues, ['error:info.sections.rules.blocks.wild.picture', 'error:info.sections.rules.custom.0.picture']), issues); // prettier-ignore
	check('…and is not shipped', same(gameInfoImageRefs(raw), []));

	const unknown = unknownInfoImages(doc, ['wild.png', 'story.png', 'unused.png']);
	check('unknownInfoImages: a warning at each stored image picture the project lacks', same(unknown.map((i) => `${i.severity}:${i.path}`), ['warning:info.sections.rules.blocks.scatter.picture', 'warning:info.sections.rules.blocks.lineWins.picture', 'warning:info.sections.rules.blocks.nope.picture', 'warning:info.sections.rules.blocks.maxWin.picture', 'warning:info.sections.custom-gone.custom.0.picture']) && unknown.every((i) => i.message.includes('not found in this project')), unknown); // prettier-ignore
	check('…none when every image is there, none for a malformed key, a symbol or an art picture', unknownInfoImages(doc, new Set(['wild.png', 'scatter.webp', 'hidden.png', 'orphan.png', 'required.jpg', 'story.png', 'gone.png'])).length === 0 && unknownInfoImages(raw, []).length === 0 && unknownInfoImages(make(), []).length === 0); // prettier-ignore

	const index = normalizeInfoShotsIndex({ 'a.png': { w: 1280, h: 720 }, 'b.webp': { w: 400.4, h: 300, bytes: 9 }, 'BAD.png': { w: 1, h: 1 }, 'c.png': { w: 0, h: 10 }, 'd.png': { w: '10', h: 10 }, 'e.png': null, 'f.png': { w: -5, h: 5 } }); // prettier-ignore
	check('the shipped index as read: well-formed keys with a positive size, nothing else', same(index, { 'a.png': { w: 1280, h: 720 }, 'b.webp': { w: 400, h: 300 } }), index); // prettier-ignore
	check('…and nothing at all from an empty or malformed one', normalizeInfoShotsIndex({}) === undefined && normalizeInfoShotsIndex(null) === undefined && normalizeInfoShotsIndex([]) === undefined && normalizeInfoShotsIndex({ 'x.png': {} }) === undefined); // prettier-ignore
}

// --- 10. FEATURE SHOTS (Phase 6B) ---------------------------------------------------------------
{
	const slugs: [string, string][] = [['freeSpins.award', 'freespins-award'], ['holdAndWin.holdAndWin', 'holdandwin-holdandwin'], ['wild', 'wild'], ['pots', 'pots'], ['holdAndWin.Hold & Win!', 'holdandwin-hold-win'], ['..a..b..', 'a-b'], ['a--b', 'a-b'], ['snake_case-id', 'snake_case-id'], ['ÉCLAT.bonus', 'clat-bonus']]; // prettier-ignore
	check('a block id slugs to lower case, - for anything else, no repeats, none at the ends', slugs.every(([id, slug]) => infoShotAutoSlug(id) === slug), slugs.map(([id]) => infoShotAutoSlug(id))); // prettier-ignore
	check('the key is auto-<slug>.webp', INFO_SHOT_AUTO_PREFIX === 'auto-' && infoShotAutoKey('freeSpins.award') === 'auto-freespins-award.webp' && infoShotAutoKey('holdAndWin.holdAndWin') === 'auto-holdandwin-holdandwin.webp'); // prettier-ignore
	const odd = ['', '...', '-', `holdAndWin.${'x'.repeat(200)}`, `${'a'.repeat(57)}.b`, `${'a'.repeat(56)}..bc`, 'İ', '日本語', '_', 'a\nb', '../../etc']; // prettier-ignore
	check('…always a valid image key, whatever the id: empty, all punctuation, far too long', [...slugs.map(([id]) => id), ...odd].every((id) => INFO_IMAGE_KEY.test(infoShotAutoKey(id)) && isInfoShotAutoKey(infoShotAutoKey(id))), odd.map(infoShotAutoKey).filter((k) => !INFO_IMAGE_KEY.test(k))); // prettier-ignore
	check('…a long id is cut to the 58 the key leaves a slug, with no - left at the cut', infoShotAutoSlug('x'.repeat(200)).length === 58 && infoShotAutoSlug(`${'a'.repeat(57)}.b`) === 'a'.repeat(57) && infoShotAutoKey('x'.repeat(200)).length === 5 + 58 + 5, [infoShotAutoSlug('x'.repeat(200)).length, infoShotAutoSlug(`${'a'.repeat(57)}.b`)]); // prettier-ignore
	check('…and an id with no usable character slugs to rule', ['', '...', '-', '日本語'].every((id) => infoShotAutoSlug(id) === 'rule') && infoShotAutoSlug('_') === '_'); // prettier-ignore
	check('slugging is idempotent', [...slugs.map(([id]) => id), ...odd].every((id) => infoShotAutoSlug(infoShotAutoSlug(id)) === infoShotAutoSlug(id))); // prettier-ignore
	check('isInfoShotAutoKey: a well-formed key under the prefix, nothing else', isInfoShotAutoKey('auto-wild.webp') && isInfoShotAutoKey('auto-wild.png') && !isInfoShotAutoKey('wild.webp') && !isInfoShotAutoKey('automatic.png') && !isInfoShotAutoKey('auto-Wild.webp') && !isInfoShotAutoKey('auto-wild.gif') && !isInfoShotAutoKey('x/auto-wild.webp') && !isInfoShotAutoKey(undefined) && !isInfoShotAutoKey(7)); // prettier-ignore

	// A shot is its rule's default picture.
	const img = (key: string) => ({ kind: 'image', key });
	const sym = (id: string) => ({ kind: 'symbol', id });
	const SHOTS = { wild: infoShotAutoKey('wild'), lineWins: infoShotAutoKey('lineWins'), 'freeSpins.award': infoShotAutoKey('freeSpins.award'), ghost: 'auto-ghost.webp', scatter: 'Bad Key.PNG', toString: 'auto-tostring.webp' }; // prettier-ignore
	const shot = ctx({ featureShots: SHOTS });
	const plain = rules(make());
	const shown = rules(make(), shot);
	check('a rule with a shot defaults to it: in place of its symbol, and where it had no picture', same(['wild', 'lineWins', 'freeSpins.award'].map((id) => byId(shown, id)?.picture), [img('auto-wild.webp'), img('auto-linewins.webp'), img('auto-freespins-award.webp')]), shown.map((b) => [b.id, b.picture])); // prettier-ignore
	check('…drawn large, above, with no size or side stored', ['wild', 'lineWins'].every((id) => { const b = byId(shown, id); return !!b && !b.pictureSize && !b.pictureSide && same(infoPictureLayout(b), { pictureSize: 'large', pictureSide: 'above' }); })); // prettier-ignore
	check('…a rule without one keeps its default, a malformed key is no shot, and a shot for a rule the game lacks adds none', same(byId(shown, 'scatter')?.picture, sym('S')) && !byId(shown, 'maxWin')?.picture && !byId(shown, 'ghost') && shown.length === plain.length, shown.map((b) => [b.id, b.picture])); // prettier-ignore
	const strip = (blocks: GameInfoBlock[]) => blocks.map(({ picture: _picture, ...rest }) => rest);
	check('…and nothing but the picture moves: ids, order, text and figures', same(strip(shown), strip(plain))); // prettier-ignore
	check('a shot keyed by an inherited name is not picked up', !byId(rules(make(), ctx({ featureShots: Object.create({ wild: 'auto-wild.webp' }) })), 'wild')?.picture?.kind.startsWith('image')); // prettier-ignore

	const over = (blocks: Record<string, unknown>, info: Record<string, unknown> = {}) => make({ info: { ...info, sections: { rules: { blocks } } } } as Partial<RawGameConfig>); // prettier-ignore
	const ART = 'invisible_wall/demo/manifests/atlas_manifest_UI.json::coin_gold';
	const authored = over({ wild: { picture: sym('L1') }, lineWins: { picture: { kind: 'none' } }, 'freeSpins.award': { picture: { kind: 'art', key: ART } } }); // prettier-ignore
	const won = rules(authored, shot);
	check('the author\'s own picture wins over the shot: a symbol, an art region', same(byId(won, 'wild')?.picture, sym('L1')) && same(byId(won, 'freeSpins.award')?.picture, { kind: 'art', key: ART }), won.map((b) => [b.id, b.picture])); // prettier-ignore
	check('…and so does "no picture"', !!byId(won, 'lineWins') && !byId(won, 'lineWins')?.picture);
	check('…resolving exactly as it does without shots', same(['wild', 'lineWins', 'freeSpins.award'].map((id) => byId(won, id)), ['wild', 'lineWins', 'freeSpins.award'].map((id) => byId(rules(authored), id)))); // prettier-ignore
	const sized = rules(over({ wild: { pictureSize: 'small', pictureSide: 'right' }, lineWins: { heading: 'LINES' } }), shot); // prettier-ignore
	check('a stored size and side, or a rewording, keep the shot', same(byId(sized, 'wild')?.picture, img('auto-wild.webp')) && same(infoPictureLayout(byId(sized, 'wild')!), { pictureSize: 'small', pictureSide: 'right' }) && same(byId(sized, 'lineWins')?.picture, img('auto-linewins.webp')) && byId(sized, 'lineWins')?.heading === 'LINES', [byId(sized, 'wild'), byId(sized, 'lineWins')]); // prettier-ignore
	const picked = rules(over({ scatter: { picture: img('auto-wild.webp') } }), shot);
	check('a shot can be picked by hand for another rule', same(byId(picked, 'scatter')?.picture, img('auto-wild.webp')) && same(byId(picked, 'wild')?.picture, img('auto-wild.webp'))); // prettier-ignore

	const off = make({ info: { autoShots: false } } as Partial<RawGameConfig>);
	check('info.autoShots: false — every rule keeps its symbol default', off.info?.autoShots === false && same(rules(off, shot), plain), rules(off, shot).map((b) => [b.id, b.picture])); // prettier-ignore
	const offPicked = rules(over({ scatter: { picture: img('auto-wild.webp') } }, { autoShots: false }), shot); // prettier-ignore
	check('…a shot picked by hand still shows', same(byId(offPicked, 'scatter')?.picture, img('auto-wild.webp')) && same(byId(offPicked, 'wild')?.picture, sym('W'))); // prettier-ignore
	const norm = (raw: unknown) => normalizeGameInfoConfig(raw);
	check('normalize: autoShots is stored only when false', same(norm({ autoShots: false }), { autoShots: false }) && [true, 0, 'false', null, 'no', {}].every((v) => norm({ autoShots: v }) === undefined) && same(norm({ autoShots: true, theme: { titleColor: '#fff' } }), { theme: { titleColor: '#ffffff' } }) && same(norm(norm({ autoShots: false, order: ['rules'] })), { order: ['rules'], autoShots: false })); // prettier-ignore
	check('validator: a clean switch says nothing; a value that is no boolean is an error', validateGameInfo(off).length === 0 && same(validateGameInfo({ ...make(), info: { autoShots: 'no' } } as unknown as GameConfigDoc).map((i) => `${i.severity}:${i.path}`), ['error:info.autoShots'])); // prettier-ignore
	const stripped = withoutInfoOverrides(over({ wild: { heading: 'JOKER', picture: sym('L1') } }, { autoShots: false, theme: { titleColor: '#ffffff' } })); // prettier-ignore
	check('withoutInfoOverrides: the generator\'s doc — no override, the switch kept', same(stripped.info, { autoShots: false }) && same(rules(stripped, shot), plain) && !('info' in withoutInfoOverrides(over({ wild: { heading: 'JOKER' } }))) && withoutInfoOverrides(make()).info === undefined); // prettier-ignore

	// Without shots in the context nothing changes, for every preset this fixture resolves.
	const presets: [string, GameConfigDoc][] = [
		['lines', make()],
		['lines + overrides', authored],
		['book', make({}, bookOfThermopylaePreset())],
		...Object.entries(HOLD_AND_WIN_PRESETS).map(([name, raw]): [string, GameConfigDoc] => [`holdAndWin ${name}`, make({}, raw)]), // prettier-ignore
		...Object.entries(HOLD_AND_WIN_TEST_FIXTURES).map(([name, raw]): [string, GameConfigDoc] => [`holdAndWin fixture ${name}`, make({}, raw)]), // prettier-ignore
		['ways', make({ winModel: { type: 'ways', minKind: 3 } })],
		['cluster', make({ winModel: { type: 'cluster', minCluster: 5, adjacency: 'orthogonal' } })],
		['scatter', make({ winModel: { type: 'scatter', minCount: 8 } })],
	];
	const contexts = [ctx(), ctx({ displayRTP: true }), HARVEST_INFO_CTX];
	const resolved = (doc: GameConfigDoc, c: GameInfoContext) => JSON.stringify(resolveGameInfo(doc, c)); // prettier-ignore
	const moved = presets.flatMap(([name, doc]) =>
		contexts.flatMap(
			(c, i) =>
			[{}, { featureShots: undefined }, { featureShots: {} }, { featureShots: { ghost: 'auto-ghost.webp' } }].some((extra) => resolved(doc, { ...c, ...extra }) !== resolved(doc, c)) ? [`${name}#${i}`] : [], // prettier-ignore
		),
	);
	check(`no shots in the context ⇒ the same pages, on ${presets.length} presets × ${contexts.length} contexts`, presets.length >= 8 && moved.length === 0, moved); // prettier-ignore
	const everyShot = (doc: GameConfigDoc) => Object.fromEntries(rules(doc, HARVEST_INFO_CTX).map((b) => [b.id, infoShotAutoKey(b.id)])); // prettier-ignore
	const text = (doc: GameConfigDoc, c: GameInfoContext) => JSON.stringify(resolveGameInfo(doc, c).sections.map((s) => [s.id, s.title, s.blocks.map((b) => [b.id, b.heading, b.body, b.figure, b.original])])); // prettier-ignore
	check('…and a shot for every rule moves no text on any of them (pictures carry no text)', presets.every(([, doc]) => text(doc, { ...HARVEST_INFO_CTX, featureShots: everyShot(doc) }) === text(doc, HARVEST_INFO_CTX))); // prettier-ignore
	check('…while every generated rule the author left alone then shows its shot', presets.every(([, doc]) => rules(doc, { ...HARVEST_INFO_CTX, featureShots: everyShot(doc) }).every((b) => !b.generated || !!doc.info?.sections?.rules?.blocks?.[b.id]?.picture || same(b.picture, img(infoShotAutoKey(b.id)))))); // prettier-ignore

	// What ships.
	const shots = { featureShots: SHOTS };
	check('ship chain: with the shots, the keys shown rules default to — in page order, on a game with no info at all', same(gameInfoImageRefs(make(), shots), ['auto-wild.webp', 'auto-freespins-award.webp', 'auto-linewins.webp']) && same(gameInfoImageRefs(make()), []) && same(gameInfoImageRefs(make(), {}), []), gameInfoImageRefs(make(), shots)); // prettier-ignore
	check('…not a rule\'s whose picture the author replaced or removed', same(gameInfoImageRefs(authored, shots), []) && same(gameInfoImageRefs(authored), []), gameInfoImageRefs(authored, shots)); // prettier-ignore
	const hid = over({ wild: { hidden: true }, lineWins: { hidden: true, picture: img('own.png') }, maxWin: { picture: img('max.png') } }); // prettier-ignore
	check('…nor a hidden rule\'s; a hand-picked image ships beside the defaults', same(gameInfoImageRefs(hid, shots), ['auto-freespins-award.webp', 'max.png']) && same(gameInfoImageRefs(hid), ['max.png']), gameInfoImageRefs(hid, shots)); // prettier-ignore
	check('…none with the switch off, bar what a rule picks by hand', same(gameInfoImageRefs(off, shots), []) && same(gameInfoImageRefs(over({ scatter: { picture: img('auto-wild.webp') } }, { autoShots: false }), shots), ['auto-wild.webp'])); // prettier-ignore
	check('…a shot two rules show ships once', same(gameInfoImageRefs(over({ scatter: { picture: img('auto-wild.webp') } }), shots), ['auto-wild.webp', 'auto-freespins-award.webp', 'auto-linewins.webp'])); // prettier-ignore
	check('the symbols pictured: a rule that defaults to its shot no longer pictures its symbol', same(gameInfoPictureSymbols(make()), ['W', 'S']) && same(gameInfoPictureSymbols(make(), shots), ['S']) && same(gameInfoPictureSymbols(off, shots), ['W', 'S']) && same(gameInfoPictureSymbols(authored, shots), ['L1', 'S']), [gameInfoPictureSymbols(make(), shots), gameInfoPictureSymbols(off, shots), gameInfoPictureSymbols(authored, shots)]); // prettier-ignore
	check('…and the art refs are the author\'s alone', same(gameInfoArtRefs(authored).map((r) => r.region), ['coin_gold']) && same(gameInfoArtRefs(make()), [])); // prettier-ignore

	// The one reading of an index.
	const index = {
		'auto-wild.webp': { w: 800, h: 450, bytes: 9, source: 'capture', block: 'wild', capturedAt: '2026-12-01T10:00:00.000Z' }, // prettier-ignore
		'auto-wild-old.webp': { w: 800, h: 450, bytes: 9, source: 'capture', block: 'wild', capturedAt: '2026-11-01T10:00:00.000Z' }, // prettier-ignore
		'auto-wild-undated.webp': { w: 800, h: 450, bytes: 9, source: 'capture', block: 'wild' },
		'upload.png': { w: 10, h: 10, bytes: 9, source: 'upload', block: 'scatter' },
		'auto-loose.webp': { w: 10, h: 10, bytes: 9, source: 'capture' },
		'auto-b.webp': { w: 10, h: 10, bytes: 9, source: 'capture', block: 'pots', capturedAt: '2026-12-01T10:00:00.000Z' }, // prettier-ignore
		'auto-a.webp': { w: 10, h: 10, bytes: 9, source: 'capture', block: 'pots', capturedAt: '2026-12-01T10:00:00.000Z' }, // prettier-ignore
		'Bad.PNG': { w: 10, h: 10, bytes: 9, source: 'capture', block: 'lineWins' },
		'auto-fs.webp': { w: 10, h: 10, bytes: 9, source: 'capture', block: 'freeSpins.award', capturedAt: 'yesterday' }, // prettier-ignore
	};
	const map = featureShotsFromIndex(index);
	check('featureShotsFromIndex: a capture naming its block; never an upload, a capture with no block or a malformed key', same(Object.keys(map).sort(), ['freeSpins.award', 'pots', 'wild']) && map['freeSpins.award'] === 'auto-fs.webp', map); // prettier-ignore
	check('…two captures of one rule: the newest wins, an undated one loses, the lower key breaks a tie', map.wild === 'auto-wild.webp' && map.pots === 'auto-a.webp', map); // prettier-ignore
	const reversed = Object.fromEntries(Object.entries(index).reverse());
	check('…whatever order the index lists them in', same(featureShotsFromIndex(reversed), map) && same(Object.keys(featureShotsFromIndex(reversed)), Object.keys(map))); // prettier-ignore
	check('…nothing from no index', same(featureShotsFromIndex(undefined), {}) && same(featureShotsFromIndex(null), {}) && same(featureShotsFromIndex({}), {}) && same(featureShotsFromIndex({ 'a.png': null } as never), {})); // prettier-ignore
	const shipped = normalizeInfoShotsIndex({ 'auto-wild.webp': { w: 800, h: 450, block: 'wild' }, 'own.png': { w: 10, h: 10 }, 'x.png': { w: 10, h: 10, block: '' }, 'y.png': { w: 10, h: 10, block: 7 } }); // prettier-ignore
	check('the shipped index keeps a shot\'s block, and an entry without one exactly as it was', same(shipped, { 'auto-wild.webp': { w: 800, h: 450, block: 'wild' }, 'own.png': { w: 10, h: 10 }, 'x.png': { w: 10, h: 10 }, 'y.png': { w: 10, h: 10 } }), shipped); // prettier-ignore
	check('…and reads back as the same map: a shipped entry states no source, its block is the claim', same(featureShotsFromIndex(shipped), { wild: 'auto-wild.webp' }) && same(byId(rules(make(), ctx({ featureShots: featureShotsFromIndex(shipped) })), 'wild')?.picture, img('auto-wild.webp'))); // prettier-ignore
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
