<script lang="ts">
	import type { PackBeat, PackRarity } from 'game-config';
	import type { OpeningSpan } from 'engine-pack';
	import { BEAT_COLORS, BEAT_LABELS } from './beats';

	/** The opening as a ruler: a row for the pack, one per card and one for the end, and a playhead. */
	type Props = {
		spans: OpeningSpan[];
		length: number;
		time: number;
		cards: PackRarity[];
		selected: PackBeat;
		/** The rarity whose own values are being edited; unset ⇒ every card's. */
		scope: string;
		onseek: (time: number) => void;
		onselect: (beat: PackBeat, card?: number) => void;
	};
	const { spans, length, time, cards, selected, scope, onseek, onselect }: Props = $props();

	type Row = { label: string; color?: string; spans: OpeningSpan[] };
	const rows = $derived<Row[]>([
		{ label: 'Pack', spans: spans.filter((s) => s.beat === 'enter' || s.beat === 'open') },
		...cards.map((c, i) => ({
			label: `${i + 1}. ${c.label}`,
			color: c.color,
			spans: spans.filter((s) => s.card === i),
		})),
		...(cards.length > 1
			? [{ label: 'Together', spans: spans.filter((s) => s.beat === 'summary') }]
			: []),
	]);
	const pct = (t: number) => `${(Math.min(t, length) / length) * 100}%`;
	const ticks = $derived(Array.from({ length: Math.floor(length) + 1 }, (_unused, i) => i));
	const every = $derived(length > 24 ? 5 : length > 12 ? 2 : 1);

	let ruler: HTMLDivElement;
	const seekAt = (event: PointerEvent) => {
		const box = ruler.getBoundingClientRect();
		onseek(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * length);
	};
	const down = (event: PointerEvent) => {
		ruler.setPointerCapture(event.pointerId);
		seekAt(event);
	};
	const move = (event: PointerEvent) => {
		if (ruler.hasPointerCapture(event.pointerId)) seekAt(event);
	};
	const key = (event: KeyboardEvent) => {
		const by = event.key === 'ArrowLeft' ? -0.1 : event.key === 'ArrowRight' ? 0.1 : 0;
		if (!by) return;
		event.preventDefault();
		onseek(Math.min(length, Math.max(0, time + by)));
	};
	const active = (span: OpeningSpan) =>
		span.beat === selected && (span.card === undefined || !scope || cards[span.card]?.id === scope);
</script>

<div class="timeline">
	<span></span>
	<div
		class="ruler"
		bind:this={ruler}
		role="slider"
		tabindex="0"
		aria-label="Playhead"
		aria-valuemin="0"
		aria-valuemax={length}
		aria-valuenow={time}
		aria-valuetext="{time.toFixed(1)} seconds"
		onpointerdown={down}
		onpointermove={move}
		onkeydown={key}
	>
		{#each ticks as t (t)}
			<i style:left={pct(t)}
				>{#if t % every === 0}<b>{t}s</b>{/if}</i
			>
		{/each}
		<span class="head" style:left={pct(time)}></span>
	</div>
	{#each rows as row, r (r)}
		<span class="name" style:color={row.color}>{row.label}</span>
		<div class="track">
			{#each row.spans as span (span.start)}
				{#if span.beat === 'enter'}
					<span
						class="span still"
						style:left={pct(span.start)}
						style:width={pct(span.end - span.start)}
						title={BEAT_LABELS.enter}
					></span>
				{:else}
					<button
						type="button"
						class="span"
						class:on={active(span)}
						style:left={pct(span.start)}
						style:width={pct(span.end - span.start)}
						style:--beat={BEAT_COLORS[span.beat]}
						title="{BEAT_LABELS[span.beat]}, {(span.end - span.start).toFixed(2)} s"
						aria-label="{BEAT_LABELS[span.beat]}, {row.label}"
						aria-pressed={active(span)}
						onclick={() => onselect(span.beat as PackBeat, span.card)}
						><span>{BEAT_LABELS[span.beat]}</span></button
					>
				{/if}
			{/each}
			<span class="line" style:left={pct(time)}></span>
		</div>
	{/each}
</div>

<style>
	.timeline {
		display: grid;
		grid-template-columns: 104px 1fr;
		gap: 3px 10px;
		align-items: center;
		user-select: none;
	}
	.ruler {
		position: relative;
		height: 26px;
		cursor: ew-resize;
		touch-action: none;
		border-bottom: 1px solid #26262f;
	}
	.ruler i {
		position: absolute;
		bottom: 0;
		height: 6px;
		border-left: 1px solid #3a3a46;
		font-style: normal;
	}
	.ruler b {
		position: absolute;
		bottom: 7px;
		left: -4px;
		font-size: 10px;
		font-weight: 500;
		color: #8b8b98;
	}
	.head {
		position: absolute;
		bottom: -1px;
		width: 11px;
		height: 11px;
		margin-left: -5px;
		border-radius: 50% 50% 50% 0;
		rotate: -45deg;
		background: #fff;
	}
	.name {
		font-size: 11px;
		color: #b9b9c4;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.track {
		position: relative;
		height: 22px;
		border-radius: 4px;
		background: #111118;
	}
	.line {
		position: absolute;
		inset: -3px auto -3px 0;
		width: 1px;
		background: #ffffffb0;
		pointer-events: none;
	}
	.span {
		position: absolute;
		inset: 2px auto 2px 0;
		box-sizing: border-box;
		min-width: 3px;
		padding: 0 4px;
		overflow: hidden;
		border: 1px solid color-mix(in srgb, var(--beat) 60%, transparent);
		border-radius: 3px;
		background: color-mix(in srgb, var(--beat) 26%, #111118);
		color: #e8e8ee;
		font: inherit;
		font-size: 10px;
		text-align: left;
		white-space: nowrap;
		cursor: pointer;
	}
	.span.still {
		border-color: #33333f;
		background: #1c1c26;
		cursor: default;
	}
	.span:hover:not(.still) {
		background: color-mix(in srgb, var(--beat) 42%, #111118);
	}
	.span.on {
		background: color-mix(in srgb, var(--beat) 62%, #111118);
		border-color: #fff;
	}
</style>
