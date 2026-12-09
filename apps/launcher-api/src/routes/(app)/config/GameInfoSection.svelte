<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import ColorField from '$lib/ColorField.svelte';
	import type { PickSheet } from '$lib/pickSheets';
	import { withProject } from '$lib/toolLinks';
	import EditorPreviewLayout from '$lib/ui/EditorPreviewLayout.svelte';
	import IconButton from '$lib/ui/IconButton.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import SectionCard from '$lib/ui/SectionCard.svelte';
	import { BUILTIN_SHEETS, builtinSheetKey } from 'engine-layout';
	import {
		GAME_INFO_PICTURE_SIDES,
		GAME_INFO_PICTURE_SIZES,
		INFO_LAYOUT_KINDS,
		INFO_PAGE_DEFAULT_BOTTOM,
		INFO_PAGE_DEFAULT_RIGHT,
		gameInfoImageRefs,
		infoPictureLayout,
		type GameConfigDoc,
		type GameConfigIssue,
		type GameInfoPictureSide,
		type GameInfoPictureSize,
		type InfoLayoutKind,
	} from 'game-config';
	import { fetchRegions } from '../editor/editorRegions.client';
	import RegionPicker from '../editor/RegionPicker.svelte';
	import { spriteIndexOf, type SpriteHit } from '../symbols/spriteIndex';
	import {
		acceptGeneratedText,
		addCustomBlock,
		addCustomPage,
		deleteCustomBlock,
		deleteCustomPage,
		infoBlockIssues,
		infoCustomBlockIssues,
		infoPageRows,
		moveBlock,
		movePage,
		previewGameInfo,
		removeBlockOverride,
		revertBlockText,
		setBlockHidden,
		setBlockPicture,
		setBlockPictureLayout,
		setBlockText,
		setCustomBlockText,
		setInfoAutoShots,
		setInfoBackgroundAlpha,
		setInfoPageBottom,
		setInfoPageRight,
		setInfoTheme,
		setPageHidden,
		setPageTitle,
		type InfoBlockRow,
		type InfoThemeKey,
	} from './gameInfoDoc';
	import InfoImagePicker from './InfoImagePicker.svelte';
	import InfoPicture from './InfoPicture.svelte';
	import {
		clampInfoPageBottom,
		clampInfoPageRight,
		infoAlphaPercent,
		infoColours,
		infoDimCss,
		infoFeatureShots,
		infoImagePreviewSize,
		infoImageSrc,
		infoImagesByKey,
		infoPageBottomLimit,
		infoPageFrame,
		infoPageFrameCaption,
		infoPageRightLimit,
		infoPictureBox,
		infoPictureCaptured,
		infoPictureName,
		infoPictureState,
		infoRigRefs,
		type InfoImage,
		type InfoPictureSources,
		type InfoSymbolArt,
	} from './infoPictures';
	import RigStills from './RigStills.svelte';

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
		symbolArt = {},
		pickSheets = [],
		images = $bindable(null),
		captureControls,
	}: {
		doc: GameConfigDoc;
		issuesFor: (prefix: string) => GameConfigIssue[];
		readOnly: boolean;
		/** The web fonts (CSS family) the coded page can be drawn in. */
		fonts: string[];
		projectKey: string;
		/** Each symbol's static art, for the picture thumbnails (none ⇒ symbols show by id). */
		symbolArt?: Record<string, InfoSymbolArt>;
		/** The project's atlases and sheets: the region picker's list. */
		pickSheets?: PickSheet[];
		/** The project's info images (the picker's Images tab uploads and deletes them); `null`
		 *  when their list could not be read. Its captures are the rules' default pictures. */
		images?: InfoImage[] | null;
		/** Drawn in the "Use captured pictures" row, after the switch: where the capture's button
		 *  and its status go (`docs/design/game-info-pages.md` §8.2 "`/config`"). */
		captureControls?: Snippet;
	} = $props();

	const snapshot = $derived($state.snapshot(doc) as GameConfigDoc);
	/** The project's captured feature shots: every resolver and picture setter here takes them, so
	 *  a rule's default is the one the game ships. */
	const shots = $derived(infoFeatureShots(images));
	const capturedCount = $derived(images?.filter((image) => image.source === 'capture').length);
	const pages = $derived(infoPageRows(snapshot, shots));
	let selectedId = $state('rules');
	const page = $derived(pages.find((p) => p.id === selectedId) ?? pages[0]);
	const shown = $derived(previewGameInfo(snapshot, shots).sections.find((s) => s.id === page?.id));
	const symbols = $derived(Object.keys(doc.symbols));
	const theme = $derived(doc.info?.theme ?? {});

	/** Blocks whose heading/body inputs are open though nothing is reworded yet. */
	let rewording = $state<Record<string, boolean>>({});
	const keyOf = (b: InfoBlockRow) => `${page?.id}/${b.id}`;
	const isReworded = (b: InfoBlockRow) =>
		b.reword.heading !== undefined || b.reword.body !== undefined;

	/**
	 * What the picture thumbnails draw from. The frame index is read once the card's body is on
	 * screen (a folded card reads nothing): the project's sheets first, then the engine's built-in
	 * ones, as Invisible Symbols builds it. Rig symbols are drawn once each by `RigStills`.
	 */
	const BUILTIN_PICK_SHEETS = Object.keys(BUILTIN_SHEETS).map((id) => ({
		key: builtinSheetKey(id),
		name: id,
	}));
	let bodyShown = $state(false);
	const whenShown = (_node: HTMLElement) => {
		bodyShown = true;
		return { destroy: () => (bodyShown = false) };
	};
	let spriteIndex = $state<Map<string, SpriteHit> | null>(null);
	$effect(() => {
		if (!bodyShown) return;
		const list = [...pickSheets, ...BUILTIN_PICK_SHEETS];
		let cancelled = false;
		// A sheet that cannot be read is left out: the others still resolve their frames.
		void Promise.allSettled(list.map((sheet) => fetchRegions(sheet.key))).then((reads) => {
			if (cancelled) return;
			const read = list.flatMap((sheet, i) => {
				const result = reads[i];
				return result.status === 'fulfilled' ? [{ sheet, set: result.value }] : [];
			});
			spriteIndex = spriteIndexOf(
				read.map((r) => r.sheet),
				read.map((r) => r.set),
			);
		});
		return () => {
			cancelled = true;
		};
	});
	let rigStills = $state<Record<string, string | null>>({});
	const rigRefs = $derived(infoRigRefs(symbolArt));
	const imagesByKey = $derived(infoImagesByKey(images));
	const imageFileRoute = resolve('/api/game-config/info-shots/file');
	const sources = $derived<InfoPictureSources>({
		symbols: symbolArt,
		index: spriteIndex,
		stills: rigStills,
		images: imagesByKey,
		imageSrc: (key) => infoImageSrc(imageFileRoute, projectKey, key, imagesByKey?.[key]),
	});
	/** The images a rule the game SHOWS pictures (not a hidden rule's) — picked by hand, or the
	 *  captured shot it defaults to: the export ships these, so the picker offers no bin on them.
	 *  Read off the snapshot, as every resolver is. */
	const usedImages = $derived(new Set(gameInfoImageRefs(snapshot, shots)));

	/** The rule whose picture picker is open (one at a time), and the source it lists. */
	const PICK_TABS = [
		{ id: 'symbols', label: 'Symbols' },
		{ id: 'art', label: 'Art' },
		{ id: 'images', label: 'Images' },
	] as const;
	type PickTab = (typeof PICK_TABS)[number]['id'];
	let picking = $state<string | null>(null);
	let pickTab = $state<PickTab>('symbols');
	function togglePicker(b: InfoBlockRow): void {
		const key = keyOf(b);
		picking = picking === key ? null : key;
		pickTab =
			b.picture?.kind === 'art' ? 'art' : b.picture?.kind === 'image' ? 'images' : 'symbols';
	}
	/** The preview's rules column, in CSS px: an image picture is sized against it. */
	let previewColumn = $state(0);
	const capitalized = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);
	/** The thumbnail boxes, in CSS px: on a rule's card, in the picker, and a `medium` picture in
	 *  the preview. */
	const CARD_THUMB = 32;
	const PICKER_THUMB = 44;
	const PREVIEW_PICTURE = 36;

	const pageIssues = (id: string) =>
		issuesFor(`info.sections.${id}`).filter(
			(i) => !i.path.includes('.blocks.') && !i.path.includes('.custom.'),
		);
	/** A rule's own issues: a generated rule's override, or an author rule's entry. */
	const blockIssues = (b: InfoBlockRow) => {
		if (!page) return [];
		return b.generated
			? infoBlockIssues(issuesFor(`info.sections.${page.id}.blocks.${b.id}`), page.id, b.id)
			: infoCustomBlockIssues(
					issuesFor(`info.sections.${page.id}.custom`),
					snapshot,
					page.id,
					b.id,
				);
	};
	/**
	 * The page's two edges a layout can move, one row of fields each: what the row is called, the
	 * `info.theme` key it stores under, and its defaults, limit, clamp and setter.
	 */
	const PAGE_EDGES = [
		{
			key: 'bottom',
			label: 'Page bottom',
			defaults: INFO_PAGE_DEFAULT_BOTTOM,
			limit: infoPageBottomLimit,
			clamp: clampInfoPageBottom,
			set: setInfoPageBottom,
			help:
				'Where the info page and its background stop, in pixels up from the bottom of each ' +
				"layout's reference screen, so the bottom HUD (balance, bet, spin) stays visible under " +
				"it. Raise it when your HUD is taller than the engine's; an empty field is the engine's " +
				'default, shown in grey. A figure past what a layout takes is brought back to its limit. ' +
				'The frame under the preview draws it.',
		},
		{
			key: 'right',
			label: 'Page right',
			defaults: INFO_PAGE_DEFAULT_RIGHT,
			limit: infoPageRightLimit,
			clamp: clampInfoPageRight,
			set: setInfoPageRight,
			help:
				'Where the info page and its background stop, in pixels in from the right edge of each ' +
				"layout's reference screen, so a HUD column beside the board stays visible. The engine's " +
				'landscape HUD has one (auto spin, bet, turbo), so landscape keeps clear of it by ' +
				'default; 0 is no right edge: the page fills the screen. An empty field is the ' +
				"engine's default, shown in grey. A figure past what a layout takes is brought back to " +
				'its limit. The frame under the preview draws it.',
		},
	] as const;
	const themeIssues = $derived(issuesFor('info.theme'));
	/** The theme's issues that belong to no page-edge row: shown under the colours. */
	const lookIssues = $derived(
		themeIssues.filter(
			(i) => !PAGE_EDGES.some((edge) => i.path.startsWith(`info.theme.${edge.key}`)),
		),
	);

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
				!i.path.startsWith('info.theme') &&
				!pages.some(
					(p) => i.path === `info.sections.${p.id}` || i.path.startsWith(`info.sections.${p.id}.`),
				),
		),
	);

	/** The opacity while its slider is dragged (`drafts.alpha`, 0–100): the preview follows it, and
	 *  the doc is written when the slider is let go. */
	const ALPHA_DRAFT = 'alpha';
	const shownTheme = $derived(
		drafts[ALPHA_DRAFT] === undefined
			? theme
			: { ...theme, backgroundAlpha: Number(drafts[ALPHA_DRAFT]) / 100 },
	);
	const dim = $derived(infoDimCss(shownTheme));

	/** The colours the page is drawn in, each theme field falling back as the game's does. */
	const colours = $derived(infoColours(theme));
	const THEME_COLOURS: { key: InfoThemeKey; label: string; shows: keyof typeof colours }[] = [
		{ key: 'titleColor', label: 'Title', shows: 'title' },
		{ key: 'headingColor', label: 'Heading', shows: 'heading' },
		{ key: 'textColor', label: 'Text', shows: 'text' },
		{ key: 'accentColor', label: 'Accent', shows: 'accent' },
		{ key: 'backgroundColor', label: 'Background', shows: 'background' },
	];
	/** The layout the page schematic and the preview draw; focusing a layout's page-edge field
	 *  picks it. */
	let frameKind = $state<InfoLayoutKind>('desktop');
	const frame = $derived(infoPageFrame(theme, frameKind));
	/** The schematic's longer side, in CSS px. */
	const FRAME_SIDE = 190;
	const frameScale = $derived(FRAME_SIDE / Math.max(frame.width, frame.height));
	/** The narrowest side strip, in CSS px, that still fits its (upright) label. */
	const SIDE_LABEL_MIN = 12;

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
			pages, reword or hide a rule, give a rule its picture, add your own rules and pages, and set
			the page's font, colours and height.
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

	<div class="theme" use:whenShown>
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
					value={colours[c.shows]}
					onchange={(hex) => hex !== colours[c.shows] && setInfoTheme(doc, c.key, hex)}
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
		<span class="colour">
			<span>Opacity</span>
			<input
				type="range"
				min="0"
				max="100"
				step="1"
				value={infoAlphaPercent(shownTheme.backgroundAlpha)}
				oninput={typed(ALPHA_DRAFT)}
				onchange={() =>
					commitDraft(ALPHA_DRAFT, (v) => setInfoBackgroundAlpha(doc, Number(v) / 100))}
				aria-label="Background opacity"
				disabled={readOnly}
			/>
			<span class="percent">{infoAlphaPercent(shownTheme.backgroundAlpha)}%</span>
			{#if theme.backgroundAlpha !== undefined}
				<IconButton
					icon="reset"
					label="Opacity: engine default"
					onclick={() => setInfoBackgroundAlpha(doc, undefined)}
					disabled={readOnly}
				/>
			{:else}<span class="muted">default</span>{/if}
		</span>
		<InfoTip label="Colours">
			Title is the page's name; Heading is each rule's heading (the title's colour until you pick
			one); Accent is the buttons and the scrollbar. Background and Opacity are the dim drawn over
			the game behind the page: 100% hides the game, 0% leaves it in full view.
		</InfoTip>
	</div>
	{#each lookIssues as issue (issue.path + issue.message)}
		<p class="inline-issue {issue.severity}">{issue.message}</p>
	{/each}
	{#each PAGE_EDGES as edge (edge.key)}
		<div class="theme">
			<InfoTip label={edge.label}>{edge.help}</InfoTip>
			{#each INFO_LAYOUT_KINDS as kind (kind)}
				{@const stored = theme[edge.key]?.[kind]}
				{@const draft = `${edge.key}/${kind}`}
				<label>
					<span>{capitalized(kind)}</span>
					<input
						class="edge"
						type="number"
						min="0"
						max={edge.limit(kind)}
						step="1"
						value={draftOf(draft, stored === undefined ? '' : String(stored))}
						placeholder={String(edge.defaults[kind])}
						oninput={typed(draft)}
						onchange={() =>
							commitDraft(draft, (v) =>
								edge.set(doc, kind, v.trim() ? edge.clamp(kind, Number(v)) : undefined),
							)}
						onfocus={() => (frameKind = kind)}
						aria-label="{edge.label} on {kind}, in pixels"
						disabled={readOnly}
					/>
					<span class="muted">px</span>
					{#if stored !== undefined}
						<IconButton
							icon="reset"
							label="{edge.label} on {kind}: engine default ({edge.defaults[kind]} px)"
							onclick={() => edge.set(doc, kind, undefined)}
							disabled={readOnly}
						/>
					{/if}
				</label>
			{/each}
		</div>
		{#each issuesFor(`info.theme.${edge.key}`) as issue (issue.path + issue.message)}
			<p class="inline-issue {issue.severity}">{issue.message}</p>
		{/each}
	{/each}
	<div class="theme">
		<label class="check"
			><input
				type="checkbox"
				checked={doc.info?.autoShots !== false}
				onchange={(e) => setInfoAutoShots(doc, e.currentTarget.checked)}
				disabled={readOnly}
			/>Use captured pictures</label
		>
		<InfoTip label="Captured pictures">
			A captured picture is a screenshot of a rule's feature in play, taken by the pipeline in the
			game's own art. While this is on, a rule that has one shows it by default in place of its
			symbol, large and above its text; the rule is tagged captured. A picture you pick for a rule,
			or removing its picture, still wins, and the reset button brings the captured one back. Off,
			every rule keeps its symbol; the captured images stay in the project, under Images.
		</InfoTip>
		{#if capturedCount !== undefined}
			<span class="muted">{capturedCount ? `${capturedCount} captured` : 'None captured yet'}</span>
		{/if}
		{@render captureControls?.()}
	</div>
	{#if rigRefs.length}<RigStills wanted={rigRefs} bind:stills={rigStills} />{/if}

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
							{@const pictureState = infoPictureState(b)}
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

								<div class="picture-row">
									<button
										type="button"
										class="pic-pick"
										class:open={picking === keyOf(b)}
										title="Change the picture drawn beside this rule"
										aria-expanded={picking === keyOf(b)}
										onclick={() => togglePicker(b)}
										disabled={readOnly}
									>
										{#if b.picture}
											<InfoPicture picture={b.picture} size={CARD_THUMB} {sources} />
											<span class="pic-name">{infoPictureName(b.picture)}</span>
											{#if pictureState === 'default'}<span class="tag">default</span>{/if}
											{#if infoPictureCaptured(b.picture, imagesByKey)}<span
													class="tag"
													title="A screenshot of this feature, taken by the pipeline">captured</span
												>{/if}
										{:else}
											<span class="pic-none"></span>
											<span class="pic-name muted">No picture</span>
										{/if}
										<span class="caret">{picking === keyOf(b) ? '▾' : '▸'}</span>
									</button>
									{#if b.picture}
										<select
											value={b.pictureSize}
											onchange={(e) =>
												setBlockPictureLayout(
													doc,
													page.id,
													b.id,
													'pictureSize',
													e.currentTarget.value as GameInfoPictureSize,
													shots,
												)}
											title="Picture size"
											aria-label="Picture size"
											disabled={readOnly}
										>
											{#each GAME_INFO_PICTURE_SIZES as size (size)}
												<option value={size}>{capitalized(size)}</option>
											{/each}
										</select>
										<select
											value={b.pictureSide}
											onchange={(e) =>
												setBlockPictureLayout(
													doc,
													page.id,
													b.id,
													'pictureSide',
													e.currentTarget.value as GameInfoPictureSide,
													shots,
												)}
											title="Where the picture sits against the text"
											aria-label="Picture side"
											disabled={readOnly}
										>
											{#each GAME_INFO_PICTURE_SIDES as side (side)}
												<option value={side}>{capitalized(side)}</option>
											{/each}
										</select>
									{/if}
									<span class="spacer"></span>
									{#if b.picture}
										<IconButton
											icon="trash"
											label="Remove the picture"
											onclick={() => setBlockPicture(doc, page.id, b.id, { kind: 'none' }, shots)}
											disabled={readOnly}
										/>
									{/if}
									{#if b.generatedPicture && pictureState !== 'default'}
										<IconButton
											icon="reset"
											label="Back to the default picture ({infoPictureName(b.generatedPicture)})"
											onclick={() => setBlockPicture(doc, page.id, b.id, undefined, shots)}
											disabled={readOnly}
										/>
									{/if}
								</div>
								{#if picking === keyOf(b)}
									<div class="picker">
										<div class="seg" role="tablist" aria-label="Picture source">
											{#each PICK_TABS as tab (tab.id)}
												<button
													type="button"
													role="tab"
													class:active={pickTab === tab.id}
													aria-selected={pickTab === tab.id}
													onclick={() => (pickTab = tab.id)}>{tab.label}</button
												>
											{/each}
										</div>
										{#if pickTab === 'symbols'}
											<div class="sym-grid">
												{#each symbols as s (s)}
													<button
														type="button"
														class="sym"
														class:sel={b.picture?.kind === 'symbol' && b.picture.id === s}
														title={s}
														onclick={() =>
															setBlockPicture(doc, page.id, b.id, { kind: 'symbol', id: s }, shots)}
														disabled={readOnly}
													>
														<InfoPicture
															picture={{ kind: 'symbol', id: s }}
															size={PICKER_THUMB}
															{sources}
														/>
														<span class="sym-name">{s}</span>
													</button>
												{/each}
											</div>
										{:else if pickTab === 'images'}
											<InfoImagePicker
												bind:images
												{projectKey}
												value={b.picture?.kind === 'image' ? b.picture.key : ''}
												used={usedImages}
												{readOnly}
												{sources}
												onSelect={(key) =>
													setBlockPicture(doc, page.id, b.id, { kind: 'image', key }, shots)}
											/>
										{:else}
											<RegionPicker
												sheets={pickSheets}
												value={b.picture?.kind === 'art' ? b.picture.key : ''}
												scoped
												placeholder="Pick a region of the project's atlases…"
												onSelect={(ref) =>
													setBlockPicture(
														doc,
														page.id,
														b.id,
														ref ? { kind: 'art', key: ref } : undefined,
														shots,
													)}
											/>
										{/if}
									</div>
								{/if}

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
				style:--title={colours.title}
				style:--heading={colours.heading}
				style:--text={colours.text}
				style:--accent={colours.accent}
				style:--dim={dim}
			>
				<div class="pv-page" style:margin-right="{frame.sideShare * 100}%">
					<div class="pv-column" bind:clientWidth={previewColumn}></div>
					{#if !shown}
						<p class="pv-hidden">Hidden — the game skips this page.</p>
					{:else}
						<h3 class="pv-title">{shown.title}</h3>
						{#if shown.kind !== 'rules'}
							<p class="pv-body muted">The {shown.kind} is drawn from the math.</p>
						{/if}
						{#each shown.blocks as block (block.id)}
							{@const layout = infoPictureLayout(block)}
							<div class="pv-block {layout.pictureSide}">
								{#if block.picture}
									{@const image =
										block.picture.kind === 'image' ? imagesByKey?.[block.picture.key] : undefined}
									<span class="pv-pic">
										<InfoPicture
											picture={block.picture}
											size={infoPictureBox(layout.pictureSize, PREVIEW_PICTURE)}
											box={image && infoImagePreviewSize(image, layout, frame, previewColumn)}
											{sources}
										/>
									</span>
								{/if}
								<div class="pv-text">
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
			</div>
			<div class="frame-pick">
				<div class="seg" role="radiogroup" aria-label="Layout the page is drawn for">
					{#each INFO_LAYOUT_KINDS as kind (kind)}
						<button
							type="button"
							role="radio"
							class:active={frameKind === kind}
							aria-checked={frameKind === kind}
							onclick={() => (frameKind = kind)}>{capitalized(kind)}</button
						>
					{/each}
				</div>
				<div
					class="frame"
					style:width="{Math.round(frame.width * frameScale)}px"
					style:height="{Math.round(frame.height * frameScale)}px"
					style:--dim={dim}
				>
					<div
						class="frame-page"
						style:bottom="{frame.hudShare * 100}%"
						style:right="{frame.sideShare * 100}%"
					>
						<span style:color={colours.title}>Info page</span>
					</div>
					{#if frame.right > 0}
						<div
							class="frame-side"
							style:bottom="{frame.hudShare * 100}%"
							style:width="{frame.sideShare * 100}%"
						>
							{#if frame.right * frameScale >= SIDE_LABEL_MIN}<span>HUD</span>{/if}
						</div>
					{/if}
					<div class="frame-hud" style:height="{frame.hudShare * 100}%">
						{#if frame.hudShare >= 0.06}<span>HUD</span>{/if}
					</div>
				</div>
				<span class="muted">{infoPageFrameCaption(frame)}</span>
			</div>
		{/snippet}

		{#snippet about()}
			The page as the coded info screen states it, with every operator figure on (sample bet range
			and credit value), in the chosen font and colours over a chequered stand-in for the game.
			Pictures are drawn at their size and side; a rig symbol is a still of its static animation.
			The frame below is one layout's default reference screen: the page's background, the strip
			left to the HUD under it and, where the page has a right edge, the strip left beside it. The
			preview stops at the same right edge for the layout picked there.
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
	.theme + .theme {
		margin-top: 8px;
	}
	.theme input[type='range'] {
		width: 96px;
	}
	.percent {
		min-width: 34px;
		font-variant-numeric: tabular-nums;
	}
	.edge {
		width: 64px;
	}
	.picture-row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: 6px;
	}
	.picture-row select {
		font-size: 11px;
	}
	.pic-pick {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		max-width: 100%;
		padding: 2px 6px 2px 2px;
		border: 1px solid #2a2a33;
		border-radius: 6px;
		background: #16161c;
		color: #d8d8e2;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}
	.pic-pick:hover:not(:disabled),
	.pic-pick.open {
		border-color: #7ee0c0;
	}
	.pic-pick:disabled {
		cursor: default;
	}
	.pic-name {
		max-width: 150px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.pic-none {
		width: 32px;
		height: 32px;
		box-sizing: border-box;
		border: 1px dashed #2a2a33;
		border-radius: 4px;
	}
	.caret {
		color: #777;
	}
	.picker {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin-top: 6px;
		padding: 8px;
		border: 1px solid #2a2a33;
		border-radius: 6px;
		background: #0e0e13;
	}
	.seg {
		display: inline-flex;
		align-self: flex-start;
		border: 1px solid #2a2a33;
		border-radius: 6px;
		overflow: hidden;
	}
	.seg button {
		padding: 3px 10px;
		border: none;
		border-right: 1px solid #2a2a33;
		background: #16161c;
		color: #9a9aa8;
		font: inherit;
		font-size: 11px;
		cursor: pointer;
	}
	.seg button:last-child {
		border-right: none;
	}
	.seg button.active {
		background: #1d3a32;
		color: #7ee0c0;
	}
	.sym-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(56px, 1fr));
		gap: 4px;
		max-height: 240px;
		overflow-y: auto;
	}
	.sym {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		padding: 4px;
		border: 1px solid #2a2a33;
		border-radius: 4px;
		background: #16161c;
		color: #aaa;
		cursor: pointer;
	}
	.sym:hover:not(:disabled) {
		border-color: #444;
	}
	.sym.sel,
	.sym.sel:hover:not(:disabled) {
		border-color: #7ee0c0;
		background: #14261f;
	}
	.sym-name {
		max-width: 52px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 9px;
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
		overflow: hidden;
		border: 1px solid #1d1d26;
		border-radius: 8px;
		background: repeating-conic-gradient(#4a4a5c 0% 25%, #6c6c84 0% 50%) 0 0 / 20px 20px;
		color: var(--text);
	}
	/* The page itself: it scrolls and carries the dim, so both stop at the page's right edge. */
	.pv-page {
		max-height: 560px;
		overflow-y: auto;
		padding: 14px 16px;
		background: var(--dim);
	}
	/* Measures the rules column (the page inside its padding) and takes no room. */
	.pv-column {
		height: 0;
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
	.pv-block.right {
		flex-direction: row-reverse;
	}
	.pv-block.above {
		flex-direction: column;
		align-items: center;
	}
	.pv-block.above .pv-text {
		align-self: stretch;
	}
	.pv-pic {
		flex: none;
	}
	/* The thumbnails' own dark box would cut a hole in the page's background. */
	.pv-pic :global(canvas),
	.pv-pic :global(img) {
		background: transparent;
	}
	.pv-text {
		flex: 1;
		min-width: 0;
	}
	.pv-head {
		font-weight: 700;
		font-size: 12px;
		color: var(--heading);
	}
	.pv-body {
		font-size: 12px;
		line-height: 1.45;
	}
	.frame-pick {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
		margin-top: 10px;
	}
	.frame {
		position: relative;
		overflow: hidden;
		border: 1px solid #2a2a33;
		border-radius: 4px;
		background: repeating-conic-gradient(#4a4a5c 0% 25%, #6c6c84 0% 50%) 0 0 / 12px 12px;
	}
	.frame-page,
	.frame-side,
	.frame-hud {
		position: absolute;
		display: grid;
		place-items: center;
		font-size: 10px;
	}
	.frame-page {
		top: 0;
		left: 0;
		background: var(--dim);
	}
	.frame-side,
	.frame-hud {
		box-sizing: border-box;
		background: rgba(10, 10, 16, 0.55);
		color: #d8d8e2;
	}
	.frame-side {
		top: 0;
		right: 0;
		border-left: 1px dashed #7ee0c0;
	}
	.frame-side span {
		writing-mode: vertical-rl;
	}
	.frame-hud {
		left: 0;
		right: 0;
		bottom: 0;
		border-top: 1px dashed #7ee0c0;
	}
	.pv-hidden {
		font-size: 12px;
		color: #6f6f7d;
	}
</style>
