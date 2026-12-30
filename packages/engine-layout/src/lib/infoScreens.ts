import {
	DEFAULT_LAYOUT_PROFILE,
	codedLayoutKind,
	findBucket,
	type LayoutBucket,
	type LayoutProfile,
} from 'constants-shared/layoutProfile';
import { infoPageBottom, infoPageRight, type InfoLayoutKind } from 'game-config';

import {
	infoBlocksSource,
	infoListFootInset,
	infoPageColours,
	INFO_PAYLINES_SOURCE,
	INFO_PAYTABLE_SOURCE,
} from './infoPages';
import { anchoredPosition, resolveTransform } from './resolveTransform';
import type { LayoutNode, NodeOverride, Point2D, RepeaterNode, Scene } from './types';

/**
 * The engine-default INFO PAGE screens (`docs/design/game-info-pages.md` §4) — one authorable,
 * `canvas`-space twin per page of the coded info overlay, the way `hudMenuScenes.ts` seeds the bet
 * menu. Each is a dim backdrop, the page's title, its page indicator, a scrolling `repeater` of the
 * page's cards (`infoSymbolRow` / `paylineGrid` / `infoRuleBlock`), and prev / next / close buttons
 * on the registered `infoPrev` / `infoNext` / `close` actions. SEEDS, not fixtures: an author
 * rebuilds them with their own art, layout and fonts.
 *
 * The engine shows them (`role: 'infoPage'`, `infoSection` the page): the game's `<InfoScreens>`
 * mounts the screen of the page on screen while the PAYTABLE / INFO modal is open, and a page with
 * no screen keeps the coded overlay. The page ORDER is the game info's (`info.order`), not the
 * screen list's.
 *
 * Scaled with the window against each layout's design box (1920 × 1080, 1080 × 1920 portrait): the
 * content is laid out to fit the narrower portrait width, between the box's top and the page's foot
 * on that layout (`info.theme.bottom`), and each list scrolls rather than shrinking. The foot the
 * seed is laid out for is the one the config had then; the game clips the screen at the live one
 * (`<InfoScreens>`), so a foot raised later cuts the screen short rather than letting it under the
 * HUD. A layout whose page has a right edge (`info.theme.right` — landscape, by default, for the
 * HUD's side column) is laid out left of it: the content centred in what is left, close and › just
 * inside the edge.
 */

/** The page a seed is made for — `game-config`'s `GameInfoSection`, its id, kind and title. */
export interface InfoPageSeedSection {
	id: string;
	kind: 'paytable' | 'paylines' | 'rules';
	title: string;
}

/** The look the seeds start from: `info.theme`'s font, title colour (the accent when it sets no
 *  title colour, `infoPageColours`), dim and page bottom per layout, when the config sets them (the
 *  rule headings reach the cards through the `infoBlocks:*` source, not the seed). */
export interface InfoPageSeedTheme {
	fontFamily?: string;
	titleColor?: number;
	accentColor?: number;
	backgroundColor?: number;
	backgroundAlpha?: number;
	bottom?: Partial<Record<InfoLayoutKind, number>>;
	right?: Partial<Record<InfoLayoutKind, number>>;
}

/** The rules column's width — the `infoRuleBlock` width, inside the portrait design width. */
export const INFO_SCREEN_RULES_WIDTH = 960;

/** The title, the page indicator and the list's top, down from the top of the layout's box. */
const INFO_SCREEN_TITLE_DROP = 110;
const INFO_SCREEN_PAGE_DROP = 170;
const INFO_SCREEN_LIST_DROP = 210;
/** A stacked layout's ‹ page › row and its list's top, down from the top of the box. */
const INFO_SCREEN_STACKED_NAV_DROP = 225;
const INFO_SCREEN_STACKED_LIST_DROP = 320;
/** The shortest list a seed lays out, when the page's foot leaves less room than this. */
const INFO_SCREEN_MIN_VIEW = 120;
/** How far inside the page's edge a seeded button's centre sits. */
const INFO_SCREEN_EDGE_INSET = 110;
/** A control's reach either side of its place: half the built-in button. */
export const INFO_SCREEN_CONTROL_HALF = 75;
const INFO_SEED_FONT = 'proxima-nova';
const INFO_SEED_TITLE_FILL = 0xffd24a;
/** The seeds' dim when `info.theme` sets none (the coded page's is 0.92). */
const INFO_SEED_BACKDROP_ALPHA = 0.9;

/** The screen id a page's seed takes. */
export function infoPageSceneId(sectionId: string): string {
	return `info-${sectionId}`;
}

const centred = { screenAnchor: { x: 0.5, y: 0.5 }, anchor: { x: 0.5, y: 0.5 } };

/**
 * Where one layout's content sits, in px from the window's centre — where the layout's box is
 * centred too. Everything hangs from the top of the box, and only the list reaches down: it stops
 * above the page's foot on that layout (the coded rules page's own inset). So a foot raised after
 * the screen was made cuts the list short (`<InfoScreens>`), never the title or a button. A stacked
 * layout has no room beside its list, so its ‹ / › sit in a row above it, either side of the page
 * indicator; the others keep them at the window's edges, level with the middle of the list.
 *
 * A layout whose page has a right edge (`infoPageRight` > 0) keeps everything left of it: the
 * title, the page line and the list are centred in the page (`centreX`, half the edge's width left
 * of the box's centre), and close and › hang from the box's centre just inside the edge instead of
 * from the window's right edge. No right edge ⇒ the numbers above, unchanged.
 */
interface InfoSeedBand {
	centreX: number;
	titleY: number;
	pageY: number;
	listY: number;
	listHeight: number;
	nav: Record<'prev' | 'next', InfoSeedPlace>;
	close: InfoSeedPlace;
}
type InfoSeedPlace = { screenAnchor: Point2D; x: number; y: number };

function seedBand(bucket: LayoutBucket, theme: InfoPageSeedTheme): InfoSeedBand {
	const { width, height } = bucket.box;
	const stacked = bucket.stacked === true;
	const kind = codedLayoutKind(bucket, bucket.box);
	const top = -height / 2;
	const bottom = infoPageBottom(theme.bottom, kind, height);
	const right = infoPageRight(theme.right, kind, width);
	const centreX = right > 0 ? -right / 2 : 0;
	const foot = Math.round(height / 2 - bottom - infoListFootInset(height));
	const listY = top + (stacked ? INFO_SCREEN_STACKED_LIST_DROP : INFO_SCREEN_LIST_DROP);
	const listHeight = Math.max(INFO_SCREEN_MIN_VIEW, foot - listY);
	const navY = stacked ? top + INFO_SCREEN_STACKED_NAV_DROP : Math.round(listY + listHeight / 2);
	// Just inside the page's right side: its own edge, from the box's centre, else the window's.
	const atRight = (screenY: number, y: number): InfoSeedPlace =>
		right > 0
			? { screenAnchor: { x: 0.5, y: screenY }, x: width / 2 - right - INFO_SCREEN_EDGE_INSET, y }
			: { screenAnchor: { x: 1, y: screenY }, x: -INFO_SCREEN_EDGE_INSET, y };
	return {
		centreX,
		titleY: top + INFO_SCREEN_TITLE_DROP,
		pageY: stacked ? navY : top + INFO_SCREEN_PAGE_DROP,
		listY,
		listHeight,
		nav: stacked
			? {
					prev: { screenAnchor: { x: 0.5, y: 0.5 }, x: centreX - 220, y: navY },
					next: { screenAnchor: { x: 0.5, y: 0.5 }, x: centreX + 220, y: navY },
				}
			: {
					prev: { screenAnchor: { x: 0, y: 0.5 }, x: INFO_SCREEN_EDGE_INSET, y: navY },
					next: atRight(0.5, navY),
				},
		close: atRight(0, INFO_SCREEN_EDGE_INSET),
	};
}

/** The fields of `place` that differ from `base` — a layout's override of a node placed by `base`. */
function overrideOf<T extends NodeOverride>(base: T, place: T): NodeOverride | undefined {
	const entries = Object.entries(place).filter(
		([key, value]) => JSON.stringify(value) !== JSON.stringify(base[key as keyof T]),
	);
	return entries.length ? Object.fromEntries(entries) : undefined;
}

/** `place(band)` on the base layout, and its difference on every other layout as an override. */
function perLayout<T extends NodeOverride>(
	bands: { base: InfoSeedBand; others: [string, InfoSeedBand][] },
	place: (band: InfoSeedBand) => T,
): T & { overrides?: Record<string, NodeOverride> } {
	const base = place(bands.base);
	const overrides = bands.others.flatMap(([id, band]): [string, NodeOverride][] => {
		const override = overrideOf(base, place(band));
		return override ? [[id, override]] : [];
	});
	return { ...base, ...(overrides.length ? { overrides: Object.fromEntries(overrides) } : {}) };
}

/** The seeded dim, in the theme's colour and opacity. It covers the window: the game clips the
 *  whole screen at the page's foot (`<InfoScreens>`), so the dim always stops where the page does. */
function backdrop(prefix: string, theme: InfoPageSeedTheme): LayoutNode {
	return {
		id: `${prefix}-dim`,
		label: 'Backdrop',
		kind: 'rect',
		...centred,
		x: 0,
		y: 0,
		// Oversized so it covers any window.
		width: 4000,
		height: 4000,
		color: theme.backgroundColor ?? 0x000000,
		alpha: Math.max(0, Math.min(1, theme.backgroundAlpha ?? INFO_SEED_BACKDROP_ALPHA)),
	};
}

/** The page's list — the repeater of its cards in a scroll viewport hung from its top, as tall as
 *  each layout's band (a layout's `height` override is its viewport's, `repeaterViewportSize`). */
function pageList(
	section: InfoPageSeedSection,
	prefix: string,
	bands: { base: InfoSeedBand; others: [string, InfoSeedBand][] },
): RepeaterNode {
	const placed = perLayout(bands, (band) => ({
		x: band.centreX,
		y: band.listY,
		height: band.listHeight,
	}));
	const base = {
		id: `${prefix}-list`,
		kind: 'repeater' as const,
		screenAnchor: { x: 0.5, y: 0.5 },
		anchor: { x: 0.5, y: 0 },
		x: placed.x,
		y: placed.y,
		...(placed.overrides ? { overrides: placed.overrides } : {}),
	};
	const height = placed.height;
	if (section.kind === 'paytable') {
		return {
			...base,
			label: 'Symbols',
			source: INFO_PAYTABLE_SOURCE,
			componentId: 'infoSymbolRow',
			layout: { direction: 'grid', gap: 16, columns: 3 },
			scroll: { height },
		};
	}
	if (section.kind === 'paylines') {
		return {
			...base,
			label: 'Paylines',
			source: INFO_PAYLINES_SOURCE,
			componentId: 'paylineGrid',
			layout: { direction: 'grid', gap: 16, columns: 4 },
			scroll: { height },
		};
	}
	return {
		...base,
		label: 'Rules',
		source: infoBlocksSource(section.id),
		componentId: 'infoRuleBlock',
		layout: { direction: 'column', gap: 28, measure: true },
		scroll: { height, width: INFO_SCREEN_RULES_WIDTH },
	};
}

const button = (
	id: string,
	label: string,
	action: string,
	place: { screenAnchor: Point2D; x: number; y: number; overrides?: Record<string, NodeOverride> },
	text: string,
	font: string,
): LayoutNode => ({
	id,
	label,
	kind: 'componentInstance',
	anchor: { x: 0.5, y: 0.5 },
	...place,
	componentId: 'button',
	params: { action, label: text, fontFamily: font },
});

/**
 * The seeded screen for info page `section`, laid out for every layout of `profile` (the project's
 * buckets; the default four when it has none of its own): the fallback layout places each node, and
 * every other layout overrides what it places differently.
 */
export function defaultInfoPageScene(
	section: InfoPageSeedSection,
	theme: InfoPageSeedTheme = {},
	profile: LayoutProfile = DEFAULT_LAYOUT_PROFILE,
): Scene {
	const prefix = infoPageSceneId(section.id);
	const font = theme.fontFamily || INFO_SEED_FONT;
	const baseBucket =
		findBucket(profile, profile.fallbackBucketId) ??
		profile.buckets[0] ??
		DEFAULT_LAYOUT_PROFILE.buckets[DEFAULT_LAYOUT_PROFILE.buckets.length - 1];
	const bands = {
		base: seedBand(baseBucket, theme),
		others: profile.buckets
			.filter((bucket) => bucket.id !== baseBucket.id)
			.map((bucket): [string, InfoSeedBand] => [bucket.id, seedBand(bucket, theme)]),
	};
	return {
		id: prefix,
		name: `Info — ${section.title}`,
		space: 'canvas',
		scaleWithWindow: true,
		role: 'infoPage',
		infoSection: section.id,
		nodes: [
			backdrop(prefix, theme),
			{
				id: `${prefix}-title`,
				label: 'Title',
				kind: 'text',
				...centred,
				...perLayout(bands, (band) => ({ x: band.centreX, y: band.titleY })),
				// Source-as-key: the page title IS its localization key, harvested with the screen.
				text: section.title,
				style: {
					fontFamily: font,
					fontSize: 56,
					fontWeight: '700',
					fill: infoPageColours(theme).titleColor ?? INFO_SEED_TITLE_FILL,
					align: 'center',
				},
			},
			{
				id: `${prefix}-page`,
				label: 'Page',
				kind: 'componentInstance',
				...centred,
				...perLayout(bands, (band) => ({ x: band.centreX, y: band.pageY })),
				componentId: 'textBox',
				params: {
					source: 'infoPageIndicator',
					text: '',
					fontFamily: font,
					fontSize: 24,
					fill: 0xaaaaaa,
				},
			},
			pageList(section, prefix, bands),
			button(
				`${prefix}-prev`,
				'Previous',
				'infoPrev',
				perLayout(bands, (band) => band.nav.prev),
				'‹',
				font,
			),
			button(
				`${prefix}-next`,
				'Next',
				'infoNext',
				perLayout(bands, (band) => band.nav.next),
				'›',
				font,
			),
			button(
				`${prefix}-close`,
				'Close',
				'close',
				perLayout(bands, (band) => band.close),
				'✕',
				font,
			),
		],
	};
}

/**
 * The seeds the editor's "Info pages" adds: one per page in `sections` that no `infoPage` screen in
 * `scenes` covers yet, skipping a page whose seed id is already taken.
 */
export function missingInfoPageScenes(
	scenes: readonly Scene[],
	sections: readonly InfoPageSeedSection[],
	theme: InfoPageSeedTheme = {},
	profile: LayoutProfile = DEFAULT_LAYOUT_PROFILE,
): Scene[] {
	const covered = new Set(
		scenes.filter((s) => s.role === 'infoPage' && s.infoSection).map((s) => s.infoSection),
	);
	const ids = new Set(scenes.map((s) => s.id));
	return sections
		.filter((section) => !covered.has(section.id) && !ids.has(infoPageSceneId(section.id)))
		.map((section) => defaultInfoPageScene(section, theme, profile));
}

/** A control an info screen is pressed by: a component placed with a registered `action` (the
 *  seeds' close / ‹ / › buttons, and any button an author adds). */
const isControl = (node: LayoutNode): boolean =>
	node.kind === 'componentInstance' &&
	typeof node.params?.action === 'string' &&
	node.params.action !== '';

/**
 * Whether `<InfoScreens>` may clip `scene` at the page's right edge (`edgeX`, a window x —
 * `infoPageEdgeX`) on layout `layoutType`: only when every control of the screen stays left of it.
 * A screen seeded before pages had a right edge keeps close and › at the WINDOW's right; clipping
 * it there would cut away the only way off the page, so such a screen is left whole and the HUD's
 * side column stays under it, as it was. A control reaches {@link INFO_SCREEN_CONTROL_HALF} either
 * side of its place, at its own scale; one inside a container is placed by it.
 */
export function infoScreenClearsRight(
	scene: Scene,
	layoutType: string,
	view: { width: number; height: number; scale: number; x?: number },
	edgeX: number,
): boolean {
	// A screen that scales with the window is laid out in a window shrunk by that scale.
	const unit = scene.space === 'canvas' && scene.scaleWithWindow === true ? view.scale : 1;
	const fits = (nodes: readonly LayoutNode[], offsetX: number, scale: number): boolean =>
		nodes.every((node) => {
			const transform = resolveTransform(node, layoutType);
			if (!transform.visible) return true;
			const place = anchoredPosition(transform, scene.space, view.width / unit, view.height / unit);
			const x = offsetX + place.x * scale;
			const own = scale * Math.abs(transform.scale?.x ?? 1);
			if (isControl(node) && (x + INFO_SCREEN_CONTROL_HALF * own) * unit > edgeX + 0.5)
				return false;
			return node.kind === 'container' ? fits(node.children, x, own) : true;
		});
	return fits(scene.nodes, scene.space === 'canvas' ? (view.x ?? 0) / unit : 0, 1);
}
