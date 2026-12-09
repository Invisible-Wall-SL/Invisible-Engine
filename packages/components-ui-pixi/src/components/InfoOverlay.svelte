<script lang="ts">
	import { Container, Sprite, Text, Rectangle, RigProvider, RigTrack } from 'pixi-svelte';
	import { FadeContainer } from 'components-pixi';
	import { MainContainer } from 'components-layout';
	import { getContextLayout } from 'utils-layout';
	import { openInfoModal, stateModal, stateI18nDerived } from 'state-shared';
	import { buildPayTableRows } from 'utils-shared/paytable';
	import {
		INFO_PICTURE_SCALE,
		clampInfoPage,
		fitInfoImage,
		infoBlockHeading,
		infoImageBox,
		infoListFootInset,
		infoModalOf,
		infoPageBottom,
		infoPageColours,
		infoPageEdgeX,
		infoPageFootY,
		infoPageRight,
		infoPagesFor,
		infoPictureLayout,
		infoShot,
		parseScopedFrameRef,
		stepInfoPage,
	} from 'engine-layout';

	import type { InfoBlock, InfoManifest, InfoSection, InfoSymbolIcon } from '../types';
	import InfoPaylineGrid from './InfoPaylineGrid.svelte';

	type Props = {
		manifest: InfoManifest;
		/** The page on screen, bindable so a game's authored info screens follow the same cursor. */
		page?: number;
		/** Pages an authored info screen draws (by section id): this overlay draws nothing on them. */
		authored?: ReadonlySet<string>;
	};
	let { page = $bindable(0), ...props }: Props = $props();

	// Translate any string through the active locale catalog (falls back to the
	// English key when no translation is loaded). Page titles live in the shared
	// components-ui-pixi catalog; per-game rule strings live in the game catalog.
	const tr = (value: string) => stateI18nDerived.translate(value);
	/** `MAX WIN — 5,000× BET`: the translated heading, then the block's figure, if it has one. */
	const headingOf = (block: InfoBlock) => infoBlockHeading(block, tr);

	// Screenshot mode (?screenshotLines=1): draw the red payline overlay and
	// expose a deterministic hook for the automated screenshot pipeline. Never
	// active in normal play.
	const screenshotMode =
		typeof location !== 'undefined' &&
		new URLSearchParams(location.search).get('screenshotLines') === '1';
	$effect(() => {
		if (!screenshotMode || typeof window === 'undefined') return;
		(window as unknown as { __info?: unknown }).__info = {
			open: (name: 'payTable' | 'gameRules' | null) =>
				name ? openInfoModal(name) : (stateModal.modal = null),
			page: (n: number) => (page = n),
			scroll: (y: number) => scrollTo(y),
			scrollMax: () => rules?.max ?? 0,
			// Each rule's place in the list and its picture's room, in design px.
			rules: () =>
				rules?.items.map(({ key, y, height, boxW, boxH }) => ({ key, y, height, boxW, boxH })) ??
				[],
		};
	});

	const { stateLayoutDerived } = getContextLayout();

	// Two entry points share this overlay, over the pages in their resolved order (`infoPagesFor`,
	// shared with the game's authored info screens): the PAYTABLE button (modal 'payTable') opens the
	// paytable page(s), the INFO button (modal 'gameRules') every other page; each opens on its first.
	const modalName = $derived(stateModal.modal?.name);
	const modal = $derived(infoModalOf(modalName));
	const isInfo = $derived(modal === 'gameRules');
	// Re-read on every open and close: the manifest's accessors resolve the live config, which lands
	// after boot (a close keeps the pages, so the fade-out still shows them).
	const sections = $derived.by((): InfoSection[] => {
		void modalName;
		return props.manifest.sections;
	});
	const symbols = $derived.by((): Record<string, InfoSymbolIcon> => {
		void modalName;
		return props.manifest.symbols;
	});
	const pages = $derived(infoPagesFor(sections, isInfo ? 'gameRules' : 'payTable'));

	// open at the button's first page whenever the modal opens, closes, or switches button
	$effect(() => {
		modalName;
		page = 0;
	});
	// The cursor as every reader shows it (`clampInfoPage`), so the game's authored screens agree.
	const shownPage = $derived(clampInfoPage(page, pages.length));
	const current = $derived(pages[shownPage]);
	// A page an authored screen draws is the screen's alone: this overlay fades out while it shows.
	const show = $derived(modal !== undefined && !(current && props.authored?.has(current.id)));

	const rows = $derived(buildPayTableRows(props.manifest.paytable, props.manifest.numLines));

	const t = $derived(props.manifest.theme ?? {});
	const font = $derived(t.fontFamily ?? 'proxima-nova');
	const accent = $derived(t.accentColor ?? 0xffd24a);
	const colours = $derived(infoPageColours(t));
	const titleColor = $derived(colours.titleColor ?? accent);
	const headingColor = $derived(colours.headingColor ?? accent);
	const textColor = $derived(t.textColor ?? 0xffffff);
	const dimColor = $derived(t.dimColor ?? 0x000000);
	const dimAlpha = $derived(t.dimAlpha ?? 0.92);

	const stacked = $derived(['portrait', 'almostSquare'].includes(stateLayoutDerived.layoutType()));
	const symCols = $derived(stacked ? 2 : 3);
	const plCols = $derived(stacked ? 2 : 5);

	const std = $derived(stateLayoutDerived.mainLayoutStandard());
	// Where the page and its dim stop: `info.theme.bottom` for this layout, else just above the whole
	// stock HUD (its buttons and its readouts).
	const pageBottom = $derived(
		infoPageBottom(t.bottom, stateLayoutDerived.layoutKind(), std.height),
	);
	const barTopStd = $derived(std.height - pageBottom);
	// Where the page stops on its right (`info.theme.right`; left of the stock HUD's side column on
	// landscape, nowhere on the other layouts): the dim, the content and the page's own buttons all
	// lay out in `pageWidth`, so what stands right of it shows and takes its own presses. Type and
	// button SIZES stay the layout's, so a narrower page does not shrink them.
	const pageRight = $derived(infoPageRight(t.right, stateLayoutDerived.layoutKind(), std.width));
	const pageWidth = $derived(std.width - pageRight);
	const contentTop = $derived(std.height * 0.15);
	const contentBottom = $derived(barTopStd - infoListFootInset(std.height));

	// Rig icons contain-fit the SAME box as sprites, but their bounds are tight to the art
	// (no transparent padding), so at an equal box they read bigger than a padded sprite. This
	// factor (< 1) shrinks the rig box to sit visually among the sprite icons — the paytable
	// twin of the reel's SYMBOL_RIG_FILL, kept local so this shared component stays game-agnostic.
	const RIG_ICON_FILL = 0.55;

	// ---- rules page: blocks top to bottom at a fixed size, scrolled when they overflow ----
	// The sizes follow the page width only — never the block count — so a long page scrolls
	// rather than shrinking its text.
	const headSize = $derived(std.width * (stacked ? 0.042 : 0.02));
	const bodySize = $derived(std.width * (stacked ? 0.034 : 0.016));
	const iconBox = $derived(headSize * 2.6);
	const rulesLeft = $derived(pageWidth * 0.1);
	const rulesWidth = $derived(pageWidth * 0.8);

	/** Each Text's laid-out height (wrapping included), reported by the Text itself. */
	const measured: Record<string, number> = $state({});
	const measure =
		(key: string) =>
		({ height }: { width: number; height: number }) => {
			measured[key] = height;
		};

	/** A block's picture as the overlay draws it: a symbol's static art; an atlas region looked up by
	 *  its scoped key with the bare region as the fallback (as a layout sprite resolves one); or an
	 *  info image the game ships, with its file's size (one it does not ship is no picture). */
	type Picture =
		| InfoSymbolIcon
		| { type: 'sprite'; assetKey: string; fallbackKey?: string; image?: { w: number; h: number } };
	const pictureOf = (block: InfoBlock): Picture | undefined => {
		const picture = block.picture;
		if (picture?.kind === 'symbol') return symbols[picture.id];
		if (picture?.kind === 'image') {
			const shot = infoShot(picture.key);
			return shot && { type: 'sprite', assetKey: shot.assetKey, image: shot };
		}
		if (picture?.kind !== 'art') return undefined;
		return { type: 'sprite', assetKey: picture.key, fallbackKey: parseScopedFrameRef(picture.key).region }; // prettier-ignore
	};

	type RuleItem = { block: InfoBlock; key: string; y: number; textX: number; textY: number; wrap: number; head: number; height: number; picture?: Picture; boxW: number; boxH: number; picX: number; picY: number }; // prettier-ignore
	const rules = $derived.by(() => {
		if (current?.kind !== 'rules') return null;
		const gap = bodySize * 1.4;
		const view = contentBottom - contentTop;
		let y = 0;
		const items = current.blocks.map((block): RuleItem => {
			const key = `${current.id}/${block.id}`;
			const picture = pictureOf(block);
			const { pictureSize, pictureSide } = infoPictureLayout(block);
			// A symbol or an atlas region fills a square of the picture's size; an image its own box,
			// from the file's size in the index — the same before and after the file loads.
			const square = picture ? iconBox * INFO_PICTURE_SCALE[pictureSize] : 0;
			const image = picture && 'image' in picture ? picture.image : undefined;
			const fitted = image
				? fitInfoImage(image, infoImageBox(pictureSide, pictureSize, rulesWidth, view))
				: { w: square, h: square };
			const boxW = fitted.w;
			const boxH = fitted.h;
			const above = pictureSide === 'above';
			const indent = picture && !above ? boxW + headSize * 0.8 : 0;
			const wrap = rulesWidth - indent;
			const head = measured[`${key}/h`] ?? headSize * 1.25;
			const estimatedBody = Math.ceil((block.body.length * bodySize * 0.5) / wrap) * bodySize * 1.3;
			const body = measured[`${key}/b`] ?? estimatedBody;
			const text = head + headSize * 0.35 + body;
			const lift = picture && above ? boxH + headSize * 0.4 : 0;
			const height = above ? lift + text : Math.max(boxH, text);
			const picX = above
				? rulesLeft + rulesWidth / 2
				: pictureSide === 'right'
					? rulesLeft + rulesWidth - boxW / 2
					: rulesLeft + boxW / 2;
			const textX = pictureSide === 'left' ? rulesLeft + indent : rulesLeft;
			const item = { block, key, y, textX, textY: y + lift, wrap, head, height, picture, boxW, boxH, picX, picY: y + boxH / 2 }; // prettier-ignore
			y += height + gap;
			return item;
		});
		const total = Math.max(0, y - gap);
		return { items, total, view, max: Math.max(0, total - view) };
	});

	let scroll = $state(0);
	const scrollTo = (y: number) => (scroll = Math.min(Math.max(0, y), rules?.max ?? 0));
	// back to the top on every page change, and kept in range when the page or layout resizes
	$effect(() => {
		modalName;
		current?.id;
		scroll = 0;
	});
	$effect(() => {
		if (rules && scroll > rules.max) scroll = rules.max;
	});
	let drag: { from: number; scroll: number } | null = null;
</script>

<FadeContainer {show}>
	{@const ch = stateLayoutDerived.canvasSizes().height}
	{@const cw = stateLayoutDerived.canvasSizes().width}
	{@const barTopCanvas = infoPageFootY(ch, std, pageBottom)}

	<!-- Dim only down to the control bar, and across to the page's right edge when it has one;
	     non-interactive so the bet controls underneath stay visible and usable while the info page
	     is open. -->
	<Rectangle
		eventMode="none"
		x={0}
		y={0}
		width={Math.max(infoPageEdgeX(cw, std, pageRight), 0)}
		height={Math.max(barTopCanvas, 0)}
		backgroundColor={dimColor}
		backgroundAlpha={dimAlpha}
	/>

	<MainContainer standard>
		{@const W = pageWidth}
		{@const S = std.width}

		<Container eventMode="none">
			<Text
				x={W * 0.5}
				y={std.height * 0.05}
				anchor={0.5}
				text={current ? tr(current.title) : ''}
				style={{
					fontFamily: font,
					fontSize: Math.min(S * 0.06, props.manifest.symbolSize * 0.6),
					fontWeight: '700',
					fill: titleColor,
				}}
			/>
			{#if pages.length > 1}
				<Text
					x={W * 0.5}
					y={std.height * 0.095}
					anchor={0.5}
					text={`${shownPage + 1} / ${pages.length}`}
					style={{ fontFamily: font, fontSize: S * 0.02, fontWeight: '600', fill: 0xaaaaaa }}
				/>
			{/if}
		</Container>

		{#if current?.kind === 'paytable'}
			<!-- ===== PAYTABLE ===== -->
			{@const nRows = Math.ceil(rows.length / symCols)}
			{@const cellW = W / symCols}
			{@const cellH = (contentBottom - contentTop) / nRows}
			{@const colPad = cellW * 0.07}
			{@const iconBox = Math.min(cellW * 0.22, cellH * 0.72)}
			{@const fontSize = Math.min(cellW * 0.07, cellH * 0.15)}
			{@const lineH = fontSize * 1.35}

			<Container eventMode="none">
				{#each rows as row, i}
					{@const col = i % symCols}
					{@const r = Math.floor(i / symCols)}
					{@const cellX = cellW * col}
					{@const cy = contentTop + cellH * r + cellH * 0.5}
					{@const iconX = cellX + colPad + iconBox * 0.5}
					{@const textX = cellX + colPad + iconBox + cellW * 0.05}
					{@const blockTop = cy - ((row.payouts.length - 1) / 2) * lineH}
					{@const icon = symbols[row.symbol]}

					{#if icon}
						{#if icon.type === 'sprite'}
							<!-- Contain-fit to a uniform square box (aspect preserved), matching the reel's
							     art-driven fit. sizeRatios is vestigial for the reel now, so multiplying by
							     it here made symbols render at wildly different sizes. -->
							<Sprite
								key={icon.assetKey}
								anchor={0.5}
								x={iconX}
								y={cy}
								width={iconBox}
								height={iconBox}
								contain
							/>
						{:else}
							<!-- Contain-fit the rig's bounds to the box (with the rig-only shrink), centred on
							     (iconX, cy) like the reel's SymbolRigMain — WITHOUT `fit="contain"` + a width
							     cap the poster rigs rendered ~3x the sprites and clipped off the left edge. -->
							<RigProvider
								key={icon.assetKey}
								anchor={0.5}
								x={iconX}
								y={cy}
								width={iconBox * RIG_ICON_FILL}
								height={iconBox * RIG_ICON_FILL}
								fit="contain"
							>
								<RigTrack trackIndex={0} animationName={icon.animationName ?? ''} loop={true} />
							</RigProvider>
						{/if}
					{/if}

					{#each row.payouts as p, j}
						<Text
							x={textX}
							y={blockTop + j * lineH}
							anchor={{ x: 0, y: 0.5 }}
							text={`x${p.occurs}   ${p.amountText}`}
							style={{ fontFamily: font, fontSize, fontWeight: '600', fill: textColor }}
						/>
					{/each}
				{/each}
			</Container>
		{:else if current?.kind === 'paylines'}
			<!-- ===== PAYLINES ===== -->
			{@const nGridRows = Math.ceil(props.manifest.paylines.length / plCols)}
			{@const colW = W / plCols}
			{@const rowH = (contentBottom - contentTop) / nGridRows}
			{@const cell = Math.min(colW * 0.15, rowH * 0.26)}

			<Container eventMode="none">
				{#each props.manifest.paylines as line, i}
					{@const col = i % plCols}
					{@const r = Math.floor(i / plCols)}
					{@const gridX = col * colW + colW * 0.22}
					{@const gridY = contentTop + r * rowH + (rowH - cell * props.manifest.numRows) / 2}
					{@const lineColor = props.manifest.paylineColors?.[i] ?? accent}
					<InfoPaylineGrid
						{line}
						rows={props.manifest.numRows}
						x={gridX}
						y={gridY}
						{cell}
						label={`${i + 1}`}
						accentColor={lineColor}
						fontFamily={font}
						showLine={screenshotMode}
					/>
				{/each}
			</Container>
		{:else if rules}
			<!-- ===== RULES ===== -->
			{@const barX = rulesLeft + rulesWidth + W * 0.025}
			{@const barW = Math.max(4, S * 0.004)}

			<Container y={contentTop}>
				<Rectangle isMask width={W} height={rules.view} />
				<!-- The scroll surface: wheel and drag/touch, live only when the page overflows so a page
				     that fits stays click-through like every other info page. -->
				<Rectangle
					eventMode={rules.max > 0 ? 'static' : 'none'}
					width={W}
					height={rules.view}
					backgroundAlpha={0}
					onwheel={(e) => scrollTo(scroll + e.deltaY / std.scale)}
					onpointerdown={(e) => (drag = { from: e.global.y, scroll })}
					onglobalpointermove={(e) => {
						if (drag) scrollTo(drag.scroll - (e.global.y - drag.from) / std.scale);
					}}
					onpointerup={() => (drag = null)}
					onpointerupoutside={() => (drag = null)}
				/>
				<Container eventMode="none" y={-scroll}>
					{#each rules.items as item (item.key)}
						{#if item.picture}
							{#if item.picture.type === 'sprite'}
								<Sprite
									key={item.picture.assetKey}
									fallbackKey={'fallbackKey' in item.picture ? item.picture.fallbackKey : undefined}
									anchor={0.5}
									x={item.picX}
									y={item.picY}
									width={item.boxW}
									height={item.boxH}
									contain
								/>
							{:else}
								<RigProvider
									key={item.picture.assetKey}
									anchor={0.5}
									x={item.picX}
									y={item.picY}
									width={item.boxW * RIG_ICON_FILL}
									height={item.boxH * RIG_ICON_FILL}
									fit="contain"
								>
									<RigTrack
										trackIndex={0}
										animationName={item.picture.animationName ?? ''}
										loop={true}
									/>
								</RigProvider>
							{/if}
						{/if}
						<Text
							x={item.textX}
							y={item.textY}
							anchor={{ x: 0, y: 0 }}
							text={headingOf(item.block)}
							style={{
								fontFamily: font,
								fontSize: headSize,
								fontWeight: '700',
								fill: headingColor,
								wordWrap: true,
								wordWrapWidth: item.wrap,
								breakWords: true,
							}}
							onresize={measure(`${item.key}/h`)}
						/>
						<Text
							x={item.textX}
							y={item.textY + item.head + headSize * 0.35}
							anchor={{ x: 0, y: 0 }}
							text={tr(item.block.body)}
							style={{
								fontFamily: font,
								fontSize: bodySize,
								fontWeight: '500',
								fill: textColor,
								wordWrap: true,
								wordWrapWidth: item.wrap,
								breakWords: true,
								lineHeight: bodySize * 1.3,
							}}
							onresize={measure(`${item.key}/b`)}
						/>
					{/each}
				</Container>
				{#if rules.max > 0}
					{@const thumbH = Math.max(rules.view * (rules.view / rules.total), rules.view * 0.08)}
					<Rectangle
						eventMode="none"
						x={barX}
						y={0}
						width={barW}
						height={rules.view}
						borderRadius={barW / 2}
						backgroundColor={textColor}
						backgroundAlpha={0.15}
					/>
					<Rectangle
						eventMode="none"
						x={barX}
						y={(scroll / rules.max) * (rules.view - thumbH)}
						width={barW}
						height={thumbH}
						borderRadius={barW / 2}
						backgroundColor={accent}
						backgroundAlpha={0.9}
					/>
				{/if}
			</Container>
		{/if}

		{#if show}
			{@const cb = Math.min(S * 0.05, 90)}
			{@const navY = (contentTop + contentBottom) / 2}
			{@const navR = Math.min(S * 0.04, 70)}

			<!-- close -->
			<Rectangle
				eventMode="static"
				cursor="pointer"
				onpointerup={() => (stateModal.modal = null)}
				x={W - cb * 1.5}
				y={std.height * 0.03}
				width={cb}
				height={cb}
				borderRadius={cb * 0.2}
				backgroundColor={dimColor}
				backgroundAlpha={0.6}
				borderColor={accent}
				borderWidth={2}
			/>
			<Text
				eventMode="none"
				x={W - cb * 1.5 + cb / 2}
				y={std.height * 0.03 + cb / 2}
				anchor={0.5}
				text="✕"
				style={{ fontFamily: font, fontSize: cb * 0.5, fontWeight: '700', fill: textColor }}
			/>

			<!-- prev -->
			{#if shownPage > 0}
				<Rectangle
					eventMode="static"
					cursor="pointer"
					onpointerup={() => (page = stepInfoPage(shownPage, -1, pages.length))}
					x={W * 0.01}
					y={navY - navR}
					width={navR}
					height={navR * 2}
					borderRadius={navR * 0.3}
					backgroundColor={dimColor}
					backgroundAlpha={0.5}
					borderColor={accent}
					borderWidth={2}
				/>
				<Text
					eventMode="none"
					x={W * 0.01 + navR / 2}
					y={navY}
					anchor={0.5}
					text="‹"
					style={{ fontFamily: font, fontSize: navR, fontWeight: '700', fill: textColor }}
				/>
			{/if}

			<!-- next -->
			{#if shownPage < pages.length - 1}
				<Rectangle
					eventMode="static"
					cursor="pointer"
					onpointerup={() => (page = stepInfoPage(shownPage, 1, pages.length))}
					x={W * 0.99 - navR}
					y={navY - navR}
					width={navR}
					height={navR * 2}
					borderRadius={navR * 0.3}
					backgroundColor={dimColor}
					backgroundAlpha={0.5}
					borderColor={accent}
					borderWidth={2}
				/>
				<Text
					eventMode="none"
					x={W * 0.99 - navR / 2}
					y={navY}
					anchor={0.5}
					text="›"
					style={{ fontFamily: font, fontSize: navR, fontWeight: '700', fill: textColor }}
				/>
			{/if}
		{/if}
	</MainContainer>
</FadeContainer>
