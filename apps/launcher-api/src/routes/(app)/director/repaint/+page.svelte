<script lang="ts">
	import { beforeNavigate, goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { untrack } from 'svelte';
	import {
		resolveBucketBox,
		resolveComponentParams,
		type ComponentDef,
		type LayoutNode,
		type LayoutType,
		type Scene,
	} from 'engine-layout';
	import CanvasModeBar from '$lib/CanvasModeBar.svelte';
	import ConfirmDialog from '$lib/ConfirmDialog.svelte';
	import { registerCustomElementFx } from '$lib/customElementFx.svelte';
	import {
		MAX_REPAINT_NOTE,
		buildRepaintModel,
		elementIdOf,
		nodeKey,
		ownerKey,
		repaintElements,
		splitElement,
		stateOf,
		type RepaintElement,
		type RepaintElementChoice,
		type RepaintState,
		type RepaintStyle,
	} from '$lib/repaint';
	import { SaveState } from '$lib/saveState.svelte';
	import SaveStatusBadge from '$lib/SaveStatusBadge.svelte';
	import ToolTopBar from '$lib/ToolTopBar.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import SectionCard from '$lib/ui/SectionCard.svelte';
	import EditorCanvas from '../../editor/EditorCanvas.svelte';
	import { bindEditorProject } from '../../editor/editorProject.client';
	import {
		SCREEN_NEST,
		componentEditorNest,
		type StagePicking,
	} from '../../editor/editorCanvas.helpers';
	import DirectorTabs from '../DirectorTabs.svelte';
	import PieceThumb from './PieceThumb.svelte';
	import StylePicker from './StylePicker.svelte';

	const { data } = $props();

	const AUTOSAVE_MS = 700;
	const COLOURS: Record<RepaintState, string> = {
		own: '#f5b95c',
		main: '#3ecf8e',
		unset: '#7f8ea3',
		leave: '#a06fd6',
		cannot: '#80808c',
	};
	const STATE_WORDS: Record<RepaintState, string> = {
		own: 'Own style',
		main: 'Main style',
		unset: 'No style yet',
		leave: 'Left as it is',
		cannot: 'Can’t be repainted',
	};
	/** The legend and a page's bar, in this order. */
	const SHOWN: RepaintState[] = ['own', 'main', 'unset', 'leave'];

	bindEditorProject(untrack(() => data.projectKey));
	registerCustomElementFx(untrack(() => data.customElementFx));

	// ---------- what the game holds ----------

	const componentMap = $derived(new Map(data.components.map((c) => [c.id, c])));
	const model = $derived(
		buildRepaintModel({
			scenes: data.doc.scenes,
			components: componentMap,
			componentDefaults: data.componentDefaults,
			root: data.root,
		}),
	);

	interface Page {
		key: string;
		name: string;
		scene: Scene;
		/** A shared part's own page. */
		def?: ComponentDef;
	}
	const canPaint = (ref: string) => !model.pieces.get(ref)?.reason;
	const hasPieces = (key: string) => (model.pages.get(key)?.length ?? 0) > 0;
	const screens = $derived<Page[]>(
		data.doc.scenes
			.map((scene) => ({
				key: ownerKey({ kind: 'screen', id: scene.id }),
				name: scene.name || scene.id,
				scene,
			}))
			.filter((p) => hasPieces(p.key)),
	);
	const parts = $derived<Page[]>(
		data.components
			.map((def) => ({
				key: ownerKey({ kind: 'component', id: def.id }),
				name: def.name,
				def,
				scene: {
					id: 's_component',
					name: def.name,
					nodes: def.root.children,
					space: def.space ?? 'game',
				},
			}))
			.filter((p) => model.pages.get(p.key)?.some(canPaint))
			.sort((a, b) => a.name.localeCompare(b.name)),
	);

	/** The screen with the most to paint: a game's first ones are often only its loading bar and
	 *  its background. */
	const firstPage = $derived.by(() => {
		const count = ({ scene }: Page) =>
			nodesOf(scene.nodes).filter(
				(n) =>
					n.kind !== 'container' &&
					model.reach.get(nodeKey({ kind: 'screen', id: scene.id }, n.id))?.some(canPaint),
			).length;
		const played = screens.filter(
			(p) =>
				p.scene.role !== 'loading' &&
				p.scene.space !== 'background' &&
				!p.scene.behindReels &&
				count(p) > 0,
		);
		return (played.length ? played : screens).reduce<Page | undefined>(
			(best, p) => (!best || count(p) > count(best) ? p : best),
			undefined,
		);
	});

	let pageKey = $state('');
	const page = $derived([...screens, ...parts].find((p) => p.key === pageKey) ?? firstPage);
	const pageOwner = $derived(
		page?.def
			? ({ kind: 'component', id: page.def.id } as const)
			: ({ kind: 'screen', id: page?.scene.id ?? '' } as const),
	);

	// ---------- the choices ----------

	let doc = $state(untrack(() => structuredClone(data.repaint.doc)));
	let copyKey = $state(untrack(() => data.copyKey));
	const readOnly = $derived(!copyKey && !data.canCopy);
	const elements = $derived(repaintElements(model, doc.alone));

	const api = (path = '') =>
		`/api/director/repaint${path}?project=${encodeURIComponent(data.projectKey)}`;
	const urlOf = (style: RepaintStyle) => `${api('/style')}&id=${style.id}`;

	async function call<T>(url: string, init: RequestInit): Promise<{ conflict: boolean; body: T }> {
		const res = await fetch(url, init);
		const body = (await res.json().catch(() => ({}))) as T & {
			message?: string;
			error?: string;
		};
		const conflict = body.error === 'conflict';
		if (!res.ok && !conflict) {
			throw new Error(body.message ?? `The server answered ${res.status}.`);
		}
		return { conflict, body };
	}

	async function ensureCopy(): Promise<void> {
		if (copyKey) return;
		copyKey = (await call<{ copyKey: string }>(api(), { method: 'POST' })).body.copyKey;
	}

	/** The write in flight: an upload waits for it, since both move the doc's version. */
	let writing: Promise<unknown> = Promise.resolve();
	let uploading = $state(false);

	const save = new SaveState({
		autosaveMs: AUTOSAVE_MS,
		initialEtag: untrack(() => data.repaint.etag),
		canAutosave: () => !uploading,
		blockWhen: () => readOnly,
		conflictMessage: 'Someone else changed this repaint. Reload to see their choices.',
		save: ({ baseEtag }) => {
			const attempt = (async () => {
				await ensureCopy();
				const { conflict, body } = await call<{ etag: string | null }>(api(), {
					method: 'PUT',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ doc: $state.snapshot(doc), baseEtag }),
				});
				return conflict
					? ({ ok: false, reason: 'conflict' } as const)
					: ({ ok: true, etag: body.etag } as const);
			})();
			writing = attempt.catch(() => undefined);
			return attempt;
		},
	});

	function adopt(): void {
		save.cancelAutosave();
		doc = structuredClone(data.repaint.doc);
		copyKey = data.copyKey;
		save.setDirty(false);
		save.adoptEtag(data.repaint.etag);
	}

	async function reload(): Promise<void> {
		await invalidateAll();
		adopt();
	}

	/** Another game loads the whole page, as the canvas keeps the art of the one it opened with. */
	async function openGame(key: string): Promise<void> {
		if (save.dirty && !save.blocked) await save.save();
		location.assign(`${resolve('/(app)/director/repaint')}?project=${encodeURIComponent(key)}`);
	}

	let leaving = false;
	beforeNavigate((nav) => {
		if (leaving || !save.dirty || save.blocked) return;
		nav.cancel();
		if (nav.willUnload || !nav.to) return;
		const { url } = nav.to;
		void save.save().then((saved) => {
			if (!saved) return;
			leaving = true;
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- the link that was followed
			void goto(url).finally(() => (leaving = false));
		});
	});

	// ---------- picking ----------

	/** The pieces picked, by ref: which element each belongs to can change under them. */
	let picked = $state<string[]>([]);
	/** Pieces under the last click that lie behind the picked ones. */
	let behind = $state<string[]>([]);
	let choosingOwn = $state(false);

	function pick(refs: string[], under: string[] = []): void {
		picked = refs;
		behind = under;
		choosingOwn = false;
	}
	const clearPick = () => pick([]);

	const elementsOf = (refs: readonly string[]): RepaintElement[] => {
		const ids = refs.flatMap((ref) => {
			const piece = model.pieces.get(ref);
			return piece ? [elementIdOf(piece, doc.alone)] : [];
		});
		return [...new Set(ids)].flatMap((id) => elements.get(id) ?? []);
	};
	const pickedElements = $derived(elementsOf(picked));
	const paintable = $derived(pickedElements.filter((e) => !e.reason));
	/** The parts that can't be painted are listed only when nothing else was picked. */
	const listed = $derived(paintable.length ? paintable : pickedElements);
	const behindElements = $derived(
		elementsOf(behind).filter((e) => !e.reason && !listed.some((l) => l.id === e.id)),
	);

	const reachOf = (nodeId: string) => model.reach.get(nodeKey(pageOwner, nodeId)) ?? [];

	const onPick: StagePicking['onPick'] = (nodeIds, { additive, box, opened }) => {
		const top = nodeIds.find((id) => reachOf(id).some(canPaint)) ?? nodeIds[0];
		if (opened && top) {
			const def = componentMap.get(placedComponent(top) ?? '');
			const target = def && parts.find((p) => p.def?.id === def.id);
			if (target) {
				openPage(target.key);
				return;
			}
		}
		const refs = box ? nodeIds.flatMap(reachOf).filter(canPaint) : top ? reachOf(top) : [];
		if (!additive) {
			pick([...new Set(refs)], box ? [] : nodeIds.filter((id) => id !== top).flatMap(reachOf));
			return;
		}
		const remove = !box && refs.length > 0 && refs.every((ref) => picked.includes(ref));
		pick(
			remove
				? picked.filter((ref) => !refs.includes(ref))
				: [...new Set([...picked, ...refs.filter(canPaint)])],
		);
	};

	function nodesOf(nodes: readonly LayoutNode[]): LayoutNode[] {
		return nodes.flatMap((n) => (n.kind === 'container' ? [n, ...nodesOf(n.children)] : [n]));
	}
	const pageNodes = $derived(page ? nodesOf(page.scene.nodes) : []);
	const placedComponent = (id: string): string | undefined => {
		const node = pageNodes.find((n) => n.id === id);
		return node?.kind === 'componentInstance' || node?.kind === 'repeater'
			? node.componentId
			: undefined;
	};

	function openPage(key: string): void {
		pageKey = key;
		clearPick();
	}

	const marks = $derived.by(() => {
		const chosen = new Set(listed.map((e) => e.id));
		return new Map(
			pageNodes.flatMap((node) => {
				const inside = elementsOf(reachOf(node.id));
				const selected = inside.some((e) => chosen.has(e.id));
				const states = new Set(inside.map((e) => stateOf(e, doc)));
				const state = SHOWN.find((s) => states.has(s)) ?? (selected ? 'cannot' : undefined);
				return state ? [[node.id, { color: COLOURS[state], selected }] as const] : [];
			}),
		);
	});
	const picking = $derived<StagePicking>({ marks, onPick });

	// ---------- changing a choice ----------

	function choose(change: (choice: RepaintElementChoice) => void): void {
		for (const { id } of paintable) {
			const choice = { ...doc.elements[id] };
			change(choice);
			if (Object.keys(choice).length) doc.elements[id] = choice;
			else delete doc.elements[id];
		}
		save.markDirty();
	}

	/** What the picked elements agree on; undefined where they differ. */
	function shared<T>(read: (element: RepaintElement) => T): T | undefined {
		const values = new Set(paintable.map(read));
		return values.size === 1 ? [...values][0] : undefined;
	}
	const mode = $derived(
		choosingOwn
			? 'own'
			: shared((e) => {
					const state = stateOf(e, doc);
					return state === 'unset' ? 'main' : state;
				}),
	);
	const ownStyle = $derived(shared((e) => doc.elements[e.id]?.style ?? null) ?? null);
	const note = $derived(shared((e) => doc.elements[e.id]?.note ?? '') ?? '');

	function setMode(next: 'main' | 'own' | 'leave'): void {
		choosingOwn = next === 'own';
		if (next === 'own') return;
		choose((choice) => {
			delete choice.style;
			if (next === 'leave') choice.leave = true;
			else delete choice.leave;
		});
	}

	function setOwn(id: string): void {
		choose((choice) => {
			choice.style = id;
			delete choice.leave;
		});
		choosingOwn = false;
	}

	function setNote(text: string): void {
		choose((choice) => {
			if (text) choice.note = text;
			else delete choice.note;
		});
	}

	/** The one picked element's look-alikes: every piece drawn the same way, split off or not. */
	const alike = $derived.by(() => {
		if (paintable.length !== 1) return null;
		const look = model.pieces.get(paintable[0].refs[0])?.look;
		if (!look) return null;
		const refs = [...model.pieces.values()].filter((p) => p.look === look).map((p) => p.ref);
		return refs.length > 1
			? { count: refs.length, together: !paintable[0].id.startsWith('one:') }
			: null;
	});

	function setTogether(together: boolean): void {
		const [element] = paintable;
		const refs = picked.filter((ref) => element.refs.includes(ref));
		const next = splitElement(model, $state.snapshot(doc), refs, together);
		doc.elements = next.elements;
		doc.alone = next.alone;
		save.markDirty();
	}

	const uses = (element: RepaintElement) =>
		element.refs.reduce((sum, ref) => sum + (model.pieces.get(ref)?.uses ?? 0), 0);
	const artOf = (element: RepaintElement) => model.pieces.get(element.refs[0])?.art;

	const tally = (key: string) => {
		const states = elementsOf(model.pages.get(key) ?? []).map((e) => stateOf(e, doc));
		return SHOWN.map((state) => ({ state, count: states.filter((s) => s === state).length }));
	};

	// ---------- style pictures ----------

	let incoming = $state<{ file: File; url: string; to: 'main' | 'own' } | null>(null);
	let owned = $state(false);
	let uploadError = $state('');

	function offer(file: File, to: 'main' | 'own'): void {
		owned = false;
		uploadError = '';
		incoming = { file, url: URL.createObjectURL(file), to };
	}
	function closeUpload(): void {
		if (incoming) URL.revokeObjectURL(incoming.url);
		incoming = null;
	}

	async function upload(): Promise<void> {
		if (!incoming) return;
		uploading = true;
		uploadError = '';
		try {
			await writing;
			await ensureCopy();
			const form = new FormData();
			form.set('file', incoming.file);
			form.set('owned', owned ? '1' : '0');
			const { body } = await call<{
				id: string;
				etag: string | null;
				previousEtag: string | null;
				doc: { styles: RepaintStyle[] };
			}>(api('/style'), { method: 'POST', body: form });
			doc.styles = body.doc.styles;
			// Someone else's save landed in between: keep the old version, so the next save says so.
			if (body.previousEtag === save.etag) save.adoptEtag(body.etag);
			const { to } = incoming;
			closeUpload();
			if (to === 'main') {
				doc.main = body.id;
				save.markDirty();
			} else setOwn(body.id);
		} catch (e) {
			uploadError = e instanceof Error ? e.message : 'The picture was not added.';
		} finally {
			uploading = false;
			if (save.dirty) save.rearmAutosave();
		}
	}

	// ---------- the stage ----------

	let layoutType = $state<LayoutType>(untrack(() => data.layoutProfile.fallbackBucketId));
	const buckets = $derived(data.layoutProfile.buckets);
	const shownLayout = $derived(
		buckets.some((b) => b.id === layoutType) ? layoutType : data.layoutProfile.fallbackBucketId,
	);
	const frame = $derived(resolveBucketBox(data.layoutProfile, shownLayout));
	const mainSizesMap = $derived({
		...Object.fromEntries(buckets.map((b) => [b.id, { ...b.box }])),
		...data.doc.mainSizesMap,
	});
	const stageScenes = $derived(page?.def ? [page.scene] : data.doc.scenes);
	/** One page at a time, over the background it plays on. */
	const hiddenSceneIds = $derived(
		new Set(stageScenes.filter((s) => s.id !== page?.scene.id && !s.behindReels).map((s) => s.id)),
	);
</script>

<svelte:head><title>Repaint — Invisible Director</title></svelte:head>

{#snippet pageRow(p: Page)}
	{@const counts = tally(p.key).filter((c) => c.count)}
	<button
		type="button"
		class="page-row"
		class:on={p.key === page?.key}
		aria-current={p.key === page?.key ? 'true' : undefined}
		title={counts.map((c) => `${STATE_WORDS[c.state]}: ${c.count}`).join(' · ') ||
			'Nothing here can be repainted'}
		onclick={() => openPage(p.key)}
	>
		<span class="page-name">{p.name}</span>
		<span class="bar">
			{#each counts as c (c.state)}
				<span style:flex={c.count} style:background={COLOURS[c.state]}></span>
			{/each}
		</span>
	</button>
{/snippet}

<div class="tool">
	<ToolTopBar
		current="director"
		tools={data.tools}
		clientKey={data.clientKey}
		projectKey={data.projectKey}
	>
		{#snippet meta()}
			<SaveStatusBadge
				state={save}
				savingLabel={copyKey ? 'Saving…' : 'Making a copy of the game…'}
				okAccent
				onRetry={() => void save.save()}
				onReloadTheirs={() => void reload()}
			/>
		{/snippet}
	</ToolTopBar>

	<div class="head">
		<DirectorTabs current="repaint" />
		<label class="game">
			Game
			<select value={data.projectKey} onchange={(e) => void openGame(e.currentTarget.value)}>
				{#each data.games as g (g.key)}
					<option value={g.key}>{g.client ? `${g.client} · ` : ''}{g.name}</option>
				{/each}
			</select>
		</label>
		<InfoTip label="How it works">
			Give a game new UI art without touching how it plays. Pick a main style picture, then click
			any piece on the canvas to give it its own. The first choice makes a copy of the game, and
			everything is kept on that copy: this game does not change.
		</InfoTip>
		{#if copyKey}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved, plus its query -->
			<a
				class="copy"
				href={`${resolve('/(app)/editor')}?project=${encodeURIComponent(copyKey)}`}
				title="Open the repaint copy in the Scene Editor">Repaint copy ↗</a
			>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/if}
	</div>

	{#if readOnly}
		<p class="notice" role="status">
			The first choice makes a copy of the game, which needs access to Invisible Game Maker. You can
			look around, but not change anything.
		</p>
	{/if}

	<div class="body">
		<aside class="pages" aria-label="Pages">
			<h2>Pages</h2>
			{#each screens as p (p.key)}{@render pageRow(p)}{/each}
			{#if parts.length}
				<h2>
					Shared parts
					<InfoTip>Used on several pages. A change here shows wherever the part is placed.</InfoTip>
				</h2>
				{#each parts as p (p.key)}{@render pageRow(p)}{/each}
			{/if}
			<ul class="legend" aria-label="Outline colours">
				{#each SHOWN as state (state)}
					<li><span class="dot" style:background={COLOURS[state]}></span>{STATE_WORDS[state]}</li>
				{/each}
			</ul>
		</aside>

		<main class="stage">
			{#if page}
				{#key page.key}
					<EditorCanvas
						scene={page.scene}
						scenes={stageScenes}
						{mainSizesMap}
						frameWidth={frame.width}
						frameHeight={frame.height}
						layoutType={shownLayout}
						baseLayoutType={data.layoutProfile.fallbackBucketId}
						standardBox={frame}
						assets={data.assets}
						symbolDefaults={data.symbolDefaults}
						symbolsDoc={data.symbolsDoc}
						gridDimensions={data.gridDimensions}
						{componentMap}
						componentDefaults={data.componentDefaults}
						componentParams={page.def
							? resolveComponentParams(page.def, undefined, data.componentDefaults[page.def.id])
							: undefined}
						componentNest={page.def ? componentEditorNest([], page.def) : SCREEN_NEST}
						onSpawn={() => undefined}
						{hiddenSceneIds}
						animate
						{picking}
					>
						{#snippet modeBar()}
							<CanvasModeBar
								options={buckets.map((b) => ({ value: b.id, label: b.label }))}
								bind:value={() => shownLayout, (v) => (layoutType = v)}
								ariaLabel="Screen shape"
								inline
							/>
						{/snippet}
					</EditorCanvas>
				{/key}
			{:else}
				<p class="empty">This game has no screens to repaint.</p>
			{/if}
		</main>

		<aside class="panel" aria-label="Style">
			<SectionCard scope="repaint" id="main" title="Main style">
				{#snippet info()}
					The picture every piece follows unless you give it its own style or leave it as it is.
				{/snippet}
				<StylePicker
					styles={doc.styles}
					value={doc.main}
					{urlOf}
					disabled={readOnly}
					onpick={(id) => {
						doc.main = id;
						save.markDirty();
					}}
					onfile={(file) => offer(file, 'main')}
				/>
			</SectionCard>

			<SectionCard
				scope="repaint"
				id="picked"
				title={listed.length > 1 ? `${listed.length} elements` : 'Element'}
			>
				{#snippet info()}
					Click a piece on the canvas, Shift-click to add more, or drag a box around several.
					Double-click a shared part to open it.
				{/snippet}
				{#if !listed.length}
					<p class="muted">Click a piece of the game to style it.</p>
				{/if}
				<ul class="rows">
					{#each listed as element (element.id)}
						{@const state = stateOf(element, doc)}
						<li>
							<button
								type="button"
								class="row"
								disabled={listed.length === 1}
								title={listed.length > 1 ? 'Pick only this one' : undefined}
								onclick={() => pick(picked.filter((ref) => element.refs.includes(ref)))}
							>
								<PieceThumb art={artOf(element)} />
								<span class="words">
									<span class="name">{element.label}</span>
									<span class="muted">
										{element.reason ??
											`${STATE_WORDS[state]} · used ${uses(element) === 1 ? 'once' : `${uses(element)} times`}`}
									</span>
								</span>
								<span class="dot" style:background={COLOURS[state]}></span>
							</button>
						</li>
					{/each}
				</ul>

				{#if paintable.length}
					<div class="seg" role="group" aria-label="Style of the picked elements">
						{#each [['main', 'Main style'], ['own', 'Own style'], ['leave', 'Leave as it is']] as const as [value, label] (value)}
							<button
								type="button"
								aria-pressed={mode === value}
								disabled={readOnly}
								onclick={() => setMode(value)}>{label}</button
							>
						{/each}
					</div>
					{#if mode === 'own'}
						<StylePicker
							styles={doc.styles}
							value={ownStyle}
							{urlOf}
							disabled={readOnly}
							onpick={setOwn}
							onfile={(file) => offer(file, 'own')}
						/>
					{/if}
					{#if mode !== 'leave'}
						<label class="field">
							Note
							<textarea
								rows="2"
								maxlength={MAX_REPAINT_NOTE}
								placeholder="e.g. gold rim, no glow"
								value={note}
								disabled={readOnly}
								oninput={(e) => setNote(e.currentTarget.value)}
							></textarea>
						</label>
					{/if}
					{#if alike}
						<label class="tick">
							<input
								type="checkbox"
								checked={alike.together}
								disabled={readOnly}
								onchange={(e) => setTogether(e.currentTarget.checked)}
							/>
							Change all {alike.count} look-alikes together
						</label>
					{/if}
				{/if}

				{#if behindElements.length}
					<h3>Behind it</h3>
					<ul class="rows">
						{#each behindElements as element (element.id)}
							<li>
								<button
									type="button"
									class="row"
									onclick={() => pick(behind.filter((ref) => element.refs.includes(ref)))}
								>
									<PieceThumb art={artOf(element)} size={28} />
									<span class="words"><span class="name">{element.label}</span></span>
									<span class="dot" style:background={COLOURS[stateOf(element, doc)]}></span>
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</SectionCard>
		</aside>
	</div>
</div>

<ConfirmDialog
	open={incoming !== null}
	title="Add a style picture"
	confirmLabel="Add"
	busy={uploading}
	busyLabel={copyKey ? 'Adding…' : 'Making a copy of the game…'}
	blocked={!owned}
	error={uploadError}
	onconfirm={() => void upload()}
	oncancel={closeUpload}
>
	{#snippet body()}
		{#if incoming}
			<img class="preview" src={incoming.url} alt="The style you are adding" />
			<label class="tick">
				<input type="checkbox" bind:checked={owned} disabled={uploading} />
				This picture is ours or the client’s
			</label>
		{/if}
	{/snippet}
</ConfirmDialog>

<style>
	.tool {
		display: flex;
		flex-direction: column;
		height: 100vh;
		background: #0e0e12;
		color: #e8e8ee;
		font-family: system-ui, sans-serif;
		font-size: 13px;
		line-height: 1.45;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 16px;
		padding: 8px 16px;
		border-bottom: 1px solid #23232e;
	}
	.game {
		display: flex;
		align-items: center;
		gap: 8px;
		color: #b9b9c4;
	}
	select,
	textarea {
		padding: 6px 10px;
		background: #0d0d12;
		border: 1px solid #2c2c38;
		border-radius: 8px;
		color: #e8e8ee;
		font: inherit;
	}
	.copy {
		margin-left: auto;
		color: #9fd8c4;
	}
	.notice {
		margin: 0;
		padding: 8px 16px;
		background: #2a2414;
		color: #f5cf7a;
	}
	.body {
		flex: 1;
		min-height: 0;
		display: grid;
		grid-template-columns: 210px minmax(0, 1fr) 320px;
	}
	.pages,
	.panel {
		overflow-y: auto;
		padding: 12px;
		background: #14141b;
	}
	.pages {
		display: flex;
		flex-direction: column;
		gap: 4px;
		border-right: 1px solid #23232e;
	}
	.panel {
		border-left: 1px solid #23232e;
	}
	h2,
	h3 {
		display: flex;
		align-items: center;
		gap: 4px;
		margin: 0 0 4px;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: #9a9aa6;
	}
	.page-row + h2,
	h3 {
		margin-top: 14px;
	}
	.page-row {
		display: grid;
		gap: 6px;
		padding: 8px 10px;
		background: none;
		border: 1px solid transparent;
		border-radius: 8px;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.page-row:hover {
		background: #1c1c26;
	}
	.page-row.on {
		background: #1c1c26;
		border-color: #3a3a4a;
	}
	.page-name,
	.name {
		overflow-wrap: anywhere;
	}
	.bar {
		display: flex;
		gap: 2px;
		height: 4px;
		overflow: hidden;
		border-radius: 2px;
		background: #23232e;
	}
	.legend {
		display: grid;
		gap: 4px;
		margin: auto 0 0;
		padding: 14px 0 0;
		list-style: none;
		color: #9a9aa6;
		font-size: 12px;
	}
	.legend li {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.dot {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 3px;
	}
	.stage {
		position: relative;
		min-width: 0;
		overflow: hidden;
	}
	.empty {
		display: grid;
		height: 100%;
		margin: 0;
		place-items: center;
		color: #9a9aa6;
	}
	.muted {
		margin: 0;
		color: #9a9aa6;
		font-size: 12px;
	}
	.rows {
		display: grid;
		gap: 4px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		padding: 6px;
		background: #1a1a23;
		border: 1px solid transparent;
		border-radius: 8px;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.row:disabled {
		cursor: default;
	}
	.row:not(:disabled):hover {
		border-color: #3a3a4a;
	}
	.words {
		flex: 1;
		display: grid;
		min-width: 0;
	}
	.seg {
		display: flex;
		margin: 12px 0;
		overflow: hidden;
		border: 1px solid #2c2c38;
		border-radius: 8px;
	}
	.seg button {
		flex: 1;
		padding: 7px 4px;
		background: #0d0d12;
		border: 0;
		color: #b9b9c4;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}
	.seg button + button {
		border-left: 1px solid #2c2c38;
	}
	.seg button[aria-pressed='true'] {
		background: #2c2c3a;
		color: #fff;
		font-weight: 600;
	}
	.field {
		display: grid;
		gap: 5px;
		margin-top: 12px;
		color: #b9b9c4;
		font-size: 12px;
	}
	textarea {
		resize: vertical;
	}
	.tick {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-top: 12px;
	}
	.preview {
		display: block;
		max-width: 100%;
		max-height: 320px;
		margin: 0 auto;
		border-radius: 8px;
	}
	button:focus-visible {
		outline: 2px solid #e8e8ee;
		outline-offset: 1px;
	}
</style>
