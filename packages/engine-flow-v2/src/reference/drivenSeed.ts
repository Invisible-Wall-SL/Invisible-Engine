/**
 * Invisible Flow v2 — the FULLY FLOW-DRIVEN starter seed a NEW project opens on, PER GAME TYPE.
 *
 * One builder, one seed per registered template. The lifecycle rig below (splash → tap-to-start →
 * mount the game → the buy-bonus subgraph) is a property of the SHARED RUNTIME, so it is identical
 * for every type; what varies is which book events the type receives and which overlay screens it
 * has. `buildDrivenSeed` therefore PROJECTS the canonical choreography onto the target template's
 * own vocabulary (`choreoForVocabulary`) rather than carrying a hand-written copy per type — a copy
 * would drift, and a seed that references a surface the palette does not declare opens the canvas on
 * validation errors. `WAYS_DRIVEN_SEED_DOC` is the book-of flow without the expanding-symbol
 * mechanic or its `specialBook` screen; the `cluster` and `scatter` seeds are the same flow against
 * their own vocabularies, with the cascade events left to the coded path.
 *
 * The prose below describes the book-of seed, which remains the reference shape.
 *
 * Unlike `BOOK_OF_REFERENCE_DOC` (the `apps/lines` book-events-only reference, which leaves screen
 * mounting to the coded path), this doc OWNS `load` (a wired `gameSignals.load` pin), so at runtime
 * `flowV2DrivesScreens` is true and `<FlowV2Mount>` becomes the SOLE screen renderer. A driven flow
 * therefore MUST `showContainer` every screen that must be visible — the coded HUD / free-spin /
 * special-book mounts all go inert under `flowV2DrivesScreens`. This seed does exactly that, using
 * ONLY the CANONICAL scaffold scene ids a fresh book-of project has (no Borut-specific custom ids):
 *
 *   `loading`, `basegame`, `hudBar`, `hudCorners`, `specialBook`,
 *   `freeSpinCounter`, `freeSpinIntro`, `freeSpinOutro`
 *
 * (`basegameOverlays` — the win line + transition — renders UNCONDITIONALLY in `Game.svelte`, so it is
 * deliberately NOT shown. A fresh scaffold has no `space:'background'` scene; an author who adds one
 * must `showContainer` it like any other screen — under a driven flow the engine draws no always-on
 * backdrop, the space only sets the coordinate frame.)
 *
 * Structure (modelled on Book of Borut's PROVEN live driven flow, canonicalised):
 *   - `gameSignals.load`            → show `loading`.
 *   - `event complete:loading`      → hide `loading` + show the game (fired by the player's tap on
 *     the loading bar's `tapToContinue`, or by `completeOnLoaded` if the author ticks it).
 *   - `gameSignals.tapToStart`      → unlock audio (`soundMusic bgm_main`) + the SAME show set again
 *     (idempotent belt-and-suspenders for a tap-to-start loading screen).
 *   - every book event (`reveal`/`winInfo`/`setTotalWin`/`setExpandingSymbol`/`expandBookColumns`/
 *     `freeSpinTrigger`/`updateFreeSpin`/`freeSpinEnd`/`setWin`) → its canonical `BOOK_OF_CHOREO`
 *     choreography, wired off the matching `gameSignals` pin.
 *
 * OVERLAY VISIBILITY MODEL. The free-spin COUNTER and the special-book screens are MOUNTED once (on
 * start) and their internal visibility is toggled by the book-event cues their bound components
 * already subscribe to (`freeSpinCounterShow`, `specialBookReveal`, …): a mounted-but-idle overlay
 * renders nothing until its cue fires, so there is no per-event show/hide timing to get wrong.
 *
 * The free-spin INTRO and OUTRO are different: they HOLD the round on the player's tap, and the
 * engine has no gate to do that for them. Each is shown only around its moment — `showContainer`,
 * the presentation, `showContainer{awaitComplete}` (the hold, released by the screen's
 * `tapToContinue`), `hideContainer` — see {@link withFreeSpinScreenHolds}. Mounting them at start
 * would leave a full-screen tap surface over the idle game.
 *
 * The HUD BUTTONS are NOT wired to flow intents — the canonical bind-based `hudBar` buttons carry no
 * universal `action` param, so they surface no fused pins; their coded `onpress` fires when `hudBar`
 * is mounted (parity), which is what makes Spin work.
 */

import { REPEATER_SELECT_EVENT, REPEATER_SELECTED_KEY } from 'constants-shared/repeater';

import { buildConfirmGate } from '../builders/confirmGate';
import {
	componentSignalConfiguredEvents,
	containerEventDeclId,
	deriveContainerEvents,
	repeaterSelectConfiguredEvent,
} from '../containerEvents';
import type {
	ContainerEventDecl,
	ContainerRef,
	DataEdge,
	ExecEdge,
	FlowDoc,
	FunctionLibraryDoc,
	Graph,
	Node,
	PinPath,
	TemplateVocabulary,
} from '../types';
import { ARCADE_DRIVEN_SEED_DOC } from './arcadeSeed';
import { CARD_DRIVEN_SEED_DOC } from './cardsSeed';
import { MATCH3_DRIVEN_SEED_DOC } from './match3Seed';
import { PACK_SEED_DOC } from './packSeed';
import {
	BOOK_OF_CHOREO,
	boolLit,
	buildChoreo,
	choreoForVocabulary,
	enumLit,
	makeChoreoUid,
	type ChoreoStep,
} from './bookOfChoreo';
import { BOOK_OF_VOCAB } from './bookOf';
import { CLUSTER_VOCAB } from './cluster';
import { HOLD_AND_WIN_VOCAB } from './holdAndWin';
import { HOLD_AND_WIN_BASE_CHOREO, HOLD_AND_WIN_FEATURE_CHOREO } from './holdAndWinChoreo';
import { byTemplateId, resolveTemplateId, UNREGISTERED_TEMPLATE_FALLBACK } from './registry';
import { SCATTER_VOCAB } from './scatter';
import { WAYS_VOCAB } from './ways';

// Canonical scaffold container ids (a fresh book-of project's scenes).
const LOADING = 'loading';
const BASEGAME = 'basegame';
const HUD_BAR = 'hudBar';
const HUD_CORNERS = 'hudCorners';
const SPECIAL_BOOK = 'specialBook';
const FS_COUNTER = 'freeSpinCounter';
const FS_INTRO = 'freeSpinIntro';
const FS_OUTRO = 'freeSpinOutro';

// The Hold and Win template's screens (`engine-layout` `referenceLayouts/holdAndWin.ts`).
const JACKPOT_BAR = 'jackpotBar';
const POTS = 'pots';
const RESPIN_BACKGROUND = 'respinBackground';
const RESPIN_BOARD = 'respinBoard';
const RESPIN_COUNTER = 'respinCounter';
const TOTAL_WIN_BAR = 'totalWinBar';
const LETTERS = 'letters';
const LUCKY_SPIN = 'luckySpin';
const WHEEL = 'wheel';
const JACKPOT_WIN = 'jackpotWin';
/** A collector bonus with enhancements: its dials and collectors' total (the reference layout's
 *  `enhancements` option) — a base screen, the dials on screen from the first spin. */
const ENHANCEMENTS = 'enhancements';

/** Every screen the driven game shows once play begins (mounted; cue-driven internal visibility). */
const GAME_SCREENS = [BASEGAME, HUD_BAR, HUD_CORNERS, SPECIAL_BOOK, FS_COUNTER] as const;

/** The screen set of a type without the expanding-symbol mechanic — its scaffold has no
 *  `specialBook` scene. */
const NO_SPECIAL_BOOK_SCREENS = GAME_SCREENS.filter((id) => id !== SPECIAL_BOOK);

/** The Hold and Win screen set: no free-spin counter, no special book; the jackpot bar and the pots
 *  are on screen in the base game and the feature alike. */
const HOLD_AND_WIN_SCREENS = [
	...NO_SPECIAL_BOOK_SCREENS.filter((id) => id !== FS_COUNTER),
	JACKPOT_BAR,
	POTS,
];

/** The `holdAndWin` mode's own screens (`role: 'mode'`) — shown while the mode is on screen. */
const HOLD_AND_WIN_MODE_SCREENS = [
	RESPIN_BACKGROUND,
	RESPIN_BOARD,
	RESPIN_COUNTER,
	TOTAL_WIN_BAR,
	LETTERS,
];

/** A COIN BOARD's screen set (`docs/design/hold-and-win-coin-board.md`): the board is the base game,
 *  so its `respinBoard` screen is on from the start beside the jackpot bar; it has no pots. The
 *  `basegame` screen stays, holding no reels: the runtime draws the board only while it is up. */
const COIN_BOARD_SCREENS = [
	...NO_SPECIAL_BOOK_SCREENS.filter((id) => id !== FS_COUNTER),
	JACKPOT_BAR,
	RESPIN_BOARD,
];

/** A coin board's feature screens: the mode's own, less the board, which never leaves. */
const COIN_BOARD_MODE_SCREENS = HOLD_AND_WIN_MODE_SCREENS.filter((id) => id !== RESPIN_BOARD);

/** The Hold and Win feature screens a project's starter shows. */
const holdAndWinModeScreens = ({ coinBoard = false }: HoldAndWinSeedOptions) =>
	coinBoard ? COIN_BOARD_MODE_SCREENS : HOLD_AND_WIN_MODE_SCREENS;

/** The screens a Hold and Win starter shows once play begins, by its two options. */
const holdAndWinGameScreens = ({
	coinBoard = false,
	enhancements = false,
}: HoldAndWinSeedOptions) => [
	...(coinBoard ? COIN_BOARD_SCREENS : HOLD_AND_WIN_SCREENS),
	...(enhancements ? [ENHANCEMENTS] : []),
];

/** The Hold and Win starter's options: a coin board (its own screens) and a feature with
 *  enhancements (the Enhancements screen up from the start, as the partner's dials are). */
export type HoldAndWinSeedOptions = { coinBoard?: boolean; enhancements?: boolean };

/** The round-holding free-spin screens — shown only around their moment, never at start. */
const HOLD_SCREENS = [FS_INTRO, FS_OUTRO];

/** The linear run a seed chain is built from: mount/unmount a container (optionally holding the
 *  round until it completes), or run a choreography fragment. */
type Beat =
	| { k: 'show'; id: string; awaitComplete?: boolean }
	| { k: 'hide'; id: string }
	| { k: 'steps'; steps: ChoreoStep[] };

/** Index of the step `k`/`ref` in `steps` — a structural anchor the seed splices around, so a
 *  choreography that lost it is a build-time error, not a seed that silently never holds. */
const stepIndex = (
	steps: ChoreoStep[],
	k: 'action' | 'cue',
	ref: string,
	event: string,
): number => {
	const index = steps.findIndex((step) => step.k === k && 'ref' in step && step.ref === ref);
	if (index < 0) throw new Error(`drivenSeed: '${event}' has no ${k} '${ref}' to anchor on`);
	return index;
};

/**
 * Splice the free-spin INTRO / OUTRO screens into their events' choreographies, so each screen is
 * shown for its moment and HOLDS the round on the player's tap:
 *
 *   freeSpinTrigger: … ▶ Show(intro) ▶ intro cues + count ▶ Show(intro, awaitComplete) ▶
 *                    free-game state + intro hide ▶ Hide(intro) ▶ …
 *   freeSpinEnd:     … ▶ outro show cue ▶ Show(outro) ▶ count-up ▶ Show(outro, awaitComplete) ▶
 *                    sounds stop + outro hide ▶ Hide(outro) ▶ …
 *
 * The intro mounts BEFORE its `freeSpinIntroShow` cue, so its bound visual is subscribed when the
 * cue fires. The outro mounts AFTER its `freeSpinOutroShow` cue, because the engine's outro driver
 * resets the count-up-complete latch on that cue — and the outro's tap arms off that latch, so a
 * screen mounted first would arm on the PREVIOUS outro's stale latch. The count-up is TAP TO SKIP, so
 * the outro is a two-stage tap: the first tap lands the total (on pointer-DOWN, which arms the
 * screen's tap), the second continues. A press surface ignores a press already in progress when it
 * armed, so the skip tap's own release cannot dismiss the total it just landed. Any other event's
 * choreography passes through as one beat.
 */
const withFreeSpinScreenHolds = (
	event: string,
	steps: ChoreoStep[],
	{ intro = FS_INTRO, outro = FS_OUTRO }: { intro?: string; outro?: string } = {},
): Beat[] => {
	const slice = (from: number, to?: number): Beat => ({ k: 'steps', steps: steps.slice(from, to) });
	if (event === 'freeSpinTrigger') {
		const show = stepIndex(steps, 'cue', 'freeSpinIntroShow', event);
		const hold = stepIndex(steps, 'cue', 'freeSpinIntroUpdate', event) + 1;
		const hide = stepIndex(steps, 'action', 'freeSpinIntroHide', event) + 1;
		return [
			slice(0, show),
			{ k: 'show', id: intro },
			slice(show, hold),
			{ k: 'show', id: intro, awaitComplete: true },
			slice(hold, hide),
			{ k: 'hide', id: intro },
			slice(hide),
		];
	}
	if (event === 'freeSpinEnd') {
		const show = stepIndex(steps, 'cue', 'freeSpinOutroShow', event) + 1;
		const countUp = stepIndex(steps, 'action', 'freeSpinOutroCountUp', event);
		const hide = stepIndex(steps, 'cue', 'freeSpinOutroHide', event) + 1;
		// `stepIndex` matched it as an action.
		const countUpStep = steps[countUp] as Extract<ChoreoStep, { k: 'action' }>;
		const skippable: ChoreoStep = {
			...countUpStep,
			inputs: { ...countUpStep.inputs, tapToSkip: boolLit(true) },
		};
		return [
			slice(0, show),
			{ k: 'show', id: outro },
			{ k: 'steps', steps: [...steps.slice(show, countUp), skippable] },
			{ k: 'show', id: outro, awaitComplete: true },
			slice(countUp + 1, hide),
			{ k: 'hide', id: outro },
			slice(hide),
		];
	}
	return [{ k: 'steps', steps }];
};

/**
 * Show `screen` for the length of a beat and hide it after — for a screen that DRAWS the beat (the
 * Lucky Spin banner, the wheel, a jackpot) rather than holding the round on a tap. Mounting it is
 * what steps the beat's coded drawing aside (Phase 6's mount-based step-aside), so the two never draw
 * at once. No screen ⇒ the beats unchanged.
 */
const aroundBeat = (screen: string | undefined, beats: Beat[]): Beat[] =>
	screen ? [{ k: 'show', id: screen }, ...beats, { k: 'hide', id: screen }] : beats;

const BUY_FEATURE = 'buyFeature';
const BUY_CONFIRM = 'buyConfirm';
// The scene-node ids of the two takeovers' interactive components (the DEFAULT `buyFeatureScene` /
// `confirmScene` ids every reference layout seeds verbatim). These are the container-event pins'
// `componentId`s — the SAME id the runtime's press gate passes (`node.id` of the placed instance).
const FEATURE_REPEATER = 'buy-feature-cards';
const CONFIRM_DIALOG = 'confirm-dialog';

/**
 * Build the driven seed graph for one template.
 *
 * Parameterised by CHOREOGRAPHY and SCREEN SET rather than duplicated per game type: the whole
 * lifecycle rig (loading splash → tap-to-start → mount the game → the buy-bonus subgraph) is
 * identical for every type built on the shared runtime, and the only things that vary are which
 * book events the type receives and which overlay screens it has, reading `choreo`/`gameScreens`
 * rather than book-of constants.
 *
 * All state is LOCAL to a call, so building one template's seed can never leak nodes into
 * another's (the arrays used to be module-level, which made a second seed impossible).
 */
const buildDrivenSeedGraph = ({
	choreo,
	gameScreens,
	around = {},
}: {
	choreo: Record<string, ChoreoStep[]>;
	gameScreens: readonly string[];
	/** Event → the screen shown for the length of its beat (see {@link aroundBeat}). */
	around?: Readonly<Record<string, string>>;
}): { nodes: Node[]; exec: ExecEdge[]; data: DataEdge[] } => {
	const GS_NODE = 'game_signals';
	const uid = makeChoreoUid();
	const nodes: Node[] = [{ id: GS_NODE, kind: 'gameSignals', pos: { x: 0, y: -200 } }];
	const exec: ExecEdge[] = [];
	const data: DataEdge[] = [];

	interface BuiltBeat {
		entry: string;
		tail: { node: string; pin: string };
	}

	const buildBeat = (beat: Beat, row: number): BuiltBeat => {
		if (beat.k === 'steps') {
			const sub = buildChoreo(beat.steps, uid);
			sub.nodes.forEach((n, i) => (n.pos = { x: 0, y: row * 40 + i * 20 }));
			nodes.push(...sub.nodes);
			exec.push(...sub.exec);
			data.push(...sub.data);
			// Every step list here is linear, so it has exactly one entry + one tail.
			return { entry: sub.entry!, tail: sub.tails[0] };
		}
		const id = uid(beat.k);
		nodes.push(
			beat.k === 'show'
				? {
						id,
						kind: 'showContainer',
						pos: { x: 0, y: row * 40 },
						ref: beat.id,
						...(beat.awaitComplete ? { awaitComplete: true } : {}),
					}
				: { id, kind: 'hideContainer', pos: { x: 0, y: row * 40 }, ref: beat.id },
		);
		return { entry: id, tail: { node: id, pin: 'exec' } };
	};

	/** Chain `beats` linearly and wire the run's entry off `fromPin` of `fromNode`. An empty
	 *  choreography fragment (a splice point at the very start or end) contributes nothing. */
	const wireChain = (fromNode: string, fromPin: string, beats: Beat[], row: number): void => {
		let firstEntry: string | null = null;
		let prevTail: { node: string; pin: string } | null = null;
		for (const beat of beats) {
			if (beat.k === 'steps' && beat.steps.length === 0) continue;
			const built = buildBeat(beat, row);
			if (!firstEntry) firstEntry = built.entry;
			if (prevTail) exec.push({ from: prevTail, to: { node: built.entry, pin: 'exec' } });
			prevTail = built.tail;
		}
		if (firstEntry)
			exec.push({ from: { node: fromNode, pin: fromPin }, to: { node: firstEntry, pin: 'exec' } });
	};

	/** Mount every game screen (basegame reel + HUD + counter/special-book overlays). Idempotent. */
	const showGame = (): Beat[] => gameScreens.map((id) => ({ k: 'show', id }) as Beat);

	// --- Lifecycle chains -------------------------------------------------------

	// load → show the loading splash. (`gameSignals.load` wired ⇒ `flowV2DrivesScreens` is true.)
	wireChain(GS_NODE, 'load', [{ k: 'show', id: LOADING }], 0);

	// complete:loading → the real loading→game transition. Fired by the loading bar's `completeOnLoaded`
	// auto-advance OR a tap-to-continue (both route through `dispatchFlowV2Complete`). An `event` node
	// (not a gameSignals pin — `complete:<id>` is not a vocab signal); validates as a real container id.
	const completeLoading = 'ev_complete_loading';
	nodes.push({
		id: completeLoading,
		kind: 'event',
		pos: { x: 0, y: 40 },
		ref: `complete:${LOADING}`,
	});
	wireChain(completeLoading, 'exec', [{ k: 'hide', id: LOADING }, ...showGame()], 1);

	// tapToStart → unlock audio + (idempotently) mount the game, for a tap-to-start loading screen.
	wireChain(
		GS_NODE,
		'tapToStart',
		[
			{
				k: 'steps',
				steps: [
					{ k: 'cue', ref: 'soundMusic', inputs: { name: enumLit('MusicName', 'bgm_main') } },
				],
			},
			{ k: 'hide', id: LOADING },
			...showGame(),
		],
		2,
	);

	// --- Book-event choreography (canonical BOOK_OF_CHOREO, wired off each gameSignals pin) ----------
	// The cue-driven overlays are already mounted (above), so these choreos' cues toggle the
	// components' internal visibility; the round-holding intro/outro screens are spliced in around
	// their moment (`withFreeSpinScreenHolds`). `reveal` is wired SEPARATELY below (its chain is
	// prefixed with the "Good luck" message flash), so skip it here — an exec-out fans to only ONE edge,
	// so the message show + the choreo cannot both hang off `gameSignals.reveal` directly.
	Object.entries(choreo).forEach(([event, steps], i) => {
		if (event === 'reveal') return;
		wireChain(
			GS_NODE,
			event,
			aroundBeat(around[event], withFreeSpinScreenHolds(event, steps)),
			4 + i,
		);
	});

	// --- §6.3 In-game Text Messages (the two editable, auto-localized defaults) -----------------------
	// These are the "generic text message" primitive the owner asked for: a line of authored text drawn
	// on the game canvas, its text harvested into Invisible Localization, its VISIBILITY driven either by
	// a reactive STATE-GATE or by the flow graph. Both are editable/removable in the /flow-v2 inspector.
	const MSG_CLICK_SPIN = 'msg_click_spin';
	const MSG_GOOD_LUCK = 'msg_good_luck';

	// (1) "Click spin button to start" — ALWAYS visible while the reels are idle. Pure state-gate
	// (`visibleWhile:'idle'`), NO wiring: the game shows it whenever `stateXstateDerived.isIdle()` and
	// hides it the instant a spin leaves idle. This is the sustained-state case flow events can't express.
	nodes.push({
		id: MSG_CLICK_SPIN,
		kind: 'textMessage',
		pos: { x: 320, y: -140 },
		text: 'Click spin button to start',
		// A positioned overlay (not the single-slot info bar) so a standing prompt is never clobbered by a
		// message toast — and a worked example of the `'anchor'` placement.
		placement: 'anchor',
		place: { x: 0.5, y: 0.86 },
		visibleWhile: 'idle',
	});

	// (2) "Good luck" — a BRIEF flash at the start of each spin. Flow-driven: shown when the round's
	// first book event (`reveal`) fires, auto-hidden after ~1.2s (turbo-scaled). Prefixed onto the reveal
	// choreo so it flashes as the reels start, then the normal reveal presentation runs. `reveal` fires
	// every spin (manual + autoplay), so the flash is not limited to manual presses.
	nodes.push({
		id: MSG_GOOD_LUCK,
		kind: 'textMessage',
		pos: { x: 320, y: -80 },
		text: 'Good luck',
		// Route through the game's shared info-bar message line, so it reads like every other in-game
		// message rather than floating at a fixed spot. `place` is ignored for `'infoBar'`.
		placement: 'infoBar',
		place: { x: 0.5, y: 0.45 },
		visibleWhile: 'none',
		autoHideMs: 1200,
	});

	// Build the reveal choreo as its own linear chain, then wire: gameSignals.reveal ▶ goodLuck.show ▶
	// (goodLuck continues immediately — show is non-blocking) ▶ the reveal choreo entry.
	const revealSub = buildChoreo(choreo.reveal, uid);
	revealSub.nodes.forEach((n, i) => (n.pos = { x: 0, y: 4 * 40 + i * 20 }));
	nodes.push(...revealSub.nodes);
	exec.push(...revealSub.exec);
	data.push(...revealSub.data);
	exec.push(
		{ from: { node: GS_NODE, pin: 'reveal' }, to: { node: MSG_GOOD_LUCK, pin: 'show' } },
		{ from: { node: MSG_GOOD_LUCK, pin: 'exec' }, to: { node: revealSub.entry!, pin: 'exec' } },
	);

	// --- Buy-bonus subgraph (Phase 3 Step 5 — the buy flow authored end-to-end in Flow) --------------
	// OPT-IN ONLY: this doc is loaded by `apps/lines` solely via `?flowV2=lines` / `__IE_FLOW_V2_LINES__`
	// / the baked bundle, and is the seed for a NEW driven project. The DEFAULT apps/lines (no flow mode)
	// has no baked doc ⇒ v2 inert ⇒ the imperative `stateModal` buy path runs unchanged; coded games
	// never load this doc. Owning `buyBonus` here makes `routeActionThroughFlow('buyBonus', …)` dispatch
	// the intent into the flow (the imperative `stateModal` buy modal is never opened), and the two
	// container-event pins own the repeater's `onSelect` + the confirm dialog's `onConfirm`/`onCancel`, so
	// the repeater/confirm press gates route those presses to the flow ALONE and the imperative
	// `<BuyFeatureScreen>`/`<ConfirmDialog>` mounts stay suppressed.
	//
	// Macro shape:
	//   event buyBonus ▶ Show(buyFeature)
	//   buyFeature.<repeater>.onSelect(betModeKey) ▶ selectBetMode(betModeKey) ▶ Hide(buyFeature) ▶ Show(buyConfirm)
	//   buyConfirm.<confirmDialog>.onConfirm ▶ commitBuyBonus ▶ Hide(buyConfirm)
	//   buyConfirm.<confirmDialog>.onCancel ▶ Hide(buyConfirm) ▶ Show(buyFeature)  (a SECOND show node — an
	//     exec-in takes at most one predecessor, so the cancel path re-mounts buyFeature via its own node;
	//     the runtime keys `onSelect` ownership by componentId, so a card press still routes to the FIRST
	//     node's wired `onSelect` edge whichever show node re-mounted the menu.)
	const SELECT_PIN = containerEventDeclId(FEATURE_REPEATER, REPEATER_SELECT_EVENT);
	const SELECT_KEY_PIN = `${SELECT_PIN}.${REPEATER_SELECTED_KEY}`;

	// The PRE-GATE part (intent ▶ show the select menu; a card press arms the mode + swaps to confirm).
	const BUY = {
		event: 'buy_event',
		showFeature: 'buy_showFeature',
		arm: 'buy_selectBetMode',
		hideFeature: 'buy_hideFeature',
	} as const;

	nodes.push(
		{ id: BUY.event, kind: 'event', pos: { x: 500, y: 0 }, ref: 'buyBonus' },
		{ id: BUY.showFeature, kind: 'showContainer', pos: { x: 500, y: 40 }, ref: BUY_FEATURE },
		{ id: BUY.arm, kind: 'action', pos: { x: 500, y: 80 }, ref: 'selectBetMode' },
		{ id: BUY.hideFeature, kind: 'hideContainer', pos: { x: 500, y: 120 }, ref: BUY_FEATURE },
	);

	// The confirm-gate PORTION is the reusable `ConfirmGatedAction` unit (Phase 3 Step 6): Show(buyConfirm)
	// → confirm ▶ commitBuyBonus ▶ Hide(buyConfirm); cancel ▶ Hide(buyConfirm) ▶ Show(buyFeature). It is
	// spliced in as TOP-LEVEL nodes/edges (NOT a `group`: `flowOwnsContainerEvent` reads the RAW graph, so a
	// grouped confirm dialog's `onConfirm`/`onCancel` would be invisible to the ownership predicate and the
	// coded press would double-fire). See `builders/confirmGate.ts` for the mechanism decision.
	const buyConfirmGate = buildConfirmGate({
		idPrefix: 'buy',
		promptContainerId: BUY_FEATURE,
		confirmContainerId: BUY_CONFIRM,
		confirmComponentId: CONFIRM_DIALOG,
		onConfirmedActionRef: 'commitBuyBonus',
		pos: { x: 500, y: 160 },
	});
	nodes.push(...buyConfirmGate.nodes);

	exec.push(
		// intent ▶ show the select menu.
		{ from: { node: BUY.event, pin: 'exec' }, to: { node: BUY.showFeature, pin: 'exec' } },
		// a card press (fused onSelect) ▶ arm the picked mode ▶ swap select → confirm (the gate's entry).
		{ from: { node: BUY.showFeature, pin: SELECT_PIN }, to: { node: BUY.arm, pin: 'exec' } },
		{ from: { node: BUY.arm, pin: 'exec' }, to: { node: BUY.hideFeature, pin: 'exec' } },
		{ from: { node: BUY.hideFeature, pin: 'exec' }, to: buyConfirmGate.entry },
		// confirm ▶ commit ▶ Hide; cancel ▶ Hide ▶ re-Show buyFeature — all from the reusable confirm gate.
		...buyConfirmGate.exec,
	);

	// The pressed card's key flows through the fused data-out into `selectBetMode`'s `betModeKey` data-in.
	data.push({
		from: { node: BUY.showFeature, pin: SELECT_KEY_PIN },
		to: { node: BUY.arm, pin: REPEATER_SELECTED_KEY },
	});

	return { nodes, exec, data };
};

/**
 * The container-event surface the driven seed's BUY subgraph wires its fused pins against — the
 * `buyFeature` repeater's `onSelect` (+ `betModeKey` payload) and the `buyConfirm` dialog's
 * `onConfirm`/`onCancel`. `validateFlowDoc` needs this map to resolve those fused-pin exec/data edges
 * as REAL endpoints (the `/flow-v2` editor derives the equivalent map from the Scene Editor's
 * `buyFeature`/`buyConfirm` scenes). Keyed by ContainerId; the componentIds are the DEFAULT scene-node
 * ids every reference layout seeds. Exported so the seed-validation callers (seed-flow-v2, the driven
 * harness) share ONE source of the buy pins rather than re-deriving them.
 *
 * The buy subgraph is part of the shared lifecycle rig, so this map is the same for every template.
 */
export const BOOK_OF_DRIVEN_SEED_CONTAINER_EVENTS: Record<string, ContainerEventDecl[]> = {
	[BUY_FEATURE]: deriveContainerEvents([repeaterSelectConfiguredEvent(FEATURE_REPEATER)]),
	[BUY_CONFIRM]: deriveContainerEvents(
		componentSignalConfiguredEvents(CONFIRM_DIALOG, ['confirm', 'cancel']),
	),
};

/**
 * Every container the driven seed declares, in z order. `z` is a fallback tiebreak only — the
 * runtime re-stamps each container's z from the Scene-Editor order (`layeredContainers`, which also
 * honours a scene's "Always on top"). Base low, overlays high, the buy takeovers above the HUD
 * (modal), splash on top.
 *
 * A template declares the subset its screen set covers; the loading splash and the two buy
 * takeovers are part of the shared rig, so they are always present, and so are the two
 * round-holding free-spin screens for every template that has free spins.
 */
const SEED_CONTAINERS: { id: string; z: number }[] = [
	{ id: RESPIN_BACKGROUND, z: -10 },
	{ id: BASEGAME, z: 0 },
	{ id: JACKPOT_BAR, z: 10 },
	{ id: POTS, z: 10 },
	{ id: RESPIN_BOARD, z: 20 },
	{ id: RESPIN_COUNTER, z: 25 },
	{ id: TOTAL_WIN_BAR, z: 25 },
	{ id: LETTERS, z: 25 },
	{ id: ENHANCEMENTS, z: 25 },
	{ id: FS_COUNTER, z: 30 },
	{ id: SPECIAL_BOOK, z: 40 },
	{ id: FS_INTRO, z: 50 },
	{ id: FS_OUTRO, z: 50 },
	{ id: LUCKY_SPIN, z: 50 },
	{ id: WHEEL, z: 50 },
	{ id: JACKPOT_WIN, z: 55 },
	{ id: HUD_BAR, z: 60 },
	{ id: HUD_CORNERS, z: 60 },
	{ id: BUY_FEATURE, z: 90 },
	{ id: BUY_CONFIRM, z: 95 },
	{ id: LOADING, z: 100 },
];

/** The {@link ContainerRef}s a seed declares for `ids`, at the seed's z, in z order. */
export const seedContainerRefs = (ids: readonly string[]): ContainerRef[] =>
	SEED_CONTAINERS.filter(({ id }) => ids.includes(id)).map(({ id, z }) => ({
		id,
		sceneId: id,
		z,
	}));

/** Declared regardless of screen set — the splash and the two buy takeovers, plus the two
 *  round-holding free-spin screens when the template has free spins; each is shown by its own chain
 *  rather than at start. */
const lifecycleContainers = (vocab: TemplateVocabulary): string[] => [
	LOADING,
	BUY_FEATURE,
	BUY_CONFIRM,
	...(vocab.events.some((e) => e.name === 'freeSpinTrigger') ? HOLD_SCREENS : []),
];

/**
 * The fully flow-driven new-project starter flow for one template. Owns `load` ⇒ drives every screen.
 *
 * The choreography is PROJECTED onto the template's own vocabulary, so a type that lacks a mechanic
 * is never seeded with beats it cannot fire — the reason this is derived rather than hand-written per
 * type (see {@link choreoForVocabulary}). A template whose mechanic adds events passes its own on top.
 */
const buildDrivenSeed = (
	vocab: TemplateVocabulary,
	gameScreens: readonly string[],
	{
		choreo = choreoForVocabulary(BOOK_OF_CHOREO, vocab),
		around,
		declared = [],
	}: {
		choreo?: Record<string, ChoreoStep[]>;
		around?: Readonly<Record<string, string>>;
		/** Screens the doc shows from chains of its own (a mode's), beyond the game and rig. */
		declared?: readonly string[];
	} = {},
): FlowDoc => {
	const shown = [...gameScreens, ...lifecycleContainers(vocab), ...declared];
	return {
		version: 2,
		templateId: vocab.templateId,
		graph: buildDrivenSeedGraph({ choreo, gameScreens, around }),
		containers: seedContainerRefs(shown),
	};
};

/**
 * A graph of entry chains: each choreography wired off its event's pin on one `gameSignals` node (as
 * `frame` wraps it, e.g. inside a screen), and each `entries` node followed by its beats. Every id
 * carries `prefix`, so a section built here never collides with another (ids are unique across all
 * sections of a doc), and its nodes stack down from `x`, clear of the other sections' columns.
 */
export const buildEntryGraph = ({
	prefix,
	x,
	choreo = {},
	entries = [],
	frame = (_event, steps) => [{ k: 'steps', steps }],
}: {
	prefix: string;
	x: number;
	choreo?: Record<string, ChoreoStep[]>;
	entries?: { node: Node; beats: Beat[] }[];
	frame?: (event: string, steps: ChoreoStep[]) => Beat[];
}): Graph => {
	const next = makeChoreoUid();
	const uid = (kind: string) => next(`${prefix}_${kind}`);
	const nodes: Node[] = [];
	const exec: ExecEdge[] = [];
	const data: DataEdge[] = [];
	let y = 0;
	const place = (node: Node): Node => {
		node.pos = { x, y };
		y += 20;
		return node;
	};
	const chain = (from: PinPath, beats: Beat[]): void => {
		let tail = from;
		const link = (entry: string) => exec.push({ from: tail, to: { node: entry, pin: 'exec' } });
		for (const beat of beats) {
			if (beat.k !== 'steps') {
				const id = uid(beat.k);
				nodes.push(
					place(
						beat.k === 'show'
							? {
									id,
									kind: 'showContainer',
									pos: { x, y },
									ref: beat.id,
									...(beat.awaitComplete ? { awaitComplete: true } : {}),
								}
							: { id, kind: 'hideContainer', pos: { x, y }, ref: beat.id },
					),
				);
				link(id);
				tail = { node: id, pin: 'exec' };
				continue;
			}
			const sub = buildChoreo(beat.steps, uid);
			if (!sub.entry) continue;
			nodes.push(...sub.nodes.map(place));
			exec.push(...sub.exec);
			data.push(...sub.data);
			link(sub.entry);
			tail = sub.tails[0];
		}
		y += 40;
	};
	const events = Object.entries(choreo);
	if (events.length) {
		const signals = place({ id: `${prefix}_game_signals`, kind: 'gameSignals', pos: { x, y } });
		nodes.push(signals);
		for (const [event, steps] of events)
			chain({ node: signals.id, pin: event }, frame(event, steps));
	}
	for (const { node, beats } of entries) {
		nodes.push(place(node));
		chain({ node: node.id, pin: 'exec' }, beats);
	}
	return { nodes, exec, data };
};

/** The book-of starter flow — the full screen set, the full choreography. */
export const BOOK_OF_DRIVEN_SEED_DOC: FlowDoc = buildDrivenSeed(BOOK_OF_VOCAB, GAME_SCREENS);

/**
 * The ways starter flow. Same lifecycle rig and same presentation; no `specialBook` screen, and no
 * expanding-symbol beats — `choreoForVocabulary` drops the two book events outright and strips the
 * `specialBookHide` cue out of the middle of `freeSpinEnd`.
 */
export const WAYS_DRIVEN_SEED_DOC: FlowDoc = buildDrivenSeed(WAYS_VOCAB, NO_SPECIAL_BOOK_SCREENS);

/**
 * The cluster and scatter starter flows: the ways flow, typed against their own vocabularies.
 *
 * Their cascade events (`tumbleBoard`, `updateTumbleWin`, `updateGlobalMult`, and scatter's
 * `boardMultiplierInfo`) stay UNWIRED, so they fall through to the coded handlers. A tumble step
 * ends by re-seating the reel board on the board the cascade left behind, a value no accessor
 * exposes, so a flow-owned step would leave the reels showing the pre-tumble board. The tumble and
 * multiplier overlays mount beside the reels, so the coded steps play under a driven flow.
 */
export const CLUSTER_DRIVEN_SEED_DOC: FlowDoc = buildDrivenSeed(
	CLUSTER_VOCAB,
	NO_SPECIAL_BOOK_SCREENS,
);
export const SCATTER_DRIVEN_SEED_DOC: FlowDoc = buildDrivenSeed(
	SCATTER_VOCAB,
	NO_SPECIAL_BOOK_SCREENS,
);

/** The Hold and Win game mode's id — the primary respin mode of every Hold and Win project. */
const HOLD_AND_WIN_MODE = 'holdAndWin';

const music = (name: string): ChoreoStep[] => [
	{ k: 'cue', ref: 'soundMusic', inputs: { name: enumLit('MusicName', name) } },
];

/**
 * Respin mode `modeId`'s copy of a reference mode screen: the `holdAndWin` mode shows the reference
 * screen, any other its own `<screen>-<modeId>` copy (the Scene Editor's seeding, bonus-games 5b).
 */
export const modeScreenId = (screen: string, modeId: string): string =>
	modeId === HOLD_AND_WIN_MODE ? screen : `${screen}-${modeId}`;

/** The container refs a respin mode's section shows, `ids` being its screens: each at its
 *  reference screen's z. */
export const modeContainerRefs = (ids: readonly string[], modeId: string): ContainerRef[] =>
	SEED_CONTAINERS.flatMap(({ id, z }) => {
		const own = modeScreenId(id, modeId);
		return ids.includes(own) ? [{ id: own, sceneId: own, z }] : [];
	});

/**
 * The `modes.<modeId>` section of the Hold and Win starter flow (described below) for respin mode
 * `modeId`, every node id carrying `prefix` and every screen being that mode's own
 * ({@link modeScreenId}). Also what `graftAddOnSteps` adds for each respin mode a project's flow has
 * no section for, under a prefix no id of that doc uses.
 */
export const holdAndWinModeGraph = (
	prefix: string,
	modeId: string = HOLD_AND_WIN_MODE,
	options: HoldAndWinSeedOptions = {},
): Graph => {
	const screen = (id: string) => modeScreenId(id, modeId);
	const modeScreens = holdAndWinModeScreens(options).map(screen);
	const modeTrigger = (on: 'enter' | 'exit'): Node => ({
		id: `${prefix}_${on}`,
		kind: 'modeTrigger',
		pos: { x: 0, y: 0 },
		modeId,
		on,
	});
	/** The mode's screens up and its music on — what entering the mode does, and what a resume
	 *  (which rebuilds the mode stack silently, with no enter) needs from the first snapshot. Both are
	 *  idempotent: a shown screen stays, a playing track is not restarted. */
	const modeOn: Beat[] = [
		...modeScreens.map((id): Beat => ({ k: 'show', id })),
		{ k: 'steps', steps: music('bgm_freespin') },
	];
	const beatScreens: Readonly<Record<string, string>> = {
		holdAndWinWheel: screen(WHEEL),
		jackpotWin: screen(JACKPOT_WIN),
	};
	return buildEntryGraph({
		prefix,
		x: 0,
		choreo: HOLD_AND_WIN_FEATURE_CHOREO,
		frame: (event, steps) =>
			event === 'holdAndWinState'
				? [...modeOn, { k: 'steps', steps }]
				: aroundBeat(beatScreens[event], [{ k: 'steps', steps }]),
		entries: [
			{ node: modeTrigger('enter'), beats: modeOn },
			{
				node: modeTrigger('exit'),
				beats: modeScreens.map((id): Beat => ({ k: 'hide', id })),
			},
		],
	});
};

/**
 * The Hold and Win starter flow: a new project plays the whole feature with the coded-default
 * presentation and zero authoring.
 *
 * - **Global graph**: the shared lifecycle rig and base-game presentation (no free spins and no
 *   special book; the kind has neither) with the jackpot bar and the pots (and a collector bonus's
 *   Enhancements screen) on screen from the start,
 *   plus the base-game beats of the mechanic: the Lucky Spin intro (inside the `luckySpin` screen),
 *   the pots filling, the instant collect, a base-game jackpot. **On all modes finished** brings the
 *   base music back once the feature is over (a no-op while it already plays). The round's own
 *   return beats, the collect (`setTotalWin`) and the big win (`setWin`), are book events that follow
 *   the feature's end, so they keep their global chains.
 * - **`modes.holdAndWin`**: every respin-board beat, from the trigger that swaps the board in to the
 *   end that flies the tally into the Total Win bar and swaps back; the wheel and a jackpot play
 *   inside their `wheel` / `jackpotWin` screens. A signal the section handles goes there while the
 *   mode is on screen; everything else falls back to the global graph. Its **Mode trigger (enter)**
 *   shows the mode's screens (backdrop, board frame, counter, Total Win bar, letters) and starts the
 *   feature music; **(exit)** — after `holdAndWinEnd` has presented, so the tally has landed in the
 *   Total Win bar — hides them. A resume rebuilds the mode stack without an enter, so the
 *   `holdAndWinState` chain (the snapshot a resume replays first) does the same showing first.
 *
 * Each beat screen is mounted only for its beat, and while it is mounted the beat's coded drawing
 * steps aside (Phase 6), so nothing draws twice. The feature intro / outro (tap screens) are left
 * for authors: the coded feature has no tap at its start or end.
 *
 * Events with no beat of their own (the random metre, the meter restatement) stay unwired, so their
 * coded handler runs.
 */
const holdAndWinDrivenSeed = (options: HoldAndWinSeedOptions = {}): FlowDoc => {
	const { coinBoard = false } = options;
	const choreo = {
		...choreoForVocabulary(BOOK_OF_CHOREO, HOLD_AND_WIN_VOCAB),
		...HOLD_AND_WIN_BASE_CHOREO,
	};
	// A coin board pays no line in its base game, so it seeds no line-win chain (a `winInfo` that did
	// arrive would run its coded handler).
	if (coinBoard) delete choreo.winInfo;
	const base = buildDrivenSeed(HOLD_AND_WIN_VOCAB, holdAndWinGameScreens(options), {
		choreo,
		around: { luckySpin: LUCKY_SPIN },
		declared: [...holdAndWinModeScreens(options), LUCKY_SPIN, WHEEL, JACKPOT_WIN],
	});
	// Right of the global rig (x 0) and the buy subgraph (x 500).
	const backToBase = buildEntryGraph({
		prefix: 'base',
		x: 900,
		entries: [
			{
				node: { id: 'all_modes_finished', kind: 'allModesFinished', pos: { x: 0, y: 0 } },
				beats: [{ k: 'steps', steps: music('bgm_main') }],
			},
		],
	});
	return {
		...base,
		graph: {
			nodes: [...base.graph.nodes, ...backToBase.nodes],
			exec: [...base.graph.exec, ...backToBase.exec],
			data: [...base.graph.data, ...backToBase.data],
		},
		modes: {
			[HOLD_AND_WIN_MODE]: { graph: holdAndWinModeGraph('hw', HOLD_AND_WIN_MODE, options) },
		},
	};
};

export const HOLD_AND_WIN_DRIVEN_SEED_DOC: FlowDoc = holdAndWinDrivenSeed();

/**
 * The Hold and Win starter flow for a COIN BOARD (`docs/design/hold-and-win-coin-board.md`) — the
 * same template (`holdAndWin`: its vocabulary, its feature beats), with the coin board's screens: the
 * board (`respinBoard`) and the jackpot bar are on from the start, beside the base game screen that
 * hosts the board; entering the feature shows only its own screens (backdrop, counter, Total Win bar,
 * letters) and leaving hides only those, so the board never swaps out. No pots and no line-win chain.
 * A new coin-board project is seeded with it ({@link freshDrivenSeedDoc}`(…, { coinBoard: true })`);
 * a stored flow is never rewritten.
 */
export const HOLD_AND_WIN_COIN_BOARD_DRIVEN_SEED_DOC: FlowDoc = holdAndWinDrivenSeed({
	coinBoard: true,
});

/** The free-spin events a spins mode plays its spins with, and so its section presents. */
export const SPINS_MODE_EVENTS: readonly string[] = [
	'freeSpinTrigger',
	'updateFreeSpin',
	'freeSpinEnd',
];

/** Spins mode `modeId`'s copy of a free-spin screen: `<screen>-<modeId>` (the Scene Editor's
 *  seeding, bonus-games Phase 8c). */
export const spinsScreenId = (screen: string, modeId: string): string => `${screen}-${modeId}`;

/** The container refs a spins mode's section shows, `ids` being its screens: each at the z of the
 *  free-spin screen it copies. */
export const spinsContainerRefs = (ids: readonly string[], modeId: string): ContainerRef[] =>
	SEED_CONTAINERS.flatMap(({ id, z }) => {
		const own = spinsScreenId(id, modeId);
		return ids.includes(own) ? [{ id: own, sceneId: own, z }] : [];
	});

/**
 * The `modes.<modeId>` section for SPINS mode `modeId` (`GameModeDecl.spins`, bonus-games Phase 8): it
 * plays as free spins inside its own mode, so its section presents `freeSpinTrigger`,
 * `updateFreeSpin` and `freeSpinEnd` with the template's own free-spin choreography (`vocab`), on the
 * mode's own `-<modeId>` screens: the intro and the outro each shown for its moment and holding the
 * round on a tap, as the starter flow does for the base game's free spins. Every other event of a
 * spin falls back to the global graph.
 *
 * `swapCounter` (a flow that drives the screens and mounts the base counter): entering the mode hides
 * the base game's counter and shows the mode's, and leaving it swaps back. A resume rebuilds the mode
 * stack without an enter, so `updateFreeSpin` (the snapshot a resume replays) swaps too; both are
 * idempotent. Without it the counter is the coded one, which draws the mode's copy itself.
 */
export const spinsModeGraph = (
	prefix: string,
	modeId: string,
	vocab: TemplateVocabulary,
	{ swapCounter = false }: { swapCounter?: boolean } = {},
): Graph => {
	const screen = (id: string) => spinsScreenId(id, modeId);
	const all = choreoForVocabulary(BOOK_OF_CHOREO, vocab);
	const choreo = Object.fromEntries(
		SPINS_MODE_EVENTS.filter((event) => all[event]).map((event) => [event, all[event]]),
	);
	const counterOn: Beat[] = swapCounter
		? [
				{ k: 'hide', id: FS_COUNTER },
				{ k: 'show', id: screen(FS_COUNTER) },
			]
		: [];
	const counterOff: Beat[] = swapCounter
		? [
				{ k: 'hide', id: screen(FS_COUNTER) },
				{ k: 'show', id: FS_COUNTER },
			]
		: [];
	const modeTrigger = (on: 'enter' | 'exit'): Node => ({
		id: `${prefix}_${on}`,
		kind: 'modeTrigger',
		pos: { x: 0, y: 0 },
		modeId,
		on,
	});
	return buildEntryGraph({
		prefix,
		x: 0,
		choreo,
		frame: (event, steps) =>
			event === 'updateFreeSpin'
				? [...counterOn, { k: 'steps', steps }]
				: withFreeSpinScreenHolds(event, steps, {
						intro: screen(FS_INTRO),
						outro: screen(FS_OUTRO),
					}),
		entries: swapCounter
			? [
					{ node: modeTrigger('enter'), beats: counterOn },
					{ node: modeTrigger('exit'), beats: counterOff },
				]
			: [],
	});
};

/** The driven seed's function library — empty (the choreographies are linear/forEach chains). */
export const BOOK_OF_DRIVEN_SEED_LIBRARY: FunctionLibraryDoc = { version: 2, functions: [] };

/** Every template that ships a starter flow, keyed by `templateId`. */
export const DRIVEN_SEEDS: Readonly<Record<string, FlowDoc>> = /* @__PURE__ */ byTemplateId([
	BOOK_OF_DRIVEN_SEED_DOC,
	WAYS_DRIVEN_SEED_DOC,
	CLUSTER_DRIVEN_SEED_DOC,
	SCATTER_DRIVEN_SEED_DOC,
	HOLD_AND_WIN_DRIVEN_SEED_DOC,
	MATCH3_DRIVEN_SEED_DOC,
	ARCADE_DRIVEN_SEED_DOC,
	CARD_DRIVEN_SEED_DOC,
	PACK_SEED_DOC,
]);

/**
 * Built-in kinds that ship no starter flow of their own, and the seed each one is scaffolded with —
 * named so the borrowing is visible rather than a silent floor. The borrowed seed carries ITS
 * `templateId`, so such a project also runs that template's vocabulary. An entry may name another
 * entry, and the chain is followed.
 *  - `lines`: the Book-of seed (parity — what it has always been given).
 */
export const DRIVEN_SEED_FALLBACKS: Readonly<Record<string, string>> = {
	lines: BOOK_OF_DRIVEN_SEED_DOC.templateId,
};

/**
 * The seed id a game type resolves to: its own when registered, else through
 * {@link DRIVEN_SEED_FALLBACKS}, else the Book-of seed (an author-created custom kind) — matching
 * `templateVocabulary()`: an editor that opened on a blank canvas would be a worse failure than one
 * that opened on a flow to edit.
 */
export const drivenSeedTemplateId = (gameType?: string): string =>
	resolveTemplateId(gameType, DRIVEN_SEEDS, DRIVEN_SEED_FALLBACKS, UNREGISTERED_TEMPLATE_FALLBACK);

/**
 * A fresh DEEP CLONE of the starter flow for a game type — the doc a new project is seeded with, so
 * it owns an independent copy the editor can mutate + save without touching the shared reference.
 * `coinBoard` (a Hold and Win project whose Game Config carries a coin board) picks the coin board's
 * starter; `enhancements` (one whose respin mode draws enhancements) shows the Enhancements screen
 * from the start and never hides it. Every other type ignores both.
 */
export function freshDrivenSeedDoc(
	gameType?: string,
	{ coinBoard = false, enhancements = false }: HoldAndWinSeedOptions = {},
): FlowDoc {
	const id = drivenSeedTemplateId(gameType);
	const holdAndWin = id === HOLD_AND_WIN_DRIVEN_SEED_DOC.templateId;
	const seed =
		holdAndWin && enhancements
			? holdAndWinDrivenSeed({ coinBoard, enhancements })
			: coinBoard && holdAndWin
				? HOLD_AND_WIN_COIN_BOARD_DRIVEN_SEED_DOC
				: DRIVEN_SEEDS[id];
	return JSON.parse(JSON.stringify(seed)) as FlowDoc;
}
