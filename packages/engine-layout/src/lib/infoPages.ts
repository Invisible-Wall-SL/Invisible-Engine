import {
	INFO_PICTURE_SCALE,
	infoPictureLayout,
	type GameInfoPictureLayout,
	type GameInfoPictureRef,
} from 'game-config';

import {
	INFO_RULE_BLOCK_WIDTH,
	INFO_RULE_ICON_SIZE,
	INFO_RULE_IMAGE_VIEW,
	INFO_RULE_PICTURE_GAP,
	INFO_RULE_TEXT_X,
} from './infoRuleCard';
import { fitInfoImage, infoImageBox, infoShot, type InfoImageSize } from './infoShots';
import type { RepeaterItem } from './registerRepeaterSources';

// The page's height and width and a picture's size and side are `game-config`'s (one home, read by
// `/config` too); re-exported for the coded overlay, which reads the info pages through this module.
export { INFO_PICTURE_SCALE, infoPageBottom, infoPageRight, infoPictureLayout } from 'game-config';

/**
 * The in-game info screen's PAGES — which pages each button opens, in what order, where it opens,
 * and how prev / next step — plus the repeater items the authored info screens draw
 * (`docs/design/game-info-pages.md` §4). ONE home for the sequencing, read by both the coded
 * `components-ui-pixi` `InfoOverlay` and the game's `<InfoScreens>` takeover, so an authored page
 * and a coded page can never disagree about which page is on screen. Pure and Svelte-free.
 */

/** The two modals that open the info screen: the PAYTABLE button and the INFO button. */
export type InfoModal = 'payTable' | 'gameRules';

/** The page shape the sequencing reads (`game-config`'s `GameInfoSection`, the overlay's `InfoSection`). */
export interface InfoPageLike {
	id: string;
	kind: string;
}

/** The info modal `name` names, or `undefined` for any other modal (or none). */
export function infoModalOf(name: string | undefined | null): InfoModal | undefined {
	return name === 'payTable' || name === 'gameRules' ? name : undefined;
}

/**
 * The pages a button opens, in resolved order: PAYTABLE → the paytable page(s); INFO → every other
 * page. A button whose pages are all hidden opens the other button's instead.
 */
export function infoPagesFor<S extends InfoPageLike>(
	sections: readonly S[],
	modal: InfoModal,
): S[] {
	const paytablePages = sections.filter((s) => s.kind === 'paytable');
	const infoPages = sections.filter((s) => s.kind !== 'paytable');
	const [mine, theirs] =
		modal === 'gameRules' ? [infoPages, paytablePages] : [paytablePages, infoPages];
	return mine.length ? mine : theirs;
}

/** `page` kept on the `count` pages: the cursor every reader shows (a button opens on page 0). */
export function clampInfoPage(page: number, count: number): number {
	return Math.min(Math.max(0, Math.floor(page)), Math.max(0, count - 1));
}

/** The page on screen for cursor `page`, or `undefined` when there are none. */
export function infoPageAt<S>(pages: readonly S[], page: number): S | undefined {
	return pages[clampInfoPage(page, pages.length)];
}

/** `page` stepped by `delta`, kept on the `count` pages (prev on the first and next on the last stay). */
export function stepInfoPage(page: number, delta: number, count: number): number {
	return clampInfoPage(page + delta, count);
}

// ─── The page's foot and colours ─────────────────────────────────────────────────────────────────

/**
 * The window y where the info page stops: `bottom` design px (`infoPageBottom`) up from the foot of
 * the standard layout, which sits centred in a `canvasHeight`-tall window at `standard.scale`. ONE
 * line for the coded overlay's dim and content and for the clip `<InfoScreens>` puts on an authored
 * screen, so neither draws under the HUD band.
 */
export function infoPageFootY(
	canvasHeight: number,
	standard: { height: number; scale: number },
	bottom: number,
): number {
	return canvasHeight / 2 + (standard.height / 2 - bottom) * standard.scale;
}

/**
 * The window x where the info page stops on its right: `right` design px (`infoPageRight`) in from
 * the right edge of the standard layout, which sits centred in a `canvasWidth`-wide window at
 * `standard.scale` — {@link infoPageFootY}'s twin across. `right` 0 is NO right edge: the window's
 * own, so the page reaches over any room beside the layout exactly as it did before there was one.
 */
export function infoPageEdgeX(
	canvasWidth: number,
	standard: { width: number; scale: number },
	right: number,
): number {
	return right > 0 ? canvasWidth / 2 + (standard.width / 2 - right) * standard.scale : canvasWidth;
}

/**
 * How far above the page's foot the page's content stops, in design px of a `height`-tall standard
 * layout: a breathing gap only — the page's default foot is already above the whole stock HUD
 * (`game-config` `INFO_PAGE_DEFAULT_BOTTOM`), so nothing of the bar rises into the page. The coded
 * page's grids and rules list and the seeded screens' lists share it.
 */
export function infoListFootInset(height: number): number {
	return height * 0.01;
}

/** The colours of `info.theme` the fallbacks below read, as numbers. */
export interface InfoThemeColours {
	titleColor?: number;
	accentColor?: number;
	headingColor?: number;
}

/**
 * `info.theme`'s title and rule-heading colours with their fallbacks applied — the title falls back
 * to the accent, a heading to the title — for the coded overlay, the `infoBlocks:*` items and the
 * seeds alike. A colour still `undefined` is one the config sets nowhere: the reader's own default
 * (the overlay's gold, the card's `headingColor` param).
 */
export function infoPageColours(theme: InfoThemeColours | undefined): {
	titleColor?: number;
	headingColor?: number;
} {
	const titleColor = theme?.titleColor ?? theme?.accentColor;
	return { titleColor, headingColor: theme?.headingColor ?? titleColor };
}

/** `2 / 5` — the page indicator, empty for a single page (the coded overlay draws none then). */
export function infoPageIndicator(page: number, count: number): string {
	return count > 1 ? `${page + 1} / ${count}` : '';
}

// ─── Repeater sources ────────────────────────────────────────────────────────────────────────────

/** One paying symbol per item: `iconKey`/`iconRig`/`iconAnimation`, `symbol`, `payouts`, `pay5`…`pay2`. */
export const INFO_PAYTABLE_SOURCE = 'infoPaytable';
/** One payline per item: `index`, `pattern`, `rows`, `color`. */
export const INFO_PAYLINES_SOURCE = 'infoPaylines';
/**
 * The blocks of ONE info page: `infoBlocks:<sectionId>`. A repeater is keyed by source name alone,
 * so the page is part of the name — the seed of a page writes its own, and the game registers the
 * family once (`registerRepeaterSourceFamily`), answering any page id.
 */
export const INFO_BLOCKS_SOURCE = 'infoBlocks';

/** The repeater source of info page `sectionId`'s blocks. */
export function infoBlocksSource(sectionId: string): string {
	return `${INFO_BLOCKS_SOURCE}:${sectionId}`;
}

/** The counts a paytable row's `pay<N>` values cover. */
export const INFO_PAY_COUNTS = [5, 4, 3, 2] as const;

/** A symbol's static art: a sprite region, or a rig bundle and its animation. */
export interface InfoIconLike {
	type: 'sprite' | 'spine';
	assetKey: string;
	animationName?: string;
}

/** `iconKey` (a sprite) or `iconRig` + `iconAnimation` (a rig); every key present, empty when unused. */
function iconValues(icon: InfoIconLike | undefined): Record<string, string> {
	return {
		iconKey: icon?.type === 'sprite' ? icon.assetKey : '',
		iconRig: icon?.type === 'spine' ? icon.assetKey : '',
		iconAnimation: icon?.type === 'spine' ? (icon.animationName ?? '') : '',
	};
}

/** One paytable row: `utils-shared`'s `PayoutRow` (highest count first, amounts at the current bet). */
export interface InfoPayRowLike {
	symbol: string;
	payouts: { occurs: number; amountText: string }[];
}

/** The paytable as items — the coded page's `x5   $1.00` lines joined, and each count on its own. */
export function infoPaytableItems(
	rows: readonly InfoPayRowLike[],
	icons: Record<string, InfoIconLike>,
): RepeaterItem[] {
	return rows.map((row) => {
		const pays = Object.fromEntries(
			INFO_PAY_COUNTS.map((n) => [
				`pay${n}`,
				row.payouts.find((p) => p.occurs === n)?.amountText ?? '',
			]),
		);
		return {
			key: row.symbol,
			values: {
				symbol: row.symbol,
				...iconValues(icons[row.symbol]),
				payouts: row.payouts.map((p) => `x${p.occurs}   ${p.amountText}`).join('\n'),
				...pays,
			},
		};
	});
}

/** `#rrggbb` or a number as a colour number; anything else ⇒ `fallback`. */
function colourOf(value: string | number | undefined, fallback: number): number {
	if (typeof value === 'number') return value;
	if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value))
		return Number.parseInt(value.slice(1), 16);
	return fallback;
}

/**
 * The paylines as items: `index` (1-based, as text), `pattern` (the row per reel, `1,0,0,0,1`),
 * `rows` (the board's rows) and `color` (the line's authored colour, else `accent`).
 */
export function infoPaylineItems(
	lines: readonly (readonly number[])[],
	colors: readonly (string | number | undefined)[] | undefined,
	rows: number,
	accent: number,
): RepeaterItem[] {
	return lines.map((line, i) => ({
		key: String(i + 1),
		values: {
			index: String(i + 1),
			pattern: line.join(','),
			rows,
			color: colourOf(colors?.[i], accent),
		},
	}));
}

/** The block shape the rules items read (`game-config`'s `GameInfoBlock`). */
export interface InfoBlockLike extends GameInfoPictureLayout {
	id: string;
	heading: string;
	body: string;
	picture?: GameInfoPictureRef;
	figure?: { value: string; unit?: string };
}

/**
 * `MAX WIN — 5,000× BET`: the translated heading, then the block's figure (its value as given, its
 * unit translated) — exactly what the coded rules page prints.
 */
export function infoBlockHeading(block: InfoBlockLike, tr: (text: string) => string): string {
	const { heading, figure } = block;
	return figure
		? [tr(heading), '—', figure.value, ...(figure.unit ? [tr(figure.unit)] : [])].join(' ')
		: tr(heading);
}

// ─── The `infoRuleBlock` card's geometry ─────────────────────────────────────────────────────────

export * from './infoRuleCard';

/**
 * Where the card draws a block's picture and text, as OFFSETS from its authored pose (a medium
 * picture on the left, the text right of it) — what its value bindings add: `pictureX` /
 * `pictureY` / `pictureScale` move and size the picture, `textX` / `textY` move both texts and
 * `textWidth` is their wrap width. No picture ⇒ the text takes the whole width.
 *
 * `pictured` is `true` for a symbol's art or an atlas region — a square box of the picture's size —
 * or an info image's file size: the image is fitted in its own box ({@link infoImageBox}, against
 * the card's width and `INFO_RULE_IMAGE_VIEW`), and `pictureScale` makes the card's square picture
 * box as long as the fitted image's longer edge, so the card's aspect-keeping sprite draws exactly
 * that.
 */
export function infoRuleBlockLayout(
	block: GameInfoPictureLayout & { picture?: GameInfoPictureRef },
	pictured: boolean | InfoImageSize,
): Record<'pictureX' | 'pictureY' | 'pictureScale' | 'textX' | 'textY' | 'textWidth', number> {
	if (!pictured) {
		return { pictureX: 0, pictureY: 0, pictureScale: 1, textX: -INFO_RULE_TEXT_X, textY: 0, textWidth: INFO_RULE_BLOCK_WIDTH }; // prettier-ignore
	}
	const { pictureSize, pictureSide } = infoPictureLayout(block);
	const scale = INFO_PICTURE_SCALE[pictureSize];
	const box =
		pictured === true
			? { w: INFO_RULE_ICON_SIZE * scale, h: INFO_RULE_ICON_SIZE * scale }
			: fitInfoImage(
					pictured,
					infoImageBox(pictureSide, pictureSize, INFO_RULE_BLOCK_WIDTH, INFO_RULE_IMAGE_VIEW),
				);
	const pictureScale = pictured === true ? scale : Math.max(box.w, box.h) / INFO_RULE_ICON_SIZE;
	const rest = INFO_RULE_ICON_SIZE / 2;
	const beside = INFO_RULE_BLOCK_WIDTH - box.w - INFO_RULE_PICTURE_GAP;
	const pictureY = box.h / 2 - rest;
	if (pictureSide === 'above') {
		return { pictureX: INFO_RULE_BLOCK_WIDTH / 2 - rest, pictureY, pictureScale, textX: -INFO_RULE_TEXT_X, textY: box.h + INFO_RULE_PICTURE_GAP / 2, textWidth: INFO_RULE_BLOCK_WIDTH }; // prettier-ignore
	}
	if (pictureSide === 'right') {
		return { pictureX: INFO_RULE_BLOCK_WIDTH - box.w / 2 - rest, pictureY, pictureScale, textX: -INFO_RULE_TEXT_X, textY: 0, textWidth: beside }; // prettier-ignore
	}
	return { pictureX: box.w / 2 - rest, pictureY, pictureScale, textX: box.w - INFO_RULE_ICON_SIZE, textY: 0, textWidth: beside }; // prettier-ignore
}

/**
 * One page's blocks as items: `heading` (figure appended) and `body`, both translated; the picture
 * — a symbol's art as `iconKey` / `iconRig` + `iconAnimation`, an atlas region as `pictureFrame`
 * (its scoped `<manifest>::<region>` ref), an info image as `iconKey` (its `loadedAssets` key,
 * `infoShots.ts`; an image the game does not ship is no picture) — and where the card draws it
 * ({@link infoRuleBlockLayout}); the theme's heading colour ({@link infoPageColours}), when it
 * resolves to one, as the card's `headingColor`.
 */
export function infoBlockItems(
	blocks: readonly InfoBlockLike[],
	tr: (text: string) => string,
	icons: Record<string, InfoIconLike>,
	look: { headingColor?: number } = {},
): RepeaterItem[] {
	return blocks.map((block) => {
		const icon = block.picture?.kind === 'symbol' ? icons[block.picture.id] : undefined;
		const frame = block.picture?.kind === 'art' ? block.picture.key : '';
		const image = block.picture?.kind === 'image' ? infoShot(block.picture.key) : undefined;
		return {
			key: block.id,
			values: {
				heading: infoBlockHeading(block, tr),
				body: tr(block.body),
				...iconValues(image ? { type: 'sprite', assetKey: image.assetKey } : icon),
				pictureFrame: frame,
				...infoRuleBlockLayout(block, image ?? (!!icon || !!frame)),
				...(look.headingColor !== undefined ? { headingColor: look.headingColor } : {}),
			},
		};
	});
}
