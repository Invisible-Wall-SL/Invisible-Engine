<script lang="ts">
	import type { RepaintArt } from '$lib/repaint';
	import RegionThumb from '../../editor/RegionThumb.svelte';
	import { canvasImageUrl, fetchRegions } from '../../editor/editorRegions.client';

	interface Box {
		width: number;
		height: number;
	}
	/** What an element draws today, small: its picture, or its shape as a swatch. */
	const { art, box, size = 40 }: { art?: RepaintArt; box?: Box; size?: number } = $props();

	/** The game's size of a shape, fitted into the thumbnail. */
	const fit = $derived.by(() => {
		const { width, height } = box?.width && box.height ? box : { width: 4, height: 3 };
		const scale = (size * 0.86) / Math.max(width, height);
		return { width: width * scale, height: Math.max(4, height * scale), scale };
	});

	const css = (colour: number) => `#${colour.toString(16).padStart(6, '0')}`;
</script>

<span class="thumb" style:width="{size}px" style:height="{size}px">
	{#if art?.kind === 'shape'}
		<span
			class="shape"
			style:background={css(art.color)}
			style:width="{fit.width}px"
			style:height="{fit.height}px"
			style:border-radius="{art.radius * (box ? fit.scale : 1)}px"
			style:border-color={art.borderColor === undefined ? 'transparent' : css(art.borderColor)}
		></span>
	{:else if art && !art.region}
		{@const src = canvasImageUrl(art.assetKey, '')}
		{#if src}<img {src} alt="" loading="lazy" />{/if}
	{:else if art}
		{#await fetchRegions(art.assetKey) then set}
			{@const region = set.regions.find((r) => r.name === art.region)}
			{#if region}<RegionThumb {set} {region} {size} />{/if}
		{/await}
	{/if}
</span>

<style>
	.thumb {
		flex: none;
		display: grid;
		place-items: center;
		overflow: hidden;
		border-radius: 6px;
		background: #0b0b10;
	}
	.shape {
		border: 2px solid;
	}
	img {
		max-width: 100%;
		max-height: 100%;
	}
</style>
