import type { ContainerNode, LayoutDoc, LayoutNode, NodeOverride, Scene, TextNode } from '../types';

/**
 * The PACK scene set (`docs/design/pack-template.md` S3): the shop, the opening, the keep-or-sell and
 * the collection. The components it places are the project's own (`./packParts`).
 */

export const PACK_COMPONENTS = {
	wrapper: 'packWrapper',
	card: 'packCard',
	shelfTile: 'packShelfTile',
	collectionTile: 'packCollectionTile',
	button: 'packButton',
	amount: 'packAmount',
} as const;

/** The opening screen's spawn layers: the pack and the card being revealed, then every card. */
export const PACK_LAYERS = { stage: 'packStage', gathered: 'packGathered' } as const;
export const container = (
	id: string,
	label: string,
	children: LayoutNode[],
	extra: Partial<ContainerNode> = {},
): ContainerNode => ({ id, label, kind: 'container', x: 0, y: 0, children, ...extra });

export const text = (
	id: string,
	label: string,
	y: number,
	fontSize: number,
	bind?: string,
	line = '',
	extra: Partial<TextNode> = {},
): LayoutNode => ({
	id,
	label,
	kind: 'text',
	x: 0,
	y,
	anchor: { x: 0.5, y: 0.5 },
	text: line,
	style: { fontSize, fill: 0xffffff, fontWeight: 'bold', align: 'center' },
	...(bind ? { paramBindings: { text: bind } } : {}),
	...extra,
});

export const rect = (
	id: string,
	label: string,
	width: number,
	height: number,
	color: number,
	extra: Partial<LayoutNode> = {},
): LayoutNode =>
	({
		id,
		label,
		kind: 'rect',
		x: 0,
		y: 0,
		anchor: { x: 0.5, y: 0.5 },
		width,
		height,
		color,
		...extra,
	}) as LayoutNode;

const SIZE = { width: 1920, height: 1080 };
const MIDDLE = { x: SIZE.width / 2, y: SIZE.height / 2 };
const TALL = { width: 1080, height: 1920 };
const TALL_MIDDLE = { x: TALL.width / 2, y: TALL.height / 2 };

/** The node, somewhere else on a portrait screen. */
const tall = (node: LayoutNode, portrait: NodeOverride): LayoutNode => ({
	...node,
	overrides: { portrait },
});
/** A node for one orientation only: a list's arrangement is the same on every screen, so the shelf is
 *  a row on a wide one and a grid of its own on a tall one. */
const wideOnly = (node: LayoutNode): LayoutNode => tall(node, { visible: false });
const tallOnly = (node: LayoutNode): LayoutNode => ({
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
	params: Record<string, unknown> = {},
): LayoutNode => ({ id, label, kind: 'componentInstance', componentId, x, y, params });

const button = (id: string, line: string, x: number, y: number): LayoutNode =>
	placed(id, line, PACK_COMPONENTS.button, x, y, { label: line });

const caption = (id: string, line: string, x: number, y: number, fontSize: number): LayoutNode =>
	text(id, line, y, fontSize, undefined, line, { x });

/** A plain number from the game: how many, never money. */
const count = (id: string, source: string, x: number, y: number): LayoutNode =>
	placed(id, id, 'textBox', x, y, { text: '0', source, fontSize: 36 });

/** An amount of money, in the player's currency. */
const amount = (id: string, line: string, source: string, x: number, y: number): LayoutNode =>
	placed(id, line, PACK_COMPONENTS.amount, x, y, {
		label: line,
		valueSource: source,
		source,
		fontSize: 40,
	});

const spawnLayer = (id: string, label: string, spawnable: string[], cap: number): LayoutNode => ({
	id,
	label,
	kind: 'spawnLayer',
	x: MIDDLE.x,
	y: MIDDLE.y,
	spawnable,
	placement: 'free',
	cap,
});

const list = (
	id: string,
	label: string,
	source: string,
	componentId: string,
	y: number,
	extra: Partial<LayoutNode> & Pick<Extract<LayoutNode, { kind: 'repeater' }>, 'layout'>,
): LayoutNode =>
	({
		id,
		label,
		kind: 'repeater',
		x: MIDDLE.x,
		y,
		anchor: { x: 0.5, y: 0.5 },
		source,
		componentId,
		...extra,
	}) as LayoutNode;

const scenes = (): Scene[] => [
	{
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
	},
	{
		id: 'background',
		name: 'Background',
		behindReels: true,
		nodes: [
			// Wider than the design, so it reaches every edge of a wide or tall screen.
			rect('pack-bg', 'Colour', 6000, 6000, 0x14102b, {
				...MIDDLE,
				overrides: { portrait: TALL_MIDDLE },
			}),
			rect('pack-bg-light', 'Light', 1100, 1100, 0x3a2a86, {
				...MIDDLE,
				overrides: { portrait: { ...TALL_MIDDLE, scale: { x: 0.9, y: 0.9 } } },
				alpha: 0.35,
				borderRadius: 550,
			} as Partial<LayoutNode>),
		],
	},
	{
		id: 'basegame',
		name: 'Shop',
		role: 'basegame',
		nodes: [
			tall(caption('pack-shop-title', 'CHOOSE A PACK', MIDDLE.x, 110, 60), {
				x: TALL_MIDDLE.x,
				y: 260,
			}),
			tall(amount('pack-balance', 'BALANCE', 'balance', 260, 110), { x: 220, y: 110 }),
			tall(button('pack-show-collection', 'MY CARDS', 1660, 110), { x: 870, y: 110 }),
			wideOnly(
				list('pack-shelf', 'Shelf', 'packShelf', PACK_COMPONENTS.shelfTile, 470, {
					layout: { direction: 'row', gap: 30 },
				}),
			),
			tallOnly(
				list('pack-shelf-tall', 'Shelf (portrait)', 'packShelf', PACK_COMPONENTS.shelfTile, 870, {
					x: TALL_MIDDLE.x,
					layout: { direction: 'grid', columns: 3, gap: 30 },
				}),
			),
			container(
				'pack-won-heading',
				'Won packs heading',
				[
					caption('pack-won-title', 'PACKS TO OPEN', MIDDLE.x, 790, 32),
					count('pack-won-count', 'packs.wonPackCount', MIDDLE.x + 190, 790),
				],
				{
					valueBindings: [{ target: 'visible', source: 'packs.wonPackCount' }],
					overrides: { portrait: { x: TALL_MIDDLE.x - MIDDLE.x, y: 700 } },
				},
			),
			tall(
				list('pack-won', 'Won packs', 'wonPacks', PACK_COMPONENTS.shelfTile, 940, {
					layout: { direction: 'row', gap: 10 },
					scale: { x: 0.45, y: 0.45 },
				}),
				{ x: TALL_MIDDLE.x, y: 1680, scale: { x: 0.55, y: 0.55 } },
			),
		],
	},
	{
		id: 'packOpening',
		name: 'Opening',
		nodes: [
			tall(
				spawnLayer(PACK_LAYERS.stage, 'Stage', [PACK_COMPONENTS.wrapper, PACK_COMPONENTS.card], 4),
				{ x: TALL_MIDDLE.x, y: 900, scale: { x: 1.25, y: 1.25 } },
			),
			tall(spawnLayer(PACK_LAYERS.gathered, 'All cards', [PACK_COMPONENTS.card], 12), TALL_MIDDLE),
		],
	},
	{
		id: 'packResult',
		name: 'Keep or sell',
		nodes: [
			tall(caption('pack-result-title', 'YOUR CARDS', MIDDLE.x, 120, 60), {
				x: TALL_MIDDLE.x,
				y: 200,
			}),
			tall(amount('pack-result-value', 'TOTAL', 'packs.cardsLeftValue', MIDDLE.x, 200), {
				x: TALL_MIDDLE.x,
				y: 290,
			}),
			tall(button('pack-keep', 'KEEP ALL', MIDDLE.x - 190, 970), {
				x: TALL_MIDDLE.x - 190,
				y: 1740,
			}),
			tall(button('pack-sell', 'SELL ALL', MIDDLE.x + 190, 970), {
				x: TALL_MIDDLE.x + 190,
				y: 1740,
			}),
		],
	},
	{
		id: 'packCollection',
		name: 'My cards',
		nodes: [
			tall(caption('pack-collection-title', 'MY CARDS', MIDDLE.x, 110, 60), { x: 300, y: 110 }),
			tall(button('pack-collection-close', 'BACK', 1660, 110), { x: 870, y: 110 }),
			wideOnly(
				list(
					'pack-collection-cards',
					'Cards',
					'packCollection',
					PACK_COMPONENTS.collectionTile,
					610,
					{ layout: { direction: 'grid', columns: 7, gap: 20 }, scroll: { height: 800 } },
				),
			),
			tallOnly(
				list(
					'pack-collection-cards-tall',
					'Cards (portrait)',
					'packCollection',
					PACK_COMPONENTS.collectionTile,
					1040,
					{
						x: TALL_MIDDLE.x,
						layout: { direction: 'grid', columns: 4, gap: 20 },
						scroll: { height: 1640 },
					},
				),
			),
		],
	},
];

export function packReferenceLayout(): LayoutDoc {
	return {
		version: 1,
		projectKey: 'pack',
		gameType: 'pack',
		mainSizesMap: { desktop: SIZE, tablet: SIZE, landscape: SIZE, portrait: TALL },
		scenes: scenes(),
		updatedAt: '2026-12-23T00:00:00.000Z',
	};
}
