import { FOIL_CARD_DEF, FOIL_PACK_DEF, HUD_READOUT_DEF } from '../builtinComponents';
import type { CinematicKey } from 'engine-cinematic';
import type {
	CinematicCast,
	CinematicDoc,
	ComponentDef,
	ComponentParam,
	LayoutNode,
	NodeListener,
	SmState,
	SmTransition,
	ValueBinding,
} from '../types';
import { container, PACK_COMPONENTS, rect, text } from './pack';
import { PACK_EFFECTS } from './packEffects';

export { PACK_COMPONENTS, PACK_LAYERS, packReferenceLayout } from './pack';
export { PACK_EFFECTS, PACK_PARTICLES, packStarterEffects } from './packEffects';

/**
 * The PACK starter's components and their timelines (`docs/design/pack-template.md` S3), which a new
 * pack project owns beside its screens (`./pack`) and its flow (`engine-flow-v2` `PACK_SEED_DOC`).
 * Everything the opening plays is here as an author would have made it, in the Component Editor:
 *
 *   - `packWrapper` — the pack in the player's hands: it drops in, turns with the pointer, is cut along
 *     its top by the player's own drag and torn, then stands by while its cards come out;
 *   - `packCard` — one card: it flies out face down, teases once per rarity it climbs, turns over
 *     (a longer turn for the best rarity) and flies off, or flies in to stand with the others;
 *   - `packShelfTile` — one pack of the shop's carousel, turned, shrunk and faded by how far it is from
 *     the middle; `packCollectionTile` — one card of the collection;
 *   - `packButton` — a button that raises `press`;
 *   - `packAmount` — a caption over an amount in the player's currency.
 *
 * What is heard and what bursts are cues on those timelines: `sfx:<name>` plays a sound of the
 * project's library, and an effect's own name fires it where it is placed (`./packEffects`).
 *
 * No rarity is named anywhere: a card is fed its label, colour, foil and `fromTop`, its place from
 * the best. A subpath of its own (`engine-layout/pack-starter`), so no game bundles it.
 */

/** Every machine here has this one layer, which is what the flow waits on. */
const LAYER = 'main';

type Fed = [key: string, kind: ComponentParam['kind'], preview?: string | number];
type Keys = [time: number, value: number, ease?: 'linear' | [number, number, number, number]][];

const fedParams = (fed: Fed[]): ComponentParam[] =>
	fed.map(([key, kind, preview]) => ({
		key,
		kind,
		engineProvided: true,
		...(preview !== undefined ? { default: preview } : {}),
	}));

/** A surface that takes the pointer: near-zero, not zero, so it stays hit-testable. */
const hit = (id: string, width: number, height: number, on: NodeListener[]): LayoutNode =>
	rect(id, 'Hit', width, height, 0x000000, { alpha: 0.001, on });

const fires = (id: string, event: NodeListener['event'], input: string): NodeListener => ({
	id,
	event,
	action: { kind: 'fire', input },
});

/** The coded part of a built-in foil component, as this component's own node, so a timeline and the
 *  bindings here can key it. It leans toward the pointer. */
const foilPart = (
	def: ComponentDef,
	id: string,
	label: string,
	extra: Partial<LayoutNode> = {},
): LayoutNode => {
	const [part] = (def.root as Extract<LayoutNode, { kind: 'container' }>).children;
	const node = structuredClone(part);
	return {
		...node,
		id,
		label,
		bind: { ...node.bind!, props: { ...node.bind?.props, follow: 1 } },
		...extra,
	} as LayoutNode;
};

/** A particle effect placed in a component, in the colour of one of its params. */
const effect = (
	id: string,
	effectId: string,
	light: string,
	y = 0,
	valueBindings?: ValueBinding[],
): LayoutNode => ({
	id,
	label: 'Particles',
	kind: 'effect',
	effectId,
	x: 0,
	y,
	paramBindings: { 'params.light': light },
	...(valueBindings ? { valueBindings } : {}),
});

/** Lower case and underscores: a timeline is stored under its id's R2 slug, and takes that as its id. */
const timelineId = (componentId: string, state: string): string =>
	`${componentId}_${state}`.toLowerCase();

const keysOf = (keys: Keys): CinematicKey[] =>
	keys.map(([time, value, ease = 'ease' as const]) => ({ time, value, ease }));
const actor = (name: string): CinematicCast => ({
	actorId: name,
	kind: 'node',
	target: name,
	place: {},
});

/** A component timeline: per node name, its channels' keys. A key eases out of the one before it. */
const timeline = (
	componentId: string,
	state: string,
	duration: number,
	nodes: Record<string, Record<string, Keys>>,
): CinematicDoc => ({
	schemaVersion: 1,
	id: timelineId(componentId, state),
	name: state,
	duration,
	fps: 60,
	markers: [],
	host: { kind: 'component', componentId },
	stage: {
		sceneId: null,
		cast: Object.keys(nodes).map(actor),
	},
	tracks: Object.entries(nodes).map(([name, channels]) => ({
		id: name,
		kind: 'property',
		actorId: name,
		channels: Object.fromEntries(
			Object.entries(channels).map(([channel, keys]) => [channel, keysOf(keys)]),
		),
	})),
});

/**
 * A component's timelines, each keying every channel any of them keys, at rest where it has nothing to
 * say. A state leaves what its timeline does not key as the state before left it, so without this a
 * card could stay hidden, or tilted, depending on where it came from.
 */
const wholePoses = (list: CinematicDoc[]): CinematicDoc[] => {
	const all = new Map<string, Set<string>>();
	for (const doc of list)
		for (const track of doc.tracks) {
			const node = String(track.actorId);
			const channels = all.get(node) ?? new Set<string>();
			for (const channel of Object.keys(track.channels ?? {})) channels.add(channel);
			all.set(node, channels);
		}
	const rest = (channel: string): Keys => [
		[0, channel === 'alpha' || channel.startsWith('scale') ? 1 : 0],
	];
	return list.map((doc) => {
		const keyed = new Map(
			doc.tracks.map((track) => [
				String(track.actorId),
				new Map<string, CinematicKey[]>(Object.entries(track.channels ?? {})),
			]),
		);
		const nodes = [...all].map(([node, channels]) => ({
			node,
			channels: Object.fromEntries(
				[...channels].map((channel) => [
					channel,
					keyed.get(node)?.get(channel) ?? keysOf(rest(channel)),
				]),
			),
		}));
		return {
			...doc,
			stage: { sceneId: null, cast: nodes.map(({ node }) => actor(node)) },
			tracks: nodes.map(({ node, channels }) => ({
				id: node,
				kind: 'property',
				actorId: node,
				channels,
			})),
		};
	});
};

/** What each state's timeline sets off, and when: `sfx:<sound>`, or the name of an effect the
 *  component places. */
type Cues = Record<string, [time: number, cue: string][]>;

const withCues = (list: CinematicDoc[], cues: Cues): CinematicDoc[] =>
	list.map((doc) => {
		const keys = cues[doc.name];
		if (!keys) return doc;
		return {
			...doc,
			tracks: [
				...doc.tracks,
				{
					id: 'cues',
					kind: 'cue',
					actorId: null,
					// One card's sound does not wait for the last card's to end.
					keys: keys.map(([time, cue]) =>
						cue.startsWith('sfx:') ? { time, cue, sound: { overlap: true } } : { time, cue },
					),
				},
			],
		};
	});

/** Lays the states out left to right, so the graph reads in the State Machine panel as it plays. */
const states = (componentId: string, list: (Partial<SmState> & { id: string })[]): SmState[] =>
	list.map((state, i) => ({
		timeline: timelineId(componentId, state.id),
		pos: { x: 220 * (i % 5) + 220, y: 130 * Math.floor(i / 5) + 60 },
		...state,
	}));

const on = (from: string, to: string, input: string, extra: Partial<SmTransition> = {}) => ({
	id: `${from}-${to}-${input}`,
	from,
	to,
	conditions: [{ input, op: 'fired' as const }],
	...extra,
});
/** Move on when the state's timeline has played. */
const after = (from: string, to: string, extra: Partial<SmTransition> = {}): SmTransition => ({
	id: `${from}-${to}`,
	from,
	to,
	exitTime: 1,
	...extra,
});

const BACK_OUT: [number, number, number, number] = [0.34, 1.56, 0.64, 1];
const EASE_IN: [number, number, number, number] = [0.5, 0, 0.9, 0.5];
const EASE_OUT: [number, number, number, number] = [0.1, 0.6, 0.3, 1];

// ---------------------------------------------------------------------------------------------
// THE PACK
// ---------------------------------------------------------------------------------------------

const W = PACK_COMPONENTS.wrapper;

/** The wrapper's size, and how far above its middle the foil is cut. */
const PACK = { width: 380, height: 669 };
const TEAR_LINE = -248;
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

const WRAPPER_DEF: ComponentDef = {
	id: W,
	name: 'Pack',
	version: 1,
	scope: 'project',
	category: 'overlay',
	params: [
		...(FOIL_PACK_DEF.params ?? []).map((param) =>
			param.key === 'packImage' || param.key === 'lightColor'
				? { ...param, engineProvided: true }
				: param,
		),
		...fedParams([['title', 'string', 'Pack']]),
	],
	inputs: [
		{ id: 'open', kind: 'trigger' },
		{ id: 'leave', kind: 'trigger' },
		{ id: 'sliceAt', kind: 'number', default: 0 },
		{ id: 'sliceBy', kind: 'number', default: 0 },
		{ id: 'slicing', kind: 'bool' },
	],
	root: container(`${W}-root`, 'Root', [
		container(`${W}-move`, 'Move', [
			foilPart(FOIL_PACK_DEF, `${W}-pack`, 'Pack', {
				valueBindings: [
					{ target: 'fxParam', fxParam: 'sliceAt', input: 'sliceAt' },
					slicedBy({ target: 'fxParam', fxParam: 'sliceBy' }, 1),
				],
			}),
			hit(`${W}-hit`, PACK.width + 60, PACK.height + 40, SLICE_LISTENERS),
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
		]),
		text(`${W}-title`, 'Title', -392, 44, 'title'),
		text(`${W}-hint`, 'Hint', 388, 30, undefined, 'DRAG ACROSS THE TOP TO TEAR IT OPEN'),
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
					on('torn', 'leave', 'leave', { blend: 80 }),
					after('leave', 'gone'),
				],
			},
		],
	},
};

/** Where the torn pack waits while its cards come out: low, small and out of their way. */
const ASIDE = { y: 560, scale: 0.62 };

const WRAPPER_CUES: Cues = {
	arrive: [[0, 'sfx:pack_drop']],
	tear: [
		[0, 'sfx:pack_tear'],
		[0.16, PACK_EFFECTS.tear],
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
		Title: {
			alpha: [
				[0, 0],
				[0.5, 0],
				[0.8, 1],
			],
		},
		Hint: {
			alpha: [
				[0, 0],
				[0.5, 0],
				[0.8, 0.35],
			],
		},
	}),
	timeline(W, 'sealed', 2.4, {
		Move: {
			y: [
				[0, 0],
				[1.2, -14],
				[2.4, 0],
			],
		},
		Pack: {
			'fx:tiltY': [
				[0, 0],
				[0.6, 5],
				[1.8, -5],
				[2.4, 0],
			],
			'fx:guide': [
				[0, 0.35],
				[1.2, 1],
				[2.4, 0.35],
			],
		},
		Hint: {
			alpha: [
				[0, 0.35],
				[1.2, 1],
				[2.4, 0.35],
			],
		},
	}),
	timeline(W, 'tear', 1.25, {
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
			y: [
				[0, 0],
				[0.7, 0],
				[1.25, ASIDE.y],
			],
			scale: [
				[0, 1],
				[0.14, 0.96],
				[0.34, 1.1],
				[0.7, 1],
				[1.25, ASIDE.scale],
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
				[1.25, 0.75],
			],
			'fx:lift': [
				[0, 0],
				[0.34, 120],
				[0.95, 0],
			],
		},
		Title: {
			alpha: [
				[0, 1],
				[0.2, 0],
			],
		},
		Hint: { alpha: [[0, 0]] },
	}),
	timeline(W, 'torn', 1.6, {
		Move: { y: [[0, ASIDE.y]], scale: [[0, ASIDE.scale]] },
		Pack: {
			'fx:cut': [[0, 1]],
			'fx:tear': [[0, 1]],
			'fx:light': [
				[0, 0.75],
				[0.8, 1],
				[1.6, 0.75],
			],
		},
		Title: { alpha: [[0, 0]] },
		Hint: { alpha: [[0, 0]] },
	}),
	timeline(W, 'leave', 0.4, {
		Move: {
			y: [
				[0, ASIDE.y, EASE_IN],
				[0.4, 1000],
			],
			scale: [[0, ASIDE.scale]],
		},
		Pack: { 'fx:cut': [[0, 1]], 'fx:tear': [[0, 1]], 'fx:light': [[0, 0.75]] },
		Title: { alpha: [[0, 0]] },
		Hint: { alpha: [[0, 0]] },
	}),
	timeline(W, 'gone', 0.1, {
		Move: { alpha: [[0, 0]] },
		Title: { alpha: [[0, 0]] },
		Hint: { alpha: [[0, 0]] },
	}),
]);

// ---------------------------------------------------------------------------------------------
// THE CARD
// ---------------------------------------------------------------------------------------------

const C = PACK_COMPONENTS.card;

const CARD_FED = [
	'frontImage',
	'backImage',
	'foilMaskImage',
	'foilStyle',
	'tintColor',
	'glowColor',
];

/** The best rarity's place, whatever it is called and however many there are. */
const BEST = { input: 'fromTop', op: '==' as const, value: 0 };

const CARD_DEF: ComponentDef = {
	id: C,
	name: 'Card',
	version: 1,
	scope: 'project',
	category: 'overlay',
	params: [
		...(FOIL_CARD_DEF.params ?? []).map((param) =>
			CARD_FED.includes(param.key) ? { ...param, engineProvided: true } : param,
		),
		...fedParams([
			['name', 'string', 'Card name'],
			['rarityLabel', 'string', 'Rarity'],
			['price', 'string', '1.00'],
		]),
	],
	inputs: [
		{ id: 'fromTop', kind: 'number', default: 1 },
		...['emerge', 'tease', 'reveal', 'next', 'gather', 'leave'].map((id) => ({
			id,
			kind: 'trigger' as const,
		})),
	],
	events: [{ id: 'best' }],
	root: container(`${C}-root`, 'Root', [
		container(`${C}-move`, 'Move', [
			// Behind the card, so its light shows around it.
			effect(`${C}-reveal`, PACK_EFFECTS.reveal, 'glowColor'),
			effect(`${C}-best`, PACK_EFFECTS.best, 'glowColor'),
			effect(`${C}-tease`, PACK_EFFECTS.tease, 'glowColor'),
			foilPart(FOIL_CARD_DEF, `${C}-card`, 'Card'),
			container(`${C}-info`, 'Info', [
				text(`${C}-rarity`, 'Rarity', 292, 34, 'rarityLabel'),
				text(`${C}-price`, 'Price', 338, 42, 'price'),
			]),
			hit(`${C}-hit`, 380, 520, [fires('tap', 'click', 'next')]),
		]),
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
					{ id: 'tease' },
					{ id: 'reveal' },
					{ id: 'revealBest', onEnter: [{ id: 'best', kind: 'raise', event: 'best' }] },
					{ id: 'shown' },
					{ id: 'shownBest' },
					{ id: 'flyOut' },
					{ id: 'gone' },
					{ id: 'gather' },
					{ id: 'gathered', loop: true },
					{ id: 'leave' },
				]),
				transitions: [
					on('hidden', 'emerge', 'emerge'),
					after('emerge', 'back'),
					on('back', 'tease', 'tease'),
					after('tease', 'back'),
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
					on('gathered', 'leave', 'leave', { blend: 60 }),
					after('leave', 'gone'),
				],
			},
		],
	},
};

const HIDE_INFO: Record<string, Keys> = { alpha: [[0, 0]] };
/** How strongly a face-down card shows the colour of the rarity it has climbed to. */
const RESTING = { tint: 0.55, glow: 0.35 };
/** A card among all the others is smaller, so a row of six fits. */
const GATHERED_SCALE = 0.78;

/** The turn from back to face. */
const turn = (from: number, to: number): Keys => [
	[0, 180],
	[from, 180],
	[to, 0],
];
const sway = (seconds: number, degrees: number): Keys => [
	[0, 0],
	[seconds * 0.25, degrees],
	[seconds * 0.75, -degrees],
	[seconds, 0],
];

const CARD_CUES: Cues = {
	emerge: [[0, 'sfx:card_out']],
	tease: [
		[0, 'sfx:card_tease'],
		[0.04, PACK_EFFECTS.tease],
	],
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
	leave: [[0, 'sfx:card_fly']],
};

const CARD_POSES: CinematicDoc[] = wholePoses([
	timeline(C, 'hidden', 0.1, { Move: { alpha: [[0, 0]] } }),
	// Out of the open pack, spinning, and settled face down.
	timeline(C, 'emerge', 0.75, {
		Move: {
			y: [
				[0, 400, EASE_OUT],
				[0.6, -30],
				[0.75, -40],
			],
			scale: [
				[0, 0.3, BACK_OUT],
				[0.7, 1],
			],
			alpha: [
				[0, 0],
				[0.12, 1],
			],
		},
		Card: {
			'fx:flip': [
				[0, 540, EASE_OUT],
				[0.75, 180],
			],
			'fx:tint': [[0, RESTING.tint]],
			'fx:glow': [[0, RESTING.glow]],
			'fx:lift': [
				[0, 0],
				[0.4, 160],
				[0.75, 0],
			],
		},
		Info: HIDE_INFO,
	}),
	timeline(C, 'back', 1.2, {
		Move: {
			y: [
				[0, -40],
				[0.6, -48],
				[1.2, -40],
			],
		},
		Card: {
			'fx:flip': [[0, 180]],
			'fx:tint': [[0, RESTING.tint]],
			'fx:glow': [[0, RESTING.glow]],
			'fx:tiltX': sway(1.2, 3),
		},
		Info: HIDE_INFO,
	}),
	// One rung of the rarity ladder: played once per rarity up to the card's own.
	timeline(C, 'tease', 0.34, {
		Move: {
			x: [
				[0, 0],
				[0.05, -10],
				[0.11, 10],
				[0.17, -7],
				[0.23, 5],
				[0.3, 0],
			],
			y: [[0, -40]],
			scale: [
				[0, 1],
				[0.1, 1.09],
				[0.34, 1],
			],
		},
		Card: {
			'fx:flip': [[0, 180]],
			'fx:tint': [
				[0, RESTING.tint],
				[0.08, 1],
				[0.34, RESTING.tint],
			],
			'fx:glow': [
				[0, RESTING.glow],
				[0.08, 1],
				[0.34, RESTING.glow],
			],
		},
		Info: HIDE_INFO,
	}),
	timeline(C, 'reveal', 0.55, {
		Move: {
			y: [[0, -40]],
			scale: [
				[0, 1],
				[0.25, 1.12],
				[0.55, 1],
			],
		},
		Card: {
			'fx:flip': turn(0.05, 0.5),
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
		Info: {
			alpha: [
				[0, 0],
				[0.4, 0],
				[0.55, 1],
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
			y: [[0, -40]],
			scale: [
				[0, 1],
				[0.55, 0.88],
				[0.95, 1.28],
				[1.5, 1.12],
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
		Info: {
			alpha: [
				[0, 0],
				[1.2, 0],
				[1.5, 1],
			],
		},
	}),
	timeline(C, 'shown', 0.95, {
		Move: { y: [[0, -40]] },
		Card: { 'fx:tiltY': sway(0.95, 12), 'fx:glow': [[0, 0.3]] },
	}),
	timeline(C, 'shownBest', 2.4, {
		Move: { y: [[0, -40]], scale: [[0, 1.12]] },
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
				[0, -40],
				[0.42, -260],
			],
			rotation: [
				[0, 0],
				[0.42, -24],
			],
		},
		Card: {
			'fx:glow': [[0, 0.3]],
			'fx:tiltY': [
				[0, 0],
				[0.42, -60],
			],
		},
		Info: {
			alpha: [
				[0, 1],
				[0.12, 0],
			],
		},
	}),
	timeline(C, 'gone', 0.1, { Move: { alpha: [[0, 0]] } }),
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
			scale: [[0, GATHERED_SCALE]],
		},
		Card: {
			'fx:flip': [
				[0, 360, EASE_OUT],
				[0.7, 0],
			],
			'fx:glow': [[0, 0.3]],
		},
		Info: {
			alpha: [
				[0, 0],
				[0.5, 0],
				[0.75, 1],
			],
		},
	}),
	timeline(C, 'gathered', 3, {
		Move: {
			y: [
				[0, 0],
				[1.5, -10],
				[3, 0],
			],
			scale: [[0, GATHERED_SCALE]],
		},
		Card: { 'fx:tiltY': sway(3, 10), 'fx:glow': [[0, 0.3]] },
	}),
	timeline(C, 'leave', 0.45, {
		Move: {
			y: [
				[0, 0, EASE_IN],
				[0.45, -1500],
			],
			scale: [[0, GATHERED_SCALE]],
		},
		Info: {
			alpha: [
				[0, 1],
				[0.12, 0],
			],
		},
	}),
]);

// ---------------------------------------------------------------------------------------------
// THE LISTS' TILES AND THE BUTTON
// ---------------------------------------------------------------------------------------------

/** A built-in foil component placed in a tile, taking the values the tile is fed. */
const nested = (id: string, componentId: string, scale: number, fed: string[]): LayoutNode => ({
	id,
	label: 'Foil',
	kind: 'componentInstance',
	componentId,
	x: 0,
	y: 0,
	scale: { x: scale, y: scale },
	paramBindings: Object.fromEntries(fed.map((key) => [`params.${key}`, key])),
});

/** The pointer states a tile and a button share. */
const pointerStates = (id: string): Pick<ComponentDef, 'inputs' | 'stateMachine'> => ({
	inputs: [
		{ id: 'over', kind: 'bool' },
		{ id: 'down', kind: 'bool' },
	],
	stateMachine: {
		layers: [
			{
				id: LAYER,
				entry: 'rest',
				states: states(id, [{ id: 'rest' }, { id: 'over' }, { id: 'pressed' }]),
				transitions: [
					{
						id: 'any-pressed',
						from: 'any',
						to: 'pressed',
						conditions: [{ input: 'down', op: '==', value: true }],
						blend: 60,
					},
					{
						id: 'any-over',
						from: 'any',
						to: 'over',
						conditions: [
							{ input: 'over', op: '==', value: true },
							{ input: 'down', op: '==', value: false },
						],
						blend: 140,
					},
					{
						id: 'any-rest',
						from: 'any',
						to: 'rest',
						conditions: [
							{ input: 'over', op: '==', value: false },
							{ input: 'down', op: '==', value: false },
						],
						blend: 180,
					},
				],
			},
		],
	},
});

const sets = (
	id: string,
	event: NodeListener['event'],
	input: string,
	value: boolean,
): NodeListener => ({ id, event, action: { kind: 'set', input, value } });

const POINTER_LISTENERS: NodeListener[] = [
	sets('enter', 'enter', 'over', true),
	sets('leave', 'leave', 'over', false),
	sets('leaveUp', 'leave', 'down', false),
	sets('down', 'down', 'down', true),
	sets('up', 'up', 'down', false),
];

const pointerTimelines = (id: string, over: number, pressed: number): CinematicDoc[] =>
	withCues(
		Object.entries({ rest: 1, over, pressed }).map(([state, scale]) =>
			timeline(id, state, 0.1, { Move: { scale: [[0, scale]] } }),
		),
		{ pressed: [[0, 'sfx:button_press']] },
	);

const SHELF_TILE = PACK_COMPONENTS.shelfTile;
const SHELF_TILE_SIZE = { width: 320, height: 680 };
const SHELF_PACK_SCALE = 0.8;
/** What a pack loses on its way out of the shop's middle. */
const fromMiddle = (target: 'scale' | 'alpha', beside: number): ValueBinding => ({
	target,
	param: 'offCentre',
	outMin: 1,
	outMax: beside,
});

const SHELF_TILE_DEF: ComponentDef = {
	id: SHELF_TILE,
	name: 'Shop pack',
	version: 1,
	scope: 'project',
	category: 'ui',
	params: fedParams([
		['title', 'string', 'Pack'],
		['price', 'string', '1.00'],
		['packImage', 'image'],
		['lightColor', 'color', 0xffffff],
		// Its place in the shop's carousel; in any other list it is in the middle.
		['fromCentre', 'number', 0],
		['offCentre', 'number', 0],
	]),
	...pointerStates(SHELF_TILE),
	root: container(
		`${SHELF_TILE}-root`,
		'Root',
		[
			// The list lays its tiles out from their top-left corner.
			container(
				`${SHELF_TILE}-middle`,
				'Middle',
				[
					container(`${SHELF_TILE}-move`, 'Move', [
						effect(`${SHELF_TILE}-halo`, PACK_EFFECTS.halo, 'lightColor', -60, [
							fromMiddle('alpha', 0),
						]),
						foilPart(FOIL_PACK_DEF, `${SHELF_TILE}-pack`, 'Pack', {
							y: -60,
							scale: { x: SHELF_PACK_SCALE, y: SHELF_PACK_SCALE },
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
						text(`${SHELF_TILE}-title`, 'Title', 242, 34, 'title', '', {
							valueBindings: [fromMiddle('alpha', 0)],
						}),
						text(`${SHELF_TILE}-price`, 'Price', 290, 42, 'price', '', {
							valueBindings: [fromMiddle('alpha', 0)],
						}),
						hit(
							`${SHELF_TILE}-hit`,
							SHELF_TILE_SIZE.width,
							SHELF_TILE_SIZE.height,
							POINTER_LISTENERS,
						),
					]),
				],
				{
					x: SHELF_TILE_SIZE.width / 2,
					y: SHELF_TILE_SIZE.height / 2,
					valueBindings: [fromMiddle('scale', 0.78), fromMiddle('alpha', 0.55)],
				},
			),
		],
		SHELF_TILE_SIZE,
	),
};

const COLLECTION_TILE = PACK_COMPONENTS.collectionTile;
const COLLECTION_TILE_SIZE = { width: 220, height: 380 };

const COLLECTION_TILE_DEF: ComponentDef = {
	id: COLLECTION_TILE,
	name: 'Collected card',
	version: 1,
	scope: 'project',
	category: 'ui',
	params: [
		...(FOIL_CARD_DEF.params ?? [])
			.filter((param) => CARD_FED.includes(param.key))
			.map((param) => ({ ...param, engineProvided: true })),
		...fedParams([
			['rarityLabel', 'string', 'Rarity'],
			['price', 'string', '1.00'],
		]),
	],
	root: container(
		`${COLLECTION_TILE}-root`,
		'Root',
		[
			container(
				`${COLLECTION_TILE}-middle`,
				'Middle',
				[
					// The tile's size, for the list that lays it out.
					rect(
						`${COLLECTION_TILE}-box`,
						'Box',
						COLLECTION_TILE_SIZE.width,
						COLLECTION_TILE_SIZE.height,
						0x000000,
						{ y: COLLECTION_TILE_SIZE.height / 2 - 150, alpha: 0 },
					),
					nested(`${COLLECTION_TILE}-card`, FOIL_CARD_DEF.id, 0.55, CARD_FED),
					text(`${COLLECTION_TILE}-rarity`, 'Rarity', 165, 24, 'rarityLabel'),
					text(`${COLLECTION_TILE}-price`, 'Price', 195, 28, 'price'),
				],
				{ x: COLLECTION_TILE_SIZE.width / 2, y: 150 },
			),
		],
		COLLECTION_TILE_SIZE,
	),
};

const BUTTON = PACK_COMPONENTS.button;
const BUTTON_SIZE = { width: 320, height: 92 };

const BUTTON_DEF: ComponentDef = {
	id: BUTTON,
	name: 'Pack button',
	version: 1,
	scope: 'project',
	category: 'ui',
	params: [{ key: 'label', kind: 'string', default: 'BUTTON' }],
	events: [{ id: 'press' }],
	...pointerStates(BUTTON),
	root: container(`${BUTTON}-root`, 'Root', [
		container(`${BUTTON}-move`, 'Move', [
			rect(`${BUTTON}-face`, 'Face', BUTTON_SIZE.width, BUTTON_SIZE.height, 0x5b3df5, {
				borderRadius: 24,
				borderWidth: 3,
				borderColor: 0xb7a8ff,
			} as Partial<LayoutNode>),
			text(`${BUTTON}-label`, 'Label', 0, 34, 'label', 'BUTTON'),
			hit(`${BUTTON}-hit`, BUTTON_SIZE.width, BUTTON_SIZE.height, [
				...POINTER_LISTENERS,
				{ id: 'press', event: 'click', action: { kind: 'raise', event: 'press' } },
			]),
		]),
	]),
};

const hudRoot = HUD_READOUT_DEF.root as Extract<LayoutNode, { kind: 'container' }>;

/** The HUD readout's caption and value, without its tile. */
const AMOUNT_DEF: ComponentDef = {
	...HUD_READOUT_DEF,
	id: PACK_COMPONENTS.amount,
	name: 'Pack amount',
	version: 1,
	scope: 'project',
	root: { ...hudRoot, children: hudRoot.children.filter((node) => node.id !== 'hudReadout-bg') },
};

/** The starter's components, which a project owns: an author restyles, re-times or replaces them. */
export const PACK_STARTER_COMPONENTS: readonly ComponentDef[] = [
	WRAPPER_DEF,
	CARD_DEF,
	SHELF_TILE_DEF,
	COLLECTION_TILE_DEF,
	BUTTON_DEF,
	AMOUNT_DEF,
];

/** The timelines those components' states play, one per state. */
export const PACK_STARTER_TIMELINES: readonly CinematicDoc[] = [
	...withCues(WRAPPER_POSES, WRAPPER_CUES),
	...withCues(CARD_POSES, CARD_CUES),
	...pointerTimelines(SHELF_TILE, 1.06, 0.97),
	...pointerTimelines(BUTTON, 1.05, 0.95),
];
