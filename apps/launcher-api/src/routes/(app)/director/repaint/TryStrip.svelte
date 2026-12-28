<script lang="ts">
	import type { RepaintArt } from '$lib/repaint';
	import type { RepaintTry } from '$lib/repaintPaint';
	import PieceThumb from './PieceThumb.svelte';

	interface Props {
		/** What the game draws there itself. */
		original?: RepaintArt;
		box?: { width: number; height: number };
		/** Oldest first; shown newest first. */
		tries: RepaintTry[];
		/** The try on the copy, or null for the original. */
		value: string | null;
		urlOf: (id: string) => string;
		/** Painted with another style or note than the element has now. */
		isOld: (entry: RepaintTry) => boolean;
		disabled?: boolean;
		onpick: (id: string | null) => void;
	}
	const { original, box, tries, value, urlOf, isOld, disabled = false, onpick }: Props = $props();
</script>

<div class="strip" role="group" aria-label="Pictures of this element">
	<button
		type="button"
		class="try"
		class:on={value === null}
		aria-pressed={value === null}
		{disabled}
		onclick={() => onpick(null)}
	>
		<span class="pic"><PieceThumb art={original} {box} size={64} /></span>
		Original
	</button>
	{#each [...tries].reverse() as entry, i (entry.id)}
		<button
			type="button"
			class="try"
			class:on={value === entry.id}
			aria-pressed={value === entry.id}
			title={isOld(entry) ? 'Painted before you changed its style or note' : undefined}
			{disabled}
			onclick={() => onpick(entry.id)}
		>
			<span class="pic"><img src={urlOf(entry.id)} alt="" loading="lazy" /></span>
			{isOld(entry) ? 'Older style' : `Try ${tries.length - i}`}
		</button>
	{/each}
</div>

<style>
	.strip {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
		gap: 8px;
		margin-top: 12px;
	}
	.try {
		display: grid;
		gap: 4px;
		padding: 4px 4px 6px;
		background: #0d0d12;
		border: 2px solid #2c2c38;
		border-radius: 8px;
		color: #b9b9c4;
		font: inherit;
		font-size: 11px;
		cursor: pointer;
	}
	.try:not(:disabled):hover {
		border-color: #5a5a6c;
	}
	.try.on {
		border-color: #3ecf8e;
		color: #fff;
	}
	.try:disabled {
		opacity: 0.6;
		cursor: default;
	}
	.try:focus-visible {
		outline: 2px solid #e8e8ee;
		outline-offset: 2px;
	}
	.pic {
		display: grid;
		place-items: center;
		height: 64px;
		overflow: hidden;
		border-radius: 5px;
		background: repeating-conic-gradient(#1b1b24 0 25%, #24242f 0 50%) 0 0 / 14px 14px;
	}
	img {
		max-width: 100%;
		max-height: 64px;
	}
</style>
