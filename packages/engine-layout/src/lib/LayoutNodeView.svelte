<script lang="ts" module>
	import { untrack, type Snippet } from 'svelte';
	import {
		elementFxIntensityChannel,
		elementFxProgressChannel,
		isReservedElementFxId,
		readElementFxEntries,
	} from 'constants-shared/elementFx';

	import type {
		EffectNode,
		LayoutNode,
		RectShape,
		ResolvedTransform,
		Scene,
		TextStyle,
	} from './types';

	export type Props = {
		node: LayoutNode;
		space?: Scene['space'];
		/** Per-rig bone hosting: `effect` nodes whose `hostSpineId` names THIS (rig) node — rendered
		 * INSIDE its `<RigProvider>` so their bone layers ride this rig's bone. Paired by `LayoutScene`;
		 * only meaningful when this node is a rig. */
		attachedEffects?: EffectNode[];
		/** Rig-slot riders: sibling nodes whose `rigSlot` names a slot of THIS
		 * (rig) node — rendered INSIDE its `<RigProvider>`, each group in one `<RigSlot>`, so the rig
		 * drives them. Paired by the parent container's branch; only meaningful when this node is a rig. */
		slotRiders?: LayoutNode[];
		/** Drawn inside a parent node (a container's child, a part's skin, a rig-slot rider), in that
		 * parent's space, rather than straight on the screen. */
		nested?: boolean;
		/** On a `canvas` screen, whose edges are the layout's anchor frame rather than the window's:
		 * `placed` straight on it, `inside` for a node in a container on it. */
		framed?: 'placed' | 'inside';
	};
</script>

<script lang="ts">
	import { onDestroy } from 'svelte';
	import {
		Anchor,
		Container,
		EffectPlayer,
		Flipbook,
		Rectangle,
		Restartable,
		Sprite,
		RigBoneAttach,
		RigPose,
		RigProvider,
		RigSlot,
		RigTrack,
		getContextApp,
		getContextParent,
		getContextDormant,
		getContextRestart,
		onRestart,
	} from 'pixi-svelte';
	import type { FederatedPointerEvent } from 'pixi.js';
	import { getContextLayout } from 'utils-layout';

	import CatalogText from './CatalogText.svelte';
	import ShapedRect from './ShapedRect.svelte';
	import TextBox from './TextBox.svelte';
	import SlicedSprite from './SlicedSprite.svelte';
	import Tilemap from './Tilemap.svelte';
	import { worldProjection } from './worldCameraView.svelte';
	import InlineImageText from './InlineImageText.svelte';
	import {
		anchoredPosition,
		framedPosition,
		frameInDesignBox,
		resolveOverrideTextStyle,
		resolveTransform,
		stableTransform,
	} from './resolveTransform';
	import { pixiBlendMode } from './blendMode';
	import { resolveLocalizedText } from './registerTextResolver';
	import { hasInlineImage, stripInlineImage } from './inlineImage';
	import { boundRestartsInPlace, getBoundComponent } from './registerBoundComponents';
	import {
		backgroundCoverAnchor,
		backgroundCoverScale,
		backgroundCoverStretch,
		backgroundFit,
		coverAnchorOffset,
		coverTransform,
		coversBackgroundWindow,
		isCoverArtKind,
		isCoverFitKind,
		isPlacedInstance,
	} from './coverTransform';
	import { componentDesignSize } from './componentDesignSize';
	import { spriteBoxFitSize } from './spriteBoxFit';
	import { hostedComponentSpace } from './boundComponentCatalog';
	import { getComponent } from './registerComponents';
	import { resolveEffect } from './registerEffects';
	import { foldFlipbookPlayback, resolveFlipbook } from './registerFlipbooks';
	import { getComponentParams } from './componentParamsContext';
	import { getComponentPress } from './componentActionsContext';
	import {
		getComponentAlign,
		getComponentListen,
		type ComponentAlignTarget,
	} from './componentListenerContext';
	import { PointerGesture, type PointerPoint } from './componentPointer';
	import {
		getComponentSignalAnims,
		type ComponentCuePayload,
		type ComponentSignalAnim,
	} from './componentSignalContext';
	import { getComponentSignal } from './registerComponentSignals';
	import { getSceneIdContext } from './sceneIdContext';
	import { getCoversAnchorFrame } from './coverFrameContext';
	import { getComponentStateAnims } from './componentStateAnimContext';
	import { getComponentRigRest } from './componentRigRestContext';
	import { getComponentFiredSignals } from './componentFiredSignalsContext';
	import { getComponentSignalScope } from './componentSignalScopeContext';
	import { handsOffToIdle, isNodeRevealed } from './signalGates';
	import { needsHideSlot } from './hideSlot';
	import {
		boundTextOutline,
		drawnTextStyle,
		fillTextParams,
		resolveBoundValue,
	} from './componentParams';
	import { groupSlotRiders, splitSlotRiders } from './rigSlotRiders';
	import { attachedEffectDrives, createNodeFold } from './nodeFold.svelte';
	import DrivenEffectPlayer from './DrivenEffectPlayer.svelte';
	import ElementFxPlayer from './ElementFxPlayer.svelte';
	import {
		boundBoneOffsets,
		boundFillShare,
		boundFrameOutput,
		boundScrubs,
		withTimelineScrub,
		fillMaskRect,
		foldBoundTransform,
	} from './valueBindings';
	import { editorArtTextureKey, isManifestAssetKey, parseScopedFrameRef } from './editorArtKey';
	import ComponentInstance from './ComponentInstance.svelte';
	import { getComponentNestState } from './componentInstanceContext';
	import { getCinematicNodeDriver } from './cinematicNodeContext';
	import { textNodeStrings } from './cinematicNodes';
	import { getComponentValueSource } from './registerComponentValues';
	import ParamReadoutText from './ParamReadoutText.svelte';
	import Repeater from './Repeater.svelte';
	import SpawnLayer from './SpawnLayer.svelte';

	const { node, space, attachedEffects, slotRiders, nested, framed }: Props = $props();
	const layoutContext = getContextLayout();
	const appContext = getContextApp();

	// Per-node press (the two-button dialog primitive): a node carrying `pressAction` inside a
	// `componentInstance` becomes an interactive hit surface routing its press to the instance's
	// action of that name (via the component-press context `<ComponentInstance>` provides). Init-
	// stable, like the param reads. No provider (a top-level scene node) OR no `pressAction` ⇒ the
	// interactive attributes below stay `undefined` ⇒ `propsSyncEffect` skips them ⇒ the default
	// container behaviour, byte-identical to today (parity).
	const componentPress = getComponentPress();
	const isPressTarget = !!node.pressAction && !!componentPress;
	const onNodePress = () => {
		if (node.pressAction) componentPress?.(node.pressAction);
	};

	// Listeners (Rive plan Phase 6): pointer events on this node act on its owning instance — only a
	// node of that instance's own def that carries `on` reads the context, so every other node is
	// untouched (parity). Init-stable, like the press target: a keyed node never swaps its listeners.
	// A hover-only node keeps the default cursor but, as any hit surface, takes the pointer from what
	// lies beneath it; `up` fires over the node only (as Rive's does): a release outside it is a
	// `leave`. Order against a press on the same node: events bubble from the deepest node, so a
	// `pressAction` container's press runs before the wrapper's `up`, and the art-button surface
	// around the whole instance after it.
	const listeners = untrack(() => node.on);
	const componentListen = listeners?.length ? getComponentListen() : undefined;
	const listen = componentListen?.owns(untrack(() => node.id)) ? componentListen : undefined;
	const listenerCursor = listeners?.some((l) => l.event !== 'enter' && l.event !== 'leave')
		? 'pointer'
		: undefined;
	// The pointer (game-families §3.2, P10.4): every listener event carries where the pointer is, in
	// the instance's space (`componentPointer.ts`). Only a node listening for `move` takes
	// `pointermove`, and only one listening for a drag or a swipe follows its press off the node
	// (`globalpointermove`, `pointerupoutside`); every other wrapper gets exactly today's handlers.
	const gesture = listen
		? new PointerGesture((event, at) => listen.listen(node, event, at))
		: undefined;
	const hovers = !!listen && !!listeners?.some((l) => l.event === 'move');
	const tracks =
		!!listen &&
		!!listeners?.some((l) => ['dragStart', 'drag', 'dragEnd', 'swipe'].includes(l.event));
	// A press released off the node must still end, so that a later reading's dx / dy is 0 again:
	// a hover or a pointer payload listens for that release too.
	const releasesOff =
		tracks ||
		hovers ||
		(!!listen &&
			!!listeners?.some(
				(l) =>
					l.action.kind === 'track' ||
					(l.action.kind === 'raise' &&
						Object.values(l.action.payload ?? {}).some(
							(v) => typeof v === 'object' && 'pointer' in v,
						)),
			));
	const pointerLocal = (e: FederatedPointerEvent) => listen!.local(e.global);

	// ALIGN TARGET (game-families §3.2): a node an Align Target listener of its instance moves sits
	// where the pointer put it, in its parent's space. Asked once; every other node never reads it.
	const componentAlign = getComponentAlign();
	const alignParent = componentAlign?.targets(untrack(() => node.id))
		? getContextParent().parent
		: undefined;
	const alignTarget: ComponentAlignTarget | undefined = alignParent
		? {
				toLocal: (global) => alignParent.toLocal(global),
				position: (): PointerPoint => ({ x: posX, y: posY }),
			}
		: undefined;
	const alignedAt: (() => Partial<PointerPoint> | undefined) | undefined = alignTarget
		? componentAlign!.attach(
				untrack(() => node.id),
				alignTarget,
			)
		: undefined;
	if (alignTarget) {
		const alignId = untrack(() => node.id);
		onDestroy(() => componentAlign!.detach(alignId, alignTarget));
	}

	// A node is anchored under its id, which a Flow `elementEffect` can aim at, unless the id is a
	// reserved target (`reels`, `stage`, Shader Graph 8e): those always mean the reels and the whole
	// stage, so the node keeps its id but is not anchored under it. The reel grid keeps its anchor,
	// as before: it IS the reels.
	const ownAnchor =
		!isReservedElementFxId(untrack(() => node.id)) ||
		untrack(() => node.kind === 'reelGrid' || node.bind?.component === 'ReelGrid');

	// Element FX (`docs/design/element-fx.md`): a node carrying effects renders inside one extra
	// container they play on, which takes the node's `zIndex` so it sorts among its siblings as the
	// node did, and is anchored under the node id so a Flow `elementEffect` can aim at it. Read once:
	// a node that gains or loses effects would otherwise remount its art. None ⇒ no container
	// (parity). The reel grid draws nothing here: the game plays its effects on the reel stack.
	const elementFx =
		untrack(() => node.kind) === 'reelGrid'
			? []
			: readElementFxEntries(untrack(() => node.elementFx)).filter((e) => !e.disabled);

	// The hoisted tap-to-continue surface exposed by a `tapToContinue`-enabled
	// `componentInstance` child (see the componentInstance branch below). `undefined`
	// for every other node kind and every non-tap instance ⇒ nothing extra renders
	// (byte-identical parity).
	let instanceTap = $state<Snippet | undefined>(undefined);

	// Signal-driven cue overrides (§8.5) — a rig's animation or a flipbook's clip. `undefined`
	// when this node has no `componentInstance` ancestor providing the context; the node then
	// falls back to `sceneSigAnim` below.
	const signalAnims = getComponentSignalAnims();
	// SCENE-LEVEL cue receiver — the fallback for a cued node placed DIRECTLY in a screen, with no
	// `componentInstance` ancestor to own a signal bus. Until this existed, `cues[]` on such a
	// node was inert (the context was `undefined`, so nothing ever subscribed), which meant a
	// character dropped on a scene could not react to anything: authoring a cue for it required
	// first turning it into a component. This subscribes the node's OWN cues and holds the latest
	// fire, so the same `cues[]` field works in both places, for BOTH cued kinds — a rig swaps
	// animation, a flipbook swaps clip.
	//
	// Deliberately narrower than the instance bus: no `completeSignal` is carried (there is no
	// per-instance fired-signal bus out here to fire it ON, so `hiddenUntilSignal` /
	// `tapArmAfterSignal` have no provider either — see `firedSignals` below), and cues are the
	// only consumer. An instance-provided map always WINS, so a cued node inside a component keeps
	// exactly today's path and this effect returns immediately.
	let sceneSigAnim = $state<ComponentSignalAnim | undefined>(undefined);
	let sceneFire = 0;
	// RESTART IN PLACE (`<FlowV2Mount screenSlot>`): each new play of the screen's timeline changes
	// this key, and the node starts again as a fresh mount would — no cue held, no count-up target,
	// its subscriptions made again (they re-seed), its clocks (effects, flipbooks, Element FX, a coded
	// part that does not restart itself) mounted afresh. Off such a screen it never changes.
	const restart = getContextRestart();
	// The screen this node is mounted in, which tags its cue subscriptions (`componentSignalListeners`).
	const hostSceneId = getSceneIdContext();
	// A screen mounted ahead of its first show (`<LayoutScene dormant>`): its coded parts and Element
	// FX mount at that show, as they would with the screen.
	const dormant = getContextDormant();
	onRestart(restart, () => {
		sceneSigAnim = undefined;
		countUpTo = undefined;
	});
	$effect(() => {
		void restart?.();
		return untrack(() => {
			// An owning instance already drives this node — leave it alone (parity).
			if (signalAnims) return;
			// Only the two CUED kinds have a `cues` field at all; everything else exits untouched.
			if (node.kind !== 'spine' && node.kind !== 'flipbook') return;
			// Flatten both cue shapes to one subscription list HERE, where `node.kind` still narrows
			// the cue element type. A half-authored cue drives nothing, and the field that must be
			// present differs by kind: a rig cue names an `animation`, a flipbook cue a `clipId`.
			const subs: { signal: string; payload: ComponentCuePayload; loop?: boolean }[] =
				node.kind === 'spine'
					? (node.cues ?? [])
							.filter((c) => c.signal && c.animation)
							.map((c) => ({ signal: c.signal, payload: { animation: c.animation }, loop: c.loop }))
					: (node.cues ?? [])
							.filter((c) => c.signal && c.clipId)
							.map((c) => ({ signal: c.signal, payload: { clipId: c.clipId }, loop: c.loop }));
			if (!subs.length) return;
			const unsubs: (() => void)[] = [];
			for (const { signal, payload, loop } of subs) {
				unsubs.push(
					getComponentSignal(signal).subscribe(() => {
						// The monotonic token is what makes a REPEAT fire replay: re-firing the same cue
						// writes the same animation name, and `RigTrack`'s value comparison would
						// otherwise read "already playing" and leave a finished one-shot frozen. A
						// flipbook ignores the token — its textures come off the clip object — which is
						// why re-firing the clip already playing does not restart it (see `FlipbookCue`).
						sceneFire += 1;
						sceneSigAnim = { ...payload, loop, fire: sceneFire };
					}, hostSceneId),
				);
			}
			return () => {
				for (const unsub of unsubs) unsub();
			};
		});
	});
	// Button-state-driven rig-anim overrides — the interaction sibling of `signalAnims`.
	// `undefined` for a rig with no interactive `componentInstance` ancestor (parity).
	const stateAnims = getComponentStateAnims();
	// Per-instance RESTING rig overrides (default animation / loop / skin), keyed by
	// node id. `undefined` for a scene-level rig or a placement with no overrides — the
	// rig then uses its static def values (byte-identical parity).
	const rigRest = getComponentRigRest();
	// Fired-signal bus of the owning `componentInstance` (Invisible Flow — intro-complete
	// sequencing). `undefined` for a top-level scene node with no instance ancestor ⇒ the reveal
	// gate below stays OPEN and a rig `completeSignal` fires nothing (byte-identical parity).
	const firedSignals = getComponentFiredSignals();
	// The owning instance's signal scope (Phase 12a): an effect inside the red pot fires its event
	// layers on the red pot's events only. `undefined` outside a scoped instance ⇒ every event.
	const signalScope = getComponentSignalScope();
	// Reveal gate: a node with `hiddenUntilSignal` renders only once that component-scoped signal has
	// fired for the instance (e.g. show the free-spin amount + tap only AFTER a sibling rig's intro
	// completes). Reactive read of the instance's `counts` proxy, so it flips when the signal fires;
	// re-arms on a fresh mount (a new instance ⇒ empty counts). Unset ⇒ always revealed (parity).
	const revealed = $derived(
		!firedSignals || isNodeRevealed(node.hiddenUntilSignal, firedSignals.counts),
	);

	// Value bindings (Phase 12b): numbers that drive this node. The transform targets fold onto the
	// authored transform here, ONCE, so every branch below — and the bound / container / instance
	// wrappers — moves, scales, fades and hides with the value. A `visible` binding hides the way
	// every layout visibility does, by unmounting: shown again, a rig starts its animation and a
	// component fires `enter`. The other targets (fill, frame, scrub, bone) are read where their
	// branch renders. No bindings ⇒ `bound.outputs` is empty and `foldBoundTransform` hands back the
	// resolved transform itself (parity).
	// The owning instance's params, captured at init (context reads are init-only; the object's
	// getters stay live), for `{key}` placeholders and `param` inputs. The bindings themselves are
	// read once too: a runtime node never changes them, and which branches carry a mask or a pose
	// must not flip while the node lives (that would remount its art).
	const bindingParams = getComponentParams();
	// svelte-ignore state_referenced_locally
	const bindings = node.valueBindings;
	// Timeline NODE ACTOR (Rive plan §3.1): a `screen`-hosted cinematic playing this screen, or a
	// placed instance playing its def's timelines (Phase 4), may drive this node by name. Its keyed
	// channels join the node's value bindings as extra outputs, so the one fold below moves, fades,
	// reveals and holds a frame for both. A driver reaches only the nodes at its own nest depth
	// (`cinematicNodeContext`). Asked once: which channels a node takes must not flip while it
	// lives (a mask would remount its art). No driver ⇒ no timeline bindings ⇒
	// `allBindings`/`allOutputs` ARE the node's own (parity). The fold is `createNodeFold`, the one
	// `<DrivenEffectPlayer>` runs too; on an effect node it also yields the exposed parameters'
	// values (Invisible FX Step 2), only when the node sets or something drives one.
	const nodeDriver = getCinematicNodeDriver(getComponentNestState().depth);
	// svelte-ignore state_referenced_locally
	const timelineDrive = nodeDriver?.(node.id);
	// svelte-ignore state_referenced_locally
	const fold = createNodeFold(
		node,
		() => bindingParams,
		() => (node.kind === 'flipbook' ? flipbookClip?.frames?.length : undefined),
		timelineDrive,
		restart,
	);
	const { bound, allBindings, fxParamValues } = fold;
	// A bone-hosted effect (`attachedEffects`) has no view of its own: whether something sets or
	// drives its parameters is asked once per effect (`attachedEffectDrives`), and such an effect
	// mounts `<DrivenEffectPlayer>`, which runs the fold in its place.
	const attachedDrive = attachedEffectDrives(nodeDriver);
	const bindsTarget = (...targets: string[]): boolean =>
		allBindings?.some((binding) => targets.includes(binding.target)) ?? false;
	const frameBound = bindsTarget('frame');
	const fillBound = bindsTarget('fill');
	// A timeline's `animation` strip on a rig node poses the rig through the same
	// `<RigPose>` an `animTime` value binding does, so the strip's time reaches the rig the one way.
	const timelineScrubbed = !!timelineDrive?.channels.has('animTime');
	const poseBound = bindsTarget('animTime', 'bone') || timelineScrubbed;
	let lastTransform: ResolvedTransform | undefined;
	const transform = $derived.by(() => {
		const folded = foldBoundTransform(
			resolveTransform(node, layoutContext.stateLayoutDerived.layoutType()),
			allBindings,
			fold.allOutputs,
		);
		const tint = fold.timelineSample?.tint;
		lastTransform = stableTransform(
			lastTransform,
			tint === undefined ? folded : { ...folded, tint },
		);
		return lastTransform;
	});

	const Bound = $derived(node.bind ? getBoundComponent(node.bind.component) : undefined);
	const boundRestarts = $derived(!!node.bind && boundRestartsInPlace(node.bind.component));
	// The author's own nodes inside a coded part (Phase 12c): handed to the part as its `skin`
	// snippet, so the PART decides where they draw — a skinnable part draws them in place of its
	// coded drawing and keeps its behaviour; any other part ignores them, as it always has. A part
	// with no children gets no `skin` prop at all, so its props are exactly as before.
	const boundSkin = $derived(
		node.kind === 'container' && node.children.length > 0 ? { skin: authoredChildren } : {},
	);

	// A coded part with keyable parameters (`CODED_PART_PARAMS`) reads what drives them here; any
	// other part gets no such prop.
	const boundDrive = fxParamValues ? { driven: fxParamValues } : {};

	// Effective position — `screenAnchor` pins a `canvas`-space node to a window edge (x/y
	// then act as an offset from that edge); every other space uses x/y verbatim. Shared with
	// the editor via `anchoredPosition` so the two surfaces cannot disagree about where a node
	// sits — they did, and a `game`-space node carrying a `screenAnchor` silently rendered
	// off-screen in the game while the editor drew it in place.
	// On a `canvas` screen the edges are the layout's anchor frame (`framedPosition`).
	const pos = $derived.by((): { x: number; y: number } => {
		const layout = layoutContext.stateLayoutDerived;
		const canvas = layout.canvasSizes();
		const anchored = framed
			? framedPosition(transform, layout.anchorFrame(), framed, !!node.bind || gameFrameOverlay)
			: anchoredPosition(transform, space, canvas.width, canvas.height);
		const at = alignedAt?.();
		return at ? { x: at.x ?? anchored.x, y: at.y ?? anchored.y } : anchored;
	});
	// A projected world screen's top-level tilemap or spawn layer (P11.4) is drawn at its projected
	// place (its bound, timeline-driven position projected, so a binding moves it on the diamonds),
	// a tilemap by the projected world's own tilemap; anywhere else, or nested, as before.
	const projection = untrack(() => {
		const scope =
			node.kind === 'tilemap' || node.kind === 'spawnLayer' ? worldProjection() : undefined;
		return scope && (scope.tilemaps.has(node.id) || scope.layers.has(node.id)) ? scope : undefined;
	});
	const ProjectedTilemap = node.kind === 'tilemap' ? projection?.tilemap : undefined;
	const tilemapScale = $derived(
		node.kind === 'tilemap'
			? { x: Math.abs(transform.scale?.x ?? 1), y: Math.abs(transform.scale?.y ?? 1) }
			: undefined,
	);
	const posX = $derived(pos.x);
	const posY = $derived(pos.y);
	const projectedPos = $derived(projection ? projection.project(posX, posY) : undefined);

	// A componentInstance that HOSTS a board-relative overlay (the win / free-spin VISUALS,
	// catalog `space:'game'`) must be framed against the MAIN box even when the author drops it
	// on a `canvas`/`standard` screen — which provides NO game-space `<MainContainer>`. Without
	// this the game draws such an overlay at raw window pixels (smaller + offset to the upper-
	// left of the main-scaled board) while the Scene Editor previews it board-centred. We
	// re-apply the SAME main→window mapping `<MainContainer>` uses (and the editor mirrors via
	// `mainToWorld`/`mainScale`), so the overlay renders identically in both, in ANY screen
	// space. Gated to a non-`game`/non-`background` host scene (a `game` scene already frames
	// it; a `background` scene cover-fits) ⇒ every existing placement is byte-identical (parity).
	const hostedDef = $derived(
		node.kind === 'componentInstance' ? getComponent(node.componentId) : undefined,
	);
	const hostedSpace = $derived(hostedComponentSpace(hostedDef));
	// A node something can hide keeps its place among its siblings in a slot that stays mounted
	// (`needsHideSlot`). The listener and Element FX wrappers already stay mounted, so they are the
	// slot. Read once: a node gaining or losing the slot would remount its art.
	const hideSlot = untrack(
		() =>
			!listen &&
			!elementFx.length &&
			needsHideSlot(node, allBindings, !!firedSignals, hostedDef?.category === 'overlay'),
	);
	const gameFrameOverlay = $derived(
		hostedSpace === 'game' && space !== 'game' && space !== 'background',
	);
	const gameFrame = $derived.by(() => {
		if (!gameFrameOverlay) return undefined;
		return frameInDesignBox(transform, layoutContext.stateLayoutDerived.mainLayout());
	});
	// A componentInstance straight on a `background` screen that does not fill the window
	// (`coverFit: false`): placed in the layout's design box, the frame the editor shows it in, so it
	// lands and scales the same on a phone as on a desktop. A nested one sits in its parent's space.
	const placedFrame = $derived(
		space === 'background' && !nested && isPlacedInstance(node)
			? frameInDesignBox(transform, layoutContext.stateLayoutDerived.mainLayoutStandard())
			: undefined,
	);

	// `background`-space sprites/rig cover- or contain-fit the canvas, driven by the
	// SAME canonical doc readers the editor preview uses (`backgroundCoverScale` =
	// `scale.x`, default 1 = exact cover; `backgroundFit` = `'cover'`/`'contain'`,
	// default `'cover'`) so editor == game for any authored scale/fit. Both the sprite
	// and rig paths now compute a TRUE cover (max/min(targetW/artW, targetH/artH))
	// from the art's natural dimensions via the shared `coverTransform` — exactly what
	// the editor preview does. The rig path expresses it through `<RigProvider>`'s
	// `fit` (which `rigSizeScale` turns into the same uniform cover from
	// `skeleton.data` dims); the sprite path reads the loaded texture's natural size
	// and feeds the per-axis cover scale to the `<Sprite>`. A background skeleton is
	// authored around its own origin, matching apps/lines `Background.svelte`.
	const isBackground = $derived(space === 'background');
	// Per-node cover-fit opt-in (`node.coverFit`) for a sprite/rig/flipbook in a normal
	// `canvas`-space (flow-gated) scene: it runs the SAME cover path as `background`
	// space (target = the canvas/window, same cover inputs) but the scene stays flow-
	// gated (NOT a persistent background). `isCover` is the unified trigger every cover
	// derived below reads, so a `background` scene AND every non-cover node are byte-
	// identical to before (parity). Scoped to sprite/rig/flipbook — a `componentInstance`
	// cover stays `background`-only (see `bgComponent`), matching the editor toggle's scope.
	const isCanvasCoverFit = $derived(
		space === 'canvas' && node.coverFit === true && isCoverFitKind(node),
	);
	const isCover = $derived(isBackground || isCanvasCoverFit);
	const coversAnchorFrame = getCoversAnchorFrame();
	// What cover art fills: the window, or on a start-up screen the anchor frame.
	const coverFrame = $derived.by(() => {
		const layout = layoutContext.stateLayoutDerived;
		return coversAnchorFrame ? layout.anchorFrame() : { x: 0, y: 0, ...layout.canvasSizes() };
	});
	// Sprite + flipbook: the kinds whose cover is measured from ONE atlas texture, so both take
	// the identical `bgTexture` → `coverTransform` → `bg` path below. A rig covers through
	// `bgRigBox` and a componentInstance through `bgComponent` instead.
	const isCoverArtNode = $derived(isCoverArtKind(node));
	// The cover inputs are read per LAYOUT: each honours this bucket's `overrides[layoutType]`
	// (fit / coverScale / scale / anchor) before the base, so one background can fit on X for
	// desktop and on Y for portrait. Base-only docs resolve exactly as before (parity).
	const coverLayoutType = $derived(layoutContext.stateLayoutDerived.layoutType());
	const bgCoverScale = $derived(backgroundCoverScale(node, coverLayoutType));
	const bgStretch = $derived(backgroundCoverStretch(node, coverLayoutType));
	const bgFit = $derived(backgroundFit(node, coverLayoutType));
	// A cover node's anchor ALIGNS the fitted art in the window (0.5 = centred = every spawn's
	// default ⇒ parity); it is not a draw pivot, which is why every cover path still pins the
	// art's own pivot to 0.5 and lets `coverTransform` place the centre.
	const bgAnchor = $derived(backgroundCoverAnchor(node, coverLayoutType));
	// A background SPRITE / FLIPBOOK covers the canvas via a true `coverTransform` from the
	// loaded texture's NATURAL size (both axes) — never the old ratio-based
	// `normalBackgroundLayout`, which set only one axis and left a sprite's other axis
	// at natural pixels (PIXI's `width`/`height` setter only touches the matching
	// `scale` axis), visibly stretching whenever the configured `backgroundRatio` ≠ the
	// art's real aspect. The fitted cover lives entirely in `scale` (centred, origin
	// anchor 0.5), so `coverScale` zooms it and `stretchX/Y` stretch it — matching the
	// editor's 2D draw (`natural × scale`). Until the texture resolves, natural dims are
	// `0` and `coverTransform` falls back to a centred `coverScale × stretch`.
	const bgTexture = $derived.by(() => {
		if (!isCover || !isCoverArtNode) return undefined;
		const assets = appContext.stateApp.loadedAssets;
		const ref = node.kind === 'flipbook' ? flipbookCoverRef : spriteRef;
		const tex =
			(ref?.key ? assets?.[ref.key] : undefined) ??
			(ref?.fallbackKey ? assets?.[ref.fallbackKey] : undefined);
		return tex as unknown as { width?: number; height?: number } | undefined;
	});
	const bg = $derived.by(() => {
		if (!isCover || !isCoverArtNode) return undefined;
		const canvasBox = coverFrame;
		// A clip that declares a BOX covers by the BOX, not by whatever rect frame 0 packed to — the
		// same substitution `<Flipbook>` makes when it re-states the frames, kept in step here
		// because this cover is measured OUTSIDE that component, straight off `loadedAssets`.
		const clipBox = node.kind === 'flipbook' ? flipbookClip?.bounds : undefined;
		const natWidth = clipBox?.w ?? bgTexture?.width;
		const natHeight = clipBox?.h ?? bgTexture?.height;
		const artWidth = natWidth && natWidth > 0 ? natWidth : 0;
		const artHeight = natHeight && natHeight > 0 ? natHeight : 0;
		const cover = coverTransform({
			artWidth,
			artHeight,
			targetWidth: canvasBox.width,
			targetHeight: canvasBox.height,
			coverScale: bgCoverScale,
			stretchX: bgStretch.x,
			stretchY: bgStretch.y,
			fit: bgFit,
			anchorX: bgAnchor.x,
			anchorY: bgAnchor.y,
		});
		return {
			x: canvasBox.x + cover.x,
			y: canvasBox.y + cover.y,
			scale: { x: cover.scaleX, y: cover.scaleY },
		};
	});

	// A sized sprite/rig (explicit width/height) carries BOTH `width` and `scale`,
	// but pixi-svelte's `propsSyncEffect` assigns props in object-key order and
	// PIXI's `width`/`height` setters overwrite `scale.x`/`scale.y` — so `width`
	// applied after `scale` silently clobbers any editor resize that wrote `scale`.
	// The editor previews the displayed size as `width * scale`, so fold `scale`
	// INTO the dimensions here and feed the sprite `scale = 1` (undefined), making
	// `width`/`height` the single authority — "what you size in the editor" then
	// equals "what the game shows". Falls through to plain `scale` when no explicit
	// dimension is set (texture-natural sizing).
	const sizeScaleX = $derived(transform.scale?.x ?? 1);
	const sizeScaleY = $derived(transform.scale?.y ?? 1);
	// The owning instance's params (§13.2), read once per render; init-stable context.
	const componentParams = $derived(getComponentParams());
	const hasExplicitSize = $derived(transform.width !== undefined || transform.height !== undefined);
	const sizedWidth = $derived(
		transform.width !== undefined ? transform.width * sizeScaleX : undefined,
	);
	const sizedHeight = $derived(
		transform.height !== undefined ? transform.height * sizeScaleY : undefined,
	);
	const sizedScale = $derived(hasExplicitSize ? undefined : transform.scale);

	// A background RIG covers via pixi-svelte's `fit`: feed the full canvas box on
	// BOTH axes (× the cover multiplier) and the doc fit; `RigProvider`/`rigSizeScale`
	// turn that into a UNIFORM cover/contain from `skeleton.data` dims — true cover —
	// equalling `coverTransform` so the editor preview and the game agree. The free
	// per-axis stretch rides on the `scale` prop, which `BaseRigProvider` multiplies
	// onto the `fit` scale (`rig.scale.set(baseX * sizeScale.x, …)`), so default
	// stretch {1,1} is byte-identical to before.
	const bgRigBox = $derived.by(() => {
		if (!isCover || node.kind !== 'spine') return undefined;
		const c = coverFrame;
		return { width: c.width * bgCoverScale, height: c.height * bgCoverScale };
	});
	const bgRigScale = $derived(bgRigBox ? bgStretch : undefined);
	// The authored dims of a cover RIG's skeleton, resolved exactly as `<RigProvider>` does
	// (direct key, else the `…/spines/<bundle>/` prefix a doc stores). `rigSizeScale` fits the
	// rig from these same numbers, so measuring them here is what lets the anchor ALIGNMENT below
	// be computed outside the provider without the two disagreeing about the art's size.
	const bgRigData = $derived.by(() => {
		if (!isCover || node.kind !== 'spine') return undefined;
		const assets = appContext.stateApp.loadedAssets;
		const key = rigAssetKey ?? node.assetKey;
		const read = (k?: string) =>
			(k ? assets?.[k] : undefined) as { width?: number; height?: number } | undefined;
		const direct = read(key);
		if (direct) return direct;
		return read(key?.match(/(?:^|\/)spines\/(.+?)\/?$/)?.[1]);
	});
	// A cover rig is SIZED by `<RigProvider>`'s `fit` and drawn from its own origin, so the
	// anchor alignment can't ride in a position the provider computes — it is added to the rig's
	// own placement here, from the SAME `coverTransform` the sprite/component covers use. Undefined
	// (no shift) for a centred anchor or an unmeasured skeleton, so every existing doc is
	// byte-identical and a not-yet-loaded rig never jumps.
	const bgRigOffset = $derived.by(() => {
		if (!bgRigBox) return undefined;
		if (bgAnchor.x === 0.5 && bgAnchor.y === 0.5) return undefined;
		const artWidth = bgRigData?.width ?? 0;
		const artHeight = bgRigData?.height ?? 0;
		if (!(artWidth > 0) || !(artHeight > 0)) return undefined;
		const c = coverFrame;
		return coverAnchorOffset({
			artWidth,
			artHeight,
			targetWidth: c.width,
			targetHeight: c.height,
			coverScale: bgCoverScale,
			stretchX: bgStretch.x,
			stretchY: bgStretch.y,
			fit: bgFit,
			anchorX: bgAnchor.x,
			anchorY: bgAnchor.y,
		});
	});
	// A `coverFit` (canvas) rig CENTERS on the canvas — `RigProvider` places the skeleton
	// origin (the art is authored around it) at (x, y), so the cover must sit at the canvas
	// centre (the same point the sprite cover's `coverTransform` returns), NOT the node's
	// authored x/y. Without this a rig placed anywhere in a flow screen would render its
	// full-canvas fill offset by that position (editor centres it via `backgroundTransform`,
	// so the two would disagree).
	// Background rigs are LEFT on `posX`/`posY` (their authored-at-centre convention) —
	// `isCanvasCoverFit` is false for them, so this is undefined and the path is byte-identical —
	// unless a start-up screen holds them in the portrait column, whose centre they then take.
	const rigCoverCenter = $derived.by(() => {
		const inColumn = isBackground && (coverFrame.x > 0 || coverFrame.y > 0);
		if ((!isCanvasCoverFit && !inColumn) || node.kind !== 'spine') return undefined;
		const c = coverFrame;
		return { x: c.x + c.width / 2, y: c.y + c.height / 2 };
	});

	// Place a component-instance union box as a cover on the canvas. Shared by the BAKED box and
	// the measured-walk fallback so the two can never frame the same overlay differently — which is
	// also why the cover ANCHOR is threaded here and not at either call site: the baked box is the
	// path any re-saved doc takes, so an anchor applied to only one of them would align the same
	// backdrop differently depending on whether the editor had baked it.
	// `cover.x/y` is where the fitted art's CENTRE goes (the canvas centre, slid by the anchor
	// alignment); the container's children draw at their local coords, so the container is offset
	// until the union's local centre lands on it:
	// worldCentre = containerPos + unionLocalCentre * coverScale.
	const coverBoxTransform = (box: {
		minX: number;
		minY: number;
		width: number;
		height: number;
	}) => {
		const canvasBox = coverFrame;
		const cover = coverTransform({
			artWidth: box.width,
			artHeight: box.height,
			targetWidth: canvasBox.width,
			targetHeight: canvasBox.height,
			coverScale: bgCoverScale,
			stretchX: bgStretch.x,
			stretchY: bgStretch.y,
			fit: bgFit,
			anchorX: bgAnchor.x,
			anchorY: bgAnchor.y,
		});
		return {
			x: canvasBox.x + cover.x - (box.minX + box.width / 2) * cover.scaleX,
			y: canvasBox.y + cover.y - (box.minY + box.height / 2) * cover.scaleY,
			scale: { x: cover.scaleX, y: cover.scaleY },
		};
	};

	// A background COMPONENT INSTANCE covers the canvas as ONE composed unit: a
	// `componentInstance` placed in a `background`-space scene (e.g. a backdrop +
	// tumbleweed + windmill grouped in one prefab) cover-fits the window exactly like a
	// plain sprite/rig does, instead of rendering at its authored transform and
	// letterboxing. The component declares no design size, so we compute the union
	// bounding box of its `def.root` content (via the shared `componentDesignSize` — the
	// same union the editor previews), feed it to the SAME `coverTransform`, and place
	// the wrapping <Container> so that union's CENTRE lands on the canvas centre. The
	// component's children keep drawing at their authored LOCAL coords inside that
	// container. Sprite child sizes come from the loaded texture store (mirroring
	// `bgTexture`); a not-yet-loaded child is skipped (the box grows as assets resolve).
	// Gated on `isBackground && kind==='componentInstance'` AND a resolved box, so every
	// other placement keeps its authored transform byte-identically. An instance taken off the
	// fill (`coverFit: false`) is placed instead — see `placedFrame`.
	const bgComponent = $derived.by(() => {
		if (!isBackground || node.kind !== 'componentInstance') return undefined;
		if (!coversBackgroundWindow(node, !nested)) return undefined;
		// The editor's BAKED union (`node.coverBox`) is preferred over the walk below, because
		// the walk CANNOT see most of what the editor measured: its `intrinsic` sizes only a
		// sprite, so every rig / text / flipbook / nested-instance child is skipped, and a
		// component built from those alone measured `null` here and lost its cover entirely.
		// Baked box absent (a doc not re-saved since the bake shipped) ⇒ the walk, exactly as
		// before (parity).
		const baked = node.coverBox;
		if (baked && baked.width > 0 && baked.height > 0) return coverBoxTransform(baked);
		const def = getComponent(node.componentId);
		if (!def) return undefined;
		const assets = appContext.stateApp.loadedAssets;
		// Intrinsic size of a leaf child. Sprite: the loaded texture's natural size,
		// resolved by the SAME scoped→bare region/assetKey precedence a sprite node uses
		// (`parseScopedFrameRef` + editor-art namespacing). Rig: unmeasurable without a
		// live skeleton, so `null` (the union is driven by the dominant sprite art — the
		// full-bleed backdrop). Not-yet-loaded ⇒ `null` (skipped by the walk).
		const intrinsic = (n: LayoutNode): { w: number; h: number } | null => {
			if (n.kind !== 'sprite') return null;
			const scoped = parseScopedFrameRef(n.region);
			const region = scoped.region;
			const assetKey = scoped.assetKey ?? n.assetKey;
			const key =
				region && isManifestAssetKey(assetKey)
					? editorArtTextureKey(assetKey, region)
					: region || assetKey; // `||` not `??`: empty region falls through to assetKey (see spriteRef)
			const fallback = region && isManifestAssetKey(assetKey) ? region : undefined;
			const tex = ((key ? assets?.[key] : undefined) ??
				(fallback ? assets?.[fallback] : undefined)) as
				{ width?: number; height?: number } | undefined;
			if (!tex || !(tex.width && tex.width > 0) || !(tex.height && tex.height > 0)) return null;
			return { w: tex.width, h: tex.height };
		};
		const box = componentDesignSize(
			def,
			intrinsic,
			layoutContext.stateLayoutDerived.layoutType(),
			undefined,
		);
		if (!box) return undefined;
		return coverBoxTransform(box);
	});
	const instanceFrame = $derived(gameFrame ?? placedFrame ?? bgComponent);

	// Param threading (§13.2 / Phase B1) — TEXT branch only. When this text node
	// renders inside a `componentInstance` expansion that provides params, a
	// `paramBindings` entry overrides the bound field with the resolved param
	// value; an unbound field keeps the node's own static value. Parity: at the top
	// level (no provider) `getComponentParams()` is `{}` and `node.paramBindings` is
	// typically absent, so every existing doc renders byte-identical to today.
	// Wrong-primitive bound values are ignored (prefer the static value over a crash).

	// Rig-slot riders this rig hosts, grouped by the slot each rides — a
	// param-bound `rigSlot` resolves through the owning instance's params like any bound field.
	const slotRiderGroups = $derived(
		node.kind === 'spine' && slotRiders?.length ? groupSlotRiders(slotRiders, componentParams) : [],
	);
	// Phase B2 — VALUE feed. The bound `text` value may now be a NUMBER (the
	// `engineProvided` `value` param fed by `<ComponentInstance>`). A numeric bind
	// routes through `<ParamReadoutText>` (formatted + optional count-up); a STRING
	// bind passes through as in B1; an unbound text keeps `node.text`. `boundText`
	// is the raw resolved value; `numericValue` is set ONLY for the readout path, so
	// every non-numeric text node renders through the unchanged B1 `<Text>` below.
	const boundText = $derived(
		node.kind === 'text'
			? resolveBoundValue(node.paramBindings, 'text', componentParams)
			: undefined,
	);
	// Timeline `text` track (Rive plan §8): count up to a number, or switch to one of this node's
	// own strings. A count-up's keys are SHARES of a value source when the track names one (`to`),
	// read live, so a timeline counts up to "the win" without knowing it.
	const timelineText = $derived(fold.timelineSample?.text);
	// A `keyed` Element FX entry sits where the timeline driving this node poses it (its `efx:`
	// channels, a state-machine blend included). Read by the effect on the ticker, not tracked.
	const elementFxPose = (
		entryId: string,
	): { progress?: number; intensity?: number } | undefined => {
		const sample = fold.timelineSample as Record<string, unknown> | undefined;
		const progress = sample?.[elementFxProgressChannel(entryId)];
		if (typeof progress !== 'number') return undefined;
		const intensity = sample?.[elementFxIntensityChannel(entryId)];
		return { progress, intensity: typeof intensity === 'number' ? intensity : undefined };
	};
	const textTrack = timelineDrive?.textTrack;
	let countUpTo = $state<number | undefined>(undefined);
	if (textTrack?.to) {
		const source = getComponentValueSource(textTrack.to);
		$effect(() => {
			void restart?.();
			return source?.subscribe((value) => {
				countUpTo = typeof value === 'number' ? value : Number(value) || 0;
			});
		});
	}
	const timelineCount = $derived.by(() => {
		if (timelineText?.mode !== 'countUp') return undefined;
		if (!textTrack?.to) return timelineText.value;
		return countUpTo === undefined ? undefined : timelineText.value * countUpTo;
	});
	const timelineKey = $derived.by(() => {
		if (timelineText?.mode !== 'switchKey') return undefined;
		return textNodeStrings(node).includes(timelineText.key) ? timelineText.key : undefined;
	});
	const numericValue = $derived(
		timelineCount ?? (typeof boundText === 'number' ? boundText : undefined),
	);
	// Localization (§18): the FINAL string — static `node.text` or a string param
	// bind — runs through the game-registered text resolver, so any text field may
	// be a localization key. Unknown keys / no resolver render the literal (parity).
	const resolvedText = $derived.by(() => {
		if (node.kind !== 'text') return undefined;
		const raw = timelineKey ?? (typeof boundText === 'string' ? boundText : node.text);
		const words = resolveLocalizedText(raw);
		return typeof boundText === 'string' ? words : fillTextParams(words, componentParams);
	});
	// Author-set count-up flag (§13.2): read from the resolved params; absent ⇒ snap.
	// SUPPRESSED when the bound source is SELF-ANIMATED (`valueSelfAnimated`, forwarded by
	// `<ComponentInstance>` for a live count-up tween like `winCountUpAmount` /
	// `freeSpinOutroTotalWin`): the readout then snaps to the live value each frame instead of
	// running a SECOND, lagging tween on top — so the count-up still looks smooth (the source
	// animates it) AND a tap-to-skip / round-slam that snaps the source shows the final total
	// instantly. A plain source ⇒ `countUp` behaves exactly as before (parity).
	const countUp = $derived(
		componentParams['countUp'] === true && componentParams['valueSelfAnimated'] !== true,
	);
	// Numeric readout format: the value SOURCE's own formatter when the game
	// registered one (forwarded by `<ComponentInstance>` as `valueFormat` — e.g.
	// currency for balance/bet/win), so a plain `text` node bound to `value` renders
	// like the coded readout. Falls back to a thousands-grouped integer when no
	// source formatter is present (parity). Cached formatter instance.
	const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
	const formatValue = (value: number) => {
		// A count-up names the engine value source whose formatter it reads like (`win`, `balance`).
		const timelineFormat =
			timelineCount !== undefined && textTrack?.format
				? getComponentValueSource(textTrack.format)?.format
				: undefined;
		if (timelineFormat) return timelineFormat(value);
		const fmt = componentParams['valueFormat'];
		return typeof fmt === 'function'
			? (fmt as (v: number) => string)(value)
			: numberFormat.format(value);
	};
	const resolvedStyle = $derived.by(() => {
		if (node.kind !== 'text') return undefined;
		const fontFamily = resolveBoundValue(node.paramBindings, 'style.fontFamily', componentParams);
		const fontSize = resolveBoundValue(node.paramBindings, 'style.fontSize', componentParams);
		const fill = resolveBoundValue(node.paramBindings, 'style.fill', componentParams);
		const align = resolveBoundValue(node.paramBindings, 'style.align', componentParams);
		const verticalAlign = resolveBoundValue(
			node.paramBindings,
			'style.verticalAlign',
			componentParams,
		);
		const wordWrapWidth = resolveBoundValue(
			node.paramBindings,
			'style.wordWrapWidth',
			componentParams,
		);
		const overrides: Partial<TextStyle> = boundTextOutline(node.paramBindings, componentParams);
		if (typeof wordWrapWidth === 'number' && wordWrapWidth > 0)
			overrides.wordWrapWidth = wordWrapWidth;
		if (typeof fontFamily === 'string') overrides.fontFamily = fontFamily;
		if (typeof fontSize === 'number') overrides.fontSize = fontSize;
		if (typeof fill === 'number') overrides.fill = fill;
		if (typeof align === 'string') overrides.align = align as TextStyle['align'];
		if (typeof verticalAlign === 'string')
			overrides.verticalAlign = verticalAlign as TextStyle['verticalAlign'];
		// Per-layoutType text-STYLE override (per-ratio font size, colour, …): the base
		// `style` with `node.overrides[layoutType].style` merged on, reactive to the current
		// layoutType so it re-resolves when the device rotates. The bound-param `overrides`
		// still win — a Text Box whose `fontSize` is param-bound varies per ratio via the
		// PARAM override (see `<ComponentInstance>`), not this raw-style patch. No override ⇒
		// a copy of the base style (parity).
		const base = resolveOverrideTextStyle(node, layoutContext.stateLayoutDerived.layoutType());
		// ALWAYS a fresh object (never `node.style` by reference — `resolveOverrideTextStyle`
		// guarantees it): the editor mutates style fields in place (`node.style.fontFamily = …`),
		// and pixi's `<Text>` only re-syncs its `style` when the OBJECT REFERENCE changes
		// (`propsSyncEffect` reads `props.style`, not its fields). The spread yields a fresh
		// object on each style change AND deep-reads every field, so the `$derived` also re-runs
		// on an in-place edit. `node.style` undefined ⇒ `{}` (default style — visually parity).
		return drawnTextStyle({ ...base, ...overrides }, node.paramBindings, componentParams);
	});
	// Text-box dims (§text-box model): a text node's box `width`/`height`/`autoFit` may come
	// from param bindings (the parametric Text Box binds them to per-instance params) OR the
	// node's own transform. A numeric readout and a plain text node both read these, so the
	// box reaches the count-up path too. Unbound + unset ⇒ undefined ⇒ auto-size (parity).
	const boundBoxWidth = $derived(
		node.kind === 'text'
			? resolveBoundValue(node.paramBindings, 'width', componentParams)
			: undefined,
	);
	const boundBoxHeight = $derived(
		node.kind === 'text'
			? resolveBoundValue(node.paramBindings, 'height', componentParams)
			: undefined,
	);
	const boundAutoFit = $derived(
		node.kind === 'text'
			? resolveBoundValue(node.paramBindings, 'autoFit', componentParams)
			: undefined,
	);
	const textBoxWidth = $derived(
		typeof boundBoxWidth === 'number' ? boundBoxWidth : transform.width,
	);
	const textBoxHeight = $derived(
		typeof boundBoxHeight === 'number' ? boundBoxHeight : transform.height,
	);
	const textAutoFit = $derived(
		typeof boundAutoFit === 'boolean'
			? boundAutoFit
			: node.kind === 'text' && node.autoFit === true,
	);
	const boundPadding = $derived(
		node.kind === 'text'
			? resolveBoundValue(node.paramBindings, 'padding', componentParams)
			: undefined,
	);
	const textPadding = $derived(
		typeof boundPadding === 'number'
			? boundPadding
			: node.kind === 'text'
				? node.padding
				: undefined,
	);
	const textHasBox = $derived(typeof textBoxWidth === 'number' && textBoxWidth > 0);
	// Sprite param bindings (§13.2): a `componentInstance` may drive a sprite's
	// texture (`region`/`assetKey`) + `tint` from params, so ONE prefab renders a
	// different icon / colour per instance. Unbound sprites (and any sprite outside a
	// component instance) keep their static values — byte-identical parity.
	const boundRegion = $derived(
		node.kind === 'sprite'
			? resolveBoundValue(node.paramBindings, 'region', componentParams)
			: undefined,
	);
	const boundAssetKey = $derived(
		node.kind === 'sprite'
			? resolveBoundValue(node.paramBindings, 'assetKey', componentParams)
			: undefined,
	);
	const boundTint = $derived(
		node.kind === 'sprite'
			? resolveBoundValue(node.paramBindings, 'tint', componentParams)
			: undefined,
	);
	// Rig param binding (§13.2, the rig analogue of the sprite `assetKey` bind): a
	// `componentInstance` may drive a rig's SOURCE bundle from a `spine`-kind param, so
	// one prefab renders a different rig per instance (e.g. a button whose rig background
	// is swapped per placement). The instance's rig picker stores the bundle NAME (its
	// last path segment), which `RigProvider` resolves the same as a bundle key (games
	// register a rig under that plain name). An unbound rig, an outside-instance rig,
	// or an unset param (empty) all fall back to the node's static `assetKey` — parity.
	const boundRigAssetKey = $derived(
		node.kind === 'spine'
			? resolveBoundValue(node.paramBindings, 'assetKey', componentParams)
			: undefined,
	);
	const rigAssetKey = $derived(
		typeof boundRigAssetKey === 'string' && boundRigAssetKey
			? boundRigAssetKey
			: node.kind === 'spine'
				? node.assetKey
				: undefined,
	);
	// Rig ANIMATION + LOOP param binding (the playback siblings of the `assetKey` bind above): a
	// `componentInstance` may drive a rig node's resting animation / loop from params, so a
	// prefab plays a per-instance clip on a per-instance rig (e.g. the feature card's `spineKey` +
	// `spineAnimation`). An unbound field, an outside-instance rig, or an empty/wrong-type param
	// all fall back to the node's static `defaultAnimation`/`loop` (resolved in the rig block
	// below alongside the per-instance `rigRest` override) — byte-identical parity.
	const boundRigAnimation = $derived(
		node.kind === 'spine'
			? resolveBoundValue(node.paramBindings, 'defaultAnimation', componentParams)
			: undefined,
	);
	const boundRigLoop = $derived(
		node.kind === 'spine'
			? resolveBoundValue(node.paramBindings, 'loop', componentParams)
			: undefined,
	);
	// A sprite resolves its texture by `region` (a frame in a loaded sheet) or, when
	// region-less (a standalone image), by `assetKey`. Editor-art frames are ALSO
	// registered scoped by their manifest (`<assetKey>::<region>`), so a node bound
	// to one sheet can't pick up an identically-named frame from another. We look up
	// the scoped key first and fall back to the bare region (parity for game-bundled
	// sheets + any registration predating the namespacing).
	const spriteRef = $derived.by(() => {
		if (node.kind !== 'sprite') return undefined;
		const rawRegion = typeof boundRegion === 'string' ? boundRegion : node.region;
		const rawAssetKey = typeof boundAssetKey === 'string' ? boundAssetKey : node.assetKey;
		// An atlas-scoped image-param value (`<assetKey>::<region>`, from the region
		// picker) pins the atlas, so a region name packed by several atlases resolves to
		// the picked one instead of whichever sheet loaded last. A legacy bare name keeps
		// `assetKey` from the node (parity).
		const scoped = parseScopedFrameRef(rawRegion);
		const region = scoped.region;
		const assetKey = scoped.assetKey ?? rawAssetKey;
		if (region && isManifestAssetKey(assetKey)) {
			return { key: editorArtTextureKey(assetKey, region), fallbackKey: region };
		}
		// `||`, not `??`: an EMPTY region (`''`, the normalized value when the frame
		// param/binding is unset — see `parseScopedFrameRef`) is not nullish, so `??`
		// would keep the empty region and SHADOW the whole-texture `assetKey`. A sprite
		// binding both an atlas-frame param and a whole-texture param (e.g. the feature
		// card's icon → `iconFrameImage`/`iconKey`) must fall through to `assetKey` when
		// the frame is empty. Falsy region ⇒ use assetKey; a set region still wins.
		return { key: region || assetKey, fallbackKey: undefined };
	});
	const spriteKey = $derived(spriteRef?.key);
	const spriteFallbackKey = $derived(spriteRef?.fallbackKey);
	// A timeline's `tint` channel wins over a param-bound tint: it is the animation playing now.
	const spriteTint = $derived(
		fold.timelineSample?.tint ?? (typeof boundTint === 'number' ? boundTint : transform.tint),
	);
	// `keepAspect`: the sized box is a BOUNDING box the frame fits inside (pixi-svelte `contain`),
	// so a per-instance frame of another shape is not stretched. Unset ⇒ stretch (parity).
	const spriteContain = $derived(
		node.kind === 'sprite' && node.keepAspect === true && node.boxFit === undefined,
	);

	// A `rect` is a vector flat fill (pixi `Graphics` rect) — it scales losslessly,
	// so a full-screen dim sized large stays crisp. Its size is the node's own
	// `width`/`height` (an editor resize writes a per-layoutType override that
	// `resolveTransform` surfaces as `transform.width`/`height`, taking precedence).
	// As with the sprite path, `scale` is folded INTO the dimensions so "what you
	// size in the editor" equals "what the game shows" — the displayed size is
	// `width * scale` — and the `<Rectangle>` runs at scale 1. Default anchor `{0,0}`
	// (top-left) matches the sprite branch: a rect at `(0,0)` fills from the canvas
	// origin; a centred full-screen dim simply sets anchor `{0.5,0.5}`.
	const rectWidth = $derived(
		node.kind === 'rect' ? (transform.width ?? node.width) * sizeScaleX : 0,
	);
	const rectHeight = $derived(
		node.kind === 'rect' ? (transform.height ?? node.height) * sizeScaleY : 0,
	);
	// A `rect` placed straight on a `background` screen covers the window like the background art
	// does, measured from its own width × height (no texture), with the same fit / cover scale /
	// stretch / align inputs — so a full-screen fill reaches every edge of a window larger than the
	// bucket it was sized in. Drawn from its centre; the size carries the per-axis cover scale. A
	// nested rect keeps its box, as the editor draws it (`coversBackgroundWindow`); any other space
	// ⇒ `undefined` ⇒ the authored box above.
	const rectCover = $derived.by(() => {
		if (!isBackground || node.kind !== 'rect' || !coversBackgroundWindow(node, !nested)) {
			return undefined;
		}
		const canvasBox = coverFrame;
		const width = transform.width ?? node.width;
		const height = transform.height ?? node.height;
		const cover = coverTransform({
			artWidth: width,
			artHeight: height,
			targetWidth: canvasBox.width,
			targetHeight: canvasBox.height,
			coverScale: bgCoverScale,
			stretchX: bgStretch.x,
			stretchY: bgStretch.y,
			fit: bgFit,
			anchorX: bgAnchor.x,
			anchorY: bgAnchor.y,
		});
		return {
			x: canvasBox.x + cover.x,
			y: canvasBox.y + cover.y,
			width: width * cover.scaleX,
			height: height * cover.scaleY,
		};
	});
	// A param-bound fill / border colour. Unbound ⇒ the node's own `color` (parity).
	const boundRectColor = $derived(
		node.kind === 'rect'
			? resolveBoundValue(node.paramBindings, 'color', componentParams)
			: undefined,
	);
	const rectColor = $derived(
		node.kind === 'rect'
			? typeof boundRectColor === 'number'
				? boundRectColor
				: (node.color ?? 0xffffff)
			: 0xffffff,
	);
	const boundRectBorderColor = $derived(
		node.kind === 'rect'
			? resolveBoundValue(node.paramBindings, 'borderColor', componentParams)
			: undefined,
	);
	// The rounded / bordered rect — only on a rect that sets them, so every other
	// rect hands `<Rectangle>` exactly the props it did (its defaults draw a square, borderless fill).
	const rectShape = $derived.by(() => {
		if (node.kind !== 'rect') return {};
		const shape: {
			borderRadius?: number;
			borderWidth?: number;
			borderColor?: number;
			backgroundAlpha?: number;
			shape?: RectShape;
			slices?: number;
		} = {};
		if (node.shape !== undefined) {
			shape.shape = node.shape;
			const slices = resolveBoundValue(node.paramBindings, 'slices', componentParams);
			shape.slices = typeof slices === 'number' ? slices : node.slices;
		}
		if (node.borderRadius !== undefined) shape.borderRadius = node.borderRadius;
		if (node.fillAlpha !== undefined) shape.backgroundAlpha = node.fillAlpha;
		if (node.borderWidth !== undefined) {
			shape.borderWidth = node.borderWidth;
			shape.borderColor =
				typeof boundRectBorderColor === 'number' ? boundRectBorderColor : (node.borderColor ?? 0);
		}
		return shape;
	});
	// A container's param-bound `tint`. Unbound ⇒ `undefined`, which the container never receives.
	const containerTint = $derived.by(() => {
		if (node.kind !== 'container') return undefined;
		const bound = resolveBoundValue(node.paramBindings, 'tint', componentParams);
		return typeof bound === 'number' ? bound : undefined;
	});

	/**
	 * The node's PixiJS blend mode (`undefined` for `normal`, so `propsSyncEffect` skips the prop
	 * entirely and an un-blended node takes the byte-identical parity path). Passed alongside
	 * `alpha` on the branches that can actually blend — sprite, flipbook, and the effect's wrapper
	 * container, which is what makes a whole particle effect blend as ONE (pixi inherits
	 * `groupBlendMode` down the subtree) rather than per particle sprite.
	 *
	 * NOT the rig branch. A Pixi blend cannot reach skeleton geometry: `RigPipe.addRenderable`
	 * batches every slot with the SLOT's own blend and never calls `renderPipes.blendMode`, nor
	 * reads `groupBlendMode` — so `rig.blendMode` and a blended wrapper are both no-ops. Verified
	 * in a running game (`multiply` pixel-identical to `normal`). Rig art blends per slot,
	 * authored in the Rigger; the editor drops the control for `spine` to match.
	 */
	const blendMode = $derived(pixiBlendMode(transform.blendMode));

	/**
	 * The registered clip for a `flipbook` node, with this PLACEMENT's playback overrides folded in
	 * (`fps` / `loop` / `direction` / `flipX` / `flipY`).
	 *
	 * FOLDED, not passed alongside: `<Flipbook>` reads playback off the clip object it is given, so
	 * an override that travelled as a separate prop would give the renderer two sources for one
	 * answer — and the walk (`direction`) has to be applied where the frames are resolved anyway.
	 *
	 * A `$derived`, not an inline expression in the markup, because identity matters downstream:
	 * `<Flipbook>` derives its texture array from this object, and a fresh object on every render
	 * re-derives that array — which used to re-assign `AnimatedSprite.textures` and stop playback
	 * dead (PIXI's setter calls `gotoAndStop(0)`). The `AnimatedSprite` fix makes that harmless,
	 * but there is no reason to rebuild the clip when nothing about it changed. Returns the
	 * REGISTERED object untouched when the placement overrides nothing — the common case.
	 */
	/** Last folded clip + the inputs that produced it — see the identity note in the derived below. */
	let foldCache: { key: string; clip: ReturnType<typeof resolveFlipbook> } | undefined;
	const flipbookClip = $derived.by(() => {
		if (node.kind !== 'flipbook') return undefined;
		// An active CUE swaps which clip plays (the flipbook twin of a rig cue overriding
		// `defaultAnimation`) — from the owning instance's map, else this node's own scene-level
		// subscription. No cue has fired ⇒ the node's authored `clipId`, byte-identical to before.
		// A dangling cue `clipId` resolves to nothing, so it falls back to the resting clip rather
		// than blanking the node.
		const cued = signalAnims?.[node.id] ?? sceneSigAnim;
		const cuedClip = cued?.clipId ? resolveFlipbook(cued.clipId) : undefined;
		const clip = cuedClip ?? resolveFlipbook(node.clipId);
		if (!clip) return undefined;
		// The precedence lives in `registerFlipbooks` — a symbol cell folds the same block, and
		// two copies of "override ?? clip" are two chances to disagree about whether an explicit
		// `false` means "off" or "inherit". A placement folds `loop` too: it passes no `loop`
		// prop, so the clip's own value IS the answer for it.
		//
		// While a CUE drives the clip, `loop` is the cue's alone — it does NOT fall through to the
		// placement's. The placement's `loop` is a statement about the RESTING clip, and the editor
		// draws an unset cue loop as "clip default (loop|once)" reading the TARGET clip's own value.
		// Falling through would make that label lie in the one configuration it matters: a node set
		// to "play once" for its resting clip, cueing a clip authored to loop, left on clip-default
		// would freeze on the spin clip's last frame while the menu promised a loop.
		const loop = cuedClip ? cued?.loop : node.loop;
		// Identity is the contract with `<Flipbook>`: it derives its texture array from this object,
		// and for a clip with `bounds` that array is fresh `Texture` instances — which `AnimatedSprite`
		// detects as changed frames and answers with `gotoAndPlay(0)`. A cue re-fire bumps only the
		// `fire` token, so a naive fold would hand over a new object every time.
		//
		// Whether that restart is wanted depends on what the cue IS, so the fire token is part of the
		// key for a ONE-SHOT and not for a held LOOP:
		//  - a held loop re-cued mid-feature (free spins fire the spin cue once per SPIN while the
		//    idle cue fires once per ROUND) must not visibly rewind to frame 0 on every spin;
		//  - a one-shot burst re-fired is asking to play AGAIN, exactly as a rig cue replays off
		//    its own token — without the token it would sit dead on its last frame forever.
		// `foldFlipbookPlayback` resolves `override.loop ?? clip.loop`, and an unset answer plays as
		// a loop, so that is the effective test.
		const loops = (loop ?? clip.loop ?? true) !== false;
		const replay = loops ? '' : `|${cued?.fire ?? 0}`;
		// A `frame` value binding names a frame of the clip AS AUTHORED, so a frame-bound node walks
		// its clip forward — frame 3 is the third frame drawn, whatever direction it would play in.
		const direction = frameBound ? 'forward' : node.direction;
		const key = `${clip.id}|${loop}|${node.fps}|${direction}|${node.flipX}|${node.flipY}${replay}`;
		if (foldCache?.key === key) return foldCache.clip;
		const folded = foldFlipbookPlayback(clip, {
			fps: node.fps,
			loop,
			direction,
			flipX: node.flipX,
			flipY: node.flipY,
		});
		foldCache = { key, clip: folded };
		return folded;
	});

	/**
	 * Texture keys for a COVERING flipbook's sizing frame — its FIRST frame, resolved with the
	 * same scoped→bare precedence `<Flipbook>`'s `resolveClipFrames` uses, so the cover measures
	 * the very texture that plays.
	 *
	 * First frame, not the playing one: frames of a clip rarely share a trim rect, and a cover
	 * recomputed per frame would pulse the backdrop `fps` times a second. It is also the frame the
	 * editor sizes off (`EditorCanvas.naturalSize`), so the preview and the game agree. Undefined
	 * for a non-cover / non-flipbook node ⇒ the sprite path is byte-identical (parity).
	 */
	const flipbookCoverRef = $derived.by(() => {
		const clip = flipbookClip;
		if (!isCover || node.kind !== 'flipbook' || !clip) return undefined;
		const first = clip.frames?.[0];
		if (!first) return undefined;
		const parsed = parseScopedFrameRef(first);
		const sheet = parsed.assetKey ?? clip.assetKey;
		return {
			key: isManifestAssetKey(sheet) ? editorArtTextureKey(sheet, parsed.region) : undefined,
			fallbackKey: parsed.region,
		};
	});

	/**
	 * The value-binding outputs one branch each reads (the transform ones are folded above): a `fill`
	 * reveal masks a sprite / flipbook / rect, a `frame` holds a flipbook on one frame, an `animTime`
	 * scrub and a `bone` offset ride a rig. All empty for an unbound node (parity).
	 */
	const fill = $derived(boundFillShare(allBindings, fold.allOutputs));
	const heldFrame = $derived(boundFrameOutput(allBindings, fold.allOutputs));
	const ownScrubs = $derived(boundScrubs(bindings, bound.outputs));
	const timelineStrip = $derived(timelineScrubbed ? fold.timelineSample?.animTime : undefined);
	const boneOffsets = $derived(boundBoneOffsets(bindings, bound.outputs));

	/** A loaded texture's natural size, by the scoped key then the bare fallback (the sprite rule). */
	const textureSize = (
		key?: string,
		fallbackKey?: string,
	): { w: number; h: number } | undefined => {
		const assets = appContext.stateApp.loadedAssets;
		const tex = ((key ? assets?.[key] : undefined) ??
			(fallbackKey ? assets?.[fallbackKey] : undefined)) as
			{ width?: number; height?: number; trim?: { width: number; height: number } } | undefined;
		// A sliced sprite draws its kept art (`sliceArt`), not its declared box.
		if (node.kind === 'sprite' && node.slice && tex?.trim)
			return { w: tex.trim.width, h: tex.trim.height };
		return tex?.width && tex.height ? { w: tex.width, h: tex.height } : undefined;
	};

	// A sprite's `boxFit` picks which axes of its box the art fills; absent ⇒ the box as before.
	const spriteFit = $derived(
		node.kind === 'sprite' && node.boxFit && !bg
			? spriteBoxFitSize(
					node.boxFit,
					transform,
					{ x: sizeScaleX, y: sizeScaleY },
					textureSize(spriteKey, spriteFallbackKey),
				)
			: undefined,
	);
	const spriteWidth = $derived(spriteFit ? spriteFit.width : sizedWidth);
	const spriteHeight = $derived(spriteFit ? spriteFit.height : sizedHeight);
	const spriteScale = $derived(spriteFit ? undefined : sizedScale);

	/**
	 * The rect a live `fill` reveals, in the node's local space — measured from the size the branch
	 * draws: its explicit width/height (scale folded in), else the art's natural size × scale. A
	 * clip's box, when it declares one, is its natural size (what `<Flipbook>` sizes by), and a
	 * mirrored clip spans its anchor the other way (`<AnimatedSprite>` flips by the sign of its
	 * scale, about the anchor). Undefined until the source reports and until the art has a size:
	 * the mask is then off and the node draws whole, as authored. Never on a cover node (the cover
	 * owns its size).
	 */
	const fillRect = $derived.by(() => {
		if (!fill || bg) return undefined;
		if (node.kind === 'rect') {
			return fillMaskRect(
				rectWidth,
				rectHeight,
				transform.anchor ?? { x: 0.5, y: 0.5 },
				fill.share,
				fill.direction,
			);
		}
		let natural: { w: number; h: number } | undefined;
		if (node.kind === 'sprite') natural = textureSize(spriteKey, spriteFallbackKey);
		else if (node.kind === 'flipbook') {
			const clip = flipbookClip;
			const box = clip?.bounds;
			if (box && box.w > 0 && box.h > 0) natural = { w: box.w, h: box.h };
			else if (clip?.frames?.[0]) {
				const parsed = parseScopedFrameRef(clip.frames[0]);
				const sheet = parsed.assetKey ?? clip.assetKey;
				natural = textureSize(
					isManifestAssetKey(sheet) ? editorArtTextureKey(sheet, parsed.region) : undefined,
					parsed.region,
				);
			}
		} else return undefined;
		const boxWidth = node.kind === 'sprite' ? spriteWidth : sizedWidth;
		const boxHeight = node.kind === 'sprite' ? spriteHeight : sizedHeight;
		const width = boxWidth ?? (natural ? natural.w * (sizedScale?.x ?? 1) : undefined);
		const height = boxHeight ?? (natural ? natural.h * (sizedScale?.y ?? 1) : undefined);
		if (width === undefined || height === undefined) return undefined;
		const ax = transform.anchor?.x ?? 0;
		const ay = transform.anchor?.y ?? 0;
		const anchor =
			node.kind === 'flipbook'
				? { x: flipbookClip?.flipX ? 1 - ax : ax, y: flipbookClip?.flipY ? 1 - ay : ay }
				: transform.anchor;
		return fillMaskRect(width, height, anchor, fill.share, fill.direction);
	});
	/** No mask: the fill branch's mask stays mounted (a remount would restart a clip) but off. */
	const NO_MASK = { x: 0, y: 0, width: 0, height: 0 };
</script>

{#snippet authoredChildren()}
	{#if node.kind === 'container'}
		{@const split = splitSlotRiders(node.children)}
		{#each split.inPlace as child (child.id)}
			<svelte:self
				node={child}
				{space}
				slotRiders={child === split.host && split.riders.length ? split.riders : undefined}
				nested
				framed={framed && 'inside'}
			/>
		{/each}
	{/if}
{/snippet}

{#snippet nodeBody()}
	{#if transform.visible && revealed}
		{#if Bound}
			<!--
				Bound-component contract (read before migrating a coded component to a
				`bind` node — see docs/design/invisible-editor.md §7.1):
				this wrapping <Container> already applies POSITION x/y + scale/rotation/
				alpha/zIndex. The bound component is therefore mounted at the node's
				placement and MUST render its art at LOCAL origin — do NOT re-apply
				transform.x/y (that double-positions it). It SHOULD read transform.anchor
				+ transform.width/height for its own sprite/rig (Containers carry no
				anchor/size), and leave scale at 1 (the container scales). With the
				generator's transform == the component's current placement, a no-doc boot
				renders byte-for-byte as before.

				`cover` is the doc-driven background cover intent (§10.3 step 5): a
				`background`-space bind anchor (the full-bleed Background) receives the
				canonical cover `scale` + `fit` so the coded component sizes its rig to
				the canvas via pixi-svelte's `fit` instead of hardcoding a scale. Purely
				additive — a bound component that ignores `cover` renders exactly as today
				(parity). The cover scale is applied OUTSIDE this container (against the
				canvas), so the container's own `transform.scale` stays the placement scale.
			-->
			<Container
				x={posX}
				y={posY}
				scale={transform.scale}
				rotation={transform.rotation}
				alpha={transform.alpha}
				zIndex={transform.zIndex}
			>
				{#if ownAnchor}<Anchor name={node.id} />{/if}
				{#if boundRestarts || !dormant?.()}
					{#key boundRestarts ? undefined : restart?.()}
						{#if isBackground}
							<Bound
								{transform}
								cover={{ scale: bgCoverScale, fit: bgFit, stretch: bgStretch, anchor: bgAnchor }}
								{...node.bind?.props ?? {}}
								{...boundSkin}
							/>
						{:else}
							<Bound {transform} {...node.bind?.props ?? {}} {...boundSkin} {...boundDrive} />
						{/if}
					{/key}
				{/if}
			</Container>
		{:else if node.kind === 'container'}
			<!--
				A container carrying `pressAction` (a dialog button) turns interactive: the WHOLE container
				becomes the hit surface (pixi hit-tests the children's bounds — the button's bg rect + label),
				mirroring the authored art-button path. Non-press containers pass `undefined`, which
				`propsSyncEffect` skips ⇒ the default (non-interactive) container — byte-identical parity.
			-->
			<Container
				x={posX}
				y={posY}
				scale={transform.scale}
				rotation={transform.rotation}
				alpha={transform.alpha}
				zIndex={transform.zIndex}
				eventMode={isPressTarget ? 'static' : undefined}
				cursor={isPressTarget ? 'pointer' : undefined}
				onpointerup={isPressTarget ? onNodePress : undefined}
				tint={containerTint}
			>
				{#if ownAnchor}<Anchor name={node.id} />{/if}
				<!--
					Rig-slot riders: a child whose `rigSlot` names a slot is not drawn
					here — the first rig child hosts it inside that slot, so the rig drives it every frame.
					No rig child, or no rider ⇒ every child draws in place as before (parity).
				-->
				{@const split = splitSlotRiders(node.children)}
				{#each split.inPlace as child (child.id)}
					<svelte:self
						node={child}
						{space}
						slotRiders={child === split.host && split.riders.length ? split.riders : undefined}
						nested
						framed={framed && 'inside'}
					/>
				{/each}
			</Container>
		{:else if node.kind === 'componentInstance'}
			<!--
				Component-instance placement (§8.6): this wrapping <Container> applies the
				instance node's transform; <ComponentInstance> resolves the ComponentDef and
				renders `def.root` through this same node-walk (so a component composes
				identically to an inlined container). Static only in v1 — params/signals are
				ignored (see ComponentInstance.svelte).

				In a `background`-space scene the instance cover-fits the window as ONE unit:
				`bgComponent` synthesises a centred cover transform (position + per-axis cover
				scale) from the component's computed design box, replacing the authored x/y/
				scale — mirroring the sprite/rig `bg` path. Outside background space, or until
				the design box resolves, `bgComponent` is undefined ⇒ the authored transform is
				used verbatim (byte-identical parity). With `coverFit: false` it is placed in the
				layout's design box instead (`placedFrame`).
			-->
			<Container
				x={instanceFrame ? instanceFrame.x : posX}
				y={instanceFrame ? instanceFrame.y : posY}
				scale={instanceFrame ? instanceFrame.scale : transform.scale}
				rotation={transform.rotation}
				alpha={transform.alpha}
				zIndex={transform.zIndex}
			>
				{#if ownAnchor}<Anchor name={node.id} />{/if}
				<ComponentInstance {node} {space} bind:tap={instanceTap} />
			</Container>
			<!--
				Tap-to-continue hoist (Invisible Flow §6.2): a `tapToContinue`-enabled overlay
				instance exposes its full-CANVAS tap surface (dim + full-screen hit area + prompt)
				via `bind:tap`; we render it HERE, as a SIBLING of the transform wrapper above, so
				it covers the real canvas regardless of the instance's per-layoutType placement/
				scale (the portrait offset+scale used to push the "full-screen" hit rectangle off
				the visible canvas and double-scale the prompt). This mirrors the engine-owned
				free-spin gate, which is a scene-root canvas bind — never positioned. OFF ⇒
				`instanceTap` stays undefined ⇒ nothing renders here (byte-identical parity).
			-->
			{#if instanceTap}
				{@render instanceTap()}
			{/if}
		{:else if node.kind === 'repeater'}
			<!--
				Data-driven repeater (§ feature cards): this wrapping <Container> applies the repeater
				node's own transform (position the WHOLE list), then <Repeater> resolves the live
				`source` array and renders one <ComponentInstance> per item, each offset by the layout
				rule inside its own container. The editor can't run the live source, so it draws a
				placeholder; the game mounts the real per-item instances. No registered source ⇒
				nothing renders (parity).
			-->
			<Container
				x={posX}
				y={posY}
				scale={transform.scale}
				rotation={transform.rotation}
				alpha={transform.alpha}
				zIndex={transform.zIndex}
			>
				<Repeater {node} {space} />
			</Container>
		{:else if node.kind === 'spawnLayer'}
			<!--
				Spawn layer (game-families §3.3): the node's own transform places the layer, then
				<SpawnLayer> draws the live set Flow spawns into it, each instance at its spawned place.
				Nothing spawned ⇒ nothing renders.
			-->
			<Container
				x={projectedPos?.x ?? posX}
				y={projectedPos?.y ?? posY}
				scale={transform.scale}
				rotation={transform.rotation}
				alpha={transform.alpha}
				zIndex={transform.zIndex}
			>
				<SpawnLayer {node} {space} />
			</Container>
		{:else if node.kind === 'path'}
			<!-- A path (game-families §4.3) is game data the arcade loop reads through `scenePaths`. -->
		{:else if node.kind === 'tilemap'}
			<!-- A tilemap (game-families §4.4): drawn from its top-left, never mirrored (it collides as
			     `sceneTilemaps` reads it: unrotated, by the scale's size). -->
			<Container
				x={projectedPos?.x ?? posX}
				y={projectedPos?.y ?? posY}
				scale={tilemapScale}
				alpha={transform.alpha}
				zIndex={transform.zIndex}
			>
				{#if ProjectedTilemap}
					<ProjectedTilemap {node} />
				{:else}
					<Tilemap {node} />
				{/if}
			</Container>
		{:else if node.kind === 'sprite'}
			{#if fillBound && !bg && spriteKey}
				<!--
					A `fill` value binding reveals the sprite from one edge: the placement moves onto a wrapper
					so the mask rect is drawn in the sprite's own (unrotated) space — a pot's liquid filling
					upward, a bar filling rightward, at any rotation. The branch is the node's for life (a
					switch would remount the art); the mask is off until there is a rect. A node without a
					fill binding takes the plain sprite below, byte-identical.
				-->
				<Container
					x={posX}
					y={posY}
					rotation={transform.rotation}
					alpha={transform.alpha}
					zIndex={transform.zIndex}
				>
					{#if node.slice}
						<SlicedSprite
							key={spriteKey}
							fallbackKey={spriteFallbackKey}
							mode={node.slice}
							anchor={transform.anchor}
							scale={spriteScale}
							width={spriteWidth}
							height={spriteHeight}
							tint={spriteTint}
							{blendMode}
						/>
					{:else}
						<Sprite
							key={spriteKey}
							fallbackKey={spriteFallbackKey}
							anchor={transform.anchor}
							scale={spriteScale}
							width={spriteWidth}
							height={spriteHeight}
							contain={spriteContain}
							tint={spriteTint}
							{blendMode}
						/>
					{/if}
					<Rectangle isMask={fillRect !== undefined} {...fillRect ?? NO_MASK} />
				</Container>
			{:else if node.slice && !bg}
				<!-- A 9-slice (`SpriteNode.slice`): the art's insets, the node's box. A background
				     cover draws the plain sprite below, as a slice has no cover fit. -->
				<SlicedSprite
					key={spriteKey}
					fallbackKey={spriteFallbackKey}
					mode={node.slice}
					x={posX}
					y={posY}
					anchor={transform.anchor}
					scale={spriteScale}
					rotation={transform.rotation}
					alpha={transform.alpha}
					zIndex={transform.zIndex}
					width={spriteWidth}
					height={spriteHeight}
					tint={spriteTint}
					{blendMode}
				/>
			{:else}
				<Sprite
					key={spriteKey}
					fallbackKey={spriteFallbackKey}
					x={bg ? bg.x : posX}
					y={bg ? bg.y : posY}
					anchor={bg ? { x: 0.5, y: 0.5 } : transform.anchor}
					scale={bg ? bg.scale : spriteScale}
					rotation={transform.rotation}
					alpha={transform.alpha}
					zIndex={transform.zIndex}
					width={bg ? undefined : spriteWidth}
					height={bg ? undefined : spriteHeight}
					contain={bg ? undefined : spriteContain}
					tint={spriteTint}
					{blendMode}
				/>
			{/if}
		{:else if node.kind === 'rect'}
			<!--
				Flat filled rectangle (§ rect node): a vector `<Rectangle>` (pixi `Graphics`
				rect) — the basic fill primitive for full-screen dims, panels and colour
				blocks. Vector, so it scales losslessly. `width`/`height` come from the node
				(scale folded in above); `color` → `backgroundColor` (default `0xffffff`);
				opacity is the standard `transform.alpha`. Default anchor `{0.5,0.5}` (centred —
				matching the editor's 2D draw, hit-test and spawn, so an anchor-less rect lands
				identically in editor + game); set `{0,0}` to pin from the top-left. On a
				`background` screen it covers the window instead (`rectCover`), so a fill reveal
				— which masks the authored box — does not apply there, as on a cover sprite.
			-->
			{#if fillBound && !rectCover}
				<!-- A `fill` reveal — the same wrapper + mask as the sprite branch. -->
				<Container
					x={posX}
					y={posY}
					rotation={transform.rotation}
					alpha={transform.alpha}
					zIndex={transform.zIndex}
				>
					<ShapedRect
						anchor={transform.anchor ?? { x: 0.5, y: 0.5 }}
						width={rectWidth}
						height={rectHeight}
						backgroundColor={rectColor}
						{...rectShape}
					/>
					<Rectangle isMask={fillRect !== undefined} {...fillRect ?? NO_MASK} />
				</Container>
			{:else}
				<ShapedRect
					x={rectCover ? rectCover.x : posX}
					y={rectCover ? rectCover.y : posY}
					anchor={rectCover ? { x: 0.5, y: 0.5 } : (transform.anchor ?? { x: 0.5, y: 0.5 })}
					width={rectCover ? rectCover.width : rectWidth}
					height={rectCover ? rectCover.height : rectHeight}
					backgroundColor={rectColor}
					{...rectShape}
					rotation={rectCover ? 0 : transform.rotation}
					alpha={transform.alpha}
					zIndex={transform.zIndex}
				/>
			{/if}
		{:else if node.kind === 'spine'}
			{@const stateAnim = stateAnims?.[node.id]}
			<!--
				An owning `componentInstance`'s cue map wins; a rig placed straight in a screen falls
				back to its own scene-level subscription (`sceneSigAnim`). Exactly one of the two is ever
				populated — the effect above no-ops whenever `signalAnims` exists — so this is a fallback,
				not a merge.
			-->
			{@const sigAnim = signalAnims?.[node.id] ?? sceneSigAnim}
			{@const override = stateAnim ?? sigAnim}
			<!--
				Per-instance RESTING overrides: a placement may swap this rig's resting
				animation / loop / skin (its at-rest look) without touching the def. Each
				falls back to the def node's value, so an un-overridden rig is parity.
			-->
			{@const rest = rigRest?.[node.id]}
			<!--
				Resting animation / loop precedence: a per-instance `rigRest` override (keyed by node
				id) wins, then a `paramBindings`-driven param (`boundRigAnimation`/`boundRigLoop` — a
				prefab picking its clip per instance), then the node's own static value. Empty/wrong-type
				bound values fall through, so an unbound rig is byte-identical to today (parity).
			-->
			{@const effDefaultAnimation =
				rest?.defaultAnimation ??
				(typeof boundRigAnimation === 'string' && boundRigAnimation
					? boundRigAnimation
					: node.defaultAnimation)}
			{@const effLoop =
				rest?.loop ?? (typeof boundRigLoop === 'boolean' ? boundRigLoop : node.loop)}
			{@const effSkin = rest?.skin ?? node.skin}
			<!--
				State-overlay rig: a rig that declares button `stateAnimations` but NO resting
				`defaultAnimation` is meant to appear ONLY while a state is active (e.g. an image
				button that turns into a rig during the spin). Hide it until an override (a state
				animation or a signal cue) gives it something to play; otherwise it would sit on its
				static bind pose over the button. A rig with a `defaultAnimation`, or one without
				`stateAnimations` at all (every rig before this feature), is always visible — parity.
			-->
			{@const isStateOverlay =
				!effDefaultAnimation &&
				!!node.stateAnimations &&
				Object.keys(node.stateAnimations).length > 0}
			{@const rigVisible = !isStateOverlay || !!override}
			<!--
				Placement parity with the editor: the editor preview places a rig's SKELETON ORIGIN
				at the node position (the rig overlay's `skeleton.x = world.x`) and frames its
				selection box around that origin as the rig's own box sits (`rigOriginAnchor`); the
				node's anchor moves nothing. So NO anchor is passed and `RigProvider` keeps the
				origin on (x, y). A cover rig as well: its node anchor is the cover ALIGNMENT, already
				added to (x, y) by `bgRigOffset`, and the editor's cover branch draws the origin at
				that aligned spot with no pivot — passing the anchor too applied the alignment twice.
			-->
			<RigProvider
				key={rigAssetKey ?? node.assetKey}
				x={bg ? bg.x : (rigCoverCenter?.x ?? posX) + (bgRigOffset?.dx ?? 0)}
				y={bg ? bg.y : (rigCoverCenter?.y ?? posY) + (bgRigOffset?.dy ?? 0)}
				scale={bgRigBox ? bgRigScale : sizedScale}
				rotation={transform.rotation}
				alpha={transform.alpha}
				zIndex={transform.zIndex}
				width={bgRigBox ? bgRigBox.width : sizedWidth}
				height={bgRigBox ? bgRigBox.height : sizedHeight}
				fit={bgRigBox ? bgFit : undefined}
				skin={effSkin}
				visible={rigVisible}
				rebroadcastEvents
			>
				<!--
					A button-STATE animation (hover/press/…) wins over a signal cue, which wins
					over the resting `defaultAnimation` — so a rig button reacts to its state
					immediately and returns to rest when the state clears.

					One-shot → idle hand-off (signal cues only): when a NON-LOOPING signal cue is active
					(e.g. `enter` → `intro`) AND the node has a different `defaultAnimation` (the resting
					`idle`), play the cue animation ONCE then settle into the looping default — the
					free-spin-intro pattern (intro plays, idle loops, the gate holds the screen until
					the tap). A state animation loops/holds while its state is active instead, so the
					hand-off is suppressed while one is in effect. With no override, or no distinct
					default, this is the prior single-animation behaviour.

					A cue that explicitly asks to LOOP is exempt: the hand-off used to fire on "cue
					animation ≠ default", which is exactly the idle-plus-a-held-mode shape (an idle
					character that plays a spin loop for the length of the spin), so the cue's own
					`loop` was silently overridden to `false` and the mode animation played once. A
					looping cue now holds until another cue replaces it — which is the only way to end
					one, since a fired cue is never cleared. An unticked cue is unchanged.
				-->
				{@const anim = override?.animation ?? effDefaultAnimation}
				{@const oneShotToIdle = handsOffToIdle(sigAnim, effDefaultAnimation, !!stateAnim)}
				<!--
					A signal cue is an EVENT: firing it again asks for a REPLAY, even though the animation
					name is unchanged. Hand its fire token to the track so the repeat is distinguishable
					from a re-render — without it the second fire compares equal, the track is left as-is,
					and a finished one-shot rig sits frozen on its last frame for the rest of the session.
					Only while the cue is the ACTIVE override: a button state animation drives the track
					declaratively and keeps the plain value comparison — except a held "play to end" clip,
					which carries its own token so every press restarts it, and whose completion releases
					the hold (`oncomplete`).
				-->
				{@const replay = stateAnim ? stateAnim.replay : sigAnim?.fire}
				{#if anim}
					<!--
						Completion signal (Invisible Flow — intro-complete sequencing): when the ACTIVE signal
						cue names a `completeSignal`, fire it on the instance's fired-signal bus the moment this
						one-shot finishes — so sibling nodes gated by `hiddenUntilSignal` reveal + a tap arms.
						Only for a signal cue (`sigAnim`), never a button-state animation; only when the owning
						instance provides the bus. Absent ⇒ no listener (parity).
					-->
					{@const completeSignal = stateAnim ? undefined : sigAnim?.completeSignal}
					<RigTrack
						trackIndex={0}
						animationName={anim}
						loop={oneShotToIdle ? false : (override?.loop ?? effLoop ?? true)}
						then={oneShotToIdle ? effDefaultAnimation : undefined}
						thenLoop={effLoop ?? true}
						{replay}
						oncomplete={stateAnim
							? stateAnim.oncomplete
							: completeSignal && firedSignals
								? () => firedSignals.fire(completeSignal)
								: undefined}
					/>
				{/if}
				<!--
					Value bindings on a rig (Phase 12b): an `animTime` scrub holds an animation at the bound
					share of its length and a `bone` offset poses a bone, both on top of whatever is playing,
					every frame (`<RigPose>`). Mounted for the node's life when it binds either, so a value
					arriving never remounts it; not at all for any other rig (parity).
				-->
				{#if poseBound}
					<!-- A strip poses from the setup pose only on a rig with no track of its own (the win's
						tier rig); over a running track it layers on top, as the editor preview does. -->
					<RigPose
						scrubs={withTimelineScrub(ownScrubs, timelineStrip, !anim)}
						bones={boneOffsets}
					/>
				{/if}
				<!--
					Rig-slot riders: each group renders inside ONE `<RigSlot>`, the slot
					object the rig drives from the slot's bone and colour every frame and shows only while the
					slot has an attachment — the coded win count's `<RigSlot>` exactly. A rider's own x / y /
					scale compose on top (it renders through this same view, at its authored transform).
				-->
				{#each slotRiderGroups as group (group.slot)}
					<RigSlot slotName={group.slot}>
						{#each group.riders as rider (rider.id)}
							<svelte:self node={rider} {space} nested framed={framed && 'inside'} />
						{/each}
					</RigSlot>
				{/each}
				<!--
					Per-rig bone hosting: effects that attach to THIS rig (`EffectNode.hostSpineId`, paired by
					`LayoutScene`) mount their `<EffectPlayer>` DIRECTLY inside this `<RigProvider>` — no extra
					transform, so a bone layer resolves this rig's bone (`RigBoneAttach` → `getContextRig`)
					and the rig's timeline events (rebroadcast) fire it. The effect rides the rig; its own node
					transform is intentionally not applied here.
				-->
				{#each attachedEffects ?? [] as fx (fx.id)}
					{@const fxDoc = resolveEffect(fx.effectId)}
					<Restartable>
						{#if fxDoc && attachedDrive(fx)}
							<DrivenEffectPlayer
								node={fx}
								doc={fxDoc}
								drive={attachedDrive(fx)?.drive}
								scope={signalScope}
							/>
						{:else if fxDoc}
							<EffectPlayer doc={fxDoc} scope={signalScope} />
						{/if}
					</Restartable>
				{/each}
				<!--
					Reveal-symbol rider: ride the chosen `stateGame.specialSymbol` on a named bone of THIS
					rig (`RigNode.revealSymbolBone`) — the on-node alternative to the rig-spawning
					`freeSpinIntroSymbolReveal` component. Same bone-hosting mechanism as `attachedEffects`
					above: mount the game's registered `revealSymbolRider` on the bone via `<RigBoneAttach>`
					so the symbol banks/scales with the rig. Unset bone, or a game that didn't register the
					rider ⇒ nothing mounts (parity).
				-->
				{#if node.revealSymbolBone}
					{@const RevealRider = getBoundComponent('revealSymbolRider')}
					{#if RevealRider}
						<RigBoneAttach
							boneName={node.revealSymbolBone}
							offset={{ x: node.revealSymbolOffsetX ?? 0, y: node.revealSymbolOffsetY ?? 0 }}
							followRotation={node.revealSymbolFollowRotation ?? true}
							followScale={node.revealSymbolFollowScale ?? true}
						>
							<RevealRider
								state={node.revealSymbolState ?? 'bookIdle'}
								scale={node.revealSymbolScale ?? 1}
							/>
						</RigBoneAttach>
					{/if}
				{/if}
			</RigProvider>
		{:else if node.kind === 'text'}
			{#if numericValue !== undefined}
				<!--
					B2 numeric readout: this text node is bound to a numeric `value` param
					fed by `<ComponentInstance>`. `<ParamReadoutText>` formats it (and counts
					up when `params.countUp` is set). Every other text node falls through to
					the unchanged B1 `<Text>` below — parity.
				-->
				<ParamReadoutText
					target={numericValue}
					x={posX}
					y={posY}
					anchor={transform.anchor}
					scale={transform.scale}
					rotation={transform.rotation}
					alpha={transform.alpha}
					zIndex={transform.zIndex}
					style={resolvedStyle}
					{countUp}
					format={formatValue}
					boxWidth={textHasBox ? textBoxWidth : undefined}
					boxHeight={textBoxHeight}
					padding={textPadding}
					autoFit={textAutoFit}
				/>
			{:else if resolvedText && hasInlineImage(resolvedText)}
				<!--
					Inline-image message (`inlineImage.ts`): a text node whose resolved string carries a
					symbol-image sentinel (the Invisible Win Text "show symbol as image" toast) lays out as
					mixed text runs + the game's symbol renderer rather than one `<Text>`. Only ever true
					for a string a game deliberately built (`wrapInlineImage`); no authored copy contains
					the private-use sentinel, so every existing text node falls straight through to the
					branches below (parity).

					Checked BEFORE the box branch, and handed the box knobs when there is one: the Info
					Bar's message is engine-fed and LOCALIZED, so its instance routinely carries a box
					width + auto-fit to keep a translation inside the plaque art — and while `<TextBox>`
					owned every boxed node, that box silently `stripInlineImage`d the message back to the
					symbol NAME, so the toggle did nothing on exactly the bars that needed the box.
					`<InlineImageText>` lays the row out with the SAME `textBoxLayout` helpers, so a boxed
					message with an image sits where one without it would.
				-->
				<InlineImageText
					text={resolvedText}
					style={resolvedStyle}
					boxWidth={textHasBox ? textBoxWidth : undefined}
					boxHeight={textBoxHeight}
					padding={textPadding}
					autoFit={textAutoFit}
					x={posX}
					y={posY}
					anchor={transform.anchor}
					scale={transform.scale}
					rotation={transform.rotation}
					alpha={transform.alpha}
					zIndex={transform.zIndex}
				/>
			{:else if textHasBox}
				<!--
					Text BOX (explicit `width`, from the node or a bound `boxWidth` param): the
					glyphs lay out INSIDE the box — aligned horizontally across `width` (`style.align`)
					and vertically across `height` (`style.verticalAlign`), auto-shrinking the font
					when `autoFit`. `<TextBox>` owns the box math + measurement; it still renders
					through `<CatalogText>`, so the bitmap-vs-system-font decision is unchanged. A
					box-less text node falls to the plain `<CatalogText>` below (byte-identical parity).

					`stripInlineImage` is a safety net only — a sentinel-bearing string now takes the
					branch above — and is identity for every string without a sentinel (parity).
				-->
				<TextBox
					text={stripInlineImage(resolvedText ?? '')}
					style={resolvedStyle}
					boxWidth={textBoxWidth ?? 0}
					boxHeight={textBoxHeight}
					padding={textPadding}
					autoFit={textAutoFit}
					x={posX}
					y={posY}
					anchor={transform.anchor}
					scale={transform.scale}
					rotation={transform.rotation}
					alpha={transform.alpha}
					zIndex={transform.zIndex}
				/>
			{:else}
				<!--
					§9.4 non-numeric text: `<CatalogText>` renders `<BitmapText>` (pixi's
					BitmapFont blitter) when `resolvedStyle.fontFamily` names a bitmap family in
					the boot-registered catalog, else the system-font `<Text>` (parity). The
					SAME bitmap-vs-system decision every coded text part shares, kept in ONE
					place so the HUD/button parts and layout text nodes can never drift.
				-->
				<CatalogText
					text={resolvedText}
					x={posX}
					y={posY}
					anchor={transform.anchor}
					scale={transform.scale}
					rotation={transform.rotation}
					alpha={transform.alpha}
					zIndex={transform.zIndex}
					style={resolvedStyle}
				/>
			{/if}
		{:else if node.kind === 'effect'}
			<!--
				Placed Invisible FX effect: mount an <EffectPlayer> for the resolved doc inside this
				node's transform <Container> (the SAME wrapper container/componentInstance use), so the
				effect plays at the placed position; each layer's own `placement.offset` composes on top.
				The doc resolves from the boot-registered effects (`registerEffects` ← `bakedEffects()`);
				a dangling / un-baked id ⇒ undefined ⇒ nothing mounts (never crashes). A `bone`-placed
				layer has no host <RigProvider> here, so it falls back to origin+offset (v1: scene-placed
				effects are for FREE layers; bone effects mount on their host rig via Effects.svelte).
				Its particles take no pointer, or a wide glow would take the press of what lies beside it.
			-->
			{@const effectDoc = resolveEffect(node.effectId)}
			{#if effectDoc}
				<Container
					x={posX}
					y={posY}
					scale={transform.scale}
					rotation={transform.rotation}
					alpha={transform.alpha}
					zIndex={transform.zIndex}
					{blendMode}
					eventMode={node.on?.length || node.pressAction ? undefined : 'none'}
				>
					<Restartable>
						<EffectPlayer
							doc={effectDoc}
							scope={signalScope}
							params={fxParamValues}
							instanceKey={node.id}
						/>
					</Restartable>
				</Container>
			{/if}
		{:else if node.kind === 'flipbook'}
			<!--
				Placed Invisible Flipbook clip: the frame-animation twin of the `sprite` branch above.
				The clip resolves from the boot-registered clips (`registerFlipbooks` ← `bakedFlipbooks()`);
				a dangling / un-baked id ⇒ undefined ⇒ nothing mounts (never crashes, and deliberately no
				whole-sheet fallback — see <Flipbook>). `<Flipbook>` resolves the ordered frames to textures
				itself, so this branch only supplies placement, exactly like <Sprite>: size folded into
				width/height (scale then stays 1) or a plain `scale` when unsized, so "what you size in the
				editor" is what the game draws. `fps`/`loop`/`direction`/`flipX`/`flipY` are per-PLACEMENT
				overrides of the clip's own values, folded into the clip object above — absent ⇒ the
				authored clip is played verbatim.

				`bg` is the cover branch, shared verbatim with <Sprite> above: a clip on a `background`
				screen (or a `coverFit` one on a flow-gated `canvas` screen) fills the window with a true
				aspect-preserving cover instead of drawing at its authored size — the clip's first frame
				supplies the natural dims (`flipbookCoverRef`). Without it a full-bleed animated backdrop
				had to be hand-scaled to the window and letterboxed on every other device ratio.
			-->
			<!--
				`frame`: a `frame` value binding holds the clip on the bound frame instead of playing it.
				`fillRect`: a `fill` binding reveals it from one edge, as in the sprite branch.
			-->
			{#if flipbookClip && fillBound && !bg}
				<Container
					x={posX}
					y={posY}
					rotation={transform.rotation}
					alpha={transform.alpha}
					zIndex={transform.zIndex}
				>
					<Flipbook
						clip={flipbookClip}
						anchor={transform.anchor}
						scale={sizedScale}
						width={sizedWidth}
						height={sizedHeight}
						tint={transform.tint}
						frame={heldFrame}
						{blendMode}
					/>
					<Rectangle isMask={fillRect !== undefined} {...fillRect ?? NO_MASK} />
				</Container>
			{:else if flipbookClip}
				<Flipbook
					clip={flipbookClip}
					x={bg ? bg.x : posX}
					y={bg ? bg.y : posY}
					anchor={bg ? { x: 0.5, y: 0.5 } : transform.anchor}
					scale={bg ? bg.scale : sizedScale}
					rotation={transform.rotation}
					alpha={transform.alpha}
					zIndex={transform.zIndex}
					width={bg ? undefined : sizedWidth}
					height={bg ? undefined : sizedHeight}
					tint={transform.tint}
					frame={heldFrame}
					{blendMode}
				/>
			{/if}
		{/if}
	{/if}
{/snippet}

<!--
	LISTENERS (Rive plan Phase 6): a node carrying `on` inside a component instance is wrapped in a
	hit surface that hands its pointer events to the instance. The wrapper takes the node's `zIndex`
	so it sorts among its siblings as the node did, and a press target inside it (a `pressAction`
	container) still fires — events bubble to the wrapper too. No listeners, or no instance to
	route them to, ⇒ the node renders bare, byte-identical (parity) — or, when something can hide it,
	in its hide slot, so shown again it draws where it was authored (`hideSlot`).
-->
{#snippet listened()}
	{#if listen}
		<Container
			eventMode="static"
			cursor={listenerCursor}
			zIndex={transform.zIndex}
			onpointerdown={(e) => gesture!.down(e.pointerId, pointerLocal(e), e.global)}
			onpointerup={(e) => gesture!.release(e.pointerId, pointerLocal(e), e.global, true)}
			onpointerenter={(e) => gesture!.plain('enter', pointerLocal(e), e.global)}
			onpointerleave={(e) => gesture!.plain('leave', pointerLocal(e), e.global)}
			onpointertap={(e) => gesture!.plain('click', pointerLocal(e), e.global)}
			onpointermove={hovers ? (e) => gesture!.hover(pointerLocal(e), e.global) : undefined}
			onglobalpointermove={tracks
				? (e) => gesture!.move(e.pointerId, pointerLocal(e), e.global)
				: undefined}
			onpointerupoutside={releasesOff
				? (e) => gesture!.release(e.pointerId, pointerLocal(e), e.global, false)
				: undefined}
		>
			{@render nodeBody()}
		</Container>
	{:else if hideSlot}
		<Container zIndex={transform.zIndex}>
			{@render nodeBody()}
		</Container>
	{:else}
		{@render nodeBody()}
	{/if}
{/snippet}

<!--
	ELEMENT FX: the effects play on this container. The player mounts only while the node is shown,
	so an `enter` effect plays each time the node appears and a hidden node runs nothing.
-->
{#if elementFx.length}
	<Container zIndex={transform.zIndex}>
		{#if ownAnchor}<Anchor name={node.id} />{/if}
		{#if transform.visible && revealed && !dormant?.()}
			{#key restart?.()}
				<ElementFxPlayer entries={elementFx} scope={signalScope} pose={elementFxPose} />
			{/key}
		{/if}
		{@render listened()}
	</Container>
{:else}
	{@render listened()}
{/if}
