<script lang="ts">
	import { onMount } from 'svelte';

	import { ArtCache } from './art';
	import HoloCard from './HoloCard.svelte';
	import { SCENARIOS, type MockPackRipBackend, type Scenario } from './mockBackend';
	import { pixiRenderer } from './renderers/pixi';
	import { threeRenderer } from './renderers/three';
	import { formatMoney, rarityTheme, rgbOf, tierTheme, type PackRipTheme } from './theme';
	import type { Opening, PackRipBackend, PackTier, RipEvent, RipRenderer } from './types';

	type Props = {
		backend: PackRipBackend;
		theme: PackRipTheme;
		/** The mock, when the page runs on it: shows the scripted demo scenarios. */
		mock?: MockPackRipBackend;
		initialRenderer?: '2d' | '3d';
	};

	const { backend, theme, mock, initialRenderer = '3d' }: Props = $props();

	type WildStatus = 'hidden' | 'revealed' | 'used';
	type Node = { opening: Opening; number: number; parent?: string };

	const money = (n: number) => formatMoney(theme, n);
	const art = new ArtCache(theme, money);

	let tiers = $state<PackTier[]>([]);
	let packUrls = $state<Record<string, string>>({});
	let selected = $state('');
	let nodes = $state<Node[]>([]);
	let wild = $state<Record<string, WildStatus>>({});
	let spent = $state(0);
	let current = $state<string | undefined>();
	let view = $state<'ready' | 'ripping' | 'result'>('ready');
	let busy = $state(false);
	let hint = $state('');
	let teaseLabel = $state('');
	let turbo = $state(false);
	let rendererId = $state<'2d' | '3d'>(initialRenderer);
	let scenario = $state<Scenario>(mock?.scenario ?? 'random');
	let discovering = $state(false);
	let error = $state('');
	/** The opening being ripped: it joins the collection only once its card is face up. */
	let ripping = $state<Node | undefined>();

	let host: HTMLDivElement;
	let renderer: RipRenderer | undefined;
	let rendererLoading: Promise<RipRenderer> | undefined;

	const tierOf = (id: string) => tiers.find((t) => t.id === id)!;
	const nodeOf = (id: string | undefined) => nodes.find((n) => n.opening.id === id);
	const accent = (tierId: string) => tierTheme(theme, tierId).color;
	const styleFor = (tierId: string) => `--accent:${accent(tierId)};--rgb:${rgbOf(accent(tierId))}`;

	const shown = $derived(view === 'ripping' ? ripping : nodeOf(current));
	const arenaTier = $derived(shown && view !== 'ready' ? shown.opening.tierId : selected);
	const pending = $derived(
		nodes.flatMap((n) =>
			n.opening.bonusPacks.filter((b) => wild[b.id] !== 'used').map((b) => ({ pack: b, node: n })),
		),
	);
	const cardTotal = $derived(nodes.reduce((a, n) => a + n.opening.card.value, 0));
	const pendingValue = $derived(
		pending.reduce(
			(a, p) => a + (wild[p.pack.id] === 'hidden' ? 0 : tierOf(p.pack.tierId).price),
			0,
		),
	);

	const ensureRenderer = (): Promise<RipRenderer> => {
		if (renderer?.id === rendererId) return Promise.resolve(renderer);
		if (rendererLoading) return rendererLoading;
		renderer?.destroy();
		renderer = undefined;
		const factory = rendererId === '3d' ? threeRenderer(theme) : pixiRenderer(theme);
		rendererLoading = factory(host).then((made) => {
			renderer = made;
			rendererLoading = undefined;
			made.setSpeed(turbo ? 2.4 : 1);
			made.resize(host.clientWidth, host.clientHeight);
			return made;
		});
		return rendererLoading;
	};

	const switchRenderer = (id: '2d' | '3d') => {
		if (busy || id === rendererId) return;
		rendererId = id;
		renderer?.destroy();
		renderer = undefined;
		const url = new URL(location.href);
		url.searchParams.set('renderer', id);
		history.replaceState(null, '', url);
	};

	const onRip = (event: RipEvent) => {
		if (event.type === 'hint') hint = event.text;
		if (event.type === 'sliced') hint = '';
		if (event.type === 'teased') teaseLabel = rarityTheme(theme, event.rarity).label;
		if (event.type === 'revealed') hint = '';
	};

	/** Buy a pack from the shelf, or open a won bonus pack, then play its rip. */
	const open = async (tierId: string, fromBonus?: { id: string; parent: string }) => {
		if (busy) return;
		busy = true;
		error = '';
		hint = '';
		teaseLabel = '';
		try {
			const [opening, made] = await Promise.all([
				backend.open({ tierId, fromBonusPack: fromBonus?.id }),
				ensureRenderer(),
			]);
			const tier = tierOf(opening.tierId);
			const [packArt, cardBack, face] = await Promise.all([
				art.pack(tier),
				art.cardBack(),
				art.face(opening.card.image, opening.card.name),
			]);
			if (fromBonus) wild[fromBonus.id] = 'used';
			else spent += tier.price;
			ripping = { opening, number: nodes.length + 1, parent: fromBonus?.parent };
			view = 'ripping';
			await made.play(
				{ tier, packArt, cardBack, face, card: opening.card, color: accent(tier.id) },
				onRip,
			);
			await new Promise((r) => setTimeout(r, turbo ? 350 : 900));
			for (const b of opening.bonusPacks) wild[b.id] = 'hidden';
			nodes.push(ripping);
			ripping = undefined;
			current = opening.id;
			view = 'result';
			if (opening.bonusPacks.length) {
				discovering = true;
				setTimeout(() => (discovering = false), 1900);
			}
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			if (ripping) {
				// The backend has dealt it: keep the outcome even if the drawing failed.
				for (const b of ripping.opening.bonusPacks) wild[b.id] = 'hidden';
				nodes.push(ripping);
				current = ripping.opening.id;
				ripping = undefined;
				view = 'result';
			} else view = 'ready';
		} finally {
			busy = false;
		}
	};

	const handleWild = (id: string, parent: string) => {
		if (busy) return;
		const status = wild[id];
		if (status === 'hidden') {
			wild[id] = 'revealed';
			current = parent;
			view = 'result';
			return;
		}
		if (status === 'revealed') {
			const node = nodeOf(parent)!;
			const pack = node.opening.bonusPacks.find((b) => b.id === id)!;
			void open(pack.tierId, { id, parent });
		}
	};

	const select = (tierId: string) => {
		if (busy) return;
		selected = tierId;
		view = 'ready';
		current = undefined;
	};

	const pickScenario = (id: Scenario) => {
		if (!mock || busy) return;
		mock.scenario = id;
		scenario = id;
		nodes = [];
		wild = {};
		spent = 0;
		current = undefined;
		view = 'ready';
		selected = tiers[0]?.id ?? '';
	};

	$effect(() => renderer?.setSpeed(turbo ? 2.4 : 1));

	onMount(() => {
		backend
			.tiers()
			.then(async (list) => {
				tiers = list;
				selected = list[0]?.id ?? '';
				for (const t of list) packUrls[t.id] = await art.packUrl(t);
			})
			.catch((e: unknown) => {
				error = `Could not load the packs: ${e instanceof Error ? e.message : String(e)}`;
			});
		const observer = new ResizeObserver(() =>
			renderer?.resize(host.clientWidth, host.clientHeight),
		);
		observer.observe(host);
		return () => {
			observer.disconnect();
			renderer?.destroy();
		};
	});
</script>

<div
	class="shell"
	style="--bg:{theme.colors.background};--panel:{theme.colors.panel};--line:{theme.colors
		.line};--text:{theme.colors.text};--muted:{theme.colors.muted};--wild:{theme.colors
		.wildcard};--wild-rgb:{rgbOf(theme.colors.wildcard)};--positive:{theme.colors.positive}"
>
	<header class="top">
		<div class="brand">
			<div class="brandmark" aria-hidden="true">◆</div>
			<div>
				<strong>{theme.title}</strong>
				<div class="eyebrow">{theme.eyebrow}</div>
			</div>
		</div>
		<div class="top-right">
			<div class="seg" role="group" aria-label="Renderer">
				<button
					aria-pressed={rendererId === '3d'}
					disabled={busy}
					onclick={() => switchRenderer('3d')}>3D</button
				>
				<button
					aria-pressed={rendererId === '2d'}
					disabled={busy}
					onclick={() => switchRenderer('2d')}>2D</button
				>
			</div>
			<button class="quiet" aria-pressed={turbo} onclick={() => (turbo = !turbo)}>⚡ Turbo</button>
			<span class="sim">Demo credits only</span>
		</div>
	</header>

	{#if error && !tiers.length}<p class="error boot">{error}</p>{/if}

	<nav class="tiers" aria-label="Pack tiers">
		{#each tiers as t (t.id)}
			<button
				class="tier"
				style={styleFor(t.id)}
				aria-pressed={selected === t.id && view === 'ready'}
				disabled={busy}
				onclick={() => select(t.id)}
			>
				<div class="tiername">{t.name}</div>
				<div class="price">{money(t.price)}</div>
				<div class="range">{money(t.min)} – <b>{money(t.max)}</b></div>
				{#if packUrls[t.id]}<img class="mini" src={packUrls[t.id]} alt="" />{/if}
			</button>
		{/each}
	</nav>

	<div class="workspace">
		<main class="panel arena" style={arenaTier ? styleFor(arenaTier) : ''}>
			<div class="arena-head">
				<div>
					<div class="eyebrow">
						{#if shown && view !== 'ready'}
							Opening #{shown.number} · {shown.parent ? 'Bonus pack' : 'Selected pack'}
						{:else}
							Opening chamber
						{/if}
					</div>
					<h2>
						{arenaTier
							? `${tierOf(arenaTier)?.name ?? ''} pack · ${money(tierOf(arenaTier)?.price ?? 0)}`
							: ''}
					</h2>
				</div>
				<div class="head-actions">
					{#if view === 'ripping'}
						<button class="quiet" onclick={() => renderer?.skip()}>Skip ⏭</button>
					{/if}
					<div class="step">
						<strong>{view === 'ready' ? '01' : view === 'ripping' ? '02' : '03'}</strong> / {view ===
						'ready'
							? 'SELECT'
							: view === 'ripping'
								? 'RIP'
								: 'REWARDS'}
					</div>
				</div>
			</div>

			<div class="stage">
				<div class="canvas-host" class:live={view === 'ripping'} bind:this={host}></div>

				{#if view === 'ripping'}
					<div class="overlay-top">
						{#if teaseLabel}<span
								class="tease"
								style="color:{rarityTheme(theme, shown?.opening.card.rarity ?? '').color}"
								>{teaseLabel}…</span
							>{/if}
					</div>
					{#if hint}<div class="hint">{hint}</div>{/if}
				{:else if view === 'ready' && selected}
					{@const t = tierOf(selected)}
					<div class="ready">
						<div class="lead">Ready to rip?</div>
						<button
							class="pack-button"
							disabled={busy}
							onclick={() => open(selected)}
							aria-label="{theme.words.rip} {t.name}"
						>
							{#if packUrls[selected]}<img src={packUrls[selected]} alt="" draggable="false" />{/if}
						</button>
						<button class="primary" disabled={busy} onclick={() => open(selected)}>
							{busy ? 'Opening…' : `${theme.words.rip} · ${money(t.price)}`}
						</button>
						<div class="subtitle">{money(t.min)}–{money(t.max)} reward budget per opening</div>
						{#if error}<div class="error">{error}</div>{/if}
					</div>
				{:else if view === 'result' && shown}
					{@const o = shown.opening}
					{@const r = rarityTheme(theme, o.card.rarity)}
					<div class="result">
						<div class="card-col">
							<HoloCard
								image={o.card.image}
								name={o.card.name}
								foil={r.foil}
								color={r.color}
								width={210}
								landing
							/>
							<div class="card-meta">
								<span class="badge" style="--badge:{r.color}">{r.label}</span>
								<strong>{o.card.name}</strong>
								<span class="value">{money(o.card.value)}</span>
							</div>
						</div>
						<div class="reward-col">
							<div class="eyebrow">{theme.words.budget}</div>
							<div class="budget">{money(o.budget)}</div>
							{#if o.bonusPacks.some((b) => wild[b.id] === 'hidden')}
								{@const n = o.bonusPacks.filter((b) => wild[b.id] === 'hidden').length}
								<div class="discovery" class:now={discovering}>
									<span aria-hidden="true">✦</span>
									<div>
										<strong>{n === 1 ? theme.words.wildcardFound : `${n} wildcards found`}</strong>
										<small>Bonus pack inside · flip to reveal the tier</small>
									</div>
								</div>
							{/if}
							{#if o.bonusPacks.length}
								<div class="wilds">
									{#each o.bonusPacks as b, i (b.id)}
										{@const status = wild[b.id]}
										<button
											class="wild"
											class:flipped={status !== 'hidden'}
											class:used={status === 'used'}
											class:pop={discovering}
											style="{styleFor(b.tierId)};animation-delay:{i * 110}ms"
											disabled={busy || status === 'used'}
											onclick={() => handleWild(b.id, o.id)}
										>
											<div class="flip">
												<div class="face front">
													{#if theme.wildcardBack}
														<img src={theme.wildcardBack} alt="" />
													{:else}
														<span class="star">✦</span>
													{/if}
													<span class="label">{theme.words.wildcard}</span>
													<span class="q">?</span>
													<span class="note">Tap to flip</span>
												</div>
												<div class="face back">
													<span class="label">{tierOf(b.tierId).name} {theme.words.bonusPack}</span>
													{#if packUrls[b.tierId]}<img src={packUrls[b.tierId]} alt="" />{/if}
													<span class="q">{money(tierOf(b.tierId).price)}</span>
													<span class="note">{status === 'used' ? 'Opened' : 'Tap to open'}</span>
												</div>
											</div>
										</button>
									{/each}
								</div>
							{:else}
								<p class="subtitle">Your entire reward is a collectible card.</p>
							{/if}
							<div class="equation">
								<span class="token">Card <b>{money(o.card.value)}</b></span>
								{#each o.bonusPacks as b (b.id)}
									<span>+</span><span class="token"
										>Pack <b>{wild[b.id] === 'hidden' ? '?' : money(tierOf(b.tierId).price)}</b
										></span
									>
								{/each}
								<span>=</span><span class="sum">{money(o.budget)}</span>
							</div>
							<div class="actions">
								<button class="primary small" onclick={() => open(selected)} disabled={busy}>
									Rip another · {money(tierOf(selected).price)}
								</button>
								<button class="quiet" onclick={() => select(selected)}>Choose another pack</button>
								{#if shown.parent}
									<button class="quiet" onclick={() => (current = shown.parent)}
										>← Previous pack</button
									>
								{/if}
							</div>
						</div>
					</div>
				{/if}
			</div>
			<div class="arena-foot">
				<span>Card + bonus packs = <b>one reward budget</b> per opening.</span>
				<span
					>{rendererId === '3d' ? 'three.js plugin' : 'Pixi 2D'} · {mock
						? 'mock backend, placeholder cards'
						: 'game server'}</span
				>
			</div>
		</main>

		<aside class="sidebar">
			<section class="panel side">
				<h3>Session inventory</h3>
				<div class="eyebrow">Revealed card value</div>
				<div class="total">{money(cardTotal)}</div>
				<div class="metrics">
					<div class="metric"><span>Pack credits used</span><b>{money(spent)}</b></div>
					<div class="metric">
						<span>Unopened packs</span><b class="pending">{money(pendingValue)}</b>
					</div>
					<div class="metric"><span>Cards collected</span><b>{nodes.length}</b></div>
					<div class="metric"><span>Packs opened</span><b>{nodes.length}</b></div>
				</div>
			</section>
			<section class="panel side">
				<div class="side-title">
					<h3>Pending wildcards</h3>
					<span class="count">{pending.length}</span>
				</div>
				{#each pending as p (p.pack.id)}
					{@const hidden = wild[p.pack.id] === 'hidden'}
					<button
						class="row"
						style={hidden ? `--accent:${theme.colors.wildcard}` : styleFor(p.pack.tierId)}
						disabled={busy}
						onclick={() => handleWild(p.pack.id, p.node.opening.id)}
					>
						<span class="icon">{hidden ? '✧' : '▣'}</span>
						<span>
							<strong
								>{hidden
									? theme.words.wildcard
									: `${money(tierOf(p.pack.tierId).price)} ${tierOf(p.pack.tierId).name} pack`}</strong
							>
							<small>{hidden ? 'Tap to flip' : 'Tap to open'} · from #{p.node.number}</small>
						</span>
						<span class="arrow">›</span>
					</button>
				{:else}
					<p class="empty">Bonus packs appear here when you win them.</p>
				{/each}
			</section>
			<section class="panel side">
				<div class="side-title">
					<h3>Collection</h3>
					<span class="count">{nodes.length}</span>
				</div>
				<div class="history">
					{#each [...nodes].reverse() as n (n.opening.id)}
						{@const r = rarityTheme(theme, n.opening.card.rarity)}
						<button
							class="row"
							aria-current={current === n.opening.id}
							style={styleFor(n.opening.tierId)}
							disabled={busy}
							onclick={() => {
								current = n.opening.id;
								view = 'result';
							}}
						>
							<img class="thumb" src={n.opening.card.image} alt="" style="border-color:{r.color}" />
							<span>
								<strong>#{n.number} · {n.opening.card.name}</strong>
								<small
									>{r.label} · {money(n.opening.card.value)} · {tierOf(n.opening.tierId)
										.name}{n.parent ? ' bonus' : ''}</small
								>
							</span>
							<span class="arrow">›</span>
						</button>
					{:else}
						<p class="empty">Your cards will be listed here.</p>
					{/each}
				</div>
			</section>
		</aside>
	</div>

	{#if mock}
		<section class="panel demo">
			<div>
				<h3>Demo scenarios</h3>
				<p>Mock backend: scripted outcomes or the sample odds.</p>
			</div>
			<div class="demo-actions">
				{#each SCENARIOS as s (s.id)}
					<button
						class="scenario"
						class:active={scenario === s.id}
						disabled={busy}
						onclick={() => pickScenario(s.id)}
					>
						{s.title}<small>{s.sub}</small>
					</button>
				{/each}
			</div>
		</section>
	{/if}
</div>

<style>
	:global(body) {
		margin: 0;
		background: #0b0d16;
	}
	.shell {
		--accent: #69d7cc;
		--rgb: 105, 215, 204;
		min-height: 100vh;
		color: var(--text);
		background: radial-gradient(ellipse at 48% -15%, #292344 0, transparent 45%), var(--bg);
		font:
			14px/1.5 system-ui,
			-apple-system,
			'Segoe UI',
			sans-serif;
		max-width: 1390px;
		margin: auto;
		padding: 22px 30px 36px;
		box-sizing: border-box;
	}
	.shell :global(*) {
		box-sizing: border-box;
	}
	button {
		font: inherit;
		color: inherit;
		cursor: pointer;
	}
	button:disabled {
		cursor: default;
		opacity: 0.55;
	}
	button:hover:not(:disabled) {
		filter: brightness(1.12);
	}
	h2,
	h3,
	p {
		margin: 0;
	}
	h2 {
		font-size: 18px;
		letter-spacing: -0.4px;
	}
	h3 {
		font-size: 15px;
	}
	.eyebrow {
		font-size: 10px;
		font-weight: 800;
		letter-spacing: 1.6px;
		color: var(--muted);
		text-transform: uppercase;
	}
	.top {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 14px;
		margin-bottom: 22px;
		flex-wrap: wrap;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.brandmark {
		width: 42px;
		height: 42px;
		border-radius: 13px;
		background: linear-gradient(135deg, #c7b7ff, #7862e1);
		color: #17132b;
		display: grid;
		place-items: center;
		font-size: 20px;
	}
	.brand strong {
		font-size: 20px;
		letter-spacing: -0.6px;
	}
	.top-right {
		display: flex;
		gap: 10px;
		align-items: center;
	}
	.sim {
		font-size: 11px;
		color: #c4c7d7;
		border: 1px solid var(--line);
		border-radius: 999px;
		padding: 7px 12px;
	}
	.quiet {
		background: transparent;
		border: 1px solid var(--line);
		border-radius: 9px;
		padding: 7px 12px;
		color: var(--muted);
	}
	.quiet[aria-pressed='true'] {
		color: #ffe28a;
		border-color: #ffe28a88;
	}
	.seg {
		display: flex;
		border: 1px solid var(--line);
		border-radius: 9px;
		overflow: hidden;
	}
	.seg button {
		border: 0;
		background: transparent;
		color: var(--muted);
		padding: 7px 12px;
		font-weight: 700;
	}
	.seg button[aria-pressed='true'] {
		background: #e2d9ff;
		color: #211a38;
	}
	.tiers {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: 10px;
		margin-bottom: 18px;
	}
	.tier {
		position: relative;
		text-align: left;
		border: 1px solid var(--line);
		border-radius: 13px;
		background: linear-gradient(130deg, rgba(var(--rgb), 0.08), #151927 65%);
		padding: 13px 15px;
		overflow: hidden;
		min-height: 108px;
	}
	.tier[aria-pressed='true'] {
		border-color: var(--accent);
		box-shadow:
			inset 0 0 22px rgba(var(--rgb), 0.1),
			0 0 0 1px rgba(var(--rgb), 0.3);
	}
	.tiername {
		color: var(--accent);
		font-weight: 800;
		font-size: 10px;
		letter-spacing: 1.4px;
		text-transform: uppercase;
	}
	.tier .price {
		font-size: 27px;
		font-weight: 750;
		letter-spacing: -1px;
		line-height: 1.2;
		margin: 4px 0;
	}
	.range {
		color: var(--muted);
		font-size: 11px;
		position: relative;
		z-index: 1;
	}
	.range b {
		color: #e6e9f4;
	}
	.tier .mini {
		position: absolute;
		right: 12px;
		bottom: 10px;
		width: 42px;
		transform: rotate(12deg);
		border-radius: 3px;
		opacity: 0.85;
	}
	.workspace {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 320px;
		gap: 16px;
		align-items: start;
	}
	.panel {
		background: var(--panel);
		border: 1px solid var(--line);
		border-radius: 18px;
		overflow: hidden;
	}
	.arena {
		display: flex;
		flex-direction: column;
		background:
			radial-gradient(ellipse at 50% 47%, rgba(var(--rgb), 0.1), transparent 58%),
			linear-gradient(150deg, #161a2a, #10131f 80%);
	}
	.arena-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 18px 22px;
		gap: 12px;
	}
	.head-actions {
		display: flex;
		gap: 12px;
		align-items: center;
	}
	.step {
		color: var(--muted);
		font-size: 11px;
		font-weight: 650;
		letter-spacing: 1px;
	}
	.step strong {
		color: var(--accent);
	}
	.stage {
		position: relative;
		height: 560px;
	}
	.canvas-host {
		position: absolute;
		inset: 0;
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.3s;
	}
	.canvas-host.live {
		opacity: 1;
		pointer-events: auto;
	}
	.overlay-top {
		position: absolute;
		top: 12px;
		left: 0;
		right: 0;
		text-align: center;
		pointer-events: none;
	}
	.tease {
		font-weight: 900;
		letter-spacing: 3px;
		text-transform: uppercase;
		font-size: 18px;
		text-shadow: 0 0 14px currentColor;
	}
	.hint {
		position: absolute;
		bottom: 18px;
		left: 50%;
		transform: translateX(-50%);
		pointer-events: none;
		font-size: 13px;
		letter-spacing: 2px;
		text-transform: uppercase;
		color: #eef;
		background: #0008;
		padding: 6px 14px;
		border-radius: 999px;
		animation: pulse 1.6s ease-in-out infinite;
	}
	@keyframes pulse {
		50% {
			opacity: 0.55;
		}
	}
	.ready {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 16px;
		text-align: center;
	}
	.lead {
		font-size: 21px;
		font-weight: 750;
	}
	.pack-button {
		border: 0;
		background: none;
		padding: 0;
	}
	.pack-button img {
		width: 190px;
		border-radius: 8px;
		box-shadow:
			0 15px 40px #0008,
			0 0 40px rgba(var(--rgb), 0.25);
		transition: transform 0.2s;
		animation: bob 3s ease-in-out infinite;
	}
	.pack-button:hover img {
		transform: translateY(-5px) rotate(-1.5deg);
	}
	@keyframes bob {
		50% {
			translate: 0 -6px;
		}
	}
	.primary {
		background: #e2d9ff;
		color: #211a38;
		border: 0;
		border-radius: 10px;
		padding: 11px 22px;
		font-weight: 800;
	}
	.primary.small {
		padding: 8px 14px;
		font-size: 12px;
	}
	.subtitle {
		color: var(--muted);
		font-size: 12px;
	}
	.error {
		color: #ff9db7;
		font-size: 12px;
	}
	.error.boot {
		font-size: 14px;
		margin: 0 0 14px;
	}
	.result {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 34px;
		padding: 10px 26px 20px;
	}
	.card-col {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
	}
	.card-meta {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
	}
	.badge {
		font-size: 10px;
		font-weight: 900;
		letter-spacing: 1.6px;
		text-transform: uppercase;
		color: var(--badge);
		border: 1px solid var(--badge);
		border-radius: 999px;
		padding: 1px 9px;
	}
	.value {
		font-size: 24px;
		font-weight: 850;
		color: var(--positive);
	}
	.reward-col {
		display: flex;
		flex-direction: column;
		gap: 12px;
		max-width: 440px;
		align-items: flex-start;
	}
	.budget {
		font-size: 34px;
		font-weight: 850;
		letter-spacing: -1px;
		line-height: 1.1;
	}
	.discovery {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 9px 16px;
		border: 1px solid rgba(var(--wild-rgb), 0.6);
		border-radius: 12px;
		background: linear-gradient(110deg, #2c214a, #3a2854 50%, #2c214a);
		box-shadow: 0 0 24px rgba(var(--wild-rgb), 0.18);
	}
	.discovery > span {
		font-size: 26px;
		color: #e5d1ff;
	}
	.discovery strong {
		display: block;
		color: #f5eaff;
		letter-spacing: 1.8px;
		text-transform: uppercase;
	}
	.discovery small {
		color: #d4c3ed;
		font-size: 11px;
	}
	.discovery.now {
		animation: banner 1.4s cubic-bezier(0.15, 0.7, 0.2, 1) both;
	}
	@keyframes banner {
		0% {
			opacity: 0;
			transform: translateY(8px) scale(0.93);
		}
		25% {
			opacity: 1;
			transform: scale(1.03);
			box-shadow: 0 0 34px rgba(var(--wild-rgb), 0.5);
		}
	}
	.wilds {
		display: flex;
		gap: 12px;
		flex-wrap: wrap;
	}
	.wild {
		width: 118px;
		height: 168px;
		border: 0;
		padding: 0;
		background: none;
		perspective: 700px;
	}
	.wild.pop {
		animation: pop 1.3s cubic-bezier(0.16, 0.8, 0.25, 1) both;
	}
	@keyframes pop {
		0% {
			opacity: 0;
			transform: translateY(18px) scale(0.8) rotateY(-55deg);
		}
		25% {
			opacity: 1;
			transform: translateY(-8px) scale(1.07);
			filter: drop-shadow(0 0 18px rgba(var(--wild-rgb), 0.9));
		}
	}
	.flip {
		position: relative;
		width: 100%;
		height: 100%;
		transform-style: preserve-3d;
		transition: transform 0.6s cubic-bezier(0.3, 1.4, 0.5, 1);
	}
	.wild.flipped .flip {
		transform: rotateY(180deg);
	}
	.face {
		position: absolute;
		inset: 0;
		backface-visibility: hidden;
		border-radius: 12px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4px;
		padding: 8px;
		overflow: hidden;
	}
	.face.front {
		background:
			radial-gradient(ellipse at 50% 30%, rgba(var(--wild-rgb), 0.45), transparent 75%),
			linear-gradient(135deg, #2c2549, #15172c);
		border: 1px solid var(--wild);
		box-shadow: 0 0 20px rgba(var(--wild-rgb), 0.3);
	}
	.face.front img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.face.back {
		transform: rotateY(180deg);
		background: radial-gradient(ellipse at center, rgba(var(--rgb), 0.3), transparent 80%), #171d2d;
		border: 1px solid var(--accent);
		box-shadow: 0 0 22px rgba(var(--rgb), 0.3);
	}
	.face.back img {
		width: 56px;
		border-radius: 3px;
	}
	.star {
		font-size: 46px;
		color: #d9c8ff;
		text-shadow: 0 0 16px var(--wild);
		animation: twinkle 2s ease-in-out infinite;
	}
	@keyframes twinkle {
		50% {
			transform: scale(1.12) rotate(12deg);
		}
	}
	.label {
		font-size: 9px;
		font-weight: 800;
		letter-spacing: 1.3px;
		text-transform: uppercase;
		color: #e0d1ff;
		text-align: center;
		position: relative;
	}
	.q {
		font-size: 22px;
		font-weight: 850;
		position: relative;
	}
	.note {
		font-size: 10px;
		color: var(--muted);
		position: relative;
	}
	.wild.used {
		opacity: 0.5;
	}
	.equation {
		display: flex;
		gap: 7px;
		align-items: center;
		flex-wrap: wrap;
		font-size: 12px;
		color: var(--muted);
	}
	.token {
		border: 1px solid #ffffff16;
		background: #ffffff07;
		border-radius: 6px;
		padding: 4px 8px;
	}
	.token b {
		color: #fff;
	}
	.sum {
		color: var(--positive);
		font-weight: 800;
	}
	.actions {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
	.arena-foot {
		border-top: 1px solid #ffffff0b;
		display: flex;
		justify-content: space-between;
		padding: 12px 22px;
		color: var(--muted);
		font-size: 11px;
	}
	.arena-foot b {
		color: #e8eaf5;
	}
	.sidebar {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.side {
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 7px;
	}
	.side-title {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 4px;
	}
	.count {
		font-size: 11px;
		color: var(--muted);
	}
	.total {
		font-size: 34px;
		font-weight: 800;
		color: var(--positive);
		letter-spacing: -1.4px;
		line-height: 1.05;
	}
	.metrics {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
		margin-top: 6px;
	}
	.metric {
		border: 1px solid #ffffff0b;
		border-radius: 9px;
		padding: 9px;
		background: #ffffff03;
	}
	.metric span {
		display: block;
		color: var(--muted);
		font-size: 10px;
	}
	.metric b {
		font-size: 17px;
	}
	.metric b.pending {
		color: var(--wild);
	}
	.row {
		width: 100%;
		display: flex;
		align-items: center;
		text-align: left;
		gap: 10px;
		padding: 7px;
		background: #ffffff03;
		border: 1px solid #ffffff0d;
		border-radius: 9px;
	}
	.row[aria-current='true'] {
		border-color: rgba(var(--rgb), 0.6);
		background: rgba(var(--rgb), 0.06);
	}
	.row strong {
		display: block;
		font-size: 12px;
	}
	.row small {
		display: block;
		color: var(--muted);
		font-size: 10px;
	}
	.row .icon {
		width: 32px;
		height: 40px;
		border-radius: 5px;
		display: grid;
		place-items: center;
		color: var(--accent);
		border: 1px solid var(--accent);
		font-size: 18px;
		flex: none;
	}
	.thumb {
		width: 30px;
		height: 42px;
		border-radius: 3px;
		object-fit: cover;
		border: 1px solid;
		flex: none;
	}
	.arrow {
		margin-left: auto;
		color: var(--accent);
	}
	.history {
		display: flex;
		flex-direction: column;
		gap: 6px;
		max-height: 260px;
		overflow: auto;
	}
	.empty {
		color: var(--muted);
		font-size: 12px;
	}
	.demo {
		margin-top: 16px;
		padding: 15px 18px;
		display: flex;
		gap: 18px;
		align-items: center;
		flex-wrap: wrap;
	}
	.demo p {
		color: var(--muted);
		font-size: 11px;
	}
	.demo-actions {
		display: flex;
		gap: 7px;
		flex-wrap: wrap;
	}
	.scenario {
		border: 1px solid var(--line);
		background: #ffffff04;
		padding: 7px 11px;
		border-radius: 8px;
		font-size: 12px;
		text-align: left;
	}
	.scenario small {
		display: block;
		font-size: 10px;
		color: var(--muted);
	}
	.scenario.active {
		border-color: var(--wild);
		background: rgba(var(--wild-rgb), 0.08);
	}
	@media (max-width: 950px) {
		.workspace {
			grid-template-columns: 1fr;
		}
		.result {
			flex-direction: column;
			gap: 14px;
			position: static;
			padding: 10px 14px 20px;
		}
		.stage {
			height: auto;
			min-height: 520px;
		}
	}
	@media (max-width: 700px) {
		.shell {
			padding: 14px;
		}
		.tiers {
			gap: 5px;
		}
		.tier {
			padding: 8px 6px;
			min-height: 78px;
		}
		.tier .price {
			font-size: 18px;
		}
		.tier .mini,
		.sim {
			display: none;
		}
	}
</style>
