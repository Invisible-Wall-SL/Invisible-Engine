<script lang="ts" module>
	import type { CinematicNodeDriver } from './cinematicNodeContext';
	import type { Scene } from './types';

	export type Props = {
		scene: Scene;
		/** A screen timeline driving this screen's nodes (`<FlowV2Mount>`). Read once, at mount, as
		 *  each node reads it — a new one needs a remount. Absent ⇒ any driver above applies. */
		nodeDriver?: CinematicNodeDriver;
		/** Register the container this screen is mounted in as this Element FX target
		 *  (`screen:<id>`). Only a mount that gives the screen a container of its own passes it. */
		parentTarget?: string;
		/** Driven in place (`<FlowV2Mount screenSlot>`): the key each new play changes, which restarts
		 *  this screen's rigs and component machines as a remount would. Read once, at mount. */
		restart?: () => unknown;
		/** Mounted ahead of its first show (`<FlowV2Mount ahead>`): while true the screen is hidden and
		 *  nothing in it moves or plays — its rigs put away, its machines not started, its effects,
		 *  Element FX and coded parts not mounted. `restart` changes when it turns false, so the show
		 *  starts the screen as a mount at that moment would. Read once, at mount. */
		dormant?: () => boolean;
		/** A start-up screen (loading, title splash): on a wide window showing a portrait layout, its
		 *  full-window art keeps to the portrait column, black either side. Read once, at mount. */
		startup?: boolean;
	};
</script>

<script lang="ts">
	import { MainContainer } from 'components-layout';
	import { outsideFrame } from 'constants-shared/layoutProfile';
	import { readElementFxEntries, elementFxScreenTarget } from 'constants-shared/elementFx';
	import {
		Anchor,
		Container,
		getContextParent,
		Rectangle,
		getContextDormantScope,
		registerAnchor,
		setContextDormant,
		setContextRestart,
	} from 'pixi-svelte';
	import { getContextLayout, scaleLayout, setContextLayout } from 'utils-layout';

	import { untrack } from 'svelte';

	import LayoutNodeView from './LayoutNodeView.svelte';
	import MountedArt from './MountedArt.svelte';
	import { fieldArtOf } from './arcadeArt.svelte';
	import ElementFxPlayer from './ElementFxPlayer.svelte';
	import type { EffectNode } from './types';
	import { getComponentVisibility, type BoolSource } from './registerComponentVisibility';
	import { getSceneCameraTransform } from './registerSceneCameraTransform';
	import { hasWorldCamera, nodeParallax, parallaxShift } from './worldCamera';
	import { getProjectedWorld, setInWorldCamera, worldCameraView } from './worldCameraView.svelte';
	import { setCinematicNodeDriver } from './cinematicNodeContext';
	import { setComponentWake } from './componentKeep';
	import { setCoversAnchorFrame } from './coverFrameContext';
	import { isCoverFitKind } from './coverTransform';
	import { setSceneIdContext } from './sceneIdContext';
	import { setSceneVisibleContext } from './sceneVisibilityContext';
	import { setTapPortal, type TapPortalEntry } from './tapPortalContext';
	import { tapDimBehind } from './tapToContinue';
	import { sceneMountKey, trackComponentMount } from './mountedComponents';

	const { scene, nodeDriver, parentTarget, restart, dormant, startup }: Props = $props();
	const parentContext = getContextParent();
	$effect(() => {
		const name = parentTarget;
		return name ? registerAnchor(name, parentContext.parent) : undefined;
	});

	// The screen a placed component instance registers its Flow handle under (`flowInstances.ts`).
	// A keyed scene never changes id, so it is read once.
	setSceneIdContext(untrack(() => scene.id));
	const driver = untrack(() => nodeDriver);
	if (driver) setCinematicNodeDriver(driver);
	// Inside content mounted ahead (`<Dormant>`), the screen is dormant with it, and a restart key of
	// its own changes at that content's show too. A screen given `dormant` keeps its own key as is.
	const ownDormant = untrack(() => dormant);
	const scope = ownDormant ? undefined : getContextDormantScope();
	const dormantOf = ownDormant ?? scope;
	const ownRestart = untrack(() => restart);
	const restartOf =
		ownRestart && scope
			? () => `${scope() ? 'ahead' : 'shown'}:${String(ownRestart())}`
			: ownRestart;
	if (restartOf) setContextRestart(restartOf);
	if (dormantOf) setContextDormant(dormantOf);
	// The component instances on the screen restart only when a screen mounted ahead is first shown,
	// never on a new play of the timeline driving it (`componentKeep.ts`).
	const wakeOf = ownRestart ? dormantOf : undefined;
	setComponentWake(wakeOf && (() => (wakeOf() ? 'ahead' : 'shown')));
	const asleep = (): boolean => dormantOf?.() ?? false;

	// Count this screen in while it is mounted (`isComponentMounted(sceneMountKey(id))`), so a coded
	// default can step aside for an authored screen the flow is showing — the Hold and Win banner for
	// `luckySpin` / `jackpotWin`. A keyed scene never changes id, so the key is read once.
	$effect(() => {
		if (asleep()) return;
		return untrack(() => trackComponentMount(sceneMountKey(scene.id)));
	});

	const space = $derived(scene.space ?? 'game');

	// A `canvas` screen ticked "Scale with the window" (`Scene.scaleWithWindow`): the editor frames it
	// at the design box, so the game draws the whole screen (tap surfaces included) scaled by the fit
	// that box gets in the window, and its content reads a window shrunk by the same factor
	// (`scaleLayout`), so edge anchors and full-window fills still land on the real window. A keyed
	// scene never changes space, so this is decided once; unticked ⇒ no container, as before.
	const layoutContext = getContextLayout();
	const windowScaled = untrack(
		() => scene.space === 'canvas' && scene.scaleWithWindow === true && !!layoutContext,
	);
	const windowScale = () => {
		const fit = layoutContext.stateLayoutDerived.mainLayoutStandard().scale;
		return Number.isFinite(fit) && fit > 0 ? fit : 1;
	};
	const contentLayout = windowScaled ? scaleLayout(layoutContext, windowScale) : layoutContext;
	if (windowScaled) setContextLayout(contentLayout);

	// A start-up screen's art covers the portrait column on a wide window (`coverFrameContext`); art
	// wider than the column would spill past it, so black strips are drawn over what is outside.
	const inColumn = untrack(() => startup === true && !!layoutContext);
	if (inColumn) setCoversAnchorFrame();
	const strips = $derived.by(() => {
		if (!inColumn) return [];
		const hasCoverArt =
			space === 'background' ||
			(space === 'canvas' && scene.nodes.some((n) => isCoverFitKind(n) && n.coverFit === true));
		const { anchorFrame, canvasSizes } = contentLayout.stateLayoutDerived;
		return hasCoverArt ? outsideFrame(anchorFrame(), canvasSizes()) : [];
	});
	const stripsZ = $derived(Math.max(0, ...scene.nodes.map((n) => n.zIndex ?? 0)));

	// Canvas-frame tap PORTAL (tapPortalContext): an overlay instance's full-screen tap
	// surface (dim + hit area + prompt) must cover the real window, NOT the design box —
	// so it can't render inside this scene's `MainContainer` (which re-centres + scales
	// its children for `game`/`standard` space). Descendant `ComponentInstance`s register
	// their tap surface here; we render each one at the scene's OWN top level, OUTSIDE the
	// `MainContainer` wrapper, so it sits in true canvas space exactly like the engine-owned
	// free-spin gate. Keyed by instance id (replace, not duplicate). Empty ⇒ nothing extra
	// renders (parity — a scene with no tap-enabled overlay is byte-identical to before).
	let tapSurfaces = $state<({ id: string } & TapPortalEntry)[]>([]);
	// register/unregister are imperative portal ops called from a descendant
	// `ComponentInstance`'s `$effect`. Reading `tapSurfaces` here would make that read a
	// dependency of the CALLER's effect, and the reassignment on the next line would then
	// re-invalidate it — a self-referential effect loop (`effect_update_depth_exceeded`).
	// `untrack` the reads so the mutation never leaks a dependency back into the caller.
	setTapPortal({
		register: (id, entry) => {
			const next = untrack(() => tapSurfaces).filter((t) => t.id !== id);
			next.push({ id, ...entry });
			tapSurfaces = next;
		},
		unregister: (id) => {
			tapSurfaces = untrack(() => tapSurfaces).filter((t) => t.id !== id);
		},
	});

	// A registered tap node's DIM sits BEHIND the scene content when the author placed any node
	// AFTER it in the outline (paint order) — i.e. it is not the topmost node. A `game`/`standard`
	// dim is canvas-space and can't interleave with the scaled `MainContainer` nodes, so it goes
	// wholly behind (celebration screen: dim under the content) or wholly in front (topmost tap:
	// byte-identical to before). Only TOP-LEVEL scene nodes carry an order here; a tap registered
	// from a nested instance isn't found ⇒ defaults to in-front (the safe legacy placement).
	//
	// Placement is by zIndex, NOT render order: pixi-svelte adds every child with `addChild`
	// (append) then `sortChildren()`, and the dim registers LATE (a descendant `$effect`, after the
	// content has mounted). At an equal zIndex it would therefore tie with the content and win on
	// mount order — landing ON TOP wherever it sits in the tree. So a behind-dim is drawn at a
	// NEGATIVE zIndex to sink below the default-`0` scene content; a front-dim keeps `0` (on top).
	const DIM_BEHIND_Z = -1;
	const orderedNodeIds = $derived(scene.nodes.map((n) => n.id));
	const dimsBehind = $derived(
		tapSurfaces.filter((t) => t.dim && tapDimBehind(orderedNodeIds, t.id)),
	);
	const dimsInFront = $derived(
		tapSurfaces.filter((t) => t.dim && !tapDimBehind(orderedNodeIds, t.id)),
	);

	// Per-rig bone hosting: an `effect` node with a `hostSpineId` that names a placed rig in THIS
	// scene is mounted INSIDE that rig's `<RigProvider>` (so a bone layer rides the rig's bone + the
	// rig's timeline events time it), NOT at top level. We map each host rig id → its attached
	// effects, and skip those effects in the top-level walk. A dangling `hostSpineId` (no matching
	// rig) falls back to a normal top-level render. Only top-level scene nodes participate.
	const rigIds = $derived(new Set(scene.nodes.filter((n) => n.kind === 'spine').map((n) => n.id)));
	const attachedByRig = $derived.by(() => {
		const map = new Map<string, EffectNode[]>();
		for (const n of scene.nodes) {
			if (n.kind === 'effect' && n.hostSpineId && rigIds.has(n.hostSpineId)) {
				const list = map.get(n.hostSpineId);
				if (list) list.push(n);
				else map.set(n.hostSpineId, [n]);
			}
		}
		return map;
	});
	const isHosted = (n: (typeof scene.nodes)[number]): boolean =>
		n.kind === 'effect' && !!n.hostSpineId && rigIds.has(n.hostSpineId);

	// Screen lifecycle gate (§ screen `visibleSource`): when the scene names a registered
	// visibility feed, show the WHOLE screen only while that state is active — so authored
	// overlay content (e.g. a "Free-spin intro" screen bound to `freeSpinIntroShow`) follows
	// the round flow instead of rendering always. The registry is populated once at boot, so
	// this is a plain read (mirrors `ComponentInstance`). No source / unregistered ⇒ NO
	// wrapper is added below — byte-identical to an ungated screen (parity).
	const visibilitySource: BoolSource | undefined = scene.visibleSource
		? getComponentVisibility(scene.visibleSource)
		: undefined;
	let liveVisible = $state(true);
	$effect(() => {
		if (!visibilitySource) return;
		return visibilitySource.subscribe((value) => {
			liveVisible = value;
		});
	});

	// Reel-anticipation camera opt-in (`Scene.zoomWithAnticipation`): when this `game`-space screen
	// is ticked AND the game registered a world-space camera source, wrap its content INSIDE the
	// `MainContainer` (below) with the SAME scale + pan the reel camera applies — so a "base game
	// top / bottom" screen zooms toward the SAME reel centre as the board (one coherent move). Only
	// `game` space participates: it shares the board's `MainContainer` coordinate space, so the focal
	// point lines up; other spaces would zoom about a mismatched point. Absent tick / no source /
	// non-game space ⇒ `cameraTransform` stays undefined ⇒ NO wrapper is added (byte-identical). The
	// source returns identity while nothing is armed, so an opted-in screen still renders unchanged.
	const cameraTransform = $derived(
		scene.zoomWithAnticipation && space === 'game' ? getSceneCameraTransform() : undefined,
	);

	// THE WORLD CAMERA (`Scene.world` / `Scene.camera`, game-families §4.4, P10.12): a `game` screen
	// that declares either draws its nodes inside one container moved by the live camera (the arcade
	// loop publishes it each frame), and a top-level node with a `parallax` factor is shifted back by
	// its share of the camera. A keyed scene never changes its blocks' presence, so this is decided
	// once; a screen with neither adds no container (parity).
	const worldCamera = untrack(() => (scene.space ?? 'game') === 'game' && hasWorldCamera(scene));
	if (worldCamera) setInWorldCamera();
	// THE PROJECTION (`Scene.projection`, P11.4): a world screen naming `isometric` is drawn by the
	// projected world the arcade family registered. Without either, the world is drawn flat.
	const ProjectedWorld = untrack(() =>
		worldCamera && scene.projection === 'isometric' ? getProjectedWorld() : undefined,
	);

	// Publish this screen's live gate-visibility to the components rendered inside it,
	// so a `ComponentInstance` fires its `enter` cue when THIS SCREEN appears (a gated
	// "Free-spin intro" opening), not just when the instance first mounts. Ungated
	// screen ⇒ `liveVisible` stays `true` ⇒ a child reads "always visible" = parity.
	setSceneVisibleContext(() => liveVisible && !asleep());

	// Element FX on the whole screen (`Scene.elementFx`): one container around everything the screen
	// draws, the tap surfaces included, anchored as `screen:<id>` for the Flow. Read once, like the
	// node's. None ⇒ no container (parity).
	const screenFx = readElementFxEntries(untrack(() => scene.elementFx)).filter((e) => !e.disabled);
</script>

{#snippet nodeView(node: (typeof scene.nodes)[number])}
	<LayoutNodeView
		{node}
		{space}
		framed={space === 'canvas' ? 'placed' : undefined}
		attachedEffects={node.kind === 'spine' ? attachedByRig.get(node.id) : undefined}
	/>
{/snippet}

{#snippet sceneNode(node: (typeof scene.nodes)[number])}
	{@const art = fieldArtOf(node.id)}
	{#if art}
		<!-- Drawn in code by an online room's art (`arcadeArt.svelte.ts`: Salmons' screens). -->
		{#key art}
			<MountedArt mount={art} zIndex={node.zIndex} />
		{/key}
	{:else if isHosted(node)}
		<!-- rendered inside its host rig's <RigProvider> (per-rig bone hosting) — skip here -->
	{:else}
		{@const factor = worldCamera ? nodeParallax(node) : undefined}
		{#if factor}
			{@const shift = parallaxShift(worldCameraView(), factor)}
			<Container x={shift.x} y={shift.y} zIndex={node.zIndex}>
				{@render nodeView(node)}
			</Container>
		{:else}
			{@render nodeView(node)}
		{/if}
	{/if}
{/snippet}

{#snippet sceneNodes()}
	{#each scene.nodes as node (node.id)}
		{@render sceneNode(node)}
	{/each}
{/snippet}

{#snippet nodes()}
	{#if ProjectedWorld}
		<ProjectedWorld nodes={scene.nodes} node={sceneNode} />
	{:else if worldCamera}
		{@const view = worldCameraView()}
		<!-- The world container: the camera's view at the design box's origin, plus its shake. -->
		<Container x={view.shakeX - view.x} y={view.shakeY - view.y}>
			{@render sceneNodes()}
		</Container>
	{:else}
		{@render sceneNodes()}
	{/if}
{/snippet}

{#snippet framed()}
	{#if space === 'game'}
		<MainContainer>
			{#if cameraTransform}
				{@const t = cameraTransform()}
				<!-- Anticipation camera wrap (`Scene.zoomWithAnticipation`): a plain scale + pan on this
				     Container alone, so the screen zooms about the reel centre in lockstep with the board.
				     Identity while nothing is armed ⇒ opted-in screen renders unchanged. -->
				<Container scale={t.scale} x={t.x} y={t.y}>
					{@render nodes()}
				</Container>
			{:else}
				{@render nodes()}
			{/if}
		</MainContainer>
	{:else if space === 'standard'}
		<MainContainer
			standard
			alignVertical={scene.align?.vertical}
			alignHorizontal={scene.align?.horizontal}
		>
			{@render nodes()}
		</MainContainer>
	{:else}
		{@render nodes()}
	{/if}
{/snippet}

{#snippet body()}
	<!--
		Hoisted tap-to-continue surfaces (tapPortalContext): rendered at the SCENE's top level —
		siblings of `framed()`, OUTSIDE its `MainContainer` — so a full-screen dim/hit surface
		authored on a `game`/`standard`-space screen covers the true canvas instead of the scaled
		design box (the "dim doesn't fit / darkens the logo" bug). SPLIT so the authored layer order
		is honoured: a dim whose tap node has content painted ABOVE it draws BEHIND the scene content
		(a celebration screen shows over its dim); a topmost tap's dim stays in FRONT (byte-identical
		to before). The interactive hit area + prompt ALWAYS paint on top so a tap anywhere dismisses
		the screen and the prompt stays visible. All inside the same visibility gate. Empty ⇒ parity.
	-->
	{#each dimsBehind as t (t.id)}
		{@render t.dim?.(DIM_BEHIND_Z)}
	{/each}
	{@render framed()}
	{#each strips as strip, i (i)}
		<Rectangle label={`outside-${i}`} {...strip} zIndex={stripsZ} />
	{/each}
	{#each dimsInFront as t (t.id)}
		{@render t.dim?.(0)}
	{/each}
	{#each tapSurfaces as t (t.id)}
		{@render t.tap()}
	{/each}
{/snippet}

{#snippet withScreenFx()}
	{#if screenFx.length}
		<Container>
			<Anchor name={elementFxScreenTarget(scene.id)} />
			{#if liveVisible && !asleep()}
				{#key restartOf?.()}
					<ElementFxPlayer entries={screenFx} />
				{/key}
			{/if}
			{@render body()}
		</Container>
	{:else}
		{@render body()}
	{/if}
{/snippet}

{#snippet sized()}
	{#if windowScaled}
		<Container scale={windowScale()}>
			{@render withScreenFx()}
		</Container>
	{:else}
		{@render withScreenFx()}
	{/if}
{/snippet}

{#if visibilitySource || dormantOf}
	<Container visible={liveVisible && !asleep()}>
		{@render sized()}
	</Container>
{:else}
	{@render sized()}
{/if}
