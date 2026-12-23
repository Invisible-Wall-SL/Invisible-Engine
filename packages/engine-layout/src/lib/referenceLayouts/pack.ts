import type { ContainerNode, LayoutDoc, LayoutNode, Scene, TextNode } from '../types';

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
			rect('pack-bg', 'Colour', 6000, 6000, 0x14102b, { ...MIDDLE, anchor: { x: 0.5, y: 0.5 } }),
			rect('pack-bg-light', 'Light', 1100, 1100, 0x3a2a86, {
				...MIDDLE,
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
			caption('pack-shop-title', 'CHOOSE A PACK', MIDDLE.x, 110, 60),
			amount('pack-balance', 'BALANCE', 'balance', 260, 110),
			button('pack-show-collection', 'MY CARDS', 1660, 110),
			list('pack-shelf', 'Shelf', 'packShelf', PACK_COMPONENTS.shelfTile, 470, {
				layout: { direction: 'row', gap: 30 },
			}),
			container(
				'pack-won-heading',
				'Won packs heading',
				[
					caption('pack-won-title', 'PACKS TO OPEN', MIDDLE.x, 790, 32),
					count('pack-won-count', 'packs.wonPackCount', MIDDLE.x + 190, 790),
				],
				{ valueBindings: [{ target: 'visible', source: 'packs.wonPackCount' }] },
			),
			list('pack-won', 'Won packs', 'wonPacks', PACK_COMPONENTS.shelfTile, 940, {
				layout: { direction: 'row', gap: 10 },
				scale: { x: 0.45, y: 0.45 },
			}),
		],
	},
	{
		id: 'packOpening',
		name: 'Opening',
		nodes: [
			spawnLayer(PACK_LAYERS.stage, 'Stage', [PACK_COMPONENTS.wrapper, PACK_COMPONENTS.card], 4),
			spawnLayer(PACK_LAYERS.gathered, 'All cards', [PACK_COMPONENTS.card], 12),
		],
	},
	{
		id: 'packResult',
		name: 'Keep or sell',
		nodes: [
			caption('pack-result-title', 'YOUR CARDS', MIDDLE.x, 120, 60),
			amount('pack-result-value', 'TOTAL', 'packs.cardsLeftValue', MIDDLE.x, 200),
			button('pack-keep', 'KEEP ALL', MIDDLE.x - 190, 970),
			button('pack-sell', 'SELL ALL', MIDDLE.x + 190, 970),
		],
	},
	{
		id: 'packCollection',
		name: 'My cards',
		nodes: [
			caption('pack-collection-title', 'MY CARDS', MIDDLE.x, 110, 60),
			button('pack-collection-close', 'BACK', 1660, 110),
			list(
				'pack-collection-cards',
				'Cards',
				'packCollection',
				PACK_COMPONENTS.collectionTile,
				610,
				{
					layout: { direction: 'grid', columns: 7, gap: 20 },
					scroll: { height: 800 },
				},
			),
		],
	},
];

export function packReferenceLayout(): LayoutDoc {
	return {
		version: 1,
		projectKey: 'pack',
		gameType: 'pack',
		mainSizesMap: { desktop: SIZE, tablet: SIZE, landscape: SIZE, portrait: SIZE },
		scenes: scenes(),
		updatedAt: '2026-12-23T00:00:00.000Z',
	};
}
