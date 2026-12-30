/**
 * Invisible Flow v2 — the `pack` template vocabulary (`docs/design/pack-template.md` §4).
 *
 * A pack game shares the standard palette's PRESENTATION surfaces, as a card game does, and none of
 * its reel, spin, bet or payline ones. What it adds is the shop and the opening: buy a pack, open
 * it, loop its cards, keep or sell them, open the packs it held. Flow decides no outcome: the pack's
 * content comes from the game server, or from the demo.
 *
 * Nothing here names a rarity. A card carries its place on the ladder the author edits in Game Config
 * (`rarity` from the lowest, `fromTop` from the best) and the `steps` it climbs to get there.
 */

import type { ActionDecl, EventDecl, StructDecl, TemplateVocabulary, TypeRef } from '../types';

import { standardVocabulary } from './standardVocab';

export const PACK_TEMPLATE_ID = 'pack';

const STRING = { t: 'string' } as const;
const INT = { t: 'int' } as const;
const FLOAT = { t: 'float' } as const;
const BOOL = { t: 'bool' } as const;
const INSTANCE = { t: 'instance' } as const;
const PACK_CARD = { t: 'struct', name: 'PackCard' } as const;
const PACK_STEP = { t: 'struct', name: 'PackStep' } as const;
const PACK = { t: 'struct', name: 'Pack' } as const;
const listOf = (of: TypeRef): TypeRef => ({ t: 'list', of });

/** Why a pack was not handed over — `engine-game` `PACK_REFUSALS`. */
export const PACK_REFUSAL_REASONS = ['busy', 'unknown', 'balance', 'sealed', 'server'] as const;

/** What a player can ask the demo's next packs to hold — `game-config` `PACK_DEMO_OPENINGS`. */
export const PACK_DEMO_OPENING_NAMES = [
	'random',
	'noMystery',
	'mystery',
	'card',
	'cards',
	'cardPack',
	'cardsPack',
] as const;

const STRUCTS: StructDecl[] = [
	{
		name: 'PackStep',
		fields: [
			{ name: 'card', type: INT },
			{ name: 'rarity', type: INT },
			{ name: 'fromTop', type: INT },
			{ name: 'id', type: STRING },
			{ name: 'label', type: STRING },
			{ name: 'color', type: STRING },
		],
	},
	{
		name: 'PackCard',
		fields: [
			{ name: 'index', type: INT },
			{ name: 'id', type: STRING },
			{ name: 'name', type: STRING },
			{ name: 'value', type: FLOAT },
			{ name: 'rarity', type: INT },
			// A float, so it can feed a component's number input as it is.
			{ name: 'fromTop', type: FLOAT },
			// Its index again, for the same reason, and how far along the list it is, 0 to 1, or from its end.
			{ name: 'place', type: FLOAT },
			{ name: 'along', type: FLOAT },
			{ name: 'fromEnd', type: FLOAT },
			{ name: 'column', type: FLOAT },
			{ name: 'line', type: FLOAT },
			{ name: 'size', type: FLOAT },
			{ name: 'rarityId', type: STRING },
			{ name: 'rarityLabel', type: STRING },
			{ name: 'steps', type: listOf(PACK_STEP) },
		],
	},
	{
		name: 'Pack',
		fields: [
			{ name: 'id', type: STRING },
			{ name: 'tier', type: STRING },
			{ name: 'name', type: STRING },
			{ name: 'price', type: FLOAT },
			{ name: 'won', type: BOOL },
		],
	},
];

const PACK_PAYLOAD = [
	{ name: 'tier', type: STRING, description: "The pack's tier id." },
	{ name: 'name', type: STRING, description: "The pack's name." },
	{ name: 'price', type: FLOAT, description: "The pack's price." },
	{ name: 'won', type: BOOL, description: 'True for a pack won in an opening, not bought.' },
	{ name: 'count', type: INT, description: 'How many packs, bought together.' },
];

const SETTLED_PAYLOAD = [
	{ name: 'count', type: INT, description: 'How many cards.' },
	{ name: 'value', type: FLOAT, description: 'What they are worth together.' },
];

const PACK_EVENTS: EventDecl[] = [
	{
		name: 'shelfReady',
		payload: [{ name: 'packs', type: INT, description: 'How many packs are on the shelf.' }],
		category: 'lifecycle',
		description: 'The shelf is stocked: its packs and prices are known.',
	},
	{
		name: 'packBought',
		payload: PACK_PAYLOAD,
		category: 'book',
		description: "A sealed pack is in the player's hands. Show the opening here.",
	},
	{
		name: 'packOpened',
		payload: [
			...PACK_PAYLOAD,
			{ name: 'cards', type: INT, description: 'How many cards it held.' },
			{ name: 'wonPacks', type: INT, description: 'How many packs it held.' },
			{
				name: 'bestFromTop',
				type: INT,
				description: "The best card's rarity counted from the top: 0 is the best there is.",
			},
			{ name: 'value', type: FLOAT, description: 'What the whole pack was worth.' },
		],
		category: 'book',
		description: 'The pack was opened: its cards can be looped.',
	},
	{
		name: 'cardsKept',
		payload: SETTLED_PAYLOAD,
		category: 'book',
		description: 'Cards went to the collection.',
	},
	{
		name: 'cardsSold',
		payload: SETTLED_PAYLOAD,
		category: 'book',
		description: 'Cards were sold: the balance went up by their value.',
	},
	{
		name: 'packRefused',
		payload: [
			{ name: 'reason', type: { t: 'enum', name: 'PackRefusal' }, description: 'Why not.' },
		],
		category: 'book',
		description: 'A pack was not handed over: too little balance, or no answer.',
	},
];

const CARD_CHOICE = {
	name: 'card',
	type: INT,
	optional: true,
	description: "The card's index; unset for every card not kept or sold yet.",
};

const PACK_ACTION_DECLS: ActionDecl[] = [
	{
		name: 'buyPack',
		params: [
			{
				name: 'tier',
				type: STRING,
				optional: true,
				description: "The pack's tier id; unset for the one selected in the shop.",
			},
			{
				name: 'count',
				type: INT,
				optional: true,
				description: 'How many, 1 to 10; unset for one.',
			},
		],
		category: 'command',
	},
	{
		name: 'selectPack',
		params: [{ name: 'tier', type: STRING, description: 'The tier the shop turns to.' }],
		category: 'command',
	},
	{
		name: 'setPackQuantity',
		params: [
			{
				name: 'count',
				type: INT,
				optional: true,
				description: 'How many the shop buys at once, 1 to 10.',
			},
			{
				name: 'along',
				type: FLOAT,
				optional: true,
				description: 'Instead: how far along a slider from the fewest to the most, 0 to 1.',
			},
		],
		category: 'command',
	},
	{ name: 'lookInside', params: [], category: 'command' },
	{
		name: 'setDemoOpening',
		params: [
			{
				name: 'opening',
				type: { t: 'enum', name: 'PackDemoOpening' },
				description:
					'Demo play only. What the next packs hold: as the odds fall, no mystery pack or one in each, or one card or several with or without one.',
			},
		],
		category: 'command',
	},
	{
		name: 'takeWonPack',
		params: [
			{
				name: 'pack',
				type: STRING,
				optional: true,
				description: "The won pack's id; unset for the oldest.",
			},
		],
		category: 'command',
	},
	{ name: 'openPack', params: [], category: 'command' },
	{ name: 'keepCards', params: [CARD_CHOICE], category: 'command' },
	{ name: 'sellCards', params: [CARD_CHOICE], category: 'command' },
	{
		name: 'arrangeCards',
		params: [
			{ name: 'across', type: INT, description: 'The most cards side by side.' },
			{
				name: 'acrossPortrait',
				type: INT,
				optional: true,
				description: 'The same on a portrait screen; unset for no difference.',
			},
			{
				name: 'down',
				type: INT,
				optional: true,
				description:
					'The most lines at full size: more cards than fit stand smaller. Unset for any.',
			},
			{
				name: 'downPortrait',
				type: INT,
				optional: true,
				description: 'The same on a portrait screen; unset for no difference.',
			},
			{
				name: 'largest',
				type: FLOAT,
				optional: true,
				description: 'How large a few cards may stand, 1 being full size; unset for 1.',
			},
		],
		category: 'command',
	},
	{
		name: 'showCard',
		params: [
			{ name: 'instance', type: INSTANCE, description: 'The spawned component that shows it.' },
			{ name: 'card', type: INT, description: "The card's index in the open pack." },
			{
				name: 'step',
				type: INT,
				optional: true,
				description:
					'Show it only as far as this rarity of its climb (0 is the lowest); unset for its own.',
			},
			{
				name: 'size',
				type: FLOAT,
				optional: true,
				description:
					"The component's `size` param, such as a card's in its arrangement; unset for 1.",
			},
		],
		category: 'effect',
	},
	{
		name: 'lightPack',
		params: [
			{ name: 'instance', type: INSTANCE, description: 'The spawned pack to light from inside.' },
			{ name: 'card', type: INT, description: 'The card whose colour pours out of it.' },
			{
				name: 'step',
				type: INT,
				optional: true,
				description: "This rarity of the card's climb (0 is the lowest); unset for its own.",
			},
		],
		category: 'effect',
	},
	{
		name: 'takeCards',
		params: [
			{ name: 'instance', type: INSTANCE, description: 'The spawned pack they come out of.' },
			{
				name: 'count',
				type: INT,
				optional: true,
				description: 'How many fewer cards stand out of each torn pack it shows; unset for one.',
			},
		],
		category: 'effect',
	},
	{
		name: 'seeCard',
		params: [{ name: 'card', type: INT, description: 'The card the opening has now shown.' }],
		category: 'effect',
	},
	{
		name: 'focusCard',
		params: [
			{
				name: 'card',
				type: INT,
				optional: true,
				description: 'The card to look at closely; unset for none.',
			},
			{
				name: 'by',
				type: INT,
				optional: true,
				description: 'Instead: this many cards further among the ones left.',
			},
		],
		category: 'effect',
	},
	{
		name: 'inspectCard',
		params: [
			{
				name: 'card',
				type: STRING,
				optional: true,
				description: 'The collected card to look at closely, by its list key; unset for none.',
			},
		],
		category: 'effect',
	},
	{
		name: 'sellCollected',
		params: [
			{
				name: 'card',
				type: INT,
				optional: true,
				description: "The card's place in the collection; unset for every card in it.",
			},
		],
		category: 'command',
	},
	{
		name: 'showPack',
		params: [
			{ name: 'instance', type: INSTANCE, description: 'The spawned component that shows it.' },
			{
				name: 'pack',
				type: STRING,
				optional: true,
				description: "A won pack's id or a tier; unset for the pack in the player's hands.",
			},
		],
		category: 'effect',
	},
];

/** Every action the pack runtime backs. */
export const PACK_ACTIONS: readonly string[] = /* @__PURE__ */ PACK_ACTION_DECLS.map(
	(action) => action.name,
);

const KEPT_EVENTS = new Set([
	'load',
	'tapToStart',
	'turbo',
	'settings',
	'soundToggle',
	'gameRules',
]);
const KEPT_ACTIONS = new Set([
	'cameraEffect',
	'elementEffect',
	'stopElementEffect',
	'openGameRules',
	'openSettings',
	'toggleTurbo',
	'toggleSound',
	'toggleFullscreen',
]);
const KEPT_CUES = new Set([
	'soundMusic',
	'soundOnce',
	'soundLoop',
	'soundStop',
	'uiShow',
	'uiHide',
	'transition',
]);
const KEPT_ENUMS = new Set([
	'SymbolName',
	'CameraEffectKind',
	'ElementFxKind',
	'ElementFxTarget',
	'MusicName',
	'SoundEffectName',
	'SoundName',
]);

// `@__PURE__`: a runtime built without this family drops it (`docs/design/phase-11.md` §2.2).
const standard = /* @__PURE__ */ standardVocabulary({ templateId: PACK_TEMPLATE_ID });

export const PACK_VOCAB: TemplateVocabulary = /* @__PURE__ */ (() => ({
	templateId: PACK_TEMPLATE_ID,
	structs: STRUCTS,
	enums: [
		...standard.enums.filter((e) => KEPT_ENUMS.has(e.name)),
		{ name: 'PackRefusal', values: [...PACK_REFUSAL_REASONS] },
		{ name: 'PackDemoOpening', values: [...PACK_DEMO_OPENING_NAMES] },
	],
	events: [...standard.events.filter((e) => KEPT_EVENTS.has(e.name)), ...PACK_EVENTS],
	actions: [...standard.actions.filter((a) => KEPT_ACTIONS.has(a.name)), ...PACK_ACTION_DECLS],
	cues: standard.cues.filter((c) => KEPT_CUES.has(c.name)),
	collections: [
		{ name: 'cards', of: PACK_CARD },
		{ name: 'cardsBestLast', of: PACK_CARD },
		{ name: 'cardsByValue', of: PACK_CARD },
		{ name: 'wonPacks', of: PACK },
		{ name: 'shelf', of: PACK },
	],
	values: [
		{ name: 'balance', type: FLOAT, description: "The player's balance." },
		{ name: 'cardCount', type: INT, description: 'How many cards the open pack held.' },
		{ name: 'packCount', type: INT, description: 'How many packs were opened together.' },
		{ name: 'packQuantity', type: INT, description: 'How many the shop buys at once.' },
		{
			name: 'focusedCard',
			type: INT,
			description: 'The card looked at closely, by index; -1 for none.',
		},
		{ name: 'cardsLeft', type: INT, description: 'Its cards not kept or sold yet.' },
		{ name: 'cardsLeftValue', type: FLOAT, description: 'What those cards are worth.' },
		{ name: 'wonPackCount', type: INT, description: 'Packs won and not opened yet.' },
		{ name: 'collectionCount', type: INT, description: 'Cards in the collection.' },
		{
			name: 'inspectedCard',
			type: INT,
			description: 'The collected card looked at closely, by its place; -1 for none.',
		},
		{ name: 'turbo', type: BOOL, description: 'Whether the player has turbo on.' },
	],
}))();

/** The `$engine` keys the pack runtime answers: the lists, and every value but `balance`, which the
 *  shared reader answers for every game. */
export const PACK_ENGINE_KEYS = [
	'cards',
	'cardsBestLast',
	'cardsByValue',
	'wonPacks',
	'shelf',
	'cardCount',
	'packCount',
	'packQuantity',
	'focusedCard',
	'cardsLeft',
	'cardsLeftValue',
	'wonPackCount',
	'collectionCount',
	'inspectedCard',
	'turbo',
] as const;
