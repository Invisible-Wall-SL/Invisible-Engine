import { FOIL_CARD_DEF, FOIL_PACK_DEF, HUD_READOUT_DEF } from '../builtinComponents';
import type { CinematicKey } from 'engine-cinematic';
import type {
	CinematicCast,
	CinematicDoc,
	ComponentDef,
	ContainerNode,
	ComponentParam,
	LayoutDoc,
	LayoutNode,
	NodeListener,
	Scene,
	SmState,
	SmTransition,
	TextNode,
} from '../types';

/**
 * The PACK starter (`docs/design/pack-template.md` S3): the screens, components and timelines a new
 * pack project owns. Its flow is `engine-flow-v2` `PACK_SEED_DOC`. Everything the opening plays is
 * here as an author would have made it, in the Component Editor and the Scene Editor:
 *
 *   - `packWrapper` — the pack in the player's hands: it drops in, waits for a tap or a swipe, is cut
 *     and torn, then stands by while its cards come out;
 *   - `packCard` — one card: it flies out face down, teases once per rarity it climbs, turns over
 *     (a longer turn for the best rarity) and flies off, or flies in to stand with the others;
 *   - `packShelfTile`, `packCollectionTile` — one entry of the shop's and the collection's lists;
 *   - `packButton` — a button that raises `press`;
 *   - `packAmount` — a caption over an amount in the player's currency.
 *
 * No rarity is named anywhere: a card is fed its label, colour, foil and `fromTop`, its place from
 * the best. Not on the package entry, so no game bundles it.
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

const container = (
	id: string,
	label: string,
	children: LayoutNode[],
	extra: Partial<ContainerNode> = {},
): ContainerNode => ({ id, label, kind: 'container', x: 0, y: 0, children, ...extra });

const text = (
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

const rect = (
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

/** A surface that takes the pointer: near-zero, not zero, so it stays hit-testable. */
const hit = (id: string, width: number, height: number, on: NodeListener[]): LayoutNode =>
	rect(id, 'Hit', width, height, 0x000000, { alpha: 0.001, on });

const fires = (id: string, event: NodeListener['event'], input: string): NodeListener => ({
	id,
	event,
	action: { kind: 'fire', input },
});

/** The coded part of a built-in foil component, as this component's own node, so a timeline here can
 *  key it. */
const foilPart = (def: ComponentDef, id: string, label: string): LayoutNode => {
	const [part] = (def.root as Extract<LayoutNode, { kind: 'container' }>).children;
	return { ...structuredClone(part), id, label };
};

const timelineId = (componentId: string, state: string): string => `${componentId}-${state}`;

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
	],
	root: container(`${W}-root`, 'Root', [
		container(`${W}-move`, 'Move', [
			foilPart(FOIL_PACK_DEF, `${W}-pack`, 'Pack'),
			hit(`${W}-hit`, 420, 600, [
				fires('tap', 'click', 'open'),
				{ ...fires('slice', 'swipe', 'open'), swipe: { threshold: 40 } },
			]),
		]),
		text(`${W}-title`, 'Title', -350, 44, 'title'),
		text(`${W}-hint`, 'Hint', 350, 30, undefined, 'SWIPE OR TAP TO OPEN'),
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

const WRAPPER_TIMELINES: CinematicDoc[] = wholePoses([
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
				[0.6, 14],
				[1.8, -14],
				[2.4, 0],
			],
			'fx:tiltX': [
				[0, 0],
				[1.2, 5],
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
	timeline(W, 'tear', 1.5, {
		Move: {
			x: [
				[0, 0],
				[0.42, 0],
				[0.47, -12],
				[0.53, 12],
				[0.59, -8],
				[0.65, 6],
				[0.72, 0],
			],
			y: [
				[0, 0],
				[0.95, 0],
				[1.5, ASIDE.y],
			],
			scale: [
				[0, 1],
				[0.4, 0.96],
				[0.6, 1.1],
				[0.95, 1],
				[1.5, ASIDE.scale],
			],
		},
		Pack: {
			'fx:guide': [
				[0, 1],
				[0.35, 0],
			],
			'fx:cut': [
				[0, 0, 'linear'],
				[0.4, 1],
			],
			'fx:tear': [
				[0, 0],
				[0.42, 0, EASE_OUT],
				[1.2, 1],
			],
			'fx:light': [
				[0, 0],
				[0.4, 0.2],
				[0.6, 1],
				[1.5, 0.75],
			],
			'fx:lift': [
				[0, 0],
				[0.6, 120],
				[1.2, 0],
			],
		},
		Title: {
			alpha: [
				[0, 1],
				[0.3, 0],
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

const CARD_TIMELINES: CinematicDoc[] = wholePoses([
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
				[0, 1000, BACK_OUT],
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
				[0.45, -1100],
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
	Object.entries({ rest: 1, over, pressed }).map(([state, scale]) =>
		timeline(id, state, 0.1, { Move: { scale: [[0, scale]] } }),
	);

const SHELF_TILE = PACK_COMPONENTS.shelfTile;
const SHELF_TILE_SIZE = { width: 300, height: 500 };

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
						nested(`${SHELF_TILE}-pack`, FOIL_PACK_DEF.id, 0.68, ['packImage', 'lightColor']),
						text(`${SHELF_TILE}-title`, 'Title', 215, 32, 'title'),
						text(`${SHELF_TILE}-price`, 'Price', 255, 38, 'price'),
						hit(
							`${SHELF_TILE}-hit`,
							SHELF_TILE_SIZE.width,
							SHELF_TILE_SIZE.height,
							POINTER_LISTENERS,
						),
					]),
				],
				{ x: SHELF_TILE_SIZE.width / 2, y: SHELF_TILE_SIZE.height / 2 },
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
	...WRAPPER_TIMELINES,
	...CARD_TIMELINES,
	...pointerTimelines(SHELF_TILE, 1.06, 0.97),
	...pointerTimelines(BUTTON, 1.05, 0.95),
];

// ---------------------------------------------------------------------------------------------
// THE SCREENS
// ---------------------------------------------------------------------------------------------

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
	placed(id, line, BUTTON, x, y, { label: line });

const caption = (id: string, line: string, x: number, y: number, fontSize: number): LayoutNode =>
	text(id, line, y, fontSize, undefined, line, { x });

/** A plain number from the game: how many, never money. */
const count = (id: string, source: string, x: number, y: number): LayoutNode =>
	placed(id, id, 'textBox', x, y, { text: '0', source, fontSize: 36 });

/** An amount of money, in the player's currency. */
const amount = (id: string, line: string, source: string, x: number, y: number): LayoutNode =>
	placed(id, line, AMOUNT_DEF.id, x, y, { label: line, valueSource: source, source, fontSize: 40 });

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

const SCENES: Scene[] = [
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
			list('pack-shelf', 'Shelf', 'packShelf', SHELF_TILE, 470, {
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
			list('pack-won', 'Won packs', 'wonPacks', SHELF_TILE, 940, {
				layout: { direction: 'row', gap: 10 },
				scale: { x: 0.45, y: 0.45 },
			}),
		],
	},
	{
		id: 'packOpening',
		name: 'Opening',
		nodes: [
			spawnLayer(PACK_LAYERS.stage, 'Stage', [W, C], 4),
			spawnLayer(PACK_LAYERS.gathered, 'All cards', [C], 12),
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
			list('pack-collection-cards', 'Cards', 'packCollection', COLLECTION_TILE, 610, {
				layout: { direction: 'grid', columns: 7, gap: 20 },
				scroll: { height: 800 },
			}),
		],
	},
];

export function packReferenceLayout(): LayoutDoc {
	return {
		version: 1,
		projectKey: 'pack',
		gameType: 'pack',
		mainSizesMap: { desktop: SIZE, tablet: SIZE, landscape: SIZE, portrait: SIZE },
		scenes: structuredClone(SCENES),
		updatedAt: '2026-12-23T00:00:00.000Z',
	};
}
