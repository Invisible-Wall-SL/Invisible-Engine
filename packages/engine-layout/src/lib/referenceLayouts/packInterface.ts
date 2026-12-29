import { FOIL_CARD_DEF, FOIL_PACK_DEF } from '../builtinComponents';
import type {
	CinematicDoc,
	ComponentDef,
	ComponentParam,
	ContainerNode,
	LayoutNode,
	NodeOverride,
	RectNode,
	ValueBinding,
} from '../types';
import { PACK_COMPONENTS } from './pack';
import {
	BACK_OUT,
	container,
	fedParams,
	fires,
	FOIL_CARD_FED,
	foilPart,
	hit,
	INK,
	LAYER,
	picture,
	POINTER_LISTENERS,
	pointerStates,
	pointerTimelines,
	rect,
	shownWhile,
	states,
	text,
	timeline,
	type Fed,
} from './packNodes';

/**
 * The PACK starter's shop, result, collection and close-up components, and its buttons
 * (`docs/design/pack-template.md` S3). A project owns them beside the opening's (`./packParts`).
 *
 * Nearly all are fed by the list they stand in. A button raises `press`, which the flow answers.
 */

const C = PACK_COMPONENTS;
const LEFT = { anchor: { x: 0, y: 0.5 } } as const;

const component = (
	id: string,
	name: string,
	params: ComponentParam[],
	children: LayoutNode[] | ContainerNode,
	extra: Partial<ComponentDef> = {},
): ComponentDef => ({
	id,
	name,
	version: 1,
	scope: 'project',
	category: 'ui',
	params,
	root: Array.isArray(children) ? container(`${id}-root`, 'Root', children) : children,
	...extra,
});

/** A list's item: a box of this size, whatever glows past it, with what is in it round its middle. */
const tile = (
	id: string,
	width: number,
	height: number,
	children: LayoutNode[],
	valueBindings?: ValueBinding[],
): ContainerNode =>
	container(
		`${id}-root`,
		'Root',
		[
			container(`${id}-middle`, 'Middle', children, {
				x: width / 2,
				y: height / 2,
				...(valueBindings ? { valueBindings } : {}),
			}),
		],
		{ width, height },
	);

/** A built-in foil component placed in a tile, taking the values the tile is fed. */
const nested = (
	id: string,
	def: ComponentDef,
	scale: number,
	fed: string[],
	extra: Partial<LayoutNode> = {},
): LayoutNode =>
	({
		id,
		label: 'Foil',
		kind: 'componentInstance',
		componentId: def.id,
		x: 0,
		y: 0,
		scale: { x: scale, y: scale },
		paramBindings: Object.fromEntries(fed.map((key) => [`params.${key}`, key])),
		...extra,
	}) as LayoutNode;

const PACK_PARAMS: Fed[] = [
	['packImage', 'image'],
	['title', 'string', 'Vault'],
	['price', 'string', '20 €'],
	['description', 'string', 'Big swings'],
	['mystery', 'boolean'],
	['lightColor', 'color', 0xb49aff],
];
const CARD_PARAMS: ComponentParam[] = [
	...(FOIL_CARD_DEF.params ?? [])
		.filter((param) => FOIL_CARD_FED.includes(param.key))
		.map((param) => ({ ...param, engineProvided: true })),
	...fedParams([
		['rarityCaps', 'string', 'RARITY'],
		['price', 'string', '1 €'],
		['about', 'string', 'Card game · 2026'],
	]),
];

// ---------------------------------------------------------------------------------------------
// WHAT IS PRESSED
// ---------------------------------------------------------------------------------------------

/** What the player presses, which tells the flow, or a switch, which answers by itself. */
const pressable = (
	id: string,
	name: string,
	width: number,
	height: number,
	params: ComponentParam[],
	children: LayoutNode[],
	button: boolean,
	/** Its width on a portrait screen, where it differs. */
	tallWidth?: number,
): ComponentDef =>
	component(
		id,
		name,
		params,
		[
			container(`${id}-move`, 'Move', [
				...children,
				{
					...hit(`${id}-hit`, width, height, [
						...POINTER_LISTENERS,
						...(button
							? [
									{
										id: 'press',
										event: 'click' as const,
										action: { kind: 'raise' as const, event: 'press' },
									},
								]
							: []),
					]),
					...(tallWidth ? { overrides: { portrait: { width: tallWidth } } } : {}),
				} as LayoutNode,
			]),
		],
		{ ...pointerStates(id), ...(button ? { events: [{ id: 'press' }] } : {}) },
	);

/** A list's item that answers its press by itself, inside its own box: what glows past it does not. */
const pressableItem = (
	id: string,
	name: string,
	width: number,
	height: number,
	params: ComponentParam[],
	children: LayoutNode[],
): ComponentDef =>
	component(
		id,
		name,
		params,
		tile(id, width, height, [
			container(`${id}-move`, 'Move', [
				...children,
				hit(`${id}-hit`, width, height, POINTER_LISTENERS),
			]),
		]),
		pointerStates(id),
	);

/** The big button in the pack's colour: its line, then what it costs. */
const callToAction = (
	id: string,
	name: string,
	width: number,
	lines: { line: string; from: number; when?: ValueBinding[] }[],
	costAt: number,
): ComponentDef =>
	pressableItem(
		id,
		name,
		width,
		77,
		fedParams([
			['lightColor', 'color', 0xb49aff],
			['cost', 'string', '20 €'],
			['count', 'number', 1],
			['affordable', 'number', 1],
		]),
		[
			picture(`${id}-glow`, 'Glow', 'button_glow', width * 1.42, 190, {
				alpha: 0.5,
				paramBindings: { tint: 'lightColor' },
			}),
			rect(`${id}-face`, 'Face', width, 77, 0xffffff, {
				borderRadius: 21,
				paramBindings: { color: 'lightColor' },
			}),
			picture(`${id}-sheen`, 'Sheen', 'sheen', width, 77),
			...lines.map(({ line, from, when }, i) =>
				text(`${id}-label-${i + 1}`, line, line, {
					x: from,
					fontSize: 23,
					fontWeight: '900',
					letterSpacing: 1.8,
					fill: INK.dark,
					...(when ? { valueBindings: when } : {}),
				}),
			),
			rect(`${id}-chip`, 'Cost chip', 66, 40, INK.dark, { x: costAt, borderRadius: 11 }),
			text(`${id}-cost`, 'Cost', '{cost}', {
				x: costAt,
				fontSize: 20,
				fontWeight: '800',
				width: 56,
				height: 34,
				autoFit: true,
				paramBindings: { 'style.fill': 'lightColor' },
			}),
		],
	);

const BUY_DEF = callToAction(
	C.buy,
	'Buy button',
	427,
	[
		{ line: 'RIP PACK', from: -39, when: [shownWhile('count', { from: 2, below: true })] },
		{ line: 'RIP {count} PACKS', from: -56, when: [shownWhile('count', { from: 2 })] },
	],
	72,
);
const AGAIN_DEF = callToAction(
	C.again,
	'Rip another button',
	614,
	[{ line: 'RIP ANOTHER', from: -43 }],
	98,
);

/** A quiet button: a dark face with a thin edge. */
const ghost = (width: number, height: number, radius: number, id: string): RectNode =>
	rect(`${id}-face`, 'Face', width, height, 0x15151b, {
		borderRadius: radius,
		borderWidth: 1,
		borderColor: 0x34343c,
	});

const BUTTON_DEF = pressable(
	C.button,
	'Button',
	300,
	61,
	[{ key: 'label', kind: 'string', default: 'Button' }],
	[
		ghost(300, 61, 19, C.button),
		text(`${C.button}-label`, 'Label', '{label}', { fontSize: 19, fontWeight: '700' }),
	],
	true,
);

const CHIP_DEF = pressable(
	C.chip,
	'Header button',
	134,
	53,
	[{ key: 'label', kind: 'string', default: 'Demo options' }],
	[
		{ ...ghost(134, 53, 26, C.chip), overrides: { portrait: { width: 86 } } },
		text(`${C.chip}-label`, 'Label', '{label}', {
			fontSize: 17,
			fill: INK.muted,
			overrides: { portrait: { style: { fontSize: 15 } } },
		}),
	],
	true,
	86,
);

const MENU = { width: 400, height: 440, choice: 360 };
const MENU_PANEL_DEF = component(
	C.menuPanel,
	'Menu panel',
	[{ key: 'title', kind: 'string', default: 'DEMO: CHOOSE WHAT YOU OPEN NEXT' }],
	[
		rect(`${C.menuPanel}-face`, 'Face', MENU.width, MENU.height, INK.panel, {
			borderRadius: 21,
			borderWidth: 1,
			borderColor: INK.line,
			// Keeps a press beside a choice from the cover behind, which closes the menu.
			on: [fires('press', 'click', 'pressed')],
		}),
		text(`${C.menuPanel}-title`, 'Title', '{title}', {
			...LEFT,
			x: -MENU.choice / 2,
			y: -172,
			fontSize: 15,
			fontWeight: '800',
			letterSpacing: 2.4,
			fill: INK.muted,
		}),
	],
	{ inputs: [{ id: 'pressed', kind: 'trigger' }] },
);
const CHOSEN = 0xb49aff;
const MENU_CHOICE_DEF = pressable(
	C.menuChoice,
	'Menu choice',
	MENU.choice,
	56,
	[
		{ key: 'label', kind: 'string', default: 'One pack' },
		{ key: 'more', kind: 'string', default: '+ mystery pack' },
		{ key: 'source', kind: 'string', default: '' },
		...fedParams([['value', 'number', 0]]),
	],
	[
		rect(`${C.menuChoice}-face`, 'Face', MENU.choice, 56, INK.box, {
			borderRadius: 13,
			borderWidth: 1,
			borderColor: INK.line,
		}),
		rect(`${C.menuChoice}-on`, 'Chosen', MENU.choice, 56, CHOSEN, {
			fillAlpha: 0.14,
			borderRadius: 13,
			borderWidth: 1.5,
			borderColor: CHOSEN,
			valueBindings: [shownWhile('value')],
		}),
		text(`${C.menuChoice}-label`, 'Label', '{label}', { ...LEFT, x: -160, fontSize: 18 }),
		text(`${C.menuChoice}-more`, 'More', '{more}', {
			x: 160,
			anchor: { x: 1, y: 0.5 },
			fontSize: 15,
			fontWeight: '500',
			fill: INK.muted,
		}),
	],
	true,
);

const SKIP_DEF = pressable(
	C.skip,
	'Skip button',
	124,
	53,
	[],
	[
		ghost(124, 53, 13, C.skip),
		text(`${C.skip}-label`, 'Label', 'SKIP', {
			x: -16,
			fontSize: 16,
			fontWeight: '800',
			letterSpacing: 2.5,
			fill: INK.muted,
		}),
		picture(`${C.skip}-icon`, 'Icon', 'skip', 21, 21, { x: 35, tint: INK.muted }),
	],
	true,
);

const round = (id: string, name: string, params: ComponentParam[], icons: LayoutNode[]) =>
	pressable(
		id,
		name,
		53,
		53,
		params,
		[ghost(53, 53, 26, id), ...icons],
		params.every(({ key }) => key !== 'action'),
	);

const ROUND_DEF = round(
	C.round,
	'Round button',
	[{ key: 'icon', kind: 'image', default: 'pack_ui::close' }],
	[
		picture(`${C.round}-icon`, 'Icon', 'close', 24, 24, {
			tint: INK.muted,
			paramBindings: { region: 'icon' },
		}),
	],
);

/** A switch of the game's own: `active` while it is on. */
const switchParams = (action: string): ComponentParam[] => [
	{ key: 'action', kind: 'string', default: action },
	...fedParams([['active', 'boolean']]),
];
const lit = (id: string): LayoutNode =>
	rect(`${id}-on`, 'On', 53, 53, 0xffffff, {
		fillAlpha: 0.04,
		borderRadius: 26,
		borderWidth: 1.5,
		borderColor: 0x77777d,
		valueBindings: [shownWhile('active')],
	});
const TURBO_DEF = round(C.turbo, 'Turbo switch', switchParams('turbo'), [
	lit(C.turbo),
	picture(`${C.turbo}-off`, 'Off', 'bolt', 24, 24, {
		tint: INK.muted,
		valueBindings: [shownWhile('active', { below: true })],
	}),
	picture(`${C.turbo}-icon`, 'Icon', 'bolt', 24, 24, { valueBindings: [shownWhile('active')] }),
]);
const SOUND_DEF = round(C.sound, 'Sound switch', switchParams('soundToggle'), [
	lit(C.sound),
	picture(`${C.sound}-off`, 'Off', 'sound_off', 24, 24, {
		tint: INK.muted,
		valueBindings: [shownWhile('active', { below: true })],
	}),
	picture(`${C.sound}-icon`, 'Icon', 'sound', 24, 24, { valueBindings: [shownWhile('active')] }),
]);

/** What the player has to spend: gone while a pack is being opened. On a portrait screen it is the
 *  amount alone, to stand under the game's name. */
const BALANCE_DEF = component(
	C.balance,
	'Balance',
	[
		{ key: 'source', kind: 'string', default: 'balance' },
		{ key: 'countUp', kind: 'boolean', default: true },
		...fedParams([['value', 'number', 1000]]),
	],
	[
		container(
			`${C.balance}-body`,
			'Balance',
			[
				rect(`${C.balance}-face`, 'Face', 196, 53, 0x15151b, {
					borderRadius: 26,
					borderWidth: 1,
					borderColor: 0x34343c,
					overrides: { portrait: { visible: false } },
				}),
				text(`${C.balance}-label`, 'Label', 'Balance', {
					...LEFT,
					x: -80,
					fontSize: 15,
					fill: INK.muted,
					overrides: { portrait: { visible: false } },
				}),
				text(`${C.balance}-amount`, 'Amount', '', {
					x: 80,
					anchor: { x: 1, y: 0.5 },
					fontSize: 17,
					fontWeight: '800',
					paramBindings: { text: 'value' },
					overrides: { portrait: { x: 0, anchor: { x: 0, y: 0.5 } } },
				}),
			],
			{
				valueBindings: [
					{ target: 'alpha', source: 'var:ripping', outMin: 1, outMax: 0, smooth: 0.25 },
				],
			},
		),
	],
);

/** Narrower on a portrait screen, without its word. */
const COLLECTION_CHIP_DEF = pressable(
	C.collectionChip,
	'Collection button',
	181,
	53,
	[{ key: 'source', kind: 'string', default: '' }, ...fedParams([['value', 'number', 0]])],
	[
		rect(`${C.collectionChip}-face`, 'Face', 181, 53, 0x15151b, {
			borderRadius: 26,
			borderWidth: 1,
			borderColor: 0x34343c,
			overrides: { portrait: { width: 88 } },
		}),
		picture(`${C.collectionChip}-icon`, 'Icon', 'cards', 24, 24, {
			x: -65,
			overrides: { portrait: { x: -18 } },
		}),
		text(`${C.collectionChip}-label`, 'Label', 'Collection', {
			...LEFT,
			x: -44,
			fontSize: 17,
			overrides: { portrait: { visible: false } },
		}),
		text(`${C.collectionChip}-count`, 'Count', '{value}', {
			x: 66,
			fontSize: 17,
			fontWeight: '800',
			overrides: { portrait: { x: 20 } },
		}),
	],
	true,
	88,
);

/** How many packs to buy at once: ten stops on a line. The press is its own component, so the flow
 *  hears it whichever pack is being looked at. */
const STOPS = { most: 10, width: 270 };
const alongStops = (target: 'x' | 'width', outMin: number, outMax: number): ValueBinding => ({
	target,
	param: 'count',
	inMin: 1,
	inMax: STOPS.most,
	outMin,
	outMax,
	smooth: 0.08,
});
const QUANTITY_DEF = component(
	C.quantity,
	'How many',
	fedParams([
		['lightColor', 'color', 0xb49aff],
		['count', 'number', 1],
		['times', 'string', '1x'],
	]),
	[
		rect(`${C.quantity}-line`, 'Line', STOPS.width, 8, 0x24242c, { borderRadius: 4 }),
		...Array.from({ length: STOPS.most }, (_unused, i) =>
			rect(`${C.quantity}-stop-${i + 1}`, `Stop ${i + 1}`, 4, 4, 0x6a6a78, {
				x: (i / (STOPS.most - 1) - 0.5) * STOPS.width,
				borderRadius: 2,
			}),
		),
		container(
			`${C.quantity}-thumb`,
			'Thumb',
			[
				rect(`${C.quantity}-thumb-face`, 'Face', 58, 42, 0xffffff, {
					borderRadius: 21,
					paramBindings: { color: 'lightColor' },
				}),
				text(`${C.quantity}-times`, 'Times', '{times}', {
					fontSize: 19,
					fontWeight: '900',
					fill: INK.dark,
				}),
			],
			{ valueBindings: [alongStops('x', -STOPS.width / 2, STOPS.width / 2)] },
		),
	],
);
/** Its own origin is the line's first stop, so it tells how far along the press was. */
const pickedAt = (event: 'down' | 'drag') => ({
	id: event,
	event,
	action: {
		kind: 'raise' as const,
		event: 'pick',
		payload: { at: { pointer: 'x' as const } },
	},
});
const QUANTITY_SLIDER_DEF = component(
	C.quantitySlider,
	'How many (press)',
	[],
	[
		{
			...hit(`${C.quantitySlider}-hit`, STOPS.width + 60, 60, [pickedAt('down'), pickedAt('drag')]),
			x: STOPS.width / 2,
		},
	],
	{ events: [{ id: 'pick', payload: [{ name: 'at', type: { t: 'float' } }] }] },
);

// ---------------------------------------------------------------------------------------------
// THE SHOP
// ---------------------------------------------------------------------------------------------

const SHELF = { width: 320, height: 640, scale: 0.88 };
/** What a pack loses on its way out of the shop's middle. */
const fromMiddle = (target: 'scale' | 'alpha', beside: number): ValueBinding => ({
	target,
	param: 'offCentre',
	outMin: 1,
	outMax: beside,
});
const SHELF_TILE_DEF = component(
	C.shelfTile,
	'Shop pack',
	fedParams([
		...PACK_PARAMS,
		// Its place in the shop's carousel; in any other list it is in the middle.
		['fromCentre', 'number', 0],
		['offCentre', 'number', 0],
	]),
	tile(
		C.shelfTile,
		SHELF.width,
		SHELF.height,
		[
			container(`${C.shelfTile}-move`, 'Move', [
				foilPart(FOIL_PACK_DEF, `${C.shelfTile}-pack`, 'Pack', {
					scale: { x: SHELF.scale, y: SHELF.scale },
					valueBindings: [
						{
							target: 'fxParam',
							fxParam: 'tiltY',
							param: 'fromCentre',
							inMin: -1,
							outMin: -24,
							outMax: 24,
						},
					],
				}),
				hit(`${C.shelfTile}-hit`, SHELF.width, SHELF.height, POINTER_LISTENERS),
			]),
		],
		[fromMiddle('scale', 0.78), fromMiddle('alpha', 0.55)],
	),
	pointerStates(C.shelfTile),
);

const COPY_DEF = component(
	C.copy,
	'Pack name and line',
	fedParams([
		['titleCaps', 'string', 'VAULT'],
		['description', 'string', 'Big swings'],
		['least', 'string', '1 €'],
		['most', 'string', '100 €'],
		['lightColor', 'color', 0xb49aff],
	]),
	[
		text(`${C.copy}-title`, 'Title', '<a>{titleCaps}</a> PACK', {
			fontSize: 60,
			fontWeight: '900',
			letterSpacing: 3.6,
			accent: { fill: 0xb49aff },
			dropShadow: { alpha: 0.35, blur: 28, distance: 0 },
			paramBindings: {
				'style.accent.fill': 'lightColor',
				'style.dropShadow.color': 'lightColor',
			},
		}),
		text(
			`${C.copy}-line`,
			'Line',
			'<a>{description}.</a> Cards worth {least} to <a>{most}</a>, with a chance of bigger packs inside.',
			{
				y: 68,
				fontSize: 17,
				fontWeight: '400',
				fill: INK.muted,
				accent: { fill: INK.text, fontWeight: '700' },
				lineHeight: 26,
				wordWrap: true,
				wordWrapWidth: 510,
			},
		),
	],
);

const TIER_DEF = component(
	C.tier,
	'Tier',
	fedParams([
		['titleCaps', 'string', 'VAULT'],
		['price', 'string', '20 €'],
		['lightColor', 'color', 0xb49aff],
		['selected', 'number', 0],
	]),
	tile(C.tier, 82, 53, [
		container(
			`${C.tier}-selected`,
			'Selected',
			[
				picture(`${C.tier}-glow`, 'Glow', 'button_glow', 140, 110, {
					alpha: 0.55,
					paramBindings: { tint: 'lightColor' },
				}),
				rect(`${C.tier}-face`, 'Face', 78, 52, 0xffffff, {
					borderRadius: 26,
					paramBindings: { color: 'lightColor' },
				}),
				text(`${C.tier}-name-on`, 'Name', '{titleCaps}', {
					y: -10,
					fontSize: 12,
					fontWeight: '800',
					letterSpacing: 1.6,
					fill: INK.dark,
				}),
				text(`${C.tier}-price-on`, 'Price', '{price}', {
					y: 9,
					fontSize: 19,
					fontWeight: '800',
					fill: INK.dark,
				}),
			],
			{ valueBindings: [shownWhile('selected')] },
		),
		container(
			`${C.tier}-other`,
			'Not selected',
			[
				text(`${C.tier}-name`, 'Name', '{titleCaps}', {
					y: -10,
					fontSize: 12,
					fontWeight: '800',
					letterSpacing: 1.6,
					paramBindings: { 'style.fill': 'lightColor' },
				}),
				text(`${C.tier}-price`, 'Price', '{price}', {
					y: 9,
					fontSize: 19,
					fontWeight: '800',
					fill: INK.muted,
				}),
			],
			{ valueBindings: [shownWhile('selected', { below: true })] },
		),
	]),
);

const WON_PACK_DEF = component(
	C.wonPack,
	'Won pack',
	fedParams(PACK_PARAMS),
	tile(C.wonPack, 80, 140, [
		container(`${C.wonPack}-move`, 'Move', [
			foilPart(FOIL_PACK_DEF, `${C.wonPack}-pack`, 'Pack', { scale: { x: 0.2, y: 0.2 } }),
			hit(`${C.wonPack}-hit`, 80, 140, POINTER_LISTENERS),
		]),
	]),
	pointerStates(C.wonPack),
);

// ---------------------------------------------------------------------------------------------
// THE HEADER AND THE OPENING'S WORDS
// ---------------------------------------------------------------------------------------------

const BRAND_DEF = component(
	C.brand,
	'Game name',
	fedParams([
		['title', 'string', 'PACK LAB'],
		['eyebrow', 'string', 'OPEN A PACK · UNCOVER WHAT IS INSIDE'],
	]),
	[
		picture(`${C.brand}-emblem`, 'Emblem', 'emblem', 45, 37, LEFT),
		text(`${C.brand}-title`, 'Title', '{title}', {
			...LEFT,
			x: 58,
			y: -10,
			fontSize: 22,
			fontWeight: '900',
			letterSpacing: 3,
			overrides: { portrait: { y: 0 } },
		}),
		text(`${C.brand}-eyebrow`, 'Eyebrow', '{eyebrow}', {
			...LEFT,
			x: 58,
			y: 13,
			fontSize: 13,
			fontWeight: '500',
			letterSpacing: 1.9,
			fill: INK.muted,
			overrides: { portrait: { visible: false } },
		}),
	],
);

const HEADING_DEF = component(
	C.heading,
	'Pack heading',
	fedParams([
		['times', 'string', ''],
		['titleCaps', 'string', 'VAULT'],
		['cost', 'string', '20 €'],
		['lightColor', 'color', 0xb49aff],
	]),
	[
		text(`${C.heading}-line`, 'Line', '<a>{times}{titleCaps} PACK</a>  {cost}', {
			fontSize: 17.5,
			fontWeight: '800',
			letterSpacing: 5.2,
			accent: { fill: 0xb49aff },
			paramBindings: { 'style.accent.fill': 'lightColor' },
		}),
	],
);

const HINT_TEXT = { fontSize: 17, fontWeight: '800', letterSpacing: 4.8 };
const HINT_DEF = component(C.hint, 'Hint', fedParams([['count', 'number', 1]]), [
	rect(`${C.hint}-pill`, 'Pill', 256, 53, 0x000000, {
		fillAlpha: 0.65,
		borderRadius: 26,
		borderWidth: 1,
		borderColor: 0x44444c,
	}),
	text(`${C.hint}-one`, 'One pack', 'SLICE TO OPEN', {
		...HINT_TEXT,
		valueBindings: [shownWhile('count', { from: 2, below: true })],
	}),
	text(`${C.hint}-many`, 'Several packs', 'SLICE THEM ALL', {
		...HINT_TEXT,
		valueBindings: [shownWhile('count', { from: 2 })],
	}),
]);

const PIP_DEF = component(
	C.pip,
	'Card mark',
	fedParams([['seen', 'number', 0]]),
	tile(C.pip, 12, 17, [
		rect(`${C.pip}-empty`, 'Empty', 12, 17, 0x000000, {
			fillAlpha: 0,
			borderRadius: 3,
			borderWidth: 1.5,
			borderColor: 0x66666a,
		}),
		rect(`${C.pip}-full`, 'Full', 12, 17, INK.text, {
			borderRadius: 3,
			valueBindings: [shownWhile('seen')],
		}),
	]),
);

// ---------------------------------------------------------------------------------------------
// WHAT THE PACK HELD, AND ONE CARD UP CLOSE
// ---------------------------------------------------------------------------------------------

/** From the left on a wide screen, and round the middle on a portrait one. */
const CENTRED = { portrait: { x: 0, anchor: { x: 0.5, y: 0.5 } } } as const;

const rarityBadge = (id: string, x: number, y: number, portrait: NodeOverride): LayoutNode =>
	container(
		`${id}-badge`,
		'Rarity',
		[
			rect(`${id}-badge-pill`, 'Pill', 150, 31, 0xffffff, {
				fillAlpha: 0.12,
				borderRadius: 15,
				borderWidth: 1.5,
				paramBindings: { color: 'tintColor', borderColor: 'tintColor' },
			}),
			text(`${id}-badge-name`, 'Name', '{rarityCaps}', {
				fontSize: 14.5,
				fontWeight: '900',
				letterSpacing: 3.2,
				width: 136,
				height: 26,
				autoFit: true,
				paramBindings: { 'style.fill': 'tintColor' },
			}),
		],
		{ x, y, overrides: { portrait } },
	);

const RESULT_DEF = component(
	C.result,
	'Result',
	fedParams([
		['rarityCaps', 'string', 'RARITY'],
		['tintColor', 'color', 0xc9ced8],
		['total', 'string', '54 €'],
		['title', 'string', 'Vault'],
		['price', 'string', '20 €'],
		['times', 'string', ''],
		['sum', 'string', '5 cards 4 € + 1 bonus pack 50 € = <a>54 €</a> reward'],
	]),
	[
		rarityBadge(C.result, 75, 0, { x: 0 }),
		text(`${C.result}-total`, 'Total', '{total}', {
			...LEFT,
			y: 57,
			fontSize: 85,
			fontWeight: '900',
			overrides: CENTRED,
		}),
		text(`${C.result}-origin`, 'Pack', '{times}{title} pack · {price}', {
			...LEFT,
			y: 157,
			fontSize: 16,
			fontWeight: '400',
			fill: INK.muted,
			overrides: CENTRED,
		}),
		text(`${C.result}-sum`, 'Sum', '{sum}', {
			...LEFT,
			y: 199,
			fontSize: 16,
			fontWeight: '400',
			fill: INK.muted,
			accent: { fill: INK.positive, fontWeight: '800' },
			overrides: CENTRED,
		}),
	],
);

const VALUE_DEF = component(
	C.value,
	'Card value',
	fedParams([
		['price', 'string', '1 €'],
		['tintColor', 'color', 0xc9ced8],
	]),
	tile(C.value, 76, 38, [
		rect(`${C.value}-box`, 'Box', 76, 38, 0x1a1a20, {
			borderRadius: 11,
			borderWidth: 1.5,
			paramBindings: { borderColor: 'tintColor' },
		}),
		text(`${C.value}-price`, 'Value', '{price}', {
			fontSize: 17,
			fontWeight: '800',
			width: 66,
			height: 32,
			autoFit: true,
		}),
	]),
);

const SOLD_DEF = component(
	C.sold,
	'Sold',
	fedParams([['soldFor', 'string', '54 €']]),
	[
		container(`${C.sold}-words`, 'Words', [
			text(`${C.sold}-title`, 'Title', 'SOLD ALL!', {
				y: -58,
				fontSize: 40,
				fontWeight: '900',
				letterSpacing: 6,
			}),
			text(`${C.sold}-sum`, 'Sum', '+{soldFor}', {
				y: 24,
				fontSize: 104,
				fontWeight: '900',
				fill: INK.positive,
				dropShadow: { color: INK.positive, alpha: 0.5, blur: 40, distance: 0 },
			}),
		]),
	],
	{
		stateMachine: {
			layers: [
				{ id: LAYER, entry: 'arrive', states: states(C.sold, [{ id: 'arrive' }]), transitions: [] },
			],
		},
	},
);

/** What a collector reads on a card, in two columns on a portrait screen. A card shows the ones it
 *  has. */
const FACTS = [
	['grade', 'Grade', 'PSA 10'],
	['game', 'Card game', 'Magic: The Gathering'],
	['set', 'Set', 'Secret Lair Drop'],
	['year', 'Year', '2026'],
	['language', 'Language', 'English'],
	['artist', 'Artist', 'Owen Freeman'],
	['number', 'Number', '7212'],
	['finish', 'Finish', 'Foil'],
	['condition', 'Condition', 'Near mint'],
] as const;
const FACT = { top: -56, step: 45, width: 460 };

/** One of them: a row of its own on a wide screen, half a row on a portrait one. */
const factRow = (key: string, caption: string, i: number): LayoutNode =>
	container(
		`${C.closeUp}-${key}`,
		caption,
		[
			rect(`${C.closeUp}-${key}-line`, 'Line', FACT.width, 1, INK.line, {
				y: FACT.step / 2,
				...LEFT,
				overrides: { portrait: { width: 260, y: 24 } },
			}),
			text(`${C.closeUp}-${key}-caption`, 'Caption', caption, {
				...LEFT,
				fontSize: 16,
				fontWeight: '500',
				fill: INK.muted,
				overrides: { portrait: { y: -9, scale: { x: 0.75, y: 0.75 } } },
			}),
			text(`${C.closeUp}-${key}-value`, 'Value', `{${key}}`, {
				...LEFT,
				x: 170,
				fontSize: 19,
				...(key === 'grade'
					? { fontWeight: '900', paramBindings: { 'style.fill': 'tintColor' } }
					: { fontWeight: '700' }),
				align: 'left',
				width: FACT.width - 170,
				height: 30,
				autoFit: true,
				overrides: { portrait: { x: 0, y: 11, width: 260 } },
			}),
		],
		{
			x: 20,
			y: FACT.top + i * FACT.step,
			valueBindings: [shownWhile(`${key}Known`)],
			overrides: { portrait: { x: i % 2 ? 15 : -275, y: 242 + Math.floor(i / 2) * 50 } },
		},
	);

const CLOSE_UP_DEF = component(
	C.closeUp,
	'Card up close',
	[
		...CARD_PARAMS,
		...fedParams([
			['place', 'string', '3 / 6'],
			['lightColor', 'color', 0xffffff],
			...FACTS.flatMap(([key, , preview]): Fed[] => [
				[key, 'string', preview],
				[`${key}Known`, 'number', 1],
			]),
		]),
	],
	[
		text(`${C.closeUp}-place`, 'Place', '{place}', {
			x: -260,
			y: -330,
			fontSize: 20,
			fontWeight: '800',
			letterSpacing: 3,
			fill: INK.muted,
			overrides: { portrait: { x: 0, y: -410 } },
		}),
		container(
			`${C.closeUp}-face`,
			'Card',
			[
				picture(`${C.closeUp}-glow`, 'Glow', 'button_glow', 760, 1010, {
					alpha: 0.35,
					paramBindings: { tint: 'tintColor' },
				}),
				nested(`${C.closeUp}-card`, FOIL_CARD_DEF, 1.22, FOIL_CARD_FED),
			],
			{ x: -260, y: 0, overrides: { portrait: { x: 0, y: -148, scale: { x: 0.79, y: 0.79 } } } },
		),
		rarityBadge(C.closeUp, 95, -284, { x: 0, y: 112 }),
		text(`${C.closeUp}-name`, 'Name', '{name}', {
			...LEFT,
			x: 20,
			y: -232,
			fontSize: 34,
			fontWeight: '800',
			wordWrap: true,
			wordWrapWidth: 520,
			overrides: {
				portrait: { x: 0, y: 149, scale: { x: 0.75, y: 0.75 }, anchor: { x: 0.5, y: 0.5 } },
			},
		}),
		text(`${C.closeUp}-price`, 'Value', '{price}', {
			...LEFT,
			x: 20,
			y: -150,
			fontSize: 72,
			fontWeight: '900',
			overrides: {
				portrait: { x: 0, y: 194, scale: { x: 0.62, y: 0.62 }, anchor: { x: 0.5, y: 0.5 } },
			},
		}),
		...FACTS.map(([key, caption], i) => factRow(key, caption, i)),
	],
);

// ---------------------------------------------------------------------------------------------
// WHAT'S INSIDE, AND THE COLLECTION
// ---------------------------------------------------------------------------------------------

const INSIDE_DEF = component(
	C.inside,
	'Pack to look inside',
	fedParams([
		...PACK_PARAMS,
		['titleCaps', 'string', 'VAULT'],
		['least', 'string', '1 €'],
		['most', 'string', '100 €'],
	]),
	[
		foilPart(FOIL_PACK_DEF, `${C.inside}-pack`, 'Pack', { scale: { x: 0.7, y: 0.7 } }),
		text(`${C.inside}-title`, 'Title', '<a>{titleCaps}</a> PACK', {
			y: 290,
			fontSize: 38,
			fontWeight: '900',
			letterSpacing: 2.4,
			accent: { fill: 0xb49aff },
			paramBindings: { 'style.accent.fill': 'lightColor' },
		}),
		text(`${C.inside}-line`, 'Line', 'Cards worth {least} to <a>{most}</a>', {
			y: 334,
			fontSize: 18,
			fontWeight: '400',
			fill: INK.muted,
			accent: { fill: INK.text, fontWeight: '700' },
		}),
	],
);

const CONTENT_TILE_DEF = component(
	C.contentTile,
	'Card a pack can hold',
	CARD_PARAMS,
	tile(C.contentTile, 200, 368, [
		rect(`${C.contentTile}-edge`, 'Edge', 184, 255, 0x000000, {
			y: -57,
			borderRadius: 12,
			borderWidth: 2.5,
			paramBindings: { borderColor: 'tintColor' },
		}),
		nested(`${C.contentTile}-card`, FOIL_CARD_DEF, 0.51, FOIL_CARD_FED, { y: -57 }),
		text(`${C.contentTile}-rarity`, 'Rarity', '{rarityCaps}', {
			y: 90,
			fontSize: 12.5,
			fontWeight: '900',
			letterSpacing: 2.4,
			paramBindings: { 'style.fill': 'tintColor' },
		}),
		text(`${C.contentTile}-name`, 'Name', '{name}', {
			y: 113,
			fontSize: 16,
			fontWeight: '600',
			width: 196,
			height: 24,
			autoFit: true,
		}),
		text(`${C.contentTile}-price`, 'Value', '{price}', {
			y: 160,
			fontSize: 16,
			fontWeight: '800',
		}),
		text(`${C.contentTile}-about`, 'Card game and year', '{about}', {
			y: 136,
			fontSize: 13,
			fontWeight: '500',
			fill: INK.muted,
			width: 196,
			height: 20,
			autoFit: true,
		}),
	]),
);

const COVER_DEF = component(
	C.cover,
	'Cover',
	[{ key: 'color', kind: 'color', default: 0x000000 }],
	[
		rect(`${C.cover}-face`, 'Face', 8000, 8000, 0x000000, {
			paramBindings: { color: 'color' },
			on: [{ id: 'press', event: 'click', action: { kind: 'raise', event: 'press' } }],
		}),
	],
	{ events: [{ id: 'press' }] },
);

const DRAWER = { width: 532, box: 155, gap: 10 };
const stat = (place: number, caption: string, value: string, fill: number): LayoutNode[] => {
	const x = 25 + place * (DRAWER.box + DRAWER.gap);
	const id = `${C.drawer}-stat-${place + 1}`;
	return [
		rect(id, caption, DRAWER.box, 88, INK.box, {
			x,
			y: 137,
			...LEFT,
			borderRadius: 13,
			borderWidth: 1,
			borderColor: INK.line,
		}),
		text(`${id}-caption`, `${caption} caption`, caption, {
			...LEFT,
			x: x + 18,
			y: 117,
			fontSize: 13.5,
			fontWeight: '500',
			fill: INK.muted,
		}),
		text(`${id}-value`, `${caption} value`, value, {
			...LEFT,
			x: x + 18,
			y: 148,
			fontSize: 26,
			fontWeight: '800',
			fill,
		}),
	];
};
const DRAWER_DEF = component(
	C.drawer,
	'Collection drawer',
	fedParams([
		['worth', 'string', '4 €'],
		['spent', 'string', '20 €'],
		['packsOpened', 'string', '1'],
		['cardCount', 'string', '5'],
	]),
	[
		// Past the design's edges, so it reaches the window's on a wide one.
		rect(`${C.drawer}-panel`, 'Panel', 1400, 3200, INK.panel, {
			x: 0,
			y: 540,
			...LEFT,
			borderWidth: 1,
			borderColor: INK.line,
		}),
		text(`${C.drawer}-title`, 'Title', 'COLLECTION', {
			...LEFT,
			x: 25,
			y: 48,
			fontSize: 24,
			fontWeight: '900',
			letterSpacing: 1.8,
		}),
		...stat(0, 'Card value', '{worth}', INK.positive),
		...stat(1, 'Spent', '{spent}', INK.text),
		...stat(2, 'Packs opened', '{packsOpened}', INK.text),
		text(`${C.drawer}-cards`, 'Cards', 'CARDS <a>{cardCount}</a>', {
			...LEFT,
			x: 25,
			y: 210,
			fontSize: 15,
			fontWeight: '800',
			letterSpacing: 2.4,
			fill: INK.muted,
			accent: { fill: INK.text },
		}),
	],
);

const COLLECTION_TILE_DEF = component(
	C.collectionTile,
	'Collected card',
	CARD_PARAMS,
	tile(C.collectionTile, 156, 254, [
		container(`${C.collectionTile}-move`, 'Move', [
			picture(`${C.collectionTile}-glow`, 'Glow', 'button_glow', 270, 380, {
				y: -15,
				alpha: 0.22,
				paramBindings: { tint: 'tintColor' },
			}),
			rect(`${C.collectionTile}-edge`, 'Edge', 156, 218, 0x000000, {
				y: -17,
				borderRadius: 11,
				borderWidth: 2.5,
				paramBindings: { borderColor: 'tintColor' },
			}),
			nested(`${C.collectionTile}-card`, FOIL_CARD_DEF, 0.43, FOIL_CARD_FED, { y: -17 }),
			text(`${C.collectionTile}-price`, 'Value', '{price}', {
				y: 108,
				fontSize: 17,
				fontWeight: '800',
			}),
		]),
	]),
);

export const PACK_INTERFACE_COMPONENTS: readonly ComponentDef[] = [
	SHELF_TILE_DEF,
	COPY_DEF,
	TIER_DEF,
	BUY_DEF,
	AGAIN_DEF,
	QUANTITY_DEF,
	QUANTITY_SLIDER_DEF,
	BRAND_DEF,
	BALANCE_DEF,
	COLLECTION_CHIP_DEF,
	TURBO_DEF,
	SOUND_DEF,
	ROUND_DEF,
	BUTTON_DEF,
	CHIP_DEF,
	MENU_PANEL_DEF,
	MENU_CHOICE_DEF,
	SKIP_DEF,
	HEADING_DEF,
	HINT_DEF,
	PIP_DEF,
	RESULT_DEF,
	VALUE_DEF,
	WON_PACK_DEF,
	SOLD_DEF,
	CLOSE_UP_DEF,
	INSIDE_DEF,
	CONTENT_TILE_DEF,
	COVER_DEF,
	DRAWER_DEF,
	COLLECTION_TILE_DEF,
];

export const PACK_INTERFACE_TIMELINES: readonly CinematicDoc[] = [
	...pointerTimelines(C.shelfTile, 1.04, 0.97),
	...pointerTimelines(C.wonPack, 1.08, 0.95),
	...[C.buy, C.again].flatMap((id) => pointerTimelines(id, 1.02, 0.97)),
	...[C.button, C.chip, C.menuChoice, C.skip, C.round, C.turbo, C.sound, C.collectionChip].flatMap(
		(id) => pointerTimelines(id, 1.05, 0.95),
	),
	timeline(C.sold, 'arrive', 0.5, {
		Words: {
			alpha: [
				[0, 0],
				[0.15, 1],
			],
			scale: [
				[0, 0.5, BACK_OUT],
				[0.4, 1],
			],
		},
	}),
];
