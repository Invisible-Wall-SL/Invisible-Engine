<script lang="ts">
	import { onMount } from 'svelte';
	import {
		BOOT_SPLASH_INDEX_FILE,
		type BootSplashEntry,
		type BootSplashIndex,
	} from 'constants-shared/bootSplash';
	import LoaderRig from './LoaderRig.svelte';

	/**
	 * The pre-game splash SEQUENCE: the engine mark, then the game's own mark, each a rig
	 * exported to `deploy/_boot/` (see `constants-shared/bootSplash`). Replaces the pair of
	 * hardcoded gif loaders — `LoaderStakeEngine` (the old vendor mark, shipped in every app's
	 * `static/`) and `LoaderExample` ("Add Your Loader").
	 *
	 * ORDERING. `apps/lines` paints the `#ie-boot` overlay (the Invisible Wall bar) from the HTML
	 * shell while it connects to R2. This sequence mounts once that is over, as the engine
	 * starts: the engine mark plays as soon as it has drawn, and lifts the overlay as it does,
	 * so it covers the engine's start while the game begins loading under it. It plays its clip
	 * through at least once, and loops until `engineReady` (the game's loading screen is drawn), so
	 * nothing blank shows between the two; `onengineend` then says the game is uncovered.
	 * The game mark waits for `gameReady`, after the game's own loading screen and bar. The order
	 * is: Invisible Wall bar → engine mark → the game's loading bar → game mark → game. Every tier prepares
	 * as soon as the index is read (`LoaderRig`'s `play`), so its WebGL context, art and first
	 * draw are paid before its turn.
	 *
	 * Every failure is a SKIP, never a stall: no index, an empty index, a tier that won't
	 * render — each falls through to `oncomplete` and the game shows.
	 */
	type Props = {
		/** Deploy-tree URL prefix, ending in `/`. Defaults to the baked page-relative mirror;
		 * `apps/lines` passes the launcher's absolute base when booting in runtime mode. */
		assetBase?: string;
		/** The game has loaded: its mark may play. */
		gameReady?: boolean;
		/** The engine is up (the game's own loading screen is drawn): the engine mark may end. */
		engineReady?: boolean;
		/** No engine mark is over the game any more, or there was none. */
		onengineend?: () => void;
		oncomplete?: () => void;
	};

	const {
		assetBase = 'assets/',
		gameReady = true,
		engineReady = true,
		onengineend,
		oncomplete,
	}: Props = $props();

	type BootShell = { done?: () => void };
	type Tier = { entry: BootSplashEntry; game: boolean };

	let queue = $state<Tier[]>([]);
	let index = $state(0);

	/** The screenshot harness keeps the marks after the load, where its frames have always met
	 *  them, so every screen after the boot still compares with `main`'s. */
	const marksAfterLoad = !!(globalThis as { __IE_DETERMINISM__?: unknown }).__IE_DETERMINISM__;

	/** The engine mark is on screen: the shell's overlay can go. */
	const liftShell = () => (window as unknown as { __ieBoot?: BootShell }).__ieBoot?.done?.();

	function next() {
		if (!queue[index]?.game) onengineend?.();
		if (index >= queue.length - 1) {
			queue = [];
			oncomplete?.();
			return;
		}
		index += 1;
	}

	onMount(() => {
		let cancelled = false;

		void (async () => {
			let tiers: Tier[] = [];
			try {
				const res = await fetch(`${assetBase}${BOOT_SPLASH_INDEX_FILE}`, { cache: 'no-store' });
				if (res.ok) {
					const parsed = (await res.json()) as BootSplashIndex;
					// Engine mark first, then the game's own — the tier order IS the splash order.
					const engine = parsed?.engine?.atlas ? [{ entry: parsed.engine, game: false }] : [];
					const game = parsed?.game?.atlas ? [{ entry: parsed.game, game: true }] : [];
					tiers = [...engine, ...game];
				}
			} catch {
				// No index (never exported, offline dev, a 404 behind the token) ⇒ no splash.
			}
			if (cancelled) return;
			if (!tiers.some((tier) => !tier.game)) onengineend?.();
			if (tiers.length === 0) {
				oncomplete?.();
				return;
			}
			queue = tiers;
		})();

		return () => {
			cancelled = true;
		};
	});
</script>

{#each queue as { entry, game }, tier (tier)}
	{#if tier >= index}
		<LoaderRig
			{entry}
			{assetBase}
			play={tier === index && ((!game && !marksAfterLoad) || gameReady)}
			onstart={game ? undefined : liftShell}
			loop={!game && !marksAfterLoad}
			hold={!game && !marksAfterLoad && !engineReady}
			oncomplete={next}
		/>
	{/if}
{/each}
