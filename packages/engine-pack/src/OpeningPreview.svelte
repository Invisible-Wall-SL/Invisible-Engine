<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { ResolvedPack } from 'game-config/src/packGame';

	import { ArtCache, type Picture } from './art';
	import type { PackStage, StageCard, StagePack } from './stage';
	import { formatMoney, themeOf } from './theme';
	import { STAGE_SECONDS } from './timeline';

	/**
	 * One opening on the game's own stage, on a clock the host holds: Invisible Pack Lab's live
	 * pack. It plays by itself (nobody taps), and setting `time` from outside shows that moment,
	 * by playing the opening up to it unseen, since every beat starts where the last one left off.
	 */
	type Props = {
		pack: ResolvedPack;
		tierId: string;
		/** The cards found in the pack: their faces and rarities, in the order they are shown. */
		cards: { image: string; rarity: string }[];
		/** Won mystery packs that come out at the end. */
		won?: number;
		/** Seconds into the opening. */
		time: number;
		playing: boolean;
		/** Seconds the opening takes; it stops there. */
		length: number;
	};

	let {
		pack,
		tierId,
		cards,
		won = 0,
		time = $bindable(),
		playing = $bindable(),
		length,
	}: Props = $props();

	/** Fine and the same for playing and seeking: a beat ends on a step, so coarse ones run late. */
	const STEP = 1 / 120;

	let host: HTMLDivElement;
	let stage = $state.raw<PackStage>();
	let failed = $state('');
	/** Where the stage is; `time` runs ahead of it when the host has moved the playhead. */
	let shown = 0;
	let gathered = false;
	let gatherAt = Infinity;
	let request: { pack: StagePack; cardBack: Picture; cards: StageCard[] } | undefined;
	let mystery: Picture | undefined;

	/** What makes the stage's meshes: a change here builds the pack and its cards again. */
	const looks = $derived(
		JSON.stringify([
			pack.tiers.find((t) => t.id === tierId) ?? pack.tiers[0],
			pack.rarities,
			pack.colors,
			pack.cardBack,
			pack.mysteryPackArt,
			pack.currency,
			pack.locale,
			pack.title,
			cards,
			won,
		]),
	);
	const motion = $derived(JSON.stringify(pack.reveal));

	const place = () => {
		if (!stage) return;
		const { clientWidth: w, clientHeight: h } = host;
		if (!w || !h) return;
		stage.resize(w, h);
		const middle = { x: w * 0.05, y: h * 0.06, width: w * 0.9, height: h * 0.88 };
		stage.setSlot('shelf', middle);
		stage.setSlot('hero', middle);
		const row = won ? h * 0.3 : 0;
		stage.setSlot('card', { ...middle, height: middle.height - row });
		const each = Math.min(w * 0.2, row);
		for (let i = 0; i < won; i++)
			stage.setSlot(`bonus:won${i}`, {
				x: w / 2 + (i - (won - 1) / 2) * each * 1.05 - each / 2,
				y: h - row,
				width: each,
				height: row * 0.95,
			});
	};

	const start = () => {
		if (!stage || !request) return;
		stage.reset();
		stage.setShelf([request.pack], 0);
		stage.prepare({ kind: 'shelf', index: 0 });
		void stage.play(request);
		shown = 0;
		gathered = false;
		gatherAt = Infinity;
		stage.step(0);
	};

	const step = (seconds: number) => {
		if (!stage) return;
		stage.step(seconds);
		shown += seconds;
		if (gathered || shown < gatherAt) return;
		gathered = true;
		stage.showResult(
			Array.from({ length: won }, (_unused, i) => ({
				id: `won${i}`,
				art: mystery!,
				color: pack.colors.wildcard,
			})),
		);
	};

	const seek = (to: number) => {
		if (to < shown - 1e-6) start();
		while (shown + STEP < to) step(STEP);
		if (to > shown) step(to - shown);
	};

	/** Build the pack, the card back and the faces again, then come back to the same moment. */
	const build = async (alive: () => boolean) => {
		if (!stage) return;
		const theme = themeOf(pack);
		const art = new ArtCache(theme, (n) => formatMoney(theme, n));
		const tier = pack.tiers.find((t) => t.id === tierId) ?? pack.tiers[0];
		const [wrapper, cardBack, unknown, ...faces] = await Promise.all([
			art.pack({ ...tier, min: tier.rewards[0], max: tier.rewards[tier.rewards.length - 1] }),
			art.cardBack(),
			art.mystery(),
			...cards.map((c) => art.face(c.image, '')),
		]);
		if (!alive()) return;
		mystery = unknown;
		request = {
			pack: { id: tier.id, art: wrapper, color: tier.color },
			cardBack,
			cards: cards.map((c, i) => ({ id: String(i), face: faces[i], rarity: c.rarity })),
		};
		stage.setRarities(pack.rarities);
		place();
		start();
		seek(time);
	};

	$effect(() => {
		void looks;
		if (!stage) return;
		let current = true;
		untrack(() => build(() => current)).catch((e: unknown) => {
			if (current) failed = e instanceof Error ? e.message : String(e);
		});
		return () => (current = false);
	});

	$effect(() => {
		void motion;
		if (!stage || !request) return;
		untrack(() => {
			stage!.reveal = pack.reveal;
			start();
			seek(time);
		});
	});

	$effect(() => {
		// Read before the guard: what an effect skips on its first run it never follows.
		const to = Math.min(time, length + 2);
		if (request && Math.abs(to - shown) > 1e-3) seek(to);
	});

	onMount(() => {
		let alive = true;
		let frame = 0;
		let last = 0;
		const loop = (now: number) => {
			frame = requestAnimationFrame(loop);
			const dt = Math.min(1 / 15, (now - last) / 1000);
			last = now;
			if (!playing || !stage || !request) return;
			for (let left = dt; left > 1e-6; left -= STEP) step(Math.min(STEP, left));
			time = shown;
			if (shown >= length) playing = false;
		};
		const boot = async () => {
			const { mountPackStage2d } = await import('./stage2d');
			const mounted = await mountPackStage2d(host, {
				rarities: pack.rarities,
				reveal: pack.reveal,
				background: pack.colors.background,
				onEvent: (event) => {
					if (event.type === 'phase' && event.phase === 'done') gatherAt = shown;
					else if (event.type === 'revealed' && cards.length === 1)
						gatherAt = shown + STAGE_SECONDS.lone;
				},
			});
			if (!alive) return mounted.destroy();
			mounted.auto = true;
			mounted.paused = true;
			stage = mounted;
			frame = requestAnimationFrame(loop);
		};
		boot().catch((e: unknown) => (failed = e instanceof Error ? e.message : String(e)));
		const observer = new ResizeObserver(() => {
			place();
			if (!stage || !request) return;
			const to = shown;
			start();
			seek(to);
		});
		observer.observe(host);
		return () => {
			alive = false;
			cancelAnimationFrame(frame);
			observer.disconnect();
			stage?.destroy();
		};
	});
</script>

<div class="preview" bind:this={host} style:background={pack.colors.background}></div>
{#if failed}<p class="failed">The preview could not start: {failed}</p>{/if}

<style>
	.preview {
		position: absolute;
		inset: 0;
		overflow: hidden;
	}
	.failed {
		position: absolute;
		inset: auto 12px 12px;
		margin: 0;
		color: #ff9d9d;
		font-size: 12px;
	}
</style>
