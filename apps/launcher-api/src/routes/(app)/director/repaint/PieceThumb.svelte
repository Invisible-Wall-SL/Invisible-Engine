<script lang="ts">
	import type { RepaintArt } from '$lib/repaint';
	import RegionThumb from '../../editor/RegionThumb.svelte';
	import { canvasImageUrl, fetchRegions } from '../../editor/editorRegions.client';

	interface Box {
		width: number;
		height: number;
	}
	/** What an element draws today, small: its picture, or its shape as a swatch. */
	const {
		art,
		box,
		size = 40,
		bare = false,
	}: {
		art?: RepaintArt;
		box?: Box;
		size?: number;
		/** No dark ground behind it. */ bare?: boolean;
	} = $props();

	/** What the engine prints for a wrapper or a card back that has no picture of its own. */
	async function printed(print: Extract<RepaintArt, { kind: 'print' }>['print']): Promise<string> {
		const { paintCardBack, paintMysteryPack, paintPack } =
			await import('pixi-svelte/packReveal/print');
		const canvas =
			print.kind === 'back'
				? paintCardBack(print.color)
				: print.kind === 'mystery'
					? paintMysteryPack(print.color, print.title)
					: paintPack({
							name: print.title,
							color: print.color,
							price: print.price ?? '',
							tagline: print.tagline,
						});
		return canvas.toDataURL('image/png');
	}

	/** The game's size of a shape, fitted into the thumbnail. */
	const fit = $derived.by(() => {
		const { width, height } = box?.width && box.height ? box : { width: 4, height: 3 };
		const scale = (size * 0.86) / Math.max(width, height);
		return { width: width * scale, height: Math.max(4, height * scale), scale };
	});

	/** Dark words need a light ground. */
	const isDark = (colour: number) =>
		((colour >> 16) & 255) * 0.3 + ((colour >> 8) & 255) * 0.59 + (colour & 255) * 0.11 < 90;

	const css = (colour: number) => `#${colour.toString(16).padStart(6, '0')}`;
</script>

<span class="thumb" class:bare style:width="{size}px" style:height="{size}px">
	{#if art?.kind === 'shape'}
		<span
			class="shape"
			style:background={css(art.color)}
			style:width="{fit.width}px"
			style:height="{fit.height}px"
			style:border-radius="{art.radius * (box ? fit.scale : 1)}px"
			style:border-color={art.borderColor === undefined ? 'transparent' : css(art.borderColor)}
		></span>
	{:else if art?.kind === 'text'}
		{@const fill = art.style.fill ?? 0xffffff}
		<span
			class="letters"
			style:color={css(fill)}
			style:background={isDark(fill) ? '#c9c9d4' : undefined}
			style:font-size="{size * 0.45}px">Aa</span
		>
	{:else if art?.kind === 'print'}
		{#await printed(art.print) then src}<img
				class="print"
				style:height="{bare ? size : size * 0.9}px"
				{src}
				alt=""
			/>{/await}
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
	.thumb.bare {
		overflow: visible;
		background: none;
		border-radius: 0;
	}
	.print {
		width: auto;
		max-width: none;
		max-height: none;
	}
	.letters {
		display: grid;
		place-items: center;
		width: 100%;
		height: 100%;
		font-weight: 700;
	}
	.shape {
		border: 2px solid;
	}
	img {
		max-width: 100%;
		max-height: 100%;
	}
</style>
