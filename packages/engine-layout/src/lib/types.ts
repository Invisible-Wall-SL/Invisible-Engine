/**
 * LayoutDoc — the document format the Invisible Editor produces and games consume.
 * Coords are authored in the base (`desktop`) main-layout space; per-layoutType
 * sparse overrides reposition/rescale nodes for other form factors. Same mental
 * model as utils-layout's `mainSizesMap` (uniform scale per layoutType).
 */
import type { LayoutProfile } from 'constants-shared/layoutProfile';
import type { BootSplashRef } from 'constants-shared/bootSplash';
import type { ElementFxEntry } from 'constants-shared/elementFx';
import type { ScreenTransitionSpec } from 'constants-shared/screenTransition';
import type { ParamDecl } from 'engine-flow-v2';
import type { EffectParamValue } from 'engine-fx';

import type { BlendMode } from './blendMode';
import type { CoverFit } from './coverTransform';
import type { SpriteBoxFit } from './spriteBoxFit';
import type { KindCapabilities } from './kindCapabilities';
import type { EditorGuideSet } from './editorGuides';
import type { StoredResolutionTierId } from './resolutionTiers';
import type { SliceMode } from './nineSlice';

/**
 * A layout bucket id. Historically a closed union (`desktop`/`tablet`/`landscape`/
 * `portrait`); now a `string` because the bucket set is author-defined via
 * `LayoutProfile` (`constants-shared/layoutProfile`). The four legacy ids remain the
 * DEFAULT profile's ids, so existing docs keyed by them are unaffected. Enumerate
 * buckets from the resolved profile at runtime — never a hand-copied literal array.
 */
export type LayoutType = string;

export interface Point2D {
	x: number;
	y: number;
}

/**
 * Sparse override applied on top of base transform for a specific layoutType.
 * Any omitted field falls through to the base. `visible: false` hides the node
 * for that layoutType (preferred over editing the base).
 */
export interface NodeOverride {
	x?: number;
	y?: number;
	width?: number;
	height?: number;
	anchor?: Point2D;
	scale?: Point2D;
	rotation?: number;
	alpha?: number;
	zIndex?: number;
	tint?: number;
	/**
	 * Per-layoutType BLEND MODE — this layoutType's {@link BaseNode.blendMode}. Sibling of
	 * `tint`/`alpha`: an additive glow that reads well over a wide desktop backdrop often has
	 * to fall back to `normal` in portrait, where the art behind it is a different crop.
	 * Absent ⇒ the base `blendMode` (parity).
	 */
	blendMode?: BlendMode;
	visible?: boolean;
	screenAnchor?: Point2D;
	/**
	 * Per-layoutType TEXT-STYLE override for a {@link TextNode} — a sparse patch merged onto
	 * the node's base `style` for THIS layoutType (so e.g. a headline can shrink its
	 * `fontSize` in `portrait` without a stretchy `scale`). Any omitted field falls through
	 * to the base style. Resolved by {@link resolveOverrideTextStyle}, applied by both the
	 * runtime (`<LayoutNodeView>`'s `resolvedStyle`) and the editor (`EditorTextLayer`), so
	 * the two surfaces agree. For a text node whose style is param-bound (a Text Box), the
	 * bound param wins — vary it per-layout via {@link NodeOverride.params} instead. Ignored
	 * for non-text nodes. Absent ⇒ the base style (parity).
	 */
	style?: Partial<TextStyle>;
	/**
	 * Per-layoutType COMPONENT-PARAM override for a {@link ComponentInstanceNode} — a sparse
	 * patch merged onto the instance's base `params` for THIS layoutType (so a Text Box's
	 * `fontSize`/`boxWidth`/`align`/`fill`, or ANY component param, can differ per screen
	 * ratio). Keys present here win over the base `params` for that layoutType; a live engine
	 * feed (a count-up `value`, a spin/stop `label`) still wins over both. Merged by
	 * {@link resolveLayoutInstanceParams} (editor render) and overlaid reactively in
	 * `<ComponentInstance>` (runtime), so rotating the device re-resolves them. Ignored for
	 * non-componentInstance nodes. Absent ⇒ the base params (parity).
	 */
	params?: Record<string, unknown>;
	/**
	 * Per-layoutType BACKGROUND-COVER FIT — how a cover node ({@link BaseNode.fit}) is fitted
	 * to the window for THIS layoutType. The whole point of the per-axis fits: a backdrop that
	 * should span the WIDTH on desktop (`'width'`) often has to span the HEIGHT in portrait
	 * (`'height'`), and `cover`/`contain` can't express that — they pick the axis by aspect.
	 * Resolved by `backgroundFit`, so the game runtime and every editor cover path agree.
	 * Absent ⇒ the base `fit` (parity).
	 */
	fit?: CoverFit;
	/**
	 * Per-layoutType BACKGROUND-COVER ZOOM — this layoutType's {@link BaseNode.coverScale}.
	 * Sibling of {@link NodeOverride.fit}: a fit pinned to one axis usually wants its own zoom
	 * per ratio (the stretch and the alignment already ride the per-layout `scale`/`anchor`).
	 * Absent ⇒ the base `coverScale` (parity).
	 */
	coverScale?: number;
}

/**
 * Base transform shared by every node kind. Mirrors PIXI.Container / PIXI.Sprite
 * placement fields the engine already uses today.
 */
interface BaseNode {
	id: string;
	label?: string;
	x: number;
	y: number;
	/**
	 * Draw pivot, 0..1 per axis. On a COVER node (`background` space / {@link BaseNode.coverFit})
	 * the art is always drawn from its own centre, so this means the ALIGNMENT of the fitted art
	 * inside the window instead — 0 = left/top edge, 0.5 = centred (the default every spawn
	 * carries), 1 = right/bottom — i.e. which part of a cropped cover you keep. See
	 * `backgroundCoverAnchor`.
	 */
	anchor?: Point2D;
	scale?: Point2D;
	/**
	 * Background cover-scale multiplier — a dedicated UNIFORM zoom on the fitted
	 * cover (`1` = exact edge-to-edge cover). Independent of {@link BaseNode.scale},
	 * which authors the free non-uniform STRETCH ratio on top. Absent = `1`.
	 * Per-layoutType overridable via {@link NodeOverride.coverScale}.
	 */
	coverScale?: number;
	rotation?: number;
	alpha?: number;
	/**
	 * Photoshop-style BLEND MODE — how this node's pixels combine with the art already drawn
	 * beneath them (`normal` / `add` / `multiply` / `screen`; see {@link BlendMode}). The knob a
	 * glow, a light shaft, a shadow wash or a colour grade needs: `add` and `screen` lift the
	 * backdrop instead of covering it, `multiply` darkens it.
	 *
	 * Authored on {@link BaseNode} rather than per kind because the rule is the same for every
	 * renderable, but the editor surfaces the control — and the preview honours it — for the four
	 * ART kinds: `sprite`, `spine`, `flipbook` and `effect`. An `effect` blends as ONE (the mode
	 * rides its wrapper container, and PixiJS inherits `groupBlendMode` down the subtree), not per
	 * particle sprite, which is what makes an additive emitter read as a single glow.
	 *
	 * Per-layoutType overridable via {@link NodeOverride.blendMode}. Absent ⇒ `normal` — a node
	 * without it renders byte-identically to before this field existed.
	 */
	blendMode?: BlendMode;
	zIndex?: number;
	/**
	 * PARALLAX (`docs/design/game-families.md` §4.4, P10.12): on a screen with a {@link Scene.world},
	 * how far this node moves with the camera, per axis — 0 = fixed to the screen, 1 = moves with the
	 * world (the default), 0.5 = half as fast (a far backdrop). Read only under a world camera; absent
	 * ⇒ no extra container (parity).
	 */
	parallax?: Point2D;
	/**
	 * Inside a PROP component ({@link ComponentDef.prop}): which band this node draws in against
	 * the characters ({@link PropDepth}). A child inherits its parent's. Read only in a `prop` def;
	 * absent ⇒ `sorted` at 1100, the deck's (`docs/design/arcade-prop-components.md` §5).
	 */
	propDepth?: PropDepth;
	/** A `behind` or `sorted` node's depth offset in old px (the original's `zOffset`). Absent ⇒
	 *  1100 for `sorted`, 0 for `behind`. */
	propZOffset?: number;
	/**
	 * A prop's root-level component instance: the cell along its zone the piece stands at (the
	 * mount places it there, `propPieces`), a number or `{ param, plus }` of the prop's params (the
	 * far slope's land cell is `{ param: 'length', plus: 1 }`). Absent ⇒ cell 0.
	 */
	propCell?: PropLength;
	/**
	 * A prop's root-level component instance that draws a RAMP (the seed's slopes): it stands at
	 * the foot of the collider's `near` or `far` ramp, and its `run` param is that ramp's length in
	 * cells toward the deck (+ near, − far), so the art follows the collider. Wins over `propCell`.
	 * Absent ⇒ its `propCell`.
	 */
	propRamp?: 'near' | 'far';
	overrides?: Partial<Record<LayoutType, NodeOverride>>;
	visibleFor?: LayoutType[];
	/**
	 * Which template slot this node fills. When set, the node is "filling" the
	 * slot of that `slotId` in the game type's {@link GameTemplate}; when absent
	 * the node is free scenery (still allowed — slots constrain, they don't
	 * forbid). For a `mount` slot the node is a `ContainerNode` anchor whose
	 * `bind.component` (set by the editor from the slot's `mountComponent`)
	 * mounts the engine-owned component — `slotId` is the slot-identity tag for
	 * validation, not the registry key. Purely additive — docs without `slotId`
	 * are unchanged.
	 */
	slotId?: string;
	/**
	 * Background cover fit (§10.4). Canonical fit for a plain `background`-SPACE
	 * sprite/rig node — `'cover'` (default) fills the window edge-to-edge (may
	 * crop), `'contain'` scales the art to fit INSIDE the window keeping aspect, and
	 * `'width'`/`'height'` pin the fit to that ONE axis whatever the window ratio
	 * (see {@link CoverFit}). Per-layoutType overridable via {@link NodeOverride.fit}.
	 * The cover *scale* multiplier lives in {@link BaseNode.coverScale} (1 = exact
	 * cover); `scale.x`/`scale.y` author the free non-uniform stretch on top, and
	 * `anchor` aligns the fitted art in the window (0.5 = centred). For a
	 * `bind` cover anchor (e.g. the animated Background) the canonical fit is read
	 * from {@link BaseNode.preview}.art.fit instead — see `backgroundFit`. Both the
	 * game runtime and the editor preview read fit + scale through one helper so the
	 * two agree. Additive — absent = `'cover'`.
	 */
	fit?: CoverFit;
	/**
	 * Per-node opt-in to true cover-fit (aspect-preserving fill to the canvas/window)
	 * for a cover-capable node (`isCoverFitKind` — sprite / rig / flipbook) in a normal
	 * `canvas`-space (flow-gated) scene — the SAME cover math the `background` space applies
	 * ({@link coverTransform} + {@link BaseNode.coverScale}/{@link BaseNode.fit}/`scale`
	 * stretch), but WITHOUT the always-on persistent-background mounting of
	 * `Scene.space === 'background'`. So a flow screen (free-spin intro, etc.) can host a
	 * full-screen stretched animation that the flow still shows/hides. Orthogonal to
	 * `background` space (a `coverFit` node is NOT persistent). Ignored for every other kind
	 * there, and for a `background`-space node (that already covers), with one exception:
	 *
	 * an explicit `false` on a `componentInstance` straight on a `background` screen takes it OFF
	 * the window fill (`isPlacedInstance`). It is then PLACED: x / y / scale / rotation, with their
	 * per-layout overrides, are read in the layout's design box, fitted and centred in the window
	 * (`frameInDesignBox`). Absent (or `true`) there = it covers the window.
	 *
	 * Additive — absent = as before the field existed (parity).
	 */
	coverFit?: boolean;
	/**
	 * The cover BOX of a `componentInstance` that cover-fits a `background`-space screen —
	 * the union extent of the component's expanded content, in the instance's own local
	 * (pre-scale) space, BAKED by the Scene Editor on save.
	 *
	 * It exists because the two surfaces cannot measure that union the same way. The editor
	 * measures live art it has already rendered — a rig's setup-pose bounds from the WebGL
	 * overlay, a text node's rendered glyph box, a clip's frame rect, a nested instance's own
	 * union — and never skips a child (an unsizable one still contributes a placeholder box).
	 * The runtime has none of that: `componentDesignSize` is fed an `intrinsic` that can only
	 * size a SPRITE, so every rig / text / flipbook / nested-instance child is SKIPPED. A
	 * rig-and-text overlay therefore measured much smaller in the game than in the editor —
	 * or, with no sprite child at all, measured `null`, at which point `bgComponent` gave up
	 * and the instance rendered at its raw authored x/y with NO cover. Editor and game framed
	 * the same overlay at two different scales and two different centres.
	 *
	 * So the editor bakes the number instead of asking the runtime to re-derive it. Lives on
	 * the INSTANCE, not the {@link ComponentDef}: params change what a component draws (text
	 * length, the chosen rig), so two instances of one def legitimately have two different
	 * unions and a single def-level size would be wrong for one of them. Re-baked on every
	 * save, so editing the def refreshes it.
	 *
	 * `minX`/`minY` are the union's top-left in that local space (the content is NOT
	 * anchor-centred), which is what places the union's CENTRE on the cover target. Absent ⇒
	 * the runtime falls back to its own `componentDesignSize` walk — today's behaviour,
	 * byte-identical for every node that has never been re-saved (parity).
	 */
	coverBox?: { minX: number; minY: number; width: number; height: number };
	/**
	 * Editor-only: when true the editor disables selection/drag/transform of this
	 * node. The engine ignores it (purely an authoring affordance).
	 */
	locked?: boolean;
	/**
	 * Escape hatch: mount a coded Svelte component registered via
	 * `registerBoundComponents()` at this node's transform. The component
	 * receives the resolved transform plus `props`.
	 */
	bind?: { component: string; props?: Record<string, unknown> };
	/**
	 * Window-edge anchor for `canvas`-space scenes (see {@link Scene.space}).
	 * When set, the runtime/editor place the node at
	 * `screenAnchor * canvasSize + (x, y)` — i.e. `x`/`y` become an offset from
	 * the chosen window edge/point (0 = left/top, 0.5 = centre, 1 = right/bottom).
	 * This generalises the HUD corners' current literals
	 * (`x = canvasSizes().width - 20` ⇒ `screenAnchor {x:1, y:0}` + `x:-20`).
	 * The edges are the window's, or the centred portrait column's when a portrait layout is shown
	 * on a wide window (`anchorFrame`).
	 * Ignored for `game`/`standard` scenes (additive — absent = today's behaviour).
	 */
	screenAnchor?: Point2D;
	/**
	 * Editor-only render hint for `bind` nodes whose real coded component the
	 * editor can't run. Two flavours, both purely editor-side — the game ALWAYS
	 * ignores `preview` and mounts the real Pixi component:
	 * - `style` (+ `w`/`h`): a simple 2D chip for HUD bind anchors (buttons =
	 *   rounded square + icon label; labels = ticker + caption + value; `tile` =
	 *   just the ticker tile with NO text — used by a DECOMPOSED readout whose
	 *   caption/value live in sibling `text` parts; `text` = a single line), so
	 *   the author sees roughly the real HUD instead of a generic placeholder box.
	 * - `art`: a real rig/sprite the editor draws in the anchor's place (e.g. the
	 *   animated `Background`, which is full-bleed + crossfades in-game and so has
	 *   to stay a coded `bind`). Lets "see the game composed" work without the
	 *   editor running game code. `fit` controls how the art is sized to the scene
	 *   frame: `'cover'` fills the frame (may crop — the full-bleed background),
	 *   `'contain'` scales to fit INSIDE the frame keeping aspect, centred (the
	 *   centred overlays), absent = natural size at the node transform.
	 */
	preview?: {
		w?: number;
		h?: number;
		style?: 'button' | 'label' | 'text' | 'tile';
		/**
		 * Editor-only: for a `style: 'text'` (or `'label'`) chip, the resolved
		 * component-param key whose value the chip displays — so a decomposed
		 * readout's Caption part shows its `label` ("BALANCE") and the Value part
		 * shows its numeric `value`, instead of the bare part name. Resolved against
		 * the open component's params (the canvas / text overlay look it up); absent
		 * ⇒ the chip falls back to the node label. The game ignores it.
		 */
		textParam?: string;
		art?: {
			kind: 'spine' | 'sprite';
			assetKey: string;
			region?: string;
			fit?: CoverFit;
		};
	};
	/**
	 * Parametric binding (§13.2 "param threading"). Maps a node FIELD PATH (e.g.
	 * `'text'`, `'style.fill'`, `'style.fontFamily'`, `'style.fontSize'`) to a
	 * {@link ComponentParam} key. Resolved only when the node renders inside a
	 * `componentInstance` expansion that provides params (via the param context);
	 * the bound field then reads its value from the resolved param instead of the
	 * node's own static value. Absent ⇒ no effect (a top-level scene node, or a
	 * node with no bindings, renders exactly as today — parity).
	 */
	paramBindings?: Record<string, string>;
	/**
	 * VALUE bindings (Hold and Win Phase 12b, `docs/design/hold-and-win.md` §8): numbers that drive
	 * this node — a transform offset, a visibility threshold, a fill reveal, a clip frame, a rig
	 * animation scrub or a rig bone. Each reads one number (an engine value source, which may name
	 * the owning instance's params as `{key}` placeholders, or a component param), maps it through
	 * its own range, and applies it on top of the authored node, so the authored pose stays the rest
	 * pose. Mapping and folding live in `valueBindings.ts`; the runtime applies them in
	 * `<LayoutNodeView>`. Absent ⇒ the node renders exactly as authored (parity).
	 */
	valueBindings?: ValueBinding[];
	/**
	 * Per-node press route inside a `componentInstance` (the two-button dialog primitive). When set,
	 * this node becomes an interactive hit surface whose press calls the owning instance's action of
	 * the SAME name — the instance's `actions` prop / injected binding (e.g. a confirm-dialog's
	 * `confirm`/`cancel` buttons each name their action here). Routed via the component-press context
	 * `<ComponentInstance>` provides, so it works ONLY inside a component expansion; a top-level scene
	 * node (no provider) or an instance with no matching action ⇒ inert (parity — byte-identical to
	 * today). The generalisation of the whole-instance `onSelect` press to N named press regions.
	 */
	pressAction?: string;
	/**
	 * Reveal gate (Invisible Flow — intro-complete sequencing). When set, this node starts HIDDEN
	 * and becomes visible only once the named component-scoped signal has FIRED for this instance —
	 * so a "free spin amount" text or a tap prompt appears only AFTER a sibling rig's one-shot
	 * completes (its {@link RigCue.completeSignal}). The signal may also be a declared component
	 * signal (e.g. `enter`, `win`). Re-arms on each fresh mount (re-hides on the next free-spin
	 * entry). Only meaningful inside a `componentInstance` expansion (which provides the fired-signal
	 * context); a top-level scene node has no provider ⇒ always visible. Absent ⇒ always visible
	 * (parity — byte-identical to today).
	 */
	hiddenUntilSignal?: string;
	/**
	 * RIDE A SIBLING RIG'S SLOT: the
	 * name of a slot on the first `spine` node among this node's siblings. The node then renders
	 * INSIDE that rig, in the slot's own object — the container the rig drives every frame from the
	 * slot's bone (position, rotation, scale) and colour (alpha), shown only while the slot has an
	 * attachment — with the node's own transform composed on top, exactly as the coded win count
	 * rides `slot_win_count` through `<RigSlot>`. Only inside a `componentInstance` expansion, and
	 * only when a sibling rig exists; otherwise the node renders where it is authored (parity). While
	 * the host rig is absent (hidden, or unmounted between wins) the rider renders nowhere, as the
	 * coded `<RigSlot>` child did. May be param-bound (`paramBindings.rigSlot`) so one def follows a
	 * per-instance slot name.
	 */
	rigSlot?: string;
	/**
	 * LISTENERS (Rive plan §5, Phase 6): pointer events on this node that act on the owning
	 * component instance — fire a trigger input, set or toggle a bool input, set a number input,
	 * or raise one of the def's {@link ComponentDef.events}. Only inside a `componentInstance`
	 * expansion (the instance provides the context); a top-level scene node is inert. A node
	 * with listeners becomes a hit surface; one without them is untouched (parity).
	 */
	on?: NodeListener[];
	/**
	 * ELEMENT FX (`docs/design/element-fx.md`): effects that play ON this node — a shake, a 3D
	 * flip, a wave, a glow, a crumble… Each entry loops while the node is shown, plays when it
	 * appears, or plays on a cue (a Flow `fireCue`, a component signal). The catalog and the entry
	 * reader live in `constants-shared/elementFx`. The node then renders inside one extra container
	 * the effects play on; a node with none renders exactly as before (parity).
	 */
	elementFx?: ElementFxEntry[];
}

/**
 * The pointer events a {@link NodeListener} answers, as a VALUE (the normalizer imports it). The
 * last five are game-families §3.2 (P10.4): `move` while the pointer moves over the node, a drag
 * (`dragStart` once a press on the node has moved, `drag` on every move after it, anywhere, and
 * `dragEnd` on its release, anywhere) and a `swipe` on the release of a press that travelled
 * (`componentPointer.ts`).
 */
export const NODE_LISTENER_EVENTS = [
	'down',
	'up',
	'enter',
	'leave',
	'click',
	'move',
	'dragStart',
	'drag',
	'dragEnd',
	'swipe',
] as const;
export type NodeListenerEvent = (typeof NODE_LISTENER_EVENTS)[number];

/** The directions a `swipe` listener can ask for, as a VALUE. */
export const SWIPE_DIRECTIONS = ['left', 'right', 'up', 'down'] as const;
export type SwipeDirection = (typeof SWIPE_DIRECTIONS)[number];

/** A `swipe` listener's filter: the dominant `direction` (absent ⇒ any) and the `threshold`, the
 *  press-to-release distance in the instance's pixels (absent ⇒ {@link DEFAULT_SWIPE_THRESHOLD}). */
export interface SwipeFilter {
	direction?: SwipeDirection;
	threshold?: number;
}
export const DEFAULT_SWIPE_THRESHOLD = 40;

/** Every {@link ListenerAction.kind}, as a VALUE. Open: a later phase adds kinds here. */
export const LISTENER_ACTION_KINDS = ['fire', 'set', 'toggle', 'raise', 'align', 'track'] as const;
export type ListenerActionKind = (typeof LISTENER_ACTION_KINDS)[number];

/** The pointer readings a payload field can take, as a VALUE: the pointer in the instance's space,
 *  and how far it is from where the press began (0 with no press). */
export const POINTER_PAYLOAD_FIELDS = ['x', 'y', 'dx', 'dy'] as const;
export type PointerPayloadField = (typeof POINTER_PAYLOAD_FIELDS)[number];

/**
 * One value of a raised event's payload: a number, a bool, the current value of a bool or number
 * input, a LOCALIZATION KEY (plan §8), or a reading of the POINTER that ran the listener (a number;
 * a raise no pointer ran leaves it empty). The stack is source-as-key, so a key is its source text;
 * the harvest collects every `{ key }` a def raises, so none bypasses localization. A bare string
 * is not a value.
 */
export type EventPayloadValue =
	number | boolean | { input: string } | { key: string } | { pointer: PointerPayloadField };

/**
 * The `ParamDecl` types an event's payload field may have — a value is a number, a bool or a
 * localization key — as a VALUE (the normalizer and validation import it).
 */
export const EVENT_PAYLOAD_TYPES = ['int', 'float', 'ms', 'bool', 'string'] as const;
export type EventPayloadType = (typeof EVENT_PAYLOAD_TYPES)[number];

/** Raise one of the def's {@link ComponentDef.events}; `payload` fills its declared fields. */
export interface RaiseEventAction {
	kind: 'raise';
	event: string;
	payload?: Record<string, EventPayloadValue>;
}

/**
 * ALIGN TARGET (Rive's "follow the pointer", game-families §3.2): place node `target` of the def on
 * the pointer, in its parent's space. `preserveOffset` keeps the distance it had from the pointer
 * when the press began (else its position IS the pointer); `axis` moves it along one axis only.
 */
export interface AlignTargetAction {
	kind: 'align';
	target: string;
	preserveOffset?: true;
	axis?: 'x' | 'y';
}

/**
 * Set a number input from a reading of the POINTER: `from` … `to` pixels give 0 … 1, and it stops
 * there. A distance (`dx`, `dy`) goes on to −1 the other way. So a drag scrubs whatever that input
 * drives.
 */
export interface TrackPointerAction {
	kind: 'track';
	input: string;
	pointer: PointerPayloadField;
	from: number;
	to: number;
}

/**
 * What a listener does, discriminated by `kind` so new kinds only add: `fire` a trigger input,
 * `set` a bool or number input to `value`, `toggle` a bool input, `raise` an event, `align` a node
 * to the pointer, `track` the pointer with a number input.
 */
export type ListenerAction =
	| { kind: 'fire'; input: string }
	| { kind: 'set'; input: string; value: boolean | number }
	| { kind: 'toggle'; input: string }
	| RaiseEventAction
	| AlignTargetAction
	| TrackPointerAction;

export interface NodeListener {
	/** Unique within the node; the editor selects and the keep-unknown save grafts by it. */
	id: string;
	event: NodeListenerEvent;
	action: ListenerAction;
	/** A `swipe` listener's filter; read only on `event: 'swipe'`. */
	swipe?: SwipeFilter;
}

/** A state's on-enter action. Its `id` (unique within the state) is what the editor selects and
 *  the keep-unknown save grafts on. */
export type SmEnterAction = RaiseEventAction & { id: string };

/** A timeline cue `event:<id>` on a component timeline raises event `<id>` (plan §6.1). */
export const EVENT_CUE_PREFIX = 'event:';

/**
 * What a {@link ValueBinding} drives. The transform targets are RELATIVE to the authored node, so a
 * per-ratio override still places it: `x`/`y` add pixels, `rotation` adds degrees (clockwise),
 * `scale`/`scaleX`/`scaleY` and `alpha` multiply. `visible` shows the node while the value passes
 * its threshold. `fill` reveals a sprite, flipbook or rect from one edge (0 = hidden, 1 = whole).
 * `frame` holds a flipbook on one frame. `animTime` holds a rig animation at a point (0 = first
 * frame, 1 = last), over whatever the rig is playing, firing none of its events. `bone` offsets one
 * bone of a rig on top of whatever it is playing. `fxParam` sets one exposed parameter of a placed
 * effect (Invisible FX Step 2, `fxNodeParams.ts`): absolute, not relative to anything. `width` sets
 * a rect's width in px, absolute too, its corners kept round (a level bar that grows as a coded one).
 */
export const VALUE_BINDING_TARGETS = [
	'x',
	'y',
	'scale',
	'scaleX',
	'scaleY',
	'rotation',
	'alpha',
	'visible',
	'fill',
	'frame',
	'animTime',
	'bone',
	'fxParam',
	'width',
] as const;
export type ValueBindingTarget = (typeof VALUE_BINDING_TARGETS)[number];

/** The curve a mapping follows between its two ends — `valueBindings.ts` `easeValue`. */
export const VALUE_BINDING_EASES = [
	'linear',
	'easeIn',
	'easeOut',
	'easeInOut',
	'backOut',
	'steps',
] as const;
export type ValueBindingEase = (typeof VALUE_BINDING_EASES)[number];

/** The edge a `fill` reveal grows FROM: `up` fills from the bottom, like a pot. */
export type ValueBindingFillDirection = 'right' | 'left' | 'up' | 'down';

/** The bone channel a `bone` binding offsets. `x`/`y` add, `rotation` adds degrees, scales multiply. */
export type ValueBindingBoneProperty = 'x' | 'y' | 'rotation' | 'scale' | 'scaleX' | 'scaleY';

/**
 * One number driving one property of a node (Phase 12b). Where the number comes from:
 * - `input` — a number or bool input of the owning component's state machine, live: what a listener
 *   sets, a drag tracks or Flow writes.
 * - `param` — a key of the owning component instance's params (an author number, or the `value` a
 *   `source` param feeds). Only inside a component.
 * - `source` — an engine value source (`registerComponentValues`). `{key}` placeholders read the
 *   owning instance's params, so one Pot def reads `meter.{meter}.level` and each placed pot reads
 *   its own meter. A placeholder that resolves to nothing leaves the binding inert.
 *
 * `input` wins, then `param`. `of` divides the value first (normalise — `meter.{meter}.max`); it
 * resolves as a param when the instance has one by that key, else as a source.
 *
 * The number is then mapped `inMin..inMax → outMin..outMax` along `ease` (clamped unless
 * `clamp: false`), and glides there over `smooth` seconds instead of snapping. Every field but
 * `target` and one of `input`/`param`/`source` is optional; `valueBindings.ts` owns the defaults.
 */
export interface ValueBinding {
	target: ValueBindingTarget;
	input?: string;
	param?: string;
	source?: string;
	of?: string;
	inMin?: number;
	inMax?: number;
	outMin?: number;
	outMax?: number;
	/** Absent ⇒ clamped to the input range. */
	clamp?: boolean;
	/** Absent ⇒ linear. */
	ease?: ValueBindingEase;
	/** Seconds the output takes to reach a new value. Absent / 0 ⇒ snaps. Ignored by `visible` and
	 *  a bool `fxParam`. */
	smooth?: number;
	/** `visible` (and a bool `fxParam`): shown / on while the (normalised) value is ≥ this. Absent ⇒
	 *  1 (a true / full source). */
	threshold?: number;
	/** `visible` (and a bool `fxParam`): invert — shown / on while the value is BELOW the threshold. */
	below?: boolean;
	/** `fill`: the edge the reveal grows from. Absent ⇒ `right` (a bar filling left to right). */
	direction?: ValueBindingFillDirection;
	/** `animTime`: the animation scrubbed. */
	animation?: string;
	/** `bone`: the bone's name. */
	bone?: string;
	/** `bone`: the channel offset. Absent ⇒ `scale`. */
	boneProperty?: ValueBindingBoneProperty;
	/**
	 * `fxParam`: the id of the placed effect's exposed parameter (`EffectDoc.params`). A number
	 * parameter takes the mapped output (the out range defaults to the parameter's own `min..max`);
	 * a bool one is on while the value passes `threshold` / `below`, as `visible` is. An id the
	 * effect does not declare as a number or bool parameter leaves the binding inert.
	 */
	fxParam?: string;
}

export interface ContainerNode extends BaseNode {
	kind: 'container';
	children: LayoutNode[];
	/**
	 * Optional box size for an editor-visible anchor (e.g. a `mount` slot's
	 * placeholder you positioned on the canvas). `resolveTransform` surfaces it so
	 * the editor draws + resizes a real box. A PLAIN container ignores it in-game;
	 * a `bind` container forwards it to the mounted component via `transform`
	 * (which "SHOULD read transform.width/height" — see LayoutNodeView), so sizing
	 * the box sizes the component for any game that consumes the anchor.
	 */
	width?: number;
	height?: number;
	/**
	 * A GENERATED field (`docs/design/salmons-levels.md` §2 c): the children are what the online
	 * generator `generator` (`engine-mechanics` `ONLINE_GENERATORS`) makes from `seed`, drawn as the
	 * device draws a room's field. `/editor` previews another seed by regenerating them and never
	 * edits them by hand; a room plays its own seed in place of this node.
	 */
	generated?: { generator: string; seed: number };
}

export interface SpriteNode extends BaseNode {
	kind: 'sprite';
	/**
	 * The asset the game loads. Without `region` this IS the texture key looked
	 * up in `loadedAssets` (a standalone `type: 'sprite'` texture). With `region`
	 * set it instead names the atlas/spritesheet (`type: 'sprites'`) the game must
	 * load so the frame is present at runtime — the render lookup then happens by
	 * `region`, not `assetKey`.
	 */
	assetKey: string;
	/**
	 * A single packed frame WITHIN the `assetKey` atlas/spritesheet. When set, the
	 * engine renders that frame: pixi-svelte's `sprites` loader flattens an atlas
	 * into `loadedAssets` keyed by frame name, so the frame texture is resolved by
	 * `<Sprite key={region}>` (same path `apps/lines` uses for `frame_bg.png`).
	 * When absent, behaviour is unchanged — `assetKey` is a standalone texture.
	 */
	region?: string;
	width?: number;
	height?: number;
	/**
	 * With `width`/`height` set, the drawn frame keeps ITS OWN ratio: it is fitted inside that box
	 * (contain) instead of stretched to it. Matters when the frame is picked per instance through
	 * a bound `region` param — art of another shape stays undistorted. A frame of the box's own
	 * ratio draws exactly as before. Absent ⇒ stretch (parity).
	 */
	keepAspect?: boolean;
	/**
	 * Which axes of `width × height` the art fills (`spriteBoxFit.ts`): `'width'` / `'height'` fill
	 * that axis and keep the art's ratio on the other, `'none'` draws the art at its natural size
	 * (× `scale`) whatever the box. `keepAspect` applies only while both axes fill. Absent ⇒ both
	 * axes stretch to the box (parity).
	 */
	boxFit?: SpriteBoxFit;
	/**
	 * Draw the frame as a 9-slice: its corners keep their art size and its edges and centre
	 * `stretch` or `tile` to fill `width × height`. The insets are the ART's (the region's slice,
	 * shipped as the frame's `borders`), not this node's — see `nineSlice.ts`. Absent ⇒ a plain
	 * sprite (parity); a frame with no insets then stretches whole.
	 */
	slice?: SliceMode;
	tint?: number;
}

export interface RigCue {
	/** A ComponentSignal key declared on the owning component (e.g. 'win','bigWin'). */
	signal: string;
	/** Animation name on this rig to play when the signal fires. */
	animation: string;
	loop?: boolean;
	/**
	 * Author-named component-scoped signal FIRED when this cue's one-shot animation COMPLETES —
	 * the moment a non-looping cue (e.g. `enter → intro`) finishes and hands off to the resting
	 * loop. Sibling nodes can gate on it via {@link BaseNode.hiddenUntilSignal} (reveal the free-spin
	 * amount + a tap prompt only AFTER the intro plays), and a tap surface can arm on it
	 * (`tapArmAfterSignal`). Purely a NOTIFIER — it plays no animation itself. Absent ⇒ nothing is
	 * fired on completion (parity). Ignored for a looping cue (a loop has no single completion).
	 */
	completeSignal?: string;
}

/** One state's playback: the animation to play (+ whether it loops while held). */
export interface RigStateAnimation {
	/** Animation name on this rig. Empty/absent ⇒ that state is unmapped (the
	 * cascade falls back to a neighbour, ultimately `defaultAnimation`). */
	animation: string;
	loop?: boolean;
	/** Play the clip once, from its first frame, every time the state is entered, and finish
	 * it even when the state ends first — a press is over in about 100 ms, so a pressed clip
	 * would otherwise be cut a few frames in by the spinning state. Never loops. Absent ⇒ the
	 * clip plays only while its state lasts (parity). */
	playToEnd?: boolean;
}

/** Button-INTERACTION-state → rig animation map (the state-driven analogue of the
 * `image*` state cascade). Each entry is optional; an unmapped state cascades to a
 * neighbour exactly like the state-image cascade (pressed→hover→selected→resting),
 * where the resting animation is the node's `defaultAnimation`. */
export interface ButtonStateAnimations {
	hover?: RigStateAnimation;
	pressed?: RigStateAnimation;
	selected?: RigStateAnimation;
	disabled?: RigStateAnimation;
	spinning?: RigStateAnimation;
	spinningHover?: RigStateAnimation;
	spinningPressed?: RigStateAnimation;
}

export interface RigNode extends BaseNode {
	kind: 'spine';
	assetKey: string;
	width?: number;
	height?: number;
	defaultAnimation?: string;
	loop?: boolean;
	skin?: string;
	/** Signal-driven playback cues (design §8.5, narrowed to rig-only). When the
	 * named component `signal` fires, this rig plays `animation` on track 0. The
	 * simplest behavior tier — no timeline/tween. Works BOTH inside a `componentInstance`
	 * (the instance owns the bus and can also carry a cue's `completeSignal`) and on a
	 * rig placed directly in a scene (`LayoutNodeView` subscribes the node's own cues).
	 * The signal resolves against the game's `registerComponentSignals` registry first,
	 * then the open bus — so a name the game never registered still fires when a Flow
	 * `fireCue` node broadcasts it. A signal nothing ever fires ⇒ `defaultAnimation`
	 * (parity). */
	cues?: RigCue[];
	/** Button-state-driven playback: when this rig is inside an INTERACTIVE button
	 * component, the engine resolves the current interaction state (hover / press /
	 * selected / disabled / spinning) and plays the mapped animation, cascading like
	 * the state-image cascade and returning to `defaultAnimation` when no state is
	 * active. Lets a button BE a rig whose animation is driven purely by its state
	 * (the interaction analogue of `imageHover`/`imagePressed`/…). Only active when the
	 * rig's `componentInstance` owns the press (an `action` feed, no coded bind part);
	 * a scene-level rig ignores it (parity). */
	stateAnimations?: ButtonStateAnimations;
	/**
	 * Reveal-symbol rider — ride the chosen "reveal" symbol (`stateGame.specialSymbol`) on
	 * one of THIS rig's OWN bones, WITHOUT spawning a second rig or a bound component. When
	 * set to a bone name AND the game registered a `revealSymbolRider` bound component,
	 * `<LayoutNodeView>` mounts that rider on the named bone via `<RigBoneAttach>` (the same
	 * bone-hosting mechanism {@link EffectNode.hostSpineId} uses for effects), so the special
	 * symbol banks/scales with the rig's animation. Lets an author place e.g. `R_Cage_Freespin`
	 * as a normal rig node and show the book symbol on its `Socket` bone — the on-node
	 * alternative to the rig-spawning `freeSpinIntroSymbolReveal` component. Absent ⇒ no rider
	 * mounts, byte-identical to today (parity). */
	revealSymbolBone?: string;
	/** Symbol state-machine state the rider renders in (e.g. `'bookIdle'`). Typed as string —
	 * the concrete `SymbolState` set is game-side. Absent ⇒ the rider's `'bookIdle'` default. */
	revealSymbolState?: string;
	/** Uniform scale of the ridden symbol, applied on the rider's own container. Absent ⇒ 1. */
	revealSymbolScale?: number;
	/** Pixel offset added to the bone position (rig-local space), forwarded to
	 * `<RigBoneAttach offset>`. Absent ⇒ 0. */
	revealSymbolOffsetX?: number;
	revealSymbolOffsetY?: number;
	/** Rotate the ridden symbol with the bone's world rotation (`<RigBoneAttach followRotation>`).
	 * Absent ⇒ true. */
	revealSymbolFollowRotation?: boolean;
	/** Scale the ridden symbol with the bone's world scale (`<RigBoneAttach followScale>`).
	 * Absent ⇒ true. */
	revealSymbolFollowScale?: boolean;
}

/**
 * Text styling — a typed subset of `PIXI.TextStyle` (pixi-svelte's `<Text>`
 * forwards `style` straight to `new PIXI.Text({ style })`, so every field here
 * maps 1:1 onto a real Pixi text option). Covers what a game label/heading/
 * count-up actually needs: multi-line **wrapping** + alignment, line/letter
 * spacing, an outline `stroke`, and a `dropShadow` (win amounts almost always
 * want one). All optional + additive — an existing `{ fontFamily, fontSize,
 * fontWeight, fill }` doc stays valid.
 *
 * Font note: `fontFamily` only renders correctly if the *game* has loaded that
 * web font (WebFontLoader) before first paint — otherwise Pixi silently falls
 * back to a system font and the metrics shift. The editor records the family;
 * keeping the game's loaded fonts in sync is the asset-registration concern (see
 * `docs/design/invisible-editor.md` — asset/font validation).
 */
export interface TextStyle {
	fontFamily?: string;
	fontSize?: number;
	/** `'normal' | 'bold' | '100'..'900'` — Pixi accepts the CSS weight strings. */
	fontWeight?: string;
	fontStyle?: 'normal' | 'italic' | 'oblique';
	fill?: number;
	align?: 'left' | 'center' | 'right' | 'justify';
	/**
	 * Vertical placement of the text block WITHIN a text box (a {@link TextNode} with an
	 * explicit `width`/`height`). Ignored for a box-less text node (nothing to align in).
	 * Absent ⇒ `'top'` (the block sits at the box top edge).
	 */
	verticalAlign?: 'top' | 'middle' | 'bottom';
	/** Enable multi-line wrapping. Requires `wordWrapWidth` to bound the lines. */
	wordWrap?: boolean;
	/** Wrap width in the text node's local (pre-scale) pixels. */
	wordWrapWidth?: number;
	/** Break inside words when a single word exceeds `wordWrapWidth` (CJK/URLs). */
	breakWords?: boolean;
	lineHeight?: number;
	letterSpacing?: number;
	/** How the words between `<a>` and `</a>` in the text differ from the rest: "<a>EPIC</a> PACK".
	 *  Absent ⇒ the marks are drawn as they are written. */
	accent?: { fill?: number; fontWeight?: string };
	/** Outline. Pixi 8 takes a fill+width object. */
	stroke?: { color: number; width: number };
	dropShadow?: {
		color?: number;
		alpha?: number;
		blur?: number;
		/** Shadow direction in radians. */
		angle?: number;
		distance?: number;
	};
}

export interface TextNode extends BaseNode {
	kind: 'text';
	/** May be a localization key — engine layer resolves before render. */
	text: string;
	style?: TextStyle;
	/**
	 * Optional TEXT BOX. When `width` (and optionally `height`) is set, the node becomes a
	 * fixed-area box: the glyphs lay out INSIDE it (horizontally via `style.align` across
	 * `width`, vertically via `style.verticalAlign` across `height`) and the editor's resize
	 * handles change THIS box — never `scale` — so a bitmap/web font is never stretched or
	 * pixelated. Both editor + runtime read them off the resolved transform (`resolveTransform`
	 * surfaces them, so they take per-layoutType overrides like a sprite/rect). Absent on both
	 * axes ⇒ auto-size: the box hugs the rendered text (legacy behaviour — parity).
	 * Local (pre-scale) pixels.
	 */
	width?: number;
	height?: number;
	/**
	 * Shrink the font so the text fits the box when it would otherwise overflow — never grows it
	 * past `style.fontSize`. Needs a `width`; `height` is optional (a width-only box fits a
	 * too-long single line, the localization case: a translated string is longer than the one the
	 * layout was drawn for). Absent ⇒ off (text may overflow the box; the box just positions it).
	 */
	autoFit?: boolean;
	/**
	 * Inset (local, pre-scale px) between the box edges and the text, applied on ALL sides.
	 * The content area the text wraps/aligns/auto-fits into is `width - 2·padding` wide and
	 * `height - 2·padding` tall. Only meaningful with an explicit box. Absent ⇒ 0.
	 */
	padding?: number;
	/**
	 * Other strings a timeline's `switchKey` text track may switch this node to (Rive plan §8) —
	 * localization keys or source text, harvested like `text`. A timeline names one of these (or
	 * `text` itself) and never carries text of its own. Absent ⇒ the node only ever shows `text`.
	 */
	switchKeys?: string[];
}

/**
 * A solid filled rectangle — the basic fill primitive (full-screen dims, panels,
 * colour blocks). `width`/`height` are its size in local space (resize with the editor
 * handles); `color` is the fill (hex int, default white); opacity is the standard
 * {@link BaseNode} `alpha`. No asset — it ships in the doc and renders as a flat fill.
 */
export interface RectNode extends BaseNode {
	kind: 'rect';
	width: number;
	height: number;
	/** Fill colour (hex int). Absent ⇒ white (`0xffffff`). */
	color?: number;
	/** Corner radius (local px) — the coded HUD tile's rounded rect. Absent ⇒ square (parity). */
	borderRadius?: number;
	/** Border stroke width (local px), drawn on the same shape. Absent ⇒ no border (parity). */
	borderWidth?: number;
	/** Border colour (hex int). Absent ⇒ black. */
	borderColor?: number;
	/** The fill's own opacity, 0..1, the border staying solid (a coded plate's `backgroundAlpha`).
	 *  Absent ⇒ 1 (parity). The node's `alpha` fades the whole rect, border included. */
	fillAlpha?: number;
	/**
	 * Draw another shape in the same box, with the same fill and border. `wedge`: a slice of the
	 * circle filling the box (radius half its width), centred on straight up — one of
	 * {@link slices} equal slices, a wheel segment. `triangle`: pointing down, its base along the
	 * top edge and its tip at the bottom middle. Absent ⇒ the rectangle (parity); `borderRadius`
	 * applies to the rectangle only.
	 */
	shape?: RectShape;
	/** `wedge` only: how many equal slices make the whole circle. Absent or below 1 ⇒ 1, the disc. */
	slices?: number;
}

/** The shapes a rect node can draw besides the rectangle ({@link RectNode.shape}). */
export type RectShape = 'wedge' | 'triangle';

/** {@link RectShape}, as a runtime list. */
export const RECT_SHAPES = ['wedge', 'triangle'] as const satisfies readonly RectShape[];

/**
 * A placement that references a {@link ComponentDef} (the prefab tier — see
 * `docs/design/invisible-editor.md` §8.2). The editor's component picker drops
 * one; the Properties panel edits its `params` + per-layoutType transform. The
 * resolved `ComponentDef.root` mounts at this node's transform.
 */
export interface ComponentInstanceNode extends BaseNode {
	kind: 'componentInstance';
	componentId: string;
	/**
	 * @deprecated Ignored: every placement draws the latest def (§8.9, owner decision 2026-12-03).
	 * Older saved docs carry it; the editor strips it on load so the next save drops it.
	 */
	componentVersion?: number;
	/** Author-set overrides for the component's {@link ComponentParam}s. */
	params?: Record<string, unknown>;
	/**
	 * Per-instance overrides for a rig node's button {@link ButtonStateAnimations}
	 * (its "Plays on button state" map), keyed by the rig node's `id` inside the
	 * resolved {@link ComponentDef.root}. Each entry overlays the def's per-state
	 * animation for THIS placement only — an absent state inherits the def — so two
	 * placements of one button can play different state animations (the rig
	 * analogue of overriding `imageHover`/`imagePressed`/… per instance). Merged at
	 * runtime by `mergeButtonStateAnimations`; absent ⇒ the def map is used verbatim
	 * (parity). */
	stateAnimationOverrides?: Record<string, ButtonStateAnimations>;
	/**
	 * Per-instance overrides for a rig node's RESTING look — its
	 * {@link RigNode.defaultAnimation} / {@link RigNode.loop} /
	 * {@link RigNode.skin} — keyed by the rig node's `id` in the resolved
	 * {@link ComponentDef.root} (the at-rest sibling of {@link stateAnimationOverrides}).
	 * Any field absent ⇒ inherit the def rig node's value, so two placements of one
	 * component can show a different resting pose. Provided to `<LayoutNodeView>` via
	 * `componentRigRestContext`; absent ⇒ the def values are used verbatim (parity). */
	spineRestOverrides?: Record<string, RigRestOverride>;
	/**
	 * Per-instance rebinding of WHICH engine signal drives a rig node's
	 * {@link RigCue}s — keyed by the rig node's `id` in the resolved
	 * {@link ComponentDef.root} (the signal-feed sibling of {@link spineRestOverrides}).
	 * The inner map remaps a cue's ORIGINAL {@link RigCue.signal} → the replacement
	 * engine-signal key, so two placements of one component can react to different
	 * signals (e.g. one cue driven by `win`, another copy by `bigWin`) without forking
	 * the def. Keyed by original signal (not cue index) so a rig carrying several
	 * cues remaps cleanly. A cue not listed (or no entry for the node) ⇒ its def signal
	 * is used verbatim, so an absent map is byte-identical to today (parity). Applied
	 * when `<ComponentInstance>` builds its cue → `SignalSource` subscriptions. */
	cueSignalOverrides?: Record<string, Record<string, string>>;
}

/** Per-instance overrides for a rig node's resting look (see
 * {@link ComponentInstanceNode.spineRestOverrides}). Any field absent ⇒ inherit
 * the def rig node's corresponding value. */
export interface RigRestOverride {
	defaultAnimation?: string;
	loop?: boolean;
	skin?: string;
}

/**
 * Parametric reel/board grid — the "configurable grid primitive" of route B
 * (see `docs/design/invisible-editor.md` §8.7). Exposes the board's existing
 * layout parameters for visual editing: the editor draws a static placeholder
 * grid of `reels × rows` cells of `cellSize` px so the author can position the
 * board and dial its shape, standing in for the (coded) dynamic symbols.
 *
 * v1 is EDITOR-ONLY: the engine renders nothing for this kind (the real board
 * still draws from the game's coded `Board.svelte`), so a doc carrying a
 * `reelGrid` node is parity-safe in-game. A later phase makes the runtime board
 * read these params. The fields mirror the game's board constants 1:1 —
 * `reels`/`rows` = `BOARD_DIMENSIONS.x`/`.y`, `cellSize` = `SYMBOL_SIZE`,
 * `reelPadding` = `REEL_PADDING`.
 */
export interface ReelGridNode extends BaseNode {
	kind: 'reelGrid';
	/** Number of reels (columns) — the game's `BOARD_DIMENSIONS.x`. */
	reels: number;
	/** Number of visible rows — the game's `BOARD_DIMENSIONS.y`. */
	rows: number;
	/** Square cell pitch in px — the game's `SYMBOL_SIZE`. */
	cellSize: number;
	/**
	 * Per-axis cell size in px for NON-SQUARE cells. Absent ⇒ falls back to the
	 * square {@link cellSize} on that axis (so an unset pair = today's square
	 * grid, parity-safe). When set, the cell is drawn/positioned `cellWidth ×
	 * cellHeight` instead of `cellSize × cellSize`.
	 */
	cellWidth?: number;
	cellHeight?: number;
	/**
	 * Cell SPACING (gaps) in px — the empty pitch ADDED between adjacent cells
	 * (column pitch = `cellWidth + gapX`, row pitch = `cellHeight + gapY`).
	 * Absent ⇒ 0 = cells sit flush (today's behaviour). This is distinct from
	 * {@link reelPadding}/{@link rowPadding}, which inset the whole grid; gaps
	 * change the distance BETWEEN cells.
	 */
	gapX?: number;
	gapY?: number;
	/**
	 * Reel LEAD (horizontal) — where the FIRST column's centre is seated from the
	 * grid's left edge, in cell-size units (the `getSymbolX` `cellSize * (reelIndex +
	 * reelPadding)` lead term). `0.5` = symmetric (the reel cluster sits centred on
	 * the grid's position); the engine's coded baseline is `0.53`. This ONLY seats the
	 * reel cluster — it no longer doubles as a whole-board offset (that is now
	 * {@link boardNudgeX}) nor a per-cell art seat (that is now {@link symbolAlignX}),
	 * so changing it never moves the alignment and vice-versa. Absent = 0.5.
	 */
	reelPadding?: number;
	/**
	 * Row LEAD (vertical) — the analog of {@link reelPadding}: where the FIRST row's
	 * centre is seated from the grid's top edge, in cell-size units. `0.5` = symmetric.
	 * Absent = 0.5.
	 */
	rowPadding?: number;
	/**
	 * Per-cell SEAT ALIGNMENT — where a symbol's art sits WITHIN its own cell on each
	 * axis (`0` = top/left edge, `0.5` = centred, `1` = bottom/right edge). Fully
	 * independent of the lead ({@link reelPadding}/{@link rowPadding}), which seats the
	 * whole cluster: moving alignment never moves the cluster and vice-versa. Absent =
	 * 0.5 (centred = today's behaviour).
	 */
	symbolAlignX?: number;
	symbolAlignY?: number;
	/**
	 * Board NUDGE — a fine px offset of the WHOLE board (cells + mask + symbols move
	 * together), added on top of the node's transform position. Use it to align the
	 * live reels to fixed frame art. In the SAME units as the node's `transform.x`/`y`.
	 * Absent = 0 (no shift). This replaces the old hidden "reelPadding − baseline"
	 * board offset, so padding and board position are no longer entangled.
	 */
	boardNudgeX?: number;
	boardNudgeY?: number;
	/**
	 * Board nudge in ROWS — a vertical whole-board offset in row pitches (cell height + gap, as each
	 * layout draws it), added to {@link boardNudgeY}. Unlike the px nudge it follows each layout's
	 * scale, so one value lifts the board by the same number of rows everywhere — how an expanding
	 * respin board's room is reserved (`reserveExpandingBoard`). Negative = up. Absent = 0.
	 */
	boardNudgeRows?: number;
	/**
	 * SYMBOL OVERFLOW — how far past the reel window a LANDED symbol's art may spill, in px
	 * (the same units as the cell size). The board is clipped to its window so a rolling strip
	 * cannot be seen above or below the reels; the cost is that art drawn larger than its cell —
	 * a tall creature, a symbol on a rock — is cut off at the window edge. This grows the CLIP
	 * only, never the lattice: no cell moves, no seat moves, the board keeps its size.
	 *
	 * IT APPLIES ONLY WHILE THE BOARD IS SETTLED (`boardOverflow` in `gameState.svelte.ts`). A
	 * spinning strip is exactly what the window exists to hide — its symbols are culled at the
	 * window edge, so a clip that reached past it would pop half a symbol into view every time
	 * one crossed the boundary. So the clip grows the moment the last reel stops and shrinks back
	 * the moment the next spin starts, which is what makes "only the pictures that landed" the
	 * literal behaviour rather than an approximation.
	 *
	 * Absent / 0 ⇒ the window is the board, byte-identical to before this existed — and that
	 * matters because `apps/lines` is the shared runtime bundle every online game runs.
	 *
	 * The X axis is the smaller knob in practice: the mask already over-extends horizontally by a
	 * whole cell on each side (see `BoardMask`), so side art has that much room before this is
	 * needed at all.
	 */
	overflowX?: number;
	overflowY?: number;
	/**
	 * Spin-FEEL tuning (animation, not layout): optional per-field overrides of the
	 * game's coded `SPIN_OPTIONS_*`, applied by the game's `spinOptions` getter.
	 * Absent / empty ⇒ the coded constants are used unchanged (parity).
	 */
	spin?: ReelSpinTuning;
	/**
	 * Free-spin anticipation overlay tuning (the per-reel rig "hold" effect):
	 * optional per-field overrides of the game's coded `ANTICIPATION` config.
	 * Absent / empty ⇒ the coded defaults are used unchanged (parity). The `*Ratio`
	 * fields are multiples of one cell; `*Animation`/`spineKey` are the rig asset
	 * + track names; `sound` is the loop sfx name.
	 */
	anticipation?: AnticipationProfile;
	/**
	 * PERSPECTIVE board mode (`docs/design/perspective-board-mode.md`): the same lattice laid out on
	 * a converging ground plane instead of on a flat rectangle. Absent — or present with no usable
	 * {@link ReelGridPerspective.farScale} — ⇒ the flat board, byte-identical to today. That is the
	 * whole contract of the feature, because `apps/lines` is the shared runtime bundle every online
	 * game runs, so a moved float here is a board that silently shifted on live games.
	 */
	perspective?: ReelGridPerspective;
	/**
	 * GROUND TILE art — the frame stamped once per cell, at the cell's SEAT and scaled by its row
	 * (`docs/design/perspective-board-mode.md` §"The tiles"). Drawing the tiles from the same lattice
	 * that seats the symbols is the whole point: a tile grid painted INTO the ground art has to be
	 * hand-matched to pixels and drifts out of alignment the first time a per-ratio override moves the
	 * board, whereas these re-fit per aspect ratio for free and can never desync from the seats.
	 *
	 * A SIBLING of {@link ReelGridNode.perspective}, not a field inside it, because a tiled ground
	 * plane is not a perspective-only idea — a flat board can want one too, and the design lists the
	 * tiles as their own phase precisely because they are an independent decision. Nesting them would
	 * also mean an authored tile renders nothing until a `farScale` is set beside it.
	 *
	 * Stored as a SCOPED FRAME REF (`<assetKey>::<frame>`) — the same shape a {@link SpriteNode}'s
	 * `region` and an image-kind param binding store — so it resolves through `parseScopedFrameRef`
	 * and travels the editor-art export chain as an ordinary sprite frame. A legacy BARE frame name
	 * still resolves (atlas-blind, exactly as a bare sprite region does). Absent / empty ⇒ no tile
	 * layer mounts AT ALL, which is byte-parity — and that matters because `apps/lines` is the shared
	 * runtime bundle every online game runs.
	 */
	tileRegion?: string;
}

/**
 * The two SHAPE knobs of perspective board mode (`docs/design/perspective-board-mode.md`
 * §"The model"). The lattice is not replaced — every existing knob (lead, gaps, non-square cells,
 * seat alignment, nudge) keeps meaning exactly what it means today and is merely CONTRACTED toward
 * the vanishing point by its row's scale.
 *
 * SHAPE ONLY. The board's BEHAVIOUR — whether a round rolls or swaps symbols in place, which swap
 * style, the per-column stagger — is NOT here. Those three lived on this block while the mode was
 * first built, and it was the wrong home: a `reelGrid` node is authored PER layoutType, so the
 * schema allowed a board that rolled in portrait and swapped in landscape, or that swept at two
 * different speeds depending on the phone. Whether and how a round swaps is one fact about the GAME,
 * so it is authored once, in the Invisible Game Config's `reelBehaviour` block (`game-config`).
 */
export interface ReelGridPerspective {
	/**
	 * The BACK row's scale relative to the front row — `0.6` = the furthest row draws at 60 %.
	 * Intended range `(0, 1]`. It drives BOTH the size shrink and the row-pitch compression, so the
	 * two can never drift apart, which is why the pitch is not a second knob.
	 *
	 * This field is the mode's ON switch: absent, non-finite, `<= 0` (which would collapse or mirror
	 * the board) or exactly `1` (the identity) all mean FLAT, and the engine then takes the flat
	 * code path rather than multiplying through by a 1. A value `> 1` is legal and inverts the
	 * depth (the back row draws LARGER) — unusual, but authored on purpose is authored on purpose.
	 */
	farScale?: number;
	/**
	 * The board-LOCAL x the columns converge toward — the vanishing point, in the same space
	 * `getSymbolX` returns. Absent ⇒ the lattice CENTRE (the midpoint of the first and last column
	 * seats), which is what makes a symmetric board converge symmetrically. Author it to match
	 * painted ground art whose vanishing point sits off-centre.
	 */
	vanishX?: number;
}

/**
 * Per-field overrides for one spin profile — mirrors the engine's
 * `SpinningReelSpinOptions` (all optional; an unset field falls back to the
 * game's coded value). Speeds are px/ms; `reelSpinDelay` is ms of stagger per
 * reel; the `reelPaddingMultiplier*` scale the spin LENGTH.
 */
export interface ReelSpinProfile {
	reelPreSpinSpeed?: number;
	reelSpinSpeed?: number;
	reelSpinSpeedBeforeBounce?: number;
	reelBounceBackSpeed?: number;
	reelBounceSizeMulti?: number;
	reelSpinDelay?: number;
	reelPaddingMultiplierNormal?: number;
	reelPaddingMultiplierAnticipated?: number;
	/** The first reel's spin length (× reel length), timed apart from the gap between stops. */
	reelPaddingMultiplierFirst?: number;
	/** ms from rest to full speed on the first lap. */
	reelSpinUpDuration?: number;
	/** 1 ⇒ a normal spin pulls back before it takes off; 0 ⇒ it ramps straight up. */
	reelWindUp?: number;
	/** ms a reel rolls at least; a turbo spin then lands every reel at once. */
	reelMinSpinDuration?: number;
	/** 1 ⇒ the reel runs past its seat by the bounce size and back over `reelBounceDuration` ms;
	 *  0 ⇒ it snaps past the seat and returns at `reelBounceBackSpeed`. */
	reelBounceOvershoot?: number;
	reelBounceDuration?: number;
}

/**
 * Spin tuning split by profile: `normal` overrides the coded `SPIN_OPTIONS_DEFAULT`
 * (also used by anticipated spins), `fast` overrides `SPIN_OPTIONS_FAST` (turbo).
 * `respinNormal` / `respinFast` tune only the Hold and Win respin cells, over the board's own
 * profile: a field left out there plays as the board's.
 */
export interface ReelSpinTuning {
	normal?: ReelSpinProfile;
	fast?: ReelSpinProfile;
	respinNormal?: ReelSpinProfile;
	respinFast?: ReelSpinProfile;
}

/** Which reels a spin profile tunes: the board's, or the Hold and Win respin cells'. */
export type ReelSpinBoard = 'reels' | 'respin';

/**
 * Per-field overrides for the free-spin anticipation overlay — mirrors a game's
 * coded `ANTICIPATION` config (all optional; an unset field falls back to the
 * coded value). The `*Ratio` fields are multiples of one cell; `spineKey` +
 * `*Animation` are the rig asset key and its track names; `sound` is the loop
 * sfx name.
 */
export interface AnticipationProfile {
	spineKey?: string;
	widthRatio?: number;
	heightRatio?: number;
	yOffsetRatio?: number;
	introAnimation?: string;
	loopAnimation?: string;
	outAnimation?: string;
	sound?: string;
}

/**
 * A placed Invisible FX particle effect (design `invisible-fx.md` §4.4 / `invisible-editor.md`).
 * References an authored `EffectDoc` by `effectId` (its file stem in `<client>/<project>/<id>.fx.json`,
 * the same id the `/api/editor/effects` picker lists). At runtime `LayoutNodeView` mounts an
 * `<EffectPlayer>` for the resolved doc INSIDE this node's transform `<Container>`, so the effect
 * plays at the placed position (the layer's own `placement.offset` composes on top). The effect doc
 * itself ships via the FX export chain (`bakedEffects()` → `registerEffects()`), so the node carries
 * only the id + placement — never the layers.
 *
 * v1 constraint: a scene-placed effect is for FREE-layer effects. A `bone`-placed layer needs a host
 * `<RigProvider>` a scene node doesn't provide (it falls back to origin+offset); bone effects are
 * mounted on their host rig via the game's `components/Effects.svelte` path instead.
 *
 * The editor can't run a WebGL emitter in its 2D canvas (same as `reelGrid`/`bind`), so it draws a
 * labelled placeholder chip; the game ALWAYS mounts the real `<EffectPlayer>`.
 *
 * The effect's exposed parameters (`EffectDoc.params`) take this placement's own value
 * ({@link EffectNode.params}, or the enclosing component's param a `params.<id>` binding names), and
 * are driven from the node on top of it (Invisible FX Step 2): an `fxParam` value binding, or an
 * `fx:<id>` channel a timeline keys on it (`fxNodeParams.ts`).
 */
export interface EffectNode extends BaseNode {
	kind: 'effect';
	/** The authored effect's id (file stem of its `.fx.json`), resolved via `registerEffects`. */
	effectId: string;
	/**
	 * Optional — the `id` of a placed RIG node in the SAME scene this effect ATTACHES to. When set
	 * (and the target rig exists), the effect is mounted INSIDE that rig's `<RigProvider>` instead
	 * of at its own scene position, so a `placement.space:'bone'` layer rides that specific rig's bone
	 * and the rig's animation-timeline events (rebroadcast — `BaseRigProvider.rebroadcastEvents`) fire
	 * the effect on the beat. The effect then RIDES the rig (its own node transform is ignored at
	 * runtime; the rig drives position). Absent / dangling ⇒ a normal scene-placed effect at its
	 * transform. `LayoutScene` does the pairing; only top-level scene nodes participate.
	 */
	hostSpineId?: string;
	/**
	 * This placement's values for the effect's exposed parameters, by parameter id: a number, an
	 * on/off, or a `#rrggbb` colour. A value replaces the parameter's default for this node only; an
	 * id the effect does not declare is inert. Inside a component, `paramBindings['params.<id>']`
	 * takes the value from a param of the enclosing component instead, so each placement of that
	 * component sets it. A binding or a timeline driving the parameter wins over both.
	 */
	params?: Record<string, EffectParamValue>;
}

/**
 * Signal-driven clip SWAP — the flipbook twin of {@link RigCue}. When the named signal fires,
 * this node plays `clipId` instead of its own. Same authoring model as a rig cue and driven by
 * the same bus (a game-registered signal, or an author-named one a Flow `fireCue` broadcasts), so
 * "the resting clip, then a different clip while the reels spin" reads identically for a rig and
 * for a frame animation.
 *
 * There is no `completeSignal` twin: a rig one-shot reports completion through `RigTrack`,
 * while `<Flipbook>` exposes no completion hook — a non-looping clip simply stops on its last
 * frame. And like a rig cue, a fired cue is never CLEARED: returning to the resting clip is a
 * second cue that names it, not a stop.
 */
export interface FlipbookCue {
	/** The signal that swaps the clip (a ComponentSignal key, or an author-named cue). */
	signal: string;
	/** The clip to play while this cue is the active one. */
	clipId: string;
	/** Override the target clip's own `loop` while this cue drives it. Absent ⇒ the clip decides. */
	loop?: boolean;
}

/**
 * A placed Invisible Flipbook clip (design `invisible-flipbook.md` §"Build plan" step 6) — the
 * third consumer of an authored `FlipbookClip`, beside an FX emitter's art and a symbol state.
 * References the clip by `clipId` (its file stem in `<client>/<project>/clips/<id>.clip.json`, the
 * same id `/api/editor/flipbooks` lists); the clip itself ships through the flipbook export chain
 * (`bakedFlipbooks()` → `registerFlipbooks()`), so the node carries only the id + placement —
 * never the frame list.
 *
 * Sized exactly like a {@link SpriteNode}: `width`/`height` (with `scale` folded in) drive the
 * drawn box, and an unsized node renders at the frames' native size. That is deliberate — a clip
 * is atlas art, so an author places it with the same handles as the still frame it animates.
 *
 * A dangling / un-baked `clipId` resolves to `undefined` and renders NOTHING (never crashes) —
 * `<Flipbook>` has no whole-sheet fallback by design, because a scrambled animation of unrelated
 * frames is worse than a blank. The editor surfaces the dangling id as an asset warning instead.
 */
export interface FlipbookNode extends BaseNode {
	kind: 'flipbook';
	/** The authored clip's id (file stem of its `.clip.json`), resolved via `registerFlipbooks`. */
	clipId: string;
	/**
	 * Signal-driven clip swaps — the flipbook sibling of {@link RigNode.cues}. Works BOTH on a
	 * node placed directly in a scene and on one inside a `componentInstance`. A signal nothing
	 * ever fires ⇒ `clipId` plays (parity).
	 *
	 * Re-firing the cue that is ALREADY active depends on what it is, and `LayoutNodeView` decides
	 * it by holding the folded clip's identity: a LOOPING cue is NOT restarted (free spins fire a
	 * spin cue once per spin while the idle cue fires once per round, so rewinding to frame 0 each
	 * time would read as a stutter), while a ONE-SHOT IS replayed — re-firing a burst is asking for
	 * it again, exactly as a rig cue replays off its own fire token.
	 */
	cues?: FlipbookCue[];
	width?: number;
	height?: number;
	tint?: number;
	/**
	 * Per-PLACEMENT playback overrides of the clip's authored values. Absent ⇒ the clip's own
	 * `fps` / `loop` / `direction` / mirroring (which is the normal case — timing belongs to the
	 * clip). They exist because the same clip is legitimately reused at different beats: a looping
	 * ambient flame in one screen and a one-shot burst in another, without authoring two
	 * near-identical clips.
	 *
	 * `direction` and `flipX`/`flipY` join them for the same reason, and pay off harder: a wave
	 * that flows left on one side of a screen and right on the other is ONE clip placed twice,
	 * not two clips to keep in sync when the art is re-packed.
	 */
	fps?: number;
	loop?: boolean;
	direction?: 'forward' | 'reverse' | 'pingpong';
	flipX?: boolean;
	flipY?: boolean;
}

/** How a {@link RepeaterNode} arranges its per-item instances. */
export interface RepeaterLayout {
	/** `row` lays every item out along +x; `column` along +y; `grid` wraps to a new row every
	 *  `columns` items. `radial` (count mode only): every item on the group's centre, item k turned
	 *  (k − 1) × 360 / N degrees clockwise, the first straight up — a wheel's segments. `carousel`
	 *  (source lists only): one item in the middle, on the node, the others beside it along x; the
	 *  player drags, flicks or taps another into the middle, and only the middle one is selected. Each
	 *  item is fed how far it is from the middle (`repeaterCarousel.ts`). */
	direction: 'row' | 'column' | 'grid' | 'radial' | 'carousel';
	/** Pixel gap ADDED between adjacent items (both axes for a grid). */
	gap: number;
	/** Grid only — items per row before wrapping to the next row. Ignored for `row` / `column`. */
	columns?: number;
	/**
	 * Column only — stack each item by its OWN drawn height (measured once it renders) instead of the
	 * component's design height, for items whose height varies (wrapping text). Absent ⇒ the fixed
	 * stride, byte-identical to before.
	 */
	measure?: boolean;
}

/**
 * A repeater's SCROLL viewport: the laid-out items are clipped to `width` × `height` (the group the
 * node's anchor is read against) and scroll vertically by wheel and drag when they overflow it.
 * A layout's {@link NodeOverride} `width` / `height` replace them on that layout
 * (`repeaterViewportSize`).
 */
export interface RepeaterScroll {
	/** The viewport height (px, node space). */
	height: number;
	/** The viewport width; absent ⇒ the items' width. */
	width?: number;
	/** The scroll thumb's colour, drawn only while the items overflow; absent ⇒ white. */
	barColor?: number;
}

/**
 * A data-driven REPEATER (the buy-feature / select-feature primitive). Resolves `source`
 * to a live array via the {@link import('./registerRepeaterSources').RepeaterSource} registry
 * (the game registers it at boot, exactly like a value/action feed) and renders ONE
 * {@link ComponentInstanceNode} of `componentId` per item, offset by the `layout` rule. Each
 * item feeds its OWN `engineProvided` param values into its instance (so one prefab renders N
 * cards with different title/price/icon) and wires that instance's `select` press to the item's
 * `onSelect` callback. The def itself carries only the id + layout — never the per-item data.
 *
 * The editor can't run the live source in its 2D canvas (same as `reelGrid`/`bind`/`effect`), so
 * it draws a labelled placeholder; the game ALWAYS mounts the real per-item instances. Additive —
 * a doc that carries no `repeater` node is byte-identical to today (parity).
 */
export interface RepeaterNode extends BaseNode {
	kind: 'repeater';
	/** Registered repeater-source key (see `registerRepeaterSources`) → the live item array. */
	source: string;
	/** The {@link ComponentDef} each item instantiates (collected onto the bake/pull chain). */
	componentId: string;
	/** How the per-item instances are arranged. */
	layout: RepeaterLayout;
	/** Clip the items to a viewport and scroll them (source lists only). Absent ⇒ no viewport. */
	scroll?: RepeaterScroll;
	/**
	 * COUNT MODE (segmented counters): repeat `componentId` N times, N read from a number, instead of
	 * one instance per item of the registered `source` list (which is then ignored — the editor writes
	 * `''`). Each repeated instance gets its {@link REPEATER_INDEX_PARAM} (1-based) and
	 * {@link REPEATER_COUNT_PARAM} as params, and as number inputs when its def declares them. Absent ⇒
	 * the source-list repeater, byte-identical to before (parity).
	 */
	count?: RepeaterCount;
	/**
	 * Count mode only — the first, middle and last segment variants: the {@link ComponentDef} the
	 * first / last instance uses (end caps with their own art) and the one every other instance uses.
	 * A variant left unset ⇒ `componentId`. With N = 1 the single instance is the `first`. Each one
	 * is collected onto the bake/pull chain like `componentId`.
	 */
	variants?: RepeaterVariants;
	/**
	 * Count mode only — what the repeater passes down to EVERY repeated instance: its number input
	 * of that id follows the engine value source named here (a registered `registerComponentValues`
	 * name, `{param}`-templated against the enclosing instance's params, as an input's own `source`
	 * is). It wins over the child input's own `source`. A segment's state machine then compares
	 * `value` with its `index` (`value >= {index}` → Lit).
	 */
	passInputs?: Record<string, string>;
	/**
	 * EDITOR-ONLY test values for {@link passInputs} (by child input id): what the canvas previews
	 * each segment at. The runtime ignores them.
	 */
	previewInputs?: Record<string, number>;
}

/** The param (and number input) a count-mode repeater hands each instance: its 1-based position. */
export const REPEATER_INDEX_PARAM = 'index';
/** The param (and number input) a count-mode repeater hands each instance: how many there are. */
export const REPEATER_COUNT_PARAM = 'count';
/** A count-mode repeater's default cap, when its `count.max` is unset. */
export const REPEATER_COUNT_DEFAULT_MAX = 20;
/** No count-mode repeater draws more than this, whatever its `count.max` says. */
export const REPEATER_COUNT_HARD_MAX = 50;

/** N for a count-mode {@link RepeaterNode}. */
export interface RepeaterCount {
	/**
	 * An engine value source (`respinsStart`, `freeSpinsTotal`; `{param}`-templated against the
	 * enclosing instance's params) N follows live. Absent ⇒ N is `preview`, in the game too.
	 */
	source?: string;
	/** The design-time count the editor draws — and N when there is no `source`. */
	preview: number;
	/** The most instances drawn; absent ⇒ {@link REPEATER_COUNT_DEFAULT_MAX}, never above
	 *  {@link REPEATER_COUNT_HARD_MAX}. */
	max?: number;
}

/** A count-mode repeater's per-position segment components (each absent ⇒ the node's `componentId`). */
export interface RepeaterVariants {
	first?: string;
	middle?: string;
	last?: string;
}

/** A grid {@link SpawnLayerNode}'s lattice: `cols` × `rows` cells, `pitch` px apart, cell (0, 0) at
 *  the node's origin. */
export interface SpawnLayerGrid {
	cols: number;
	rows: number;
	pitch: number;
}

/**
 * A SPAWN LAYER (`docs/design/game-families.md` §3.3): a container whose children are created while
 * the game runs — by Flow's `spawn` node, removed by `despawn`, walked as `$live.<id>`. Each live
 * instance renders as a `ComponentInstance` at the place it was spawned (a point in this node's
 * space, or a cell of its grid), as the repeater renders its items.
 *
 * `spawnable` is declared HERE, not in the flow, so the ship chain can collect every component a
 * game may spawn (CLAUDE.md rule 8): `collectComponentIds` walks it like a placed instance. A spawn
 * of a component not listed, over `cap`, or into a cell off the grid is refused and logged. The
 * editor draws a labelled placeholder (it runs no flow). Additive — a doc with no `spawnLayer` is
 * byte-identical to before.
 */
export interface SpawnLayerNode extends BaseNode {
	kind: 'spawnLayer';
	/** The components Flow may spawn here (collected onto the bake/pull chain). */
	spawnable: string[];
	/** `free`: a spawn names x / y. `grid`: it may name a cell of {@link grid} instead. */
	placement: 'free' | 'grid';
	grid?: SpawnLayerGrid;
	/** The most live instances at once (1 … `SPAWN_HARD_CAP`; absent ⇒ `SPAWN_DEFAULT_CAP`). */
	cap?: number;
	/**
	 * On a screen with a world camera (P10.12): despawn an instance once it has been within `margin`
	 * px of the view and is now wholly beyond it. Absent ⇒ never (an instance lives until Flow
	 * despawns it).
	 */
	despawnOutsideView?: { margin: number };
}

/**
 * A PATH (`docs/design/game-families.md` §4.3, P10.11): a line an arcade character walks — a brain's
 * `patrol` / `followPath` names it by node id. Game data, not art: the game draws nothing for it and
 * reads it through `scenePaths`, which places each top-level path in its screen's space by the node's
 * x / y, scale and rotation (never its anchor). The Scene Editor draws it dashed.
 */
export interface PathNode extends BaseNode {
	kind: 'path';
	/** At least two points, each relative to the node's x / y. */
	points: Point2D[];
	/** The last point joins back to the first (a loop). Absent ⇒ open. */
	closed?: true;
	/** 0 … 1: how far the corners round off (Catmull-Rom). Absent ⇒ 0, the straight polyline. */
	smoothing?: number;
}

/** How a tile meets a falling or walking character (P10.13): not at all, from every side, or from
 *  above only (a one-way platform). */
export type TileCollide = 'none' | 'solid' | 'oneWay';

/** The {@link TileCollide} values, as a runtime list. */
export const TILE_COLLIDES = ['none', 'solid', 'oneWay'] as const satisfies readonly TileCollide[];

/** One tile of a tilemap's tileset: its art and how it collides. */
export interface TilesetEntry {
	/** An atlas region: atlas-scoped (`<assetKey>::<region>`, what the region picker stores) or a
	 *  bare name, as a sprite's. Empty ⇒ the tile draws nothing but still collides. */
	region: string;
	/** Absent ⇒ `none`. */
	collide?: Exclude<TileCollide, 'none'>;
	/**
	 * NEIGHBOUR AUTOTILING on an isometric screen (P11.4): up to 16 regions, by the mask of the
	 * cell's neighbours holding the same tile (1 above, 2 right, 4 below, 8 left;
	 * `tilemapAutotileMask`). An empty or missing slot draws {@link region}. Absent ⇒ none.
	 */
	autotile?: string[];
}

/**
 * A TILEMAP (`docs/design/game-families.md` §4.4, P10.13): a level painted from tiles — a grid of
 * `cols` × `rows` tiles of `tileWidth` × `tileHeight` px, each an index into `tileset`, drawn from
 * the node's x / y (its top-left; scale applies, rotation and anchor do not). It is part of the
 * layout doc, so it ships with it; its tileset regions ship through the art export. On a play
 * field's screen the arcade loop reads its top-level tilemaps (`sceneTilemaps`) and characters
 * stand on, and are stopped by, the tiles their entry marks `solid` or `oneWay`.
 */
export interface TilemapNode extends BaseNode {
	kind: 'tilemap';
	tileWidth: number;
	tileHeight: number;
	cols: number;
	rows: number;
	/** `cols × rows` entries, row by row: an index into `tileset`, or -1 for no tile. */
	tiles: number[];
	tileset: TilesetEntry[];
}

export type LayoutNode =
	| ContainerNode
	| SpriteNode
	| RigNode
	| TextNode
	| RectNode
	| ComponentInstanceNode
	| ReelGridNode
	| EffectNode
	| FlipbookNode
	| RepeaterNode
	| SpawnLayerNode
	| PathNode
	| TilemapNode;

/**
 * Every {@link LayoutNode} kind as a RUNTIME value — the one list a validator may enumerate.
 *
 * It exists because `apps/launcher-api`'s doc normalizer rebuilds each node against a `Set` of
 * accepted kinds and DROPS anything else. Hand-maintaining that set means a new kind silently
 * deletes every node an author places: the editor draws it, the save round-trips it away, and the
 * launcher build is a bare `vite build` with no `svelte-check`, so nothing goes red. Deriving the
 * set from here — the {@link COMPONENT_PARAM_KINDS} precedent — makes the union the single source
 * of truth, and the `satisfies` below fails the type-check if a kind is listed that isn't in it.
 * The reverse direction (a union member missing from this list) is asserted by the offline fixture
 * `pnpm --filter flipbook-spike run scene-node`, since a type-check alone cannot catch it.
 */
export const LAYOUT_NODE_KINDS = [
	'container',
	'sprite',
	'spine',
	'text',
	'rect',
	'componentInstance',
	'reelGrid',
	'effect',
	'flipbook',
	'repeater',
	'spawnLayer',
	'path',
	'tilemap',
] as const satisfies readonly LayoutNode['kind'][];

export interface Scene {
	id: string;
	name: string;
	nodes: LayoutNode[];
	/**
	 * The engine ROLE this scene fills — the id-independent identity the game boot resolves
	 * behaviour by, so scene ids stay free-form / renameable. The game reads e.g. the
	 * loading splash and the persistent base scene by `role`, NOT by matching a magic id.
	 * - `loading` — the loading splash (its authored nodes become the splash visual; the
	 *   coded logo/progress is suppressed). One per doc.
	 * - `basegame` — the persistent base scene (the reel-split mount / offline fallback).
	 * - `buyFeature` — the buy-bonus SELECT menu, mounted by the `<BuyFeatureScreen>` takeover
	 *   (gated on the buy modal), so an owner can tag any authored scene as THE buy screen
	 *   without matching the magic `buyFeature` id. One per doc.
	 * - `buyConfirm` — the buy-bonus CONFIRM dialog, mounted by the `<BuyBonusConfirm>` takeover.
	 * - `betMenu` — the bet-amount menu the HUD bet readout opens. Flow-shown (no coded takeover
	 *   mounts it): the role is what lets the editor and a scaffold find THE bet screen under any id.
	 * - `autoSpin` — the autoplay menu the auto-spin button opens. Flow-shown, same as `betMenu`.
	 * - `mode` — a screen that belongs to a GAME MODE (free spins, Hold and Win, a wheel…): the
	 *   engine mounts it while the mode named by {@link Scene.modeId} is on the mode stack and
	 *   unmounts it when the mode exits. Many per doc, and per mode (`docs/design/hold-and-win.md` §4.5).
	 * - `infoPage` — one page of the in-game info screen (paytable / paylines / a rules page), the
	 *   page named by {@link Scene.infoSection}. Mounted by the game's `<InfoScreens>` takeover while
	 *   the PAYTABLE / INFO modal shows that page; a page with no screen draws the coded one
	 *   (`docs/design/game-info-pages.md` §4).
	 * Resolution order at boot: the flow's `initial`/`start` node (when a FlowDoc is loaded)
	 * → the scene with this `role` → the legacy scene whose `id` equals the role name
	 * (parity for un-migrated docs). Absent ⇒ falls back to the legacy id match, so a doc
	 * with no roles boots byte-identically to today. Additive.
	 */
	role?:
		| 'loading'
		| 'basegame'
		| 'buyFeature'
		| 'buyConfirm'
		| 'betMenu'
		| 'autoSpin'
		| 'mode'
		| 'infoPage';
	/**
	 * The game mode a `role: 'mode'` screen belongs to — a mode id from the project's Game Config
	 * (`resolveGameModes`: `freeSpins`, `holdAndWin`, …). Meaningless on any other role, and the save
	 * whitelist drops it there.
	 */
	modeId?: string;
	/**
	 * The info page an `infoPage` screen draws — a section id of the project's resolved game info
	 * (`paytable`, `paylines`, `rules`, `custom-<n>`; `game-config` `resolveGameInfo`). Meaningless on
	 * any other role, and the save whitelist drops it there.
	 */
	infoSection?: string;
	/**
	 * Which coordinate space this scene authors into. `<LayoutScene>` reads this
	 * and **self-wraps** in the matching container, so a scene renders identically
	 * regardless of where the game mounts it (this is what fixes the "scene mounted
	 * outside MainContainer draws main-coords as raw canvas pixels → offset" bug —
	 * see `docs/design/invisible-editor.md`). The editor frames the same box.
	 * - `game` (default) — the doc's `mainSizesMap` box, wrapped in `<MainContainer>`
	 *   (every existing scene).
	 * - `standard` — the fixed `STANDARD_MAIN_SIZES_MAP` box, `<MainContainer standard>`
	 *   (the HUD bottom bar). Honours {@link Scene.align}.
	 * - `canvas` — raw window; nodes use {@link BaseNode.screenAnchor}, rendered at
	 *   the `<App>` root with no wrapper (the HUD corners — logo / game name). Sizes and
	 *   offsets are window pixels unless {@link Scene.scaleWithWindow} is set.
	 * - `background` — full-bleed cover layer: nodes cover-fit the canvas via true
	 *   cover, the node's {@link BaseNode.coverScale} acting as the uniform cover
	 *   multiplier (default 1 = exact edge-to-edge) and `scale.x`/`scale.y` as the
	 *   free non-uniform stretch on top. Covers a background image, rig or flipbook
	 *   clip, a componentInstance as one composed unit and a flat rect by its own
	 *   width × height (`isBackgroundCoverKind`); text and a bare container are placed
	 *   at raw window pixels, and a componentInstance with {@link BaseNode.coverFit}
	 *   `false` is placed in the layout's design box. Animated multi-state crossfade stays coded.
	 * Additive — absent = `game`.
	 */
	space?: 'game' | 'standard' | 'canvas' | 'background';
	/**
	 * A `canvas`-space screen that SCALES WITH THE WINDOW. The editor frames a canvas screen at
	 * the layout's design box (`resolveBucketBox`), one window pixel per unit, so without this the
	 * game draws it at the author's pixel size on every window: a screen keyed to cover a 1920 px
	 * window leaves a gap on a wider one. Set, `<LayoutScene>` scales the whole screen by the fit
	 * the design box gets in the window (`mainLayoutStandard().scale`, as `<MainContainer standard>`
	 * does) while `screenAnchor` still pins each node to its window edge: offsets, sizes and a
	 * screen timeline's keys scale, and what fills the window (a tap dim, a cover fit) still fills
	 * it (`scaleLayout`). Equal to the editor on any window of the design box's shape. Ignored on
	 * other spaces. Sparse: stored only when true; absent = window pixels, as before.
	 */
	scaleWithWindow?: boolean;
	/**
	 * Alignment of a `space: 'standard'` scene within the canvas — forwarded to
	 * `<MainContainer standard alignVertical alignHorizontal>`. The HUD bottom bar
	 * is `{ vertical: 'bottom' }`; `'top'` is its mirror, pinning the box to the
	 * window's top edge (a top HUD strip). Ignored for other spaces. Absent = centred.
	 */
	align?: {
		vertical?: 'center' | 'top' | 'bottom';
		horizontal?: 'center' | 'left' | 'right';
	};
	/**
	 * Game-lifecycle gate for the WHOLE screen: a key into the game's registered
	 * visibility feeds (the same `registerComponentVisibility` registry a component's
	 * `visibleSource` param binds to — see {@link VISIBILITY_SOURCE_KEYS}). When set AND
	 * the game registered a `BoolSource` for it, `<LayoutScene>` wraps the screen in a
	 * `<Container visible={…}>` so it shows ONLY while that state is active (e.g. a
	 * "Free-spin intro" screen bound to `freeSpinIntroShow` appears only during the
	 * intro, instead of always). Absent / unregistered ⇒ the screen renders always
	 * (today's behaviour). The editor keeps rendering the screen for authoring,
	 * regardless — the gate is a runtime concern. Mirrors the per-component gate so
	 * authored overlay content follows the round lifecycle without per-node wiring.
	 */
	visibleSource?: string;
	/**
	 * Pin this screen ABOVE every doc-ordered layer instead of reading its z from the
	 * screen-list position ({@link sceneLayerZIndex}). The editor exposes it as the
	 * "Always on top" tick in a screen's Properties.
	 *
	 * Absent (the default) ⇒ the screen layers by its position in the doc `scenes[]`
	 * array, so dragging it in the Screens list re-stacks it in-game. Set ⇒ it mounts at
	 * the fixed `LAYER_BAND_TAKEOVER` band, above every layerable screen and below the
	 * engine-owned top band (the round-blocking gates), and its list position no longer
	 * affects it — for a transient overlay that must never be buried (a boot splash, a
	 * big-win celebration).
	 *
	 * This replaces the old hard-coded rule that EVERY flow-active "takeover" screen
	 * mounted at the fixed band, which made a persistent authored screen (e.g. a progress
	 * bar) impossible to re-layer from the editor and gave no clue why.
	 */
	alwaysOnTop?: boolean;
	/**
	 * Mount this screen BEHIND the engine's reel board — in front of the background, under the
	 * reels. The editor exposes it as the "Behind the reels" tick in a screen's Properties.
	 *
	 * The list-ordered band sits entirely ABOVE the board (which is engine-owned at the implicit
	 * z 0 and is NOT itself layerable), so a screen's list position alone can never put it under
	 * the reels — dragging an overlay above the `basegame` row looks like it should, and does
	 * nothing. This tick is the only way to express it. Screens in the under-reel band still
	 * order among themselves by list position.
	 *
	 * Ignored when {@link Scene.alwaysOnTop} is also set (contradictory; the editor keeps the two
	 * mutually exclusive). Absent (the default) ⇒ the screen layers above the board as before.
	 */
	behindReels?: boolean;
	/**
	 * The WIN LINES (and the amounts they stamp) draw right over (`'above'`) or right under
	 * (`'below'`) this screen: where the author dragged the Screens list's "Win lines" row. At most
	 * one screen carries it. None ⇒ right over the base game's screen. See `winLineLayer.ts`.
	 */
	winLines?: 'above' | 'below';
	/**
	 * Make this screen ZOOM + PAN in lockstep with the reel-anticipation camera
	 * (`docs/design/reel-anticipation.md`). The editor exposes it as the "Zoom with
	 * anticipation" tick in a screen's Properties.
	 *
	 * When set AND the game has registered a camera-transform source
	 * ({@link registerSceneCameraTransform}) AND this scene is `game` space, `<LayoutScene>`
	 * wraps the screen's content INSIDE its `MainContainer` with the SAME scale + pan-about-focal
	 * transform the reel camera applies — so a "base game top / bottom" screen zooms toward the
	 * SAME reel centre as the board during an anticipation, not on an independent path. The
	 * transform is published once by the game and read by both the reel camera and every opted-in
	 * screen (one coherent camera move).
	 *
	 * Only `game`-space scenes zoom (they share the board's `MainContainer` coordinate space, so
	 * the focal point lines up); `standard`/`canvas`/`background` screens ignore it. Absent (the
	 * default) ⇒ NO wrapper is added — byte-identical to today. Off by default: with anticipation
	 * off, or no source registered, the transform is identity so an opted-in screen still renders
	 * unchanged. Sparse: stored only when true.
	 */
	zoomWithAnticipation?: boolean;
	/**
	 * ELEMENT FX on the WHOLE screen (`docs/design/element-fx.md`): the same entries a node takes
	 * ({@link BaseNode.elementFx}), played on one container around everything the screen draws.
	 * Absent ⇒ no extra container (parity). The base-game screen is drawn in two parts around the
	 * reels, and each part plays the screen's FX on its own.
	 */
	elementFx?: ElementFxEntry[];
	/**
	 * THE WORLD (`docs/design/game-families.md` §4.4, P10.12): a play-field screen's world, px, from
	 * (0, 0) — larger than the design size, so the screen shows the part its {@link Scene.camera}
	 * frames. Only a `game`-space screen reads it. With a world, an arcade game's play field is the
	 * world (unless the config names a `field`). Absent ⇒ the screen is its design size, as before.
	 */
	world?: { w: number; h: number };
	/**
	 * THE CAMERA over the {@link Scene.world}: what it follows, how it eases and scrolls. The arcade
	 * loop steps it on its fixed step (`engine-mechanics` `camera.js`). Absent with a world ⇒ a camera
	 * that stays where Flow puts it.
	 */
	camera?: SceneCamera;
	/**
	 * THE PROJECTION (`docs/design/phase-11.md` P11.4): how a world-camera `game` screen draws its
	 * flat world. `isometric` draws the ground 2:1 isometric, its tilemaps as diamonds and its spawned
	 * instances upright in ground-depth order (`engine-layout` `projection.ts`). Presentation only:
	 * the loop and the room keep flat world px. Absent ⇒ flat, as before; stored only when set.
	 */
	projection?: SceneProjection;
	/**
	 * A projected screen drawn MIRRORED left to right (`projection.ts` `sceneProjector`): a world
	 * point (x, y) at (y − x, (x + y) / 2), so the world's x runs down-left and its y down-right
	 * (Salmons, as the original drew its grid). Read only with a `projection`; stored only when true.
	 */
	mirrored?: boolean;
	/** EDITOR-ONLY ruler guides per device layout (`editorGuides.ts`); stripped before a game. */
	guides?: EditorGuideSet;
}

/** A screen's projection other than flat (`Scene.projection`). */
export type SceneProjection = 'isometric';

/** A play-field screen's camera block (`engine-mechanics` `CameraSpec`). Every field optional. */
export interface SceneCamera {
	/** The tag of the body to follow (`player`): the first body carrying it, in spawn order. */
	follow?: string;
	/** A box centred on the view the followed body moves in without moving the camera, px. */
	deadZone?: { w: number; h: number };
	/** Seconds the camera takes to close ~63 % of the way to its aim. 0 / absent ⇒ it snaps. */
	smoothing?: number;
	/** Seconds of the followed body's velocity the camera leads it by. */
	lookAhead?: number;
	/** Hold the view inside the world. Absent ⇒ true; stored only when false. */
	clampToWorld?: boolean;
	/** px/s per axis (a runner, a shooter); an axis that scrolls does not follow. */
	autoScroll?: { x: number; y: number };
	/** How many px a world px is drawn (> 0): below 1 shows more of the world. Absent ⇒ 1. */
	zoom?: number;
	/** The zoom on a phone or tablet (`engine-mechanics` `camera.js` `mobileDevice`). Absent ⇒
	 *  `zoom`. */
	mobileZoom?: number;
	/** What `zoom` counts: absent, px of the layout's design box; `window`, the window's own CSS
	 *  px, so a world px is drawn the same size whatever the window (Salmons' 64 × 32 tiles). */
	zoomIn?: 'window';
}

/** A jurisdiction preset for {@link GameSettings}. `'UK'` forces every speed
 * feature off (the UK Gambling Commission prohibits autoplay, turbo/quick spin and
 * player-led spin-stop on licensed slots), overriding the individual `features`. */
export type GameJurisdiction = 'default' | 'UK';

/**
 * Game-level UI settings authored in the editor's "Game Settings" — currently the
 * player-led SPEED feature toggles. The engine always SHIPS the turbo/autoplay/
 * space-hold machinery; these flags only decide whether its entry points are shown
 * (the "defang via config, never gut" rule). Absent ⇒ engine defaults (all on).
 * Applied at boot via `setUiFeatures` (see the game's `loadEditorScenes` consumer).
 */
export interface GameSettings {
	jurisdiction?: GameJurisdiction;
	features?: {
		turbo?: boolean;
		autoplay?: boolean;
		spaceHold?: boolean;
	};
	/**
	 * The project's own BOOT SPLASH — the second pre-canvas screen, shown after the
	 * global engine mark (which is admin-owned and lives in `app_settings`, not here).
	 * Names a rig bundle under `<client>/<project>/spines/`, falling back to
	 * `_shared/spines/` like every other rig reference. Absent ⇒ the tier is skipped
	 * entirely and boot goes straight from the engine mark to the game.
	 * See `constants-shared/bootSplash`.
	 */
	bootLoader?: BootSplashRef;
	/**
	 * Invisible Shader Graph 8e: the awaited `transition` cue plays this screen transition instead of
	 * the wipe (`docs/design/shader-graph-screens.md` §9.2). Sparse: written only when set, so every
	 * doc without it plays the wipe. Read through `readTransitionCue`; `transitionCueStatus` is the
	 * one rule the game and the launcher share.
	 */
	transitionCue?: ScreenTransitionSpec;
	/**
	 * Post FX: Element FX on the whole stage, HUD included (Shader Graph 8e,
	 * `shader-graph-screens.md` §6.5). Triggers `always` and `cue` only; at most two play, drawing at
	 * most four filters (`STAGE_FX_LIMITS`). Exit, enter, motion-only and break kinds do not play.
	 * Read by `readPostFx`. Absent ⇒ the stage draws as it always has.
	 */
	postFx?: ElementFxEntry[];
	/**
	 * Stage filters (transitions, post FX, the camera's) keep the canvas's anti-aliasing where it has
	 * any (WebGL2), at about four times a stage pass's memory (§16.10). Written only when on; read
	 * by `readStageFxAntialias`.
	 */
	stageFxAntialias?: true;
}

export interface LayoutDoc {
	version: 1;
	projectKey: string;
	/**
	 * The game type whose {@link GameTemplate} this doc fills (e.g. `'lines'`,
	 * `'holdAndWin'`). Persisted so the editor reopens with the right template's slots
	 * without a per-session re-pick, and so seeding/validation resolve the same
	 * template the author chose. Optional + additive — absent docs fall back to the
	 * project's resolved game type.
	 */
	gameType?: string;
	mainSizesMap: Record<LayoutType, { width: number; height: number }>;
	scenes: Scene[];
	/** Optional + additive game-level settings (speed-feature toggles / jurisdiction).
	 * Absent in older docs — the runtime falls back to the engine defaults. */
	settings?: GameSettings;
	/**
	 * Optional per-project LAYOUT PROFILE override — the author-defined bucket set +
	 * selection rules (`constants-shared/layoutProfile`). Absent ⇒ the project inherits
	 * the admin global default, else the coded {@link DEFAULT_LAYOUT_PROFILE}. Stored
	 * sparse: the editor omits it when it equals the resolved default. Bucket ids here
	 * key this doc's `mainSizesMap` and every node's `overrides`. */
	layoutProfile?: LayoutProfile;
	/**
	 * Lower-resolution copies of the art to write at publish (`RESOLUTION_TIERS`): a 4K game
	 * asks for `['half']` to ship its art at full size for a cabinet and half size for desktops and
	 * phones. Absent ⇒ nothing extra is written (parity). Read through `normalizeResolutionTiers`
	 * (2D art) or `publishedModelTiers` (3D models); a 3D project may also store `ultra` / `quarter`.
	 */
	resolutionTiers?: StoredResolutionTierId[];
	/**
	 * Screens the author deleted that the engine has a built-in twin for (`screenHasBuiltIn`): the
	 * game draws nothing in their place. Written by the Scene Editor's delete and dropped when a
	 * screen of that id is back. Absent ⇒ every missing screen keeps its built-in (parity).
	 */
	removedScreens?: string[];
	updatedAt: string;
}

/**
 * Template — the schema a game *type* advertises (its scenes + named slots),
 * authored as data and consumed when seeding/filling a project's LayoutDoc.
 * See `docs/design/invisible-editor.md` §7.1 / §7.5.
 *
 * - `sprite`/`spine`/`text` slots are **artist-owned** static scenery: the
 *   editor places a real node and the author owns its transform.
 * - `mount` slots are **engine-owned**: the editor places only a container
 *   anchor whose `bind.component` is the slot's `mountComponent`; at runtime the
 *   game fills it via `registerBoundComponents`. This is the typed declaration
 *   over the freeform `bind` hatch — the slot says *what* must be mounted, the
 *   game implements it.
 */
export type SlotKind = 'sprite' | 'spine' | 'text' | 'mount';

export interface TemplateSlot {
	slotId: string;
	name: string;
	kind: SlotKind;
	/** Save-time validation: a required slot must be filled by some node. */
	required?: boolean;
	/**
	 * For `kind: 'mount'` — the `registerBoundComponents` name the engine mounts
	 * behind this slot. The editor writes it to the anchor node's
	 * `bind.component`; the game must register a component under this name.
	 */
	mountComponent?: string;
	/** Authoring hint: which asset kinds the editor offers for this slot. */
	accepts?: ('sprite' | 'spine' | 'text')[];
}

export interface TemplateScene {
	id: string;
	name: string;
	slots: TemplateSlot[];
}

export interface GameTemplate {
	gameType: string;
	version: 1;
	scenes: TemplateScene[];
	/**
	 * The game's real board shape (reels × visible rows). The source of truth for
	 * validating an editor-authored {@link ReelGridNode}: `reels`/`rows` are
	 * RGS/data-coupled (the book delivers a fixed N×M result), so the editor warns
	 * when a `reelGrid` node diverges from this — they're descriptive, not yet
	 * runtime-driven. `cellSize` is the game's `SYMBOL_SIZE` — used to seed a
	 * converted `reelGrid` node so its `scale` (`cellSize / SYMBOL_SIZE`) is 1
	 * (board parity). Optional + additive — absent = no board-shape check.
	 */
	board?: { reels: number; rows: number; cellSize?: number };
}

/**
 * Component (prefab) tier — see `docs/design/invisible-editor.md` §8. A
 * `ComponentDef` both *data-fies* today's coded pieces (so they're visible +
 * composable in the editor) and serves as a reusable prefab dropped across
 * scenes/games via a {@link ComponentInstanceNode}. Purely additive — a doc
 * without components is unchanged.
 */
export type ComponentCategory = 'ui' | 'overlay' | 'scenery';

export interface ComponentDef {
	/** Stable, unique id (e.g. `'baseGameOverlays'`). */
	id: string;
	name: string;
	/** Bumped on save; the Component Editor keeps each saved version as history. */
	version: number;
	scope: 'shared' | 'project';
	category: ComponentCategory;
	/**
	 * The coordinate space this component is authored + previewed in, mirroring a
	 * {@link Scene.space}. Absent ⇒ `'game'` (the default): nodes are in the host
	 * game's MAIN-box coords and the editor previews them through the same
	 * `<MainContainer>` map the runtime uses (so a component is WYSIWYG against the
	 * project's real main box, NOT a neutral 1920×1080 frame). Set `'canvas'` for a
	 * full-window OVERLAY (a free-spin intro dim, a modal scrim): nodes are raw
	 * window pixels and the editor previews them full-frame — matching a runtime
	 * `space:'canvas'` screen (no MainContainer). This is an authoring/preview hint;
	 * at runtime the component still inherits the host scene's space, so mount a
	 * `'canvas'` component inside a `space:'canvas'` screen for editor↔game parity.
	 */
	space?: Scene['space'];
	/** The reusable sub-tree, authored on the same canvas as a scene. */
	root: ContainerNode;
	/** Typed inputs an instance or the engine can set. */
	params?: ComponentParam[];
	/**
	 * Per-instance param values seeded onto a freshly DROPPED instance (the editor's
	 * `placeComponentInstance`). Unlike a {@link ComponentParam.default} (which lives on the
	 * def and is merged at resolve), these are written onto the new `node.params` so the
	 * placement starts with a SHARED-capability param turned on — e.g. the `loadingBar` def
	 * carries `{ completeOnLoaded: true }` so dropping it = a flow-driven loading screen with
	 * no extra clicks. Keys here are NOT declared in `params` (so the editor still surfaces
	 * the shared `completeOnLoaded` control); they're an authoring convenience. Absent ⇒ a
	 * bare instance (parity) — only `loadingBar` sets it.
	 */
	defaultInstanceParams?: Record<string, unknown>;
	/** Named triggers the engine fires (enter/exit/win/…). */
	signals?: ComponentSignal[];
	/**
	 * The key of the param an instance takes its SIGNAL SCOPE from (Phase 12a,
	 * `docs/design/hold-and-win.md` §8) — the pot's `meter`, a jackpot tile's `source` — read as a
	 * part of kind {@link signalScopeKind}. A scoped instance hears only its own part's fires of that
	 * kind (the red pot's `potActivate`, not the blue pot's), and so does everything inside it: its
	 * cues, its `hiddenUntilSignal` gates, a nested instance without a scope of its own, an effect's
	 * event layers. Fires of another kind (a pot hearing a jackpot tier's win) and fires with no
	 * scope (`win`, `featureEnter`) still reach it. The value scopes by `scopeKey`
	 * (`utils-event-emitter`): a source key by its id (`jackpot.grand` ⇒ `grand`). Absent, or the
	 * param blank ⇒ the enclosing instance's scope, else every fire (parity).
	 */
	signalScope?: string;
	/** The kind of part {@link signalScope} names — `meter`, `tier`, `reel` (`SIGNAL_SCOPE_KINDS`),
	 *  the kinds the engine's scoped signals carry. Absent ⇒ the key alone is matched. */
	signalScopeKind?: string;
	/**
	 * The coded part an instance of this component IS (Phase 12c, `docs/design/hold-and-win.md`
	 * §8): a `registerBoundComponents` name, e.g. the Pot Meter's `PotMeter`. While the def's tree
	 * binds that part, the part registers itself. Once an author deletes it, the instance mounts the
	 * part as a `standIn` (`partStandIn`). The stand-in draws nothing and still registers as the
	 * part, with the pot's `meter:<id>` flight anchor and its count as that meter's pot. So the
	 * coded default steps aside and the flights land on the author's own nodes. Absent ⇒ nothing
	 * stands in (parity).
	 */
	standsFor?: string;
	/**
	 * The BUILT-IN this component was copied from (⧉ Duplicate, or the Component Editor's **Copy
	 * of**), so the copy keeps gaining what that built-in gains later: `mergeBuiltinCodedParams`
	 * adds the built-in's new params and node `paramBindings` to it at resolve time, as it does for a
	 * snapshot saved under the built-in's own id. Additive only, and only for a built-in: a copy of
	 * an authored component follows nothing. Absent, or naming an id this build has no built-in for
	 * ⇒ the def as stored (parity).
	 */
	copiedFrom?: ComponentCopyLink;
	/** A component may expose its own slots. */
	slots?: TemplateSlot[];
	/**
	 * The {@link KindCapabilities} flag a project must have for the Scene Editor's palette to OFFER
	 * this component (`componentOfferedForKind`) — the Hold and Win respin counter and jackpot bar
	 * are `'holdAndWin'`, the Pot Meter `'pots'`. Palette filtering only: a doc that already places
	 * it still renders it, whatever its kind. Absent ⇒ offered to every kind.
	 */
	capability?: keyof KindCapabilities;
	/**
	 * Placed by the ENGINE only: the Scene Editor's palette never offers it (`componentOfferedForKind`
	 * is false for every kind), while a doc that holds it still renders it. Absent ⇒ offered as
	 * `capability` says.
	 */
	internal?: boolean;
	/**
	 * The component's INPUTS (Rive plan §5–6.1, Phase 5): what Flow can set or fire, and what the
	 * state machine reads. A declared {@link signals} entry reads as a `trigger` input too — one
	 * concept, folded by `componentInputs()` (`componentInterface.ts`); every reader goes through
	 * it, and no def is rewritten. Absent ⇒ only the signals, as before (parity).
	 */
	inputs?: ComponentInput[];
	/**
	 * The component's STATE MACHINE (Rive plan §5, Phase 5): per layer, which component timeline
	 * plays and how inputs move between them. Presentation-only — it never decides game logic (Flow
	 * does). Every placed instance runs its own interpreter (`stateMachine.ts`), driven on the
	 * ticker through the same per-instance timeline player a `playOn` timeline uses. Absent ⇒ no
	 * interpreter, no subscription, no ticker work (parity).
	 */
	stateMachine?: ComponentStateMachine;
	/**
	 * The component's EVENTS (Rive plan §6.1, Phase 6): what it TELLS Flow — raised by a node
	 * listener, a state being entered ({@link SmState.onEnter}) or a timeline cue `event:<id>`. A
	 * raise leaves the instance on the same road a button's `action` press takes
	 * (`registerFlowPress`), tagged with the instance's node id and the event id. Absent ⇒ nothing
	 * is ever raised (parity).
	 */
	events?: ComponentEvent[];
	/**
	 * How an arcade character drawn in an ONLINE room plays its Invisible Flipbook clips
	 * (`characterClips.ts`; Salmons' S0 art). Absent ⇒ the component's own tree, as before.
	 */
	characterClips?: CharacterClips;
	/**
	 * A PROP (`docs/design/arcade-prop-components.md`): scenery placed on every zone of one arcade
	 * zone family, parametric in that zone's size, whose collider the rules read once compiled
	 * (`engine-mechanics` `compilePropShape`). Absent ⇒ an ordinary component (parity).
	 */
	prop?: ArcadeProp;
	/** EDITOR-ONLY ruler guides per device layout (`editorGuides.ts`); stripped before a game. */
	guides?: EditorGuideSet;
}

/** What a copied component descends from ({@link ComponentDef.copiedFrom}). */
export interface ComponentCopyLink {
	/** The built-in's component id. */
	id: string;
	/**
	 * This copy's node id → the built-in's node id it was copied from (a copy has fresh node ids).
	 * A node with no entry gains no binding; the params are added either way.
	 */
	nodes?: Record<string, string>;
}

/**
 * A length of a prop in cells: a number, or a param of the def plus an offset (a deck as long as
 * its zone is `{ param: 'length', plus: -1 }`).
 */
export type PropLength = number | { param: string; plus?: number };

/** How the water under a prop opens to the characters it carries (`PROP_HOLES`, engine-mechanics). */
export type PropHole = 'deckAndRamps' | 'deck' | 'none';

/** One extra blocker of a prop's collider, in the deck's own cell frame. `TileCollide`'s
 *  vocabulary: `solid` from every side, `oneWay` from the `side` it names. */
export interface PropSolid {
	x: number;
	y: number;
	w: number;
	h: number;
	collide: 'solid' | 'oneWay';
	side?: 'below' | 'above' | 'left' | 'right';
	/** Absent ⇒ the collider's characters. */
	characters?: string[];
}

/**
 * A FOOTPRINT (design §10, owner 2026-11-29: opt-in and reusable): a solid box at the foot of one
 * of the prop's pieces, `node` the root child it stands with, in cells from that piece's foot (the
 * middle of the cell it stands on); a repeated node gets one per copy. A node with one sorts among
 * the characters at its own foot. Absent `characters` ⇒ the collider's.
 */
export interface PropFootprint {
	node: string;
	x: number;
	y: number;
	w: number;
	h: number;
	characters?: string[];
}

/** A prop's collision, in cells along its zone. The shapes, values and defaults are the design's
 *  §2–§3; `compilePropShape` turns it into the rules' `PropShape`. The deck, snap, ramps, hole,
 *  solids and side exit are a BRIDGE's (required of one by the compile); a `tree` has none. */
export interface PropCollider {
	/** Who it carries, or who its footprints stop. Absent ⇒ the zone rule's own `characters`
	 *  (Salmons: a bridge's fisherman, a tree's bear and fisherman). */
	characters?: string[];
	/** The walkable top: along the zone from `from` to `to` (cell middles), `height` cells up. */
	deck?: { from: PropLength; to: PropLength; height: PropLength };
	/** A character is put on the deck when its centre is within `snap` cells of the deck's row. */
	snap?: number;
	/** The ramps from each bank to the deck's end; the lift falls linearly to 0 over `length`. */
	ramps?: { near: { length: PropLength }; far: { length: PropLength } };
	hole?: PropHole;
	/** Railings, posts, a gate: extra blockers, opt-in (the default bridge has none). */
	solids?: PropSolid[];
	/** A body moving across the row is not put back on it, so `solids` stop it and with none it
	 *  steps off the side (owner, 2026-11-26). Absent / false ⇒ today's: held on the row. */
	sideExit?: boolean;
	/** Solid boxes at the feet of its pieces, opt-in (none ⇒ nothing stands solid). A footprint
	 *  stops a character's foot (half a cell square at its place), not its whole body. */
	footprints?: PropFootprint[];
	/** A tree's: the grass cells before the forest's wall no tree stands on, 0 to 4. Absent ⇒ 1. */
	forestClear?: number;
}

/** A bridge's collider: the fields the deck, ramps and holes read, all present. */
export type BridgeCollider = PropCollider &
	Required<Pick<PropCollider, 'deck' | 'snap' | 'ramps' | 'hole'>>;

/** `collider` when it is a bridge's (a deck, a snap, both ramps and a hole), else `undefined`. */
export const bridgeColliderOf = (collider: PropCollider | undefined): BridgeCollider | undefined =>
	collider?.deck && collider.ramps && collider.snap !== undefined && collider.hole
		? (collider as BridgeCollider)
		: undefined;

export interface ArcadeProp {
	/** The rules module's zone kind it compiles to (`PROP_ZONE_KINDS`): `'bridge'`, `'tree'`. */
	zoneKind: string;
	/** The `engineProvided` number params the runtime fills per placed zone: the deck's length in
	 *  cells, and its height in cells (the zone's `height`, else the collider's). */
	fromZone: { length: string; height?: string };
	collider: PropCollider;
	/** EDITOR-ONLY: the param values the canvas previews at (a 6-cell deck, 6 high). */
	preview?: Record<string, number>;
}

/**
 * Where a prop's node draws against the characters (design §5), each band today's code-bridge
 * layer: on the water's surface (`water`, the reflections), under every character (`behind`, the
 * pillars and slopes), among them by ground depth (`sorted`, the deck tiles), or over every one,
 * those aloft on the prop included (`over`, an overhead arch).
 */
export const PROP_DEPTHS = ['water', 'behind', 'sorted', 'over'] as const;
export type PropDepth = (typeof PROP_DEPTHS)[number];

/** The room events a character's one-shot clip plays on, each naming the player it is about. */
export const CHARACTER_CLIP_EVENTS = ['jumped', 'climbed', 'ability', 'caught'] as const;
export type CharacterClipEvent = (typeof CHARACTER_CLIP_EVENTS)[number];

/**
 * A character's clips, named `<prefix>_<state>_<facing>` and resolved from the registered clips
 * (`registerFlipbooks`). A state or facing with no clip is stood in for by a near one
 * (`characterClips.ts`); with none, the component's own tree is drawn. The facings assume an
 * isometric (2:1) world: the velocity is projected as the isometric screen draws it.
 */
export interface CharacterClips {
	/** `marked` is tried first for a player the room marks (the golden salmon); without one the
	 *  `base` clip is drawn gold, as the placeholder is. */
	prefixes: { base: string; marked?: string };
	/** The width the clip's box is drawn at (the body's). */
	displayWidth: number;
	/** Where the feet are down the clip's box, 0 (top) to 1 (bottom). Absent ⇒ 1. */
	anchorY?: number;
	/** How many facings its clips are drawn in (game-families §9 #28): 4, the isometric diagonals
	 *  `se` `sw` `ne` `nw`, or 8, with the straight `n` `e` `s` `w` too. Absent ⇒ 4. */
	facings?: 4 | 8;
	/** Where its hand is on the clip's box as made, 0 to 1 across and down it: a line it holds
	 *  starts there. Mirrored with a clip drawn mirrored. Absent ⇒ `characterClips.ts` `CLIP_HAND`. */
	hand?: { x: number; y: number };
	/** The loops: `idle` standing, `walk` moving (absent ⇒ `idle`), `holding` while its line holds
	 *  a player. */
	idle: string;
	walk?: string;
	holding?: string;
	/** The state played once on a room event about the player, before its loop takes over. */
	on?: Partial<Record<CharacterClipEvent, string>>;
}

/**
 * One event of a component's interface. `payload` declares its typed fields with Flow's own
 * `ParamDecl` (Phase 7 projects them as the exec-out pin's data-outs). A field's value is a
 * number, a bool or a localization key, so its type is `int` / `float` / `ms` / `bool` / `string`.
 */
export interface ComponentEvent {
	id: string;
	payload?: ParamDecl[];
	note?: string;
}

/**
 * Every `ComponentInput.kind`, as a VALUE (the `COMPONENT_PARAM_KINDS` pattern: the launcher's
 * saved-def normalizer imports this list instead of copying it). `text` (Phase 7, plan §8) carries
 * a LOCALIZATION KEY, never a sentence: the stack is source-as-key, a Flow literal fed to it is
 * harvested like a `textMessage`, and the state machine never conditions on it.
 */
export const COMPONENT_INPUT_KINDS = ['bool', 'number', 'trigger', 'text'] as const;
export type ComponentInputKind = (typeof COMPONENT_INPUT_KINDS)[number];

/** One input of a component's interface (plan §6.1). */
export interface ComponentInput {
	/** Unique within the def; a trigger's id is the SIGNAL it is fired as on the instance's bus. */
	id: string;
	kind: ComponentInputKind;
	/** `bool` ⇒ `false`, `number` ⇒ `0`, `text` ⇒ no key when absent; meaningless on a trigger. A
	 *  `text` default is a localization key (`isLocalizationKey`). */
	default?: boolean | number | string;
	/**
	 * A `number`, `bool` or `text` input the ENGINE feeds: a registered value-source name
	 * (`winAmount`, `balance`…, or a Flow variable as `var:<id>`, game-families §3.1), the same
	 * registry a value binding's `source` reads. A bool reads on / off or 1 / 0; a text input takes
	 * the key the source names. Absent ⇒ Flow sets it (Phase 7), else it stays at its default.
	 */
	source?: string;
	note?: string;
}

/** The id a transition names to leave from ANY state, and the one that ends a layer. */
export const SM_ANY_STATE = 'any';
export const SM_EXIT_STATE = 'exit';

/** Every `SmCondition.op`, as a VALUE (imported by the normalizer, like the kinds). */
export const SM_CONDITION_OPS = ['fired', '==', '!=', '<', '>', '<=', '>='] as const;
export type SmConditionOp = (typeof SM_CONDITION_OPS)[number];

/**
 * One condition of a transition, read against the def's inputs: `fired` on a trigger (consumed
 * once per evaluation), `==` / `!=` on a bool or a number, `<` / `>` / `<=` / `>=` on a number.
 * Every condition of a transition must hold; a transition with none holds as soon as its `exitTime`
 * does.
 */
export interface SmCondition {
	input: string;
	op: SmConditionOp;
	value?: boolean | number;
	/**
	 * A number condition compares against the PLACED INSTANCE's number param of this key instead of
	 * `value` — one def, a different threshold per placement (a firecracker in a pot lights at its own
	 * `lightAt`). A param the instance does not resolve to a finite number fails the condition.
	 */
	param?: string;
}

/** A state of a layer: it plays one COMPONENT timeline by cinematic id. */
export interface SmState {
	id: string;
	/** Shown instead of the timeline's name when set. */
	name?: string;
	/** The `CinematicDoc.id` it plays — a component timeline of this def (or one reused on it). */
	timeline: string;
	/** Playback rate; absent ⇒ 1. */
	speed?: number;
	/** Wrap at the end instead of holding the last frame. */
	loop?: boolean;
	/**
	 * Start this many seconds into the timeline, read from the PLACED INSTANCE's number param of
	 * this key — one def, a different phase per placement. Wrapped on a looping state, clamped
	 * otherwise; a param that is not a finite number starts at 0.
	 */
	offsetParam?: string;
	/** Start at a random point of the timeline each time the state is entered (added to
	 *  {@link offsetParam}), so placements entering together do not move in step. */
	randomStart?: boolean;
	/** Where the editor draws the state's card; the runtime ignores it. */
	pos?: SmPoint;
	/** Raised each time the state is entered — the layer's entry when the machine starts, and every
	 *  transition into it (Phase 6). */
	onEnter?: SmEnterAction[];
	/** Raised each time a transition leaves the state (Phase 9c), before the next state's
	 *  `onEnter`. Not raised when the instance goes away or the machine is reset. */
	onExit?: SmEnterAction[];
	/** A 1D BLEND STATE (P10.11): plays its points' timelines mixed by a number input. `timeline`
	 *  is kept equal to the first point's (the normalizer keeps them in step). */
	blend?: SmBlend1D;
}

/**
 * A 1D blend (Rive "Blend states (1D)", game-families §5.2): ≥ 2 points sorted by `at`. The two
 * points bracketing the input's value play mixed by where it falls between them; below the first
 * or above the last, that point plays alone. Every timeline is sampled at the state's own clock
 * (wrapped by its own duration on a looping state); cues fire from the lower point only; the exit
 * time reads the state's `timeline` (the first point's).
 */
export interface SmBlend1D {
	/** A `number` input of the def. */
	input: string;
	points: SmBlendPoint[];
}

export interface SmBlendPoint {
	/** A component timeline's `CinematicDoc.id`. */
	timeline: string;
	/** The input value at which this timeline plays alone. */
	at: number;
}

export interface SmPoint {
	x: number;
	y: number;
}

export interface SmTransition {
	id: string;
	/** A state id, or {@link SM_ANY_STATE}. */
	from: string;
	/** A state id, or {@link SM_EXIT_STATE}. */
	to: string;
	conditions?: SmCondition[];
	/**
	 * A fraction of the leaving state's timeline (0..1) the playhead must have reached (or, on a
	 * looping state, crossed this tick) before the transition may fire. Absent ⇒ no gate.
	 */
	exitTime?: number;
	/** Milliseconds over which the target timeline is mixed in from the pose being left. */
	blend?: number;
	/** The blend's interpolation (Phase 9c): a cubic `[x1, y1, x2, y2]`, as a timeline key's `ease`.
	 *  Absent ⇒ linear. */
	ease?: [number, number, number, number];
	/** `false` ⇒ the state being left keeps playing under the blend. Absent ⇒ it is paused (frozen at
	 *  the moment of leaving), as before Phase 9c. */
	pauseSource?: boolean;
	/** `false` ⇒ no transition leaves the target state until this one's blend has finished. Absent
	 *  ⇒ one may (a transition taken mid-blend leaves from the pose on screen). */
	allowExit?: boolean;
	/** The transition never fires (the editor keeps it, greyed). */
	disabled?: boolean;
}

export interface SmLayer {
	id: string;
	name?: string;
	/** The state id entered on mount (and on reset). */
	entry: string;
	states: SmState[];
	transitions: SmTransition[];
	/** Where the editor draws the Entry, Any and Exit nodes; the runtime ignores them. */
	pseudoPos?: { entry?: SmPoint; any?: SmPoint; exit?: SmPoint };
	/** The layer does not run: it sits in `exit` from the start, drives nothing and enters nothing. */
	disabled?: boolean;
}

/** Layers run in order; a later layer wins a node property both key. */
export interface ComponentStateMachine {
	layers: SmLayer[];
}

/**
 * Every `ComponentParam.kind`, as a VALUE — the one list, which {@link ComponentParam.kind}
 * derives its type from.
 *
 * It is a value and not just a union because the launcher's saved-def validator
 * (`componentStorage.ts`) needs to check kinds at runtime, and a hand-copied allowlist there
 * has silently STRIPPED author data twice: once dropping the FS-intro/outro defs'
 * `spine`/`spineAnimation`/`spineSlot`, and again for `spineBone` (so forking the book-reveal
 * def lost its `symbolBone`). A copy can't drift if there's nothing to copy — the validator
 * imports this array. Note the launcher has NO type-check step (`build` is a bare
 * `vite build`, no `svelte-check`), so a compile-time-only guard would not have caught either.
 *
 * All kinds are STRING values at runtime except `number`/`boolean`/`color`; the extra kinds are
 * EDITOR INPUT HINTS, so existing readers can ignore them:
 * - `image` — an atlas frame/region name, rendered with a region picker.
 * - `spine` — lists the project's rig bundles.
 * - `spineAnimation` / `spineSlot` / `spineBone` — list the animations / slots / bones of the
 *   bundle selected by a sibling `spine`-kind param (named in {@link ComponentParam.spineParam}).
 * - `symbolState` — the fixed `SYMBOL_STATES` set (./symbolStates) the Invisible Symbols State
 *   Machine authors as its grid columns.
 * - `component` — a component id, picked from the project's components (the Letters Strip's tile).
 */
export const COMPONENT_PARAM_KINDS = [
	'number',
	'string',
	'color',
	'boolean',
	'image',
	'spine',
	'spineAnimation',
	'spineSlot',
	'spineBone',
	'symbolState',
	'component',
] as const;

/**
 * A typed input on a {@link ComponentDef}. `engineProvided` declares (without
 * implementing) that the engine supplies the value at runtime — the
 * `declare ≠ implement` bridge (§8.5).
 */
export interface ComponentParam {
	key: string;
	/** See {@link COMPONENT_PARAM_KINDS} for what each kind renders as. */
	kind: (typeof COMPONENT_PARAM_KINDS)[number];
	default?: unknown;
	engineProvided?: boolean;
	/**
	 * For `spineAnimation` / `spineSlot` / `spineBone` — the key of the sibling `spine`-kind
	 * param whose selected bundle's animations / slots / bones populate this dropdown.
	 */
	spineParam?: string;
	/**
	 * Author-defined param — created by the user in the Component Editor (vs the
	 * component's built-in/coded params or an engine-catalog value). Only these are
	 * listed as removable in the editor's "Your params" UI, so the author can't
	 * accidentally delete a param a coded part depends on. Purely an editor hint.
	 */
	author?: boolean;
	/**
	 * Editor-only display grouping. When set, the editor shows this param inside a
	 * collapsible section titled `group` (e.g. all the params exposed from a text
	 * node named "Title"), so a component with several text objects edits each one's
	 * params independently. Ungrouped params render flat, as before.
	 */
	group?: string;
	/**
	 * Editor-only display name shown for this param INSIDE its `group` (e.g. `text`,
	 * `font`, `size`, `colour`), so grouped params read as plain field names while
	 * their `key` stays globally unique. Falls back to `key` when absent.
	 */
	label?: string;
	/**
	 * Editor-only: one or two sentences saying what the param is for, shown as a tooltip on its
	 * label wherever the param is set.
	 */
	help?: string;
	/**
	 * Closed set of allowed values (a string enum) — the editor renders a dropdown
	 * instead of a free text field wherever the param is set (the component's
	 * default + a placed instance's override). Used by the readout's `source`
	 * (`balance | win | bet | …`): the engine value feed the readout binds to, so
	 * the author picks from the registered sources rather than typing a name.
	 */
	options?: string[];
	/**
	 * For a `component` param: the params the owning part feeds the component it mounts (the
	 * Letters Strip feeds its tile `reel` and `letter`). The editor offers only components that
	 * declare all of them. Absent ⇒ every component.
	 */
	fedParams?: string[];
}

/** A named trigger the engine fires at a component (wiring is engine-owned). */
export interface ComponentSignal {
	key: string;
	note?: string;
}

/**
 * Resolved transform after applying the base + per-layoutType override.
 * What `<LayoutScene>` passes down to each pixi-svelte primitive (and to
 * bound components via their resolved props).
 */
export interface ResolvedTransform {
	x: number;
	y: number;
	anchor?: Point2D;
	scale?: Point2D;
	rotation?: number;
	alpha?: number;
	zIndex?: number;
	width?: number;
	height?: number;
	tint?: number;
	/** Resolved blend mode — see {@link BaseNode.blendMode}. `undefined` / `'normal'` ⇒ no blend. */
	blendMode?: BlendMode;
	visible: boolean;
	/** Window-edge anchor for `canvas`-space scenes — see {@link BaseNode.screenAnchor}. */
	screenAnchor?: Point2D;
}

/**
 * An Invisible Cinematic document — a non-linear SEQUENCER over several rigs, authored in
 * `/rigger`'s Cinematic mode and played in-game by the `<Cinematic>` component.
 * Plan: `docs/design/invisible-cinematic.md`.
 *
 * Deliberately structural rather than exhaustive: track kinds beyond `animation` / `property` /
 * `camera` are additive, and the evaluator already SKIPS anything it cannot resolve. A stricter
 * type here would reject a document authored by a newer tool for no gain — the same reasoning as
 * the server-side `isCinematicDoc` shape guard.
 */
export interface CinematicCast {
	actorId: string;
	/**
	 * Absent or `rig` = a cast rig (everything below). `node` = a layout node of the timeline's
	 * host, found by {@link CinematicCast.target}; it renders nothing of its own (Rive plan §3.1).
	 */
	kind?: 'rig' | 'node';
	/** Node actors only: the host node's NAME (its `label`), falling back to its `id`. */
	target?: string;
	/** The rig's folder under `<project>/spines/` — the STABLE identity, and the rig bundle
	 *  name the game registers. Never the skeleton index's positional `id`. */
	rigFolder?: string;
	rigId?: string | number;
	rigName?: string;
	/** Scene node this actor binds to, when the cinematic is staged over a Scene (design §4.1). */
	nodeId?: string | null;
	place: Record<string, number | boolean>;
	z?: number;
	visible?: boolean;
}

export interface CinematicDoc {
	schemaVersion: number;
	id: string;
	name: string;
	/** Seconds. */
	duration: number;
	/** Snap grid only — evaluation is continuous. */
	fps: number;
	stage: {
		sceneId: string | null;
		/**
		 * The bound set's depth on the SAME z line as the cast: it draws above every actor whose
		 * `z` is ≤ `setZ`. Absent (every doc authored before 2026-08-18) means `-1` — behind the
		 * whole cast, the position the set used to be hardcoded to. `fx:` cues fire effect nodes
		 * that live in the set, so this is also the depth a cue's effect plays at.
		 */
		setZ?: number;
		cast: CinematicCast[];
	};
	/**
	 * What the timeline animates (Rive plan §3.2). Absent ⇒ `cast` (rigs on their own stage — every
	 * document before node actors). `screen` animates that Scene's nodes and is the set;
	 * `component` animates the nodes inside that component's `root`, on every placed instance.
	 */
	host?: CinematicHost;
	/**
	 * A COMPONENT timeline's trigger (Rive plan Phase 4): the instance signal that starts it —
	 * one of the def's declared `signals`, a Flow `fireCue` name, a rig cue's `completeSignal`, or
	 * `enter` (the instance becoming visible). Heard per instance, through the def's `signalScope`,
	 * so two placements play independently. Absent ⇒ nothing in the game starts it on its own.
	 * Ignored on screen and cast timelines (Flow's `playCinematic` plays those).
	 */
	playOn?: string;
	/**
	 * Other components whose instances also play this timeline on `playOn` (plan §3.3 reuse). It
	 * binds by node NAME, so it drives whatever nodes of those components carry the names it
	 * targets; a name one of them lacks is skipped there (validation flags it).
	 */
	playOnComponents?: string[];
	/**
	 * A COMPONENT timeline only: an awaited fire of `playOn` — a Flow
	 * `fireCue` with "wait" ticked — is held until this timeline reaches its end on every instance it
	 * started on, the way a coded overlay holds the awaited broadcast until its rig completes. Absent
	 * ⇒ the fire returns as it always has (parity); a zero-length timeline holds nothing.
	 */
	holdsCue?: boolean;
	/**
	 * A COMPONENT timeline only: seconds the playhead wraps back to when it
	 * reaches `duration`, carrying the overshoot, so the stretch from here to the end loops for as
	 * long as the timeline is on screen — a coded rig's looping idle after its intro. A looping
	 * timeline never reports an end (it holds no cue); a step longer than a whole lap crosses each
	 * cue once. Absent, or not inside `[0, duration)` ⇒
	 * the timeline ends and holds its last frame (parity).
	 */
	loopFrom?: number;
	/**
	 * The loop type (Rive plan Phase 9b, the Timeline header): `loop` wraps to 0, `pingPong` plays
	 * to the end and back, and neither ever ends (so it holds no cue). Absent or `oneShot` ⇒ it
	 * plays once and holds its last frame (parity). `loopFrom`, where set, wins over `loop`.
	 */
	loop?: 'oneShot' | 'loop' | 'pingPong';
	/**
	 * The interpolation a NEW key gets in the editor (*Set as default* in the Interpolation panel):
	 * a named ease or a cubic `[x1, y1, x2, y2]`. Authoring-only: every key carries its own `ease`,
	 * so no player reads this. Absent ⇒ linear.
	 */
	defaultEase?:
		'linear' | 'ease' | 'hold' | 'elastic' | 'bounce' | [number, number, number, number];
	/**
	 * Authoring-only (Rive plan Phase 9d): this project timeline is a LINK to a shared one in
	 * `_shared/cinematics/` — it plays version `version` of shared timeline `id`, its actors
	 * retargeted through `targets` (shared node name → this host's). The launcher resolves a link
	 * into a normal timeline wherever it is opened and before the bake, so no player reads this.
	 * Absent ⇒ the timeline is the project's own (parity).
	 */
	shared?: { id: string; version: number; targets?: Record<string, string> };
	tracks: Array<Record<string, unknown>>;
	markers: Array<Record<string, unknown>>;
}

export type CinematicHost =
	| { kind: 'cast' }
	| { kind: 'component'; componentId: string }
	| { kind: 'screen'; sceneId: string };
