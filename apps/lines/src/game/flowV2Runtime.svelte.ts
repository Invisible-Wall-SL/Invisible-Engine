/**
 * Invisible Flow v2 — the apps/lines runtime wiring (Phase 4b, design `invisible-flow-v2-schema.md`
 * §10). The first time a v2 flow drives pixels in a real game.
 *
 * It builds the DEDICATED v2 interpreter's run context (`runFlowEvent(doc, ctx, event, payload)`)
 * wired to THIS game's real primitives — the SAME `eventEmitter`, `stateBetDerived.timeScale`,
 * `waitForTimeout`, effect registry (`flowEffect`) and `$engine` reader (`linesEngineReader`) the
 * coded path uses — plus the z-ordered container mount model (`createContainerMountModel`).
 * Show/hide land in the model; the model's `onChange` mirror re-renders the generic
 * `<FlowV2Mount>` in Game.svelte.
 *
 * SHIP SOURCE: `loadFlowV2Doc()` sources from the baked bundle (`bakedFlowV2Doc()`) — so an
 * authored v2 flow ships — with dev escape hatches on top (`__IE_FLOW_V2_DOC__` ad-hoc;
 * `__IE_FLOW_V2_LINES__` the committed reference flow). Unset + un-baked ⇒ v2 stays inert and the
 * coded path owns the game (parity). EVENT OWNERSHIP (`ownsEvent` + `playBook.ts`): a v2 flow
 * drives ONLY the events it authors — each SUPPRESSES its coded twin (no doubling) — with
 * everything un-owned still coded (parity). Cues broadcast AWAITED (`broadcastAsync`),
 * so a `fireCue` blocks on its subscribers' completion like the coded handlers' awaited broadcasts.
 *
 * Phase 4c — the game runs against the REAL template vocabulary resolved from the loaded doc's
 * `templateId` via the registry of the vocabularies this build carries (`runtimeVocabularies`) — the SAME
 * contract the `/flow-v2` editor authors against — and BACKS every surface it declares: `actions` →
 * `flowEffect`, `cues` → `eventEmitter.broadcast`, `collections`/`$engine` reads → `linesEngineReader`.
 * `assertVocabBacked` warns (dev) if an authored action has no implementation.
 */

import type { LayoutDoc, Scene } from 'engine-layout';
import {
	componentTimelinesFor,
	registerComponentValues,
	cueAnimationDurationMs,
	componentSignalListeners,
	cueHolds,
	emitComponentSignal,
	ENTER_SIGNAL,
	flipbookCycleMs,
	getComponent,
	clearFlowInstanceStash,
	dropFlowInstanceStash,
	getFlowInstance,
	getFlowInstanceOn,
	onFlowInstanceDrop,
	isRegisteredComponentSignal,
	resolveEffect,
	sceneAnimationDurationMs,
	sceneLayerZIndex,
	stashFlowInstanceInput,
	sceneSpawnLayers,
	spawnLayerSpec,
	watchFlowInstance,
} from 'engine-layout';
import { spawnStore } from 'engine-layout/svelte';
import { emitterSecondsToWallMs } from 'engine-fx';
import { flowAddOnsOf, resolveOutcome } from 'game-config';
import type {
	CinematicNodeDriver,
	MountedContainerRef,
	ScreenNodeDrive,
} from 'engine-layout/svelte';
import {
	awaitCompleteContainerIds,
	createContainerMountModel,
	createFlowState,
	createFlowV2Env,
	docVariables,
	flattenGroups,
	flowUsesState,
	flowGraphs,
	flowHandlesModeTransitions,
	flowOwnsContainerEvent,
	flowOwnsInstanceEvent,
	flowOwnsSignal,
	flowOwnsSpawnedEvent,
	flowScreenDrivingStatus,
	flowUsesSpawn,
	hideContainerIds,
	modeEntryHolds,
	runFlowContainerEvent,
	runFlowEvent,
	runFlowInstanceEvent,
	runFlowModeTransition,
	runFlowSpawnedEvent,
	runFlowStateEntry,
	spawnedIdOf,
	SCREEN_LIFECYCLE_SIGNALS,
	signalChainCallsAction,
	startupOnlyContainers,
	startupShownContainers,
	variableValueSources,
	usedContainerIds,
	vocabularyIn,
	withAddOns,
	withOutcome,
	type ContainerMountModel,
	type FlowState,
	type FlowStateEntry,
	type FlowDoc as FlowDocV2,
	type FunctionLibraryDoc,
	type MountedContainer,
	type RunContext,
	type SpawnAt,
	type TemplateVocabulary,
	type TextMessageNode,
} from 'engine-flow-v2';
import { tick, untrack } from 'svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { stateBetDerived } from 'state-shared';
import { eventScope } from 'utils-event-emitter';
import { roundSkip } from 'utils-shared/skipToken';

import {
	bakedCinematic,
	bakedCinematics,
	bakedFlowV2Doc,
	bakedFlowV2Library,
} from '../editor-scenes';
import { createCueRedelivery } from './cueRedelivery';
import { recordDeterminismCue } from './determinism';
import { eventEmitter } from './eventEmitter';
import { stateApp } from './stateApp';
import { stateLayoutDerived } from './stateLayout';
import { familyBoardActions, runtimeVocabularies } from './familyFlow';
import { boardEffect, boardValue } from './flowBoardEffects';
import { flowEffect, flowEffectNames } from './flowEffects';
import { withMissingScreenReport } from './flowV2MissingScreens';
import { enginePotsScreen, type EnginePotsScreen } from './flowV2PotsScreen';
import { createScreenDrives } from './screenDrives.svelte';
import { engineBannerScreens, type EngineBannerScreen } from './flowV2BannerScreens';
import { getActiveGameConfig } from './gameConfig';
import { configuredMeters } from './holdAndWinMeters.svelte';
import { INTENT_COMMANDS } from './flowIntentCommands';
import { createInstanceWaits } from './flowInstanceWaits';
import { flowKeyActions, typingInto } from './flowKeys';
import { linesEngineReader } from './flowEngineReader';
import { stateModes } from './stateModes.svelte';
import type { ModeTransition } from 'engine-game';
import { awaitCue, waitPresentation } from './unskippablePresentation';
import { LINES_FLOW_V2_DOC, LINES_FLOW_V2_LIBRARY } from './flowV2Doc';
import { LINES_FLOW_V2_STACKED_DOC } from './flowV2StackedDoc';

declare global {
	/** DEV opt-in: an arbitrary v2 FlowDoc injected at runtime so a v2 flow can drive the game
	 *  WITHOUT a bake/deploy (the Phase-4b live-verify hook). Unset on a normal boot ⇒ v2 inert. */

	var __IE_FLOW_V2_DOC__: FlowDocV2 | undefined;
	/** DEV opt-in: the shared function library the v2 doc's `functionCall` nodes resolve against
	 *  (the editor's `_shared/flow-v2/functions.json`). Unset ⇒ an empty library (calls no-op). */

	var __IE_FLOW_V2_LIB__: FunctionLibraryDoc | undefined;
	/** DEV opt-in: load the COMMITTED reference book-of flow (`LINES_FLOW_V2_DOC` + its library) so
	 *  v2 drives a real game without a bake. Unset ⇒ not loaded. */

	var __IE_FLOW_V2_LINES__: boolean | undefined;
	/** DEV opt-in: load the stacked-picture verify flow (`LINES_FLOW_V2_STACKED_DOC` — the reference
	 *  flow + an `enableStackedPictures` node on `reveal`) so the mode activates through the REAL flow
	 *  interpreter. Mirrors `?flowV2=stacked`. Unset ⇒ not loaded. */

	var __IE_FLOW_V2_STACKED__: boolean | undefined;
	/** DEBUG: an ordered trace of every flow op (event / show / hide / HOLD / RELEASE / complete /
	 *  cue / action), captured when logging is on (`?flowlog=1`). Read it in the console to see exactly
	 *  what the flow did, in order — the answer to "why didn't my screen show". */

	var __IE_FLOW_V2_TRACE__: string[] | undefined;
}

/**
 * DEV coverage guard — every `action` the resolved template vocabulary declares MUST resolve to a
 * real implementation in the `flowEffect` registry, else an authored flow would silently no-op that
 * action. Logged (not thrown) so a partial in-progress vocab never crashes a boot; runs once when
 * the handle is built. Empty diff on a normal boot (the vocab + registry are kept in lock-step).
 */
const assertVocabBacked = (vocab: TemplateVocabulary): void => {
	// An action is backed by the `flowEffect` registry OR routed to the `invokeIntent` bridge.
	const implemented = new Set([
		...flowEffectNames,
		...familyBoardActions(),
		...Object.keys(INTENT_COMMANDS),
	]);
	const missing = vocab.actions.map((a) => a.name).filter((n) => !implemented.has(n));
	if (missing.length) {
		console.warn(
			`[flow-v2] vocabulary actions with no flowEffect implementation: ${missing.join(', ')}`,
		);
	}
};

/** True when the URL opts into the committed reference flow (`?flowV2=lines` or `?flowV2=1`). Read at
 *  BOOT, so — unlike a `window` global — it SURVIVES a reload: paste the URL and the v2 flow drives the
 *  game. This is the natural verify hook (a console global can't be set before the game mounts). */
const flowV2UrlOptIn = (): boolean => {
	if (typeof globalThis === 'undefined' || !globalThis.location) return false;
	const v = new URLSearchParams(globalThis.location.search).get('flowV2');
	return v === 'lines' || v === '1';
};

/** True when the URL opts into the stacked-picture verify flow (`?flowV2=stacked`). Read at BOOT so it
 *  survives a reload — the natural way to test the mode's REAL Flow activation path. */
const flowV2StackedOptIn = (): boolean => {
	if (typeof globalThis === 'undefined' || !globalThis.location) return false;
	return new URLSearchParams(globalThis.location.search).get('flowV2') === 'stacked';
};

/** True when the URL opts into flow TRACE LOGGING (`?flowlog=1`). Read at BOOT so it survives a reload
 *  — the reproducible way to see what a shipped v2 flow actually does (a console global can't be set
 *  before the game mounts). Logs every event/show/hide/hold/release/complete + captures the ordered
 *  trace on `window.__IE_FLOW_V2_TRACE__`. Off ⇒ zero overhead (the raw mount/env are used directly). */
const flowV2LogOptIn = (): boolean => {
	if (typeof globalThis === 'undefined' || !globalThis.location) return false;
	const v = new URLSearchParams(globalThis.location.search).get('flowlog');
	return v === '1' || v === 'lines' || v === 'true';
};

/**
 * Source the authored v2 FlowDoc. Precedence — dev escape hatches FIRST (a live-verify override
 * always wins), then the REAL ship source (the baked bundle):
 *  - `window.__IE_FLOW_V2_DOC__` — an arbitrary FlowDoc injected at runtime (the ad-hoc hook);
 *  - `?flowV2=lines` (URL) / `window.__IE_FLOW_V2_LINES__` — the COMMITTED reference `LINES_FLOW_V2_DOC`
 *    (no bake needed; the URL form survives a reload — the natural verify hook);
 *  - `bakedFlowV2Doc()` — the v2 doc embedded in the baked bundle by the export→bake chain (Phase 5
 *    ship path). UNDEFINED on an un-baked / un-authored boot (incl. apps/lines dev with no opt-in),
 *    so v2 stays inert and the coded path owns the game (parity).
 */
export const loadFlowV2Doc = (): FlowDocV2 | undefined => {
	if (typeof globalThis !== 'undefined') {
		if (globalThis.__IE_FLOW_V2_DOC__) return globalThis.__IE_FLOW_V2_DOC__;
		if (globalThis.__IE_FLOW_V2_STACKED__ || flowV2StackedOptIn()) return LINES_FLOW_V2_STACKED_DOC;
		if (globalThis.__IE_FLOW_V2_LINES__ || flowV2UrlOptIn()) return LINES_FLOW_V2_DOC;
	}
	return bakedFlowV2Doc();
};

/**
 * Does the authored v2 flow DRIVE THE SCREENS — i.e. author the `load` lifecycle entry (an `event`
 * node or a wired `gameSignals` pin for `load`)? This is the CANONICAL, doc-level predicate behind
 * Game.svelte's `flowV2DrivesScreens` (which reads it off the built handle as `ownsEvent('load')`).
 * It resolves SYNCHRONOUSLY from `loadFlowV2Doc()` — no async editor doc — so a BOOT-TIME consumer
 * that runs before the handle exists (Sound.svelte's `onMount`, which decides whether to auto-play
 * the boot music) can gate on the SAME source of truth. Un-authored / un-baked / book-events-only doc
 * ⇒ `false` (parity: the coded screen + boot-music path owns).
 */
export const flowV2DrivesScreens = (): boolean => {
	const doc = loadFlowV2Doc();
	if (!doc) return false;
	const authorsLoadEvent = doc.graph.nodes.some((n) => n.kind === 'event' && n.ref === 'load');
	return authorsLoadEvent || flowOwnsSignal(doc, 'load');
};

/** Source the v2 function library, matching `loadFlowV2Doc`'s precedence: the injected
 *  `__IE_FLOW_V2_LIB__`, the committed library when the reference doc is loaded (global or `?flowV2`),
 *  else the baked library, else an empty library (a doc with no `functionCall` never needs it). */
const loadFlowV2Library = (): FunctionLibraryDoc => {
	if (typeof globalThis !== 'undefined') {
		if (globalThis.__IE_FLOW_V2_LIB__) return globalThis.__IE_FLOW_V2_LIB__;
		if (globalThis.__IE_FLOW_V2_LINES__ || flowV2UrlOptIn()) return LINES_FLOW_V2_LIBRARY;
	}
	return bakedFlowV2Library() ?? { version: 2, functions: [] };
};

/** The v2 handle Game.svelte holds — dispatch a book/game event into the flow, plus the mount
 *  model + a scene resolver the `<FlowV2Mount>` renders from. `undefined` when no v2 doc is
 *  authored (v2 inert). */
export type LinesFlowV2 = {
	/** Does the flow OWN this event — i.e. author an `event` node for it? An owned event is driven
	 *  by v2 ALONE (its coded twin is suppressed, no doubling); an un-owned event falls through to
	 *  the coded path (parity). */
	ownsEvent: (eventType: string) => boolean;
	/** Does the chain the flow runs for this event (in the active mode) call `action`? */
	chainCallsAction: (eventType: string, action: string) => boolean;
	/** Does entering mode `modeId` by `eventType` hold for a tap (a held Show on the mode's enter
	 *  chains or on the event's chain)? */
	entryHolds: (modeId: string, eventType: string) => boolean;
	/** Run the authored v2 handler for `eventName` with `payload` + dispatch `context` (e.g. the
	 *  surrounding `bookEvents` list a mechanic effect reads); a no-op if un-authored. */
	dispatch: (
		eventName: string,
		payload: Record<string, unknown>,
		context?: Record<string, unknown>,
	) => Promise<void>;
	/** The z-ordered container mount model (show/hide land here; drives `<FlowV2Mount>`). */
	mount: ContainerMountModel;
	/** Resolve a container's `sceneId` → its backing editor `Scene` (for `<FlowV2Mount>`). */
	resolveScene: (sceneId: string) => Scene | undefined;
	/** The current z-ordered mounted containers (seed the Game.svelte rune mirror). */
	ordered: () => MountedContainer[];
	/** Every container of the flow, at the `z` it is stacked at. */
	containers: readonly MountedContainer[];
	/** The ids of the containers the flow's start-up chains show (`load`, `tapToStart`, the
	 *  completion of a screen they show). Static, read from the doc's graph. */
	startupShown: readonly string[];
	/** Containers the start-up chains show and hide again: the start-up screens. */
	startupOnly: ReadonlySet<string>;
	/** The set of container ids a `showContainer{awaitComplete}` node targets — i.e. the containers
	 *  that HOLD the round on their tap when shown. Static (read from the doc's graph). The
	 *  spin-button celebration lock reads this to hold the button while ANY such container is shown,
	 *  NAME-AGNOSTICALLY (a win / celebration container can be named anything). */
	awaitTargets: ReadonlySet<string>;
	/** The set of container ids the doc ever `hideContainer`s. Static (read from the doc's graph).
	 *  The celebration lock reads it to know whether a container's MOUNT is evidence it is on screen
	 *  (a doc that shows/hides per round) or means nothing (the `drivenSeed` mount-once model, where
	 *  the container is shown at start-up and toggled by cue). See `hideContainerIds`. */
	hideTargets: ReadonlySet<string>;
	/** Does the flow OWN this container event — i.e. author an exec edge from a `showContainer`
	 *  node's fused `<componentId>.on<action>` pin? An owned press routes to the flow ALONE (the
	 *  coded `onpress` is suppressed, no doubling); an un-owned press falls through to the coded
	 *  body (parity). The engine-layout press resolver calls this to decide suppression. */
	ownsContainerEvent: (componentId: string, action: string) => boolean;
	/** Run the authored chain for a container event — walks FROM the fused pin's wired target (does
	 *  NOT re-run the show node). A no-op if un-authored. Invoked only when `ownsContainerEvent` holds.
	 *  `payload` seeds the fired event's `$trigger` scope (e.g. a repeater card's `{ betModeKey: key }`),
	 *  so a fused list pin's data-out resolves to which item fired; a button passes none. */
	dispatchContainerEvent: (
		componentId: string,
		action: string,
		payload?: Record<string, unknown>,
	) => Promise<void>;
	/** Does the flow OWN this placed instance's raised EVENT — i.e. author an exec edge from the
	 *  `event:<event>` pin of a `componentInstance` node naming it (Rive plan §6.2)? Events have
	 *  their own namespace: a press or `action` pin of the same name never counts, and nothing coded
	 *  runs for a raised event, so ownership suppresses nothing. */
	ownsInstanceEvent: (instanceId: string, event: string) => boolean;
	/** Run the authored chain for a placed instance's raised event — walks FROM its `event:<event>`
	 *  pin's wired target (the instance node is not re-run). `payload` seeds `$trigger`, so the pin's
	 *  payload data-outs resolve. A no-op if un-authored. */
	dispatchInstanceEvent: (
		instanceId: string,
		event: string,
		payload?: Record<string, unknown>,
	) => Promise<void>;
	/** Release what the handle holds outside itself (the stash-drop trace listener). */
	dispose: () => void;
	/** The authored Text Message nodes (§6.3) — static, read from the doc (groups flattened).
	 *  `<FlowV2Messages>` renders one localized text overlay per node at its `place`. */
	textMessages: TextMessageNode[];
	/** The game mode whose section a `textMessage` node sits in; `undefined` for the global graph. */
	messageMode: (nodeId: string) => string | undefined;
	/** Whether a `textMessage` node's FLOW-SHOWN flag is currently raised (a `show` exec fired and no
	 *  `hide`/auto-hide has cleared it). REACTIVE — reads a `SvelteSet`, so a render that calls it
	 *  re-runs on show/hide. `<FlowV2Messages>` OR-s this with the node's `visibleWhile` state-gate. */
	messageShown: (nodeId: string) => boolean;
	/** Present a mode-stack transition through the flow's Mode trigger / All modes finished entries
	 *  (hold-and-win §4.5). `undefined` when the doc has none, so the stack stays a pure state move. */
	presentModeTransition?: (transition: ModeTransition) => Promise<void>;
	/** The add-on's Pots screen when this flow drives the screens but never shows it, so the game
	 *  mounts it with the board (`enginePotsScreen`). Not a flow container. `undefined` otherwise. */
	enginePots?: EnginePotsScreen;
	/** The banner screens this flow drives but never shows, which the game mounts itself
	 *  (`engineBannerScreens`). Not flow containers. Empty otherwise. */
	engineBanners: EngineBannerScreen[];
	/** The cinematics the flow currently wants on screen (id → play options). */
	playingCinematics: SvelteMap<string, PlayingCinematic>;
	/** Called by `<Cinematic>`'s `oncomplete`: settle a pending await and unmount it. */
	cinematicComplete: (cinematicId: string) => void;
	/** Does a mount of screen `sceneId` take its timeline (a shown container's scene, or a screen
	 *  the game mounts itself), so `<Cinematic>` draws no copy of it? Reactive. */
	onStage: (sceneId: string) => boolean;
	/** The screen timeline moving up screen `sceneId`, for the mount that draws it. Reactive. */
	screenDrive: (sceneId: string) => ScreenNodeDrive | undefined;
	/** Has the timeline moving screen `sceneId` ended, so the screen holds its last frame? Reactive. */
	screenHolding: (sceneId: string) => boolean;
	/** `<FlowV2Cinematics>` hands a playing screen timeline's node driver over, once, at mount. */
	driveScreen: (sceneId: string, cinematicId: string, driver: CinematicNodeDriver) => void;
	/** The game mounted (`up`) or unmounted a screen this flow never shows (`enginePots`), so a
	 *  screen timeline moves that mount instead of drawing a copy, and holds while it is up. */
	engineScreenUp: (sceneId: string, up: boolean) => void;
	/** The flow's variables and timers (game-families §3.1–§3.2), when it declares or uses any;
	 *  `undefined` for every other doc, so nothing ticks. The holder advances it each frame. */
	state?: FlowState;
	/** Run the entries a due timer / tick / key / flushed variable batch fires. */
	runStateEntry: (entry: FlowStateEntry) => Promise<void>;
	/** The key map's actions a key fires (`FlowDoc.inputs`), as the flow's own key listener reads it. */
	keyActions: (key: string) => string[];
};

type PlayingCinematic = { play: number; loop: boolean; speed: number; done?: () => void };

/** A structural narrow for a loaded rig `SkeletonData` — just the `findAnimation` we read, so this
 *  module needs no `engine-rig` type import to measure a clip's duration. */
type SkeletonDataLike = { findAnimation(name: string): { duration: number } | null };
const isSkeletonData = (v: unknown): v is SkeletonDataLike =>
	typeof v === 'object' &&
	v !== null &&
	typeof (v as { findAnimation?: unknown }).findAnimation === 'function';

/** The canonical bundle FOLDER of a loaded rig key — the same fallback `EffectLayer` uses so an
 *  authored `assetKey` resolves whether the skeleton shipped under the bare folder or a full R2 prefix. */
const rigBundleFolderOf = (key: string): string => {
	const trimmed = key.endsWith('/') ? key.slice(0, -1) : key;
	const m = trimmed.match(/(?:^|\/)spines\/(.+)$/);
	return m ? m[1] : trimmed;
};

/**
 * Build the v2 handle from the live editor doc. Returns `undefined` when no v2 FlowDoc is
 * authored (`__IE_FLOW_V2_DOC__` unset) — the game then runs its coded path (parity).
 *
 * `onContainersChange` is the mount model's mirror: Game.svelte passes a setter that writes the
 * z-ordered list into a `$state`, so `<FlowV2Mount>` re-renders whenever a `show`/`hide` changes
 * the shown set (the interpreter's mount model is a plain object, not a rune).
 */
export const createLinesFlowV2 = (
	editorDoc: LayoutDoc,
	onContainersChange?: (containers: MountedContainerRef[]) => void,
	/** Invoke a game INTENT (spin/buyBonus/…) — the `invokeHostIntent` bridge the HUD buttons use.
	 *  The env routes an intent-command action (startSpin/…) here. Absent ⇒ those actions no-op. */
	invokeIntent?: (intent: string) => void,
): LinesFlowV2 | undefined => {
	const doc = loadFlowV2Doc();
	if (!doc) return undefined;
	const library = loadFlowV2Library();
	// Resolve the template vocabulary from the doc's `templateId` (shared registry), less what the
	// config's outcome forbids (`withOutcome`), plus the add-ons of the config this game runs
	// (`withAddOns`) — the SAME contract the /flow-v2 editor authors against and the publish gate
	// checks (`composeFlowV2Vocab`). A slot with no add-on block ⇒ the kind's vocabulary alone.
	const config = getActiveGameConfig();
	const vocab = withAddOns(
		withOutcome(vocabularyIn(runtimeVocabularies(), doc.templateId), resolveOutcome(config)),
		flowAddOnsOf(config),
	);
	assertVocabBacked(vocab); // dev: warn if the vocabulary declares an action the game doesn't implement.

	// HALF-ON GUARD (safety net). A flow that has `showContainer`/`hideContainer` nodes (so the author
	// INTENDS to drive screens) but does NOT own `load` cannot actually mount those screens —
	// `flowV2DrivesScreens` (= `ownsEvent('load')`) is false, so a `showContainer` never reaches the
	// active screen set (Game.svelte gates that on `flowV2DrivesScreens`). Yet the flow still OWNS its
	// screen-lifecycle signals (e.g. `tapToStart`), which would SUPPRESS the coded lifecycle transition
	// (loading → tap → basegame) the game otherwise runs — so NEITHER path mounts basegame and the reel
	// silently vanishes. When detected, we (1) shout a single loud line and (2) refuse to let the flow
	// OWN the screen-lifecycle signals (below), so the coded screen path stays in control and the
	// board mounts. Book-event ownership (reveal/winInfo/…) is UNTOUCHED — only screen lifecycle is
	// guarded. A genuinely book-events-only flow (no container nodes) and a genuinely driven flow (owns
	// `load`) are both unaffected.
	const screenStatus = flowScreenDrivingStatus(doc);
	if (screenStatus.halfOn) {
		console.error(
			'[flow-v2] HALF-ON FLOW IGNORED: this flow has showContainer/hideContainer nodes but does NOT ' +
				'own `load`, so it cannot drive screens (basegame/reel would never mount). Its screen-lifecycle ' +
				'signals are being ignored so the coded loading→tap→basegame path still runs. FIX: wire the ' +
				'gameSignals `load` pin (or add a `load` event node) to drive screens, or remove the ' +
				'showContainer/hideContainer nodes to stay book-events-only.',
		);
	}

	const FLOW_LOG = flowV2LogOptIn();
	// Boot confirmation — v2 is ACTIVE and will drive the events it authors. In DEV always; in a shipped
	// build only with `?flowlog=1`, so live-debugging a published game is one URL param away.
	if (import.meta.env.DEV || FLOW_LOG) {
		const owned = doc.graph.nodes.filter((n) => n.kind === 'event').map((n) => n.ref);
		const wiredSignals = doc.graph.nodes.some((n) => n.kind === 'gameSignals');
		console.info(
			`[flow-v2] ACTIVE — ${owned.length} event nodes: ${owned.join(', ') || '(none)'}` +
				`${wiredSignals ? ' + gameSignals pins' : ''}. Trace: window.__IE_FLOW_V2_TRACE__`,
		);
	}

	// DEBUG trace (`?flowlog=1`) — print every flow op IN ORDER + capture it on the global trace array,
	// so "why didn't my screen show?" is answered by reading the log, not guessing. A no-op when off.
	const trace = (op: string, ...rest: unknown[]): void => {
		if (!FLOW_LOG) return;
		const line = [op, ...rest].join(' ');
		console.log(`%c[flow-v2] ${line}`, 'color:#8fd0b0');
		(globalThis.__IE_FLOW_V2_TRACE__ ??= []).push(line);
	};

	// Cross-screen layering is owned by the EDITOR scene order (the screen list — "top row
	// rendered first"), the SAME source of truth the coded/legacy HUD path reads via
	// `sceneLayerZIndex` (Game.svelte). A container's own `z` was baked by the since-removed v1→v2
	// translator (`i * 10` over the v1 SCREEN order) and can DIVERGE from the current scene
	// order — e.g. a `hudBar` placed above the `hud_*` readouts ends up UNDER them in-game though
	// the editor shows it on top. Re-stamp each container's z from the scene order so flow-v2
	// stacking matches the editor and a screen-list reorder re-layers the game. `sceneLayerZIndex`
	// also honours the screen's "Always on top" tick (`Scene.alwaysOnTop`), so a screen pinned to
	// the top band layers the same under v2 as on the coded path. Fall back to the doc's own z
	// when a container's scene isn't in the doc (parity).
	const layeredContainers = doc.containers.map((container) => ({
		...container,
		z: sceneLayerZIndex(editorDoc.scenes, container.sceneId) ?? container.z,
	}));
	/**
	 * Cinematics the flow is currently PLAYING, in mount order. `<FlowV2Cinematics>` renders one
	 * `<Cinematic>` per entry; each entry keeps the resolver for its `awaitComplete` promise so the
	 * component's `oncomplete` can settle the exact play that started it (a cinematic re-played
	 * while already running gets a fresh entry, so an old promise never settles a new play). Its
	 * `play` number is what starts a cinematic still on screen again: a rebuilt entry alone must not.
	 */
	const playingCinematics = new SvelteMap<string, PlayingCinematic>();
	let cinematicPlays = 0;
	const enginePots = enginePotsScreen(doc, editorDoc.scenes, {
		drivesScreens: screenStatus.drivesScreens,
		hasMeters: configuredMeters().length > 0,
	});
	// SCREEN TIMELINES (Rive plan Phase 3): a playing one moves its screen's own mount.
	const screenDrives = createScreenDrives(
		(cinematicId) => playingCinematics.has(cinematicId),
		enginePots ? [enginePots.scene.id] : [],
	);
	// A cue fired in the frame a screen timeline takes its screen is delivered again to that screen's
	// remounted or restarted instances, which the takeover reset (`cueRedelivery.ts`).
	const cueRedelivery = createCueRedelivery({
		listeners: componentSignalListeners,
		deliver: (listener, scope) => listener(scope),
		nextFrame: (run) => requestAnimationFrame(() => run()),
		settled: (run) => void tick().then(run),
	});
	const screenTimelinesShip = (): boolean =>
		bakedCinematics().some((cinematic) => cinematic.host?.kind === 'screen');
	// Scope the mount model's order-independent completion latch to the containers a
	// `showContainer{awaitComplete}` node actually targets — so a tap that lands BEFORE the hold is
	// registered (e.g. the free-spin outro: the driver arms `freeSpinOutroCountUpComplete` ~300ms
	// before the `showContainer{awaitComplete}` node registers its hold) is latched and consumed by the
	// imminent `awaitComplete`, rather than silently dropped ⇒ the screen never hides. Persistent
	// containers (basegame/hudBar) are NOT targets, so the tap dispatcher's top-down `complete` probe
	// can't spuriously latch them.
	const rawMount = createContainerMountModel(
		layeredContainers,
		(containers) => {
			screenDrives.setFlowScreens(containers.map((container) => container.sceneId));
			onContainersChange?.(containers);
		},
		awaitCompleteContainerIds(doc),
	);
	// A container whose scene the layout lost still mounts, `<FlowV2Mount>` skips it, and a game
	// waiting on it hangs with a silent console. Say so at boot and on each such screen's first
	// show/hide. A flow and layout that agree get `rawMount` itself back.
	const checkedMount = withMissingScreenReport(
		rawMount,
		doc.containers,
		editorDoc.scenes.map((scene) => scene.id),
		usedContainerIds(doc, library),
	);
	// SLAM-AWARE ROUND-BLOCK HOLD. `showContainer{awaitComplete}` was the ONLY await left in the
	// round chain that a slam could not release: every cue, delay and cut-short effect races
	// `roundSkip` (see `broadcast` / `waitForTimeout` below), but this hold is resolved solely by a
	// player tap on a `tapToContinue` overlay. That stalls a slammed round on the free-spin outro —
	// and the spin button the player presses next is INERT there (`runSpinOrSlamStop` early-returns
	// once the token is tripped) and, being drawn above the overlay, swallows the very tap that
	// would have released it. The round then never completes, so `playBet` never returns, the
	// machine never reaches idle and the game reads as frozen.
	//
	// Completing the hold is EXACTLY what the tap does — `complete` releases it and the SAME exec
	// chain resumes linearly (show → hide → next) — so no beat, state write or win is dropped; only
	// the wait for a press the player has already implicitly given.
	//
	// This release stays in force INSIDE an unskippable presentation too (`unskippablePresentation.ts`
	// leaves player-gated holds raced, for the same reason). It cannot strand a rig playing under the
	// next spin the way a raced cue could: the resumed chain runs the authored `hideContainer`, so the
	// screen the hold belonged to is taken down rather than left running detached.
	const slamAwareMount: ContainerMountModel = {
		...checkedMount,
		awaitComplete: (id) => {
			const held = rawMount.awaitComplete(id);
			// Subscribed AFTER the hold is registered, because `onSkip` fires SYNCHRONOUSLY when the
			// token is already tripped — the common case here, since the slam usually lands several
			// book events before the outro. Registering first is what makes that immediate release
			// find a hold to release.
			const unsubscribe = roundSkip.onSkip(() => void rawMount.complete(id));
			return held.then(() => {
				unsubscribe();
			});
		},
	};
	// When tracing, wrap the mount so show/hide/HOLD/RELEASE/complete are visible + ordered in the log.
	const mount: ContainerMountModel = FLOW_LOG
		? {
				show: (id) => {
					trace('show', id);
					slamAwareMount.show(id);
				},
				hide: (id) => {
					trace('hide', id);
					slamAwareMount.hide(id);
				},
				isShown: (id) => slamAwareMount.isShown(id),
				ordered: () => slamAwareMount.ordered(),
				awaitComplete: (id) => {
					trace('HOLD', id, '⏸ awaiting complete (tap)');
					return slamAwareMount
						.awaitComplete(id)
						.then(() => trace('RELEASE', id, '▶ chain resumes'));
				},
				complete: (id) => {
					const released = slamAwareMount.complete(id);
					trace('complete', id, released ? '✓ released a hold' : '· (nothing held here)');
					return released;
				},
				heldContainers: () => slamAwareMount.heldContainers(),
			}
		: slamAwareMount;
	// The `showContainer.durationMs` OUTPUT pin: the shown scene's LONGEST animation in wall-clock ms,
	// so an author can wire it into a Delay's `ms` and hold for exactly the screen's animation instead
	// of a guessed literal. Asset-free `sceneAnimationDurationMs` walks the scene; these resolvers turn
	// the layout doc's NAMES into real durations game-side — a rig clip via the LOADED skeleton
	// (`SkeletonData.findAnimation(...).duration`), an effect via its baked doc + the FX time-scale
	// (`emitterSecondsToWallMs`, the shared 0.00234 emit-speed). Any un-loaded / un-baked / unknown
	// asset is skipped ⇒ the scene's max, or 0 when nothing is measurable (parity-safe: a Delay fed 0
	// simply doesn't wait, and a Delay with a literal `ms` is untouched — the wire is opt-in).
	const rigClipMs = (assetKey: string, animation: string | undefined): number | undefined => {
		if (!animation) return undefined;
		const loaded = stateApp.loadedAssets ?? {};
		let data: unknown = loaded[assetKey];
		if (!isSkeletonData(data)) {
			const hit = Object.keys(loaded).find((k) => rigBundleFolderOf(k) === assetKey);
			data = hit ? loaded[hit] : undefined;
		}
		if (!isSkeletonData(data)) return undefined; // skeleton not loaded yet ⇒ not measurable (skip).
		const clip = data.findAnimation(animation);
		return clip ? clip.duration * 1000 : undefined;
	};
	const effectMs = (effectId: string): number | undefined => {
		const effect = resolveEffect(effectId);
		if (!effect) return undefined;
		let max: number | undefined;
		for (const layer of effect.layers) {
			const explicit = layer.trigger?.duration;
			let ms: number | undefined;
			if (typeof explicit === 'number' && Number.isFinite(explicit)) {
				ms = explicit; // authored burst length (already wall-clock ms).
			} else {
				const life = layer.config.emitterLifetime;
				// `emitterLifetime` is emitter-SECONDS (-1 = continuous, no finite end); only a positive
				// finite value is a measurable burst, converted through the runtime time-scale.
				if (typeof life === 'number' && life > 0) ms = emitterSecondsToWallMs(life);
			}
			if (ms !== undefined && (max === undefined || ms > max)) max = ms;
		}
		return max;
	};
	const containerAnimationMs = (containerId: string): number => {
		const sceneId = doc.containers.find((c) => c.id === containerId)?.sceneId;
		const scene = sceneId ? editorDoc.scenes.find((s) => s.id === sceneId) : undefined;
		if (!scene) return 0;
		return sceneAnimationDurationMs(scene, {
			rigClipMs,
			effectMs,
			// A placed flipbook's beat is `frames / fps` off the boot-registered clip — no asset load
			// needed, a clip IS its frame list. `flipbookCycleMs` owns the loop rule (a loop has no end,
			// so it reports nothing and can never hold a showContainer on an ambient background).
			flipbookMs: flipbookCycleMs,
			resolveComponent: (defId) => {
				const def = getComponent(defId);
				return def ? { root: def.root } : undefined;
			},
			// Coded-bind animations are invisible to the layout walk (the clip lives in the bound
			// Svelte component, not a `spine`/`effect` node). The game supplies the clip each animated
			// bind plays — the same declare≠implement seam as `bookEventHandlerMap`. The `Transition`
			// wipe plays the preloaded `transition` skeleton's `animation` clip.
			boundComponentMs: (component) =>
				component === 'Transition' ? rigClipMs('transition', 'animation') : undefined,
			// An instance whose timeline HOLDS an awaited cue measures as that timeline — a project's
			// own `holdsCue` entrance included.
			instanceHoldMs: (defId) => {
				const held = componentTimelinesFor(defId).filter((d) => d.holdsCue === true);
				return held.length
					? Math.max(...held.map((d) => Math.max(d.duration || 0, 0) * 1000))
					: undefined;
			},
		});
	};

	// How long the animation an AUTHOR-NAMED cue starts runs — what `fireCue{await}` waits for on a
	// scene cue. Measured over the scenes currently MOUNTED only: the open signal bus has no replay,
	// so a cue fired at an unmounted screen reaches nobody, and measuring it would hold the exec
	// chain for an animation that never played. A cue no mounted scene names ⇒ 0 ⇒ no wait, which is
	// every engine cue (`reelStop`, `winShow`, …), so the coded paths are untouched.
	const shownScenes = (): Scene[] => {
		const out: Scene[] = [];
		// De-duplicated against the ACCUMULATOR rather than a `Set`: two containers may share one
		// scene, and `svelte/prefer-svelte-reactivity` flags a bare `Set` in a `.svelte.ts` module
		// (it cannot tell a throwaway local from reactive state). A handful of mounted screens makes
		// the linear scan free either way.
		for (const c of mount.ordered()) {
			if (out.some((s) => s.id === c.sceneId)) continue;
			const scene = editorDoc.scenes.find((s) => s.id === c.sceneId);
			if (scene) out.push(scene);
		}
		return out;
	};
	const cueAnimationMs = (cue: string): number => {
		// A name the GAME registered is NOT driven by the open bus — `getComponentSignal` resolves it
		// against the closed registry — so its cue reaches a rig through the emitter subscription it
		// always had, on whatever timing that subscriber already has. Measuring it here would CHANGE
		// that timing for docs that ship today: `specialBookReveal`/`specialBookHide` are the only two
		// names that are both a fireable vocabulary cue AND a catalog signal, so a project whose scene
		// also names one on a rig would silently get `max(existing wait, that clip)`. For
		// `specialBookReveal` that existing wait is real (its subscriber returns the shuffle promise)
		// and it fires under `setExpandingSymbol`, which is UNSKIPPABLE — so the added wait would not
		// even be slam-raced. `specialBookHide`'s subscriber is synchronous, so that one stays
		// fire-and-forget: NOT the behaviour a tick would ideally buy, but exactly the behaviour it has
		// on `main`, which is the point. Leaving every registered name alone is what makes "no shipped
		// doc changes" literally true. `enter` is instance-fired and takes no bus subscription at all.
		if (isRegisteredComponentSignal(cue) || cue === ENTER_SIGNAL) return 0;
		return cueAnimationDurationMs(shownScenes(), cue, {
			rigClipMs,
			// ONE CYCLE even when the cue loops — `flipbookCycleMs` reports nothing for a looping clip
			// (right for the implicit `showContainer.durationMs` walk, wrong for an explicit per-node
			// await), so force the override off. See `cueDuration.ts`'s header.
			flipbookCycleMs: (clipId, direction) => flipbookCycleMs(clipId, false, direction),
			resolveComponent: (defId) => {
				const def = getComponent(defId);
				return def ? { root: def.root } : undefined;
			},
			// The layout being drawn RIGHT NOW, so a node hidden for it is not measured — the same
			// live scalar `<LayoutNodeView>` resolves its own visibility from.
			layoutType: stateLayoutDerived.layoutType(),
		});
	};

	// §6.3 Text Message overlays. The static list of authored message nodes (groups flattened so a
	// message inside a group still renders + harvests) + the reactive set of the ones a `show` exec has
	// raised. `<FlowV2Messages>` renders each whose `visibleWhile` state-gate matches OR whose id is in
	// this set. A plain-object interpreter can't hold a rune, so the flag lives here as a `SvelteSet`.
	const messagesByMode = flowGraphs(doc).map(({ graph, modeId }) => ({
		modeId,
		nodes: flattenGroups(graph).nodes.filter((n): n is TextMessageNode => n.kind === 'textMessage'),
	}));
	const textMessages = messagesByMode.flatMap(({ nodes }) => nodes);
	const messageModes: Record<string, string | undefined> = Object.fromEntries(
		messagesByMode.flatMap(({ modeId, nodes }) => nodes.map((node) => [node.id, modeId])),
	);
	const flowShownMessages = new SvelteSet<string>();

	// PLACED COMPONENT INSTANCES (Rive plan §6.2, Phase 7): a `componentInstance` / `waitForState`
	// node reaches the live placement through `engine-layout`'s registry (`flowInstances.ts`). The
	// outcomes for one that is not registered, and how a wait on one is released, live in
	// `flowInstanceWaits.ts` (gated in Node); a handle on another screen is never the node's.
	const waits = createInstanceWaits({
		isShown: (container) => mount.isShown(container),
		sceneIdOf: (container) => doc.containers.find((c) => c.id === container)?.sceneId,
		getFlowInstance,
		getFlowInstanceOn,
		clearFlowInstanceStash,
		stashFlowInstanceInput,
		watchFlowInstance,
		onFlowInstanceDrop,
		skip: roundSkip,
		trace,
	});
	const { instanceWhenMounted, awaitInstanceState, setInstanceInput, readInstanceValue } = waits;

	// SPAWNING (game-families §3.3): the live set is `engine-layout`'s singleton, which every mounted
	// `<SpawnLayer>` draws. Each layer of the screens is declared now, so a spawn into one not on
	// screen yet is kept; a new session starts empty. A doc that spawns nothing touches none of it.
	const live = flowUsesSpawn(doc) ? spawnStore() : undefined;
	if (live) {
		live.clear();
		for (const { node, sceneId } of sceneSpawnLayers(editorDoc.scenes))
			live.declare(spawnLayerSpec(node, sceneId));
	}
	/** The live spawned instance a handle names, if it is still alive. */
	const spawnedOf = (instance: unknown) => {
		const id = spawnedIdOf(instance);
		return id ? live?.get(id) : undefined;
	};

	// The variables and timers live here, for the whole session, not in any run (§3.1). A doc that
	// uses none gets no store: no value source, no key listener, nothing for the ticker to do.
	const state = flowUsesState(doc) ? createFlowState(doc) : undefined;
	// Each variable is the value source `var:<id>`, so a component input bound to one follows it.
	const unregisterVariables = state
		? registerComponentValues(variableValueSources(state, docVariables(doc)))
		: undefined;

	const env = createFlowV2Env({
		state,
		mount,
		// The game-side effect registry — the SAME closed map of named effects the coded path
		// runs (`flowEffect`), so a v2 `action` node is byte-identical to its coded counterpart. An
		// intent-command action (startSpin/…) routes to the `invokeIntent` bridge instead (Phase A).
		effect: (name) => {
			const intent = INTENT_COMMANDS[name];
			if (intent)
				return invokeIntent
					? () => {
							trace('action', name, `→ intent:${intent}`);
							invokeIntent(intent);
						}
					: undefined;
			const impl = flowEffect(name) ?? boardEffect(name);
			return impl
				? (payload) => {
						trace('action', name);
						return impl(payload);
					}
				: undefined;
		},
		// A v2 `fireCue` → the existing emitter broadcast, AWAITED (`broadcastAsync`): the interpreter
		// awaits it, so a cue whose subscriber returns a completion promise (e.g. the `specialBookReveal`
		// shuffle→land→intro) BLOCKS the flow until it finishes — matching the coded handler's awaited
		// `broadcastAsync`. Sync subscribers resolve immediately, so fire-and-forget cues are unaffected.
		broadcast: (cue, payload, opts) => {
			// The author-named half: fire the cue NAME on the open component-signal bus too, so a
			// rig whose `cues[]` names it plays its animation. Synchronous, and carrying only the
			// node's `scope` pin (a `SignalSource` passes no other payload) — so only the instances
			// scoped to it react, and a rig it drives can never report back that it finished. Where a
			// screen timeline can take a screen, the fire is kept for its frame, so a takeover that
			// resets the screen delivers it again (`cueRedelivery.ts`).
			const scope = eventScope(payload);
			if (isRegisteredComponentSignal(cue) || cue === ENTER_SIGNAL || !screenTimelinesShip())
				emitComponentSignal(cue, scope);
			else cueRedelivery.fire(cue, scope, () => emitComponentSignal(cue, scope));
			// …which is exactly why "Wait for this cue to finish" is MEASURED for a scene cue rather
			// than listened for. Awaiting the emitter alone returned in the same microtask (nothing
			// subscribes an author-named cue there), so the tick was a silent no-op and the next node
			// ran straight away. `cueAnimationMs` is the length of the clip this cue starts on a
			// MOUNTED screen — 0, and so no wait at all, for every cue no scene names.
			//
			// Only measured when the node actually ticked the box (`opts.await`). Cues fire constantly
			// — a `reelStop` per reel, a sound per beat — and the walk would be thrown away on every
			// one of them.
			//
			// Turbo-scaled like a `delay`, and folded into `awaitCue` so a SLAM collapses it: an
			// authored wait must never outlive the round the player already chose to skip.
			const ms = opts?.await ? cueAnimationMs(cue) : 0;
			if (ms > 0) trace('cue', cue, `⏱ ${Math.round(ms)}ms`);
			else trace('cue', cue);
			recordDeterminismCue(cue);
			// The holds the fire just opened: a placed instance whose `holdsCue`
			// timeline this cue started registered one in the emit above, and an awaited fire waits for
			// its end — observed, not measured, exactly as a coded overlay's awaited subscriber is.
			// Appended only when there are any, so a cue nobody holds awaits the same promises as ever.
			// Read AFTER the emit above, which is where the holds are registered: a cue the GAME
			// registered as a signal source would reach its instances through the emitter instead,
			// after this read, and hold nothing — `transition` is not one (`isRegisteredComponentSignal`).
			const holds = opts?.await ? cueHolds(cue) : [];
			if (holds.length) trace('cue', cue, `⏳ held by ${holds.length}`);
			return awaitCue(
				cue,
				Promise.all([
					ms > 0 ? waitPresentation(ms / (stateBetDerived.timeScale() || 1)) : undefined,
					eventEmitter.broadcastAsync({ type: cue, ...payload } as never),
					...holds,
				]),
			);
		},
		// Slam-aware delay: every authored Delay node collapses when the player slams the round, so
		// a v2-driven presentation fast-forwards exactly like the coded one — except inside an
		// unskippable presentation (the book reveal / free-spin intro), where a Delay paces a rig
		// nothing cancels and so stays a real wait. Un-slammed ⇒ identical to `waitForTimeout`.
		waitForTimeout: waitPresentation,
		// The LIVE turbo scalar — the same `stateBetDerived.timeScale()` the coded delays read, so a
		// turbo toggle mid-round scales the v2 interpreter's delays identically.
		timeScale: stateBetDerived.timeScale,
		// The bounded `$engine.*` reader (`flowEngineReader.ts`, one source of truth
		// for what a guard/readout sees); a family mechanic's own values (an arcade game's
		// `random`) answer only a key it does not.
		engineRead: (key) => linesEngineReader(key) ?? boardValue(key),
		// The `showContainer.durationMs` pin — the shown scene's longest animation, in wall-clock ms.
		containerAnimationMs,
		// A `textMessage` node's `show`/`hide` exec toggles its FLOW-SHOWN flag in a reactive set;
		// `<FlowV2Messages>` OR-s that with the node's `visibleWhile` state-gate to decide the overlay.
		setMessageShown: (nodeId, shown) =>
			shown ? flowShownMessages.add(nodeId) : flowShownMessages.delete(nodeId),
		// Enter mode / Exit mode nodes move the game's mode stack, the same one the book moves.
		enterMode: (modeId, { policy, cause }) => {
			trace('mode', `enter ${modeId} (${policy})`);
			return stateModes.enter({ id: modeId, policy, cause, payload: {} });
		},
		exitMode: (modeId, total) => {
			trace('mode', `exit ${modeId ?? '(on screen)'}`);
			return stateModes.exit(modeId, total);
		},
		// A `playCinematic` node mounts the cinematic for the flow to render, and (unless it loops)
		// hands back a promise that settles when `<Cinematic>` reports completion — that is what
		// `awaitComplete` holds the exec chain on. A looping cinematic resolves IMMEDIATELY: nothing
		// could ever settle it otherwise, and the runtime + validator both refuse that combination.
		playCinematic: (cinematicId, opts) => {
			// One the game never received plays nothing, so an awaited play must not wait for it. A
			// screen timeline ships only once a node is keyed and saved; a deleted one leaves its ref.
			if (!((bakedCinematic(cinematicId)?.duration ?? 0) > 0)) {
				console.warn(
					`[flow-v2] playCinematic: "${cinematicId}" did not ship with this game (a timeline ` +
						'ships once it keys a node and is saved), so it was skipped.',
				);
				trace('cinematic', cinematicId, '· skipped (not shipped)');
				return;
			}
			trace('cinematic', cinematicId, '▶ play');
			// The timeline's own loop type (its header's Loop / Ping-pong) loops it as surely as the
			// node's: an awaited play of it resolves now, or the round would hang on it.
			const docLoop = bakedCinematic(cinematicId)?.loop;
			const loop = opts.loop === true || docLoop === 'loop' || docLoop === 'pingPong';
			const speed = opts.speed && opts.speed > 0 ? opts.speed : 1;
			// A replay while it still plays releases the earlier play's wait, which nothing else would.
			playingCinematics.get(cinematicId)?.done?.();
			const play = ++cinematicPlays;
			if (loop) {
				playingCinematics.set(cinematicId, { play, loop, speed });
				return;
			}
			// A slam releases the wait (the timeline plays on to its end), like a held Show's hold.
			return new Promise<void>((resolve) => {
				const unsubscribe = roundSkip.onSkip(() => resolve());
				playingCinematics.set(cinematicId, {
					play,
					loop,
					speed,
					done: () => {
						unsubscribe();
						resolve();
					},
				});
			});
		},
		stopCinematic: (cinematicId) => {
			// Settle a pending await before dropping the entry, or a `stop` mid-play would strand an
			// awaiting chain forever — the same hang `awaitComplete` + loop is guarded against.
			playingCinematics.get(cinematicId)?.done?.();
			playingCinematics.delete(cinematicId);
			screenDrives.dropIdle();
		},
		// Placed component instances (Rive plan §6.2) — see `instanceWhenMounted` above.
		fireInstanceTrigger: async (ref, trigger) => {
			const handle = await instanceWhenMounted(ref);
			if (!handle) {
				trace('instance', `${ref.instance} ▸ ${trigger}`, '· dropped (not on screen)');
				return;
			}
			trace('instance', `${ref.instance} ▸ ${trigger}`);
			handle.fire(trigger);
		},
		setInstanceInput,
		readInstanceValue,
		awaitInstanceState,
		...(live
			? {
					spawn: (layer: string, componentId: string, at: SpawnAt) => {
						const result = live.spawn(layer, componentId, at);
						trace(
							'spawn',
							`${layer} + ${componentId}`,
							result.ok ? `→ ${result.instance.id}` : `· refused (${result.reason})`,
						);
						return result.ok ? result.instance : undefined;
					},
					despawn: (instance: unknown) => {
						const gone = live.despawn(spawnedIdOf(instance) ?? '');
						if (!gone) return;
						dropFlowInstanceStash(gone.id);
						trace('despawn', gone.id);
					},
					liveInstances: (layer: string) => live.live(layer),
					// A spawned instance is reached like a placement on its layer's screen: the instance
					// waits (`flowInstanceWaits.ts`) defer to a mount that is imminent, stash a set for it.
					spawnedRef: (instance: unknown) => {
						const spawned = spawnedOf(instance);
						if (!spawned) return undefined;
						const sceneId = live.layer(spawned.layer)?.sceneId;
						// The container shown with the layer's scene, else any that shows it.
						const showing = doc.containers.filter((c) => c.sceneId === sceneId);
						const container = (showing.find((c) => mount.isShown(c.id)) ?? showing[0])?.id ?? '';
						return { container, instance: spawned.id };
					},
				}
			: {}),
	});

	// A signal goes to the ACTIVE mode's graph first (`FlowDoc.modes`), then the global one.
	const ctx: RunContext = {
		vocab,
		library,
		env,
		activeMode: () => stateModes.active(),
	};
	const resolveScene = (sceneId: string): Scene | undefined =>
		editorDoc.scenes.find((scene) => scene.id === sceneId);

	// The key map (§3.2): a mapped key going down or up runs the `onInput` entries for its action.
	// Only a doc that maps a key listens; a held key's repeats are not new presses.
	// A timer / tick / key / variable chain runs on its own, outside any round: one that throws is
	// reported once per entry (that timer, tick node, key action, or the variable batch), not 60
	// times a second, and a later failure elsewhere is still reported.
	const failedEntries: Record<string, true> = {};
	const entryKey = (entry: FlowStateEntry): string =>
		entry.kind === 'timer'
			? `timer:${entry.timer}`
			: entry.kind === 'tick'
				? `tick:${entry.node}`
				: entry.kind === 'input'
					? `input:${entry.action}`
					: 'variables';
	const runStateEntry = (entry: FlowStateEntry): Promise<void> =>
		runFlowStateEntry(doc, ctx, entry).catch((e: unknown) => {
			const key = entryKey(entry);
			if (failedEntries[key]) return;
			failedEntries[key] = true;
			console.error(`[flow-v2] the ${key} chain failed (reported once):`, e);
		});
	const detachKeys = state && doc.inputs?.length ? attachFlowKeys(doc, runStateEntry) : undefined;
	// Mode transitions are presented when the doc has Mode trigger entries, or mode variables to reset.
	const handlesModes = flowHandlesModeTransitions(doc);
	const presentsModes = handlesModes || docVariables(doc).some((v) => v.mode !== undefined);

	// The set of event types the flow authors (has an `event` node for) — the ownership set.
	const ownedEvents = new Set(
		doc.graph.nodes.filter((n) => n.kind === 'event').map((n) => (n as { ref: string }).ref),
	);

	return {
		// An event is owned by v2 if a dedicated `event` node authors it OR a WIRED `gameSignals` pin
		// drives it. Ownership on the gameSignals side MUST be gated on the signal being wired: the node
		// surfaces every book+lifecycle event, but only wired ones are owned — an UNWIRED signal stays
		// un-owned so its coded handler still runs (parity). `dispatch` (`runFlowEvent`) then walks the
		// gameSignals pin (Part 1), so a wired mechanic signal drives v2 with its coded twin suppressed.
		//
		// HALF-ON GUARD: a flow that intends to drive screens but can't (no `load`) must NOT own its
		// SCREEN-LIFECYCLE signals — else it suppresses the coded loading→basegame path and the reel
		// vanishes (see the loud warning above). Report those as un-owned so they fall through to the
		// coded path; book events are unaffected, so migrated presentation still works.
		ownsEvent: (eventType) => {
			if (screenStatus.halfOn && SCREEN_LIFECYCLE_SIGNALS.has(eventType)) return false;
			return ownedEvents.has(eventType) || flowOwnsSignal(doc, eventType, stateModes.active());
		},
		chainCallsAction: (eventType, action) =>
			signalChainCallsAction(doc, stateModes.active(), eventType, action),
		entryHolds: (modeId, eventType) => modeEntryHolds(doc, modeId, eventType),
		dispatch: (eventName, payload, context) => {
			trace('event ▶', eventName);
			return runFlowEvent(doc, ctx, eventName, payload, context);
		},
		mount,
		resolveScene,
		ordered: () => mount.ordered(),
		containers: layeredContainers.map(({ id, sceneId, z }) => ({ id, sceneId, z })),
		startupShown: [...startupShownContainers(doc).keys()],
		startupOnly: startupOnlyContainers(doc),
		awaitTargets: awaitCompleteContainerIds(doc),
		hideTargets: hideContainerIds(doc),
		ownsContainerEvent: (componentId, action) =>
			flowOwnsContainerEvent(doc, componentId, action, stateModes.active()),
		dispatchContainerEvent: (componentId, action, payload) => {
			trace('containerEvent ▶', `${componentId}.${action}`);
			return runFlowContainerEvent(doc, ctx, componentId, action, payload);
		},
		// A spawned instance's event (§3.3) goes to the `instanceRef` of its component, with its handle.
		ownsInstanceEvent: (instanceId, event) => {
			const spawned = spawnedOf(instanceId);
			return spawned
				? flowOwnsSpawnedEvent(doc, spawned.componentId, event, stateModes.active())
				: flowOwnsInstanceEvent(doc, instanceId, event, stateModes.active());
		},
		dispatchInstanceEvent: (instanceId, event, payload) => {
			trace('instanceEvent ▶', `${instanceId} on${event}`);
			const spawned = spawnedOf(instanceId);
			return spawned
				? runFlowSpawnedEvent(doc, ctx, spawned.componentId, event, spawned, payload)
				: runFlowInstanceEvent(doc, ctx, instanceId, event, payload);
		},
		dispose:
			state || live
				? () => {
						waits.dispose();
						unregisterVariables?.();
						detachKeys?.();
						live?.clear();
					}
				: waits.dispose,
		textMessages,
		messageMode: (nodeId) => messageModes[nodeId],
		messageShown: (nodeId) => flowShownMessages.has(nodeId),
		presentModeTransition: presentsModes
			? (transition) => {
					// `merge` / `queued` change no mode on screen: nothing to present.
					if (transition.kind === 'merge' || transition.kind === 'queued') return Promise.resolve();
					const mode = 'mode' in transition ? transition.mode : undefined;
					// A mode's own variables go back to their initial each time it is entered (§3.1).
					if (transition.kind === 'enter' && mode) state?.enterMode(mode.id);
					if (!handlesModes) return Promise.resolve();
					trace('mode ▶', `${transition.kind}${mode ? ` ${mode.id}` : ''}`);
					return runFlowModeTransition(doc, ctx, {
						kind: transition.kind,
						mode: mode?.id,
						cause: mode?.cause,
						total: transition.kind === 'exit' ? transition.total : undefined,
						payload: mode?.payload,
					});
				}
			: undefined,
		enginePots,
		engineBanners: engineBannerScreens(doc, editorDoc.scenes, {
			drivesScreens: screenStatus.drivesScreens,
		}),
		playingCinematics,
		cinematicComplete: (cinematicId) => {
			trace('cinematic', cinematicId, '✓ finished');
			playingCinematics.get(cinematicId)?.done?.();
			playingCinematics.delete(cinematicId);
			screenDrives.dropIdle();
		},
		onStage: screenDrives.onStage,
		screenDrive: screenDrives.drive,
		screenHolding: screenDrives.holding,
		driveScreen: (sceneId, cinematicId, driver) => {
			screenDrives.driveScreen(sceneId, cinematicId, driver);
			if (untrack(() => screenDrives.onStage(sceneId))) cueRedelivery.takeover(sceneId);
		},
		engineScreenUp: screenDrives.setEngineScreen,
		state,
		runStateEntry,
		keyActions: (key) => flowKeyActions(doc.inputs, key),
	};
};

/** Listen for the doc's mapped keys (`FlowDoc.inputs`) on the window; returns the detach. A key typed
 *  into a text field is the field's, not the game's. */
const attachFlowKeys = (
	doc: FlowDocV2,
	run: (entry: FlowStateEntry) => Promise<void>,
): (() => void) | undefined => {
	if (typeof window === 'undefined') return undefined;
	const onKey = (phase: 'down' | 'up') => (e: KeyboardEvent) => {
		if (typingInto(e.target) || (phase === 'down' && e.repeat)) return;
		for (const action of flowKeyActions(doc.inputs, e.key))
			void run({ kind: 'input', action, phase });
	};
	const down = onKey('down');
	const up = onKey('up');
	window.addEventListener('keydown', down);
	window.addEventListener('keyup', up);
	return () => {
		window.removeEventListener('keydown', down);
		window.removeEventListener('keyup', up);
	};
};
