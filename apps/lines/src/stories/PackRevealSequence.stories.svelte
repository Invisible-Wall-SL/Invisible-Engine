<script lang="ts" module>
	import { defineMeta } from '@storybook/addon-svelte-csf';

	const { Story } = defineMeta({
		title: 'PACK_REVEAL/sequence',
	});
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { Texture } from 'pixi.js';

	import { App } from 'pixi-svelte';
	import {
		PackReveal,
		type PackRevealEvent,
		type PackRevealOptions,
		type PackRevealPhase,
		type PackRevealStage,
		type RevealCardArt,
	} from 'pixi-svelte/packReveal';

	import { setContext } from '../game/context';
	import {
		CARD_H,
		CARD_W,
		PACK_H,
		PACK_W,
		SAMPLE_CARDS,
		paintBack,
		paintFoilMask,
		paintFront,
		paintPack,
	} from './packRevealArt';

	setContext();

	/**
	 * Pack reveal R2–R3 (docs/design/pack-reveal.md): the whole moment on placeholder art. Slice
	 * along the dotted line, watch the tease, tap to flip, tap to move on. `window.__packReveal` is
	 * the stage and `window.__packRevealEvents` its event log, for probes.
	 */
	const options: PackRevealOptions = {
		packArt: Texture.from(paintPack()),
		cardBack: Texture.from(paintBack()),
		packWidth: PACK_W,
		packHeight: PACK_H,
		cardWidth: CARD_W,
		cardHeight: CARD_H,
		cardRadius: 18,
		rarityOrder: ['common', 'uncommon', 'rare', 'epic'],
		rarities: {
			common: { tint: 0xc9ced8, tintAmount: 0.25, glow: 0, foil: 'none' },
			uncommon: { tint: 0x3b7bff, tintAmount: 0.7, glow: 0.35, foil: 'glitter' },
			rare: { tint: 0xffc23a, tintAmount: 0.75, glow: 0.55, foil: 'metal' },
			epic: { tint: 0xb04dff, tintAmount: 0.8, glow: 0.8, foil: 'holo' },
		},
	};
	const foilMask = Texture.from(paintFoilMask());
	const cards: Record<string, RevealCardArt> = Object.fromEntries(
		SAMPLE_CARDS.map((card) => [
			card.rarity,
			{ id: card.id, front: Texture.from(paintFront(card)), foilMask, rarity: card.rarity },
		]),
	);

	const HINT: Partial<Record<PackRevealPhase, string>> = {
		armed: 'Slice to open',
		ready: 'Tap to flip',
		shown: 'Tap to continue',
	};

	let stage: PackRevealStage | undefined;
	let view = $state({ width: 800, height: 600 });
	let phase = $state<PackRevealPhase>('idle');
	let counter = $state({ index: 0, count: 0 });
	let turbo = $state(false);
	let auto = $state(false);
	const log: PackRevealEvent[] = [];

	const onevent = (event: PackRevealEvent) => {
		log.push(event);
		if (event.type === 'phase') phase = event.phase;
		if (event.type === 'pack') counter = { index: event.index, count: event.count };
	};
	const oncreate = (created: PackRevealStage) => {
		stage = created;
		const probe = globalThis as { __packReveal?: unknown; __packRevealEvents?: unknown };
		probe.__packReveal = created;
		probe.__packRevealEvents = log;
		open(['epic']);
	};
	const open = (rarities: string[]) => stage?.open(rarities.map((r) => cards[r]));

	onMount(() => {
		const resize = () => (view = { width: window.innerWidth, height: window.innerHeight - 64 });
		resize();
		window.addEventListener('resize', resize);
		return () => window.removeEventListener('resize', resize);
	});
</script>

<Story name="slice, tease and flip">
	<div class="wrap">
		<App>
			<PackReveal
				{options}
				x={view.width / 2}
				y={view.height / 2}
				width={view.width}
				height={view.height}
				speed={turbo ? 2.5 : 1}
				{auto}
				{onevent}
				{oncreate}
			/>
		</App>
		{#if counter.count > 1 && phase !== 'idle'}
			<div class="counter">{counter.index + 1} / {counter.count}</div>
		{/if}
		{#if HINT[phase]}
			<div class="hint">{HINT[phase]}</div>
		{/if}
		<div class="bar">
			{#each options.rarityOrder as r (r)}
				<button onclick={() => open([r])}>{r}</button>
			{/each}
			<button onclick={() => open(['common', 'rare', 'uncommon', 'epic'])}>4 packs</button>
			<button onclick={() => stage?.skip()}>Skip</button>
			<button class:on={turbo} onclick={() => (turbo = !turbo)}>Turbo</button>
			<button class:on={auto} onclick={() => (auto = !auto)}>Auto</button>
		</div>
	</div>
</Story>

<style>
	.wrap {
		position: relative;
		width: 100%;
		height: 100vh;
		overflow: hidden;
		background: radial-gradient(circle at 50% 45%, #2a1030 0%, #05060a 65%);
		font-family: sans-serif;
		user-select: none;
		touch-action: none;
	}
	.counter,
	.hint {
		position: absolute;
		left: 50%;
		transform: translateX(-50%);
		color: #eef;
		pointer-events: none;
		z-index: 10;
	}
	.counter {
		top: 14px;
		font-weight: 700;
		letter-spacing: 0.08em;
	}
	.hint {
		bottom: 64px;
		font-size: 15px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		opacity: 0.8;
	}
	.bar {
		position: absolute;
		left: 50%;
		bottom: 16px;
		transform: translateX(-50%);
		display: flex;
		gap: 8px;
		z-index: 10;
	}
	.bar button {
		padding: 6px 14px;
		border-radius: 999px;
		border: 1px solid #556;
		background: #111522;
		color: #dde;
		text-transform: capitalize;
		cursor: pointer;
	}
	.bar button.on {
		background: #3a3f63;
	}
</style>
