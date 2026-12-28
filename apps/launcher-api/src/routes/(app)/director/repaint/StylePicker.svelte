<script lang="ts">
	import type { RepaintStyle } from '$lib/repaint';
	import IconButton from '$lib/ui/IconButton.svelte';

	interface Props {
		styles: RepaintStyle[];
		/** The chosen style's id. */
		value: string | null;
		urlOf: (style: RepaintStyle) => string;
		disabled?: boolean;
		onpick: (id: string) => void;
		/** A picture was dropped or chosen; the page asks whose it is before it uploads. */
		onfile: (file: File) => void;
		/** The bin on a picture; the page asks before it goes. */
		onremove: (style: RepaintStyle) => void;
	}
	const { styles, value, urlOf, disabled = false, onpick, onfile, onremove }: Props = $props();

	let over = $state(false);

	function drop(e: DragEvent) {
		e.preventDefault();
		over = false;
		const file = e.dataTransfer?.files[0];
		if (file && !disabled) onfile(file);
	}
</script>

<div class="tiles">
	{#each styles as style (style.id)}
		<div class="held">
			<button
				type="button"
				class="tile"
				class:on={style.id === value}
				aria-pressed={style.id === value}
				aria-label="Use this style"
				{disabled}
				onclick={() => onpick(style.id)}
			>
				<img src={urlOf(style)} alt="" loading="lazy" />
			</button>
			<span class="bin">
				<IconButton
					icon="trash"
					label="Remove this picture"
					danger
					{disabled}
					onclick={() => onremove(style)}
				/>
			</span>
		</div>
	{/each}
	<label
		class="tile add"
		class:over
		class:off={disabled}
		title="Add a style picture (PNG or JPG)"
		ondragover={(e) => {
			e.preventDefault();
			over = !disabled;
		}}
		ondragleave={() => (over = false)}
		ondrop={drop}
	>
		<span aria-hidden="true">＋</span>
		<span class="words">{styles.length ? 'Add' : 'Add a picture'}</span>
		<input
			type="file"
			accept="image/png,image/jpeg"
			aria-label="Add a style picture"
			{disabled}
			onchange={(e) => {
				const file = e.currentTarget.files?.[0];
				e.currentTarget.value = '';
				if (file) onfile(file);
			}}
		/>
	</label>
</div>

<style>
	.tiles {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
		gap: 8px;
	}
	.held {
		position: relative;
		display: grid;
	}
	.bin {
		position: absolute;
		top: 5px;
		right: 5px;
		display: grid;
		background: #0b0b10d9;
		border-radius: 6px;
	}
	.tile {
		position: relative;
		display: grid;
		place-items: center;
		align-content: center;
		aspect-ratio: 4 / 3;
		padding: 0;
		overflow: hidden;
		background: #0b0b10;
		border: 2px solid #2c2c38;
		border-radius: 8px;
		color: #9a9aa6;
		cursor: pointer;
	}
	.tile:hover,
	.tile.over {
		border-color: #5a5a6c;
	}
	.tile.on {
		border-color: #f5b95c;
	}
	.tile:disabled,
	.tile.off {
		opacity: 0.5;
		cursor: default;
	}
	.tile:focus-visible,
	.add:focus-within {
		outline: 2px solid #e8e8ee;
		outline-offset: 2px;
	}
	img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.add {
		border-style: dashed;
		font-size: 18px;
	}
	.words {
		font-size: 11px;
	}
	input {
		position: absolute;
		inset: 0;
		opacity: 0;
		cursor: inherit;
	}
</style>
