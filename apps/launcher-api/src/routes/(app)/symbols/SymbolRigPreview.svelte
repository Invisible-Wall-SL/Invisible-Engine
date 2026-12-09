<script lang="ts">
	import { onMount } from 'svelte';
	import {
		disposeRigInstance,
		loadRigInstance,
		measureRigBounds,
		type RigArtBounds,
		type RigInstance,
	} from '../editor/editorRig.client';
	import {
		createSceneRenderer,
		getRigPhysics,
		type RigSceneRenderer,
	} from '../editor/rigRuntime.client';
	import CellLoading from './CellLoading.svelte';

	interface Props {
		/** Rig bundle key (the `assetKey` of a rig cell). */
		assetKey: string;
		/** Animation to play; falls back to the skeleton's first animation. */
		animationName?: string;
		/** Square CSS size of the preview canvas. */
		size: number;
		/** Reports the bundle's animation names once loaded (drives the cell editor). */
		onAnimations?: (names: string[]) => void;
		/** Reports a bundle that could not be loaded (the preview then says "no rig"). */
		onFailed?: () => void;
		/** Bumped by the page's "Reload from R2" — re-fetches the skeleton + pages
		 *  (with a fresh `?v=`) so a re-exported bundle refreshes without a reload. */
		reloadToken?: number;
	}
	let { assetKey, animationName, size, onAnimations, onFailed, reloadToken = 0 }: Props = $props();

	let canvas: HTMLCanvasElement | null = $state(null);
	let gl: WebGLRenderingContext | null = null;
	let renderer: RigSceneRenderer | null = null;
	let instance: RigInstance | null = null;
	// Measured ONCE per instance: `measureRigBounds` runs `setToSetupPose()` on its
	// fallback path, which would wipe the applied animation frame if the render loop
	// re-measured. The rect is pose-independent, so once is also correct.
	let artBounds: RigArtBounds | null = null;
	let raf = 0;
	let lastTime = 0;
	let playingAnim: string | null = null;
	let status = $state<'loading' | 'ready' | 'error'>('loading');
	/** Waiting for {@link snapshot}: answered by the next frame drawn. */
	let snapshots: ((copy: HTMLCanvasElement | null) => void)[] = [];

	/** A rig is loaded and drawing. */
	export function isReady(): boolean {
		return status === 'ready';
	}

	/**
	 * A 2D copy of the next frame drawn (the Element FX ▶ plays on it), or null when none comes: no
	 * rig, or the rig or the preview went away first. Copied in the frame's own task because the
	 * context does not preserve its drawing buffer: read from any other task, the canvas is blank.
	 */
	export function snapshot(): Promise<HTMLCanvasElement | null> {
		if (status !== 'ready') return Promise.resolve(null);
		return new Promise((resolve) => snapshots.push(resolve));
	}

	function answerSnapshots(drawn: HTMLCanvasElement | null): void {
		if (!snapshots.length) return;
		const waiting = snapshots;
		snapshots = [];
		let copy: HTMLCanvasElement | null = null;
		if (drawn) {
			copy = document.createElement('canvas');
			copy.width = drawn.width;
			copy.height = drawn.height;
			copy.getContext('2d')?.drawImage(drawn, 0, 0);
		}
		for (const resolve of waiting) resolve(copy);
	}

	// Attempt the load ONCE per key. `ensure()` runs every animation frame, so the
	// guard must short-circuit after the FIRST attempt whether it succeeded or FAILED
	// — otherwise a failing key (missing rig, 404, network) re-fetches every frame
	// and floods the browser (ERR_INSUFFICIENT_RESOURCES). `loadedKey` is set
	// synchronously before the await, so the very next frame already short-circuits.
	// Guard key folds in `reloadToken` so a "Reload from R2" bump re-runs the load
	// (re-fetching the descriptor + skeleton + pages with the new `?v=`) for the
	// SAME bundle key, exactly as a key change would.
	let loadedKey = '';
	/** Set on unmount: a load that lands afterwards is dropped, and reports nothing. */
	let destroyed = false;
	const wantKey = $derived(`${assetKey}\n${reloadToken}`);
	async function ensure(): Promise<void> {
		// Canvas/GL not ready yet → don't claim the key; retry next frame.
		if (!ensureGl() || !gl) return;
		if (loadedKey === wantKey) return;
		loadedKey = wantKey;
		teardownInstance();
		status = 'loading';
		const inst = await loadRigInstance(assetKey, gl, reloadToken);
		if (destroyed || loadedKey !== wantKey) {
			// The preview went away, or a newer key won the race — drop this stale instance.
			if (inst) disposeRigInstance(inst);
			return;
		}
		if (!inst) {
			status = 'error';
			onFailed?.();
			return;
		}
		if (!renderer && canvas) renderer = createSceneRenderer(canvas, gl);
		instance = inst;
		artBounds = measureRigBounds(inst);
		playingAnim = null;
		status = 'ready';
		onAnimations?.(inst.data.animations.map((a) => a.name));
	}

	function ensureGl(): boolean {
		if (gl) return true;
		if (!canvas) return false;
		const ctx = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true });
		if (!ctx) return false;
		gl = ctx;
		return true;
	}

	function teardownInstance(): void {
		answerSnapshots(null);
		if (instance) {
			disposeRigInstance(instance);
			instance = null;
		}
		artBounds = null;
		playingAnim = null;
	}

	/**
	 * Contain-fit the rig into the square canvas (centred) against `measureRigBounds` —
	 * the AUTHORED skeleton box, read where the header puts it, which is the same rect the
	 * game's `rigSizeScale` + `anchor={0.5}` and the Scene Editor's reel cells fit. This
	 * preview used to fit live setup-pose
	 * bounds instead, which disagrees with what ships whenever a rig's canvas and its
	 * resting art differ: the scatter's invisible ray burst (bones scaled ×4) made the grid
	 * draw a gem a third the size the board shows.
	 */
	function fitSkeleton(inst: RigInstance, w: number, h: number): void {
		const skel = inst.skeleton;
		const { offX, offY, bw, bh } = (artBounds ??= measureRigBounds(inst));
		skel.scaleX = 1;
		skel.scaleY = 1;
		skel.setToSetupPose();
		skel.updateWorldTransform(getRigPhysics());
		// No inset — the declared canvas fills the box, matching the board and the grid's own
		// `SymbolRigStage`. See the sizing note there for why the game's ×2 load scale and
		// ×0.5 `SYMBOL_RIG_FILL` net out to one full cell.
		const s = Math.min(w / bw, h / bh);
		const cx = offX + bw / 2;
		const cy = offY + bh / 2;
		skel.x = w / 2 - s * cx;
		skel.y = h / 2 + s * cy;
		skel.scaleX = s;
		// Runtime art is y-up; the camera is y-down → flip.
		skel.scaleY = -s;
	}

	function frame(now: number): void {
		raf = requestAnimationFrame(frame);
		if (!canvas) return;
		void ensure();
		const delta = lastTime ? (now - lastTime) / 1000 : 0;
		lastTime = now;
		if (!gl || !renderer || !instance) return;

		const dpr = window.devicePixelRatio || 1;
		const w = Math.floor(size * dpr);
		const h = Math.floor(size * dpr);
		if (canvas.width !== w || canvas.height !== h) {
			canvas.width = w;
			canvas.height = h;
		}
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT);

		const cam = renderer.camera;
		cam.viewportWidth = canvas.width;
		cam.viewportHeight = canvas.height;
		cam.up.x = 0;
		cam.up.y = -1;
		cam.up.z = 0;
		const camZoom = 1 / dpr;
		cam.zoom = camZoom;
		cam.position.x = (canvas.width / 2) * camZoom;
		cam.position.y = (canvas.height / 2) * camZoom;
		cam.position.z = 0;
		cam.update();
		gl.viewport(0, 0, canvas.width, canvas.height);

		const want = animationName || instance.firstAnimation;
		if (want && playingAnim !== want) {
			try {
				instance.animationState.setAnimation(0, want, true);
				playingAnim = want;
			} catch {
				/* unknown animation — leave whatever plays */
			}
		}

		fitSkeleton(instance, size, size);
		// The camera (up=(0,-1,0)) mirrors X about the viewport centre; negate scaleX
		// + place the origin at `size - x` to compensate, mirroring the editor layer.
		instance.skeleton.x = size - instance.skeleton.x;
		instance.skeleton.scaleX = -instance.skeleton.scaleX;
		if (playingAnim) instance.animationState.update(delta);
		instance.animationState.apply(instance.skeleton);
		instance.skeleton.updateWorldTransform(getRigPhysics());
		renderer.begin();
		renderer.drawSkeleton(instance.skeleton, instance.premultipliedAlpha);
		renderer.end();
		answerSnapshots(canvas);
	}

	onMount(() => {
		raf = requestAnimationFrame(frame);
		return () => {
			destroyed = true;
			if (raf) cancelAnimationFrame(raf);
			teardownInstance();
			try {
				renderer?.dispose();
			} catch {
				/* context teardown */
			}
			renderer = null;
			gl?.getExtension('WEBGL_lose_context')?.loseContext();
			gl = null;
		};
	});
</script>

<div class="wrap" style:width="{size}px" style:height="{size}px">
	<canvas bind:this={canvas} style:width="{size}px" style:height="{size}px"></canvas>
	{#if status === 'loading'}
		<div class="ld"><CellLoading {size} /></div>
	{:else if status === 'error'}
		<span class="overlay err">no rig</span>
	{/if}
</div>

<style>
	.wrap {
		position: relative;
		display: grid;
		place-items: center;
		border-radius: 4px;
		background: #0b0b10;
	}
	canvas {
		display: block;
	}
	.ld {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		pointer-events: none;
	}
	.overlay {
		position: absolute;
		font-size: 10px;
		color: #666;
		pointer-events: none;
	}
	.overlay.err {
		color: #8a5a5a;
	}
</style>
