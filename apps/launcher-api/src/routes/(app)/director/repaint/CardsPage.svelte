<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { RepaintArt } from '$lib/repaint';
	import PieceThumb from './PieceThumb.svelte';

	/** One wrapper or card back, as the page shows it. */
	export interface CardTile {
		ref: string;
		label: string;
		/** What the game draws there itself. */
		art?: RepaintArt;
		box: { width: number; height: number };
		/** The painted picture it shows instead, when the page shows the new art. */
		painted: string | null;
		/** Its outline's colour, by how it is styled. */
		colour: string;
		state: string;
		selected: boolean;
	}
	interface Props {
		tiles: CardTile[];
		onpick: (ref: string, additive: boolean) => void;
		onclear: () => void;
		/** The Before / After switch, as the canvas has it. */
		modeBar: Snippet;
	}
	const { tiles, onpick, onclear, modeBar }: Props = $props();

	const HEIGHT = 300;
</script>

<!-- A pack game's wrappers and card back: its config names them, so no screen can show them. -->
<div class="cards">
	<div class="bar">{@render modeBar()}</div>
	<!-- A click on the empty ground lets go of the pick; every tile is a button of its own. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div
		class="ground"
		onclick={(e) => {
			if (e.target === e.currentTarget) onclear();
		}}
	>
		{#each tiles as tile (tile.ref)}
			<button
				type="button"
				class="tile"
				class:on={tile.selected}
				aria-pressed={tile.selected}
				title={tile.state}
				style:--mark={tile.colour}
				onclick={(e) => onpick(tile.ref, e.shiftKey)}
			>
				<span
					class="pic"
					style:height="{HEIGHT}px"
					style:width="{(HEIGHT * tile.box.width) / tile.box.height}px"
				>
					{#if tile.painted}
						<img src={tile.painted} alt="" />
					{:else}
						<PieceThumb art={tile.art} box={tile.box} size={HEIGHT} bare />
					{/if}
				</span>
				<span class="name">{tile.label}</span>
			</button>
		{/each}
	</div>
</div>

<style>
	.cards {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}
	.bar {
		display: flex;
		gap: 8px;
		padding: 10px 12px;
	}
	.ground {
		flex: 1;
		display: flex;
		flex-wrap: wrap;
		align-content: flex-start;
		gap: 22px;
		padding: 18px 24px 32px;
		overflow: auto;
	}
	.tile {
		display: grid;
		gap: 8px;
		justify-items: center;
		padding: 10px;
		border: 2px solid transparent;
		border-radius: 10px;
		background: none;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}
	.tile:hover {
		background: rgb(255 255 255 / 0.04);
	}
	.tile.on {
		border-color: var(--mark);
		background: rgb(255 255 255 / 0.06);
	}
	.pic {
		display: flex;
		align-items: center;
		justify-content: center;
		overflow: hidden;
		border-radius: 8px;
		outline: 2px solid var(--mark);
		outline-offset: 2px;
	}
	.pic img {
		width: 100%;
		height: 100%;
		object-fit: fill;
	}
	.name {
		font-size: 13px;
	}
</style>
