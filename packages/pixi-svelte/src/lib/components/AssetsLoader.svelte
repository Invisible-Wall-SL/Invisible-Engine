<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import * as PIXI from 'pixi.js';
	import { darkTintProgram } from 'engine-rig/pixi';

	import { getContextApp } from '../context.svelte';
	import { getProcessed } from '../assetLoad';
	import { noteKtx2Fallback } from '../ktx2Transcoder';
	import {
		collectTextureSources,
		compileProgram,
		isDistanceFieldFont,
		warmGpu,
	} from '../gpuWarmup';
	import { lowMemoryDevice } from '../textureResidency';
	import { LOADING_HOLD_LIMIT_MS, pacedProgress } from '../loadingPace';
	import { WARMUP_PROGRESS_SHARE } from '../warmupSchedule';
	import type { Asset, LoadedAssets, RawAsset } from '../types';

	type Props = {
		children: Snippet;
		/** Drawn once the game's boot assets (`stateApp.bootAssetKeys`) are in and until the
		 *  preloads are: the game's own loading screen, up while the rest of it loads. */
		loading?: Snippet;
	};

	const props: Props = $props();
	const context = getContextApp();

	let preLoaded = $state(false);
	let bootLoaded = $state(false);
	let preloadStarted = false;
	/** Loaded with the boot assets, so neither wave loads (or counts) them again. */
	let bootNames: string[] = [];

	const assetNameList = $derived(
		context.stateApp.assets
			? Object.keys(context.stateApp.assets).filter(
					(key) => Boolean(context.stateApp.assets?.[key].preload) === false,
				)
			: [],
	);

	const preAssetNameList = $derived(
		context.stateApp.assets
			? Object.keys(context.stateApp.assets).filter(
					(key) => context.stateApp.assets?.[key].preload === true,
				)
			: [],
	);

	let counter = 0;
	/** The loading bar's share for the asset loads; the GPU warm-up fills the rest. */
	const loadShare = 100 - WARMUP_PROGRESS_SHARE;
	/** Every texture loaded, uploaded and kept resident before the game is told it is loaded. */
	const loadedSources = new Set<PIXI.TextureSource>();
	let loadedRigs = false;
	/** Distance-field bitmap fonts loaded: their shader is built by drawing one, ahead of play. */
	const loadedSdfFonts: PIXI.BitmapFont[] = [];

	/** The load's real progress; `stateApp.loadingProgress` is what the bar shows of it. */
	let progress = 0;
	/** When the player first saw the loading bar: drawn, with no boot cover over it. */
	let barSeenAt: number | undefined;

	const shownProgress = () => {
		const { loadingBarShown, loadingBarMinMs } = context.stateApp;
		if (!loadingBarShown) return progress;
		const seenMs = barSeenAt === undefined ? undefined : performance.now() - barSeenAt;
		return pacedProgress(progress, seenMs, loadingBarMinMs);
	};
	const setProgress = (value: number) => {
		progress = value;
		context.stateApp.loadingProgress = shownProgress();
	};

	$effect(() => {
		const { loadingBarShown, bootCovered, loadingBarMinMs, loaded } = context.stateApp;
		if (!loadingBarMinMs || !loadingBarShown || bootCovered || loaded) return;
		barSeenAt ??= performance.now();
		let frame = requestAnimationFrame(function tick() {
			context.stateApp.loadingProgress = shownProgress();
			frame = requestAnimationFrame(tick);
		});
		return () => cancelAnimationFrame(frame);
	});

	/** Waits for the boot cover to leave and the bar to be seen filling, in a game that paces it. A
	 *  timer, not frames: a hidden tab draws none, and must still finish loading. */
	const bootScreensSeen = async () => {
		if (!context.stateApp.loadingBarMinMs) return;
		context.stateApp.loadingHeld = true;
		const limit = performance.now() + LOADING_HOLD_LIMIT_MS;
		while ((context.stateApp.bootCovered || shownProgress() < 100) && performance.now() < limit) {
			await new Promise((resolve) => setTimeout(resolve, 30));
		}
	};

	/** Both waves count, the preloads first: they hold most of a game's art, and leaving them out
	 *  kept the bar at 0% for most of the load. */
	const onProgress = (value: number) => {
		if (value !== 1) return;
		counter = counter + 1;
		const total = preAssetNameList.length + assetNameList.length;
		setProgress(Math.min(1, counter / total) * loadShare);
	};

	/** `entry` is read once by the caller: `stateApp.assets` is reassigned while loads are in flight
	 *  (the runtime re-merge, the stock-asset skip in `Game.svelte`), so it is not re-read here. */
	const loadAsset = async (
		key: string,
		entry: Asset,
		src: Asset['src'],
		resolution: number | undefined,
		frame?: Asset['frame'],
	) => {
		const { type, namespace, family } = entry;
		const loadSrc =
			type === 'spine'
				? Object.values(src).filter((item) => typeof item === 'string')
				: resolution !== undefined && typeof src === 'string'
					? { src, data: { resolution } }
					: src;
		const rawAsset = await PIXI.Assets.load<RawAsset>(loadSrc, onProgress);
		collectTextureSources(rawAsset, loadedSources);
		if (type === 'spine') loadedRigs = true;
		if (isDistanceFieldFont(rawAsset)) loadedSdfFonts.push(rawAsset);
		return getProcessed({ key, rawAsset, type, src, namespace, family, resolution, frame });
	};

	const loadAssets = async (nameList: string[]) => {
		const loadedAssetsArray = await Promise.all(
			nameList.map(async (key) => {
				const entry = context.stateApp.assets?.[key];
				if (!entry) return;
				try {
					return await loadAsset(key, entry, entry.src, entry.resolution, entry.frame);
				} catch (error) {
					if (!entry.fallback) {
						console.error(error);
						return;
					}
					noteKtx2Fallback(key, error);
					try {
						return await loadAsset(key, entry, entry.fallback, entry.fallbackResolution);
					} catch (fallbackError) {
						console.error(fallbackError);
					}
				}
			}),
		);

		return loadedAssetsArray.reduce(
			(acc, cur) => ({
				...acc,
				...cur,
			}),
			{} as LoadedAssets,
		);
	};

	/** Waits while the game is still choosing its boot screens (`bootAssetKeys` null); a game
	 *  that names none (undefined) loads as before. */
	$effect(() => {
		const bootKeys = context.stateApp.bootAssetKeys;
		if (!preLoaded && !preloadStarted && bootKeys !== null) {
			preloadStarted = true;
			(async () => {
				const bootList = [...preAssetNameList, ...assetNameList].filter((key) =>
					bootKeys?.includes(key),
				);
				const preList = preAssetNameList.filter((key) => !bootList.includes(key));
				let bootAssets: LoadedAssets = {};
				if (bootList.length > 0) {
					bootAssets = await loadAssets(bootList);
					bootNames = bootList;
					context.stateApp.loadedAssets = { ...context.stateApp.loadedAssets, ...bootAssets };
				}
				if (bootKeys) bootLoaded = true;
				if (preList.length > 0) {
					const preLoadedAssets = await loadAssets(preList);
					if (preLoadedAssets)
						context.stateApp.loadedAssets = { ...bootAssets, ...preLoadedAssets };
				}
				preLoaded = true;
			})();
		}
	});

	/**
	 * Warm the GPU, then say the game is loaded. Run untracked: when nothing is left to load after
	 * the preloads, no `await` comes before it, and every state its warm-ups read (the flow's shown
	 * screens) would re-run the load effect mid-load, warming the GPU, and mounting the start-up
	 * screens ahead, twice.
	 */
	const finishLoad = async () => {
		const renderer = context.stateApp.pixiApplication?.renderer;
		// Never in the way of the game starting: a warm-up that fails leaves the old lazy path.
		if (renderer) {
			try {
				if (loadedRigs) compileProgram(renderer, darkTintProgram());
				await warmGpu(renderer, loadedSources, {
					keepResident: !lowMemoryDevice(),
					fonts: loadedSdfFonts,
					onProgress: (done) => {
						setProgress(loadShare + done * WARMUP_PROGRESS_SHARE);
					},
				});
			} catch (error) {
				console.warn('[gpu-warmup]', error);
			}
		}
		setProgress(100);
		await bootScreensSeen();
		context.stateApp.loadingProgress = 100;
		context.stateApp.loaded = true;
	};

	$effect(() => {
		if (!context.stateApp.loaded && preLoaded) {
			(async () => {
				const postList = assetNameList.filter((key) => !bootNames.includes(key));
				if (postList.length > 0) {
					const postLoadedAssets = await loadAssets(postList);
					if (postLoadedAssets)
						context.stateApp.loadedAssets = {
							...context.stateApp.loadedAssets,
							...postLoadedAssets,
						};
				}
				await untrack(finishLoad);
			})();
		}
	});
</script>

{#if preLoaded}
	{@render props.children()}
{:else if bootLoaded}
	{@render props.loading?.()}
{/if}
