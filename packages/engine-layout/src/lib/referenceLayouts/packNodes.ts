import type { CinematicKey } from 'engine-cinematic';
import type {
	CinematicCast,
	CinematicDoc,
	ComponentDef,
	ComponentParam,
	ContainerNode,
	LayoutNode,
	NodeListener,
	RectNode,
	SmState,
	SmTransition,
	SpriteNode,
	TextNode,
	TextStyle,
	ValueBinding,
} from '../types';

/**
 * How the PACK starter's screens (`./pack`) and components (`./packParts`, `./packInterface`) are
 * written down: the page's colours and type, and one short maker per kind of node, timeline and state.
 */

/** The page's colours. A pack's and a rarity's own come from Game Config. */
export const INK = {
	page: 0x050508,
	panel: 0x12131c,
	box: 0x1a1b26,
	line: 0x2a2c3a,
	edge: 0x2c2c33,
	text: 0xf4f5ff,
	muted: 0xa1a8bc,
	positive: 0x73e8bd,
	dark: 0x07080c,
} as const;

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** The starter's own sheet of icons and lights (`scripts/pack-starter/make-files.mjs`). */
const SHEET = 'pack_ui';

export const container = (
	id: string,
	label: string,
	children: LayoutNode[],
	extra: Partial<ContainerNode> = {},
): ContainerNode => ({ id, label, kind: 'container', x: 0, y: 0, children, ...extra });

type Words = TextStyle & Partial<Omit<TextNode, 'style' | 'kind' | 'id' | 'text'>>;
const NODE_FIELDS = [
	'x',
	'y',
	'anchor',
	'alpha',
	'width',
	'height',
	'autoFit',
	'overrides',
	'paramBindings',
	'valueBindings',
] as const satisfies readonly (keyof TextNode)[];

/** A line of text, centred on its place unless told: `{name}` in it reads a param. */
export const text = (id: string, label: string, line: string, of: Words = {}): TextNode => {
	const node: Record<string, unknown> = {};
	const style: Record<string, unknown> = { ...of };
	for (const field of NODE_FIELDS) {
		if (field in style) node[field] = style[field];
		delete style[field];
	}
	return {
		id,
		label,
		kind: 'text',
		x: 0,
		y: 0,
		anchor: { x: 0.5, y: 0.5 },
		text: line,
		...node,
		style: {
			fontFamily: FONT,
			fontSize: 20,
			fontWeight: '700',
			fill: INK.text,
			align: 'center',
			...(of.height !== undefined ? { verticalAlign: 'middle' } : {}),
			...style,
		},
	};
};

export const rect = (
	id: string,
	label: string,
	width: number,
	height: number,
	color: number,
	extra: Partial<RectNode> = {},
): RectNode => ({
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
});

/** One picture of the starter's sheet. */
export const picture = (
	id: string,
	label: string,
	region: string,
	width: number,
	height: number,
	extra: Partial<SpriteNode> = {},
): SpriteNode => ({
	id,
	label,
	kind: 'sprite',
	assetKey: SHEET,
	region,
	x: 0,
	y: 0,
	anchor: { x: 0.5, y: 0.5 },
	width,
	height,
	...extra,
});

/** Shown while `param` is on (or from `from` up); `below` turns it round. */
export const shownWhile = (
	param: string,
	{ from, below }: { from?: number; below?: true } = {},
): ValueBinding => ({
	target: 'visible',
	param,
	...(from !== undefined ? { threshold: from } : {}),
	...(below ? { below } : {}),
});

/** Every machine here has this one layer, which is what the flow waits on. */
export const LAYER = 'main';

export type Fed = [key: string, kind: ComponentParam['kind'], preview?: string | number];
export type Keys = [
	time: number,
	value: number,
	ease?: 'linear' | [number, number, number, number],
][];

export const fedParams = (fed: Fed[]): ComponentParam[] =>
	fed.map(([key, kind, preview]) => ({
		key,
		kind,
		engineProvided: true,
		...(preview !== undefined ? { default: preview } : {}),
	}));

/** A surface that takes the pointer: near-zero, not zero, so it stays hit-testable. */
export const hit = (id: string, width: number, height: number, on: NodeListener[]): LayoutNode =>
	rect(id, 'Hit', width, height, 0x000000, { alpha: 0.001, on });

export const fires = (id: string, event: NodeListener['event'], input: string): NodeListener => ({
	id,
	event,
	action: { kind: 'fire', input },
});

/** The coded part of a built-in foil component, as this component's own node, so a timeline and the
 *  bindings here can key it. It leans toward the pointer. */
export const foilPart = (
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

/** What a card is fed of the built-in Foil Card's params. */
export const FOIL_CARD_FED = [
	'frontImage',
	'name',
	'backImage',
	'foilMaskImage',
	'foilStyle',
	'foilStrength',
	'tintColor',
	'glowColor',
];

/** A particle effect placed in a component, in the colour of one of its params. */
export const effect = (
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
export const timeline = (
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
export const wholePoses = (list: CinematicDoc[]): CinematicDoc[] => {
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
export type Cues = Record<string, [time: number, cue: string][]>;

export const withCues = (list: CinematicDoc[], cues: Cues): CinematicDoc[] =>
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
export const states = (
	componentId: string,
	list: (Partial<SmState> & { id: string })[],
): SmState[] =>
	list.map((state, i) => ({
		timeline: timelineId(componentId, state.id),
		pos: { x: 220 * (i % 5) + 220, y: 130 * Math.floor(i / 5) + 60 },
		...state,
	}));

export const on = (from: string, to: string, input: string, extra: Partial<SmTransition> = {}) => ({
	id: `${from}-${to}-${input}`,
	from,
	to,
	conditions: [{ input, op: 'fired' as const }],
	...extra,
});
/** Move on when the state's timeline has played. */
export const after = (
	from: string,
	to: string,
	extra: Partial<SmTransition> = {},
): SmTransition => ({
	id: `${from}-${to}`,
	from,
	to,
	exitTime: 1,
	...extra,
});

export const BACK_OUT: [number, number, number, number] = [0.34, 1.56, 0.64, 1];
export const EASE_IN: [number, number, number, number] = [0.5, 0, 0.9, 0.5];
export const EASE_OUT: [number, number, number, number] = [0.1, 0.6, 0.3, 1];

/** The pointer states a tile and a button share. */
export const pointerStates = (id: string): Pick<ComponentDef, 'inputs' | 'stateMachine'> => ({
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

export const POINTER_LISTENERS: NodeListener[] = [
	sets('enter', 'enter', 'over', true),
	sets('leave', 'leave', 'over', false),
	sets('leaveUp', 'leave', 'down', false),
	sets('down', 'down', 'down', true),
	sets('up', 'up', 'down', false),
];

export const pointerTimelines = (id: string, over: number, pressed: number): CinematicDoc[] =>
	withCues(
		Object.entries({ rest: 1, over, pressed }).map(([state, scale]) =>
			timeline(id, state, 0.1, { Move: { scale: [[0, scale]] } }),
		),
		{ pressed: [[0, 'sfx:button_press']] },
	);
