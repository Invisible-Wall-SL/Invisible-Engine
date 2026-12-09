<script lang="ts">
	/**
	 * Invisible FX — the WebGL preview stage. Mounts its OWN `PIXI.Application` (the
	 * launcher already deps `pixi.js@8.8.1`) and drives a live `@barvynkoa/particle-emitter`
	 * `Emitter` straight from the in-memory `EffectDoc`'s layers — the SAME runtime contract
	 * `packages/pixi-svelte/.../ParticleEmitter.svelte` reduces to: bind the layer's art
	 * textures into its V3 config (`bindArt`) → `new Emitter(container, config)` →
	 * `emitter.update(dtSeconds)`.
	 *
	 * NB — the art seam: a V3 config carries its texture art as a `textureRandom` /
	 * `animatedSingle` BEHAVIOR. The library's `upgradeConfig(config, art)` is a NO-OP for a
	 * V3 config (its `art` arg only feeds the legacy V1/V2 upgrade), so we inject the resolved
	 * textures via `bindArt` instead — otherwise the emitter spawns invisible, textureless
	 * particles (compiles + runs, renders nothing). `bindArt` clones the texture-free config,
	 * THEN attaches the live `Texture` objects, so its result must NOT be JSON-cloned again.
	 *
	 * This is the `/rig-viewer`-stage fork the design doc calls for, done Svelte-natively (like
	 * Flow) instead of a static `view.html`, because the particle library is an npm dep:
	 * a render loop + pan/zoom (drag + wheel) + play/pause, with the chosen atlas page drawn
	 * as a faint placement reference behind the particles.
	 *
	 * Source of truth = the doc. On any `layers` change the stage rebuilds every emitter whose layer
	 * changed (`emitter.init` re-inits cleanly), so the preview always reflects the doc verbatim.
	 *
	 * A sprite layer with a MATERIAL draws through the game's renderer (`pixi-svelte/particleMaterial`,
	 * Invisible Shader Graph step 8d): mounted as `<ParticleEmitter material>` mounts it, against this
	 * stage's own 8 material layers, and mirrored right after each `emitter.update`. The renderer reads
	 * its kind, time, capacity and frames at mount, so a change to any of those remounts it; a change
	 * to the material's strength or params is a uniform write, with no re-init and no reset.
	 */
	import { Emitter, Particle } from '@barvynkoa/particle-emitter';
	import type * as RIG from 'engine-rig/pixi';
	import {
		bindArt,
		behaviorsOf,
		bindEffectParams,
		createEffectLevelApplier,
		emitterDeltaSeconds,
		FX_PATH_BEHAVIOR_TYPE,
		FX_PATH_MAX_POINTS,
		FxPathBehavior,
		FxPathTable,
		readFxPath,
		rewindFxBurst,
		rewindFxPath,
		stepCollapsedValueLists,
		type EffectLevelApplier,
		type EffectParam,
		type EffectParamApplier,
		type EffectParamValues,
		type EmitterLayer,
		type FxPath,
		type FxBurstEmitter,
		type FxPathEmitter,
		type FxPathPoint,
	} from 'engine-fx';
	import {
		boneRotationInParent,
		createPixiRigBackingFactory,
		registerRigParticleBehavior,
		RigParticleBehavior,
		RIG_PARTICLE_BEHAVIOR_TYPE,
		type LayerHostLike,
		type RigParticleBehaviorConfig,
	} from 'pixi-svelte';
	import {
		particleMaterialSlotsFor,
		type MountedParticleMaterial,
	} from 'pixi-svelte/particleMaterial';
	import { Application, Container, Matrix, Sprite, Texture, type TextureSource } from 'pixi.js';
	import { framesToTextures, loadPageSource } from '$lib/fx/effectEmitter.client';
	import {
		layerEmitter,
		layerMaterialKey,
		layerMaterialPeak,
		mountLayerMaterial,
		retuneLayerMaterial,
	} from '$lib/fx/layerMaterial.client';
	import { customElementFxVersion } from '$lib/customElementFx.svelte';
	import { customElementFx } from 'constants-shared/elementFx';
	import { onMount, untrack } from 'svelte';
	import type { FxStagePlain } from './fxMaterial.client';
	import {
		clippedScreenArea,
		measureEmitter,
		type FxCostSample,
		type FxLayerCostReading,
		type FxStageCost,
	} from './fxCost.client';
	import {
		emitterOwnerLocal,
		layerFollowsBone,
		rigParticleReady,
		worldToContainerLocal,
		type Affine,
	} from './fxModel.client';
	import {
		applyFxSkin,
		loadFxRig,
		playFxAnimation,
		type FxSkeletonEntry,
		type LoadedFxRig,
	} from './fxRig.client';

	interface Props {
		/** The effect's layers — the live emitters mirror these verbatim. */
		layers: EmitterLayer[];
		/** Whether the emitters are running (play/pause). Also drives the backdrop skeleton. */
		playing: boolean;
		/**
		 * Resolve an `art.assetKey` (an atlas manifest key) to its page URL + per-frame
		 * rects, so the stage can slice per-frame textures. Supplied by the page (which owns
		 * the `/api/editor/regions` + `/api/editor/asset` fetches); the stage stays I/O-free
		 * beyond the page-image `Assets.load`.
		 */
		resolveArt: (assetKey: string) => Promise<ResolvedArt | null>;
		/**
		 * Resolve a `spineParticle.skeletonKey` (the project skeleton-entry key) to a loaded
		 * skeleton, so a `particleKind:'spine'` layer (Tier C) can pool `RigView` instances each
		 * playing a clip — the SAME `SkeletonData`/factory the runtime `<EffectLayer>` uses. Supplied
		 * + cached by the page (which owns the `/rig-viewer/skeletons` list); the stage stays
		 * I/O-free beyond the per-skeleton `loadFxRig`. Returns `null` for an unknown/unloadable
		 * key — the layer then shows placeholder dots, never crashing.
		 */
		resolveSkeleton?: (skeletonKey: string) => Promise<LoadedFxRig | null>;
		/**
		 * The skeleton to load as the Tier-B authoring backdrop, or `null` for none.
		 * When set, the stage loads it (once), plays `spineAnimation`, applies `rigSkin`,
		 * and — for any `bone`-placed layer — rides the emitter on the live bone transform.
		 */
		rigEntry?: FxSkeletonEntry | null;
		/** The animation clip to play on the backdrop skeleton (looping). */
		rigAnimation?: string;
		/** The skin to apply on the backdrop skeleton (best-effort). */
		rigSkin?: string;
		/** Surface the loaded skeleton's animation / skin / bone lists back to the page (for
		 * the inspector dropdowns). Called once per successful load (or with empty lists on
		 * unload / failure). */
		onRigMeta?: (meta: { animations: string[]; skins: string[]; bones: string[] }) => void;
		/**
		 * A MOVING OWNER for every free layer, in world units (the stage centre is 0,0) — the trail
		 * mechanism the game's `<EffectPlayer ownerPos>` uses: the container stays still and the
		 * emitter's owner moves, so particles stay where they were born. Added to the layer's offset.
		 * The `/symbols` flight preview flies a head with it.
		 */
		ownerPos?: () => { x: number; y: number };
		/** The moving owner's rotation, radians, for every free layer — the game's `<EffectPlayer
		 *  ownerRotation>`: `emitter.rotate` turns each NEW particle by it. */
		ownerRotation?: () => number;
		/** Spawn new particles (default true). False lets the live ones play out — a trail whose head
		 *  has landed. Independent of `playing`, which freezes the whole stage. */
		emitting?: boolean;
		/** Draw the faint atlas page behind the particles (default true). */
		showReference?: boolean;
		/** A see-through backdrop, so the stage layers over a host's own drawing (default false). */
		transparent?: boolean;
		/** The world's scale when the view is centred (default 1) — an effect drawn scaled, as the
		 *  game scales the container it mounts one in. {@link ownerPos} is in the scaled world's units. */
		worldScale?: number;
		/**
		 * Re-fire the one-shot layers (a finite emitter lifetime) together, on a loop: once every one
		 * has stopped and its last particle died, they all fire again after {@link BURST_GAP_MS}, and a
		 * rebuilt one-shot layer re-fires them all with it. Off by default: a host that fires its own
		 * burst (the `/symbols` arrival) drives `emitting` instead.
		 */
		loopBursts?: boolean;
		/** The effect's exposed parameters (`doc.params`). */
		params?: EffectParam[];
		/**
		 * The live parameter values — the panel's preview sliders — read on the ticker. A changed value
		 * rebuilds only the behaviour it drives, so the preview moves with no reset.
		 */
		paramValues?: () => EffectParamValues | undefined;
		/**
		 * Told, a few times a second while playing and after each rebuild, how each material layer
		 * draws: `on` or why it is plain, and the pixels its quads cover now and at most since its
		 * material mounted (layer pixels, padding and overdraw included).
		 */
		onMaterialStats?: (stats: Record<string, FxStageMaterialStat>) => void;
		/**
		 * Told, a few times a second, what the effect costs: each layer's live particles and the
		 * screens of pixels they cover, measured every frame, now and at peak. Read-only.
		 */
		onCost?: (cost: FxStageCost) => void;
		/**
		 * The layer whose path is drawn over the stage for editing (`null` = none): its points and
		 * Bézier handles drag, a double-click on the curve adds a point, Alt-click removes one, Shift
		 * snaps to 15°. A drag previews live and is handed to {@link onPathPoints} on release.
		 */
		pathLayer?: string | null;
		onPathPoints?: (points: FxPathPoint[]) => void;
	}

	export interface FxStageMaterialStat {
		state: 'on' | FxStagePlain;
		coveredArea: number;
		peakArea: number;
	}

	export interface ResolvedArt {
		pageUrl: string;
		pageWidth: number;
		pageHeight: number;
		regions: { name: string; x: number; y: number; w: number; h: number; rotated?: boolean }[];
	}

	let {
		layers,
		playing,
		resolveArt,
		resolveSkeleton,
		rigEntry = null,
		rigAnimation = '',
		rigSkin = '',
		onRigMeta,
		ownerPos,
		ownerRotation,
		emitting = true,
		showReference = true,
		transparent = false,
		worldScale = 1,
		loopBursts = false,
		params,
		paramValues,
		onMaterialStats,
		onCost,
		pathLayer = null,
		onPathPoints,
	}: Props = $props();

	const emitOn = $derived(playing && emitting);

	let host: HTMLDivElement | null = $state(null);
	let app: Application | null = null;
	/** Flips true once the `Application` has initialised — drives the rig/rebuild effects
	 * to run after async mount (the props can be set before the canvas exists). */
	let ready = $state(false);
	/** The pan/zoom world the emitters + reference sprite + backdrop skeleton live in. */
	let world: Container | null = null;
	/** The faint atlas reference sprite (last-resolved art's page), behind particles. */
	let reference: Sprite | null = null;
	/** The loaded Tier-B backdrop skeleton (or null). The live `RigView` lives in `world`. */
	let loadedRig: LoadedFxRig | null = null;
	/** The skeleton-entry key currently loaded — so we only reload when it actually changes. */
	let loadedRigKey: string | null = null;
	/** Generation token for rig loads (a fast backdrop switch can't mount two skeletons). */
	let rigGen = 0;
	/** Reused point for the per-frame bone-follow (avoid per-frame allocation). */
	const bonePoint = { x: 0, y: 0 };
	/** One live layer: its emitter, the container it draws into, whether it has bound art (a sprite
	 * layer with textures OR a rig-particle layer with a bound pool — either spawns visibly), the
	 * layer it was built from, its parameter applier, and the offset a drive moved it to. A sprite
	 * layer also keeps what it was built from (`built`, the layer with its material's values left
	 * out), the most particles a drive can raise it to, and its material, when it has one. */
	interface LiveLayer {
		emitter: Emitter;
		container: Container;
		hasArt: boolean;
		layer: EmitterLayer;
		applier?: EffectParamApplier;
		offset?: { x: number; y: number };
		built?: string;
		peak?: number;
		material?: MountedParticleMaterial;
		/** What the material was mounted from (`layerMaterialKey`). */
		materialKey?: string;
		/** The most pixels the material's quads have covered since the emitter was (re)initialised. */
		peakArea?: number;
	}
	const live = new Map<string, LiveLayer>();
	/** A plain copy of `params` (read every frame, so not through the page's proxy). */
	let paramDefs: EffectParam[] | undefined;
	/** The `effect.*` drives, or `undefined` when there are none. */
	let effectFx: EffectLevelApplier | undefined;
	/** Cache of resolved page TextureSources by URL (avoid re-loading the same page). */
	const sourceCache = new Map<string, TextureSource>();

	let view = $state({ x: 0, y: 0, scale: 1 });
	/** Generation token so a fast edit can't interleave two async rebuilds. */
	let rebuildGen = 0;
	let rebuilding = false;
	let rebuildPending = false;

	// Tier C: the pooled-`RigView`-particle behavior must be registered with the library before any
	// `Emitter` whose config carries a `spineParticle` entry inits. Idempotent — safe to call here.
	registerRigParticleBehavior();

	/**
	 * Dispose an emitter's Tier-C `RigView` pool (the pooled skeletons the emitter's own `destroy`
	 * never sees), THEN tear down the emitter — mirroring `<ParticleEmitter>`'s `onDestroy`. A
	 * sprite emitter has no such behavior, so this is a no-op for Tiers A/B (parity).
	 */
	function disposeEmitter(emitter: Emitter): void {
		emitter.emit = false;
		const behavior = emitter.getBehavior(RIG_PARTICLE_BEHAVIOR_TYPE);
		if (behavior instanceof RigParticleBehavior) behavior.dispose();
		emitter.destroy();
	}

	/** Tear a live layer's emitter down, then its material (the renderer goes after the emitter). */
	function disposeLayer(entry: LiveLayer): void {
		disposeEmitter(entry.emitter);
		entry.material?.release();
		entry.material = undefined;
	}

	/** Mirror a material layer's particles into its mesh, and keep its peak. */
	function syncMaterial(entry: LiveLayer): void {
		const material = entry.material?.material;
		if (!material || !app) return;
		material.sync(app.renderer);
		entry.peakArea = Math.max(entry.peakArea ?? 0, material.coveredArea);
	}

	/** One-shot: the emitter stops spawning by itself (a finite `emitterLifetime`). */
	const isBurst = (entry: LiveLayer): boolean => entry.emitter.emitterLifetime > 0;

	/**
	 * Start a layer from nothing: its particles cleared and, when the stage emits, emitting from the
	 * start of its lifetime (the library's `emit` setter rewinds it).
	 */
	function restartLayer(entry: LiveLayer): void {
		entry.emitter.cleanup();
		entry.emitter.resetPositionTracking();
		rewindFxPath(entry.emitter as unknown as FxPathEmitter);
		rewindFxBurst(entry.emitter as unknown as FxBurstEmitter);
		entry.emitter.emit = emitOn && entry.hasArt;
		entry.peakArea = 0;
		syncMaterial(entry);
	}

	/** Every layer from the start, together: the whole effect as the game first plays it. */
	export function replay(): void {
		for (const entry of live.values()) restartLayer(entry);
		burstIdleMs = 0;
		resetCostPeaks();
	}

	/** Every one-shot layer from the start, together (the continuous ones keep running). */
	function refireBursts(): void {
		for (const entry of live.values()) if (isBurst(entry)) restartLayer(entry);
		burstIdleMs = 0;
	}

	/** The pause between the last particle of a burst dying and the bursts firing again. */
	const BURST_GAP_MS = 600;
	let burstIdleMs = 0;

	/** Looping bursts: count the time every one-shot layer has been spent and empty, then re-fire. */
	function loopBurstTick(dtMs: number): void {
		if (!loopBursts || !emitOn) return;
		let any = false;
		for (const entry of live.values()) {
			if (!isBurst(entry) || !entry.hasArt) continue;
			any = true;
			if (entry.emitter.emit || entry.emitter.particleCount > 0) {
				burstIdleMs = 0;
				return;
			}
		}
		if (!any) return;
		burstIdleMs += dtMs;
		if (burstIdleMs >= BURST_GAP_MS) refireBursts();
	}

	const STATS_EVERY_MS = 250;
	let statsAt = 0;
	/** The last report named a material layer: one empty report follows its removal, then none. */
	let reportedAny = false;

	/** Tell the page how each material layer draws (`onMaterialStats`). */
	function reportMaterials(): void {
		if (!onMaterialStats) return;
		let any = false;
		for (const entry of live.values()) any ||= !!entry.material;
		if (!any && !reportedAny) return;
		reportedAny = any;
		const stats: Record<string, FxStageMaterialStat> = {};
		for (const [key, entry] of live) {
			const mounted = entry.material;
			if (!mounted) continue;
			const material = mounted.material;
			stats[key] = {
				state: material ? (material.plain ?? 'on') : mounted.state,
				coveredArea: material?.coveredArea ?? 0,
				peakArea: entry.peakArea ?? 0,
			};
		}
		onMaterialStats(stats);
	}

	/** Each layer's live particles and covered pixels this frame, and their peaks. */
	interface LayerCost {
		now: FxCostSample;
		peak: FxCostSample;
	}
	let layerCosts: Record<string, LayerCost> = {};
	let totalNow: FxCostSample = { live: 0, coverage: 0 };
	let totalPeak: FxCostSample = { live: 0, coverage: 0 };
	const parentToScreen = new Matrix();
	const IDENTITY = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
	let costView = { w: 0, h: 0 };

	/** Forget the peaks: the effect changed, or the view moved (coverage is in screen pixels). */
	function resetCostPeaks(): void {
		layerCosts = {};
		totalNow = { live: 0, coverage: 0 };
		totalPeak = { live: 0, coverage: 0 };
	}

	/**
	 * Measure every layer this frame. A rig-particle layer (Tier C) draws `RigView`s, whose bounds
	 * are costly to walk, so its coverage is taken only when `withRigs` (the report tick).
	 */
	function measureCost(withRigs: boolean): void {
		if (!app || !onCost) return;
		const w = app.screen.width;
		const h = app.screen.height;
		const screen = w * h;
		if (screen <= 0) return;
		if (w !== costView.w || h !== costView.h) {
			resetCostPeaks();
			costView = { w, h };
		}
		let count = 0;
		let coverage = 0;
		for (const [key, entry] of live) {
			const rig = entry.layer.particleKind === 'spine' && entry.hasArt;
			const parent = entry.emitter.parent;
			if (!parent) continue;
			parent.getGlobalTransform(parentToScreen);
			const measured = measureEmitter(entry.emitter, parentToScreen, w, h);
			let area = measured.area;
			const known = layerCosts[key];
			if (rig) {
				if (withRigs) {
					area = 0;
					for (const child of entry.container.children) {
						if (child instanceof Particle || !child.visible) continue;
						const b = child.getBounds();
						area += clippedScreenArea(IDENTITY, b, w, h);
					}
				} else area = (known?.now.coverage ?? 0) * screen;
			}
			const now = { live: measured.live, coverage: area / screen };
			layerCosts[key] = {
				now,
				peak: {
					live: Math.max(known?.peak.live ?? 0, now.live),
					coverage: Math.max(known?.peak.coverage ?? 0, now.coverage),
				},
			};
			count += now.live;
			coverage += now.coverage;
		}
		totalNow = { live: count, coverage };
		totalPeak = {
			live: Math.max(totalPeak.live, count),
			coverage: Math.max(totalPeak.coverage, coverage),
		};
	}

	let costAt = 0;
	/** Measure this frame; report a few times a second. */
	function costTick(time: number): void {
		const due = time - costAt >= STATS_EVERY_MS;
		measureCost(due);
		if (!due) return;
		costAt = time;
		reportCost();
	}

	/** Tell the page what the effect costs (`onCost`). */
	function reportCost(): void {
		if (!app || !onCost) return;
		const layersOut: Record<string, FxLayerCostReading> = {};
		for (const [key, cost] of Object.entries(layerCosts))
			if (live.has(key)) layersOut[key] = { ...cost };
		onCost({
			viewport: { w: app.screen.width, h: app.screen.height, zoom: view.scale },
			layers: layersOut,
			total: { now: totalNow, peak: totalPeak },
		});
	}

	onMount(() => {
		let disposed = false;
		const created = new Application();
		(async () => {
			await created.init({
				// A see-through clear must be black: a coloured clear at alpha 0 is not a valid
				// premultiplied colour, and the browser composites it as a haze.
				background: transparent ? '#000000' : '#0b0e13',
				backgroundAlpha: transparent ? 0 : 1,
				antialias: true,
				resizeTo: host ?? undefined,
			});
			if (disposed) {
				created.destroy(true);
				return;
			}
			app = created;
			host?.appendChild(app.canvas);
			world = new Container();
			app.stage.addChild(world);
			centerWorld();
			ready = true;
			app.ticker.add((ticker) => {
				const values = paramValues?.();
				if (!playing) {
					// Paused, a preview slider still moves what it drives that needs no time to show:
					// a material's params and strength (mirrored again, as strength rides the vertices).
					for (const entry of live.values()) {
						if (!entry.applier || !entry.material?.material) continue;
						entry.applier.apply(values);
						syncMaterial(entry);
					}
					costTick(ticker.lastTime);
					return;
				}
				effectFx?.apply(values);
				// The backdrop SKELETON advances in real seconds (a rig clip is wall-clock) …
				const dtSeconds = ticker.deltaMS / 1000;
				// … but the EMITTERS must advance by the SAME scalar the in-game runtime uses
				// (`ParticleEmitter.svelte`), or the preview plays FX at a different speed than the
				// game — the ~2.34× drift that made authored delays never match (see
				// `engine-fx` `emitterDeltaSeconds` / `DEFAULT_EMIT_SPEED`).
				const dtEmitter = emitterDeltaSeconds(ticker.deltaMS) * (effectFx?.state.timeScale ?? 1);
				// Advance the backdrop skeleton (autoUpdate is off so we gate it on play/pause).
				loadedRig?.view.update(dtSeconds);
				// Ride bone-placed emitters on the live bone transform, THEN advance them — so a
				// flame stays welded to the moving torch tip rather than lagging a frame.
				followBones();
				for (const entry of live.values()) {
					const { emitter, applier } = entry;
					try {
						applier?.apply(values);
						emitter.update(dtEmitter);
						syncMaterial(entry);
					} catch (err) {
						// A degenerate config (e.g. a 0-lifetime particle → Infinity interpolation) can
						// make the library throw mid-update. Isolate it so one bad emitter doesn't throw
						// out of the ticker callback and FREEZE the whole preview — stop just that emitter.
						console.warn('FxStage: emitter.update threw; stopping that emitter', err);
						emitter.emit = false;
					}
				}
				loopBurstTick(ticker.deltaMS);
				if (ticker.lastTime - statsAt >= STATS_EVERY_MS) {
					statsAt = ticker.lastTime;
					reportMaterials();
				}
				costTick(ticker.lastTime);
			});
			app.ticker.add(updatePathTransform);
			await requestRebuild();
		})();

		return () => {
			disposed = true;
			for (const entry of live.values()) disposeLayer(entry);
			live.clear();
			loadedRig?.view.destroy();
			loadedRig = null;
			placeholder?.destroy(true);
			placeholder = null;
			app?.destroy(true);
			app = null;
		};
	});

	/**
	 * Replicate `<RigBone>` IMPERATIVELY: for each `bone`-placed layer, resolve the
	 * followed bone's live world position and weld the emitter's spawn (owner) position to it
	 * + the authored offset, every frame, accounting for the stage pan/zoom.
	 *
	 * The coordinate hop (the load-bearing bit `RigBone` hides): the bone position is in
	 * SKELETON space; `rig.getBonePosition` + `rig.skeletonToPixiWorldCoordinates` lift it
	 * to Pixi WORLD coords; the emitter's `updateOwnerPos` is in its CONTAINER's local space
	 * (which carries the pan/zoom `world` transform). Inverting the emitter container's world
	 * matrix bridges the two (`emitterOwnerLocal`/`worldToContainerLocal`, harness-covered), so
	 * the FX rides the bone at any pan/zoom. A `free` layer keeps spawning at its container
	 * origin + offset.
	 */
	function followBones(): void {
		const rig = loadedRig?.view;
		const wt = world?.worldTransform;
		const worldAffine: Affine = wt
			? { a: wt.a, b: wt.b, c: wt.c, d: wt.d, tx: wt.tx, ty: wt.ty }
			: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
		const fx = effectFx?.state;
		for (const layer of layers) {
			const entry = live.get(layer.key);
			if (!entry) continue;
			const authored = layer.placement.offset ?? { x: 0, y: 0 };
			const offset = entry.offset ?? authored;
			if (fx) {
				entry.container.alpha = fx.alpha;
				entry.container.tint = fx.tint;
			}

			let bone: RIG.Bone | null = null;
			let boneWorld: { x: number; y: number } | null = null;
			if (rig && layerFollowsBone(layer)) {
				const pos = rig.getBonePosition(layer.placement.bone!, bonePoint);
				if (pos) {
					// Mutates `pos` (== bonePoint) from skeleton space into Pixi WORLD coords.
					rig.skeletonToPixiWorldCoordinates(pos);
					boneWorld = { x: pos.x, y: pos.y };
					bone = rig.skeleton.findBone(layer.placement.bone!);
				}
			}

			if (boneWorld) {
				// Fully RIDE the bone (position + rotation + scale), matching the runtime
				// `<RigBoneAttach followRotation followScale>`: place the emitter CONTAINER on the
				// bone (world → the pan/zoom `world`'s local frame), orient + scale it by the bone's
				// world transform, and spawn from the container origin — so EXISTING particles ride
				// the bone too, not just new spawns. Offset is applied in world coords then mapped
				// (parity with the runtime). The backdrop rig is unscaled under `world`, so the
				// bone's world scale maps straight onto the container; the rotation goes through the
				// runtime's own `boneRotationInParent`.
				const p = worldToContainerLocal(worldAffine, {
					x: boneWorld.x + offset.x,
					y: boneWorld.y + offset.y,
				});
				entry.container.position.set(p.x, p.y);
				if (bone && rig) {
					entry.container.rotation = boneRotationInParent(
						bone,
						rig.worldTransform,
						entry.container.parent?.worldTransform ?? null,
					);
					entry.container.scale.set(bone.getWorldScaleX(), bone.getWorldScaleY());
				}
				entry.emitter.updateOwnerPos(0, 0);
			} else {
				// Free layer (or an unresolved bone): spawn at the authored offset in container-local (the
				// container origin already IS the scene centre). The container itself carries only what a
				// parameter adds — an offset drive's delta and `effect.scale` about the effect origin, the
				// runtime's wrapper — so with neither it is the identity, as before.
				const s = fx?.scale ?? 1;
				entry.container.position.set((offset.x - authored.x) * s, (offset.y - authored.y) * s);
				entry.container.rotation = 0;
				entry.container.scale.set(s, s);
				const owner = emitterOwnerLocal(layer, null, worldAffine);
				const moving = ownerPos?.() ?? { x: 0, y: 0 };
				if (ownerRotation) entry.emitter.rotate(ownerRotation());
				entry.emitter.updateOwnerPos(owner.x + moving.x, owner.y + moving.y);
			}
		}
	}

	/**
	 * Load (or unload) the backdrop skeleton when the picked entry changes. Generation-guarded
	 * so a fast switch can't leave two skeletons mounted; surfaces the loaded skeleton's
	 * animation / skin / bone lists to the page for the inspector dropdowns.
	 */
	async function syncRig(): Promise<void> {
		if (!app || !world) return;
		const key = rigEntry ? `${rigEntry.dir_b64}/${rigEntry.skeleton_file}` : null;
		if (key === loadedRigKey) return; // already loaded (or already none)
		const gen = ++rigGen;

		// Tear down any prior backdrop.
		loadedRig?.view.destroy();
		loadedRig = null;
		loadedRigKey = key;

		if (!rigEntry) {
			onRigMeta?.({ animations: [], skins: [], bones: [] });
			return;
		}
		try {
			const loaded = await loadFxRig(rigEntry);
			if (gen !== rigGen || !world) {
				loaded.view.destroy();
				return;
			}
			loadedRig = loaded;
			// Draw the skeleton behind the particles but in front of the faint atlas reference.
			world.addChildAt(loaded.view, reference ? 1 : 0);
			playFxAnimation(loaded.view, rigAnimation);
			applyFxSkin(loaded.view, rigSkin);
			loaded.view.update(0);
			onRigMeta?.({
				animations: loaded.animations,
				skins: loaded.skins,
				bones: loaded.bones,
			});
		} catch {
			if (gen === rigGen) onRigMeta?.({ animations: [], skins: [], bones: [] });
		}
	}

	function centerWorld(): void {
		if (!app || !world) return;
		view = { x: app.screen.width / 2, y: app.screen.height / 2, scale: worldScale };
		applyView();
	}

	function applyView(): void {
		if (!world) return;
		world.position.set(view.x, view.y);
		world.scale.set(view.scale);
		resetCostPeaks();
	}

	/** A soft white dot used as a STAND-IN particle while a layer has no art bound yet, so the
	 * emitter is visible (its shape, rate, motion are tunable) during authoring — preview-only,
	 * never saved into the EffectDoc and never used by the runtime `<EffectPlayer>`. */
	let placeholder: Texture | null = null;
	function placeholderTexture(): Texture {
		if (placeholder) return placeholder;
		const size = 32;
		const cv = document.createElement('canvas');
		cv.width = cv.height = size;
		const ctx = cv.getContext('2d');
		if (ctx) {
			const r = size / 2;
			const g = ctx.createRadialGradient(r, r, 0, r, r, r);
			g.addColorStop(0, 'rgba(255,255,255,1)');
			g.addColorStop(0.4, 'rgba(255,255,255,0.85)');
			g.addColorStop(1, 'rgba(255,255,255,0)');
			ctx.fillStyle = g;
			ctx.fillRect(0, 0, size, size);
		}
		placeholder = Texture.from(cv);
		return placeholder;
	}

	// `loadPageSource` + `framesToTextures` (atlas-page load + per-frame slice) now live in the shared
	// `$lib/fx/effectEmitter.client` so the Scene Editor's live overlay resolves art identically.

	/**
	 * (Re)build every live emitter from the current `layers`. Guarded by a generation token:
	 * a rebuild requested while one is in flight is coalesced (runs once more after), and a
	 * resolved `await` whose generation is stale bails — so two fast inspector edits can't
	 * interleave into duplicate/torn emitters.
	 */
	async function requestRebuild(): Promise<void> {
		if (rebuilding) {
			rebuildPending = true;
			return;
		}
		rebuilding = true;
		try {
			do {
				rebuildPending = false;
				await rebuild();
			} while (rebuildPending);
		} finally {
			rebuilding = false;
		}
	}

	async function rebuild(): Promise<void> {
		if (!app || !world) return;
		const gen = ++rebuildGen;
		resetCostPeaks();

		// Tear down emitters whose layer no longer exists.
		const keys = new Set(layers.map((l) => l.key));
		for (const [key, entry] of live) {
			if (!keys.has(key)) {
				disposeLayer(entry);
				entry.container.destroy();
				live.delete(key);
			}
		}

		// Resolve the reference backdrop from the FIRST layer that has art bound.
		await updateReference();

		/** A one-shot layer started over: the other one-shot layers fire with it. */
		let rebuiltBurst = false;
		for (const layer of layers) {
			// Tier C: a `particleKind:'spine'` layer pools `RigView` instances each playing a clip —
			// the SAME mechanism `<EffectLayer>` mounts (`bindRigParticle` → the pooled behavior),
			// reproduced here imperatively against the stage's own emitter. A half-authored rig
			// layer (no skeleton/clip, or an unloadable one) falls through to the placeholder-dot
			// sprite path so the preview never crashes or silently vanishes.
			if (layer.particleKind === 'spine') {
				await buildRigLayer(layer, gen);
				if (gen !== rebuildGen) return;
				const rig = live.get(layer.key);
				rebuiltBurst ||= !!rig && isBurst(rig);
				continue;
			}

			const built = builtFrom(layer);
			const peak = layerMaterialPeak(layer, paramDefs);
			const known = live.get(layer.key);
			if (known?.built === built && known.peak === peak) {
				retune(known, layer);
				continue;
			}

			const real = await framesToTextures(layer, resolveArt, sourceCache);
			if (gen !== rebuildGen) return; // a newer rebuild superseded us
			// Preview aid: with no art bound, spawn soft placeholder DOTS so the emitter is
			// visible while authoring (the saved doc keeps NO art; the runtime stays empty for
			// an unbound layer). Once a region is picked, the real textures take over.
			const usePlaceholder = real.length === 0;
			const textures = usePlaceholder ? [placeholderTexture()] : real;
			// Weighted mix (a static multi-frame layer's per-frame %) — only when the resolved
			// textures line up 1:1 with `frames` (a skipped region would misalign the weights, so
			// fall back to uniform). Ignored for the placeholder + flipbook paths.
			const weights =
				usePlaceholder || real.length !== layer.art.frames.length ? undefined : layer.art.weights;
			// bindArt deep-clones the (texture-free) config itself, then attaches the live
			// textures — so the emitter never sees the $state proxy and the result is NOT
			// re-cloned (JSON-cloning would destroy the Texture objects).
			const config = bindArt(
				layer.config,
				textures,
				usePlaceholder ? false : (layer.art.animated ?? false),
				weights,
				{ framerate: layer.art.framerate, loop: layer.art.loop },
			);
			let entry = live.get(layer.key);
			const mountKey = layerMaterialKey(layer, real, peak);
			const remount = !entry || entry.materialKey !== mountKey;
			if (!entry || remount) {
				// The material's renderer reads its spec at mount and owns the emitter's particle
				// parent, so a new one takes a new emitter.
				const container = entry?.container ?? new Container();
				if (entry) disposeLayer(entry);
				else world.addChild(container);
				const material = app
					? mountLayerMaterial({
							layer,
							host: container,
							textures: real,
							peak,
							slots: particleMaterialSlotsFor(app),
							label: `fx/${layer.key}`,
						})
					: undefined;
				entry = {
					emitter: layerEmitter(container, config, material),
					container,
					hasArt: true,
					layer,
					material,
					materialKey: mountKey,
				};
				live.set(layer.key, entry);
			} else {
				// A sprite layer that USED to be a rig layer carries a pool — dispose it before
				// re-init so its skeletons don't leak. `disposeEmitter` no-ops for a sprite emitter.
				disposeEmitterPool(entry.emitter);
				const material = entry.material?.material;
				entry.emitter.init(material ? material.bindConfig(config) : config);
				entry.hasArt = true;
				entry.layer = layer;
			}
			entry.built = built;
			entry.peak = peak;
			entry.peakArea = 0;
			// The mesh mirrors the emptied emitter now, not on the next played frame.
			syncMaterial(entry);
			bindParams(entry);
			entry.emitter.emit = emitOn;
			rebuiltBurst ||= isBurst(entry);
		}

		// Layer order IS draw order (the runtime mounts one `<EffectLayer>` per layer in document
		// order). Emitter containers are only ADDED when first created, so reordering the layers
		// panel would leave the preview stacked the way the effect was FIRST authored. Re-append
		// them in doc order every rebuild — `addChild` moves an existing child to the end, and the
		// non-emitter children (the reference page at index 0, the backdrop rig after it) are
		// deliberately kept at the front, so they stay behind the particles.
		for (const layer of layers) {
			const entry = live.get(layer.key);
			if (entry && entry.container.parent === world) world.addChild(entry.container);
		}
		if (loopBursts && rebuiltBurst && emitOn) refireBursts();
		reportMaterials();
	}

	/** A sprite layer as its emitter and material are built from: its material's values left out
	 * (a strength or param edit is a uniform write, {@link retune}), and whether its kind is
	 * registered yet (the compiled set arrives after the first build). */
	function builtFrom(layer: EmitterLayer): string {
		const plain = $state.snapshot(layer) as EmitterLayer;
		const m = plain.material;
		return JSON.stringify(
			m
				? { ...plain, material: { kind: m.kind, time: m.time, registered: isRegistered(m.kind) } }
				: plain,
		);
	}

	const isRegistered = (kind: string): boolean => !!customElementFx(kind);

	/**
	 * The layer changed only in its material's strength or params (or not at all): write them as
	 * uniforms, with no re-init, and rebind the parameters against the new values.
	 */
	function retune(entry: LiveLayer, layer: EmitterLayer): void {
		const before = entry.layer.material;
		const after = layer.material;
		const material = entry.material?.material;
		const changed =
			JSON.stringify($state.snapshot(before)) !== JSON.stringify($state.snapshot(after));
		entry.layer = layer;
		if (!changed) return;
		entry.applier?.restore();
		if (material) {
			retuneLayerMaterial(material, $state.snapshot(after));
			// The strength rides each particle's vertices: re-mirror, so a paused stage shows it too.
			syncMaterial(entry);
		}
		bindParams(entry);
	}

	/**
	 * Build (or rebuild) a Tier-C rig-particle layer's live emitter. Each particle is a pooled
	 * `RigView` playing the layer's clip; the pool is built from the loaded `SkeletonData`
	 * (`createPixiRigBackingFactory`) the page resolves via `resolveSkeleton`. A rig emitter is
	 * ALWAYS recreated (not re-`init`ed) on rebuild: a fresh pool must replace any prior one cleanly,
	 * and disposing the old emitter frees the old pool's skeletons — re-init would otherwise strand
	 * them parented in the world. An unloadable/half-authored layer renders placeholder dots.
	 */
	async function buildRigLayer(layer: EmitterLayer, gen: number): Promise<void> {
		if (!world) return;
		const loaded =
			rigParticleReady(layer) && resolveSkeleton
				? await resolveSkeleton(layer.spineParticle!.skeletonKey)
				: null;
		if (gen !== rebuildGen) return;

		// Recreate the emitter from scratch so the pool is rebuilt cleanly (dispose any prior one).
		let container = live.get(layer.key)?.container ?? null;
		const prior = live.get(layer.key);
		if (prior) {
			disposeLayer(prior);
			live.delete(layer.key);
		}
		if (!container) {
			container = new Container();
			world.addChild(container);
		}

		if (!loaded) {
			// Half-authored / unloadable: show placeholder dots so the emitter (shape/rate) is still
			// tunable, exactly like an art-less sprite layer.
			const config = bindArt(layer.config, [placeholderTexture()], false);
			const entry: LiveLayer = {
				emitter: new Emitter(container, config),
				container,
				hasArt: false,
				layer,
			};
			live.set(layer.key, entry);
			bindParams(entry);
			entry.emitter.emit = emitOn;
			return;
		}

		const rigParticle: RigParticleBehaviorConfig = {
			animation: layer.spineParticle!.animation,
			loop: layer.spineParticle!.loop ?? false,
			prewarm: layer.config.maxParticles ?? 0,
			layerHost: container as unknown as LayerHostLike,
			createBacking: createPixiRigBackingFactory(loaded.skeletonData),
		};
		const config = bindRigParticleConfig(layer.config, rigParticle);
		const entry: LiveLayer = {
			emitter: new Emitter(container, config),
			container,
			hasArt: true,
			layer,
		};
		live.set(layer.key, entry);
		bindParams(entry);
		entry.emitter.emit = emitOn;
	}

	/**
	 * A fresh parameter applier for a layer whose emitter was just built or re-initialised from it,
	 * given the current preview values at once (re-init must not drop the preview). Called BEFORE the
	 * emit flag is set, so emission starts from a driven `emitterLifetime`.
	 */
	function bindParams(entry: LiveLayer): void {
		entry.offset = undefined;
		entry.applier = paramValues
			? bindEffectParams({
					params: paramDefs,
					layer: entry.layer,
					emitter: entry.emitter,
					setOffset: (x, y) => {
						entry.offset = { x, y };
					},
					material: entry.material?.material,
					values: paramValues(),
				})
			: undefined;
	}

	/** The parameter set changed: put the old drives back on the live emitters, then bind the new. */
	function refreshParams(): void {
		paramDefs = params ? ($state.snapshot(params) as EffectParam[]) : undefined;
		for (const entry of live.values()) {
			entry.applier?.restore();
			bindParams(entry);
		}
		const hadFx = !!effectFx;
		effectFx = createEffectLevelApplier(paramDefs);
		if (hadFx && !effectFx) {
			for (const entry of live.values()) {
				entry.container.alpha = 1;
				entry.container.tint = 0xffffff;
			}
		}
	}

	/**
	 * Inject the Tier-C `spineParticle` behavior into a V3 config, returning a NEW config — the
	 * EXACT shape `<ParticleEmitter>`'s `bindRigParticle` builds (clone the textureless config, make
	 * its value lists safe, replace any prior `spineParticle` entry, attach the live factory + layer
	 * host AFTER cloning so the result is NOT re-JSON-cloned). Kept here (not pulled from the Svelte
	 * component) because the stage drives the emitter imperatively.
	 */
	function bindRigParticleConfig(
		config: EmitterLayer['config'],
		rigParticle: RigParticleBehaviorConfig,
	): EmitterLayer['config'] {
		const next = stepCollapsedValueLists(
			JSON.parse(JSON.stringify(config)) as EmitterLayer['config'],
		);
		const behaviors = behaviorsOf(next).filter((b) => b.type !== RIG_PARTICLE_BEHAVIOR_TYPE);
		behaviors.push({
			type: RIG_PARTICLE_BEHAVIOR_TYPE,
			config: rigParticle as unknown as Record<string, unknown>,
		});
		(next as { behaviors: unknown[] }).behaviors = behaviors;
		return next;
	}

	/** Dispose only the Tier-C pool of an emitter (not the emitter), so a rig→sprite re-init
	 * doesn't strand the old skeletons. No-op for a sprite emitter. */
	function disposeEmitterPool(emitter: Emitter): void {
		const behavior = emitter.getBehavior(RIG_PARTICLE_BEHAVIOR_TYPE);
		if (behavior instanceof RigParticleBehavior) behavior.dispose();
	}

	async function updateReference(): Promise<void> {
		if (!world) return;
		const withArt = showReference
			? layers.find((l) => l.art.assetKey && l.art.frames.length > 0)
			: undefined;
		if (!withArt) {
			reference?.destroy();
			reference = null;
			return;
		}
		const art = await resolveArt(withArt.art.assetKey);
		if (!art) return;
		let source: TextureSource;
		try {
			source = await loadPageSource(art.pageUrl, sourceCache);
		} catch (err) {
			console.warn('FxStage: reference page image load failed', art.pageUrl, err);
			return;
		}
		if (!reference) {
			reference = new Sprite();
			reference.alpha = 0.12;
			reference.anchor.set(0.5);
			world.addChildAt(reference, 0);
		}
		reference.texture = new Texture({ source });
	}

	// Re-bind the parameters whenever their definitions change (declared before the rebuild below so
	// a rebuild started by the same edit binds against the new set). Untracked: the binding reads the
	// layers, which must not re-run this.
	$effect(() => {
		void JSON.stringify(params);
		untrack(() => {
			refreshParams();
			// A drive on Max particles changes a material layer's capacity, which it reads at mount.
			if (app) void requestRebuild();
		});
	});

	// Rebuild whenever the doc's layers change — the doc is the source of truth.
	$effect(() => {
		// Touch the layers (deep) so this re-runs on any inspector edit, and the custom effects'
		// registration, so a material the page registers after the first build mounts then.
		void JSON.stringify(layers);
		void customElementFxVersion();
		if (app) void requestRebuild();
	});

	// Honour play/pause without a full rebuild. Only art-bound emitters emit (an unbound
	// layer would otherwise spawn invisible particles). `emitOn` is read before the loop: the first
	// run sees no emitters yet, and a read inside the loop alone would leave the effect with no
	// dependency, so a layer rebuilt while paused never emitted again after Play.
	$effect(() => {
		const on = emitOn;
		for (const { emitter, hasArt } of live.values()) {
			emitter.emit = on && hasArt;
		}
	});

	// Load / unload the Tier-B backdrop skeleton whenever the picked entry changes (the page
	// drives `rigEntry` from its backdrop picker). `syncRig` is generation-guarded + keyed,
	// so a no-op change returns early and a fast switch can't mount two skeletons.
	$effect(() => {
		void (rigEntry ? `${rigEntry.dir_b64}/${rigEntry.skeleton_file}` : null);
		if (ready) void syncRig();
	});

	// Re-play the chosen clip / re-apply the chosen skin on an ALREADY-loaded skeleton (a fresh
	// load applies them in `syncRig`; these handle the picker changing afterwards).
	$effect(() => {
		const animation = rigAnimation;
		if (ready && loadedRig) playFxAnimation(loadedRig.view, animation);
	});
	$effect(() => {
		const skin = rigSkin;
		if (ready && loadedRig) applyFxSkin(loadedRig.view, skin);
	});

	// --- path editing ---------------------------------------------------------
	const pathEntry = $derived(pathLayer ? layers.find((l) => l.key === pathLayer) : undefined);
	const editPath = $derived.by((): FxPath | undefined => {
		const b = pathEntry
			? behaviorsOf(pathEntry.config).find((x) => x.type === FX_PATH_BEHAVIOR_TYPE)
			: undefined;
		return b ? readFxPath(b.config) : undefined;
	});
	/** The points while a drag is in flight (the doc is written on release). */
	let dragPoints = $state<FxPathPoint[] | null>(null);
	const shownPoints = $derived(dragPoints ?? editPath?.curve.points ?? []);
	/** Emitter-local (the path's space) → stage px, for the edited layer; `null` = not drawn. */
	let pathXf = $state<Affine | null>(null);

	function updatePathTransform(): void {
		const entry = pathLayer ? live.get(pathLayer) : undefined;
		if (!entry || !editPath) {
			if (pathXf) pathXf = null;
			return;
		}
		const wt = entry.container.worldTransform;
		const pos = entry.layer.config.pos ?? { x: 0, y: 0 };
		// `ownerPos` is protected in the library's type, public at run time (the forces read it too).
		const owner = (entry.emitter as unknown as { ownerPos: { x: number; y: number } }).ownerPos;
		// The runtime turns the path, and the authored pos, by the emitter's rotation (a moving owner's).
		const rot = Number((entry.emitter as unknown as { rotation: number }).rotation) || 0;
		const cs = Math.cos(rot);
		const sn = Math.sin(rot);
		const ox = owner.x + pos.x * cs - pos.y * sn;
		const oy = owner.y + pos.x * sn + pos.y * cs;
		const next: Affine = {
			a: wt.a * cs + wt.c * sn,
			b: wt.b * cs + wt.d * sn,
			c: wt.c * cs - wt.a * sn,
			d: wt.d * cs - wt.b * sn,
			tx: wt.a * ox + wt.c * oy + wt.tx,
			ty: wt.b * ox + wt.d * oy + wt.ty,
		};
		const cur = pathXf;
		const same =
			!!cur &&
			(['a', 'b', 'c', 'd', 'tx', 'ty'] as const).every((k) => Math.abs(cur[k] - next[k]) < 0.01);
		if (!same) pathXf = next;
	}

	const toScreen = (xf: Affine, x: number, y: number): { x: number; y: number } => ({
		x: xf.a * x + xf.c * y + xf.tx,
		y: xf.b * x + xf.d * y + xf.ty,
	});

	function toLocal(xf: Affine, sx: number, sy: number): { x: number; y: number } {
		const det = xf.a * xf.d - xf.b * xf.c || 1;
		const dx = sx - xf.tx;
		const dy = sy - xf.ty;
		return { x: (xf.d * dx - xf.c * dy) / det, y: (xf.a * dy - xf.b * dx) / det };
	}

	function curveOf(points: FxPathPoint[]): FxPath['curve'] | undefined {
		return editPath ? { ...editPath.curve, points } : undefined;
	}

	const pathDraw = $derived.by(() => {
		const xf = pathXf;
		const curve = curveOf(shownPoints);
		if (!xf || !curve || shownPoints.length < 2) return undefined;
		const table = new FxPathTable(curve);
		const step = Math.max(table.length / 240, 1);
		const pt = { x: 0, y: 0 };
		let d = '';
		for (let s = 0; ; s = Math.min(table.length, s + step)) {
			table.pointAt(s, pt);
			const q = toScreen(xf, pt.x, pt.y);
			d += `${d ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
			if (s >= table.length) break;
		}
		const bezier = curve.kind === 'bezier';
		const anchors = shownPoints.map((p, i) => {
			const at = toScreen(xf, p.x, p.y);
			const hin = bezier && p.in ? toScreen(xf, p.x + p.in.x, p.y + p.in.y) : undefined;
			const hout = bezier && p.out ? toScreen(xf, p.x + p.out.x, p.y + p.out.y) : undefined;
			return { i, at, hin, hout };
		});
		return { d, anchors };
	});

	type PathPart = 'p' | 'in' | 'out';
	/** The drag in flight, with the layer it started on — it never writes another layer's points. */
	let pathDrag: {
		layer: string;
		index: number;
		part: PathPart;
		pointerId: number;
		moved: boolean;
	} | null = null;
	type BehaviorArrays = { initBehaviors: unknown[]; updateBehaviors: unknown[] };
	/** The preview standing in on the live emitter (`current`), and the behaviour it replaced. */
	let pathPreview: { arrays: BehaviorArrays; original: unknown; current: unknown } | null = null;

	// By type, not `instanceof`, as the runtime's tick hook does (an HMR re-run or a duplicate module
	// registers a second class).
	const isPathBehavior = (b: unknown): boolean =>
		(b as { constructor?: { type?: unknown } } | null)?.constructor?.type === FX_PATH_BEHAVIOR_TYPE;

	function swapBehavior(arrays: BehaviorArrays, from: unknown, to: unknown): void {
		const at = arrays.initBehaviors.indexOf(from);
		if (at !== -1) arrays.initBehaviors[at] = to;
		const u = arrays.updateBehaviors.indexOf(from);
		if (u !== -1) arrays.updateBehaviors[u] = to;
	}

	/**
	 * End the drag. A commit writes the points to the doc and leaves the preview (it shows those
	 * points) until the rebuild replaces it. A cancel, a layer switch or an unmount writes nothing
	 * and puts the emitter's own behaviour back — unless a rebuild already replaced the preview.
	 */
	function endPathDrag(commit: boolean): void {
		const drag = pathDrag;
		const points = dragPoints;
		const preview = pathPreview;
		pathDrag = null;
		dragPoints = null;
		pathPreview = null;
		const write =
			commit && drag?.moved && points && drag.layer === pathLayer ? onPathPoints : undefined;
		if (preview && !write && preview.arrays.initBehaviors.includes(preview.current))
			swapBehavior(preview.arrays, preview.current, preview.original);
		if (write && points) write(points);
	}

	// A layer switch, the path going away (an undo mid-drag) or the stage unmounting ends any drag.
	const pathShown = $derived(!!editPath);
	$effect(() => {
		void pathLayer;
		void pathShown;
		return () => endPathDrag(false);
	});

	function stagePoint(e: PointerEvent | MouseEvent): { x: number; y: number } {
		const r = host?.getBoundingClientRect();
		return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
	}

	/** Snap `p` to the nearest 15° from `from`, keeping its distance. */
	function snap15(from: { x: number; y: number }, p: { x: number; y: number }) {
		const dx = p.x - from.x;
		const dy = p.y - from.y;
		const len = Math.hypot(dx, dy);
		const step = Math.PI / 12;
		const a = Math.round(Math.atan2(dy, dx) / step) * step;
		return { x: from.x + Math.cos(a) * len, y: from.y + Math.sin(a) * len };
	}

	/** Preview a dragged curve on the live emitter without re-initialising it. */
	function previewPath(points: FxPathPoint[]): void {
		const entry = pathDrag ? live.get(pathDrag.layer) : undefined;
		if (!entry || !editPath) return;
		const arrays = entry.emitter as unknown as BehaviorArrays;
		const old = arrays.initBehaviors.find(isPathBehavior);
		if (!old) return;
		const fresh = new FxPathBehavior({ ...editPath, curve: { ...editPath.curve, points } });
		// A rebuild mid-drag refills the same arrays: what it put there is the original now.
		const original = pathPreview?.current === old ? pathPreview.original : old;
		pathPreview = { arrays, original, current: fresh };
		swapBehavior(arrays, old, fresh);
	}

	function onHandleDown(e: PointerEvent, index: number, part: PathPart): void {
		e.stopPropagation();
		e.preventDefault();
		if (part === 'p' && e.altKey) {
			if (shownPoints.length > 2) onPathPoints?.(shownPoints.filter((_, i) => i !== index));
			return;
		}
		if (!pathLayer) return;
		endPathDrag(false);
		pathDrag = { layer: pathLayer, index, part, pointerId: e.pointerId, moved: false };
		dragPoints = shownPoints.map((p) => JSON.parse(JSON.stringify(p)) as FxPathPoint);
		(e.currentTarget as Element).setPointerCapture(e.pointerId);
	}

	function onHandleMove(e: PointerEvent): void {
		const drag = pathDrag;
		if (!drag || drag.pointerId !== e.pointerId || !dragPoints || !pathXf) return;
		e.stopPropagation();
		const sp = stagePoint(e);
		let local = toLocal(pathXf, sp.x, sp.y);
		const points = dragPoints.map((p) => ({ ...p }));
		const anchor = points[drag.index];
		if (drag.part === 'p') {
			const prev = points[drag.index - 1] ?? points[drag.index + 1];
			if (e.shiftKey && prev) local = snap15(prev, local);
			points[drag.index] = { ...anchor, x: local.x, y: local.y };
		} else {
			if (e.shiftKey) local = snap15(anchor, local);
			points[drag.index] = {
				...anchor,
				[drag.part]: { x: local.x - anchor.x, y: local.y - anchor.y },
			};
		}
		drag.moved = true;
		dragPoints = points;
		previewPath(points);
	}

	function onHandleUp(e: PointerEvent): void {
		if (pathDrag?.pointerId !== e.pointerId) return;
		e.stopPropagation();
		endPathDrag(true);
		const el = e.currentTarget as Element;
		if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
	}

	/** `pointercancel` / `lostpointercapture`: the drag ends without writing the doc. */
	function onHandleCancel(e: PointerEvent): void {
		if (pathDrag?.pointerId === e.pointerId) endPathDrag(false);
	}

	function onCurveDblClick(e: MouseEvent): void {
		e.stopPropagation();
		const curve = curveOf(shownPoints);
		if (!pathXf || !curve || pathDrag || shownPoints.length >= FX_PATH_MAX_POINTS) return;
		const sp = stagePoint(e);
		const local = toLocal(pathXf, sp.x, sp.y);
		const table = new FxPathTable(curve);
		const hit = table.nearest(local.x, local.y);
		const on = table.pointAt(hit.s, { x: 0, y: 0 });
		const points = [...shownPoints];
		points.splice(table.segmentAt(hit.s) + 1, 0, { x: on.x, y: on.y });
		onPathPoints?.(points);
	}

	// --- pan / zoom -----------------------------------------------------------
	let dragging = false;
	let lastX = 0;
	let lastY = 0;

	function onPointerDown(e: PointerEvent): void {
		dragging = true;
		lastX = e.clientX;
		lastY = e.clientY;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}
	function onPointerMove(e: PointerEvent): void {
		if (!dragging) return;
		view = { ...view, x: view.x + (e.clientX - lastX), y: view.y + (e.clientY - lastY) };
		lastX = e.clientX;
		lastY = e.clientY;
		applyView();
	}
	function onPointerUp(e: PointerEvent): void {
		dragging = false;
		(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
	}
	function onWheel(e: WheelEvent): void {
		e.preventDefault();
		const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
		const next = Math.min(8, Math.max(0.1, view.scale * factor));
		view = { ...view, scale: next };
		applyView();
	}

	export function resetView(): void {
		centerWorld();
	}
</script>

<div
	class="stage"
	bind:this={host}
	onpointerdown={onPointerDown}
	onpointermove={onPointerMove}
	onpointerup={onPointerUp}
	onwheel={onWheel}
>
	{#if pathDraw}
		<svg class="pathsvg" aria-label="Path editor">
			<path
				class="curvehit"
				d={pathDraw.d}
				role="presentation"
				onpointerdown={(e) => e.stopPropagation()}
				ondblclick={onCurveDblClick}
			/>
			<path class="curve" d={pathDraw.d} />
			{#each pathDraw.anchors as anchor (anchor.i)}
				{#each [['in', anchor.hin], ['out', anchor.hout]] as const as [part, h] (part)}
					{#if h}
						<line class="arm" x1={anchor.at.x} y1={anchor.at.y} x2={h.x} y2={h.y} />
						<circle
							class="handle"
							cx={h.x}
							cy={h.y}
							r="4"
							role="presentation"
							onpointerdown={(e) => onHandleDown(e, anchor.i, part)}
							onpointermove={onHandleMove}
							onpointerup={onHandleUp}
							onpointercancel={onHandleCancel}
							onlostpointercapture={onHandleCancel}
						/>
					{/if}
				{/each}
				<circle
					class="anchor"
					class:first={anchor.i === 0}
					cx={anchor.at.x}
					cy={anchor.at.y}
					r="6"
					role="presentation"
					onpointerdown={(e) => onHandleDown(e, anchor.i, 'p')}
					onpointermove={onHandleMove}
					onpointerup={onHandleUp}
					onpointercancel={onHandleCancel}
					onlostpointercapture={onHandleCancel}
				>
					<title>Point {anchor.i + 1} — drag to move, Alt-click to remove</title>
				</circle>
			{/each}
		</svg>
	{/if}
</div>

<style>
	.stage {
		width: 100%;
		height: 100%;
		touch-action: none;
		cursor: grab;
		overflow: hidden;
		position: relative;
	}
	.stage:active {
		cursor: grabbing;
	}
	.pathsvg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
		overflow: visible;
	}
	.pathsvg .curve {
		fill: none;
		stroke: #38bdf8;
		stroke-width: 1.5;
		stroke-dasharray: 6 4;
	}
	.pathsvg .curvehit {
		fill: none;
		stroke: transparent;
		stroke-width: 12;
		pointer-events: stroke;
		cursor: copy;
	}
	.pathsvg .arm {
		stroke: #94a3b8;
		stroke-width: 1;
	}
	.pathsvg .anchor,
	.pathsvg .handle {
		pointer-events: all;
		cursor: move;
		stroke: #0b0e13;
		stroke-width: 1.5;
	}
	.pathsvg .anchor {
		fill: #38bdf8;
	}
	.pathsvg .anchor.first {
		fill: #f59e0b;
	}
	.pathsvg .handle {
		fill: #e2e8f0;
	}
</style>
