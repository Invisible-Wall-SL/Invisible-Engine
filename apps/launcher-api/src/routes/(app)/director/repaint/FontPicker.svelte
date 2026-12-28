<script lang="ts">
	import type { CatalogFont } from '$lib/fontLoad.client';
	import {
		FREE_FONTS,
		freeFont,
		onlyWeight,
		type FontClass,
		type FontLook,
	} from '$lib/repaintFonts';
	import { previewFamily } from './repaintFonts.client';

	interface Props {
		kind: FontClass;
		value: FontLook | null;
		/** Matched to a style picture, best first. */
		looks: readonly FontLook[];
		/** The project's own fonts. */
		catalog: readonly CatalogFont[];
		/** Words to show each font with. */
		sample: string;
		disabled?: boolean;
		/** Offers the font the game has now. */
		keep?: boolean;
		onpick: (look: FontLook | null) => void;
	}
	const {
		kind,
		value,
		looks,
		catalog,
		sample,
		disabled = false,
		keep = false,
		onpick,
	}: Props = $props();

	let more = $state(false);

	const nameOf = (id: string) => freeFont(id)?.name ?? catalog.find((f) => f.id === id)?.name ?? id;
	const isOn = (look: FontLook) => look.font === value?.font;
	const shown = $derived(value && !looks.some(isOn) ? [value, ...looks] : looks);

	const rest = $derived.by((): FontLook[] => {
		const base = value ?? looks[0];
		const plain = { colours: false, fill: 0xffffff };
		const free = FREE_FONTS.filter((f) => f.use.includes(kind)).map((f) => ({
			...(base ?? plain),
			font: f.id,
			weight: onlyWeight(f.files),
		}));
		const own = catalog
			.filter((f) => !freeFont(f.id))
			.map((f): FontLook =>
				// A bitmap font has its colours painted in.
				f.kind === 'bitmap'
					? { font: f.id, colours: true, fill: 0xffffff }
					: { ...(base ?? plain), font: f.id, weight: onlyWeight(f.files ?? []) },
			);
		return [...own, ...free].filter((f) => !shown.some((s) => s.font === f.font));
	});

	/** Shrinks words that are wider than their tile. */
	function fit(node: HTMLElement): void {
		const room = (node.parentElement?.clientWidth ?? 0) - 12;
		if (room > 0 && node.offsetWidth > room) node.style.zoom = String(room / node.offsetWidth);
	}

	const css = (colour: number) => `#${colour.toString(16).padStart(6, '0')}`;
	const SIZE = $derived(kind === 'big' ? 24 : 16);

	function styleOf(look: FontLook, family: string | null): string {
		const size = SIZE * (freeFont(look.font)?.fit ?? 1);
		const out = [`font-size:${size}px`];
		if (family) out.push(`font-family:${JSON.stringify(family)}`);
		if (look.weight) out.push(`font-weight:${look.weight}`);
		if (!look.colours) return out.join(';');
		out.push(`color:${css(look.fill)}`);
		if (look.stroke) {
			out.push(`-webkit-text-stroke:${SIZE * look.stroke.width}px ${css(look.stroke.color)}`);
		}
		if (look.shadow) {
			const { distance, blur, color } = look.shadow;
			out.push(`text-shadow:0 ${SIZE * distance}px ${SIZE * blur}px ${css(color)}`);
		}
		return out.join(';');
	}
</script>

{#snippet tile(look: FontLook)}
	<button
		type="button"
		class="look"
		class:on={isOn(look)}
		aria-pressed={isOn(look)}
		aria-label={nameOf(look.font)}
		{disabled}
		onclick={() => onpick(isOn(look) && value ? value : look)}
	>
		<span class="words">
			{#await previewFamily(look.font, catalog)}
				<span class="wait">…</span>
			{:then family}
				<span use:fit style={styleOf(look, family)}>{sample}</span>
			{/await}
		</span>
		<span class="name">{nameOf(look.font)}</span>
	</button>
{/snippet}

<div class="looks" role="group" aria-label="Fonts">
	{#if keep}
		<button
			type="button"
			class="look"
			class:on={value === null}
			aria-pressed={value === null}
			{disabled}
			onclick={() => onpick(null)}
		>
			<span class="words"><span use:fit style:font-size="{SIZE}px">{sample}</span></span>
			<span class="name">As it is</span>
		</button>
	{/if}
	{#each shown as look (look.font)}{@render tile(look)}{/each}
</div>

{#if value}
	<label class="tick">
		<input
			type="checkbox"
			checked={value.colours}
			{disabled}
			onchange={(e) => onpick({ ...value, colours: e.currentTarget.checked })}
		/>
		Use its colours too
	</label>
{/if}

<button type="button" class="more" aria-expanded={more} onclick={() => (more = !more)}>
	{more ? 'Fewer fonts' : `${rest.length} more fonts`}
</button>
{#if more}
	<div class="looks all" role="group" aria-label="More fonts">
		{#each rest as look (look.font)}{@render tile(look)}{/each}
	</div>
{/if}

<style>
	.looks {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
	}
	.all {
		max-height: 320px;
		margin-top: 8px;
		overflow-y: auto;
	}
	.look {
		display: grid;
		gap: 4px;
		min-width: 0;
		padding: 4px 4px 6px;
		background: #0d0d12;
		border: 2px solid #2c2c38;
		border-radius: 8px;
		color: #b9b9c4;
		font: inherit;
		font-size: 11px;
		cursor: pointer;
	}
	.look:not(:disabled):hover {
		border-color: #5a5a6c;
	}
	.look.on:not(:disabled) {
		border-color: #3ecf8e;
		color: #fff;
	}
	.look:disabled {
		opacity: 0.6;
		cursor: default;
	}
	.words {
		display: grid;
		place-items: center;
		height: 52px;
		padding: 0 4px;
		overflow: hidden;
		background: #41414f;
		border-radius: 5px;
		color: #fff;
		line-height: 1.1;
		white-space: nowrap;
		paint-order: stroke fill;
	}
	.wait {
		color: #9a9aa6;
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.tick {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-top: 10px;
	}
	.more {
		margin-top: 8px;
		padding: 4px 0;
		background: none;
		border: 0;
		color: #9fd8c4;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}
	button:focus-visible {
		outline: 2px solid #e8e8ee;
		outline-offset: 2px;
	}
</style>
