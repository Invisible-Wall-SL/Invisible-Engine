import { INFO_LAYOUT_KINDS, infoPageBottom, type InfoLayoutKind } from 'game-config';

import { infoBlocksSource, INFO_PAYLINES_SOURCE, INFO_PAYTABLE_SOURCE } from './infoPages';
import type { LayoutNode, NodeOverride, RepeaterNode, Scene } from './types';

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
 * Scaled with the window against the design box (1920 × 1080, 1080 × 1920 portrait): the content
 * is laid out to fit the narrower portrait width, and each list scrolls rather than shrinking.
 */

/** The page a seed is made for — `game-config`'s `GameInfoSection`, its id, kind and title. */
export interface InfoPageSeedSection {
	id: string;
	kind: 'paytable' | 'paylines' | 'rules';
	title: string;
}

/** The look the seeds start from: `info.theme`'s font, title colour, dim and page bottom per
 *  layout, when the config sets them (the rule headings reach the cards through the
 *  `infoBlocks:*` source, not the seed). */
export interface InfoPageSeedTheme {
	fontFamily?: string;
	titleColor?: number;
	backgroundColor?: number;
	backgroundAlpha?: number;
	bottom?: Partial<Record<InfoLayoutKind, number>>;
}

/** The seeded scroll viewport's height: the content band between the title and the window's foot. */
export const INFO_SCREEN_VIEW_HEIGHT = 580;
/** The rules column's width — the `infoRuleBlock` width, inside the portrait design width. */
export const INFO_SCREEN_RULES_WIDTH = 960;

/** Portrait ‹ / › height: under the list (its foot at -40 + 580 / 2), above the HUD. */
const INFO_SCREEN_NAV_PORTRAIT_Y = 340;
const INFO_SEED_FONT = 'proxima-nova';
const INFO_SEED_TITLE_FILL = 0xffd24a;
/** The seeds' dim when `info.theme` sets none (the coded page's is 0.92). */
const INFO_SEED_BACKDROP_ALPHA = 0.9;

/** The screen id a page's seed takes. */
export function infoPageSceneId(sectionId: string): string {
	return `info-${sectionId}`;
}

const centred = { screenAnchor: { x: 0.5, y: 0.5 }, anchor: { x: 0.5, y: 0.5 } };

/** The seeded dim stops where the page does (`info.theme.bottom`, else above the HUD bar), so the
 *  HUD under it stays in view: its foot pinned to the window's foot, raised per layout. */
function backdrop(prefix: string, theme: InfoPageSeedTheme): LayoutNode {
	const at = (kind: InfoLayoutKind) => -infoPageBottom(theme.bottom, kind);
	const overrides = Object.fromEntries(
		INFO_LAYOUT_KINDS.filter((kind) => kind !== 'desktop').map(
			(kind): [InfoLayoutKind, NodeOverride] => [kind, { y: at(kind) }],
		),
	);
	return {
		id: `${prefix}-dim`,
		label: 'Backdrop',
		kind: 'rect',
		screenAnchor: { x: 0.5, y: 1 },
		anchor: { x: 0.5, y: 1 },
		x: 0,
		y: at('desktop'),
		// Oversized so it covers any window above its foot.
		width: 4000,
		height: 4000,
		color: theme.backgroundColor ?? 0x000000,
		alpha: theme.backgroundAlpha ?? INFO_SEED_BACKDROP_ALPHA,
		overrides,
	};
}

/** The page's list — the repeater of its cards, centred in a scroll viewport. */
function pageList(section: InfoPageSeedSection, prefix: string): RepeaterNode {
	const base = { id: `${prefix}-list`, kind: 'repeater' as const, ...centred, x: 0, y: -40 };
	if (section.kind === 'paytable') {
		return {
			...base,
			label: 'Symbols',
			source: INFO_PAYTABLE_SOURCE,
			componentId: 'infoSymbolRow',
			layout: { direction: 'grid', gap: 16, columns: 3 },
			scroll: { height: INFO_SCREEN_VIEW_HEIGHT },
		};
	}
	if (section.kind === 'paylines') {
		return {
			...base,
			label: 'Paylines',
			source: INFO_PAYLINES_SOURCE,
			componentId: 'paylineGrid',
			layout: { direction: 'grid', gap: 16, columns: 4 },
			scroll: { height: INFO_SCREEN_VIEW_HEIGHT },
		};
	}
	return {
		...base,
		label: 'Rules',
		source: infoBlocksSource(section.id),
		componentId: 'infoRuleBlock',
		layout: { direction: 'column', gap: 28, measure: true },
		scroll: { height: INFO_SCREEN_VIEW_HEIGHT, width: INFO_SCREEN_RULES_WIDTH },
	};
}

const button = (
	id: string,
	label: string,
	action: string,
	at: { ax: number; ay: number; x: number; y: number },
	text: string,
	font: string,
	portrait?: { x: number; y: number },
): LayoutNode => ({
	id,
	label,
	kind: 'componentInstance',
	screenAnchor: { x: at.ax, y: at.ay },
	anchor: { x: 0.5, y: 0.5 },
	x: at.x,
	y: at.y,
	componentId: 'button',
	params: { action, label: text, fontFamily: font },
	// In portrait the list fills the width, so ‹ / › sit under it rather than over its edges.
	...(portrait
		? { overrides: { portrait: { screenAnchor: { x: 0.5, y: 0.5 }, ...portrait } } }
		: {}),
});

/** The seeded screen for info page `section`. */
export function defaultInfoPageScene(
	section: InfoPageSeedSection,
	theme: InfoPageSeedTheme = {},
): Scene {
	const prefix = infoPageSceneId(section.id);
	const font = theme.fontFamily || INFO_SEED_FONT;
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
				x: 0,
				y: -430,
				// Source-as-key: the page title IS its localization key, harvested with the screen.
				text: section.title,
				style: {
					fontFamily: font,
					fontSize: 56,
					fontWeight: '700',
					fill: theme.titleColor ?? INFO_SEED_TITLE_FILL,
					align: 'center',
				},
			},
			{
				id: `${prefix}-page`,
				label: 'Page',
				kind: 'componentInstance',
				...centred,
				x: 0,
				y: -370,
				componentId: 'textBox',
				params: {
					source: 'infoPageIndicator',
					text: '',
					fontFamily: font,
					fontSize: 24,
					fill: 0xaaaaaa,
				},
			},
			pageList(section, prefix),
			button(
				`${prefix}-prev`,
				'Previous',
				'infoPrev',
				{ ax: 0, ay: 0.5, x: 110, y: 0 },
				'‹',
				font,
				{
					x: -220,
					y: INFO_SCREEN_NAV_PORTRAIT_Y,
				},
			),
			button(`${prefix}-next`, 'Next', 'infoNext', { ax: 1, ay: 0.5, x: -110, y: 0 }, '›', font, {
				x: 220,
				y: INFO_SCREEN_NAV_PORTRAIT_Y,
			}),
			button(`${prefix}-close`, 'Close', 'close', { ax: 1, ay: 0, x: -110, y: 110 }, '✕', font),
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
): Scene[] {
	const covered = new Set(
		scenes.filter((s) => s.role === 'infoPage' && s.infoSection).map((s) => s.infoSection),
	);
	const ids = new Set(scenes.map((s) => s.id));
	return sections
		.filter((section) => !covered.has(section.id) && !ids.has(infoPageSceneId(section.id)))
		.map((section) => defaultInfoPageScene(section, theme));
}
