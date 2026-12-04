<script lang="ts">
	import SymbolRigPreview from '../symbols/SymbolRigPreview.svelte';
	import { rigStillKey, type InfoRigRef } from './infoPictures';

	/**
	 * Still pictures of rigs, for thumbnails: each wanted rig is drawn once by ONE hidden
	 * `SymbolRigPreview` (the Symbols tool's own rig preview, so the fit is the same) and kept as an
	 * image. A browser caps live WebGL contexts at about sixteen, so a list of rig thumbnails cannot
	 * each be a live preview; here one context exists at a time, whatever the count.
	 *
	 * `stills[rigStillKey(ref)]` is the image's data URL, `null` for a rig that could not be drawn,
	 * and absent while it is still to come.
	 */
	let {
		wanted,
		stills = $bindable(),
	}: {
		wanted: InfoRigRef[];
		stills: Record<string, string | null>;
	} = $props();

	/** The drawn size in CSS px: over the largest thumbnail, so a still is never scaled up. */
	const STILL_SIZE = 96;
	/** How long a rig may take, with the tab on screen, before it is given up on (no WebGL, a hung
	 *  read). */
	const TIMEOUT_MS = 20_000;

	const next = $derived(wanted.find((ref) => stills[rigStillKey(ref)] === undefined));
	let preview = $state<ReturnType<typeof SymbolRigPreview>>();

	/** A still is decided once: a late answer for a rig already drawn or given up on is dropped. */
	const undecided = (ref: InfoRigRef): boolean => stills[rigStillKey(ref)] === undefined;

	async function take(ref: InfoRigRef): Promise<void> {
		// Only the rig being drawn is asked for its frame: an answer for another one (a preview that
		// outlived its turn) must not be read off the preview mounted now.
		const drawing = next && rigStillKey(next) === rigStillKey(ref);
		if (!undecided(ref) || !drawing || !preview?.isReady()) return;
		const copy = await preview.snapshot();
		if (undecided(ref)) stills[rigStillKey(ref)] = copy ? copy.toDataURL('image/png') : null;
	}

	function giveUp(ref: InfoRigRef): void {
		if (undecided(ref)) stills[rigStillKey(ref)] = null;
	}

	// The give-up clock runs only while the tab is on screen: a hidden tab gets no animation frames,
	// so a rig cannot be drawn there, and that is not a rig that failed. Coming back starts it over.
	$effect(() => {
		const ref = next;
		if (!ref) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const restart = (): void => {
			clearTimeout(timer);
			timer = document.hidden ? undefined : setTimeout(() => giveUp(ref), TIMEOUT_MS);
		};
		restart();
		document.addEventListener('visibilitychange', restart);
		return () => {
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', restart);
		};
	});
</script>

<!-- One keyed row for the rig being drawn: a new rig is a new preview, and `ref` stays the rig
     this preview was mounted for (`next` has moved on by the time a late callback would read it). -->
{#each next ? [next] : [] as ref (rigStillKey(ref))}
	<div class="offscreen" aria-hidden="true">
		<SymbolRigPreview
			bind:this={preview}
			assetKey={ref.key}
			animationName={ref.animationName}
			size={STILL_SIZE}
			onAnimations={() => void take(ref)}
			onFailed={() => giveUp(ref)}
		/>
	</div>
{/each}

<style>
	.offscreen {
		position: fixed;
		left: -10000px;
		top: 0;
		pointer-events: none;
	}
</style>
