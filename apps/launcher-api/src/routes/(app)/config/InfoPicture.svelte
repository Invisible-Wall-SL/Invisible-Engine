<script lang="ts">
	import type { GameInfoPictureRef } from 'game-config';
	import CellLoading from '../symbols/CellLoading.svelte';
	import SymbolSpritePreview from '../symbols/SymbolSpritePreview.svelte';
	import { rigStillKey, type InfoPictureSources } from './infoPictures';

	/**
	 * One rule's picture as a thumbnail: an atlas region, a symbol's static art (a sprite frame
	 * through the Symbols tool's `SymbolSpritePreview`, a rig as its still) or one of the project's
	 * info images, fitted in the square or, with `box`, drawn at that size. A picture the game
	 * would draw nothing for — a symbol with no static art, or whose static is a flipbook, or an
	 * image the project does not have — shows its name in a dashed box.
	 */
	let {
		picture,
		size,
		sources,
		box,
	}: {
		picture: GameInfoPictureRef;
		size: number;
		sources: InfoPictureSources;
		/** An image picture's own width and height (the preview's); absent ⇒ the `size` square. */
		box?: { w: number; h: number };
	} = $props();

	/** An image picture's key, and whether the project has it (unknown while the list is unread). */
	const imageKey = $derived(picture.kind === 'image' ? picture.key : '');
	const imageMissing = $derived(!!imageKey && !!sources.images && !sources.images[imageKey]);
	/** Keys whose file did not load, so a broken image shows as a missing one. */
	let failed = $state<Record<string, boolean>>({});

	const art = $derived(picture.kind === 'symbol' ? sources.symbols[picture.id] : undefined);
	const frame = $derived(
		picture.kind === 'art' ? picture.key : art?.type === 'sprite' ? art.frame : '',
	);
	const still = $derived(art?.type === 'rig' ? sources.stills[rigStillKey(art)] : undefined);
	const noArt = $derived(
		art?.type === 'flipbook'
			? 'Its static art is a flipbook, which the info page does not draw.'
			: 'No static art is bound to this symbol.',
	);
</script>

{#if imageKey && !imageMissing && !failed[imageKey]}
	<img
		class="shot"
		src={sources.imageSrc(imageKey)}
		alt=""
		loading="lazy"
		style:width="{box?.w ?? size}px"
		style:height="{box?.h ?? size}px"
		onerror={() => (failed[imageKey] = true)}
	/>
{:else if imageKey}
	<span
		class="ph"
		style:width="{size}px"
		style:height="{size}px"
		title="This image is not in the project, so the game draws no picture."
	>
		<span class="ph-label">{imageKey}</span>
	</span>
{:else if frame}
	<SymbolSpritePreview {frame} index={sources.index} {size} />
{:else if art?.type === 'rig' && still}
	<img class="still" src={still} alt="" style:width="{size}px" style:height="{size}px" />
{:else if art?.type === 'rig' && still === undefined}
	<CellLoading {size} />
{:else if picture.kind === 'symbol'}
	<span
		class="ph"
		style:width="{size}px"
		style:height="{size}px"
		title={art?.type === 'rig' ? 'The rig could not be drawn here.' : noArt}
	>
		<span class="ph-label">{picture.id}</span>
	</span>
{/if}

<style>
	.still {
		display: block;
		border-radius: 4px;
		background: #0b0b10;
		object-fit: contain;
	}
	.shot {
		display: block;
		border-radius: 3px;
		object-fit: contain;
	}
	.ph {
		display: grid;
		place-items: center;
		border-radius: 4px;
		background: #16161c;
		border: 1px dashed #2a2a33;
		color: #6a6a76;
		padding: 2px;
		box-sizing: border-box;
	}
	.ph-label {
		font-size: 9px;
		line-height: 1.1;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
