/**
 * Invisible Flow v2 — the STANDARD template vocabulary of the SHARED RUNTIME (`apps/lines`).
 *
 * A `TemplateVocabulary` is the CONTRACT a flow is authored against (schema §7): the events it can
 * react to, the actions/cues it can fire, the collections it can loop, and the types those carry.
 * It is DECLARED BY THE TEMPLATE, not authored in the editor. This file holds everything the shared
 * runtime backs for EVERY game type built on it, so the palette and the strict type-checking are
 * identical wherever the mechanic is identical.
 *
 * Everything here is transcribed VERBATIM from the reference game's real code, so the vocabulary is
 * honest (never an invented contract):
 *  - **enums** — `GameType` = `paddingReels` keys. `SymbolName` is declared EMPTY: a game's symbols
 *    are a property of its Game Config, not of its kind, so the project supplies them
 *    (`withSymbols`, `symbols.ts`).
 *  - **events** — the `BookEvent` union (`typesBookEvent.ts`); each event node's data-outs are the
 *    author-relevant payload fields. The game dispatches `runFlowEvent(bookEvent.type, bookEvent)`.
 *  - **actions** — the `flowEffect` registry keys (`flowEffects.ts`), each a state mutation / awaited
 *    op the game implements; category `effect`, plus the `command` mechanic ops (`stopReel`). The
 *    game's env resolves these through `flowEffect(name)`.
 *  - **cues** — the presentation signals components bind (the `EmitterEvent*` unions, transcribed in
 *    `DEFAULT_EMITTER_VOCABULARY`); a `fireCue` node → `eventEmitter.broadcast({ type, ... })`.
 *  - **collections** — `reels` (`$engine.reels`), the iterable a `forEach` walks.
 *
 * Mechanic effects that consume the WHOLE book event (e.g. `revealBoard`) are declared as OPAQUE
 * actions (no typed params): the flow feeds them via `$trigger` (whole payload) + `$context.*`
 * accessors, and the interpreter passes those through to the flowEffect. This lets the flow OWN even
 * the board-spin event so the whole game is flow-driven (event ownership, `playBook.ts`).
 *
 * A game type whose MECHANIC adds surfaces on top of this (`bookOf`: the expanding-symbol pick, the
 * column expand, the reveal splash) composes them in with {@link insertAfter} / {@link insertBefore}
 * so its palette keeps its authored order. A type that adds nothing (`ways` — its `BookEvent` union
 * is a strict subset of lines') uses this base as-is. Declaring a surface the runtime would not back
 * is the failure mode this split exists to prevent.
 */

import { CAMERA_EFFECT_KINDS } from 'constants-shared/camera';
import {
	ELEMENT_FX_KINDS,
	ELEMENT_FX_REELS_TARGET,
	ELEMENT_FX_STAGE_TARGET,
} from 'constants-shared/elementFx';
import { SCREEN_TRANSITION_KINDS } from 'constants-shared/screenTransition';

import { SYMBOL_ENUM } from '../symbols';
import type { TemplateVocabulary, TypeRef } from '../types';
import { MUSIC_NAMES, SOUND_EFFECT_NAMES, SOUND_NAMES } from './soundEnums.generated';

// ---------------------------------------------------------------------------
// Reusable TypeRefs.
// ---------------------------------------------------------------------------

export const INT: TypeRef = { t: 'int' };
const FLOAT: TypeRef = { t: 'float' };
const STRING: TypeRef = { t: 'string' };
export const SYMBOL: TypeRef = { t: 'enum', name: SYMBOL_ENUM };
const GAME_TYPE: TypeRef = { t: 'enum', name: 'GameType' };
// Sound-cue name enums — a dropdown of the game's REAL sound names in the inspector (vs a free-text
// literal). Their members are codegen'd from `apps/lines/src/game/sound.ts` into `soundEnums.generated`
// (`node scripts/gen-flow-v2-sound-enums.mjs`), so adding a sound updates the dropdown automatically.
const CAMERA_EFFECT: TypeRef = { t: 'enum', name: 'CameraEffectKind' };
/** The `elementEffect` kind dropdown: the built-in catalog, widened per project by the launcher
 *  with its shader graphs (`custom:<id>`). */
export const ELEMENT_FX_KIND_ENUM = 'ElementFxKind';
const ELEMENT_FX: TypeRef = { t: 'enum', name: ELEMENT_FX_KIND_ENUM };
export const ELEMENT_FX_TARGET_ENUM = 'ElementFxTarget';
const ELEMENT_FX_TARGET: TypeRef = { t: 'enum', name: ELEMENT_FX_TARGET_ENUM };
/** The `screenTransition` kind dropdown: the built-in exit kinds, widened per project by the
 *  launcher with its shader graphs (`custom:<id>`). */
export const SCREEN_TRANSITION_KIND_ENUM = 'ScreenTransitionKind';
const SCREEN_TRANSITION: TypeRef = { t: 'enum', name: SCREEN_TRANSITION_KIND_ENUM };
const CONFIDENCE: TypeRef = { t: 'enum', name: 'AnticipationConfidence' };
const BOOL: TypeRef = { t: 'bool' };
const MS: TypeRef = { t: 'ms' };
const MUSIC: TypeRef = { t: 'enum', name: 'MusicName' };
const SOUND_EFFECT: TypeRef = { t: 'enum', name: 'SoundEffectName' };
const SOUND: TypeRef = { t: 'enum', name: 'SoundName' };
const REEL: TypeRef = { t: 'struct', name: 'Reel' };
const POSITION: TypeRef = { t: 'struct', name: 'Position' };
const WIN: TypeRef = { t: 'struct', name: 'Win' };
const REVEAL_CARD: TypeRef = { t: 'struct', name: 'RevealCard' };
export const list = (of: TypeRef): TypeRef => ({ t: 'list', of });

// ---------------------------------------------------------------------------
// Composition helpers — a game type splices its own mechanic's surfaces into the
// standard palette WITHOUT disturbing the authored order of everything around them.
// Both throw on a missing anchor: a silently-appended entry would reorder an
// author's palette the next time the standard list is edited.
// ---------------------------------------------------------------------------

/**
 * A mechanic's own surfaces, kept apart from the vocabulary they compose into: its kind's vocabulary
 * is the standard one plus these, and an add-on puts the same parts on another kind (`withAddOns`).
 * `baseEvents` ride on a base spin (they follow `reveal`); `featureEvents` close the event list.
 */
export interface VocabFragment {
	structs: TemplateVocabulary['structs'];
	enums: TemplateVocabulary['enums'];
	baseEvents: TemplateVocabulary['events'];
	featureEvents: TemplateVocabulary['events'];
	actions: TemplateVocabulary['actions'];
	cues: TemplateVocabulary['cues'];
	values: TemplateVocabulary['values'];
}

/** Splice `extras` in directly after the named entry. */
export const insertAfter = <T extends { name: string }>(
	entries: T[],
	after: string,
	extras: T[],
): T[] => {
	const at = entries.findIndex((entry) => entry.name === after);
	if (at === -1) throw new Error(`insertAfter: no entry named "${after}"`);
	return [...entries.slice(0, at + 1), ...extras, ...entries.slice(at + 1)];
};

/** Splice `extras` in directly before the named entry. */
export const insertBefore = <T extends { name: string }>(
	entries: T[],
	before: string,
	extras: T[],
): T[] => {
	const at = entries.findIndex((entry) => entry.name === before);
	if (at === -1) throw new Error(`insertBefore: no entry named "${before}"`);
	return [...entries.slice(0, at), ...extras, ...entries.slice(at)];
};

// ---------------------------------------------------------------------------
// Capability-gated entries — the standard surfaces that belong to one `kindCapabilities` flag
// (engine-layout, which this package cannot import). A kind with the flag off drops every entry
// named here, from events, actions, cues and values alike (`freeSpinIntroShow` is both an action
// and a cue). `check:flow-publish-gate` pins these lists to the standard vocabulary.
// ---------------------------------------------------------------------------

export const STANDARD_CAPABILITY_ENTRIES: Readonly<
	Record<'freeSpins' | 'stackedPictures', readonly string[]>
> = {
	freeSpins: [
		'freeSpinTrigger',
		'updateFreeSpin',
		'freeSpinRetrigger',
		'freeSpinEnd',
		'setFreeGameType',
		'setFreeSpinCounterTotal',
		'setFreeSpinCounterTotalOnly',
		'freeSpinIntroShow',
		'freeSpinIntroHide',
		'freeSpinCounterShow',
		'freeSpinCounterUpdate',
		'updateFreeSpinCounter',
		'enterFreeSpinOutro',
		'exitFreeSpinOutro',
		'freeSpinOutroCountUp',
		'freeSpinIntroUpdate',
		'freeSpinCounterHide',
		'freeSpinOutroShow',
		'freeSpinOutroHide',
		'isFreeGame',
		'freeSpinsRemaining',
		'freeSpinsTotal',
	],
	stackedPictures: ['enableStackedPictures', 'disableStackedPictures'],
};

// ---------------------------------------------------------------------------
// The standard vocabulary.
// ---------------------------------------------------------------------------

/**
 * The shared runtime's vocabulary for one game type.
 *
 * Returns a FRESH object per call, so composing one type's palette can never mutate another's.
 */
export const standardVocabulary = ({ templateId }: { templateId: string }): TemplateVocabulary => ({
	templateId,

	// Structs — the payload shapes an author reads a member off (`$item.index`, a Win's fields).
	structs: [
		{ name: 'Reel', fields: [{ name: 'index', type: INT }] },
		{
			name: 'Position',
			fields: [
				{ name: 'reel', type: INT },
				{ name: 'row', type: INT },
			],
		},
		{
			name: 'Win',
			fields: [
				{ name: 'symbol', type: SYMBOL },
				{ name: 'kind', type: INT },
				{ name: 'win', type: FLOAT },
				{ name: 'positions', type: list(POSITION) },
			],
		},
		// One card of a pack reveal (`docs/design/pack-reveal.md` §4): what the backend hands over.
		{
			name: 'RevealCard',
			fields: [
				{ name: 'id', type: STRING },
				{ name: 'name', type: STRING },
				{ name: 'image', type: STRING },
				{ name: 'rarity', type: STRING },
				{ name: 'value', type: FLOAT },
				{ name: 'foilMask', type: STRING },
			],
		},
	],

	// Enums — `SymbolName` = the project's symbols, supplied from its Game Config (`withSymbols`);
	// `GameType` = the `paddingReels` keys.
	enums: [
		{ name: SYMBOL_ENUM, values: [] },
		// Plus `respin`, the Hold and Win mode's game type (`game-config` `builtinGameModes`). A project's
		// own mode sets its own game type, which a guard reads through `$engine.activeMode` instead.
		{ name: 'GameType', values: ['basegame', 'freegame', 'respin'] },
		// The full-screen camera effects the engine implements. Shared verbatim with the runtime
		// (`constants-shared/camera` → `pixi-svelte`'s `cameraEffects`), so the dropdown can never
		// offer a kind the game would silently no-op.
		{ name: 'CameraEffectKind', values: [...CAMERA_EFFECT_KINDS] },
		// The Element FX catalog (`constants-shared/elementFx`), shared with the runtime the same way.
		{ name: ELEMENT_FX_KIND_ENUM, values: [...ELEMENT_FX_KINDS] },
		// What an `elementEffect` can aim at: the reels (first, so a new node defaults to them) and the
		// whole stage here; the launcher adds each project's screens (`screen:<id>`) and anchored
		// nodes (`withElementFxTargets`). The runtime takes any name.
		{ name: ELEMENT_FX_TARGET_ENUM, values: [ELEMENT_FX_REELS_TARGET, ELEMENT_FX_STAGE_TARGET] },
		// What a `screenTransition` plays: the built-in exit kinds (`constants-shared/screenTransition`).
		{ name: SCREEN_TRANSITION_KIND_ENUM, values: [...SCREEN_TRANSITION_KINDS] },
		// Reel-anticipation confidence (docs/design/reel-anticipation.md): `possible` teases on the
		// reachable-win MAX bound (near-misses), `guaranteed` fires only once the win is locked in (MIN).
		{ name: 'AnticipationConfidence', values: ['possible', 'guaranteed'] },
		// Sound-name enums — codegen'd from `sound.ts` (see the `MUSIC`/`SOUND` TypeRefs above).
		{ name: 'MusicName', values: MUSIC_NAMES },
		{ name: 'SoundEffectName', values: SOUND_EFFECT_NAMES },
		{ name: 'SoundName', values: SOUND_NAMES },
	],

	// Events — the game dispatches any of these into the flow via `runFlowEvent(name, payload)`. Three
	// families (Phase A parity with v1's triggers): BOOK events (the RGS `BookEvent` union), LIFECYCLE
	// + SIGNAL events (boot/loading/tap), and INTENT events (button presses). Each field name IS the
	// event's data-out pin. The flow OWNS an event → drives it (its coded/v1 twin suppressed).
	events: [
		// --- lifecycle + UI signals (v1's `complete`/loading triggers → events the game dispatches) ---
		{
			name: 'load',
			payload: [],
			category: 'lifecycle',
			description:
				'Fires once, when all assets have finished loading. The entry point of the whole flow — wire it to leave the loading screen and reveal the game (e.g. Hide "Loading" → Show "Base game").',
		},
		{
			name: 'tapToStart',
			payload: [],
			category: 'lifecycle',
			description:
				'The player pressed the loading "tap to continue" prompt. Fires after Load, once the player first interacts. Use it to dismiss the splash and start play (often also the moment to unlock audio).',
		},
		{
			name: 'idle',
			payload: [],
			category: 'lifecycle',
			description:
				'The round has fully settled and the game is ready for the next spin. Fires at the end of every round. Use it to re-arm the idle state — show the spin button, stop win loops, reset per-round presentation.',
		},
		{
			name: 'autoSpinsStart',
			payload: [
				{
					name: 'count',
					type: FLOAT,
					description: 'The rounds the player picked for this run — Infinity for the `∞` option.',
				},
			],
			category: 'lifecycle',
			description:
				'An autoplay run has started. Wire it to Show an autoplay countdown screen (a text box whose source is Auto Spins Remaining — it counts itself down each round).',
		},
		{
			name: 'autoSpinsEnd',
			payload: [],
			category: 'lifecycle',
			description:
				'The autoplay run is over — its last round finished, the player stopped it, or a loss / win limit or low balance ended it. Wire it to Hide the countdown screen.',
		},
		// --- intents (v1's `action` button edges → events; the flow reacts + invokes the mechanic) ---
		{ name: 'spin', payload: [], category: 'intent' },
		{ name: 'stop', payload: [], category: 'intent' },
		{ name: 'buyBonus', payload: [], category: 'intent' },
		// Standard HUD buttons every book-of game ships — the flow can react to any of them.
		{ name: 'increase', payload: [], category: 'intent' }, // bet up
		{ name: 'decrease', payload: [], category: 'intent' }, // bet down
		{ name: 'turbo', payload: [], category: 'intent' },
		{ name: 'autoSpin', payload: [], category: 'intent' },
		{ name: 'settings', payload: [], category: 'intent' },
		{ name: 'soundToggle', payload: [], category: 'intent' },
		{ name: 'payTable', payload: [], category: 'intent' },
		{ name: 'gameRules', payload: [], category: 'intent' },
		// --- book events (the RGS `BookEvent` union) ---
		{
			name: 'reveal',
			payload: [
				{
					name: 'gameType',
					type: GAME_TYPE,
					description:
						'Which mode this spin belongs to — `basegame`, `freegame`, or the game type of a free spins imported from another project (`freegame_2`…). Branch on it to swap background, music, or win presentation; to ask "is this a free spin?" use `isFreeGame`, which counts an imported free spins too.',
				},
			],
			category: 'book',
			description:
				'The spin result has arrived — the board is about to show its final symbols. The heart of a round: wire it to spin/stop the reels. `gameType` lets you branch base-game vs free-game presentation.',
		},
		{
			name: 'winInfo',
			payload: [
				{
					name: 'totalWin',
					type: FLOAT,
					description: "The round's total win amount, in game currency.",
				},
				{
					name: 'wins',
					type: list(WIN),
					description:
						'Every winning combination this round (each with symbol, kind, amount, positions). Loop it with ForEach to highlight each win line.',
				},
			],
			category: 'book',
			description:
				'The win breakdown for the round. Use it to drive win-line highlights, per-win toasts, and the win meter — loop `wins` to present each line, read `totalWin` for the round total.',
		},
		// --- pack reveal (`docs/design/pack-reveal.md`): raised by a placed Pack Reveal component ---
		{
			name: 'packRevealSliced',
			payload: [
				{ name: 'target', type: STRING, description: 'The Pack Reveal component that raised it.' },
				{ name: 'index', type: INT, description: 'Which pack of this opening, from 0.' },
			],
			category: 'book',
			description:
				'A pack was sliced open (by the player, or by auto): the wrapper tears and the card starts to rise. A good place for a sound.',
		},
		{
			name: 'packRevealTeased',
			payload: [
				{ name: 'target', type: STRING, description: 'The Pack Reveal component that raised it.' },
				{ name: 'index', type: INT, description: 'Which pack of this opening, from 0.' },
				{
					name: 'step',
					type: INT,
					description: 'How far up the rarity ladder the card back has climbed, from 0.',
				},
				{ name: 'rarity', type: STRING, description: 'The rarity this step shows.' },
			],
			category: 'book',
			description:
				"The card back climbed one step of the rarity tease, before the flip. Fires once per step up to the card's own rarity.",
		},
		{
			name: 'packRevealRevealed',
			payload: [
				{ name: 'target', type: STRING, description: 'The Pack Reveal component that raised it.' },
				{ name: 'index', type: INT, description: 'Which pack of this opening, from 0.' },
				{ name: 'id', type: STRING, description: "The card's id." },
				{ name: 'rarity', type: STRING, description: "The card's rarity." },
				{ name: 'value', type: FLOAT, description: "The card's value, 0 when it has none." },
			],
			category: 'book',
			description:
				'A card turned face up (or was skipped to). Show its value or the Keep / Sell choice from here.',
		},
		{
			name: 'packRevealDone',
			payload: [
				{ name: 'target', type: STRING, description: 'The Pack Reveal component that raised it.' },
				{ name: 'count', type: INT, description: 'How many packs were opened.' },
			],
			category: 'book',
			description: 'Every pack of the opening has been revealed and left the screen.',
		},
		{
			name: 'setWin',
			payload: [
				{ name: 'amount', type: FLOAT, description: 'The win amount to display on the meter.' },
				{
					name: 'winLevel',
					type: INT,
					description:
						'The celebration tier (higher = bigger win). Selects the win animation and sound.',
				},
			],
			category: 'book',
			description:
				'Set the current win readout to a specific amount at a given celebration tier. Use it to update the win meter and trigger the matching big/mega-win presentation.',
		},
		{
			name: 'setTotalWin',
			payload: [
				{
					name: 'amount',
					type: FLOAT,
					description: 'The accumulated total-win amount to display.',
				},
			],
			category: 'book',
			description:
				'Set the running total-win readout (accumulated across the round / free-spin session). Use it to update the total-win meter.',
		},
		{
			name: 'finalWin',
			payload: [
				{
					name: 'amount',
					type: FLOAT,
					description: 'The final, settled win amount for the round.',
				},
			],
			category: 'book',
			description:
				"The round's final settled win, emitted as the round closes. Use it for the closing count-up / total presentation before the game returns to idle.",
		},
		{
			name: 'platformJackpotWin',
			payload: [
				{
					name: 'tier',
					type: STRING,
					description: "The operator platform jackpot's tier, as the server names it (Grand, …).",
				},
				{ name: 'amount', type: FLOAT, description: 'What the platform paid.' },
			],
			category: 'book',
			description:
				"The operator's platform jackpot hit this round — any game kind. Sent after the round's own wins, outside any feature. The coded default shows the jackpot banner, then lets the win into the balance (it is held back until then).",
		},
		{
			name: 'freeSpinTrigger',
			payload: [
				{ name: 'totalFs', type: INT, description: 'How many free spins were awarded.' },
				{
					name: 'positions',
					type: list(POSITION),
					description: 'The board positions of the triggering scatters — highlight these.',
				},
			],
			category: 'book',
			description:
				'Free spins have been won. Use it to play the trigger celebration and enter the free-spin intro. `totalFs` is the count awarded; `positions` are the scatters that triggered it.',
		},
		{
			name: 'updateFreeSpin',
			payload: [
				{
					name: 'amount',
					type: INT,
					description: 'The current free-spin index (spins played or remaining, per your counter).',
				},
				{ name: 'total', type: INT, description: 'The total free spins in this session.' },
			],
			category: 'book',
			description:
				'The free-spin counter advanced. Use it to update the "X of Y" free-spin counter each spin.',
		},
		{
			name: 'freeSpinRetrigger',
			payload: [
				{
					name: 'extraFs',
					type: INT,
					description: 'How many EXTRA free spins were just awarded — the "+N" to celebrate.',
				},
				{
					name: 'total',
					type: INT,
					description: 'The new total free spins for the session, after the extra spins are added.',
				},
			],
			category: 'book',
			description:
				'Extra free spins were won DURING the feature (a retrigger — 3+ scatters landed mid free spin). Use it to layer a "+N extra free spins" celebration; pair the screen with a tap-to-continue hold (`showContainer{awaitComplete}`) to FREEZE the free-spin sequence until the player continues.',
		},
		{
			name: 'freeSpinEnd',
			payload: [
				{ name: 'amount', type: FLOAT, description: "The free-spin session's total win." },
				{ name: 'winLevel', type: INT, description: 'The celebration tier for the outro.' },
			],
			category: 'book',
			description:
				'The free-spin session has finished. Use it to play the free-spin outro / total-win count-up, then hand back to the base game.',
		},
		// GAME MODES (docs/design/hold-and-win.md §4.5). The generic pair the engine's mode stack moves
		// on; `freeSpinTrigger` / `freeSpinEnd` are its aliases. To react when a mode actually STARTS
		// (a queued one starts later than its `modeEnter`), use a Mode trigger node instead.
		{
			name: 'modeEnter',
			payload: [
				{ name: 'mode', type: STRING, description: 'The mode id (freeSpins, holdAndWin, …).' },
				{ name: 'cause', type: STRING, description: 'Why it was entered, as the book named it.' },
				{
					name: 'policy',
					type: STRING,
					description: '`nest` (plays now) or `queue` (plays after the current modes).',
				},
			],
			category: 'book',
			description:
				'The book enters a game mode (or queues it). The engine moves its mode stack itself; wire this only to present the announcement.',
		},
		{
			name: 'modeExit',
			payload: [
				{ name: 'mode', type: STRING, description: 'The mode id.' },
				{ name: 'total', type: FLOAT, description: 'What the mode won.' },
			],
			category: 'book',
			description: 'The book ends a game mode. The engine closes it once this event is presented.',
		},
	],

	// Actions — the `flowEffect` registry keys the game implements. `effect` = a state mutation /
	// awaited op; `command` = a mechanic op. Every name here MUST resolve in `flowEffects.ts`.
	actions: [
		// --- full-screen camera effects ---
		// ONE action for every kind rather than one action per effect: the kinds share a payload
		// (how long, how hard) and differ only in how the engine draws them, so a `kind` dropdown
		// keeps the palette from growing an entry per flourish. Kinds come from
		// `constants-shared/camera`; `pixi-svelte`'s `cameraEffects` implements them against the
		// stage — the one transform above the board, the HUD and every overlay.
		{
			name: 'cameraEffect',
			params: [
				{
					name: 'kind',
					type: CAMERA_EFFECT,
					description:
						'Which full-screen effect to play. Shake = a decaying rattle of the whole game; Flash = a white bloom over everything; Zoom punch = a quick push in and settle; Chromatic wobble = an oscillating RGB split.',
				},
				{
					name: 'durationMs',
					type: MS,
					optional: true,
					description:
						"How long the effect runs. Leave unset for the kind's own default (shake 400ms, flash 220ms, zoom punch 320ms, chromatic wobble 500ms).",
				},
				{
					name: 'intensity',
					type: FLOAT,
					optional: true,
					description:
						"How hard it hits, as a multiplier of the effect's reference strength — not pixels. Unset ⇒ 1 (the reference). 0.5 = half as strong, 2 = twice. Capped at 4.",
				},
				{
					name: 'blocking',
					type: BOOL,
					optional: true,
					description:
						'Whether the flow WAITS for the effect to finish before running the next node. Unset ⇒ false: the effect plays underneath the rest of the chain, which is almost always what a flourish wants. Set it true to hold the beat (e.g. flash, THEN reveal).',
				},
			],
			category: 'effect',
		},
		// --- screen transitions ---
		// The old screen frozen once, then an effect plays from it to the live new screen
		// (`docs/design/shader-graph-screens.md` §6.2). The action returns once the old screen is
		// captured, so the nodes after it change the screen under the transition.
		{
			name: 'screenTransition',
			params: [
				{
					name: 'kind',
					type: SCREEN_TRANSITION,
					description:
						'Which transition: a built-in exit (dissolve, burn, melt, shatter…) played on a still of the old screen, or a Shader Graph effect, which can read both screens.',
				},
				{
					name: 'durationMs',
					type: MS,
					optional: true,
					description: "How long it plays, 50 ms to 5 s. Leave unset for the effect's own.",
				},
				{
					name: 'intensity',
					type: FLOAT,
					optional: true,
					description:
						"How strong, as a multiplier of the effect's reference strength. Unset ⇒ 1. Capped at 4.",
				},
				{
					name: 'color',
					type: STRING,
					optional: true,
					description:
						"A `#rrggbb` colour for the effects that take one. Unset ⇒ the effect's own.",
				},
				{
					name: 'reverse',
					type: BOOL,
					optional: true,
					description:
						'Play it mirrored: a Shader Graph transition reads this as Screens → Reverse. Unset ⇒ false.',
				},
				{
					name: 'blocking',
					type: BOOL,
					optional: true,
					description:
						'Whether the flow WAITS for the transition to finish. Unset ⇒ false: the old screen is frozen, the flow goes on at once, and the next nodes change the screen under it. Set it true for a flourish over an unchanged screen.',
				},
			],
			category: 'effect',
		},
		// Holds the chain until no transition is playing; goes on at once when none is.
		{ name: 'waitForScreenTransition', params: [], category: 'effect' },
		// --- element effects ---
		// The camera's sibling for ONE element: a screen, the reels, or a placed node (a group, a
		// component, or any node that carries Element FX of its own). Kinds come from
		// `constants-shared/elementFx`; `pixi-svelte`'s `elementFx` runtime plays them.
		{
			name: 'elementEffect',
			params: [
				{
					name: 'target',
					type: ELEMENT_FX_TARGET,
					description:
						'What to play it on: `reels`, a screen (`screen:<id>`), or a node by id — a group, a component, or any node that has Element FX of its own in the Scene Editor.',
				},
				{
					name: 'kind',
					type: ELEMENT_FX,
					description:
						'Which effect: a motion (shake, bounce, spin, pop…), a 3D turn (flip, bounce 3D), a distortion (wave, twist, curl…), a light (glow, shine, flash…) or a break (crash, crumble).',
				},
				{
					name: 'durationMs',
					type: MS,
					optional: true,
					description: "One play's length. Leave unset for the effect's own.",
				},
				{
					name: 'intensity',
					type: FLOAT,
					optional: true,
					description:
						"How strong, as a multiplier of the effect's reference strength. Unset ⇒ 1. Capped at 4.",
				},
				{
					name: 'repeat',
					type: INT,
					optional: true,
					description: 'How many times it plays; 0 = until a `stopElementEffect`. Unset ⇒ once.',
				},
				{
					name: 'color',
					type: STRING,
					optional: true,
					description:
						"A `#rrggbb` colour for the effects that take one (glow, outline, shine, flash, dissolve). Unset ⇒ the effect's own.",
				},
				{
					name: 'blocking',
					type: BOOL,
					optional: true,
					description:
						'Whether the flow WAITS for it to finish before the next node. Unset ⇒ false. An effect that plays until stopped never finishes, so it never blocks.',
				},
			],
			category: 'effect',
		},
		{
			name: 'stopElementEffect',
			params: [
				{
					name: 'target',
					type: ELEMENT_FX_TARGET,
					description:
						'Stops every Element FX the flow played on this target and puts it back at rest (an exit such as crumble shows it again).',
				},
			],
			category: 'effect',
		},
		// Pack reveal (`docs/design/pack-reveal.md`): drives a placed Pack Reveal component by node id.
		{
			name: 'packRevealOpen',
			params: [
				{
					name: 'target',
					type: STRING,
					description: 'The node id of the Pack Reveal component in the showing screen.',
				},
				{
					name: 'cards',
					type: list(REVEAL_CARD),
					description:
						'One pack per card, opened one after another. `image` is the card face (a URL, or an art key of the project); `rarity` picks the tease and the foil.',
				},
				{
					name: 'auto',
					type: BOOL,
					optional: true,
					description:
						'Slice, flip and move on without the player. Unset ⇒ false (the player slices and taps).',
				},
				{
					name: 'holdOnReveal',
					type: BOOL,
					optional: true,
					description:
						'Stay on each revealed card until a `packRevealNext` (for your own Keep / Sell buttons). Unset ⇒ false.',
				},
				{
					name: 'blocking',
					type: BOOL,
					optional: true,
					description:
						'Whether the flow WAITS for the last pack to leave before the next node. Unset ⇒ false.',
				},
			],
			category: 'effect',
		},
		{
			name: 'packRevealNext',
			params: [
				{
					name: 'target',
					type: STRING,
					description: 'Leaves the revealed card: the next pack, or the end after the last.',
				},
			],
			category: 'effect',
		},
		{
			name: 'packRevealSkip',
			params: [
				{
					name: 'target',
					type: STRING,
					description: "Jumps to the current pack's revealed card; on a revealed card, moves on.",
				},
			],
			category: 'effect',
		},
		// --- state / presentation effects ---
		// Arm the picked buy-bonus bet mode before the confirm step — the flow analogue of a buy-feature
		// card's `onSelect`. `betModeKey` is a `stateMeta.betModeMeta` key (e.g. `BONUS`/`SUPERSPIN`);
		// `commitBuyBonus` then activates whatever this armed.
		{
			name: 'selectBetMode',
			params: [{ name: 'betModeKey', type: { t: 'string' } }],
			category: 'effect',
		},
		{
			name: 'setWinBookEventAmount',
			params: [{ name: 'amount', type: FLOAT }],
			category: 'effect',
		},
		// --- bet menu / autoplay, for an AUTHORED menu screen ---
		// Stake the picked amount. Wire a `betOptions` repeater's `onSelect.selectedValue` straight in.
		// It writes the stake the way the HTML bet grid does (no balance clamp), so the tile the player
		// pressed is the tile that lights up; the spin button's own affordability gate still refuses an
		// unpayable bet.
		{ name: 'setBetAmount', params: [{ name: 'amount', type: FLOAT }], category: 'effect' },
		// Pick an autoplay option WITHOUT starting a run — the three ladders the auto-spin screen
		// shows. Each takes the option's TEXT (`'100'`, `'25×'`, `'∞'`), which is what the matching
		// repeater's `onSelect.selectedKey` carries; an unknown string is ignored rather than stored.
		// Pair them with `startAutoSpins`, which reads whatever is picked.
		{
			name: 'setAutoSpins',
			params: [{ name: 'option', type: { t: 'string' } }],
			category: 'effect',
		},
		{
			name: 'setAutoSpinLossLimit',
			params: [{ name: 'option', type: { t: 'string' } }],
			category: 'effect',
		},
		{
			name: 'setAutoSpinWinLimit',
			params: [{ name: 'option', type: { t: 'string' } }],
			category: 'effect',
		},
		{ name: 'setFreeGameType', params: [], category: 'effect' },
		// Free-spin sequential reel stop — reels settle consecutively. `gaps`/`speeds` are OPTIONAL
		// PER-REEL arrays (entry 0 = leftmost reel; a missing/short entry ⇒ the coded SPIN_OPTIONS
		// constant): `gaps[i]` = reel i's `reelPaddingMultiplierSequential` (higher = longer beat
		// before that reel stops), `speeds[i]` = reel i's `reelSpinSpeedSequential` (higher = that
		// reel spins faster). e.g. `speeds: [2, 3, 4, 5, 6]` = accelerating cascade. Leave both unset
		// ⇒ the uniform coded constants.
		{
			name: 'enableSequentialReelStop',
			params: [
				{ name: 'gaps', type: { t: 'list', of: FLOAT }, optional: true },
				{ name: 'speeds', type: { t: 'list', of: FLOAT }, optional: true },
			],
			category: 'effect',
		},
		{ name: 'disableSequentialReelStop', params: [], category: 'effect' },
		// Client-computed reel ANTICIPATION mode — reels HOLD + escalating tease FX while a big win /
		// feature trigger is still reachable from the reels not yet stopped. `confidence` picks the
		// reachable-win bound (`possible` = max, teases near-misses; `guaranteed` = min, only once the
		// win is locked in) — unset ⇒ keep the current value. `minAnticipateReel` (default 2) suppresses
		// the trivial early arm; `greyOut`/`zoom` (default true) toggle the dim of the non-anticipating
		// reels and the board zoom-in. Off by default ⇒ leave it unauthored for byte-parity.
		{
			name: 'enableAnticipationMode',
			params: [
				{ name: 'confidence', type: CONFIDENCE, optional: true },
				{ name: 'minAnticipateReel', type: INT, optional: true },
				{ name: 'greyOut', type: BOOL, optional: true },
				{ name: 'zoom', type: BOOL, optional: true },
			],
			category: 'effect',
		},
		{ name: 'disableAnticipationMode', params: [], category: 'effect' },
		// Stacked-picture reel mode (docs/design/stacked-picture-mode.md) — a LINES visual: a contiguous
		// run of a stacked symbol draws one tall picture over it (top `runLength ÷ height`, top-aligned).
		// NO params — WHICH symbols stack, their heights, and the art are authored in the Symbols State
		// Machine; this effect is just the on/off switch (so it can be enabled per screen). Off by
		// default ⇒ leave it unauthored for byte-parity.
		{ name: 'enableStackedPictures', params: [], category: 'effect' },
		{ name: 'disableStackedPictures', params: [], category: 'effect' },
		{ name: 'setFreeSpinCounterTotal', params: [{ name: 'total', type: INT }], category: 'effect' },
		{
			name: 'setFreeSpinCounterTotalOnly',
			params: [{ name: 'total', type: INT }],
			category: 'effect',
		},
		{ name: 'freeSpinIntroShow', params: [], category: 'effect' },
		{ name: 'freeSpinIntroHide', params: [], category: 'effect' },
		{ name: 'freeSpinCounterShow', params: [], category: 'effect' },
		{
			name: 'freeSpinCounterUpdate',
			params: [
				{ name: 'amount', type: INT },
				{ name: 'total', type: INT },
			],
			category: 'effect',
		},
		{
			name: 'updateFreeSpinCounter',
			params: [
				{ name: 'amount', type: INT },
				{ name: 'total', type: INT },
			],
			category: 'effect',
		},
		{ name: 'enterFreeSpinOutro', params: [], category: 'effect' },
		{ name: 'exitFreeSpinOutro', params: [], category: 'effect' },
		{
			name: 'freeSpinOutroCountUp',
			params: [
				{ name: 'amount', type: FLOAT },
				{ name: 'winLevel', type: INT },
				{
					name: 'holdToSpeedUp',
					type: BOOL,
					optional: true,
					description:
						'Let the player HOLD a press (or Space) to fast-forward this count-up — it runs faster while held and eases back on release. Unset ⇒ off. Independent of Tap to skip; enable either, both, or neither.',
				},
				{
					name: 'tapToSkip',
					type: BOOL,
					optional: true,
					description:
						'Let the player TAP once to jump this count-up straight to the final total. Unset ⇒ off. With Hold to speed up also on, a quick tap skips while a press-and-hold speeds up.',
				},
			],
			category: 'effect',
		},
		{ name: 'winLevelSoundsPlay', params: [{ name: 'winLevel', type: INT }], category: 'effect' },
		{ name: 'winLevelSoundsStop', params: [], category: 'effect' },
		{ name: 'winShow', params: [{ name: 'winLevel', type: INT }], category: 'effect' },
		{
			name: 'winUpdate',
			params: [
				{ name: 'amount', type: FLOAT },
				{ name: 'winLevel', type: INT },
				{
					name: 'holdToSpeedUp',
					type: BOOL,
					optional: true,
					description:
						'Let the player HOLD a press (or Space) to fast-forward the win count-up — it runs faster while held and eases back on release. Unset ⇒ off. Independent of Tap to skip; enable either, both, or neither.',
				},
				{
					name: 'tapToSkip',
					type: BOOL,
					optional: true,
					description:
						'Let the player TAP once to jump the win count-up straight to the final total. Unset ⇒ off. With Hold to speed up also on, a quick tap skips while a press-and-hold speeds up.',
				},
				{
					name: 'waitForPress',
					type: BOOL,
					optional: true,
					description:
						'PARK the win screen once the count-up lands: it stays until the player presses, instead of closing on its own. Unset ⇒ off (the overlay concludes by itself, as it always has). Use it when the flow owns the win and composes no tap of its own — otherwise the celebration plays and vanishes unread. A slammed spin skips the park, and an abandoned screen still releases after a few minutes so a round can never block forever.',
				},
			],
			category: 'effect',
		},
		{ name: 'winHide', params: [], category: 'effect' },
		// Generic transient-message ("toast") effect — populates `stateMessage.current`, the feed the
		// Info Bar's `message` value + `messageShow` gate read. The TEXT is assembled game-side from the
		// structured params (the accessor model can't template a string) out of the templates authored
		// in Invisible Win Text: `amount` (a book-event amount) formats through the win-meter's currency
		// formatter, `symbol` + `kind` become "4 Bananas" via the symbol's authored display name, and
		// `messageKind` selects the toast style. Any flow can invoke it; `winInfo` fires it per win.
		{
			name: 'showMessage',
			params: [
				{ name: 'amount', type: FLOAT },
				{ name: 'kind', type: INT },
				{
					name: 'symbol',
					type: SYMBOL,
					description:
						"The win's symbol — the message NAMES it ('4 Bananas') using the display name authored in the Symbols tool. Unwired, the toast can only state the amount.",
				},
				{ name: 'messageKind', type: { t: 'string' } },
			],
			category: 'effect',
		},
		// Light ONLY the paying symbols of a win. Prefer this over the raw `boardWithAnimateSymbols`
		// cue inside a `winInfo` forEach: a win's `positions` is the FULL payline path, but a
		// left-to-right line pays only its leftmost `kind` symbols, so feeding the cue the raw
		// `positions` lights the non-paying tail too. Slices exactly like `showWinLine`, so the lit
		// cells always match the traced line.
		{
			name: 'animateWinSymbols',
			params: [
				{
					name: 'positions',
					type: list(POSITION),
					description:
						"The win's board positions (the FULL payline path) — only the leftmost `kind` are lit.",
				},
				{
					name: 'kind',
					type: INT,
					description: 'How many symbols form the paying combination — the tail is not lit.',
				},
			],
			category: 'effect',
		},
		// Win line — trace the paying combination + stamp its amount. `showWinLine` draws the line
		// through the leftmost `kind` symbols of a win and reveals the amount below its end (awaited:
		// an animated draw completes before the next step); `hideWinLine` clears it. Both no-op for a
		// scatter win / a disabled Symbol-State-Machine overlay. Fed one win's fields from the
		// `winInfo` forEach — pair a Show with a matching Hide around the symbol animation.
		{
			name: 'showWinLine',
			params: [
				{
					name: 'positions',
					type: list(POSITION),
					description:
						"The win's board positions. Only the leftmost `kind` paying symbols are traced (a left-to-right line); wire the current win's `positions`.",
				},
				{
					name: 'kind',
					type: INT,
					description: 'How many symbols form the paying combination — the line stops after these.',
				},
				{
					name: 'symbol',
					type: SYMBOL,
					description:
						"The win's symbol. A scatter ('S') pays anywhere, so it draws no line (no-op).",
				},
				{
					name: 'amount',
					type: FLOAT,
					description: "The win's amount, stamped below the line end (formatted as game currency).",
				},
			],
			category: 'effect',
		},
		{
			name: 'hideWinLine',
			params: [
				{
					name: 'symbol',
					type: SYMBOL,
					description:
						"The win's symbol — matches the Show's gate so a no-op Show has a no-op Hide.",
				},
			],
			category: 'effect',
		},
		// --- mechanic commands ---
		// `revealBoard` is the board SPIN — it consumes the WHOLE reveal event + the surrounding
		// book-event list (the bonus-game check), so it takes no clean typed params: the flow feeds it
		// via `$trigger` (whole payload) + `$context.bookEvents` accessors (the node's `inputs`), and
		// the interpreter passes those through to the `revealBoard` flowEffect. (Opaque by design —
		// the mechanic; the editor doesn't expose typed pins for it.)
		{ name: 'revealBoard', params: [], category: 'command' },
		{ name: 'stopReel', params: [{ name: 'index', type: INT }], category: 'command' },
		// Intent-invoking commands — the flow reacts to a `spin`/`stop` button event and invokes the
		// TEMPLATE's mechanic (start the bet, stop the reels). Opaque like `revealBoard`; the game backs
		// them (they run the same coded intent the button did).
		{ name: 'startSpin', params: [], category: 'command' },
		{ name: 'stopSpin', params: [], category: 'command' },
		// Commit the buy-bonus purchase — activate the armed bet mode (`selectBetMode`) and, for a `buy`
		// mode, fire the bet (or, for an `activate` mode, raise the auto-spin limits to infinity). This
		// is the confirm-dialog CONFIRM body, not the buy-BUTTON press (that just opens the select
		// screen); pair a `selectBetMode` (arm) with this (commit).
		{ name: 'commitBuyBonus', params: [], category: 'command' },
		// The standard HUD buttons every book-of game ships — wiring a fused container-event pin
		// (onIncrease/onDecrease/…) to one of these fires the same coded body the button press runs.
		{ name: 'increaseBet', params: [], category: 'command' },
		{ name: 'decreaseBet', params: [], category: 'command' },
		{ name: 'toggleTurbo', params: [], category: 'command' },
		{ name: 'openPayTable', params: [], category: 'command' },
		{ name: 'openGameRules', params: [], category: 'command' },
		{ name: 'openSettings', params: [], category: 'command' },
		{ name: 'toggleSound', params: [], category: 'command' },
		{ name: 'autoSpin', params: [], category: 'command' },
		// Start / stop an autoplay run from an AUTHORED auto-spin screen. `startAutoSpins` is the
		// START button's body: arm the counter + both limits from whatever `setAutoSpins*` picked,
		// then fire the run. `stopAutoSpins` zeroes the counter, which is what the HUD auto-spin
		// button does while a run is live — wire it behind a branch off `onAutoSpin` if you want that
		// one button to both open the screen and stop a run.
		{ name: 'startAutoSpins', params: [], category: 'command' },
		{ name: 'stopAutoSpins', params: [], category: 'command' },
		// Open the CODED bet menu (the HTML modal), for an author who wants the readout's press on a
		// different node without authoring a screen. A flow that shows its own `betMenu` container
		// simply doesn't wire this.
		{ name: 'openBetMenu', params: [], category: 'command' },
		// Fullscreen must run INSIDE the press's call stack (browsers reject `requestFullscreen`
		// outside a user gesture). The interpreter reaches `env.effect` synchronously from the
		// press, so wire this DIRECTLY off the button's `onFullscreen` pin — putting a `delay`
		// (or any awaiting node) ahead of it spends the gesture and the request is refused.
		{ name: 'toggleFullscreen', params: [], category: 'command' },
	],

	// Cues — the presentation signals a `fireCue` node broadcasts; components in shown containers
	// bind them (transcribed from the real `EmitterEvent*` unions). Backed by `eventEmitter.broadcast`.
	cues: [
		// Board.
		{ name: 'boardShow', payload: [] },
		{ name: 'boardHide', payload: [] },
		{
			name: 'boardWithAnimateSymbols',
			payload: [{ name: 'symbolPositions', type: list(POSITION) }],
		},
		{ name: 'boardFrameGlowShow', payload: [] },
		{ name: 'boardFrameGlowHide', payload: [] },
		{ name: 'reelStop', payload: [{ name: 'index', type: INT }] },
		// Win panel (fired as cues; the state flags are the same-named `effect` actions above).
		{ name: 'winShow', payload: [] },
		{ name: 'winHide', payload: [] },
		// Free-spin intro / counter / outro (fired as cues alongside the same-named state effects).
		{ name: 'freeSpinIntroShow', payload: [] },
		{ name: 'freeSpinIntroUpdate', payload: [{ name: 'totalFreeSpins', type: INT }] },
		{ name: 'freeSpinIntroHide', payload: [] },
		{ name: 'freeSpinCounterShow', payload: [] },
		// The CUE carries only `total` (the intro fires it total-only; coded leaves `current`
		// undefined). The per-step `current` update is the `freeSpinCounterUpdate` EFFECT (action).
		{ name: 'freeSpinCounterUpdate', payload: [{ name: 'total', type: INT }] },
		{ name: 'freeSpinCounterHide', payload: [] },
		{ name: 'freeSpinOutroShow', payload: [] },
		{ name: 'freeSpinOutroHide', payload: [] },
		// Sound — the `name` inputs are typed as codegen'd enums so the inspector offers a DROPDOWN of
		// the game's real sound names (`MusicName`/`SoundEffectName`/`SoundName`, from `sound.ts`).
		//
		// `volume` is OPTIONAL and must stay so: an omitted optional data-in is legal, while a
		// required one raises `unfilled-data-in` — declaring it required would invalidate every
		// sound cue in every graph already authored. Absent ⇒ the level on the sound's own library
		// row, which is where a track's mix belongs. Set it here for the exception: the same bed
		// wanted quieter under a particular screen. 0..1, folded into
		// `music slider × this × the entry's own volume`, so it scales with the player's mixer and
		// can only ever attenuate — there is no way to make a sound louder than its file.
		{
			name: 'soundMusic',
			payload: [
				{ name: 'name', type: MUSIC },
				{
					name: 'volume',
					type: FLOAT,
					optional: true,
					description:
						'This firing only, 0..1. Leave it unfed to play at the level set on the sound’s own row in Invisible Sound — that is where a track’s mix belongs. Set it for the exception: the same bed wanted quieter under one screen. Multiplied by the player’s music slider and by the entry’s own level, so it can only attenuate.',
				},
			],
		},
		{
			name: 'soundOnce',
			payload: [
				{ name: 'name', type: SOUND_EFFECT },
				{
					name: 'volume',
					type: FLOAT,
					optional: true,
					description:
						'This firing only, 0..1. Leave it unfed to play at the level set on the sound’s own row in Invisible Sound. Multiplied by the player’s SFX slider and by the entry’s own level, so it can only attenuate.',
				},
			],
		},
		{ name: 'soundLoop', payload: [{ name: 'name', type: SOUND_EFFECT }] },
		{ name: 'soundStop', payload: [{ name: 'name', type: SOUND }] },
		{ name: 'soundScatterCounterIncrease', payload: [] },
		{ name: 'soundScatterCounterClear', payload: [] },
		// UI / drawer / transition.
		{ name: 'uiShow', payload: [] },
		{ name: 'uiHide', payload: [] },
		{ name: 'drawerFold', payload: [] },
		{ name: 'drawerUnfold', payload: [] },
		{ name: 'drawerButtonShow', payload: [] },
		{ name: 'drawerButtonHide', payload: [] },
		{ name: 'stopButtonEnable', payload: [] },
		{ name: 'transition', payload: [] },
	],

	// Collections — the engine-readable iterables a `forEach` walks (`$engine.reels`).
	collections: [{ name: 'reels', of: REEL }],

	// Values — the engine-readable SCALARS a `branch` guard tests (`$engine.isAutoSpinning`).
	// Transcribed VERBATIM from `linesEngineReader`'s closed key set (`apps/lines/flowEngineReader`), the
	// same discipline as the events/actions above: the reader has always answered these, and this is
	// the declaration that lets an author reach them. `win`/`totalWin` are the same read (the book
	// event's normalised amount), kept as two names because the reader answers both.
	values: [
		{ name: 'balance', type: FLOAT, description: 'The player wallet balance.' },
		{ name: 'win', type: FLOAT, description: "The current round's win." },
		{ name: 'totalWin', type: FLOAT, description: 'Accumulated win for the round.' },
		{ name: 'bet', type: FLOAT, description: 'The current total stake (bet × cost multiplier).' },
		{
			name: 'gameType',
			type: GAME_TYPE,
			description:
				"The active mode's game type: basegame, freegame, respin, or a project mode's own (an imported free spins plays on its own, e.g. freegame_2 — `isFreeGame` counts it as free spins).",
		},
		{
			name: 'activeMode',
			type: STRING,
			description: 'The game mode on screen (basegame, freeSpins, holdAndWin, …).',
		},
		{
			name: 'modeDepth',
			type: INT,
			description: 'How many modes are on the stack (0 at the base game).',
		},
		{
			name: 'queuedModes',
			type: INT,
			description: 'How many modes are waiting to play after the current ones.',
		},
		{
			name: 'isFreeGame',
			type: BOOL,
			description:
				"True while the free-spin feature is running — the game's own, or a free spins imported from another project.",
		},
		{ name: 'freeSpinsRemaining', type: INT, description: 'Free spins still to play.' },
		{ name: 'freeSpinsTotal', type: INT, description: 'Free spins awarded this feature.' },
		// FLOAT, not INT: the `∞` autoplay option really is `Infinity`.
		{
			name: 'autoSpinsRemaining',
			type: FLOAT,
			description: 'Autoplay rounds still to play — 0 when no run is live.',
		},
		{
			name: 'isAutoSpinning',
			type: BOOL,
			description:
				'True while an autoplay run is live. Branch on this off the auto-spin button so one press opens the menu when idle and stops the run when it is not — what the coded button does.',
		},
		...['mini', 'minor', 'major', 'grand'].map((tier) => ({
			name: `platformJackpot.${tier}`,
			type: FLOAT,
			description: `The operator platform jackpot's ${tier.toUpperCase()} value in money, like balance — 0 when the platform runs none.`,
		})),
	],
});
