<script lang="ts">
	import { resolve } from '$app/paths';
	import ColorField from '$lib/ColorField.svelte';
	import { withProject } from '$lib/toolLinks';
	import EditorPreviewLayout from '$lib/ui/EditorPreviewLayout.svelte';
	import IconButton from '$lib/ui/IconButton.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import SectionCard from '$lib/ui/SectionCard.svelte';
	import type { GameConfigDoc, GameConfigIssue, GameInfoPictureRef } from 'game-config';
	import {
		acceptGeneratedText,
		addCustomBlock,
		addCustomPage,
		deleteCustomBlock,
		deleteCustomPage,
		infoBlockIssues,
		infoPageRows,
		moveBlock,
		movePage,
		previewGameInfo,
		removeBlockOverride,
		revertBlockText,
		setBlockHidden,
		setBlockPicture,
		setBlockText,
		setCustomBlockText,
		setInfoTheme,
		setPageHidden,
		setPageTitle,
		type InfoBlockRow,
		type InfoThemeKey,
	} from './gameInfoDoc';

	/**
	 * GAME INFO of `/config` (`docs/design/game-info-pages.md` §3): the info pages the game generates
	 * from this config, with the author's `info` overrides. Every edit goes through `./gameInfoDoc`
	 * into the page's doc, so it saves with the rest of the config; the list and the preview read the
	 * real `resolveGameInfo`.
	 */
	let {
		doc = $bindable(),
		issuesFor,
		readOnly,
		fonts,
		projectKey,
	}: {
		doc: GameConfigDoc;
		issuesFor: (prefix: string) => GameConfigIssue[];
		readOnly: boolean;
		/** The web fonts (CSS family) the coded page can be drawn in. */
		fonts: string[];
		projectKey: string;
	} = $props();

	const snapshot = $derived($state.snapshot(doc) as GameConfigDoc);
	const pages = $derived(infoPageRows(snapshot));
	let selectedId = $state('rules');
	const page = $derived(pages.find((p) => p.id === selectedId) ?? pages[0]);
	const shown = $derived(previewGameInfo(snapshot).sections.find((s) => s.id === page?.id));
	const symbols = $derived(Object.keys(doc.symbols));
	const theme = $derived(doc.info?.theme ?? {});

	/** Blocks whose heading/body inputs are open though nothing is reworded yet. */
	let rewording = $state<Record<string, boolean>>({});
	const keyOf = (b: InfoBlockRow) => `${page?.id}/${b.id}`;
	const isReworded = (b: InfoBlockRow) =>
		b.reword.heading !== undefined || b.reword.body !== undefined;

	/** The symbol picker reads and writes a block's picture (the art picker, size and side are the
	 *  Phase 5 follow-up). `ART_PICK` keeps an art picture selected while it is shown. */
	const ART_PICK = '@art';
	const pictureLabel = (p: GameInfoPictureRef) =>
		p.kind === 'symbol' ? p.id : (p.key.split('::')[1] ?? p.key);
	const symbolPick = (b: InfoBlockRow): string => {
		if (b.picture?.kind === 'art') return ART_PICK;
		const same = JSON.stringify(b.picture) === JSON.stringify(b.generatedPicture);
		return b.picture?.kind === 'symbol' && !(b.generated && same) ? b.picture.id : '';
	};
	const pickSymbol = (sectionId: string, blockId: string, value: string) => {
		if (value === ART_PICK) return;
		setBlockPicture(doc, sectionId, blockId, value ? { kind: 'symbol', id: value } : undefined);
	};

	const pageIssues = (id: string) =>
		issuesFor(`info.sections.${id}`).filter((i) => !i.path.includes('.blocks.'));
	const blockIssues = (b: InfoBlockRow) =>
		page
			? infoBlockIssues(issuesFor(`info.sections.${page.id}.blocks.${b.id}`), page.id, b.id)
			: [];

	/**
	 * What a text field shows while it is being typed in, by field key. A setter normalizes what it
	 * stores (a blank or generated reword is dropped), so writing on every keystroke would snap a
	 * cleared field back to the generated text mid-edit; the field keeps its draft and writes it on
	 * change (blur or Enter).
	 */
	let drafts = $state<Record<string, string>>({});
	const draftOf = (key: string, stored: string): string => drafts[key] ?? stored;
	const typed =
		(key: string) => (e: Event & { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => {
			drafts[key] = e.currentTarget.value;
		};
	function commitDraft(key: string, write: (value: string) => void): void {
		const value = drafts[key];
		if (value === undefined) return;
		delete drafts[key];
		write(value);
	}
	const orphanIssues = $derived(
		issuesFor('info').filter(
			(i) =>
				!pages.some(
					(p) => i.path === `info.sections.${p.id}` || i.path.startsWith(`info.sections.${p.id}.`),
				),
		),
	);

	const THEME_COLOURS: { key: InfoThemeKey; label: string; fallback: string }[] = [
		{ key: 'titleColor', label: 'Title', fallback: '#ffd24a' },
		{ key: 'textColor', label: 'Text', fallback: '#ffffff' },
		{ key: 'accentColor', label: 'Accent', fallback: '#ffd24a' },
	];

	/** Native drag between rows of one list: `kind` keeps a page from landing among blocks. */
	let drag = $state<{ kind: 'page' | 'block'; id: string } | null>(null);
	function dropOn(kind: 'page' | 'block', index: number): void {
		if (!drag || drag.kind !== kind || readOnly) return;
		if (kind === 'page') movePage(doc, drag.id, index);
		else if (page) moveBlock(doc, page.id, drag.id, index);
		drag = null;
	}

	function addPage(): void {
		selectedId = addCustomPage(doc);
	}

	function removePage(id: string): void {
		deleteCustomPage(doc, id);
		selectedId = 'rules';
	}
</script>

<SectionCard scope="config" id="gameInfo" title="Game info">
	{#snippet info()}
		<p>
			The in-game info pages (PAYTABLE and INFO buttons). The rules text is generated from this
			config, so it follows the features, counts and figures; here you order, hide and rename the
			pages, reword or hide a rule, add your own rules and pages, and set the coded page's font and
			colours.
		</p>
		<p>
			A reworded rule keeps the generated text it was written against: when a figure later changes,
			it is flagged stale so you can re-read it. Every string is listed in Invisible Localization
			for translation.
		</p>
	{/snippet}
	{#snippet actions()}
		<IconButton
			icon="translate"
			label="Translate in Invisible Localization"
			onclick={() => location.assign(withProject(resolve('/localization'), projectKey))}
		/>
	{/snippet}

	<div class="theme">
		<label
			><span>Font</span>
			<select
				value={theme.fontFamily ?? ''}
				onchange={(e) => setInfoTheme(doc, 'fontFamily', e.currentTarget.value)}
				disabled={readOnly}
			>
				<option value="">Engine default</option>
				{#each fonts as font (font)}<option value={font}>{font}</option>{/each}
				{#if theme.fontFamily && !fonts.includes(theme.fontFamily)}
					<option value={theme.fontFamily}>{theme.fontFamily} (not in the project)</option>
				{/if}
			</select>
		</label>
		<InfoTip label="Fonts">
			The project's web fonts from Invisible Font Maker (and the shared library). A bitmap font
			cannot draw the coded page. Info screens built in the Scene Editor pick their own fonts.
		</InfoTip>
		{#each THEME_COLOURS as c (c.key)}
			<span class="colour">
				<span>{c.label}</span>
				<ColorField
					value={theme[c.key] ?? c.fallback}
					onchange={(hex) => setInfoTheme(doc, c.key, hex)}
					disabled={readOnly}
					title="{c.label} colour"
				/>
				{#if theme[c.key]}
					<IconButton
						icon="reset"
						label="{c.label}: engine default"
						onclick={() => setInfoTheme(doc, c.key, '')}
						disabled={readOnly}
					/>
				{:else}<span class="muted">default</span>{/if}
			</span>
		{/each}
	</div>

	{#each orphanIssues as issue (issue.path + issue.message)}
		<p class="inline-issue {issue.severity}"><code>{issue.path}</code> — {issue.message}</p>
	{/each}

	<EditorPreviewLayout previewLabel="Preview">
		{#snippet list()}
			<ol class="pages">
				{#each pages as p, i (p.id)}
					<li
						class="page-row"
						class:selected={p.id === page?.id}
						class:hidden-row={p.hidden}
						draggable={!readOnly}
						ondragstart={() => (drag = { kind: 'page', id: p.id })}
						ondragover={(e) => drag?.kind === 'page' && e.preventDefault()}
						ondrop={() => dropOn('page', i)}
						ondragend={() => (drag = null)}
					>
						<button type="button" class="page-pick" onclick={() => (selectedId = p.id)}>
							<span class="page-title">{p.title}</span>
							{#if p.hidden}<span class="tag">hidden</span>{/if}
							{#if pageIssues(p.id).length || p.blocks.some((b) => b.stale)}<span class="tag warn"
									>!</span
								>{/if}
						</button>
						<IconButton
							icon="up"
							label="Move {p.title} up"
							onclick={() => movePage(doc, p.id, i - 1)}
							disabled={readOnly || i === 0}
						/>
						<IconButton
							icon="down"
							label="Move {p.title} down"
							onclick={() => movePage(doc, p.id, i + 1)}
							disabled={readOnly || i === pages.length - 1}
						/>
					</li>
				{/each}
			</ol>
			<div class="add-page">
				<IconButton icon="plus" label="Add a rules page" onclick={addPage} disabled={readOnly} />
				<span class="muted">Rules page</span>
			</div>
		{/snippet}

		{#snippet editor()}
			{#if page}
				<div class="page-head">
					<label class="grow"
						><span>Title</span>
						<input
							value={draftOf(`${page.id}/title`, page.title)}
							placeholder={page.generatedTitle}
							oninput={typed(`${page.id}/title`)}
							onchange={() => commitDraft(`${page.id}/title`, (v) => setPageTitle(doc, page.id, v))}
							required={page.custom}
							disabled={readOnly}
						/></label
					>
					<label class="check"
						><input
							type="checkbox"
							checked={page.hidden}
							onchange={(e) => setPageHidden(doc, page.id, e.currentTarget.checked)}
							disabled={readOnly || page.required}
						/>Hide</label
					>
					{#if page.required}
						<InfoTip alignEnd>
							This page holds the max win, RTP and malfunction rules a regulator requires, so it
							cannot be hidden.
						</InfoTip>
					{/if}
					{#if page.custom}
						<IconButton
							icon="trash"
							label="Delete {page.title}"
							danger
							onclick={() => removePage(page.id)}
							disabled={readOnly}
						/>
					{/if}
				</div>
				{#each pageIssues(page.id) as issue (issue.path + issue.message)}
					<p class="inline-issue {issue.severity}">{issue.message}</p>
				{/each}

				{#if page.textEditable}
					<ol class="blocks">
						{#each page.blocks as b, i (b.id)}
							{@const open = isReworded(b) || rewording[keyOf(b)]}
							<li
								class="block"
								class:hidden-row={b.hidden}
								ondragover={(e) => drag?.kind === 'block' && e.preventDefault()}
								ondrop={() => dropOn('block', i)}
							>
								<div class="block-head">
									<span
										class="grip"
										role="presentation"
										draggable={!readOnly}
										ondragstart={() => (drag = { kind: 'block', id: b.id })}
										ondragend={() => (drag = null)}
										title="Drag to reorder">⋮⋮</span
									>
									<strong class="heading">{b.heading || '(no heading)'}</strong>
									<code class="bid">{b.id}</code>
									{#if !b.generated}<span class="tag">custom</span>{/if}
									{#if b.operator}<span
											class="tag op"
											title="Shown only when the operator turns it on">operator</span
										>{/if}
									{#if b.hidden}<span class="tag">hidden</span>{/if}
									{#if b.stale}<span class="tag warn">stale</span>{/if}
									<span class="spacer"></span>
									<select
										class="icon-pick"
										title="Symbol drawn beside the rule"
										value={symbolPick(b)}
										onchange={(e) => pickSymbol(page.id, b.id, e.currentTarget.value)}
										disabled={readOnly}
									>
										<option value=""
											>{b.generated && b.generatedPicture
												? `Icon: ${pictureLabel(b.generatedPicture)} (generated)`
												: 'No icon'}</option
										>
										{#if b.picture?.kind === 'art'}<option value={ART_PICK}
												>Icon: {pictureLabel(b.picture)}</option
											>{/if}
										{#each symbols as s (s)}<option value={s}>Icon: {s}</option>{/each}
									</select>
									{#if b.generated}
										<label class="check"
											><input
												type="checkbox"
												checked={b.hidden}
												onchange={(e) =>
													setBlockHidden(doc, page.id, b.id, e.currentTarget.checked)}
												disabled={readOnly || b.required}
											/>Hide</label
										>
										{#if b.required}
											<InfoTip alignEnd>
												A regulator requires this rule on the info page, so it cannot be hidden.
											</InfoTip>
										{/if}
									{/if}
									<IconButton
										icon="up"
										label="Move up"
										onclick={() => moveBlock(doc, page.id, b.id, i - 1)}
										disabled={readOnly || i === 0}
									/>
									<IconButton
										icon="down"
										label="Move down"
										onclick={() => moveBlock(doc, page.id, b.id, i + 1)}
										disabled={readOnly || i === page.blocks.length - 1}
									/>
									{#if !b.generated}
										<IconButton
											icon="trash"
											label="Delete this rule"
											danger
											onclick={() => deleteCustomBlock(doc, page.id, b.id)}
											disabled={readOnly}
										/>
									{/if}
								</div>

								{#if b.generated}
									<div class="generated">
										{#if open}<span class="gen-head">{b.generatedHeading}</span>{/if}
										<span class="gen-body">{b.generatedBody}</span>
									</div>
									<label class="check reword"
										><input
											type="checkbox"
											checked={open}
											onchange={(e) => {
												const on = e.currentTarget.checked;
												rewording[keyOf(b)] = on;
												if (!on) revertBlockText(doc, page.id, b.id);
											}}
											disabled={readOnly}
										/>Reword</label
									>
									{#if open}
										<div class="reword-fields">
											<input
												value={draftOf(
													`${keyOf(b)}/heading`,
													b.reword.heading ?? b.generatedHeading,
												)}
												oninput={typed(`${keyOf(b)}/heading`)}
												onchange={() =>
													commitDraft(`${keyOf(b)}/heading`, (v) => {
														rewording[keyOf(b)] = true;
														setBlockText(doc, page.id, b.id, 'heading', v);
													})}
												aria-label="Heading"
												disabled={readOnly}
											/>
											<textarea
												rows="3"
												value={draftOf(`${keyOf(b)}/body`, b.reword.body ?? b.generatedBody)}
												oninput={typed(`${keyOf(b)}/body`)}
												onchange={() =>
													commitDraft(`${keyOf(b)}/body`, (v) => {
														rewording[keyOf(b)] = true;
														setBlockText(doc, page.id, b.id, 'body', v);
													})}
												aria-label="Body"
												disabled={readOnly}
											></textarea>
										</div>
									{/if}
									{#if b.stale}
										<div class="stale">
											<span>The generated text above changed since this wording was written.</span>
											<button
												type="button"
												onclick={() => acceptGeneratedText(doc, page.id, b.id)}
												disabled={readOnly}>Accept new text</button
											>
											<button
												type="button"
												onclick={() => {
													rewording[keyOf(b)] = false;
													revertBlockText(doc, page.id, b.id);
												}}
												disabled={readOnly}>Revert</button
											>
										</div>
									{/if}
								{:else}
									<div class="reword-fields">
										<input
											value={draftOf(`${keyOf(b)}/heading`, b.heading)}
											oninput={typed(`${keyOf(b)}/heading`)}
											onchange={() =>
												commitDraft(`${keyOf(b)}/heading`, (v) =>
													setCustomBlockText(doc, page.id, b.id, 'heading', v),
												)}
											aria-label="Heading"
											placeholder="Heading"
											disabled={readOnly}
										/>
										<textarea
											rows="3"
											value={draftOf(`${keyOf(b)}/body`, b.body)}
											oninput={typed(`${keyOf(b)}/body`)}
											onchange={() =>
												commitDraft(`${keyOf(b)}/body`, (v) =>
													setCustomBlockText(doc, page.id, b.id, 'body', v),
												)}
											aria-label="Body"
											required
											disabled={readOnly}
										></textarea>
									</div>
								{/if}
								{#each blockIssues(b).filter((i) => !i.path.endsWith('.basis')) as issue (issue.path + issue.message)}
									<p class="inline-issue {issue.severity}">{issue.message}</p>
								{/each}
							</li>
						{/each}
					</ol>
					{#each page.orphans as id (id)}
						<div class="orphan">
							<span class="tag warn">orphaned override</span>
							<code class="bid">{id}</code>
							<span class="muted"
								>This game no longer generates this rule, so the override does nothing.</span
							>
							<IconButton
								icon="trash"
								label="Remove the override on {id}"
								danger
								onclick={() => removeBlockOverride(doc, page.id, id)}
								disabled={readOnly}
							/>
						</div>
					{/each}
					<div class="add-block">
						<IconButton
							icon="plus"
							label="Add a rule to {page.title}"
							onclick={() => addCustomBlock(doc, page.id)}
							disabled={readOnly}
						/>
						<span class="muted">Rule</span>
					</div>
				{/if}
			{/if}
		{/snippet}

		{#snippet preview()}
			<div
				class="preview"
				style:font-family={theme.fontFamily ? `'${theme.fontFamily}', sans-serif` : undefined}
				style:--title={theme.titleColor ?? theme.accentColor ?? '#ffd24a'}
				style:--text={theme.textColor ?? '#ffffff'}
				style:--accent={theme.accentColor ?? '#ffd24a'}
			>
				{#if !shown}
					<p class="pv-hidden">Hidden — the game skips this page.</p>
				{:else}
					<h3 class="pv-title">{shown.title}</h3>
					{#if shown.kind !== 'rules'}
						<p class="pv-body muted">The {shown.kind} is drawn from the math.</p>
					{/if}
					{#each shown.blocks as block (block.id)}
						<div class="pv-block">
							{#if block.picture}<span class="pv-icon">{pictureLabel(block.picture)}</span>{/if}
							<div>
								<div class="pv-head">
									{block.heading}{#if block.figure}
										— {block.figure.value}{block.figure.unit ? ` ${block.figure.unit}` : ''}{/if}
								</div>
								<div class="pv-body">{block.body}</div>
							</div>
						</div>
					{/each}
				{/if}
			</div>
		{/snippet}

		{#snippet about()}
			The page as the coded info screen states it, with every operator figure on (sample bet range
			and credit value). Symbols show by id; the game draws their art.
		{/snippet}
	</EditorPreviewLayout>
</SectionCard>

<style>
	.theme {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 16px;
	}
	label,
	.colour {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		color: #b8b8c4;
	}
	.muted {
		font-size: 11px;
		color: #6f6f7d;
	}
	.pages,
	.blocks {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.page-row {
		display: flex;
		align-items: center;
		gap: 2px;
		padding: 2px 4px;
		border: 1px solid #1d1d26;
		border-radius: 6px;
		background: #0d0d14;
		cursor: grab;
	}
	.page-row.selected {
		border-color: #7ee0c0;
	}
	.page-pick {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		padding: 4px;
		border: none;
		background: none;
		color: #d8d8e2;
		font: inherit;
		font-size: 12px;
		text-align: left;
		cursor: pointer;
	}
	.page-title {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.hidden-row {
		opacity: 0.55;
	}
	.add-page,
	.add-block,
	.orphan {
		display: flex;
		align-items: center;
		gap: 4px;
		margin-top: 6px;
	}
	.orphan .muted {
		flex: 1;
	}
	.tag {
		padding: 0 5px;
		border-radius: 4px;
		background: #23232d;
		font-size: 10px;
		color: #9a9aa8;
	}
	.tag.op {
		background: #1c2433;
		color: #8fb6ff;
	}
	.tag.warn {
		background: #33270f;
		color: #ffc55a;
	}
	.page-head {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.grow {
		flex: 1;
	}
	.grow input {
		flex: 1;
	}
	input:invalid,
	textarea:invalid {
		border-color: #a33;
	}
	.block {
		padding: 6px 8px;
		border: 1px solid #1d1d26;
		border-radius: 6px;
		background: #101016;
	}
	.block-head {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
	}
	.grip {
		color: #5a5a68;
		cursor: grab;
		user-select: none;
	}
	.heading {
		font-size: 12px;
		color: #e8e8f0;
	}
	.bid {
		font-size: 10px;
		color: #6f6f7d;
	}
	.spacer {
		flex: 1;
	}
	.icon-pick {
		max-width: 180px;
		font-size: 11px;
	}
	.generated {
		display: flex;
		flex-direction: column;
		gap: 2px;
		margin: 6px 0 4px;
		padding: 6px 8px;
		border-left: 2px solid #2e2e3a;
		font-size: 12px;
		color: #9a9aa8;
	}
	.gen-head {
		font-weight: 700;
	}
	.reword {
		margin-top: 2px;
	}
	.reword-fields {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin-top: 6px;
	}
	.reword-fields textarea {
		resize: vertical;
		font: inherit;
		font-size: 12px;
	}
	.stale {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-top: 6px;
		padding: 6px 8px;
		border: 1px solid #4a3a14;
		border-radius: 6px;
		background: #1f1a0c;
		font-size: 12px;
		color: #ffc55a;
	}
	.inline-issue {
		margin: 4px 0 0;
		font-size: 12px;
	}
	.inline-issue.error {
		color: #ff8a8a;
	}
	.inline-issue.warning {
		color: #ffc55a;
	}
	.preview {
		width: 320px;
		max-width: 100%;
		max-height: 560px;
		overflow-y: auto;
		padding: 14px 16px;
		border: 1px solid #1d1d26;
		border-radius: 8px;
		background: #050508;
		color: var(--text);
	}
	.pv-title {
		margin: 0 0 10px;
		text-align: center;
		font-size: 16px;
		letter-spacing: 0.06em;
		color: var(--title);
	}
	.pv-block {
		display: flex;
		gap: 8px;
		margin-bottom: 10px;
	}
	.pv-icon {
		flex: none;
		width: 32px;
		height: 32px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: 1px solid var(--accent);
		border-radius: 6px;
		font-size: 10px;
		color: #9a9aa8;
	}
	.pv-head {
		font-weight: 700;
		font-size: 12px;
		color: var(--title);
	}
	.pv-body {
		font-size: 12px;
		line-height: 1.45;
	}
	.pv-hidden {
		font-size: 12px;
		color: #6f6f7d;
	}
</style>
