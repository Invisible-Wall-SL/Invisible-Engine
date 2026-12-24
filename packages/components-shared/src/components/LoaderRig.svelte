<script lang="ts">
	import * as RIG from 'engine-rig/pixi';
	import { Application, Assets, Container } from 'pixi.js';
	import {
		BOOT_SPLASH_DEFAULT_SIZE,
		BOOT_SPLASH_HOLD_MS,
		type BootSplashEntry,
	} from 'constants-shared/bootSplash';

	/**
	 * ONE boot-splash tier: a rig logo on a solid background, as a full-screen overlay.
	 * The rig replaces the gif that `LoaderStakeEngine` / `LoaderExample` showed, so the
	 * mark is produced by our own pipeline instead of being a baked image.
	 *
	 * It stands up its OWN tiny `Application` rather than borrowing the game's, because it is a
	 * page overlay above the game's canvas. What the implementation is built around:
	 *
	 *  - **Ready before its turn.** Until `play`, the tier only prepares, out of sight: the WebGL
	 *    context, the atlas, the rig and one drawn frame, which compiles its program and uploads
	 *    its page. On a phone the context alone held the main thread ~70 ms on the splash's first
	 *    frame. When `play` turns on, the clip starts from its first frame.
	 *  - **The context MUST be released.** A `WebGLRenderingContext` is a capped resource
	 *    (~16 live contexts before the browser starts dropping the oldest). `destroy()` in the
	 *    effect teardown is load-bearing, not tidiness. Same cap that bit the always-mounted rig
	 *    previews in `/symbols`.
	 *  - **Nothing here may block boot.** Every failure path — no WebGL, a 404 atlas, a
	 *    skeleton the runtime rejects, an animation name that no longer exists — calls
	 *    `oncomplete()` once the tier's turn comes, and gets out of the way. A broken logo must
	 *    cost the player a blank 2 seconds at worst, never a game that won't start.
	 *
	 * The background paints from CSS immediately, before the rig loads, so the splash never
	 * flashes white while its art is in flight.
	 */
	type Props = {
		entry: BootSplashEntry;
		/** Deploy-tree URL prefix, ending in `/` (`assets/` baked, the launcher's
		 * `/api/deploy/f/…/` in runtime mode — both preserve file extensions, which
		 * `Assets.load` needs to pick a parser). */
		assetBase: string;
		/** The tier's turn: until then it only prepares, hidden. */
		play?: boolean;
		/** Its clip has started on screen. */
		onstart?: () => void;
		/** Repeat the clip for as long as the tier is up. */
		loop?: boolean;
		/** Stay up past the first play of the clip while this holds, up to `MAX_HOLD_MS`. */
		hold?: boolean;
		oncomplete: () => void;
	};

	const {
		entry,
		assetBase,
		play = true,
		onstart,
		loop = false,
		hold = false,
		oncomplete,
	}: Props = $props();

	/** Hard ceiling on one tier, however long its animation is — a looping or mis-authored
	 * clip must not strand the player on the splash. */
	const MAX_TIER_MS = 6000;
	/** The same for a tier told to `hold`: what it waits for may never come. */
	const MAX_HOLD_MS = 12_000;

	let host: HTMLDivElement | undefined = $state();
	let fading = $state(false);
	/** Prepared: `start` plays it. */
	let ready = $state(false);
	/** Preparing failed: the tier ends as soon as its turn comes. */
	let failed = $state(false);
	/** On screen for its minimum: it ends once nothing holds it. */
	let played = $state(false);
	let start: (() => void) | undefined;
	/** Guards against the fade-out running twice (animation end AND the timer). */
	let finished = false;

	function finish() {
		if (finished) return;
		finished = true;
		fading = true;
		// Let the CSS opacity transition play before the parent unmounts us.
		setTimeout(oncomplete, 400);
	}

	$effect(() => {
		const el = host;
		if (!el) return;

		let app: Application | undefined;
		let disposed = false;
		const urls = [`${assetBase}${entry.atlas}`, `${assetBase}${entry.skeleton}`];
		const timers: ReturnType<typeof setTimeout>[] = [];

		void (async () => {
			try {
				app = new Application();
				await app.init({
					// WebGPU inits on mobile but paints nothing (blank canvas on iOS/Pixel), and a
					// splash that renders nothing is worse than no splash — pin WebGL.
					preference: 'webgl',
					backgroundAlpha: 0,
					antialias: true,
					resolution: window.devicePixelRatio || 1,
					autoDensity: true,
					resizeTo: el,
					autoStart: false,
				});
				if (disposed) return;
				el.appendChild(app.canvas);

				// `Assets.load(string[])` resolves to a record KEYED BY URL, not an array — the same
				// shape `pixi-svelte`'s `getProcessed` indexes with `rawAsset[src.atlas]`. Destructuring
				// it as a tuple yields `undefined` and silently skips the splash.
				const loaded = (await Assets.load(urls)) as Record<string, unknown>;
				const atlas = loaded[urls[0]] as RIG.TextureAtlas | undefined;
				const skeletonRaw = loaded[urls[1]];
				if (disposed) return;
				if (!atlas || skeletonRaw == null) throw new Error('boot rig assets missing');

				const attachmentLoader = new RIG.AtlasAttachmentLoader(atlas);
				const parser =
					skeletonRaw instanceof Uint8Array
						? new RIG.SkeletonBinary(attachmentLoader)
						: new RIG.SkeletonJson(attachmentLoader);
				parser.scale = entry.scale || 1;
				const skeletonData = parser.readSkeletonData(skeletonRaw as never);

				const rig = new RIG.RigView({ skeletonData, autoUpdate: false });
				const holder = new Container();
				holder.addChild(rig);
				app.stage.addChild(holder);

				// A named animation that no longer exists must not leave the skeleton on its setup
				// pose — that renders EMPTY and reads as a broken splash. Fall back to the first
				// clip, and only then to the static pose.
				const named = entry.animation ? skeletonData.findAnimation(entry.animation) : null;
				const clip = named ?? skeletonData.animations[0] ?? null;
				if (clip) rig.state.setAnimation(0, clip.name, loop);

				const fit = () => {
					const w = skeletonData.width || rig.width || 1;
					const h = skeletonData.height || rig.height || 1;
					// Fit inside a conservative box so a wide mark can't touch the screen edges on
					// mobile; the smaller of the two axes wins so nothing is ever cropped. The author's
					// `size` then scales that fit — RELATIVE, so one value holds on every screen, and
					// applied after the fit because the fit normalizes the parser's `scale` away.
					const fitted = Math.min((app!.screen.width * 0.6) / w, (app!.screen.height * 0.45) / h);
					const scale = fitted * (entry.size ?? BOOT_SPLASH_DEFAULT_SIZE);
					holder.scale.set(scale > 0 && Number.isFinite(scale) ? scale : 1);
					holder.position.set(app!.screen.width / 2, app!.screen.height / 2);
				};
				fit();
				app.renderer.on('resize', fit);

				// The clip's first frame, drawn once now: its program and its page reach the GPU here.
				rig.update(0);
				app.render();

				// Hold for the same beat the gif loaders used, extended to cover a longer clip.
				const clipMs = clip ? clip.duration * 1000 : 0;
				const running = app;
				start = () => {
					start = undefined;
					rig.autoUpdate = true;
					running.start();
					onstart?.();
					timers.push(
						setTimeout(
							() => (played = true),
							Math.min(Math.max(clipMs, BOOT_SPLASH_HOLD_MS), MAX_TIER_MS),
						),
						setTimeout(finish, MAX_HOLD_MS),
					);
				};
				ready = true;
			} catch (err) {
				console.warn('[bootSplash] tier failed to render — skipping it:', err);
				failed = true;
			}
		})();

		return () => {
			disposed = true;
			for (const t of timers) clearTimeout(t);
			// Release the GL context + textures: a page holds only so many live contexts.
			app?.destroy({ removeView: true }, { children: true, texture: true, textureSource: true });
			void Assets.unload(urls).catch(() => {});
		};
	});

	$effect(() => {
		if (!play) return;
		if (failed || (played && !hold)) finish();
		else if (ready) start?.();
	});
</script>

<div
	class="boot-splash"
	class:waiting={!play}
	class:fading
	style="--boot-splash-background: {entry.background};"
	bind:this={host}
></div>

<style>
	.boot-splash {
		position: absolute;
		inset: 0;
		z-index: 999;
		overflow: hidden;
		background-color: var(--boot-splash-background);
		transition: opacity 0.4s ease;
	}

	.boot-splash.waiting {
		visibility: hidden;
	}

	.boot-splash.fading {
		opacity: 0;
	}

	.boot-splash :global(canvas) {
		display: block;
		width: 100%;
		height: 100%;
	}
</style>
