<script lang="ts">
	import { onMount, tick } from 'svelte';
	import type { PackStage, StageEvent, StagePack } from './stage';

	import { ArtCache, type Picture } from './art';
	import HoloCard from './HoloCard.svelte';
	import type { MockPackRipBackend, Scenario } from './mockBackend';
	import { Sound } from './sound';
	import {
		formatMoney,
		rarityRank,
		rarityTheme,
		rgbOf,
		tierTheme,
		type PackRipTheme,
	} from './theme';
	import type { BonusPack, CardRecord, Opening, PackRipBackend, PackTier } from './types';

	type Props = {
		backend: PackRipBackend;
		theme: PackRipTheme;
		/** The mock, when the page runs on it: shows the scripted demo scenarios. */
		mock?: MockPackRipBackend;
		/** Hands over a listener for the balance the game server reports. */
		onBalance?: (listener: (balance: number) => void) => void;
		quality?: 'auto' | 'high' | 'low';
	};

	const { backend, theme, mock, onBalance, quality = 'auto' }: Props = $props();

	/** A won pack: sealed with its tier unknown, showing its tier, or opened. */
	type PackState = 'hidden' | 'revealed' | 'used';
	type Node = { opening: Opening; number: number; parent?: string };
	type From = { kind: 'tier'; tierId: string } | { kind: 'bonus'; pack: BonusPack; parent: string };

	const money = (n: number) => formatMoney(theme, n);
	const art = new ArtCache(theme, money);
	const sound = new Sound(localStorage.getItem('pack-rip:muted') === '1');
	const packArt: Record<string, Picture> = {};
	let mysteryArt: Picture | undefined;

	let tiers = $state<PackTier[]>([]);
	let packUrls = $state<Record<string, string>>({});
	let mysteryUrl = $state('');
	let selected = $state('');
	let nodes = $state<Node[]>([]);
	let packs = $state<Record<string, PackState>>({});
	let spent = $state(0);
	let balance = $state<number | undefined>();
	let current = $state<string | undefined>();
	let view = $state<'shelf' | 'rip' | 'result'>('shelf');
	let busy = $state(false);
	let ready = $state(false);
	let hint = $state('');
	let teaseLabel = $state('');
	let teaseColor = $state('#ffffff');
	/** The tier of the pack being opened; unset while it is still a mystery pack. */
	let ripTier = $state<string | undefined>();
	let ripping = $state<Node | undefined>();
	/** Of a pack of several cards: the one face up now, and how many have been shown. */
	let showing = $state<CardRecord | undefined>();
	let seen = $state(0);
	let turbo = $state(false);
	let muted = $state(sound.muted);
	let panel = $state<'none' | 'collection' | 'demo'>('none');
	let inspect = $state<{ card: CardRecord; node: Node } | undefined>();
	let scenario = $state<Scenario>(mock?.scenario ?? 'random');
	let error = $state('');

	let host: HTMLDivElement;
	let shelfSlot = $state<HTMLDivElement>();
	let heroSlot = $state<HTMLDivElement>();
	let cardSlot = $state<HTMLDivElement>();
	let stage: PackStage | undefined;

	const tierOf = (id: string) => tiers.find((t) => t.id === id)!;
	const nodeOf = (id: string | undefined) => nodes.find((n) => n.opening.id === id);
	const accent = (tierId: string) => tierTheme(theme, tierId).color;
	const styleFor = (color: string) => `--accent:${color};--rgb:${rgbOf(color)}`;

	const shown = $derived(nodeOf(current));
	const tierIndex = $derived(tiers.findIndex((t) => t.id === selected));
	const pending = $derived(
		nodes.flatMap((n) =>
			n.opening.bonusPacks.filter((b) => packs[b.id] !== 'used').map((b) => ({ pack: b, node: n })),
		),
	);
	/** The pack "Open next pack" opens: the shown opening's first, else the oldest won. */
	const nextPack = $derived(
		(view === 'result' && pending.find((p) => p.node.opening.id === current)) || pending[0],
	);
	const total = (cards: CardRecord[]) =>
		Math.round(cards.reduce((a, c) => a + c.value, 0) * 100) / 100;
	const bestCard = (cards: CardRecord[]) =>
		cards.reduce((a, c) => (rarityRank(theme, c.rarity) > rarityRank(theme, a.rarity) ? c : a));
	const pulled = $derived(nodes.flatMap((n) => n.opening.cards.map((card) => ({ card, node: n }))));
	const cardTotal = $derived(total(pulled.map((p) => p.card)));
	const stageColor = $derived(
		view === 'shelf'
			? accent(selected)
			: view === 'rip'
				? ripTier
					? accent(ripTier)
					: theme.colors.wildcard
				: shown
					? rarityTheme(theme, bestCard(shown.opening.cards).rarity).color
					: accent(selected),
	);

	const tierPack = (id: string, tierId: string): StagePack => ({
		id,
		art: packArt[tierId],
		color: accent(tierId),
	});
	const mysteryPack = (id: string): StagePack => ({
		id,
		art: mysteryArt!,
		color: theme.colors.wildcard,
	});

	/** Tell the stage where the page has put its slots. */
	const measure = () => {
		if (!stage) return;
		const frame = host.getBoundingClientRect();
		stage.resize(frame.width, frame.height);
		const place = (name: Parameters<PackStage['setSlot']>[0], el: Element | undefined) => {
			if (!el) return;
			const r = el.getBoundingClientRect();
			stage!.setSlot(name, {
				x: r.left - frame.left,
				y: r.top - frame.top,
				width: r.width,
				height: r.height,
			});
		};
		place('shelf', shelfSlot);
		place('hero', heroSlot);
		place('card', cardSlot);
		for (const el of host.parentElement!.querySelectorAll<HTMLElement>('[data-bonus]'))
			place(`bonus:${el.dataset.bonus!}`, el);
	};

	const onStage = (event: StageEvent) => {
		switch (event.type) {
			case 'shelf': {
				const tier = tiers[event.index];
				if (tier && tier.id !== selected) {
					selected = tier.id;
					sound.tick();
				}
				break;
			}
			case 'phase':
				if (event.phase === 'armed')
					hint = theme.reveal.open.by === 'tap' ? theme.words.tapHint : theme.words.sliceHint;
				else if (event.phase === 'ready' && theme.reveal.flip.by === 'tap')
					hint = theme.words.flipHint;
				else if (event.phase === 'flipping') {
					hint = '';
					sound.flip();
				} else if (event.phase === 'flyIn') sound.whoosh();
				else if (event.phase === 'cardOut') {
					showing = undefined;
					sound.whoosh();
				} else if (event.phase !== 'cutting') hint = '';
				break;
			case 'cut':
				sound.cut(event.progress);
				break;
			case 'sliced':
				sound.rip();
				navigator.vibrate?.(35);
				break;
			case 'teased': {
				const rarity = rarityTheme(theme, event.rarity);
				teaseLabel = rarity.label;
				teaseColor = rarity.color;
				sound.tease(event.step);
				navigator.vibrate?.(12);
				break;
			}
			case 'revealed': {
				const cards = ripping?.opening.cards ?? [];
				const card = cards.find((c) => c.id === event.id);
				teaseLabel = '';
				if (cards.length > 1) {
					showing = card;
					seen++;
				}
				sound.reveal(card ? rarityRank(theme, card.rarity) : 0);
				navigator.vibrate?.([20, 40, 30]);
				break;
			}
			case 'gathered':
				sound.tick();
				break;
			case 'unmasked':
				if (view === 'rip') ripTier = ripping?.opening.tierId ?? ripTier;
				else if (packs[event.id] === 'hidden') packs[event.id] = 'revealed';
				break;
			case 'bonus':
				sound.bonus();
				break;
		}
	};

	const toShelf = async () => {
		view = 'shelf';
		current = undefined;
		hint = teaseLabel = '';
		stage?.showShelf();
		await tick();
		measure();
	};

	/** Buy a pack from the shelf, or open a won pack, and play its rip. */
	const open = async (from: From) => {
		if (busy || !stage) return;
		busy = true;
		error = '';
		hint = teaseLabel = '';
		panel = 'none';
		sound.unlock();
		sound.whoosh();
		const bonus = from.kind === 'bonus' ? from.pack : undefined;
		const hidden = bonus ? packs[bonus.id] === 'hidden' : false;
		const onTable = Boolean(
			bonus && view === 'result' && shown?.opening.bonusPacks.some((b) => b.id === bonus.id),
		);
		ripTier = bonus ? (hidden ? undefined : bonus.tierId) : from.kind === 'tier' ? from.tierId : '';
		ripping = undefined;
		showing = undefined;
		seen = 0;
		view = 'rip';
		await tick();
		measure();
		if (!bonus) stage.prepare({ kind: 'shelf', index: tiers.findIndex((t) => t.id === ripTier) });
		else if (onTable) stage.prepare({ kind: 'bonus', id: bonus.id });
		else
			stage.prepare({
				kind: 'fresh',
				pack: hidden ? mysteryPack(bonus.id) : tierPack(bonus.id, bonus.tierId),
			});
		try {
			const opening = await backend.open(
				bonus
					? { tierId: bonus.tierId, fromBonusPack: bonus.id }
					: { tierId: (from as { tierId: string }).tierId },
			);
			if (theme.reveal.order === 'bestLast')
				opening.cards.sort((a, b) => rarityRank(theme, a.rarity) - rarityRank(theme, b.rarity));
			const tier = tierOf(opening.tierId);
			const [cardBack, ...faces] = await Promise.all([
				art.cardBack(),
				...opening.cards.map((c) => art.face(c.image, c.name)),
			]);
			if (bonus) packs[bonus.id] = 'used';
			else spent += tier.price;
			ripping = {
				opening,
				number: nodes.length + 1,
				parent: bonus ? (from.kind === 'bonus' ? from.parent : undefined) : undefined,
			};
			if (!hidden) ripTier = tier.id;
			await stage.play({
				pack: tierPack(bonus?.id ?? tier.id, tier.id),
				unmask: hidden,
				cardBack,
				cards: opening.cards.map((c, i) => ({ id: c.id, face: faces[i], rarity: c.rarity })),
			});
			ripTier = tier.id;
			if (opening.cards.length === 1) await new Promise((r) => setTimeout(r, turbo ? 200 : 450));
			for (const b of opening.bonusPacks) packs[b.id] = 'hidden';
			nodes.push(ripping);
			current = opening.id;
			view = 'result';
			await tick();
			measure();
			stage.showResult(opening.bonusPacks.map((b) => mysteryPack(b.id)));
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			if (ripping) {
				// The backend has dealt it: keep the outcome even though the drawing failed.
				for (const b of ripping.opening.bonusPacks) packs[b.id] = 'hidden';
				nodes.push(ripping);
			}
			await toShelf();
		} finally {
			ripping = undefined;
			busy = false;
		}
	};

	const openBonus = (pack: BonusPack, parent: string) => open({ kind: 'bonus', pack, parent });

	const openNext = () => {
		if (nextPack) void openBonus(nextPack.pack, nextPack.node.opening.id);
	};

	/** A tap on a won pack: first it shows its tier, then it opens. */
	const tapBonus = (pack: BonusPack, parent: string) => {
		if (busy) return;
		if (packs[pack.id] === 'revealed') return void openBonus(pack, parent);
		sound.unlock();
		sound.unmask();
		stage?.unmaskBonus(pack.id, tierPack(pack.id, pack.tierId));
	};

	const select = (tierId: string) => {
		if (busy || view !== 'shelf') return;
		const index = tiers.findIndex((t) => t.id === tierId);
		if (index < 0) return;
		if (tierId !== selected) sound.tick();
		selected = tierId;
		stage?.shelfGo(index);
	};

	const stepTier = (by: number) => {
		const next = tiers[Math.min(tiers.length - 1, Math.max(0, tierIndex + by))];
		if (next) select(next.id);
	};

	let drag:
		{ x: number; startX: number; time: number; velocity: number; moved: boolean } | undefined;

	const shelfDown = (event: PointerEvent) => {
		if (busy || !stage || (event.target as HTMLElement).closest('button')) return;
		sound.unlock();
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		drag = {
			x: event.clientX,
			startX: event.clientX,
			time: event.timeStamp,
			velocity: 0,
			moved: false,
		};
		stage.shelfGrab();
	};

	const shelfMove = (event: PointerEvent) => {
		if (!drag || !stage) return;
		const dx = event.clientX - drag.x;
		const dt = Math.max(1, event.timeStamp - drag.time);
		drag.velocity = drag.velocity * 0.6 + (dx / dt) * 1000 * 0.4;
		drag.x = event.clientX;
		drag.time = event.timeStamp;
		if (Math.abs(event.clientX - drag.startX) > 6) drag.moved = true;
		stage.shelfDrag(dx);
	};

	const shelfUp = (event: PointerEvent) => {
		if (!drag || !stage) return;
		const { moved, velocity } = drag;
		drag = undefined;
		if (moved) return stage.shelfRelease(event.timeStamp - 0 > 0 ? velocity : 0);
		stage.shelfRelease(0);
		const index = stage.shelfPick(event.clientX, event.clientY);
		const tier = index === undefined ? undefined : tiers[index];
		if (!tier) return;
		if (tier.id === selected) void open({ kind: 'tier', tierId: tier.id });
		else select(tier.id);
	};

	let wheel = 0;
	const shelfWheel = (event: WheelEvent) => {
		const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : 0;
		if (!delta) return;
		event.preventDefault();
		wheel += delta;
		if (Math.abs(wheel) < 60) return;
		stepTier(Math.sign(wheel));
		wheel = 0;
	};

	const onKey = (event: KeyboardEvent) => {
		// The page may sit beside other controls (Invisible Pack Lab): typing in one is not play.
		if ((event.target as Element | null)?.closest?.('input, select, textarea')) return;
		if (event.key === 'Escape') {
			if (inspect) inspect = undefined;
			else panel = 'none';
			return;
		}
		if (panel !== 'none' || inspect) return;
		if (view === 'shelf' && event.key === 'ArrowLeft') stepTier(-1);
		if (view === 'shelf' && event.key === 'ArrowRight') stepTier(1);
		if (view === 'rip' && (event.key === ' ' || event.key === 'Enter')) {
			event.preventDefault();
			stage?.advance();
		}
	};

	const pickScenario = (id: Scenario) => {
		if (!mock || busy) return;
		mock.scenario = id;
		scenario = id;
		nodes = [];
		packs = {};
		spent = 0;
		panel = 'none';
		select(tiers[0]?.id ?? '');
		void toShelf();
	};

	const toggleSound = () => {
		muted = !muted;
		sound.muted = muted;
		localStorage.setItem('pack-rip:muted', muted ? '1' : '0');
		sound.unlock();
	};

	$effect(() => {
		if (!stage) return;
		stage.speed = turbo ? 2.2 : 1;
		stage.auto = turbo;
	});

	onMount(() => {
		onBalance?.((value) => (balance = value));
		let alive = true;
		const boot = async () => {
			const [list, plugin] = await Promise.all([backend.tiers(), import('./stage2d')]);
			if (!alive) return;
			for (const t of list) {
				packArt[t.id] = await art.pack(t);
				packUrls[t.id] = await art.packUrl(t);
			}
			mysteryArt = await art.mystery();
			mysteryUrl = await art.mysteryUrl();
			tiers = list;
			selected = list[0]?.id ?? '';
			await tick();
			stage = await plugin.mountPackStage2d(host, {
				rarities: theme.rarities,
				reveal: theme.reveal,
				background: theme.colors.background,
				onEvent: onStage,
				quality,
			});
			ready = true;
			await tick();
			measure();
			stage.setShelf(
				list.map((t) => tierPack(t.id, t.id)),
				0,
			);
		};
		boot().catch((e: unknown) => {
			error = `Could not start: ${e instanceof Error ? e.message : String(e)}`;
		});
		const observer = new ResizeObserver(measure);
		observer.observe(host.parentElement!);
		return () => {
			alive = false;
			observer.disconnect();
			stage?.destroy();
		};
	});
</script>

<svelte:window onkeydown={onKey} />

<div
	class="app"
	class:ready
	style="--bg:{theme.colors.background};--panel:{theme.colors.panel};--line:{theme.colors
		.line};--text:{theme.colors.text};--muted:{theme.colors.muted};--wild:{theme.colors
		.wildcard};--wild-rgb:{rgbOf(theme.colors.wildcard)};--positive:{theme.colors
		.positive};{styleFor(stageColor || '#9aa4c0')}"
>
	<div class="stage" bind:this={host}></div>
	<div class="vignette" aria-hidden="true"></div>

	<header class="bar" class:dim={view === 'rip'}>
		<div class="brand">
			<svg viewBox="0 0 366 304" aria-hidden="true">
				<polygon points="20,50 40,73 336,9 336,5" />
				<polygon points="13,55 28,80 21,278 17,278" />
			</svg>
			<div>
				<strong>{theme.title}</strong>
				<span>{theme.eyebrow}</span>
			</div>
		</div>
		<div class="tools">
			{#if balance !== undefined}
				<span class="chip balance"><small>Balance</small>{money(balance)}</span>
			{/if}
			<button
				class="chip"
				onclick={() => (panel = panel === 'collection' ? 'none' : 'collection')}
				aria-expanded={panel === 'collection'}
			>
				<svg viewBox="0 0 24 24" aria-hidden="true"
					><rect x="4" y="6" width="11" height="15" rx="2" /><path
						d="M8 3h9a3 3 0 0 1 3 3v12"
					/></svg
				>
				<span class="wide">{theme.words.collection}</span>
				<b>{pulled.length}</b>
				{#if pending.length}<i>{pending.length}</i>{/if}
			</button>
			<button
				class="icon"
				aria-pressed={turbo}
				title="Turbo: opens by itself, faster"
				aria-label="Turbo"
				onclick={() => (turbo = !turbo)}
			>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>
			</button>
			<button
				class="icon"
				aria-pressed={!muted}
				title={muted ? 'Sound off' : 'Sound on'}
				aria-label="Sound"
				onclick={toggleSound}
			>
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<path d="M4 9v6h4l5 4V5L8 9z" />
					{#if muted}<path d="m17 9 5 6m0-6-5 6" />{:else}<path
							d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"
						/>{/if}
				</svg>
			</button>
			{#if mock}
				<button
					class="chip demo"
					onclick={() => (panel = panel === 'demo' ? 'none' : 'demo')}
					aria-expanded={panel === 'demo'}>Demo</button
				>
			{/if}
		</div>
	</header>

	{#if !ready}
		<div class="boot">
			{#if error}<p class="error">{error}</p>{:else}<span class="spinner"></span>{/if}
		</div>
	{:else if view === 'shelf'}
		{@const t = tierOf(selected)}
		{@const look = tierTheme(theme, selected)}
		<section class="view shelf">
			<div
				class="shelf-slot"
				bind:this={shelfSlot}
				onpointerdown={shelfDown}
				onpointermove={shelfMove}
				onpointerup={shelfUp}
				onpointercancel={shelfUp}
				onwheel={shelfWheel}
				role="group"
				aria-label="Pack tiers: drag to browse, click the middle pack to open it"
			></div>
			<div class="pitch">
				{#key selected}
					<div class="tier-copy">
						<h1>{t.name} <span>pack</span></h1>
						<p>
							{#if look.tagline}<b>{look.tagline}.</b>{/if}
							Cards worth {money(t.min)} to <b>{money(t.max)}</b>, with a chance of bigger packs
							inside.
						</p>
					</div>
				{/key}
				<div class="tiers" role="listbox" aria-label="Pack tiers">
					{#each tiers as tier (tier.id)}
						<button
							role="option"
							aria-selected={tier.id === selected}
							style={styleFor(accent(tier.id))}
							disabled={busy}
							onclick={() => select(tier.id)}
						>
							<span>{tier.name}</span>
							{money(tier.price)}
						</button>
					{/each}
				</div>
				<button
					class="cta"
					disabled={busy}
					onclick={() => open({ kind: 'tier', tierId: selected })}
				>
					{theme.words.rip}<span>{money(t.price)}</span>
				</button>
				{#if nextPack}
					<button class="stash" disabled={busy} onclick={openNext}>
						<span class="stack" aria-hidden="true">
							{#each pending.slice(0, 4) as p, i (p.pack.id)}
								<img
									style="--i:{i}"
									src={packs[p.pack.id] === 'hidden' ? mysteryUrl : packUrls[p.pack.tierId]}
									alt=""
								/>
							{/each}
						</span>
						<span>
							<strong>{theme.words.openNext}</strong>
							<small>{pending.length} won, free to open</small>
						</span>
					</button>
				{/if}
			</div>
		</section>
	{:else if view === 'rip'}
		<section class="view rip">
			<div class="rip-top">
				{#key ripTier}
					<div class="rip-title" class:mystery={!ripTier}>
						{#if ripTier}
							{tierOf(ripTier).name} pack <span>{money(tierOf(ripTier).price)}</span>
						{:else}
							{theme.words.wildcard}
						{/if}
					</div>
				{/key}
				{#if teaseLabel}
					{#key teaseLabel}
						<div class="tease" style="--tease:{teaseColor}">{teaseLabel}</div>
					{/key}
				{:else if showing}
					{@const r = rarityTheme(theme, showing.rarity)}
					{#key showing.id}
						<div class="found" style="--tease:{r.color}">
							<span>{r.label}</span>
							<b>{money(showing.value)}</b>
						</div>
					{/key}
				{/if}
			</div>
			<div class="hero-slot" bind:this={heroSlot}></div>
			<div class="rip-bottom">
				{#if hint}
					<button class="hint" onclick={() => stage?.advance()}>{hint}</button>
				{/if}
				{#if ripping && ripping.opening.cards.length > 1}
					<div class="count" aria-label="{seen} of {ripping.opening.cards.length} cards shown">
						{#each ripping.opening.cards as c, i (c.id)}<i class:on={i < seen}></i>{/each}
					</div>
				{/if}
				<button class="skip" onclick={() => stage?.skip()} aria-label="Skip to the card">
					Skip
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 5 9 7-9 7zM18 5v14" /></svg>
				</button>
			</div>
		</section>
	{:else if shown}
		{@const o = shown.opening}
		{@const best = bestCard(o.cards)}
		{@const r = rarityTheme(theme, best.rarity)}
		{@const left = o.bonusPacks.filter((b) => packs[b.id] !== 'used')}
		<section class="view result">
			<div class="card-slot" bind:this={cardSlot}></div>
			<div class="reward" style={styleFor(r.color)}>
				<div class="won">
					<span class="rarity">{r.label}</span>
					<div class="value">{money(total(o.cards))}</div>
					{#if o.cards.length === 1}
						<div class="name">{best.name}</div>
					{:else}
						<div class="pulls">
							{#each o.cards as c (c.id)}
								<button
									style={styleFor(rarityTheme(theme, c.rarity).color)}
									title={c.name}
									onclick={() => (inspect = { card: c, node: shown })}>{money(c.value)}</button
								>
							{/each}
						</div>
					{/if}
					<div class="origin">
						{tierOf(o.tierId).name} pack · {money(tierOf(o.tierId).price)}{shown.parent
							? ' · won'
							: ''}
					</div>
				</div>
				{#if o.bonusPacks.length}
					<div class="bonus">
						<div class="bonus-title">
							<span aria-hidden="true">+</span>
							{o.bonusPacks.length}
							{theme.words.wildcardFound}{o.bonusPacks.length === 1 ? '' : 's'}
						</div>
						<div class="bonus-row">
							{#each o.bonusPacks as b (b.id)}
								{@const state = packs[b.id]}
								{@const bt = tierOf(b.tierId)}
								{#if state !== 'used'}
									<button
										class="bonus-pack"
										style={styleFor(state === 'hidden' ? theme.colors.wildcard : accent(b.tierId))}
										disabled={busy}
										onclick={() => tapBonus(b, o.id)}
									>
										<span class="pack-slot" data-bonus={b.id}></span>
										{#if state === 'hidden'}
											<strong>{theme.words.wildcard}</strong>
											<small>Tap to reveal</small>
										{:else}
											<strong>{bt.name} {theme.words.bonusPack}</strong>
											<small>{money(bt.price)} · tap to open</small>
										{/if}
									</button>
								{/if}
							{/each}
						</div>
					</div>
				{/if}
				<div class="sum">
					{o.cards.length === 1 ? 'Card' : `${o.cards.length} cards`}
					<b>{money(total(o.cards))}</b>
					{#each o.bonusPacks as b (b.id)}
						<span
							>+ pack <b>{packs[b.id] === 'hidden' ? '?' : money(tierOf(b.tierId).price)}</b></span
						>
					{/each}
					= <b class="total">{money(o.budget)}</b>
					{theme.words.budget}
				</div>
				<div class="actions">
					{#if nextPack}
						<button class="cta" disabled={busy} onclick={openNext}>
							{theme.words.openNext}
							<span>{left.length ? 'Free' : `${pending.length} left`}</span>
						</button>
						<button
							class="ghost"
							disabled={busy}
							onclick={() => open({ kind: 'tier', tierId: selected })}
						>
							{theme.words.ripAnother} · {money(tierOf(selected).price)}
						</button>
					{:else}
						<button
							class="cta"
							style={styleFor(accent(selected))}
							disabled={busy}
							onclick={() => open({ kind: 'tier', tierId: selected })}
						>
							{theme.words.ripAnother}<span>{money(tierOf(selected).price)}</span>
						</button>
					{/if}
					<button class="ghost" disabled={busy} onclick={toShelf}>{theme.words.backToPacks}</button>
				</div>
			</div>
		</section>
	{/if}

	{#if error && ready}
		<button class="toast" onclick={() => (error = '')}>{error}</button>
	{/if}

	{#if panel !== 'none'}
		<button class="scrim" aria-label="Close" onclick={() => (panel = 'none')}></button>
	{/if}

	{#if panel === 'collection'}
		<aside class="drawer" aria-label={theme.words.collection}>
			<div class="drawer-head">
				<h2>{theme.words.collection}</h2>
				<button class="icon" aria-label="Close" onclick={() => (panel = 'none')}>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
				</button>
			</div>
			<div class="stats">
				<div><small>Card value</small><b class="pos">{money(cardTotal)}</b></div>
				<div><small>Spent</small><b>{money(spent)}</b></div>
				<div><small>Packs opened</small><b>{nodes.length}</b></div>
			</div>
			{#if pending.length}
				<h3>{theme.words.yourPacks} <span>{pending.length}</span></h3>
				<div class="pack-list">
					{#each pending as p (p.pack.id)}
						{@const hidden = packs[p.pack.id] === 'hidden'}
						<button
							style={styleFor(hidden ? theme.colors.wildcard : accent(p.pack.tierId))}
							disabled={busy}
							onclick={() => openBonus(p.pack, p.node.opening.id)}
						>
							<img src={hidden ? mysteryUrl : packUrls[p.pack.tierId]} alt="" />
							<span>
								<strong
									>{hidden
										? theme.words.wildcard
										: `${tierOf(p.pack.tierId).name} ${theme.words.bonusPack}`}</strong
								>
								<small>Won in opening #{p.node.number} · free to open</small>
							</span>
							<em>Open</em>
						</button>
					{/each}
				</div>
			{/if}
			<h3>Cards <span>{pulled.length}</span></h3>
			{#if pulled.length}
				<div class="cards">
					{#each [...pulled].reverse() as p (p.card.id)}
						{@const r = rarityTheme(theme, p.card.rarity)}
						<button style={styleFor(r.color)} onclick={() => (inspect = p)}>
							<img src={p.card.image} alt={p.card.name} />
							<span>{money(p.card.value)}</span>
						</button>
					{/each}
				</div>
			{:else}
				<p class="empty">The cards you pull are kept here.</p>
			{/if}
		</aside>
	{/if}

	{#if panel === 'demo' && mock}
		<aside class="popover" aria-label="Demo scenarios">
			<h2>Demo scenarios</h2>
			<p>Mock backend, demo credits. Picking one starts the session over.</p>
			{#each mock.scenarios(money) as s (s.id)}
				<button class:active={scenario === s.id} disabled={busy} onclick={() => pickScenario(s.id)}>
					<strong>{s.title}</strong><small>{s.sub}</small>
				</button>
			{/each}
		</aside>
	{/if}

	{#if inspect}
		{@const c = inspect.card}
		{@const r = rarityTheme(theme, c.rarity)}
		<div class="modal" style={styleFor(r.color)}>
			<button class="scrim dark" aria-label="Close" onclick={() => (inspect = undefined)}></button>
			<div class="modal-body">
				<HoloCard image={c.image} name={c.name} foil={r.foil} color={r.color} width={300} landing />
				<span class="rarity">{r.label}</span>
				<div class="value">{money(c.value)}</div>
				<div class="name">{c.name}</div>
				<div class="origin">
					Opening #{inspect.node.number} · {tierOf(inspect.node.opening.tierId).name} pack
				</div>
				<button class="ghost" onclick={() => (inspect = undefined)}>Close</button>
			</div>
		</div>
	{/if}
</div>

<style>
	.app {
		--accent: #9aa4c0;
		--rgb: 154, 164, 192;
		position: absolute;
		inset: 0;
		overflow: hidden;
		container-type: size;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		color: var(--text);
		background: var(--bg);
		font:
			15px/1.45 system-ui,
			-apple-system,
			'Segoe UI',
			Roboto,
			sans-serif;
		-webkit-font-smoothing: antialiased;
		user-select: none;
		-webkit-user-select: none;
		-webkit-tap-highlight-color: transparent;
	}
	.app :global(*) {
		box-sizing: border-box;
	}
	.stage {
		position: absolute;
		inset: 0;
		opacity: 0;
		transition: opacity 0.7s;
	}
	.ready .stage {
		opacity: 1;
	}
	.vignette {
		position: absolute;
		inset: 0;
		pointer-events: none;
		background:
			radial-gradient(ellipse at 50% 42%, transparent 45%, #000000b0 100%),
			linear-gradient(#00000080, transparent 16%, transparent 62%, #000000c0);
	}
	button {
		font: inherit;
		color: inherit;
		cursor: pointer;
		border: 0;
		background: none;
		padding: 0;
	}
	button:disabled {
		cursor: default;
	}
	button:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 3px;
	}
	svg {
		width: 20px;
		height: 20px;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
		flex: none;
	}
	h1,
	h2,
	h3,
	p {
		margin: 0;
	}

	/* ── top bar ── */
	.bar {
		position: relative;
		z-index: 3;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		padding: max(12px, env(safe-area-inset-top)) clamp(12px, 2.4cqw, 28px) 8px;
		transition: opacity 0.4s;
	}
	.bar.dim {
		opacity: 0.35;
	}
	.bar.dim:hover,
	.bar.dim:focus-within {
		opacity: 1;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}
	.brand svg {
		width: 34px;
		height: 28px;
		fill: currentColor;
		stroke: none;
	}
	.brand strong {
		display: block;
		font-size: 17px;
		font-weight: 900;
		letter-spacing: 3px;
		line-height: 1.1;
	}
	.brand span {
		display: block;
		font-size: 10px;
		letter-spacing: 1.4px;
		text-transform: uppercase;
		color: var(--muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.tools {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.chip,
	.icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: 40px;
		min-width: 40px;
		padding: 0 14px;
		border-radius: 999px;
		border: 1px solid #ffffff1c;
		background: #ffffff0d;
		backdrop-filter: blur(10px);
		font-weight: 700;
		font-size: 13px;
		transition:
			background 0.2s,
			border-color 0.2s,
			color 0.2s;
	}
	.icon {
		padding: 0;
		color: var(--muted);
	}
	.chip:hover,
	.icon:hover {
		background: #ffffff1c;
	}
	.icon[aria-pressed='true'] {
		color: var(--text);
		border-color: #ffffff55;
	}
	.chip b {
		font-variant-numeric: tabular-nums;
	}
	.chip i {
		font-style: normal;
		font-size: 11px;
		font-weight: 800;
		min-width: 20px;
		height: 20px;
		padding: 0 6px;
		border-radius: 10px;
		display: grid;
		place-items: center;
		color: #0b0b12;
		background: var(--wild);
		box-shadow: 0 0 12px rgba(var(--wild-rgb), 0.7);
	}
	.chip.balance {
		font-variant-numeric: tabular-nums;
	}
	.chip small {
		font-size: 10px;
		letter-spacing: 1px;
		text-transform: uppercase;
		color: var(--muted);
	}
	.chip.demo {
		color: var(--muted);
	}

	.boot {
		display: grid;
		place-items: center;
	}
	.spinner {
		width: 34px;
		height: 34px;
		border-radius: 50%;
		border: 3px solid #ffffff22;
		border-top-color: #fff;
		animation: spin 0.8s linear infinite;
	}
	@keyframes spin {
		to {
			rotate: 360deg;
		}
	}

	.view {
		position: relative;
		z-index: 2;
		min-height: 0;
		display: flex;
		flex-direction: column;
		pointer-events: none;
	}
	.view :global(button),
	.shelf-slot {
		pointer-events: auto;
	}

	/* ── the shelf ── */
	.shelf-slot {
		position: relative;
		flex: 1;
		min-height: 0;
		touch-action: none;
		cursor: grab;
	}
	.shelf-slot:active {
		cursor: grabbing;
	}
	.pitch {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: clamp(10px, 1.8cqh, 18px);
		padding: 0 16px max(18px, env(safe-area-inset-bottom));
		text-align: center;
	}
	.tier-copy {
		animation: rise 0.35s cubic-bezier(0.2, 0.8, 0.2, 1) both;
	}
	@keyframes rise {
		from {
			opacity: 0;
			translate: 0 10px;
		}
	}
	h1 {
		font-size: clamp(30px, 5.6cqh, 54px);
		font-weight: 900;
		letter-spacing: 0.06em;
		line-height: 1.05;
		text-transform: uppercase;
		color: var(--accent);
		text-shadow: 0 0 34px rgba(var(--rgb), 0.55);
	}
	h1 span {
		color: var(--text);
		text-shadow: none;
	}
	.tier-copy p {
		margin-top: 6px;
		color: var(--muted);
		font-size: 13px;
		max-width: 46ch;
	}
	.tier-copy p b {
		color: var(--text);
	}
	.tiers {
		display: flex;
		gap: 6px;
		padding: 5px;
		border-radius: 999px;
		border: 1px solid #ffffff14;
		background: #0000008c;
		backdrop-filter: blur(12px);
		max-width: 100%;
	}
	.tiers button {
		display: flex;
		flex-direction: column;
		align-items: center;
		min-width: clamp(54px, 13cqw, 76px);
		padding: 6px 8px;
		border-radius: 999px;
		font-weight: 800;
		font-size: 14px;
		line-height: 1.15;
		font-variant-numeric: tabular-nums;
		color: var(--muted);
		transition:
			background 0.25s,
			color 0.25s,
			box-shadow 0.25s;
	}
	.tiers button span {
		font-size: 9px;
		letter-spacing: 1.2px;
		text-transform: uppercase;
		color: var(--accent);
	}
	.tiers button:hover:not(:disabled) {
		color: var(--text);
	}
	.tiers button[aria-selected='true'] {
		color: #08090d;
		background: var(--accent);
		box-shadow: 0 0 22px rgba(var(--rgb), 0.55);
	}
	.tiers button[aria-selected='true'] span {
		color: #08090dbb;
	}
	.cta {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 14px;
		min-width: min(320px, 86cqw);
		height: 58px;
		padding: 0 30px;
		border-radius: 16px;
		font-size: 17px;
		font-weight: 900;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: #07080c;
		background: linear-gradient(180deg, #ffffff66, transparent 55%), var(--accent);
		box-shadow:
			0 0 0 1px #ffffff40 inset,
			0 10px 34px rgba(var(--rgb), 0.45),
			0 2px 0 #00000055;
		transition:
			scale 0.12s,
			filter 0.2s,
			background-color 0.3s,
			box-shadow 0.3s;
	}
	.cta span {
		padding: 3px 10px;
		border-radius: 8px;
		background: #07080c;
		color: var(--accent);
		font-size: 15px;
		letter-spacing: 0;
		font-variant-numeric: tabular-nums;
	}
	.cta:hover:not(:disabled) {
		filter: brightness(1.1);
		scale: 1.02;
	}
	.cta:active:not(:disabled) {
		scale: 0.97;
	}
	.cta:disabled {
		filter: saturate(0.4) brightness(0.7);
	}
	.ghost {
		height: 46px;
		padding: 0 20px;
		border-radius: 14px;
		border: 1px solid #ffffff26;
		background: #ffffff0a;
		backdrop-filter: blur(10px);
		font-weight: 700;
		font-size: 14px;
		transition: background 0.2s;
	}
	.ghost:hover:not(:disabled) {
		background: #ffffff1c;
	}
	.ghost:disabled {
		opacity: 0.5;
	}
	.stash {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 8px 18px 8px 10px;
		border-radius: 14px;
		border: 1px solid rgba(var(--wild-rgb), 0.6);
		background: linear-gradient(110deg, rgba(var(--wild-rgb), 0.28), #0b0b14e6);
		box-shadow: 0 0 26px rgba(var(--wild-rgb), 0.28);
		text-align: left;
		animation: rise 0.4s both;
	}
	.stash strong {
		display: block;
		font-size: 14px;
	}
	.stash small {
		color: var(--muted);
		font-size: 12px;
	}
	.stack {
		position: relative;
		width: 62px;
		height: 44px;
	}
	.stack img {
		position: absolute;
		left: calc(var(--i) * 10px);
		top: 0;
		height: 44px;
		aspect-ratio: 300 / 528;
		border-radius: 3px;
		box-shadow: -2px 2px 6px #000a;
	}

	/* ── the rip ── */
	.rip-top {
		min-height: 92px;
		padding-top: 4px;
		text-align: center;
	}
	.rip-title {
		font-size: 13px;
		font-weight: 800;
		letter-spacing: 0.3em;
		text-transform: uppercase;
		color: var(--accent);
		animation: rise 0.4s both;
	}
	.rip-title span {
		color: var(--text);
	}
	.rip-title.mystery {
		color: var(--wild);
	}
	.tease {
		margin-top: 6px;
		font-size: clamp(26px, 5cqh, 46px);
		font-weight: 900;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--tease);
		text-shadow:
			0 0 18px var(--tease),
			0 0 50px var(--tease);
		animation: slam 0.5s cubic-bezier(0.2, 1.5, 0.4, 1) both;
	}
	.found {
		display: flex;
		align-items: baseline;
		justify-content: center;
		gap: 14px;
		margin-top: 6px;
		font-weight: 900;
		text-transform: uppercase;
		animation: slam 0.45s cubic-bezier(0.2, 1.5, 0.4, 1) both;
	}
	.found span {
		font-size: clamp(14px, 2.4cqh, 20px);
		letter-spacing: 0.14em;
		color: var(--tease);
	}
	.found b {
		font-size: clamp(28px, 5.4cqh, 50px);
		font-variant-numeric: tabular-nums;
		text-shadow: 0 0 34px var(--tease);
	}
	@keyframes slam {
		from {
			opacity: 0;
			scale: 1.8;
			letter-spacing: 0.4em;
		}
	}
	.hero-slot {
		flex: 1;
		min-height: 0;
	}
	.rip-bottom {
		position: relative;
		height: 96px;
		display: grid;
		place-items: center;
		padding-bottom: env(safe-area-inset-bottom);
	}
	.hint {
		padding: 10px 22px;
		border-radius: 999px;
		border: 1px solid #ffffff2e;
		background: #000000a6;
		backdrop-filter: blur(10px);
		font-size: 13px;
		font-weight: 800;
		letter-spacing: 0.28em;
		text-transform: uppercase;
		animation: pulse 1.6s ease-in-out infinite;
	}
	@keyframes pulse {
		50% {
			opacity: 0.55;
		}
	}
	.count {
		position: absolute;
		bottom: max(38px, env(safe-area-inset-bottom));
		left: clamp(12px, 2.4cqw, 28px);
		display: flex;
		gap: 6px;
	}
	.count i {
		width: 9px;
		height: 13px;
		border-radius: 2px;
		border: 1px solid #ffffff66;
		transition: background 0.2s;
	}
	.count i.on {
		background: var(--text);
	}
	.skip {
		position: absolute;
		right: clamp(12px, 2.4cqw, 28px);
		bottom: max(24px, env(safe-area-inset-bottom));
		display: inline-flex;
		align-items: center;
		gap: 8px;
		height: 40px;
		padding: 0 16px;
		border-radius: 10px;
		border: 1px solid #ffffff26;
		background: #000000a6;
		color: var(--muted);
		font-size: 12px;
		font-weight: 800;
		letter-spacing: 0.16em;
		text-transform: uppercase;
	}
	.skip:hover {
		color: var(--text);
	}
	.skip svg {
		width: 16px;
		height: 16px;
	}

	/* ── the rewards ── */
	.result {
		align-items: center;
		padding: 0 16px max(16px, env(safe-area-inset-bottom));
		gap: 8px;
	}
	.card-slot {
		flex: 1;
		min-height: 0;
		width: 100%;
	}
	.reward {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: clamp(8px, 1.6cqh, 16px);
		text-align: center;
		width: min(460px, 100%);
		animation: rise 0.5s 0.15s cubic-bezier(0.2, 0.8, 0.2, 1) both;
	}
	.rarity {
		display: inline-block;
		padding: 3px 12px;
		border-radius: 999px;
		border: 1px solid var(--accent);
		background: rgba(var(--rgb), 0.16);
		color: var(--accent);
		font-size: 11px;
		font-weight: 900;
		letter-spacing: 0.22em;
		text-transform: uppercase;
	}
	.value {
		font-size: clamp(40px, 7cqh, 64px);
		font-weight: 900;
		letter-spacing: -0.02em;
		line-height: 1.05;
		font-variant-numeric: tabular-nums;
	}
	.name {
		font-size: 16px;
		font-weight: 700;
	}
	.pulls {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 6px;
		margin: 4px 0;
	}
	.pulls button {
		padding: 4px 10px;
		border-radius: 8px;
		border: 1px solid var(--accent);
		background: rgba(var(--rgb), 0.14);
		font-size: 13px;
		font-weight: 800;
		font-variant-numeric: tabular-nums;
	}
	.origin {
		font-size: 12px;
		color: var(--muted);
	}
	.bonus {
		--accent: var(--wild);
		--rgb: var(--wild-rgb);
		width: 100%;
		animation: rise 0.5s 0.5s both;
	}
	.bonus-title {
		font-size: 12px;
		font-weight: 900;
		letter-spacing: 0.22em;
		text-transform: uppercase;
		color: var(--wild);
		text-shadow: 0 0 18px rgba(var(--wild-rgb), 0.7);
	}
	.bonus-row {
		display: flex;
		justify-content: center;
		gap: clamp(6px, 2cqw, 16px);
		margin-top: 6px;
	}
	.bonus-pack {
		display: flex;
		flex-direction: column;
		align-items: center;
		width: clamp(96px, 27cqw, 150px);
		padding: 6px 4px 8px;
		border-radius: 14px;
		border: 1px solid transparent;
		transition:
			background 0.2s,
			border-color 0.2s;
	}
	.bonus-pack:hover:not(:disabled) {
		background: rgba(var(--rgb), 0.12);
		border-color: rgba(var(--rgb), 0.5);
	}
	.pack-slot {
		width: 100%;
		aspect-ratio: 300 / 528;
		margin-bottom: 12px;
	}
	.bonus-pack strong {
		font-size: 12px;
		color: var(--accent);
		text-transform: uppercase;
		letter-spacing: 0.08em;
	}
	.bonus-pack small {
		font-size: 11px;
		color: var(--muted);
	}
	.sum {
		font-size: 12px;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.sum span {
		margin-right: 0.3em;
	}
	.sum b {
		color: var(--text);
	}
	.sum .total {
		color: var(--positive);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 10px;
		width: 100%;
	}
	.actions .cta {
		width: 100%;
	}
	.actions .ghost {
		flex: 1;
		white-space: nowrap;
	}

	/* ── panels ── */
	.toast {
		position: absolute;
		z-index: 6;
		left: 50%;
		bottom: 24px;
		translate: -50% 0;
		max-width: min(520px, 92cqw);
		padding: 12px 18px;
		border-radius: 12px;
		border: 1px solid #ff7d9c88;
		background: #2a0f18f2;
		color: #ffc2d0;
		font-size: 13px;
		animation: rise 0.3s both;
	}
	.error {
		color: #ffc2d0;
		padding: 0 24px;
		text-align: center;
	}
	.scrim {
		position: absolute;
		inset: 0;
		z-index: 4;
		background: #00000080;
		cursor: default;
		animation: fade 0.25s both;
	}
	.scrim.dark {
		background: #000000d0;
		backdrop-filter: blur(8px);
	}
	@keyframes fade {
		from {
			opacity: 0;
		}
	}
	.drawer {
		position: absolute;
		z-index: 5;
		top: 0;
		right: 0;
		bottom: 0;
		width: min(400px, 100%);
		padding: max(16px, env(safe-area-inset-top)) 18px 24px;
		display: flex;
		flex-direction: column;
		gap: 14px;
		overflow-y: auto;
		background: var(--panel);
		border-left: 1px solid var(--line);
		box-shadow: -30px 0 60px #000a;
		animation: slide 0.3s cubic-bezier(0.2, 0.8, 0.2, 1) both;
	}
	@keyframes slide {
		from {
			translate: 100% 0;
		}
	}
	.drawer-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	h2 {
		font-size: 18px;
		font-weight: 900;
		letter-spacing: 0.1em;
		text-transform: uppercase;
	}
	h3 {
		font-size: 11px;
		font-weight: 800;
		letter-spacing: 0.2em;
		text-transform: uppercase;
		color: var(--muted);
	}
	h3 span {
		color: var(--text);
	}
	.stats {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 8px;
	}
	.stats div {
		padding: 10px 12px;
		border-radius: 12px;
		border: 1px solid var(--line);
		background: #ffffff06;
	}
	.stats small {
		display: block;
		font-size: 10px;
		color: var(--muted);
	}
	.stats b {
		font-size: 20px;
		font-variant-numeric: tabular-nums;
	}
	.pos {
		color: var(--positive);
	}
	.pack-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.pack-list button {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 8px 12px 8px 8px;
		border-radius: 12px;
		border: 1px solid rgba(var(--rgb), 0.45);
		background: linear-gradient(100deg, rgba(var(--rgb), 0.18), transparent 70%);
		text-align: left;
	}
	.pack-list button:hover:not(:disabled) {
		background: rgba(var(--rgb), 0.2);
	}
	.pack-list img {
		height: 52px;
		aspect-ratio: 300 / 528;
		border-radius: 3px;
	}
	.pack-list span {
		flex: 1;
	}
	.pack-list strong {
		display: block;
		font-size: 14px;
	}
	.pack-list small {
		color: var(--muted);
		font-size: 11px;
	}
	.pack-list em {
		font-style: normal;
		font-weight: 800;
		font-size: 12px;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--accent);
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
		gap: 10px;
	}
	.cards button {
		display: flex;
		flex-direction: column;
		gap: 4px;
		align-items: center;
		font-size: 13px;
		font-weight: 800;
		font-variant-numeric: tabular-nums;
	}
	.cards img {
		width: 100%;
		aspect-ratio: 255 / 361;
		object-fit: cover;
		border-radius: 6px;
		box-shadow:
			0 0 0 2px var(--accent),
			0 0 16px rgba(var(--rgb), 0.45);
		transition: scale 0.2s;
	}
	.cards button:hover img {
		scale: 1.04;
	}
	.empty {
		color: var(--muted);
		font-size: 13px;
	}
	.popover {
		position: absolute;
		z-index: 5;
		top: 62px;
		right: clamp(12px, 2.4cqw, 28px);
		width: min(300px, calc(100% - 24px));
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		border-radius: 16px;
		border: 1px solid var(--line);
		background: var(--panel);
		box-shadow: 0 30px 60px #000c;
		animation: rise 0.25s both;
	}
	.popover p {
		font-size: 12px;
		color: var(--muted);
	}
	.popover button {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 10px;
		padding: 10px 12px;
		border-radius: 10px;
		border: 1px solid var(--line);
		text-align: left;
	}
	.popover button:hover:not(:disabled) {
		background: #ffffff0d;
	}
	.popover button.active {
		border-color: var(--wild);
		background: rgba(var(--wild-rgb), 0.14);
	}
	.popover small {
		color: var(--muted);
		font-size: 11px;
	}
	.modal {
		position: absolute;
		inset: 0;
		z-index: 7;
		display: grid;
		place-items: center;
	}
	.modal-body {
		position: relative;
		z-index: 8;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		padding: 16px;
		pointer-events: none;
	}
	.modal-body :global(*) {
		pointer-events: auto;
	}
	.modal .value {
		font-size: 40px;
	}

	/* ── wide screens: the card beside its rewards ── */
	@container (min-width: 860px) and (min-aspect-ratio: 5/4) {
		.result {
			flex-direction: row;
			justify-content: center;
			gap: clamp(20px, 4cqw, 70px);
			padding: 0 5cqw 3cqh;
		}
		.card-slot {
			flex: 0 1 46%;
			align-self: stretch;
		}
		.reward {
			align-items: flex-start;
			text-align: left;
			width: min(460px, 44%);
		}
		.bonus-row,
		.pulls,
		.actions {
			justify-content: flex-start;
		}
		.bonus-pack {
			width: clamp(130px, 13cqw, 190px);
		}
		.actions .cta {
			width: auto;
			flex: 1 1 100%;
		}
	}
	/* ── short and wide (a phone on its side): the copy beside the packs ── */
	@container (max-height: 520px) and (min-aspect-ratio: 5/4) {
		.shelf {
			flex-direction: row;
			align-items: center;
		}
		.shelf-slot {
			align-self: stretch;
		}
		.pitch {
			flex: 0 0 44%;
			padding-bottom: 12px;
		}
		.rip-top {
			min-height: 56px;
		}
		.rip-bottom {
			height: 60px;
		}
		.bonus-pack {
			width: 84px;
		}
	}
	@container (max-width: 560px) {
		.bonus-pack {
			width: clamp(72px, 20cqw, 104px);
		}
		.bonus-pack small {
			display: none;
		}
		.brand span,
		.wide {
			display: none;
		}
		.chip {
			padding: 0 12px;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.app :global(*) {
			animation-duration: 0.01s !important;
		}
	}
</style>
