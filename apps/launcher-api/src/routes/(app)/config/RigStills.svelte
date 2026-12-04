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
	/** How long a rig may take before it is given up on (no WebGL, a hung read). */
	const TIMEOUT_MS = 20_000;

	const next = $derived(wanted.find((ref) => stills[rigStillKey(ref)] === undefined));
	let preview = $state<ReturnType<typeof SymbolRigPreview>>();

	async function take(ref: InfoRigRef): Promise<void> {
		const copy = await preview?.snapshot();
		stills[rigStillKey(ref)] = copy ? copy.toDataURL('image/png') : null;
	}

	$effect(() => {
		const ref = next;
		if (!ref) return;
		const timer = setTimeout(() => (stills[rigStillKey(ref)] ??= null), TIMEOUT_MS);
		return () => clearTimeout(timer);
	});
</script>

{#if next}
	{#key rigStillKey(next)}
		<div class="offscreen" aria-hidden="true">
			<SymbolRigPreview
				bind:this={preview}
				assetKey={next.key}
				animationName={next.animationName}
				size={STILL_SIZE}
				onAnimations={() => void take(next)}
				onFailed={() => (stills[rigStillKey(next)] = null)}
			/>
		</div>
	{/key}
{/if}

<style>
	.offscreen {
		position: fixed;
		left: -10000px;
		top: 0;
		pointer-events: none;
	}
</style>
