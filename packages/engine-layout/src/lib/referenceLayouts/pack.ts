import type {
	LayoutDoc,
	LayoutNode,
	NodeOverride,
	RepeaterNode,
	Scene,
	ValueBinding,
} from '../types';
import { container, INK, picture, rect, text } from './packNodes';

/**
 * The PACK scene set (`docs/design/pack-template.md` S3): the shop, the opening, what the pack held, a
 * close look at one card, what a pack can hold and the collection. The components it places are the
 * project's own (`./packParts`, `./packInterface`).
 *
 * A placed component follows the game through a LIST OF ONE: a repeater on `packSelected`, `packResult`
 * and the like feeds the one component it shows.
 */

export const PACK_COMPONENTS = {
	wrapper: 'packWrapper',
	card: 'packCard',
	light: 'packLight',
	tell: 'packTell',
	shelfTile: 'packShelfTile',
	copy: 'packCopy',
	tier: 'packTier',
	buy: 'packBuy',
	again: 'packAgain',
	quantity: 'packQuantity',
	quantitySlider: 'packQuantitySlider',
	brand: 'packBrand',
	balance: 'packBalance',
	collectionChip: 'packCollectionChip',
	turbo: 'packTurbo',
	sound: 'packSound',
	round: 'packRound',
	button: 'packButton',
	skip: 'packSkip',
	heading: 'packHeading',
	hint: 'packHint',
	menuPanel: 'packMenuPanel',
	menuChoice: 'packMenuChoice',
	chip: 'packChip',
	pip: 'packPip',
	result: 'packResultPanel',
	value: 'packValue',
	wonPack: 'packWonPack',
	sold: 'packSold',
	closeUp: 'packCloseUp',
	inside: 'packInsidePack',
	contentTile: 'packContentTile',
	cover: 'packCover',
	drawer: 'packDrawer',
	collectionTile: 'packCollectionTile',
} as const;

/** The opening's spawn layers, back to front: the light, the card being shown, the pack, then every
 *  card together with a light of their own. `words` lies over them, on the screen of its own. */
export const PACK_LAYERS = {
	light: 'packLights',
	card: 'packStageCard',
	stage: 'packStage',
	among: 'packGatheredLight',
	gathered: 'packGathered',
	words: 'packWords',
} as const;

const C = PACK_COMPONENTS;
const SIZE = { width: 1920, height: 1080 };
const MIDDLE = { x: SIZE.width / 2, y: SIZE.height / 2 };
const TALL = { width: 1080, height: 1920 };
const TALL_MIDDLE = { x: TALL.width / 2, y: TALL.height / 2 };
/** How much larger a part stands on a portrait screen, which is as many of its pixels narrower. */
const TALL_SCALE = 1.8;

/** Where a node stands on a portrait screen, and how much larger. */
const tall = (x: number, y: number, by = TALL_SCALE, extra: NodeOverride = {}): NodeOverride => ({
	x,
	y,
	scale: { x: by, y: by },
	...extra,
});
const withTall = <N extends LayoutNode>(node: N, portrait: NodeOverride): N => ({
	...node,
	overrides: { ...node.overrides, portrait },
});
/** A node for one orientation only: a list's columns are the same on every screen, so a grid has one
 *  node for a wide one and another for a tall one. */
const wideOnly = <N extends LayoutNode>(node: N): N => withTall(node, { visible: false });
const tallOnly = <N extends LayoutNode>(node: N): N => ({
	...node,
	overrides: {
		desktop: { visible: false },
		tablet: { visible: false },
		landscape: { visible: false },
	},
});

const placed = (
	id: string,
	label: string,
	componentId: string,
	x: number,
	y: number,
	portrait: NodeOverride,
	params: Record<string, unknown> = {},
	extra: Partial<LayoutNode> = {},
): LayoutNode =>
	({
		id,
		label,
		kind: 'componentInstance',
		componentId,
		x,
		y,
		params,
		overrides: { portrait },
		...extra,
	}) as LayoutNode;

const list = (
	id: string,
	label: string,
	source: string,
	componentId: string,
	x: number,
	y: number,
	layout: RepeaterNode['layout'],
	extra: Partial<RepeaterNode> = {},
): RepeaterNode => ({
	id,
	label,
	kind: 'repeater',
	x,
	y,
	anchor: { x: 0.5, y: 0.5 },
	source,
	componentId,
	layout,
	...extra,
});

/** For one that is a box of its own (`packBuy`), which stands round its place. */
const CENTRE = { x: 0.5, y: 0.5 };
/** One component that follows the game: a list of one, so it stands where the node is. */
const one = (
	id: string,
	label: string,
	source: string,
	componentId: string,
	x: number,
	y: number,
	portrait: NodeOverride,
	anchor = { x: 0, y: 0 },
): LayoutNode =>
	list(
		id,
		label,
		source,
		componentId,
		x,
		y,
		{ direction: 'row', gap: 0 },
		{
			anchor,
			overrides: { portrait },
		},
	);

const spawnLayer = (
	id: string,
	label: string,
	spawnable: string[],
	cap: number,
	y: number,
	portrait: NodeOverride,
	x: number = MIDDLE.x,
): LayoutNode => ({
	id,
	label,
	kind: 'spawnLayer',
	x,
	y,
	spawnable,
	placement: 'free',
	cap,
	overrides: { portrait },
});

/** The dark round the screen's edges, over the stage and under what is written on it. */
const vignette = (id: string): LayoutNode =>
	container(`${id}-vignette`, 'Vignette', [
		picture(`${id}-vignette-round`, 'Round', 'vignette', 5432, 3544, {
			x: MIDDLE.x,
			y: 454,
			tint: 0x000000,
			alpha: 0.69,
			overrides: { portrait: { x: TALL_MIDDLE.x, y: 806, width: 3056, height: 6300 } },
		}),
		picture(`${id}-vignette-top`, 'Top', 'fade', 6000, 173, {
			x: MIDDLE.x,
			y: 86,
			tint: 0x000000,
			alpha: 0.5,
			overrides: { portrait: { x: TALL_MIDDLE.x, y: 153, height: 307 } },
		}),
		picture(`${id}-vignette-bottom`, 'Bottom', 'fade', 6000, 410, {
			x: MIDDLE.x,
			y: 875,
			rotation: Math.PI,
			tint: 0x000000,
			alpha: 0.75,
			overrides: { portrait: { x: TALL_MIDDLE.x, y: 1555, height: 730 } },
		}),
	]);

/** Covers what is behind a panel or a page, and keeps presses from it: one on it is `press`. */
const cover = (id: string, color: number, alpha: number): LayoutNode =>
	placed(id, 'Cover', C.cover, MIDDLE.x, MIDDLE.y, TALL_MIDDLE, { color }, { alpha });

const loading: Scene = {
	id: 'loading',
	name: 'Loading / logo',
	role: 'loading',
	space: 'canvas',
	nodes: [
		{
			id: 'loading-bar',
			slotId: 'loadingScreen',
			label: 'Loading bar',
			kind: 'componentInstance',
			componentId: 'loadingBar',
			x: 0,
			y: 0,
		},
	],
};

const background: Scene = {
	id: 'background',
	name: 'Background',
	behindReels: true,
	nodes: [
		// Wider than the design, so it reaches every edge of a wide or tall screen.
		rect('pack-bg', 'Colour', 8000, 8000, INK.page, {
			...MIDDLE,
			overrides: { portrait: TALL_MIDDLE },
		}),
	],
};

const shop: Scene = {
	id: 'basegame',
	name: 'Shop',
	role: 'basegame',
	nodes: [
		one('pack-shop-light', 'Light', 'packSelected', C.light, MIDDLE.x, 409, tall(540, 690)),
		list(
			'pack-shelf',
			'Shelf',
			'packShelf',
			C.shelfTile,
			MIDDLE.x,
			409,
			{ direction: 'carousel', gap: 20 },
			{ overrides: { portrait: tall(540, 690, 1.6) } },
		),
		vignette('pack-shop'),
		one('pack-shop-copy', 'Name', 'packSelected', C.copy, MIDDLE.x, 780, tall(540, 1253)),
		rect('pack-tiers-bar', 'Tiers bar', 438, 67, 0x000000, {
			x: MIDDLE.x,
			y: 925,
			fillAlpha: 0.55,
			borderRadius: 33,
			borderWidth: 1,
			borderColor: INK.edge,
			overrides: { portrait: tall(540, 1505) },
		}),
		list(
			'pack-tiers',
			'Tiers',
			'packTiers',
			C.tier,
			MIDDLE.x,
			925,
			{ direction: 'row', gap: 4 },
			{ overrides: { portrait: tall(540, 1505) } },
		),
		one('pack-quantity', 'How many', 'packSelected', C.quantity, 1380, 1016, tall(300, 1640, 1.55)),
		placed(
			'pack-quantity-slider',
			'How many (press)',
			C.quantitySlider,
			1245,
			1016,
			tall(91, 1640, 1.55),
		),
		placed('pack-show-inside', "What's inside", C.button, 555, 1016, tall(806, 1640, 1.55), {
			label: "What's inside",
		}),
		one('pack-buy', 'Buy', 'packSelected', C.buy, MIDDLE.x, 1016, tall(540, 1796), CENTRE),
		container(
			'pack-won-heading',
			'Won packs heading',
			[
				text('pack-won-title', 'Title', 'YOUR PACKS', {
					anchor: { x: 0, y: 0.5 },
					fontSize: 15,
					fontWeight: '800',
					letterSpacing: 2.4,
					fill: INK.muted,
				}),
			],
			{
				x: 40,
				y: 850,
				valueBindings: [{ target: 'visible', source: 'packs.wonPackCount' }],
				overrides: { portrait: tall(32, 178, 1.3) },
			},
		),
		list(
			'pack-won',
			'Won packs',
			'wonPacks',
			C.wonPack,
			40,
			950,
			{ direction: 'row', gap: 10 },
			{ anchor: { x: 0, y: 0.5 }, overrides: { portrait: tall(32, 285, 1.15) } },
		),
	],
};

const opening: Scene = {
	id: 'packOpening',
	name: 'Opening',
	nodes: [
		spawnLayer(PACK_LAYERS.light, 'Light', [C.light], 1, 575, tall(540, 1030)),
		spawnLayer(PACK_LAYERS.card, 'Card', [C.card], 2, 579, tall(540, 1030, 1.68)),
		spawnLayer(PACK_LAYERS.stage, 'Pack', [C.wrapper], 1, 575, tall(540, 1030)),
		vignette('pack-opening'),
		spawnLayer(PACK_LAYERS.among, 'Light of all cards', [C.light], 1, 562, tall(540, 648), 613),
		spawnLayer(PACK_LAYERS.gathered, 'All cards', [C.card], 100, 562, tall(540, 648, 1.27), 613),
	],
};

const openingWords: Scene = {
	id: 'packOpeningWords',
	name: 'Opening: words and buttons',
	nodes: [
		one('pack-heading', 'Pack', 'packInHand', C.heading, MIDDLE.x, 95, tall(540, 175)),
		spawnLayer(PACK_LAYERS.words, 'Rarity', [C.tell], 1, 172, tall(540, 283)),
		{
			...one('pack-hint', 'Hint', 'packInHand', C.hint, MIDDLE.x, 1012, tall(540, 1816)),
			valueBindings: [
				{ target: 'alpha', source: 'var:waiting', outMin: 0, outMax: 1, smooth: 0.25 },
			],
		} as LayoutNode,
		list(
			'pack-pips',
			'Cards seen',
			'packPips',
			C.pip,
			37,
			1030,
			{ direction: 'grid', columns: 10, gap: 8 },
			{
				anchor: { x: 0, y: 1 },
				// Several packs' marks would stand in the packs' way.
				valueBindings: [
					{ target: 'visible', source: 'packs.packCount', threshold: 3.5, below: true },
				],
				overrides: { portrait: tall(29, 1828, 1.4) },
			},
		),
		placed('pack-skip', 'Skip', C.skip, 1822, 1021, tall(938, 1814)),
	],
};

/** The packs an opening won, smaller the more there are so they stay clear of the rest: full size up
 *  to `from` of them, `least` of it from `to`. */
const wonPacks = (
	id: string,
	{ x, y, by, side }: { x: number; y: number; by: number; side: 0 | 1 },
	direction: 'row' | 'grid',
	{ from, to, least }: { from: number; to: number; least: number },
): LayoutNode => ({
	...container(
		`pack-result-won-box${id}`,
		'Won packs',
		[
			list(
				`pack-result-won${id}`,
				'Won packs',
				'packWonNow',
				C.wonPack,
				0,
				0,
				{ direction, gap: 14, ...(direction === 'grid' ? { columns: 5 } : {}) },
				{ anchor: { x: side, y: 0.5 }, scale: { x: by, y: by } },
			),
		],
		{
			valueBindings: [
				{
					target: 'scale',
					source: 'packs.wonNowCount',
					inMin: from,
					inMax: to,
					outMin: 1,
					outMax: least,
				},
			],
		},
	),
	x,
	y,
});

const result: Scene = {
	id: 'packResult',
	name: 'What it held',
	nodes: [
		one('pack-result', 'Result', 'packResult', C.result, 1089, 383, tall(540, 1202)),
		list(
			'pack-result-values',
			'Card values',
			'packCards',
			C.value,
			1089,
			504,
			{ direction: 'row', gap: 8 },
			{
				anchor: { x: 0, y: 0.5 },
				// More than a line of them says nothing: the cards themselves can be tapped.
				valueBindings: [
					{ target: 'visible', source: 'packs.cardCount', threshold: 7.5, below: true },
				],
				overrides: { portrait: tall(540, 1418, TALL_SCALE, { anchor: { x: 0.5, y: 0.5 } }) },
			},
		),
		one(
			'pack-again',
			'Rip another',
			'packResult',
			C.again,
			1396,
			648,
			tall(540, 1678, 1.64),
			CENTRE,
		),
		placed('pack-keep', 'All packs', C.button, 1239, 731, tall(287, 1826, 1.64), {
			label: 'All packs',
		}),
		placed('pack-sell', 'Sell all', C.button, 1553, 731, tall(793, 1826, 1.64), {
			label: 'Sell all',
		}),
		wideOnly(
			wonPacks('', { x: 1089, y: 880, by: 1.3, side: 0 }, 'row', { from: 3, to: 10, least: 0.6 }),
		),
		tallOnly(
			wonPacks('-tall', { x: 1040, y: 1300, by: 1.6, side: 1 }, 'grid', {
				from: 1,
				to: 5,
				least: 0.39,
			}),
		),
	],
};

const sold: Scene = {
	id: 'packSold',
	name: 'Sold',
	nodes: [one('pack-sold', 'Sold', 'packStats', C.sold, MIDDLE.x, MIDDLE.y, tall(540, 900))],
};

/** Dimmed while a pack is being opened. */
const DIMMED: ValueBinding[] = [
	{ target: 'alpha', source: 'var:ripping', outMin: 1, outMax: 0.35, smooth: 0.25 },
];
/** In the header, on the window's own edge. */
const corner = (
	id: string,
	label: string,
	componentId: string,
	from: 0 | 1,
	x: number,
	portrait: number,
	params: Record<string, unknown> = {},
): LayoutNode =>
	placed(id, label, componentId, x, 42, tall(portrait, 77, 1.75), params, {
		screenAnchor: { x: from, y: 0 },
		valueBindings: DIMMED,
	});

const header: Scene = {
	id: 'packHeader',
	name: 'Header',
	space: 'canvas',
	scaleWithWindow: true,
	nodes: [
		{
			...one('pack-brand', 'Name', 'packStats', C.brand, 38, 42, tall(32, 77, 1.75)),
			screenAnchor: { x: 0, y: 0 },
			valueBindings: DIMMED,
		} as LayoutNode,
		placed(
			'pack-balance',
			'Balance',
			C.balance,
			-614,
			42,
			tall(134, 118, 1.75, { screenAnchor: { x: 0, y: 0 } }),
			{},
			{
				screenAnchor: { x: 1, y: 0 },
			},
		),
		corner('pack-show-collection', 'Collection', C.collectionChip, 1, -412, -488, {
			source: 'packs.collectionCount',
		}),
		corner('pack-turbo', 'Turbo', C.turbo, 1, -266, -349, { action: 'turbo' }),
		corner('pack-sound', 'Sound', C.sound, 1, -204, -240, { action: 'soundToggle' }),
		// Demo play only.
		container(
			'pack-demo',
			'Demo',
			[
				withTall(
					corner('pack-show-menu', 'Demo menu', C.chip, 1, -102, -103, { label: 'Demo options' }),
					tall(-103, 77, 1.75, { params: { label: 'Demo\noptions' } }),
				),
			],
			{ valueBindings: [{ target: 'visible', source: 'packs.demo' }] },
		),
	],
};

const CONTENT_GRID = { source: 'packContents', component: C.contentTile };
const inside: Scene = {
	id: 'packInside',
	name: "What's inside",
	nodes: [
		cover('pack-inside-cover', INK.page, 1),
		one('pack-inside-light', 'Light', 'packSelected', C.light, 330, 480, tall(230, 390, 0.95)),
		vignette('pack-inside'),
		one('pack-inside-pack', 'Pack', 'packSelected', C.inside, 330, 480, tall(230, 390, 0.95)),
		text('pack-inside-title', 'Title', "WHAT'S INSIDE", {
			x: 700,
			y: 70,
			anchor: { x: 0, y: 0.5 },
			fontSize: 34,
			fontWeight: '900',
			letterSpacing: 2,
			overrides: { portrait: { x: 325, y: 90, scale: { x: 1.5, y: 1.5 } } },
		}),
		wideOnly(
			list(
				'pack-contents',
				'Cards',
				CONTENT_GRID.source,
				CONTENT_GRID.component,
				1240,
				595,
				{ direction: 'grid', columns: 5, gap: 24 },
				{ scroll: { height: 920 } },
			),
		),
		tallOnly(
			list(
				'pack-contents-tall',
				'Cards (portrait)',
				CONTENT_GRID.source,
				CONTENT_GRID.component,
				540,
				1330,
				{ direction: 'grid', columns: 4, gap: 24 },
				{ scroll: { height: 960 }, scale: { x: 1.15, y: 1.15 } },
			),
		),
		placed('pack-inside-back', 'Back', C.round, 64, 64, tall(70, 90), {
			icon: 'pack_ui::left',
		}),
	],
};

/** The drawer's left edge, and how it stands on a portrait screen. */
const DRAWER = 1388;
const inDrawer = (x: number, y: number): NodeOverride => tall(120 + x * TALL_SCALE, y * TALL_SCALE);
const collection: Scene = {
	id: 'packCollection',
	name: 'Collection',
	nodes: [
		cover('pack-collection-cover', 0x000000, 0.6),
		one('pack-drawer', 'Drawer', 'packStats', C.drawer, DRAWER, 0, inDrawer(0, 0)),
		list(
			'pack-collection-cards',
			'Cards',
			'packCollection',
			C.collectionTile,
			DRAWER + 266,
			235,
			{ direction: 'grid', columns: 3, gap: 10 },
			{
				anchor: { x: 0.5, y: 0 },
				scroll: { height: 830 },
				overrides: { portrait: inDrawer(266, 235) },
			},
		),
		container(
			'pack-drawer-won',
			'Won packs',
			[
				rect('pack-drawer-won-back', 'Back', 532, 230, INK.panel, { x: 266, y: 0 }),
				text('pack-drawer-won-title', 'Title', 'YOUR PACKS', {
					x: 25,
					y: -90,
					anchor: { x: 0, y: 0.5 },
					fontSize: 16,
					fontWeight: '800',
					letterSpacing: 2.4,
					fill: INK.muted,
				}),
			],
			{
				x: DRAWER,
				y: 965,
				valueBindings: [{ target: 'visible', source: 'packs.wonPackCount' }],
				overrides: { portrait: inDrawer(0, 951) },
			},
		),
		list(
			'pack-drawer-won-packs',
			'Won packs',
			'wonPacks',
			C.wonPack,
			DRAWER + 25,
			980,
			{ direction: 'row', gap: 10 },
			{ anchor: { x: 0, y: 0.5 }, overrides: { portrait: inDrawer(25, 966) } },
		),
		container(
			'pack-collection-sale',
			'Sell all cards',
			[
				placed(
					'pack-collection-sell',
					'Sell all cards',
					C.button,
					0,
					0,
					{},
					{
						label: 'Sell all cards',
					},
				),
			],
			{
				x: DRAWER + 411,
				y: 208,
				scale: { x: 0.66, y: 0.66 },
				valueBindings: [{ target: 'visible', source: 'packs.collectionCount' }],
				overrides: { portrait: tall(120 + 411 * TALL_SCALE, 208 * TALL_SCALE, 0.66 * TALL_SCALE) },
			},
		),
		placed('pack-collection-close', 'Close', C.round, 1869, 48, inDrawer(481, 48), {
			icon: 'pack_ui::close',
		}),
	],
};

const closeUp: Scene = {
	id: 'packCloseUp',
	name: 'One card',
	nodes: [
		cover('pack-closeup-cover', 0x000000, 0.96),
		one('pack-closeup', 'Card', 'packFocus', C.closeUp, MIDDLE.x, 470, tall(540, 830)),
		placed('pack-previous', 'Previous', C.round, 420, 510, tall(80, 760, 1.6), {
			icon: 'pack_ui::left',
		}),
		placed('pack-next', 'Next', C.round, 1500, 510, tall(1000, 760, 1.6), {
			icon: 'pack_ui::right',
		}),
		placed('pack-card-sell', 'Sell', C.button, 805, 1000, tall(287, 1760, 1.64), { label: 'Sell' }),
		placed('pack-card-keep', 'Keep', C.button, 1115, 1000, tall(793, 1760, 1.64), {
			label: 'Keep',
		}),
		placed('pack-closeup-close', 'Close', C.round, 1822, 80, tall(1000, 90), {
			icon: 'pack_ui::close',
		}),
	],
};

const inspect: Scene = {
	id: 'packInspect',
	name: 'One card of the collection',
	nodes: [
		cover('pack-inspect-cover', 0x000000, 0.96),
		one('pack-inspect', 'Card', 'packInspected', C.closeUp, MIDDLE.x, 470, tall(540, 830)),
		placed('pack-inspect-sell', 'Sell', C.button, 805, 1000, tall(287, 1760, 1.64), {
			label: 'Sell',
		}),
		placed('pack-inspect-close', 'Close', C.button, 1115, 1000, tall(793, 1760, 1.64), {
			label: 'Close',
		}),
	],
};

/** What the demo's next opening is. The flow gives each press its meaning. */
const CHOICES = [
	['random', 'Random', 'As the odds fall', 'random'],
	['pack', 'One pack', 'No mystery pack', 'noMystery.one'],
	['packs', 'Multi-pack', 'No mystery pack', 'noMystery.several'],
	['packMystery', 'One pack', '+ mystery pack', 'mystery.one'],
	['packsMystery', 'Multi-pack', '+ mystery pack in each', 'mystery.several'],
] as const;
const menu: Scene = {
	id: 'packMenu',
	name: 'Demo menu',
	nodes: [
		cover('pack-menu-cover', 0x000000, 0.45),
		placed('pack-menu', 'Panel', C.menuPanel, 1685, 292, tall(700, 470, 1.7)),
		...CHOICES.map(([choice, label, more, chosen], i) =>
			placed(
				`pack-menu-${choice}`,
				`${label}, ${more}`,
				C.menuChoice,
				1685,
				190 + 66 * i,
				tall(700, 470 + (190 + 66 * i - 292) * 1.7, 1.7),
				{ label, more, source: `packs.demo.${chosen}` },
			),
		),
	],
};

/** Back to front: a screen later in the list is drawn over the ones before it. */
export function packReferenceLayout(): LayoutDoc {
	return structuredClone<LayoutDoc>({
		version: 1,
		projectKey: 'pack',
		gameType: 'pack',
		mainSizesMap: { desktop: SIZE, tablet: SIZE, landscape: SIZE, portrait: TALL },
		scenes: [
			loading,
			background,
			shop,
			opening,
			openingWords,
			result,
			header,
			inside,
			collection,
			closeUp,
			inspect,
			sold,
			menu,
		],
		updatedAt: '2026-12-28T00:00:00.000Z',
	});
}
