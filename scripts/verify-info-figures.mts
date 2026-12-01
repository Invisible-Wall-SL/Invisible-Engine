// Offline fixture for the info page's RTP + max-win figures — `game-config`'s `infoPageFigures`
// (which figures, formatted, and the operator's RTP gate), the rules page `resolveGameInfo` builds
// from them, and `engine-layout`'s legacy rules copy (the localization harvest).
//
//   pnpm check:info-figures
//
// WHAT IT PROVES:
//   1. RTP is stated ONLY when the operator allows it (`displayRTP`, from `showTheoreticalPayback`),
//      from the config's `rtp`, else the base mode's; a fraction prints as a percentage;
//   2. the max win comes from the BASE bet mode, not a buy mode, in the game's number format;
//   3. a figure rides BESIDE the heading, so every existing heading and body — and its translations —
//      is untouched, and an unstated figure leaves the page exactly as it was;
//   4. the operator's per-mode paybacks (buy / ante "high chance") and money blocks (bet range,
//      credit value) appear only when their own flag is stated, each after the RTP block;
//   5. free spins OFF, or a trigger other than 3 scatters, drops the SCATTER rule's free-spins
//      promise (a departing trigger also adds a FREE SPINS block, its count and symbol as the
//      figure), while the default leaves the page byte-identical;
//   6. a game that deals no wild drops the WILD rule and leaves every other rule as it was, while a
//      wild in play (or the option unstated) leaves the page byte-identical;
//   6b. a game whose free spins draw an expanding symbol gains its block after the free-spins rules
//      (and only then — off, or no free spins, the page is byte-identical);
//   7. no rules string carries a `{placeholder}`: the i18n resolver compiles a message with no values
//      by BLANKING its placeholders (a first cut shipped "The maximum win is × the total bet" that
//      way), and every new string is harvested for /localization.

import {
	UI_INFO_EXPANDING_SYMBOL_RULE,
	UI_INFO_FREE_SPINS_RULE,
	UI_INFO_OPERATOR_RULES,
	UI_INFO_RULES,
	UI_INFO_RTP_RULE,
	UI_INFO_SCATTER_PAYS_ONLY_BODY,
	UI_TEXT,
	collectUiTextStrings,
} from '../packages/engine-layout/src/lib/uiText.ts';
import { resolveGameInfo, type GameInfoContext } from '../packages/game-config/src/gameInfo.ts';
import { formatRtp, infoPageFigures } from '../packages/game-config/src/infoFigures.ts';
import type { GameConfigDoc } from '../packages/game-config/src/types.ts';

let failures = 0;
const check = (name: string, ok: boolean, extra = '') => {
	if (!ok) failures += 1;
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const en = (n: number) => new Intl.NumberFormat('en-US').format(n);
const de = (n: number) => new Intl.NumberFormat('de-DE').format(n);

const doc = (over: Partial<GameConfigDoc> = {}): GameConfigDoc =>
	({
		version: 1,
		providerName: '',
		gameName: '',
		gameID: '',
		rtp: 0.965,
		numReels: 5,
		numRows: [3, 3, 3, 3, 3],
		betModes: {
			bonus: { cost: 100, feature: false, buyBonus: true, rtp: 0.962, max_win: 20000 },
			base: { cost: 1, feature: true, buyBonus: false, rtp: 0.96, max_win: 5000 },
		},
		paylines: {},
		symbols: {},
		paddingReels: {},
		...over,
	}) as GameConfigDoc;

// --- 1. RTP -------------------------------------------------------------------------------------
{
	check('RTP hidden unless the operator allows it', infoPageFigures(doc(), false, en).rtp === undefined); // prettier-ignore
	check('RTP from the config, as a percentage', infoPageFigures(doc(), true, en).rtp === '96.50%');
	check('no config rtp ⇒ the base mode rtp', infoPageFigures(doc({ rtp: 0 }), true, en).rtp === '96.00%'); // prettier-ignore
	check('a value already in percent is not multiplied', formatRtp(96.2) === '96.20%');
	check('no rtp anywhere ⇒ no RTP figure', infoPageFigures(doc({ rtp: 0, betModes: {} }), true, en).rtp === undefined); // prettier-ignore
}

// --- 2. MAX WIN ----------------------------------------------------------------------------------
{
	check('max win from the BASE mode, not the buy', infoPageFigures(doc(), false, en).maxWin === '5,000'); // prettier-ignore
	check('…in the game locale', infoPageFigures(doc(), false, de).maxWin === '5.000');
	check('no bet modes ⇒ no max-win figure', infoPageFigures(doc({ betModes: {} }), false, en).maxWin === undefined); // prettier-ignore
}

// --- 2b. PER-MODE PAYBACKS ----------------------------------------------------------------------
{
	const withAnte = doc({
		betModes: {
			base: { cost: 1, feature: true, buyBonus: false, rtp: 0.96, max_win: 5000 },
			bonus: { cost: 100, feature: false, buyBonus: true, rtp: 0.962, max_win: 20000 },
			super: { cost: 200, feature: false, buyBonus: true, rtp: 0.966, max_win: 20000 },
			ante: { cost: 1.25, feature: true, buyBonus: false, rtp: 0.961, max_win: 5000 },
		},
		betModePresentation: { ante: { kind: 'ante' } },
	} as Partial<GameConfigDoc>);
	const none = infoPageFigures(withAnte, true, en);
	check('no gates ⇒ no buy or ante figure', none.buyRtp === undefined && none.anteRtp === undefined); // prettier-ignore
	const both = infoPageFigures(withAnte, false, en, { buy: true, ante: true });
	check('buy RTP spans every buy mode', both.buyRtp === '96.20% – 96.60%', both.buyRtp);
	check('ante RTP from the ante mode', both.anteRtp === '96.10%', both.anteRtp);
	check('…independent of the theoretical-payback gate', both.rtp === undefined);
	const one = infoPageFigures(doc(), false, en, { buy: true });
	check('one buy mode ⇒ one figure', one.buyRtp === '96.20%', one.buyRtp);
	check('an ante gate with no ante mode ⇒ absent', infoPageFigures(doc(), false, en, { ante: true }).anteRtp === undefined); // prettier-ignore
	check('a buy mode with no rtp ⇒ absent', infoPageFigures(doc({ betModes: { base: { cost: 1, feature: true, buyBonus: false, rtp: 0.96, max_win: 1 }, bonus: { cost: 100, feature: false, buyBonus: true, rtp: 0, max_win: 1 } } } as Partial<GameConfigDoc>), false, en, { buy: true }).buyRtp === undefined); // prettier-ignore
}

// --- 3. THE RULES PAGE (`resolveGameInfo` on a lines doc) ----------------------------------------
{
	const reel = (names: string[]) => names.map((name) => ({ name }));
	const strips = (names: string[]) => Array.from({ length: 5 }, () => reel(names));
	const lines = (over: Partial<GameConfigDoc> = {}): GameConfigDoc =>
		doc({
			paylines: { '1': [1, 1, 1, 1, 1], '2': [0, 0, 0, 0, 0] },
			symbols: {
				H1: { paytable: [{ '3': 5 }, { '4': 20 }, { '5': 100 }] },
				W: { paytable: [{ '5': 500 }], special_properties: ['wild'] },
				S: { special_properties: ['scatter'] },
			},
			paddingReels: { basegame: strips(['H1', 'W', 'S']), freegame: strips(['H1', 'W', 'S']) },
			...over,
		} as Partial<GameConfigDoc>);
	const ctx = (over: Partial<GameInfoContext> = {}): GameInfoContext => ({ displayRTP: false, formatNumber: en, ...over }); // prettier-ignore
	const page = (d: GameConfigDoc, c = ctx()) =>
		resolveGameInfo(d, c).sections.find((s) => s.id === 'rules')?.blocks ?? [];
	const at = (blocks: ReturnType<typeof page>, id: string) => blocks.find((b) => b.id === id);
	const copy = (b: { heading: string; body: string } | undefined) => b && { heading: b.heading, body: b.body }; // prettier-ignore

	const plain = page(lines());
	check('the default rules keep their copy word for word, so their translations apply', UI_INFO_RULES.every((rule) => plain.some((b) => b.heading === rule.heading && b.body === rule.body))); // prettier-ignore
	const maxWin = at(plain, 'maxWin');
	check('MAX WIN carries the cap beside its heading, × the BET', same(maxWin?.figure, { value: '5,000×', unit: UI_TEXT.bet })); // prettier-ignore
	check('…and keeps its default body', maxWin?.body === UI_INFO_RULES[3].body);
	check(
		'the defaults are not mutated',
		UI_INFO_RULES.every((r) => !r.figure),
	);
	check('no RTP gate ⇒ no RTP block', !at(plain, 'rtp'));
	const all = page(lines(), ctx({ displayRTP: true, showBuyBonusPayback: true, betRange: '€0.20 – €100.00', creditValue: '€0.01' })); // prettier-ignore
	check('the RTP block is the legacy copy with its figure', same(copy(at(all, 'rtp')), UI_INFO_RTP_RULE) && same(at(all, 'rtp')?.figure, { value: '96.50%' })); // prettier-ignore
	const operator = all.filter((b) => ['rtp', 'buyRtp', 'anteRtp', 'betRange', 'creditValue'].includes(b.id)).map((b) => b.heading); // prettier-ignore
	check('operator blocks follow the RTP, in a fixed order', same(operator, ['RTP', 'BUY FEATURE RTP', 'BET RANGE', 'CREDIT VALUE']), JSON.stringify(operator)); // prettier-ignore
	check('…each its legacy copy', ['buyRtp', 'betRange', 'creditValue'].every((id) => same(copy(at(all, id)), UI_INFO_OPERATOR_RULES[id as keyof typeof UI_INFO_OPERATOR_RULES]))); // prettier-ignore
	check('an operator block needs no RTP to appear', !!at(page(lines(), ctx({ creditValue: '€0.01' })), 'creditValue')); // prettier-ignore

	// free spins: the SCATTER body drops its promise when the scatter does not trigger them
	check('the default scatter promises free spins', at(plain, 'scatter')?.body === UI_INFO_RULES[1].body && UI_INFO_RULES[1].body.includes('Free Spins')); // prettier-ignore
	const off = page(lines({ freeSpins: { enabled: false } }));
	check('free spins OFF ⇒ the SCATTER body pays only, no FREE SPINS block', at(off, 'scatter')?.body === UI_INFO_SCATTER_PAYS_ONLY_BODY && !at(off, 'freeSpins')); // prettier-ignore
	const h1 = page(lines({ freeSpins: { triggerSymbol: 'H1', triggerCount: 4 } }));
	check('a departing trigger ⇒ pays only, then FREE SPINS with count and symbol as its figure', at(h1, 'scatter')?.body === UI_INFO_SCATTER_PAYS_ONLY_BODY && same(copy(at(h1, 'freeSpins')), UI_INFO_FREE_SPINS_RULE) && same(at(h1, 'freeSpins')?.figure, { value: '4+ H1' })); // prettier-ignore
	const s4 = page(lines({ freeSpins: { triggerCount: 4 } }));
	check('a scatter trigger is named by the translated SCATTER heading', same(at(s4, 'freeSpins')?.figure, { value: '4+', unit: 'SCATTER' })); // prettier-ignore
	const w5 = page(lines({ freeSpins: { triggerSymbol: 'W', triggerCount: 5 } }));
	check('…a wild one by the WILD heading', same(at(w5, 'freeSpins')?.figure, { value: '5+', unit: 'WILD' })); // prettier-ignore

	// wild: dropped only when no symbol the game deals is one
	const noWild = page(lines({ paddingReels: { basegame: strips(['H1', 'S']) } }));
	check('no wild in play ⇒ no WILD rule, the rest kept', !at(noWild, 'wild') && !!at(noWild, 'scatter') && !!at(noWild, 'maxWin')); // prettier-ignore

	// expanding symbol: its legacy block, after the free-spins rules
	const book = page(lines({ freeSpins: { expandingSymbol: {} } }));
	const ids = book.map((b) => b.id);
	check('an expanding symbol ⇒ its legacy block after SCATTER', same(copy(at(book, 'expandingSymbol')), UI_INFO_EXPANDING_SYMBOL_RULE) && ids.indexOf('expandingSymbol') > ids.indexOf('scatter'), JSON.stringify(ids)); // prettier-ignore
	check('none ⇒ no expanding block', !at(plain, 'expandingSymbol'));
}

// --- 4. TRANSLATION SAFETY + HARVEST -------------------------------------------------------------
{
	const operatorRules = Object.values(UI_INFO_OPERATOR_RULES);
	const strings = [...UI_INFO_RULES, UI_INFO_RTP_RULE, ...operatorRules, UI_INFO_FREE_SPINS_RULE, UI_INFO_EXPANDING_SYMBOL_RULE].flatMap((r) => [r.heading, r.body]).concat(UI_INFO_SCATTER_PAYS_ONLY_BODY); // prettier-ignore
	check('no rules string carries a {placeholder} the resolver would blank', strings.every((s) => !/[{}]/.test(s))); // prettier-ignore
	const keys = new Set(collectUiTextStrings().map((s) => s.key));
	check('the RTP heading and body are harvested', keys.has(UI_INFO_RTP_RULE.heading) && keys.has(UI_INFO_RTP_RULE.body)); // prettier-ignore
	check('the figure unit is an already-harvested string', keys.has(UI_TEXT.bet));
	check('every operator block is harvested', operatorRules.every((r) => keys.has(r.heading) && keys.has(r.body))); // prettier-ignore
	check('every default rule stays harvested', UI_INFO_RULES.every((r) => keys.has(r.heading) && keys.has(r.body))); // prettier-ignore
	check('the pays-only SCATTER body is harvested', keys.has(UI_INFO_SCATTER_PAYS_ONLY_BODY));
	check('the FREE SPINS heading and body are harvested', keys.has(UI_INFO_FREE_SPINS_RULE.heading) && keys.has(UI_INFO_FREE_SPINS_RULE.body)); // prettier-ignore
	check('the figure units are already-harvested headings', keys.has('SCATTER') && keys.has('WILD'));
	check('the FREE SPINS heading IS the HUD string, so it shares that translation', UI_INFO_FREE_SPINS_RULE.heading === UI_TEXT.freeSpins); // prettier-ignore
	check('the EXPANDING SYMBOL heading and body are harvested', keys.has(UI_INFO_EXPANDING_SYMBOL_RULE.heading) && keys.has(UI_INFO_EXPANDING_SYMBOL_RULE.body)); // prettier-ignore
	const fresh = [UI_INFO_FREE_SPINS_RULE.body, UI_INFO_SCATTER_PAYS_ONLY_BODY, UI_INFO_EXPANDING_SYMBOL_RULE.heading, UI_INFO_EXPANDING_SYMBOL_RULE.body]; // prettier-ignore
	check('the new rows are appended — every existing row keeps its place', same(collectUiTextStrings().slice(-fresh.length).map((s) => s.key), fresh)); // prettier-ignore
}

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
