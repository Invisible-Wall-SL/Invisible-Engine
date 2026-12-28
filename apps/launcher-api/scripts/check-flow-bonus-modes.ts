/**
 * Contract check for bonus-games Phase 5c — the Flow v2 vocabulary keyed on the board, not on the id
 * `holdAndWin` (docs/design/bonus-games.md §2.4 "Flow v2"):
 *   pnpm --filter launcher-api check:flow-bonus-modes
 *
 * What it pins, over the REAL `flowAddOnsOf`, `withAddOns`, `graftAddOnSteps`, publish gate
 * (`validateFlowV2Against`) and runtime ownership predicates:
 *  1. A lines doc with TWO respin modes: the add-ons list both (the primary first); the graft gives
 *     each its own starter section with the Hold and Win beats, node ids unique across the doc, a
 *     Mode trigger for its own mode and screens that are that mode's own (`-<modeId>` for the
 *     second), every one a screen of the project's scene set; the result publishes clean, warning
 *     free; a second graft adds nothing.
 *  2. The runtime runs the mode-2 graph while mode 2 is on the stack: it owns the respin signals
 *     there and its chain shows the board.
 *  3. Tabs by board: a respin tab offers and accepts the respin feature's events; a reels tab
 *     (free spins) is offered none of them, and one handled there is a warning, never an error.
 *  4. The same second mode on a `holdAndWin` kind project: the seed keeps its own section and the
 *     graft adds only the second mode's.
 *  5. Every current doc (no config, plain lines, free spins, the `hw-*` presets, an expanding Hold and
 *     Win, the overlay presets on lines and Book-of, `borut-pots-sample`) resolves byte-identical
 *     add-ons, grafted starter flow and publish verdict to `main` before Phase 5c (`MAIN_DIGESTS`).
 *     Its vocabulary is byte-identical EXCEPT the two reworded `mode` field descriptions
 *     (`respinReveal`, `holdAndWinState`; editor text only): the new wording is pinned on exactly
 *     those two fields, and the hash reads them as `main` words them. The same doc stored with the
 *     legacy keys normalizes to the same add-ons, and a current doc carries none. The Element FX
 *     additions (the `elementEffect` / `stopElementEffect` actions and the `ElementFxKind` /
 *     `ElementFxTarget` enums), the screen transition additions (Invisible Shader Graph 8e: the
 *     `screenTransition` / `waitForScreenTransition` actions and the `ScreenTransitionKind` enum) and
 *     the lines wild rewrites (`expandWild` / `growWild`, an event and an action each) and the Hold
 *     and Win Phase 14a enhancements (`enhancementHit` / `enhancementMiss`, the
 *     `HoldAndWinEnhancement` enum, the `run` cause, `enhancements` on the entry and snapshot), and
 *     its Phase 14b presentation (the `hitEnhancement` / `missEnhancement` actions, four cues and
 *     the `enhancements` value), an expanding board's `rowOpening` / `rowOpened` cues and the
 *     autoplay run events (`autoSpinsStart` / `autoSpinsEnd`) are pinned on their own and left out of
 *     the vocabulary hash.
 *
 * `--print` prints the digests instead of checking them.
 */

import { createHash } from 'node:crypto';
import {
	flowModeGraph,
	flowOwnsSignal,
	freshDrivenSeedDoc,
	graftAddOnSteps,
	graphHandlesSignal,
	RESPIN_FEATURE_EVENTS,
	signalChainCallsAction,
	templateVocabulary,
	vocabForTab,
	withAddOns,
	type FlowDoc,
	type FlowIssue,
	type Graph,
	type TemplateVocabulary,
} from 'engine-flow-v2';
import { engineOwnedOnly, getFullSceneSet, type Scene } from 'engine-layout';
import {
	HOLD_AND_WIN_PRESETS,
	addPotsOverlay,
	bookOfThermopylaePreset,
	flowAddOnsOf,
	holdAndWinModeDecl,
	normalizeGameConfigDoc,
	potsOverlayOf,
	primaryHoldAndWin,
	primaryRespinMode,
	setOverlayPots,
	setPrimaryHoldAndWin,
	type GameConfigDoc,
	type PotsOverlayPresetId,
	type RawGameConfig,
} from 'game-config';
import { sceneSetOptionsFor } from '../src/lib/addOns.ts';
import { validateFlowV2Against } from '../src/lib/server/flowV2Validation.ts';
import { gameConfigDefaultFor } from '../src/lib/server/gameConfigDefaults.ts';

let failures = 0;
let checks = 0;
const check = (label: string, ok: boolean, detail = ''): void => {
	checks += 1;
	if (ok) return;
	failures += 1;
	console.log(`FAIL  ${label}${detail ? `\n        ${detail}` : ''}`);
};
const json = (value: unknown): string => JSON.stringify(value);
const same = (label: string, actual: unknown, expected: unknown): void =>
	check(
		label,
		json(actual) === json(expected),
		`expected ${json(expected)}\n        actual   ${json(actual)}`,
	);

const clone = <T>(v: T): T => structuredClone(v);
const normalize = (raw: unknown): GameConfigDoc => {
	const doc = normalizeGameConfigDoc(raw);
	if (!doc) throw new Error('config did not normalize');
	return doc;
};
const withOverlay = (doc: GameConfigDoc, id: PotsOverlayPresetId): GameConfigDoc => {
	const result = addPotsOverlay(doc, id);
	if (!result.ok) throw new Error(result.reason);
	return normalize(result.doc);
};

/** `doc` plus a second respin mode. */
const SECOND = 'holdAndWin_2';
const withSecondMode = (doc: GameConfigDoc): GameConfigDoc => {
	const out = clone(doc);
	const game = clone(primaryRespinMode(out.modes)!.holdAndWin);
	out.modes = [
		...(out.modes ?? []),
		{ ...holdAndWinModeDecl(), id: SECOND, gameType: 'respin_2', label: 'Gold', holdAndWin: game },
	];
	out.paddingReels.respin_2 = clone(out.paddingReels.respin);
	return normalize(out);
};

const EMPTY_LIBRARY = { version: 2 as const, functions: [] };
const scenesFor = (kind: string, doc: GameConfigDoc | null): Scene[] =>
	engineOwnedOnly(getFullSceneSet(kind, sceneSetOptionsFor(kind, doc))!).scenes;
const errorsOf = (issues: FlowIssue[]) => issues.filter((i) => i.severity === 'error');
const describe = (issues: FlowIssue[]) => issues.map((i) => `${i.code}: ${i.message}`).join(' | ');
const allNodeIds = (doc: FlowDoc): string[] => [
	...doc.graph.nodes.map((n) => n.id),
	...Object.values(doc.modes ?? {}).flatMap((m) => m.graph.nodes.map((n) => n.id)),
];
const duplicates = (list: string[]) => list.filter((id, at) => list.indexOf(id) !== at);
const shownScreens = (graph: Graph): string[] => [
	...new Set(
		graph.nodes.flatMap((n) =>
			n.kind === 'showContainer' || n.kind === 'hideContainer' ? [n.ref] : [],
		),
	),
];
const modeTriggers = (graph: Graph): string[] =>
	graph.nodes.flatMap((n) => (n.kind === 'modeTrigger' ? [n.modeId ?? ''] : []));

const lines = normalize(gameConfigDefaultFor('lines'));
const linesHw = withOverlay(lines, 'threePots');

// ── 1. a lines doc with two respin modes ───────────────────────────────────────────────────────
const two = withSecondMode(linesHw);
const twoAddOns = flowAddOnsOf(two);
same('1. the add-ons list both respin modes, the primary first', twoAddOns.respinModes, [
	'holdAndWin',
	SECOND,
]);
check('1. …and turn the respin feature on', twoAddOns.holdAndWin);
const twoScenes = scenesFor('lines', two);
const sceneIds = new Set(twoScenes.map((s) => s.id));
const linesSeed = freshDrivenSeedDoc('lines');
const grafted = graftAddOnSteps(linesSeed, twoAddOns);
const sections = grafted.doc.modes ?? {};
check(
	'1. the graft adds a starter section for each respin mode',
	grafted.added.includes('modes.holdAndWin') && grafted.added.includes(`modes.${SECOND}`),
	json(grafted.added),
);
for (const mode of ['holdAndWin', SECOND]) {
	const graph = sections[mode]?.graph;
	if (!graph) {
		check(`1. ${mode} · has a section`, false);
		continue;
	}
	check(
		`1. ${mode} · its section handles every respin feature beat the starter wires`,
		['holdAndWinTrigger', 'respinReveal', 'holdAndWinState', 'holdAndWinEnd'].every((event) =>
			graphHandlesSignal(graph, event),
		),
	);
	same(`1. ${mode} · its Mode triggers are its own`, modeTriggers(graph), [mode, mode]);
	const screens = shownScreens(graph);
	check(
		`1. ${mode} · its screens are its own copies`,
		screens.length > 0 &&
			screens.every((id) => (mode === 'holdAndWin' ? !id.includes('-') : id.endsWith(`-${mode}`))),
		json(screens),
	);
	check(
		`1. ${mode} · every screen it shows is in the project's scene set, declared as a container`,
		screens.every(
			(id) =>
				sceneIds.has(id) && grafted.doc.containers.some((c) => c.id === id && c.sceneId === id),
		),
		json(screens.filter((id) => !sceneIds.has(id))),
	);
}
same('1. no node id twice across the doc', duplicates(allNodeIds(grafted.doc)), []);
const twoVerdict = validateFlowV2Against(
	grafted.doc,
	twoScenes,
	null,
	EMPTY_LIBRARY,
	[],
	twoAddOns,
);
check(
	'1. the two-mode flow publishes clean',
	!errorsOf(twoVerdict).length,
	describe(errorsOf(twoVerdict)),
);
check(
	'1. …with no warning about its screens or tabs',
	!twoVerdict.some(
		(i) => i.code === 'container-scene-missing' || i.code === 'respin-event-off-board',
	),
	describe(twoVerdict),
);
same('1. a second graft adds nothing', graftAddOnSteps(grafted.doc, twoAddOns).added, []);

// ── 2. the runtime runs mode 2's graph while mode 2 is on the stack ───────────────────────────
check(
	'2. mode 2 on the stack ⇒ its own section is the mode graph',
	flowModeGraph(grafted.doc, SECOND) === sections[SECOND]?.graph,
);
check(
	'2. …which owns the respin signals and presents the board',
	flowOwnsSignal(grafted.doc, 'respinReveal', SECOND) &&
		signalChainCallsAction(grafted.doc, SECOND, 'holdAndWinTrigger', 'showRespinBoard'),
);
check(
	'2. mode 1 on the stack ⇒ mode 1’s section, not mode 2’s',
	flowModeGraph(grafted.doc, 'holdAndWin') === sections.holdAndWin?.graph,
);

// ── 3. tabs by board ───────────────────────────────────────────────────────────────────────────
const vocab = withAddOns(templateVocabulary('lines'), twoAddOns);
const eventNames = (v: typeof vocab) => v.events.map((e) => e.name);
check(
	'3. the global graph is offered the whole vocabulary',
	vocabForTab(vocab, null, twoAddOns) === vocab,
);
check(
	'3. a respin tab other than holdAndWin is offered the whole vocabulary',
	vocabForTab(vocab, SECOND, twoAddOns) === vocab,
);
check(
	'3. the free-spins (reels) tab is offered no respin feature event',
	RESPIN_FEATURE_EVENTS.length > 0 &&
		RESPIN_FEATURE_EVENTS.every((e) => eventNames(vocab).includes(e)) &&
		RESPIN_FEATURE_EVENTS.every(
			(e) => !eventNames(vocabForTab(vocab, 'freeSpins', twoAddOns)).includes(e),
		),
);
check(
	'3. …but keeps the events that also arrive outside the feature (a base-game jackpot, the trigger)',
	['jackpotWin', 'holdAndWinTrigger', 'holdAndWinWheel'].every((e) =>
		eventNames(vocabForTab(vocab, 'freeSpins', twoAddOns)).includes(e),
	),
);
const offBoard: FlowDoc = {
	...grafted.doc,
	modes: {
		...sections,
		freeSpins: {
			graph: {
				nodes: [{ id: 'fs_reveal', kind: 'event', pos: { x: 0, y: 0 }, ref: 'respinReveal' }],
				exec: [],
				data: [],
			},
		},
	},
};
const offBoardVerdict = validateFlowV2Against(
	offBoard,
	twoScenes,
	null,
	EMPTY_LIBRARY,
	[],
	twoAddOns,
);
check(
	'3. a respin event in the free-spins tab is a warning there',
	offBoardVerdict.some(
		(i) =>
			i.code === 'respin-event-off-board' &&
			i.severity === 'warning' &&
			i.mode === 'freeSpins' &&
			i.at.on === 'node' &&
			i.at.node === 'fs_reveal',
	),
	describe(offBoardVerdict),
);
check(
	'3. …and never an error',
	!errorsOf(offBoardVerdict).length,
	describe(errorsOf(offBoardVerdict)),
);

// ── 4. a second mode on the holdAndWin kind ────────────────────────────────────────────────────
{
	const kindTwo = withSecondMode(normalize(clone(HOLD_AND_WIN_PRESETS.classic)));
	const addOns = flowAddOnsOf(kindTwo);
	const seed = freshDrivenSeedDoc('holdAndWin');
	const result = graftAddOnSteps(seed, addOns);
	same(
		'4. holdAndWin kind · the graft adds only the second mode',
		result.added.filter((a) => a.startsWith('modes.')),
		[`modes.${SECOND}`],
	);
	check(
		'4. holdAndWin kind · its own section is kept',
		json(result.doc.modes?.holdAndWin) === json(seed.modes?.holdAndWin),
	);
	same('4. holdAndWin kind · no node id twice', duplicates(allNodeIds(result.doc)), []);
	const verdict = validateFlowV2Against(
		result.doc,
		scenesFor('holdAndWin', kindTwo),
		null,
		EMPTY_LIBRARY,
		[],
		addOns,
	);
	check(
		'4. holdAndWin kind · publishes clean',
		!errorsOf(verdict).length,
		describe(errorsOf(verdict)),
	);
}

// ── 5. every current doc is byte-identical to main ─────────────────────────────────────────────
/** The two `mode` field descriptions' new wording, and `main`'s (Phase 5c rewords those only). */
const MODE_WORDING = 'absent ⇒ the primary respin mode';
/** `drainPots`'s input description since it drains on a Mode trigger and a Hold and Win entry too
 *  (2026-10-15), and `main`'s before. */
const DRAIN_WORDING =
	'The mode entry whose pots drain: on a Mode trigger (enter) chain, or on a `freeSpinTrigger`, `modeEnter` or `holdAndWinTrigger` chain, set accessor $trigger with no field. Any other event is refused.';
const DRAIN_WORDING_MAIN =
	'The `freeSpinTrigger` or `modeEnter` event this beat presents: on either chain, set accessor $trigger with no field. Any other event is refused.';
const asMain = (text: string): string =>
	text
		.replaceAll(MODE_WORDING, 'absent ⇒ `holdAndWin`')
		.replaceAll(DRAIN_WORDING, DRAIN_WORDING_MAIN);
const digest = (value: unknown): string =>
	createHash('sha256')
		.update(asMain(json(value)))
		.digest('hex')
		.slice(0, 16);

/** The Element FX surface added to every kind's vocabulary after `main` 5743911. */
const ELEMENT_FX_ACTIONS = ['elementEffect', 'stopElementEffect'];
const ELEMENT_FX_ENUMS = ['ElementFxKind', 'ElementFxTarget'];
/** The screen transition surface (Invisible Shader Graph 8e) added to every kind's vocabulary. */
const SCREEN_TRANSITION_ACTIONS = ['screenTransition', 'waitForScreenTransition'];
const SCREEN_TRANSITION_ENUMS = ['ScreenTransitionKind'];
const ADDED_ACTIONS = [...ELEMENT_FX_ACTIONS, ...SCREEN_TRANSITION_ACTIONS];
const ADDED_ENUMS = [...ELEMENT_FX_ENUMS, ...SCREEN_TRANSITION_ENUMS];
/** The respin counter's award cue, added to the Hold and Win cues after `main` 5743911. */
const AWARD_CUE = 'respinCounterAward';
/** The lines wild rewrites (expanding / growing wild), each an event and an action of the Book-of
 *  vocabulary `lines` resolves to, added after `main` 5743911. */
const WILD_REWRITES = ['expandWild', 'growWild'];
/** The partner collector game's enhancements (Hold and Win Phase 14a), added to the Hold and Win
 *  vocabulary: two events, an enum, a cause and an `enhancements` field on the entry and snapshot. */
const ENHANCEMENT_EVENTS = ['enhancementHit', 'enhancementMiss'];
const ENHANCEMENT_ENUM = 'HoldAndWinEnhancement';
const RUN_CAUSE = 'run';
const ENHANCEMENT_STRUCTS = ['HoldAndWinEntry', 'HoldAndWinSnapshot'];
/** Their presentation (Phase 14b): two beat actions, four cues and a value. */
const ENHANCEMENT_ACTIONS = ['hitEnhancement', 'missEnhancement'];
const ENHANCEMENT_CUES = [
	'enhancementOn',
	'respinEnhancementHit',
	'respinEnhancementMiss',
	'superBonusEnter',
];
const ENHANCEMENT_VALUE = 'enhancements';
/** The partner's surprise trigger (after 14b): its event, beat action and cue. */
const TOP_UP = { event: 'featureTopUp', action: 'topUpFeature', cue: 'respinTopUp' };
/** An expanding board's per-row opening cues (expanding-board authoring item 4), added after 14b. */
const ROW_OPEN_CUES = ['rowOpening', 'rowOpened'];
/** The autoplay run's two edges (the countdown's show / hide), added to every slot kind after 14b. */
const AUTOPLAY_EVENTS = ['autoSpinsStart', 'autoSpinsEnd'];
/** The collector roll (docs/design/hold-and-win-enhancements.md §6), added to the Hold and Win
 *  vocabulary after 14b: two events, two beat actions, two cues and a struct. */
const COLLECTOR_ROLL_EVENTS = ['collectorRollSpin', 'collectorRoll'];
const COLLECTOR_ROLL_ACTIONS = ['spinCollectorRoll', 'stopCollectorRoll'];
const COLLECTOR_ROLL_CUES = ['collectorRollStart', 'collectorRollStop'];
/** The dials' roll (§7 of the same doc), added with it: two cues, no event and no action. */
const DIAL_ROLL_CUES = ['respinEnhancementRollStart', 'respinEnhancementRollStop'];
const COLLECTOR_ROLL_STRUCT = 'HoldAndWinCollectorRoll';
/** `coinInstantCollect`'s optional `collectors` (every collector takes every coin), added after 14b. */
const INSTANT_COLLECTORS = 'collectors';
/** The pack reveal (docs/design/pack-reveal.md), added to every slot kind: its actions, events and
 *  the card struct. */
const PACK_REVEAL_ACTIONS = ['packRevealOpen', 'packRevealNext', 'packRevealSkip'];
const PACK_REVEAL_EVENTS = [
	'packRevealSliced',
	'packRevealTeased',
	'packRevealRevealed',
	'packRevealDone',
];
const PACK_REVEAL_STRUCT = 'RevealCard';
/** `vocab` as `main` had it: without the Element FX and screen transition additions, the award cue,
 *  the wild rewrites, the Phase 14a / 14b enhancements, the surprise top-up, the instant
 *  collect's `collectors`, the autoplay run events, the pack reveal, the collector roll and the
 *  dials' roll. */
const asOnMain = (vocab: TemplateVocabulary): TemplateVocabulary => ({
	...vocab,
	events: vocab.events
		.filter(
			(e) =>
				!WILD_REWRITES.includes(e.name) &&
				!ENHANCEMENT_EVENTS.includes(e.name) &&
				!AUTOPLAY_EVENTS.includes(e.name) &&
				!PACK_REVEAL_EVENTS.includes(e.name) &&
				!COLLECTOR_ROLL_EVENTS.includes(e.name) &&
				e.name !== TOP_UP.event,
		)
		.map((e) =>
			e.name === 'coinInstantCollect'
				? { ...e, payload: e.payload.filter((p) => p.name !== INSTANT_COLLECTORS) }
				: e,
		),
	actions: vocab.actions.filter(
		(a) =>
			!ADDED_ACTIONS.includes(a.name) &&
			!WILD_REWRITES.includes(a.name) &&
			!ENHANCEMENT_ACTIONS.includes(a.name) &&
			!PACK_REVEAL_ACTIONS.includes(a.name) &&
			!COLLECTOR_ROLL_ACTIONS.includes(a.name) &&
			a.name !== TOP_UP.action,
	),
	enums: vocab.enums
		.filter((e) => !ADDED_ENUMS.includes(e.name) && e.name !== ENHANCEMENT_ENUM)
		.map((e) =>
			e.name === 'HoldAndWinCause' ? { ...e, values: e.values.filter((v) => v !== RUN_CAUSE) } : e,
		),
	structs: vocab.structs
		.filter((s) => s.name !== PACK_REVEAL_STRUCT && s.name !== COLLECTOR_ROLL_STRUCT)
		.map((s) =>
			ENHANCEMENT_STRUCTS.includes(s.name)
				? { ...s, fields: s.fields.filter((f) => f.name !== 'enhancements') }
				: s,
		),
	cues: vocab.cues.filter(
		(c) =>
			c.name !== AWARD_CUE &&
			!ENHANCEMENT_CUES.includes(c.name) &&
			!ROW_OPEN_CUES.includes(c.name) &&
			!COLLECTOR_ROLL_CUES.includes(c.name) &&
			!DIAL_ROLL_CUES.includes(c.name) &&
			c.name !== TOP_UP.cue,
	),
	values: vocab.values.filter((v) => v.name !== ENHANCEMENT_VALUE),
});

const currentDocs = (): [string, string, GameConfigDoc | null][] => {
	const expanding = normalize(clone(HOLD_AND_WIN_PRESETS.pots));
	setPrimaryHoldAndWin(expanding, {
		...primaryHoldAndWin(expanding)!,
		expansion: { startRows: 3, maxRows: 6, rule: 'fullRow', resetsRespins: true },
	});
	const book = normalize(bookOfThermopylaePreset());
	const borut = withOverlay(book, 'threePots');
	const pots = potsOverlayOf(borut)!;
	setOverlayPots(borut, {
		...pots,
		pots: pots.pots.map((p) => (p.id === 'green' ? { ...p, bonus: { mode: 'freeSpins' } } : p)),
	});
	return [
		['no config', 'lines', null],
		['lines', 'lines', lines],
		['a Book-of game', 'lines', book],
		...Object.entries(HOLD_AND_WIN_PRESETS).map(
			([id, doc]) =>
				[`hw-${id}-sample`, 'holdAndWin', normalize(clone(doc))] as [string, string, GameConfigDoc],
		),
		['an expanding Hold and Win', 'holdAndWin', normalize(expanding)],
		...(['threePots', 'potsToFreeSpins'] as PotsOverlayPresetId[]).map(
			(id) => [`lines + ${id}`, 'lines', withOverlay(lines, id)] as [string, string, GameConfigDoc],
		),
		['a Book-of game + potsToFreeSpins', 'lines', withOverlay(book, 'potsToFreeSpins')],
		['borut-pots-sample', 'lines', normalize(borut)],
	];
};

/** Section 5's facts on `main` 5743911, before Phase 5c (`--print` over that tree). */
const MAIN_DIGESTS: Record<string, string> = {
	'no config · addOns': 'c82a3e2c9448acb7',
	'no config · vocab': '323383f5409c79b2',
	'no config · seed': 'a571a1fb1e6895f7',
	'no config · verdict': '4f53cda18c2baa0c',
	'lines · addOns': 'c82a3e2c9448acb7',
	'lines · vocab': '323383f5409c79b2',
	'lines · seed': 'a571a1fb1e6895f7',
	'lines · verdict': '4f53cda18c2baa0c',
	'a Book-of game · addOns': 'c82a3e2c9448acb7',
	'a Book-of game · vocab': '323383f5409c79b2',
	'a Book-of game · seed': 'a571a1fb1e6895f7',
	'a Book-of game · verdict': '4f53cda18c2baa0c',
	'hw-pots-sample · addOns': '47d859a780dca139',
	'hw-pots-sample · vocab': '73fe676c99fd40fe',
	'hw-pots-sample · seed': 'c09029ce6a948fa2',
	'hw-pots-sample · verdict': '4f53cda18c2baa0c',
	'hw-classic-sample · addOns': 'c0786005d9874dcf',
	'hw-classic-sample · vocab': '73fe676c99fd40fe',
	'hw-classic-sample · seed': 'c09029ce6a948fa2',
	'hw-classic-sample · verdict': '4f53cda18c2baa0c',
	'hw-collector-sample · addOns': 'c0786005d9874dcf',
	'hw-collector-sample · vocab': '73fe676c99fd40fe',
	'hw-collector-sample · seed': 'c09029ce6a948fa2',
	'hw-collector-sample · verdict': '4f53cda18c2baa0c',
	'an expanding Hold and Win · addOns': '47d859a780dca139',
	'an expanding Hold and Win · vocab': '73fe676c99fd40fe',
	'an expanding Hold and Win · seed': 'c09029ce6a948fa2',
	'an expanding Hold and Win · verdict': '4f53cda18c2baa0c',
	'lines + threePots · addOns': '736bd31d149eeb2c',
	'lines + threePots · vocab': '9ad60c90b0f0169c',
	'lines + threePots · seed': '67e6f4ef349c7344',
	'lines + threePots · verdict': '4f53cda18c2baa0c',
	'lines + potsToFreeSpins · addOns': '69009a380719e624',
	'lines + potsToFreeSpins · vocab': 'e4590353a60b67d2',
	'lines + potsToFreeSpins · seed': '67e55bbe7f379fb5',
	'lines + potsToFreeSpins · verdict': '4f53cda18c2baa0c',
	'a Book-of game + potsToFreeSpins · addOns': '69009a380719e624',
	'a Book-of game + potsToFreeSpins · vocab': 'e4590353a60b67d2',
	'a Book-of game + potsToFreeSpins · seed': '67e55bbe7f379fb5',
	'a Book-of game + potsToFreeSpins · verdict': '4f53cda18c2baa0c',
	'borut-pots-sample · addOns': '736bd31d149eeb2c',
	'borut-pots-sample · vocab': '9ad60c90b0f0169c',
	'borut-pots-sample · seed': '67e6f4ef349c7344',
	'borut-pots-sample · verdict': '4f53cda18c2baa0c',
};

const printed: Record<string, string> = {};
/** Where a vocabulary carries the reworded text: `event.field` per description that has it. */
const rewordedAt = (vocab: TemplateVocabulary): string[] =>
	vocab.events.flatMap((event) =>
		event.payload.flatMap((field) =>
			field.description?.includes(MODE_WORDING) ? [`${event.name}.${field.name}`] : [],
		),
	);

/** Where a vocabulary carries `drainPots`'s new wording: `action.param` per description that has it. */
const drainRewordedAt = (vocab: TemplateVocabulary): string[] =>
	vocab.actions.flatMap((action) =>
		action.params.flatMap((param) =>
			param.description === DRAIN_WORDING ? [`${action.name}.${param.name}`] : [],
		),
	);

for (const [name, kind, doc] of currentDocs()) {
	const addOns = flowAddOnsOf(doc);
	const docVocab = withAddOns(templateVocabulary(kind), addOns);
	if (docVocab.events.some((event) => event.name === 'respinReveal')) {
		same(`5. ${name} · the new wording is on the two mode fields alone`, rewordedAt(docVocab), [
			'respinReveal.mode',
			'holdAndWinState.mode',
		]);
	}
	if (docVocab.actions.some((action) => action.name === 'drainPots')) {
		same(
			`5. ${name} · drainPots' new wording is on its bookEvent alone`,
			drainRewordedAt(docVocab),
			['drainPots.bookEvent'],
		);
	}
	same(
		`5. ${name} · the Element FX actions and enums are there`,
		[
			...docVocab.actions.filter((a) => ELEMENT_FX_ACTIONS.includes(a.name)).map((a) => a.name),
			...docVocab.enums.filter((e) => ELEMENT_FX_ENUMS.includes(e.name)).map((e) => e.name),
		],
		[...ELEMENT_FX_ACTIONS, ...ELEMENT_FX_ENUMS],
	);
	same(
		`5. ${name} · the screen transition actions and enum are there, after the camera effect`,
		[
			...docVocab.actions
				.map((a) => a.name)
				.filter((a) => a === 'cameraEffect' || SCREEN_TRANSITION_ACTIONS.includes(a)),
			...docVocab.enums.filter((e) => SCREEN_TRANSITION_ENUMS.includes(e.name)).map((e) => e.name),
		],
		['cameraEffect', ...SCREEN_TRANSITION_ACTIONS, ...SCREEN_TRANSITION_ENUMS],
	);
	if (docVocab.enums.some((e) => e.name === 'HoldAndWinCause')) {
		same(
			`5. ${name} · the Phase 14a enhancements are there`,
			[
				...docVocab.events.filter((e) => ENHANCEMENT_EVENTS.includes(e.name)).map((e) => e.name),
				docVocab.enums.some((e) => e.name === ENHANCEMENT_ENUM),
				docVocab.enums.find((e) => e.name === 'HoldAndWinCause')?.values.includes(RUN_CAUSE),
				...ENHANCEMENT_STRUCTS.map((n) =>
					docVocab.structs.find((s) => s.name === n)?.fields.some((f) => f.name === 'enhancements'),
				),
			],
			[...ENHANCEMENT_EVENTS, true, true, true, true],
		);
		same(
			`5. ${name} · the Phase 14b enhancement actions, cues and value are there`,
			[
				...docVocab.actions.filter((a) => ENHANCEMENT_ACTIONS.includes(a.name)).map((a) => a.name),
				...docVocab.cues.filter((c) => ENHANCEMENT_CUES.includes(c.name)).map((c) => c.name),
				docVocab.values.some((v) => v.name === ENHANCEMENT_VALUE),
			],
			[...ENHANCEMENT_ACTIONS, ...ENHANCEMENT_CUES, true],
		);
	}
	if (kind !== 'holdAndWin') {
		same(
			`5. ${name} · the wild rewrite events and actions are there`,
			[
				...docVocab.events.filter((e) => WILD_REWRITES.includes(e.name)).map((e) => e.name),
				...docVocab.actions.filter((a) => WILD_REWRITES.includes(a.name)).map((a) => a.name),
			],
			[...WILD_REWRITES, ...WILD_REWRITES],
		);
	}
	same(
		`5. ${name} · the autoplay run events are there, lifecycle, Start carrying its count`,
		docVocab.events
			.filter((e) => AUTOPLAY_EVENTS.includes(e.name))
			.map((e) => [e.name, e.category, e.payload.map((field) => field.name)]),
		[
			['autoSpinsStart', 'lifecycle', ['count']],
			['autoSpinsEnd', 'lifecycle', []],
		],
	);
	if (docVocab.cues.some((cue) => cue.name === 'respinBoardShow')) {
		same(
			`5. ${name} · the award cue is there`,
			docVocab.cues.some((cue) => cue.name === AWARD_CUE),
			true,
		);
		same(
			`5. ${name} · the row opening cues are there, each carrying its row`,
			docVocab.cues
				.filter((cue) => ROW_OPEN_CUES.includes(cue.name))
				.map((cue) => [cue.name, cue.payload.map((field) => field.name)]),
			ROW_OPEN_CUES.map((name) => [name, ['row']]),
		);
	}
	const seed = graftAddOnSteps(freshDrivenSeedDoc(kind), addOns).doc;
	const facts = {
		addOns: digest(addOns),
		vocab: digest(asOnMain(docVocab)),
		seed: digest(seed),
		verdict: digest(
			validateFlowV2Against(seed, scenesFor(kind, doc), null, EMPTY_LIBRARY, [], addOns),
		),
	};
	for (const [fact, value] of Object.entries(facts)) {
		const key = `${name} · ${fact}`;
		printed[key] = value;
		if (!process.argv.includes('--print')) {
			check(
				`5. ${key} · main's`,
				MAIN_DIGESTS[key] === value,
				`main ${MAIN_DIGESTS[key]} · now ${value}`,
			);
		}
	}
	if (doc) {
		const legacy: RawGameConfig = {
			...clone(doc),
			holdAndWin: primaryHoldAndWin(doc),
			potsOverlay: potsOverlayOf(doc),
		};
		same(
			`5. ${name} · stored with the legacy keys, the same add-ons`,
			flowAddOnsOf(normalize(legacy)),
			addOns,
		);
		same(`5. ${name} · no legacy keys`, 'holdAndWin' in doc || 'potsOverlay' in doc, false);
	}
}

if (process.argv.includes('--print')) {
	console.log(JSON.stringify(printed, null, '\t'));
	process.exit(0);
}
if (failures) {
	console.log(`\ncheck:flow-bonus-modes — ${failures} of ${checks} checks FAILED`);
	process.exit(1);
}
console.log(`check:flow-bonus-modes — all ${checks} checks passed`);
