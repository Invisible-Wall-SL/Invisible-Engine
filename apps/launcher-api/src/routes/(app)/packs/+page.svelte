<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import {
		PACK_CARD_BEATS,
		PACK_COLOR_KEYS,
		PACK_LIMITS,
		PACK_ORDERS,
		PACK_PRESETS,
		PACK_PRESET_IDS,
		PACK_REVEAL_FIELDS,
		PACK_WORD_KEYS,
		packCardBeats,
		packDraft,
		resolveFamily,
		resolvePack,
		validateGameConfigDoc,
		type GameConfigDoc,
		type GameConfigIssue,
		type PackBeat,
		type PackPresetId,
		type PackReveal,
		type PackRevealField,
	} from 'game-config';
	import {
		DEMO_FACES,
		MockPackRipBackend,
		OpeningPreview,
		PackGame,
		openingTimeline,
		themeOf,
	} from 'engine-pack';
	import { askConfirm } from '$lib/dialogs.svelte';
	import { LeaseState } from '$lib/leaseState.svelte';
	import PresenceBanner from '$lib/PresenceBanner.svelte';
	import { SaveState } from '$lib/saveState.svelte';
	import ToolTopBar from '$lib/ToolTopBar.svelte';
	import IconButton from '$lib/ui/IconButton.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import SectionCard from '$lib/ui/SectionCard.svelte';
	import { guardUnsavedWork } from '$lib/unsavedGuard';
	import {
		resetRevealBeat,
		setPackColor,
		setPackText,
		setPackWord,
		setRevealOrder,
		setRevealPreset,
		setRevealValue,
	} from '../config/packDoc';
	import PackTables from '../config/PackTables.svelte';
	import { adoptSaved, bodyFor, openDoc } from '../config/pageDoc';
	import {
		BEAT_COLORS,
		BEAT_HELP,
		BEAT_LABELS,
		COLOR_LABELS,
		FIELD_LABELS,
		OPTION_LABELS,
		WORD_LABELS,
	} from './beats';
	import OpeningTimeline from './OpeningTimeline.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	/** The whole game config, as `/config` holds it (the pack block lives in it), PUT back whole
	 *  through the same endpoint under the same lease. */
	const initial = openDoc((data.doc ?? data.templateDefault ?? {}) as GameConfigDoc);
	let doc = $state<GameConfigDoc>(JSON.parse(JSON.stringify(initial)) as GameConfigDoc);
	let baseline = $state(JSON.stringify(initial));
	const dirty = $derived(JSON.stringify($state.snapshot(doc)) !== baseline);
	const snapshot = $derived($state.snapshot(doc) as GameConfigDoc);
	let savedAt = $state<string | null>(null);

	const isPack = $derived(resolveFamily(snapshot) === 'pack');
	const issues = $derived(validateGameConfigDoc(snapshot));
	const errors = $derived(issues.filter((i) => i.severity === 'error'));
	const packIssues = $derived(issues.filter((i) => i.path.startsWith('pack')));
	const otherErrors = $derived(errors.filter((i) => !i.path.startsWith('pack')));
	const draft = $derived(packDraft(snapshot.pack));
	const pack = $derived(resolvePack(snapshot.pack));

	const lease = new LeaseState({
		toolId: 'gameConfig',
		clientKey: data.clientKey,
		projectKey: data.projectKey,
		docKey: 'gameConfig',
		enabled: data.projectKey.length > 0,
	});
	const readOnly = $derived(lease.readOnly || !isPack);

	const saveState = new SaveState({
		initialEtag: data.etag,
		conflictMessage: 'Someone else saved this game config while you were editing.',
		blockWhen: () => lease.readOnly,
		save: async ({ baseEtag, force }) => {
			const res = await fetch(`/api/game-config?project=${encodeURIComponent(data.projectKey)}`, {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					doc: bodyFor($state.snapshot(doc) as GameConfigDoc),
					baseEtag,
					force,
				}),
			});
			if (res.status === 409) {
				const c = (await res.json()) as { message?: string };
				return { ok: false, reason: 'conflict', message: c.message };
			}
			if (res.status === 400) {
				const c = (await res.json()) as { issues?: GameConfigIssue[] };
				const n = c.issues?.length ?? 0;
				return {
					ok: false,
					reason: 'error',
					message: n
						? `Can't save: ${n} blocking ${n === 1 ? 'issue' : 'issues'}.`
						: "This config can't be saved.",
				};
			}
			if (!res.ok) {
				return { ok: false, reason: 'error', message: (await res.text()) || `HTTP ${res.status}` };
			}
			const saved = (await res.json()) as { doc: GameConfigDoc; etag: string | null };
			doc = adoptSaved(saved.doc);
			baseline = JSON.stringify($state.snapshot(doc));
			savedAt = new Date().toLocaleTimeString();
			return { ok: true, etag: saved.etag };
		},
	});
	const save = (force = false) => void saveState.save({ force });

	onMount(() => {
		void lease.start();
		const onUnload = () => lease.release();
		window.addEventListener('pagehide', onUnload);
		return () => {
			window.removeEventListener('pagehide', onUnload);
			lease.release();
		};
	});

	guardUnsavedWork(() =>
		dirty
			? {
					title: 'The pack game has unsaved changes',
					message: 'Leaving this page discards them.',
					confirmLabel: 'Leave anyway',
					danger: true,
				}
			: null,
	);

	/* ── the opening on show ── */

	type View = 'opening' | 'play';
	let view = $state<View>('opening');
	let phone = $state(false);
	let tierId = $state('');
	const tier = $derived(pack.tiers.find((t) => t.id === tierId) ?? pack.tiers[0]);
	/** The rarities of the cards on show, by id; a choice for this visit, never saved. */
	let chosen = $state<string[] | null>(null);
	let won = $state(1);
	const rankOf = (id: string) =>
		Math.max(
			0,
			pack.rarities.findIndex((r) => r.id === id),
		);
	/** One of each rarity from the lowest up, the lowest repeated when there are more cards. */
	const typical = $derived.by(() => {
		const { cards } = tier;
		const spare = Math.max(0, cards - pack.rarities.length);
		return Array.from({ length: cards }, (_unused, i) => pack.rarities[Math.max(0, i - spare)].id);
	});
	const dealt = $derived(chosen ?? typical);
	const shownRanks = $derived.by(() => {
		const ranks = dealt.map(rankOf);
		return pack.reveal.order === 'bestLast' ? ranks.sort((a, b) => a - b) : ranks;
	});
	const shownCards = $derived(
		shownRanks.map((rank, i) => ({
			image: DEMO_FACES[i % DEMO_FACES.length].image,
			rarity: pack.rarities[rank].id,
		})),
	);
	const spans = $derived(
		openingTimeline(
			pack.reveal,
			pack.rarities.map((r) => r.id),
			shownRanks,
		),
	);
	/** A little longer than the last beat, so the won packs are seen to come out. */
	const length = $derived((spans[spans.length - 1]?.end ?? 0) + 1.2);
	let time = $state(0);
	let playing = $state(false);

	function togglePlay(): void {
		if (!playing && time >= length - 0.05) time = 0;
		playing = !playing;
	}
	function seek(to: number): void {
		playing = false;
		time = to;
	}
	function setCount(value: string): void {
		const count = Math.min(PACK_LIMITS.cards, Math.max(1, Math.round(Number(value)) || 1));
		chosen = Array.from({ length: count }, (_unused, i) => dealt[i] ?? pack.rarities[0].id);
	}
	function setCard(index: number, rarity: string): void {
		chosen = dealt.map((r, i) => (i === index ? rarity : r));
	}

	/** The real game on its demo backend, rebuilt when what it draws has settled. */
	let game = $state.raw({ key: 0, pack: resolvePack(initial.pack) });
	$effect(() => {
		if (view !== 'play') return;
		const next = pack;
		const wait = setTimeout(() => {
			if (JSON.stringify(next) !== JSON.stringify(game.pack))
				game = { key: game.key + 1, pack: next };
		}, 500);
		return () => clearTimeout(wait);
	});
	const demo = $derived(new MockPackRipBackend({ pack: game.pack, faces: DEMO_FACES }));

	/* ── the beat being edited ── */

	let beat = $state<PackBeat>('cardIn');
	/** '' = every card; else the rarity whose own values are edited. */
	let scopeId = $state('');
	const perCard = $derived(PACK_CARD_BEATS.some((b) => b === beat));
	const scope = $derived(perCard && pack.rarities.some((r) => r.id === scopeId) ? scopeId : '');
	const values = $derived(
		(scope
			? packCardBeats(pack.reveal, scope)[beat as (typeof PACK_CARD_BEATS)[number]]
			: pack.reveal[beat]) as Record<string, string | number | boolean>,
	);
	const fields = $derived(Object.entries(PACK_REVEAL_FIELDS[beat]) as [string, PackRevealField][]);
	const own = $derived(
		(scope
			? draft.reveal.rarities?.[scope]?.[beat as (typeof PACK_CARD_BEATS)[number]]
			: draft.reveal[beat]) as Record<string, unknown> | undefined,
	);
	/** Values that do nothing as the beat is set, so the form does not offer them. */
	const idle = (field: string): boolean =>
		(beat === 'cardIn' &&
			values.by === 'rise' &&
			(field === 'from' || field === 'arc' || field === 'spin')) ||
		(beat === 'ladder' && field !== 'on' && values.on === false) ||
		(beat === 'flip' && field === 'delay' && values.by !== 'auto') ||
		(beat === 'hold' && field === 'seconds' && values.by !== 'auto');

	const set = (field: string, value: string | number | boolean) =>
		setRevealValue(doc, beat, field, value, scope || undefined);
	const setNumber = (field: string, value: string) => {
		const number = Number(value);
		if (value.trim() !== '' && Number.isFinite(number)) set(field, number);
	};

	function selectBeat(next: PackBeat, card?: number): void {
		beat = next;
		const span = spans.find((s) => s.beat === next && s.card === card);
		if (span && !playing) time = span.start + 0.001;
		if (card !== undefined && scopeId) scopeId = shownCards[card].rarity;
	}

	const changed = $derived(
		Object.keys(draft.reveal).some((key) => key !== 'preset' && key !== 'order'),
	);
	async function choosePreset(select: HTMLSelectElement): Promise<void> {
		const preset = select.value as PackPresetId;
		if (
			changed &&
			!(await askConfirm({
				title: `Start again from "${PACK_PRESETS[preset].label}"?`,
				message: 'The changes made to this opening go. Nothing is saved until you press Save.',
				confirmLabel: 'Start again',
			}))
		) {
			select.value = pack.reveal.preset;
			return;
		}
		setRevealPreset(doc, preset);
	}
</script>

<svelte:head><title>Invisible Pack Lab</title></svelte:head>

<div class="page">
	<ToolTopBar
		current="packs"
		tools={data.tools}
		clientKey={data.clientKey}
		projectKey={data.projectKey}
	>
		{#snippet meta()}
			{#if lease.readOnly}
				<PresenceBanner {lease} />
			{:else}
				{#if errors.length}<span class="pill err"
						>{errors.length} error{errors.length === 1 ? '' : 's'}</span
					>{/if}
				{#if saveState.status === 'error'}<span class="err">{saveState.message}</span>{/if}
				{#if dirty}<span class="pill dirty">Unsaved</span>{:else if savedAt}<span class="pill"
						>Saved {savedAt}</span
					>{/if}
			{/if}
			<button
				class="save"
				onclick={() => save()}
				disabled={readOnly || saveState.busy || !dirty || errors.length > 0}
			>
				{saveState.busy ? 'Saving…' : 'Save'}
			</button>
		{/snippet}
	</ToolTopBar>

	<div class="body">
		{#if saveState.status === 'conflict'}
			<div class="conflict">
				<p>{saveState.message}</p>
				<p class="sub">
					Your edits are still on this page. Reload to take their version (your unsaved edits go),
					or overwrite with yours.
				</p>
				<button onclick={() => location.reload()}>Reload theirs</button>
				<button class="danger" onclick={() => save(true)}>Overwrite with mine</button>
			</div>
		{/if}
		{#if !isPack}
			<p class="warn">
				This project's Game Config is not a pack game's, so there is no pack to edit. Create a pack
				project in <a class="tip-link" href={resolve('/game-maker')}>Invisible Game Maker</a>.
			</p>
		{:else}
			{#if otherErrors.length}
				<p class="warn">
					{otherErrors.length} error{otherErrors.length === 1 ? '' : 's'} elsewhere in this config stop{otherErrors.length ===
					1
						? 's'
						: ''} it from saving: open
					<a class="tip-link" href={resolve('/config')}>Invisible Game Config</a>.
				</p>
			{/if}
			<div class="split">
				<main>
					<div class="tabs">
						<button type="button" class:on={view === 'opening'} onclick={() => (view = 'opening')}
							>Opening</button
						>
						<button type="button" class:on={view === 'play'} onclick={() => (view = 'play')}
							>Play the game</button
						>
						<label class="check"><input type="checkbox" bind:checked={phone} /> Phone shape</label>
						<InfoTip label="About Pack Lab" alignEnd>
							Everything here is part of the game config of <b
								>{data.projectName ?? data.projectKey}</b
							>, so <a class="tip-link" href={resolve('/config')}>Invisible Game Config</a> and this tool
							share one edit lease and one History. The pack on show is drawn by the game's own code.
							The cards are placeholders: the game server owns the real ones, and how many a pack holds.
						</InfoTip>
					</div>
					<div class="screen" class:phone>
						{#if view === 'opening'}
							<OpeningPreview
								{pack}
								tierId={tier.id}
								cards={shownCards}
								{won}
								{length}
								bind:time
								bind:playing
							/>
						{:else}
							{#key game.key}
								<PackGame backend={demo} theme={themeOf(game.pack)} mock={demo} />
							{/key}
						{/if}
					</div>
					{#if view === 'opening'}
						<div class="transport">
							<IconButton
								icon={playing ? 'pause' : 'play'}
								label={playing ? 'Pause' : 'Play'}
								onclick={togglePlay}
							/>
							<IconButton
								icon="replay"
								label="Play from the start"
								onclick={() => {
									time = 0;
									playing = true;
								}}
							/>
							<span class="time">{time.toFixed(1)} / {length.toFixed(1)} s</span>
							<label
								>Pack
								<select value={tier.id} onchange={(e) => (tierId = e.currentTarget.value)}>
									{#each pack.tiers as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
								</select></label
							>
							<label
								>Cards
								<input
									type="number"
									min="1"
									max={PACK_LIMITS.cards}
									value={dealt.length}
									onchange={(e) => setCount(e.currentTarget.value)}
								/></label
							>
							<label
								>Won packs
								<input type="number" min="0" max="3" bind:value={won} /></label
							>
							{#if chosen}<button type="button" onclick={() => (chosen = null)}>Typical pack</button
								>{/if}
						</div>
						<div class="dealt">
							{#each dealt as rarity, i (i)}
								<select
									value={rarity}
									aria-label="Rarity of card {i + 1}"
									style:border-color={pack.rarities[rankOf(rarity)].color}
									onchange={(e) => setCard(i, e.currentTarget.value)}
								>
									{#each pack.rarities as r (r.id)}<option value={r.id}>{r.label}</option>{/each}
								</select>
							{/each}
						</div>
						<OpeningTimeline
							{spans}
							{length}
							{time}
							cards={shownRanks.map((rank) => pack.rarities[rank])}
							selected={beat}
							{scope}
							onseek={seek}
							onselect={selectBeat}
						/>
					{/if}
				</main>

				<aside>
					<SectionCard scope="packs" id="opening" title="Opening">
						{#snippet info()}
							<p>
								How a pack opens. Start from a preset, then click a beat on the timeline and change
								it. A value you never touch follows the preset. Waiting for a tap is drawn on the
								timeline as if nobody tapped.
							</p>
						{/snippet}
						<fieldset disabled={readOnly}>
							<div class="row">
								<label
									>Preset
									<select
										value={pack.reveal.preset}
										onchange={(e) => void choosePreset(e.currentTarget)}
									>
										{#each PACK_PRESET_IDS as id (id)}<option value={id}
												>{PACK_PRESETS[id].label}</option
											>{/each}
									</select></label
								>
								<label
									>Card order
									<select
										value={pack.reveal.order}
										onchange={(e) =>
											setRevealOrder(doc, e.currentTarget.value as PackReveal['order'])}
									>
										{#each PACK_ORDERS as o (o)}<option value={o}>{OPTION_LABELS[o]}</option>{/each}
									</select></label
								>
							</div>
							<div class="beats">
								{#each Object.keys(PACK_REVEAL_FIELDS) as PackBeat[] as b (b)}
									<button
										type="button"
										class:on={beat === b}
										style:--beat={BEAT_COLORS[b]}
										onclick={() =>
											selectBeat(b, PACK_CARD_BEATS.some((p) => p === b) ? 0 : undefined)}
										>{BEAT_LABELS[b]}</button
									>
								{/each}
							</div>
							<div class="beat-head">
								<strong>{BEAT_LABELS[beat]}</strong>
								<InfoTip>{BEAT_HELP[beat]}</InfoTip>
								{#if perCard}
									<select
										aria-label="Which cards"
										value={scope}
										onchange={(e) => (scopeId = e.currentTarget.value)}
									>
										<option value="">Every card</option>
										{#each pack.rarities as r (r.id)}<option value={r.id}>Only {r.label}</option
											>{/each}
									</select>
								{/if}
								<IconButton
									icon="reset"
									label={scope ? 'Same as every card' : 'Back to the preset'}
									disabled={!own}
									onclick={() => resetRevealBeat(doc, beat, scope || undefined)}
								/>
							</div>
							{#if shownCards.length === 1 && (beat === 'cardOut' || beat === 'summary')}
								<p class="hint">A pack of one card has no such beat.</p>
							{/if}
							<div class="values">
								{#each fields as [name, field] (`${beat}.${name}`)}
									{#if !idle(name)}
										<label class:own={own?.[name] !== undefined}>
											<span>{FIELD_LABELS[name]}</span>
											{#if field.kind === 'flag'}
												<input
													type="checkbox"
													checked={values[name] === true}
													onchange={(e) => set(name, e.currentTarget.checked)}
												/>
											{:else if field.kind === 'choice'}
												<select
													value={values[name]}
													onchange={(e) => set(name, e.currentTarget.value)}
												>
													{#each field.options as o (o)}<option value={o}>{OPTION_LABELS[o]}</option
														>{/each}
												</select>
											{:else}
												<input
													type="range"
													min={field.min}
													max={field.max > 3 && field.max <= 10 ? 3 : field.max}
													step={field.max > 10 ? 1 : 0.05}
													value={values[name]}
													aria-label={FIELD_LABELS[name]}
													oninput={(e) => setNumber(name, e.currentTarget.value)}
												/>
												<input
													type="number"
													min={field.min}
													max={field.max}
													step={field.max > 10 ? 1 : 0.05}
													value={values[name]}
													aria-label="{FIELD_LABELS[name]}, exact"
													onchange={(e) => setNumber(name, e.currentTarget.value)}
												/>
											{/if}
										</label>
									{/if}
								{/each}
							</div>
						</fieldset>
					</SectionCard>

					<SectionCard scope="packs" id="shelf" title="Shelf and rarities">
						{#snippet info()}
							<p>
								The <strong>shelf</strong> is the price tiers of pack on offer, cheapest first; a
								won pack is always of a dearer tier, so every tier needs its own price. The
								<strong>rarity ladder</strong> runs from the lowest to the highest. <em>Cards</em> is
								demo play only: the game server decides how many a pack holds.
							</p>
						{/snippet}
						<fieldset class="scroll" disabled={readOnly}><PackTables bind:doc /></fieldset>
					</SectionCard>

					<SectionCard scope="packs" id="page" title="Page colours">
						{#snippet info()}<p>The colours of the page around the packs.</p>{/snippet}
						<fieldset class="colors" disabled={readOnly}>
							{#each PACK_COLOR_KEYS as key (key)}
								<label
									><input
										type="color"
										value={pack.colors[key]}
										onchange={(e) => setPackColor(doc, key, e.currentTarget.value)}
									/>
									{COLOR_LABELS[key]}</label
								>
							{/each}
						</fieldset>
					</SectionCard>

					<SectionCard scope="packs" id="words" title="Words">
						{#snippet info()}
							<p>
								The page's title and the words on its buttons and hints, in the game's language.
							</p>
						{/snippet}
						<fieldset class="words" disabled={readOnly}>
							{#each [['title', 'Title'], ['eyebrow', 'Under the title']] as const as [key, label] (key)}
								<label
									>{label}<input
										value={pack[key]}
										maxlength={key === 'title' ? PACK_LIMITS.text : 160}
										onchange={(e) => setPackText(doc, key, e.currentTarget.value)}
									/></label
								>
							{/each}
							{#each PACK_WORD_KEYS as key (key)}
								<label
									>{WORD_LABELS[key]}<input
										value={pack.words[key]}
										maxlength={PACK_LIMITS.text}
										onchange={(e) => setPackWord(doc, key, e.currentTarget.value)}
									/></label
								>
							{/each}
						</fieldset>
					</SectionCard>

					{#if packIssues.length}
						<ul class="issues">
							{#each packIssues as issue (issue.path + issue.message)}
								<li class:err={issue.severity === 'error'}>
									<code>{issue.path}</code>
									{issue.message}
								</li>
							{/each}
						</ul>
					{/if}
				</aside>
			</div>
		{/if}
	</div>
</div>

<style>
	.page {
		display: flex;
		flex-direction: column;
		height: 100vh;
		background: #0b0b0f;
		color: #e8e8ee;
	}
	.body {
		flex: 1;
		overflow: auto;
		padding: 16px 20px;
		max-width: 1760px;
		width: 100%;
		margin: 0 auto;
		box-sizing: border-box;
	}
	.tip-link {
		color: #7ee0c0;
	}
	.body :global(.warn) {
		margin: 0 0 16px;
		padding: 10px 14px;
		border: 1px solid #5a4520;
		border-radius: 8px;
		background: #1e1810;
		color: #d3b483;
		font-size: 12px;
		line-height: 1.6;
	}
	.conflict {
		margin: 0 0 16px;
		padding: 12px 14px;
		border: 1px solid #6a2727;
		border-radius: 8px;
		background: #1e1010;
		font-size: 13px;
	}
	.conflict .sub {
		color: #b9b9c4;
		font-size: 12px;
	}
	.split {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(360px, 460px);
		gap: 20px;
		align-items: start;
	}
	main {
		position: sticky;
		top: 0;
		min-width: 0;
	}
	@media (max-width: 1100px) {
		.split {
			grid-template-columns: minmax(0, 1fr);
		}
		main {
			position: static;
		}
	}
	.tabs,
	.transport,
	.dealt,
	.beat-head,
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}
	.tabs {
		margin-bottom: 10px;
	}
	.tabs .check {
		margin-left: auto;
		font-size: 12px;
		color: #b9b9c4;
	}
	.tabs button.on {
		border-color: #7ee0c0;
		color: #7ee0c0;
	}
	.screen {
		position: relative;
		width: 100%;
		height: min(56vh, 620px);
		overflow: hidden;
		border: 1px solid #26262f;
		border-radius: 10px;
		background: #050508;
	}
	.screen.phone {
		width: auto;
		aspect-ratio: 9 / 18;
		margin: 0 auto;
	}
	.transport {
		margin: 10px 0 8px;
		font-size: 12px;
		color: #b9b9c4;
	}
	.time {
		min-width: 88px;
		font-variant-numeric: tabular-nums;
	}
	.dealt {
		margin-bottom: 10px;
	}
	fieldset {
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}
	.scroll {
		overflow-x: auto;
	}
	button:not(:global(.icon-btn)) {
		padding: 5px 11px;
		border: 1px solid #2c2c38;
		border-radius: 6px;
		background: #15151d;
		color: #e8e8ee;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	button.save {
		border-color: #2f4a3f;
		background: #1b2a24;
		color: #7ee0c0;
	}
	button.danger {
		border-color: #6a2727;
		color: #ff9d9d;
	}
	input:not([type='range'], [type='checkbox'], [type='color']),
	select {
		box-sizing: border-box;
		min-width: 0;
		padding: 4px 6px;
		border: 1px solid #26262f;
		border-radius: 6px;
		background: #0e0e14;
		color: #e8e8ee;
		font: inherit;
		font-size: 12px;
	}
	input[type='number'] {
		width: 64px;
	}
	.row label,
	.words label {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 11px;
		color: #8b8b98;
	}
	.beats {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(118px, 1fr));
		gap: 6px;
		margin: 14px 0;
	}
	.beats button {
		border-left: 3px solid var(--beat);
		text-align: left;
	}
	.beats button.on {
		border-color: var(--beat);
		background: color-mix(in srgb, var(--beat) 24%, #15151d);
	}
	.beat-head {
		margin-bottom: 8px;
		font-size: 13px;
	}
	.beat-head select {
		margin-left: auto;
	}
	.values {
		display: grid;
		gap: 6px;
	}
	.values label {
		display: grid;
		grid-template-columns: 84px 1fr auto;
		align-items: center;
		gap: 10px;
		font-size: 12px;
		color: #b9b9c4;
	}
	.values label > select {
		grid-column: 2 / -1;
	}
	.values label > input[type='checkbox'] {
		justify-self: start;
	}
	.values label.own span {
		color: #7ee0c0;
	}
	.values input[type='range'] {
		width: 100%;
		accent-color: #7ee0c0;
	}
	.colors {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
		gap: 8px;
	}
	.colors label {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 12px;
		color: #b9b9c4;
	}
	.colors input {
		width: 34px;
		height: 24px;
		padding: 1px;
		border: 1px solid #26262f;
		border-radius: 5px;
		background: #0e0e14;
	}
	.words {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: 10px;
	}
	.hint {
		margin: 0 0 8px;
		font-size: 12px;
		color: #8b8b98;
	}
	.issues {
		margin: 12px 0 0;
		padding: 0;
		list-style: none;
		font-size: 12px;
		color: #d3b483;
	}
	.issues .err,
	.err {
		color: #ff9d9d;
	}
	.pill {
		padding: 2px 8px;
		border: 1px solid #2c2c38;
		border-radius: 999px;
		font-size: 11px;
		color: #b9b9c4;
	}
	.pill.dirty {
		border-color: #5a4520;
		color: #d3b483;
	}
</style>
