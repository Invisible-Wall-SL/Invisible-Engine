import { FOIL_CARD_DEF, FOIL_LIGHT_DEF, FOIL_PACK_DEF } from '../builtinComponents';
import type {
	CinematicDoc,
	ComponentDef,
	ComponentParam,
	LayoutNode,
	NodeListener,
	ValueBinding,
} from '../types';
import { PACK_COMPONENTS } from './pack';
import { PACK_EFFECTS } from './packEffects';
import { PACK_INTERFACE_COMPONENTS, PACK_INTERFACE_TIMELINES } from './packInterface';
import {
	after,
	BACK_OUT,
	container,
	EASE_IN,
	EASE_OUT,
	effect,
	fedParams,
	fires,
	FOIL_CARD_FED,
	foilPart,
	hit,
	INK,
	LAYER,
	on,
	rect,
	shownWhile,
	states,
	text,
	timeline,
	wholePoses,
	withCues,
	type Cues,
	type Keys,
} from './packNodes';

export { PACK_COMPONENTS, PACK_LAYERS, packReferenceLayout } from './pack';
export { PACK_EFFECTS, PACK_PARTICLES, packStarterEffects } from './packEffects';

/**
 * The PACK starter's components and their timelines (`docs/design/pack-template.md` S3), which a new
 * pack project owns beside its screens (`./pack`) and its flow (`engine-flow-v2` `PACK_SEED_DOC`).
 * Everything the opening plays is here as an author would have made it, in the Component Editor:
 *
 *   - `packWrapper` — the pack in the player's hands, or all of them fanned out: it drops in, turns with
 *     the pointer, is cut along its top by the player's own drag and torn, and the cards inside stand out of it, one fewer for each that has come out. Before each card it comes back
 *     up and climbs, once per rarity up to the card's, its inside alight in that rarity's colour, then
 *     sinks out of the way;
 *   - `packCard` — one card. Alone it spins up out of the pack face down, turns over (a longer turn
 *     for the best rarity) and flies off. Among the others it flies in face up, or is dealt face down
 *     and turned over;
 *   - `packLight` — the light behind them, in the pack's or the rarity's colour;
 *   - `packTell` — the rarity a card has climbed to, then what it is worth.
 *
 * The shop's, the result's and the collection's own are in `./packInterface`. What is heard and what
 * bursts are cues on those timelines: `sfx:<name>` plays a sound of the project's library, and an
 * effect's own name fires it where it is placed (`./packEffects`).
 *
 * No rarity is named anywhere: a card is fed its label, colour, foil and `fromTop`, its place from
 * the best. A subpath of its own (`engine-layout/pack-starter`), so no game bundles it.
 */

/** A built-in's params, the ones the game feeds marked as such. */
const withFed = (def: ComponentDef, fed: readonly string[]): ComponentParam[] =>
	(def.params ?? []).map((param) =>
		fed.includes(param.key) ? { ...param, engineProvided: true } : param,
	);

// ---------------------------------------------------------------------------------------------
// THE PACK
// ---------------------------------------------------------------------------------------------

const W = PACK_COMPONENTS.wrapper;

/** How large the pack stands, its size there, and how far above its middle the foil is cut. */
const PACK_SCALE = 0.87;
const PACK = { width: 330, height: 582 };
const TEAR_LINE = -216;
/** How much of the pack a slice has to cross: `whole` tears it there and then, `enough` when let go. */
const SLICE = { whole: 0.8, enough: 0.4 };

/** The player's own slice: where it starts and how far it runs follow the pointer; let go too soon and
 *  it closes again. */
const SLICE_LISTENERS: NodeListener[] = [
	{
		id: 'sliceFrom',
		event: 'down',
		action: {
			kind: 'track',
			input: 'sliceAt',
			pointer: 'x',
			from: -PACK.width / 2,
			to: PACK.width / 2,
		},
	},
	{ id: 'sliceStart', event: 'dragStart', action: { kind: 'set', input: 'slicing', value: true } },
	{
		id: 'slice',
		event: 'drag',
		action: { kind: 'track', input: 'sliceBy', pointer: 'dx', from: 0, to: PACK.width },
	},
	{ id: 'sliceEnd', event: 'dragEnd', action: { kind: 'set', input: 'slicing', value: false } },
	{ id: 'sliceClose', event: 'dragEnd', action: { kind: 'set', input: 'sliceBy', value: 0 } },
	...(['left', 'right'] as const).map((direction) => ({
		...fires(`slice-${direction}`, 'swipe', 'open'),
		swipe: { direction, threshold: PACK.width * SLICE.enough },
	})),
];
/** `sliceBy` drives this from `-outMax` to `outMax`. */
const slicedBy = (binding: ValueBinding, outMax: number): ValueBinding => ({
	...binding,
	input: 'sliceBy',
	inMin: -1,
	inMax: 1,
	outMin: -outMax,
	outMax,
	smooth: 0.08,
});

/** The room several packs share, in the pack's own units. */
const ROOM: Record<string, number> = {
	roomWidth: 1950,
	roomHeight: 890,
	tallRoomWidth: 600,
	tallRoomHeight: 850,
};
/** Slices the pack; where several stand, a wider one takes a slice anywhere across them. */
const sliceHit = (id: string, width: number, height: number, extra: Partial<LayoutNode> = {}) =>
	({ ...hit(id, width, height, SLICE_LISTENERS), ...extra }) as LayoutNode;

const WRAPPER_DEF: ComponentDef = {
	id: W,
	name: 'Pack',
	version: 1,
	scope: 'project',
	category: 'overlay',
	params: [
		...withFed(FOIL_PACK_DEF, [
			'packImage',
			'title',
			'price',
			'description',
			'lightColor',
			'insideColor',
			'packsShown',
			'cardsInside',
			'cardBackImage',
		]).map((param) => (param.key in ROOM ? { ...param, default: ROOM[param.key] } : param)),
	],
	inputs: [
		{ id: 'open', kind: 'trigger' },
		{ id: 'climb', kind: 'trigger' },
		{ id: 'climbed', kind: 'number', default: 0 },
		{ id: 'sink', kind: 'trigger' },
		{ id: 'leave', kind: 'trigger' },
		{ id: 'sliceAt', kind: 'number', default: 0 },
		{ id: 'sliceBy', kind: 'number', default: 0 },
		{ id: 'slicing', kind: 'bool' },
	],
	root: container(`${W}-root`, 'Root', [
		container(
			`${W}-closer`,
			'Closer as it climbs',
			[
				container(`${W}-move`, 'Move', [
					foilPart(FOIL_PACK_DEF, `${W}-pack`, 'Pack', {
						scale: { x: PACK_SCALE, y: PACK_SCALE },
						valueBindings: [
							{ target: 'fxParam', fxParam: 'sliceAt', input: 'sliceAt' },
							slicedBy({ target: 'fxParam', fxParam: 'sliceBy' }, 1),
						],
					}),
					sliceHit(`${W}-hit`, PACK.width + 60, PACK.height + 40),
					sliceHit(`${W}-hit-several`, 1700, 800, {
						overrides: { portrait: { width: 1010 / 1.8, height: 1330 / 1.8 } },
						valueBindings: [shownWhile('packsShown', { from: 2 })],
					}),
					container(
						`${W}-bursts`,
						'Particles of one pack',
						[
							// At the slice's moving end.
							effect(`${W}-sparks`, PACK_EFFECTS.slice, 'lightColor', TEAR_LINE, [
								{ target: 'visible', input: 'slicing' },
								{
									target: 'x',
									input: 'sliceAt',
									outMin: -PACK.width / 2,
									outMax: PACK.width / 2,
								},
								slicedBy({ target: 'x' }, PACK.width),
							]),
							effect(`${W}-tear`, PACK_EFFECTS.tear, 'lightColor', TEAR_LINE),
							effect(`${W}-climb`, PACK_EFFECTS.climb, 'insideColor', TEAR_LINE),
						],
						{ valueBindings: [shownWhile('packsShown', { from: 2, below: true })] },
					),
				]),
			],
			{
				valueBindings: [
					{
						target: 'scale',
						input: 'climbed',
						inMin: 0,
						inMax: 10,
						outMin: 1,
						outMax: 1.4,
						smooth: 0.1,
					},
				],
			},
		),
	]),
	stateMachine: {
		layers: [
			{
				id: LAYER,
				entry: 'arrive',
				states: states(W, [
					{ id: 'arrive' },
					{ id: 'sealed', loop: true },
					{ id: 'tear' },
					{ id: 'torn', loop: true },
					{ id: 'climb' },
					{ id: 'sink' },
					{ id: 'aside', loop: true },
					{ id: 'leave' },
					{ id: 'gone' },
				]),
				transitions: [
					after('arrive', 'sealed'),
					on('sealed', 'tear', 'open', { blend: 80 }),
					...([1, -1] as const).map((way) => ({
						id: `sealed-tear-${way > 0 ? 'right' : 'left'}`,
						from: 'sealed',
						to: 'tear',
						conditions: [
							{
								input: 'sliceBy',
								op: way > 0 ? ('>=' as const) : ('<=' as const),
								value: way * SLICE.whole,
							},
						],
						blend: 80,
					})),
					after('tear', 'torn'),
					on('torn', 'climb', 'climb', { blend: 50 }),
					// Up again from where it waited, already climbing.
					on('aside', 'climb', 'climb', { blend: 260 }),
					after('climb', 'torn'),
					on('torn', 'sink', 'sink', { blend: 80 }),
					after('sink', 'aside'),
					on('aside', 'leave', 'leave', { blend: 80 }),
					on('sink', 'leave', 'leave', { blend: 80 }),
					after('leave', 'gone'),
				],
			},
		],
	},
};

/** How far down the torn pack waits while its cards come out: its top edge just on the screen. */
const ASIDE = 609;
/** How long one rung of the climb takes, in seconds. */
const CLIMB = 0.36;
/** The torn pack, open and alight. */
const TORN = { 'fx:cut': [[0, 1]], 'fx:tear': [[0, 1]], 'fx:light': [[0, 0.75]] } satisfies Record<
	string,
	Keys
>;
const HIDDEN: Record<string, Keys> = { alpha: [[0, 0]] };
/** A breath, from `low` up and back over `seconds`. */
const breath = (seconds: number, low: number, high = 1): Keys => [
	[0, low],
	[seconds / 2, high],
	[seconds, low],
];
const sway = (seconds: number, degrees: number): Keys => [
	[0, 0],
	[seconds * 0.25, degrees],
	[seconds * 0.75, -degrees],
	[seconds, 0],
];

const WRAPPER_CUES: Cues = {
	arrive: [[0, 'sfx:pack_drop']],
	tear: [
		[0, 'sfx:pack_tear'],
		[0.16, PACK_EFFECTS.tear],
	],
	climb: [
		[0, 'sfx:card_tease'],
		[0.04, PACK_EFFECTS.climb],
	],
	leave: [[0, 'sfx:card_fly']],
};

const WRAPPER_POSES: CinematicDoc[] = wholePoses([
	timeline(W, 'arrive', 0.8, {
		Move: {
			y: [
				[0, -900, EASE_OUT],
				[0.55, 30],
				[0.8, 0],
			],
			scale: [
				[0, 0.7, BACK_OUT],
				[0.7, 1],
			],
		},
		Pack: {
			'fx:tiltY': [
				[0, -70, EASE_OUT],
				[0.8, 0],
			],
			'fx:guide': [
				[0, 0],
				[0.5, 0],
				[0.8, 0.35],
			],
		},
	}),
	timeline(W, 'sealed', 2.4, {
		Move: { y: breath(2.4, 0, -14) },
		Pack: { 'fx:tiltY': sway(2.4, 5), 'fx:guide': breath(2.4, 0.35) },
	}),
	timeline(W, 'tear', 0.95, {
		Move: {
			x: [
				[0, 0],
				[0.16, 0],
				[0.21, -12],
				[0.27, 12],
				[0.33, -8],
				[0.39, 6],
				[0.46, 0],
			],
			scale: [
				[0, 1],
				[0.14, 0.96],
				[0.34, 1.1],
				[0.8, 1],
			],
		},
		Pack: {
			'fx:guide': [
				[0, 1],
				[0.12, 0],
			],
			// The rest of the way, from wherever the player's slice is.
			'fx:cut': [
				[0, 0, 'linear'],
				[0.14, 1],
			],
			'fx:tear': [
				[0, 0],
				[0.16, 0, EASE_OUT],
				[0.95, 1],
			],
			'fx:light': [
				[0, 0],
				[0.14, 0.2],
				[0.34, 1],
				[0.95, 0.75],
			],
			'fx:lift': [
				[0, 0],
				[0.34, 120],
				[0.95, 0],
			],
		},
	}),
	timeline(W, 'torn', 1.6, { Pack: { ...TORN, 'fx:light': breath(1.6, 0.75) } }),
	// One rung of the rarity ladder: played once per rarity up to the card's own.
	timeline(W, 'climb', CLIMB, {
		Move: {
			x: [
				[0, 0],
				[0.04, -9],
				[0.1, 8],
				[0.16, -5],
				[0.22, 0],
			],
			rotation: [
				[0, 0],
				[0.05, -2.4],
				[0.12, 2],
				[0.18, -1],
				[0.24, 0],
			],
		},
		Pack: {
			...TORN,
			'fx:light': [
				[0, 0.8],
				[0.08, 1.5],
				[CLIMB, 0.75],
			],
		},
	}),
	// As a card spins up out of it.
	timeline(W, 'sink', 0.5, {
		Move: {
			y: [
				[0, 0, EASE_OUT],
				[0.5, ASIDE],
			],
		},
		Pack: TORN,
	}),
	timeline(W, 'aside', 1.6, {
		Move: { y: [[0, ASIDE]] },
		Pack: { ...TORN, 'fx:light': breath(1.6, 0.75) },
	}),
	timeline(W, 'leave', 0.4, {
		Move: {
			y: [
				[0, ASIDE, EASE_IN],
				[0.4, 1700],
			],
		},
		Pack: TORN,
	}),
	timeline(W, 'gone', 0.1, { Move: HIDDEN }),
]);

// ---------------------------------------------------------------------------------------------
// THE CARD
// ---------------------------------------------------------------------------------------------

const C = PACK_COMPONENTS.card;

/** The best rarity's place, whatever it is called and however many there are. */
const BEST = { input: 'fromTop', op: '==' as const, value: 0 };
/** `card` is a card's place in the opening once it stands among the others, and -1 while it is alone. */
const ALONE = -1;

const CARD_DEF: ComponentDef = {
	id: C,
	name: 'Card',
	version: 1,
	scope: 'project',
	category: 'overlay',
	params: [
		...withFed(FOIL_CARD_DEF, FOIL_CARD_FED),
		...fedParams([
			['size', 'number', 1],
			['kept', 'number', 0],
			['sold', 'number', 0],
		]),
	],
	inputs: [
		{ id: 'fromTop', kind: 'number', default: 1 },
		{ id: 'card', kind: 'number', default: ALONE },
		...['emerge', 'reveal', 'next', 'gather', 'deal', 'turn', 'leave'].map((id) => ({
			id,
			kind: 'trigger' as const,
		})),
	],
	events: [{ id: 'best' }, { id: 'pick', payload: [{ name: 'card', type: { t: 'int' } }] }],
	root: container(`${C}-root`, 'Root', [
		// A tap anywhere hurries the card that is alone on the screen.
		rect(`${C}-anywhere`, 'Anywhere', 2400, 2000, 0x000000, {
			alpha: 0.001,
			on: [fires('tap', 'click', 'next')],
			valueBindings: [{ target: 'visible', input: 'card', threshold: 0, below: true }],
		}),
		container(
			`${C}-size`,
			'Size',
			[
				container(`${C}-move`, 'Move', [
					// Behind the card, so its light shows around it.
					effect(`${C}-reveal`, PACK_EFFECTS.reveal, 'glowColor'),
					effect(`${C}-best`, PACK_EFFECTS.best, 'glowColor'),
					effect(`${C}-tease`, PACK_EFFECTS.tease, 'glowColor'),
					container(
						`${C}-settled`,
						'Settled',
						[foilPart(FOIL_CARD_DEF, `${C}-card`, 'Card')],
						// One sold or kept on its own steps back.
						{
							valueBindings: [
								{ target: 'alpha', param: 'sold', outMin: 1, outMax: 0.15, smooth: 0.2 },
								{ target: 'scale', param: 'kept', outMin: 1, outMax: 0.88, smooth: 0.2 },
							],
						},
					),
					hit(`${C}-hit`, 340, 480, [
						fires('tap', 'click', 'next'),
						{
							id: 'pick',
							event: 'click',
							action: { kind: 'raise', event: 'pick', payload: { card: { input: 'card' } } },
						},
					]),
				]),
			],
			{ valueBindings: [{ target: 'scale', param: 'size', outMin: 0, outMax: 1, clamp: false }] },
		),
	]),
	stateMachine: {
		layers: [
			{
				id: LAYER,
				entry: 'hidden',
				states: states(C, [
					{ id: 'hidden' },
					{ id: 'emerge' },
					{ id: 'back', loop: true },
					{ id: 'reveal' },
					{ id: 'revealBest', onEnter: [{ id: 'best', kind: 'raise', event: 'best' }] },
					{ id: 'shown' },
					{ id: 'shownBest' },
					{ id: 'flyOut' },
					{ id: 'gone' },
					{ id: 'gather' },
					{ id: 'deal' },
					{ id: 'dealt', loop: true },
					{ id: 'turn' },
					{ id: 'gathered', loop: true },
					{ id: 'leave' },
				]),
				transitions: [
					on('hidden', 'emerge', 'emerge'),
					after('emerge', 'back'),
					{
						...on('back', 'revealBest', 'reveal'),
						conditions: [{ input: 'reveal', op: 'fired' }, BEST],
					},
					on('back', 'reveal', 'reveal'),
					after('reveal', 'shown'),
					after('revealBest', 'shownBest'),
					on('shown', 'flyOut', 'next', { blend: 60 }),
					after('shown', 'flyOut'),
					on('shownBest', 'flyOut', 'next', { blend: 60 }),
					after('shownBest', 'flyOut', { blend: 120 }),
					after('flyOut', 'gone'),
					on('hidden', 'gather', 'gather'),
					after('gather', 'gathered'),
					on('hidden', 'deal', 'deal'),
					after('deal', 'dealt'),
					on('dealt', 'turn', 'turn', { blend: 60 }),
					after('turn', 'gathered'),
					on('gathered', 'leave', 'leave', { blend: 60 }),
					after('leave', 'gone'),
				],
			},
		],
	},
};

/** How strongly a face-down card shows the colour of the rarity it has climbed to. */
const RESTING = { tint: 0.55, glow: 0.35 };
/** How large the card alone on the screen stands, and one among the others. */
const BIG = 1.235;
const AMONG = 0.676;

const CARD_CUES: Cues = {
	emerge: [[0, 'sfx:card_out']],
	reveal: [
		[0, 'sfx:card_reveal'],
		[0.22, PACK_EFFECTS.reveal],
	],
	revealBest: [
		[0, 'sfx:card_best'],
		[0.72, PACK_EFFECTS.best],
	],
	flyOut: [[0, 'sfx:card_fly']],
	gather: [[0, 'sfx:card_gather']],
	deal: [[0, 'sfx:card_out']],
	turn: [
		[0.1, 'sfx:card_reveal'],
		[0.3, PACK_EFFECTS.tease],
	],
	leave: [[0, 'sfx:card_fly']],
};

/** Face down, glowing in the colour it has climbed to. */
const FACE_DOWN: Record<string, Keys> = {
	'fx:flip': [[0, 180]],
	'fx:tint': [[0, RESTING.tint]],
	'fx:glow': [[0, RESTING.glow]],
};

const CARD_POSES: CinematicDoc[] = wholePoses([
	timeline(C, 'hidden', 0.1, { Move: HIDDEN }),
	// Out of the open pack from behind its front, small, once round as it comes up, and face down.
	timeline(C, 'emerge', 0.7, {
		Move: {
			y: [
				[0, TEAR_LINE + 40, BACK_OUT],
				[0.7, 0],
			],
			rotation: [
				[0, 360, BACK_OUT],
				[0.7, 0],
			],
			scale: [
				[0, BIG * 0.35, BACK_OUT],
				[0.7, BIG],
			],
			alpha: [
				[0, 0],
				[0.05, 1],
			],
		},
		Card: {
			...FACE_DOWN,
			'fx:lift': [
				[0, 0],
				[0.35, 100],
				[0.7, 0],
			],
		},
	}),
	timeline(C, 'back', 1.2, {
		Move: { y: breath(1.2, 0, -8), scale: [[0, BIG]] },
		Card: { ...FACE_DOWN, 'fx:tiltX': sway(1.2, 3) },
	}),
	timeline(C, 'reveal', 0.55, {
		Move: {
			scale: [
				[0, BIG],
				[0.25, BIG * 1.12],
				[0.55, BIG],
			],
		},
		Card: {
			'fx:flip': [
				[0, 180],
				[0.05, 180],
				[0.5, 0],
			],
			'fx:tint': [
				[0, RESTING.tint],
				[0.55, 0],
			],
			'fx:glow': [
				[0, RESTING.glow],
				[0.25, 1],
				[0.55, 0.3],
			],
			'fx:lift': [
				[0, 0],
				[0.28, 180],
				[0.55, 0],
			],
		},
	}),
	// The best rarity holds its breath, turns twice and comes closer.
	timeline(C, 'revealBest', 1.5, {
		Move: {
			x: [
				[0, 0],
				[0.1, -6],
				[0.2, 6],
				[0.3, -10],
				[0.4, 10],
				[0.5, -14],
				[0.6, 0],
			],
			scale: [
				[0, BIG],
				[0.55, BIG * 0.88],
				[0.95, BIG * 1.2],
				[1.5, BIG * 1.06],
			],
		},
		Card: {
			'fx:flip': [
				[0, 180],
				[0.55, 180, EASE_OUT],
				[1.3, -360],
			],
			'fx:tint': [
				[0, RESTING.tint],
				[0.5, 1],
				[1.5, 0],
			],
			'fx:glow': [
				[0, RESTING.glow],
				[0.5, 1],
				[1.5, 0.8],
			],
			'fx:lift': [
				[0, 0],
				[0.55, -120],
				[0.95, 320],
				[1.5, 60],
			],
		},
	}),
	timeline(C, 'shown', 0.95, {
		Move: { scale: [[0, BIG]] },
		Card: { 'fx:tiltY': sway(0.95, 12), 'fx:glow': [[0, 0.3]] },
	}),
	timeline(C, 'shownBest', 2.4, {
		Move: { scale: [[0, BIG * 1.06]] },
		Card: {
			'fx:tiltY': sway(2.4, 22),
			'fx:tiltX': sway(2.4, 6),
			'fx:lift': [[0, 60]],
			'fx:glow': [
				[0, 0.8],
				[0.6, 1],
				[1.2, 0.7],
				[1.8, 1],
				[2.4, 0.8],
			],
		},
	}),
	timeline(C, 'flyOut', 0.42, {
		Move: {
			x: [
				[0, 0, EASE_IN],
				[0.42, -1300],
			],
			y: [
				[0, 0],
				[0.42, -220],
			],
			rotation: [
				[0, 0],
				[0.42, -24],
			],
			scale: [[0, BIG]],
		},
		Card: {
			'fx:glow': [[0, 0.3]],
			'fx:tiltY': [
				[0, 0],
				[0.42, -60],
			],
		},
	}),
	timeline(C, 'gone', 0.1, { Move: HIDDEN }),
	timeline(C, 'gather', 0.75, {
		Move: {
			y: [
				[0, 1500, BACK_OUT],
				[0.75, 0],
			],
			rotation: [
				[0, 30],
				[0.7, 0],
			],
			scale: [[0, AMONG]],
		},
		Card: {
			'fx:flip': [
				[0, 360, EASE_OUT],
				[0.7, 0],
			],
			'fx:glow': [[0, 0.3]],
		},
	}),
	// Several packs: every card is dealt face down first.
	timeline(C, 'deal', 0.5, {
		Move: {
			y: [
				[0, 1500, BACK_OUT],
				[0.5, 0],
			],
			rotation: [
				[0, -24],
				[0.45, 0],
			],
			scale: [[0, AMONG]],
		},
		Card: { 'fx:flip': [[0, 180]] },
	}),
	timeline(C, 'dealt', 1.6, {
		Move: { y: breath(1.6, 0, -6), scale: [[0, AMONG]] },
		Card: { 'fx:flip': [[0, 180]] },
	}),
	// Then it spins, takes its rarity's colour and lands face up.
	timeline(C, 'turn', 0.85, {
		Move: {
			scale: [
				[0, AMONG],
				[0.45, AMONG * 1.22],
				[0.85, AMONG],
			],
		},
		Card: {
			'fx:flip': [
				[0, 180],
				[0.8, -360],
			],
			'fx:tint': [
				[0, 0],
				[0.3, 1],
				[0.75, 0],
			],
			'fx:glow': [
				[0, 0],
				[0.35, 1],
				[0.85, 0.3],
			],
		},
	}),
	timeline(C, 'gathered', 3, {
		Move: { y: breath(3, 0, -10), scale: [[0, AMONG]] },
		Card: { 'fx:tiltY': sway(3, 10), 'fx:glow': [[0, 0.3]] },
	}),
	timeline(C, 'leave', 0.45, {
		Move: {
			y: [
				[0, 0, EASE_IN],
				[0.45, -1500],
			],
			scale: [[0, AMONG]],
		},
	}),
]);

// ---------------------------------------------------------------------------------------------
// THE LIGHT AND THE WORDS
// ---------------------------------------------------------------------------------------------

const L = PACK_COMPONENTS.light;

const LIGHT_DEF: ComponentDef = {
	id: L,
	name: 'Light',
	version: 1,
	scope: 'project',
	category: 'overlay',
	params: [...withFed(FOIL_LIGHT_DEF, ['lightColor']), ...fedParams([['packsShown', 'number', 1]])],
	inputs: ['hold', 'burst', 'step', 'follow', 'down', 'shine', 'rest', 'out'].map((id) => ({
		id,
		kind: 'trigger' as const,
	})),
	root: container(`${L}-root`, 'Root', [
		// Dimmer behind several packs, which it would show between.
		container(`${L}-dim`, 'Dim', [foilPart(FOIL_LIGHT_DEF, `${L}-light`, 'Light')], {
			valueBindings: [
				{ target: 'alpha', param: 'packsShown', inMin: 1, inMax: 2, outMin: 1, outMax: 0.4 },
			],
		}),
	]),
	stateMachine: {
		layers: [
			{
				id: LAYER,
				entry: 'shop',
				states: states(L, [
					{ id: 'shop', loop: true },
					{ id: 'hold', loop: true },
					{ id: 'burst' },
					{ id: 'open', loop: true },
					{ id: 'step' },
					{ id: 'lit', loop: true },
					{ id: 'down', loop: true },
					{ id: 'shine' },
					{ id: 'rest', loop: true },
					{ id: 'out', loop: true },
				]),
				transitions: [
					...['hold', 'burst', 'shine'].map((id) => on('any', id, id, { blend: 80 })),
					// Up from the waiting pack's opening, with the pack.
					on('down', 'step', 'step', { blend: 260 }),
					...['burst', 'open', 'step', 'shine', 'lit'].map((id) =>
						on(id, 'step', 'step', { blend: 120 }),
					),
					on('any', 'down', 'down'),
					on('any', 'lit', 'follow', { blend: 300 }),
					on('any', 'rest', 'rest', { blend: 600 }),
					on('any', 'out', 'out', { blend: 400 }),
					after('burst', 'open'),
					after('step', 'open'),
					after('shine', 'lit'),
				],
			},
		],
	},
};

/** The light's three dials: how bright its rays are, how far they reach, and the glow around them. */
const light = (
	state: string,
	seconds: number,
	strength: Keys | number,
	reach: Keys | number,
	halo: number,
	y = 0,
): CinematicDoc => {
	const keys = (value: Keys | number): Keys => (typeof value === 'number' ? [[0, value]] : value);
	return timeline(L, state, seconds, {
		Light: {
			y: [[0, y]],
			'fx:strength': keys(strength),
			'fx:reach': keys(reach),
			'fx:halo': [[0, halo]],
		},
	});
};
/** A flash that settles where the light stays lit. */
const flash = (seconds: number, high: number): Keys => [
	[0, 0.45],
	[seconds * 0.25, high],
	[seconds, 0.45],
];

const LIGHT_POSES: CinematicDoc[] = [
	light('shop', 1, 0.3, 0.55, 1),
	light('hold', 1, 0.34, 0.6, 0.7),
	light(
		'burst',
		0.95,
		[
			[0, 0.34],
			[0.16, 0.34],
			[0.4, 1.1],
			[0.95, 0.45],
		],
		[
			[0, 0.6],
			[0.4, 1],
		],
		0.7,
		TEAR_LINE,
	),
	// At the pack's opening, then behind the card that came out of it.
	light('open', 1, 0.45, 1, 0.7, TEAR_LINE),
	light('step', CLIMB, flash(CLIMB, 1.25), 1, 0.7, TEAR_LINE),
	light('lit', 1, 0.45, 1, 0.7),
	light('down', 1, 0.45, 1, 0.7, ASIDE + TEAR_LINE),
	light('shine', 0.9, flash(0.9, 1.2), 1, 0.7),
	light('rest', 1, 0.24, 1, 0.3),
	light('out', 1, 0, 1, 0),
];

const T = PACK_COMPONENTS.tell;

/** Lines written from the left on a wide screen, and round the middle on a portrait one. */
const BESIDE = { anchor: { x: 0, y: 0.5 } } as const;
const UNDER = (y: number, by: number) => ({
	portrait: { y, anchor: { x: 0.5, y: 0.5 }, scale: { x: by, y: by } },
});

const TELL_DEF: ComponentDef = {
	id: T,
	name: 'Rarity and value',
	version: 1,
	scope: 'project',
	category: 'overlay',
	params: fedParams([
		['rarityCaps', 'string', 'RARITY'],
		['price', 'string', '1.00'],
		['lightColor', 'color', 0xffffff],
		['name', 'string', 'Card name'],
		['game', 'string', 'Card game'],
		['released', 'string', 'Set · 2026'],
	]),
	inputs: ['step', 'found', 'hide'].map((id) => ({ id, kind: 'trigger' as const })),
	root: container(`${T}-root`, 'Root', [
		text(`${T}-rarity`, 'Rarity', '{rarityCaps}', {
			fontSize: 61,
			fontWeight: '900',
			letterSpacing: 8.5,
			dropShadow: { alpha: 0.7, blur: 24, distance: 0 },
			paramBindings: { 'style.fill': 'lightColor', 'style.dropShadow.color': 'lightColor' },
		}),
		text(`${T}-value`, 'Value', '{price}', {
			y: 40,
			fontSize: 67,
			fontWeight: '900',
			dropShadow: { color: 0x000000, alpha: 0.8, blur: 16, distance: 0 },
		}),
		// Beside the card, and under it on a portrait screen.
		container(
			`${T}-about`,
			'About the card',
			[
				text(`${T}-name`, 'Name', '{name}', {
					...BESIDE,
					fontSize: 30,
					fontWeight: '800',
					wordWrap: true,
					wordWrapWidth: 420,
					overrides: UNDER(0, 0.72),
				}),
				text(`${T}-game`, 'Card game', '{game}', {
					...BESIDE,
					y: 42,
					fontSize: 19,
					fontWeight: '500',
					fill: INK.muted,
					overrides: UNDER(24, 0.72),
				}),
				text(`${T}-released`, 'Set and year', '{released}', {
					...BESIDE,
					y: 70,
					fontSize: 19,
					fontWeight: '500',
					fill: INK.muted,
					overrides: UNDER(44, 0.72),
				}),
			],
			{ x: 300, y: 350, overrides: { portrait: { x: 0, y: 736 } } },
		),
	]),
	stateMachine: {
		layers: [
			{
				id: LAYER,
				entry: 'hidden',
				states: states(T, [
					{ id: 'hidden' },
					{ id: 'step' },
					{ id: 'said', loop: true },
					{ id: 'found' },
					{ id: 'hide' },
				]),
				transitions: [
					on('any', 'step', 'step'),
					after('step', 'said'),
					on('any', 'found', 'found', { blend: 80 }),
					on('any', 'hide', 'hide', { blend: 80 }),
					after('hide', 'hidden'),
				],
			},
		],
	},
};

const TELL_POSES: CinematicDoc[] = wholePoses([
	timeline(T, 'hidden', 0.1, { Rarity: HIDDEN, Value: HIDDEN, 'About the card': HIDDEN }),
	timeline(T, 'step', 0.3, {
		Rarity: {
			alpha: [
				[0, 0],
				[0.08, 1],
			],
			scale: [
				[0, 1.7, EASE_OUT],
				[0.22, 1],
			],
		},
		Value: HIDDEN,
		'About the card': HIDDEN,
	}),
	timeline(T, 'said', 0.5, { Value: HIDDEN, 'About the card': HIDDEN }),
	timeline(T, 'found', 0.4, {
		Rarity: {
			y: [
				[0, 0],
				[0.2, -22],
			],
			scale: [
				[0, 1],
				[0.2, 0.45],
			],
		},
		Value: {
			alpha: [
				[0, 0],
				[0.08, 0],
				[0.2, 1],
			],
			scale: [
				[0, 0.5],
				[0.12, 0.5, BACK_OUT],
				[0.4, 1],
			],
		},
		'About the card': {
			alpha: [
				[0, 0],
				[0.15, 0],
				[0.4, 1],
			],
			x: [
				[0, 30],
				[0.15, 30, EASE_OUT],
				[0.4, 0],
			],
		},
	}),
	timeline(T, 'hide', 0.1, { Rarity: HIDDEN, Value: HIDDEN, 'About the card': HIDDEN }),
]);

/** The starter's components, which a project owns: an author restyles, re-times or replaces them. */
export const PACK_STARTER_COMPONENTS: readonly ComponentDef[] = [
	WRAPPER_DEF,
	CARD_DEF,
	LIGHT_DEF,
	TELL_DEF,
	...PACK_INTERFACE_COMPONENTS,
];

/** The timelines those components' states play, one per state. */
export const PACK_STARTER_TIMELINES: readonly CinematicDoc[] = [
	...withCues(WRAPPER_POSES, WRAPPER_CUES),
	...withCues(CARD_POSES, CARD_CUES),
	...LIGHT_POSES,
	...TELL_POSES,
	...PACK_INTERFACE_TIMELINES,
];
