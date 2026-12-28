import type { EffectDoc, EmitterConfigV3, EmitterLayer } from 'engine-fx';

/**
 * The pack starter's particle effects, over its own sheet of four white pictures (`glow`, `spark`,
 * `star`, `shard`; `scripts/pack-starter/make-files.mjs`). Each is one burst fired by the timeline
 * cue of its own name, or runs for as long as its node is shown (`slice`), and takes its
 * colour from where it is placed: the pack's light, or the card's rarity. A new pack project owns them, so an author edits them in Invisible FX.
 */
export const PACK_EFFECTS = {
	tear: 'pack_tear',
	slice: 'pack_slice',
	climb: 'pack_climb',
	tease: 'card_tease',
	reveal: 'card_reveal',
	best: 'card_best',
} as const;

/** The pictures the effects draw with, which the starter's sheet has to hold. */
export const PACK_PARTICLES = ['glow', 'spark', 'star', 'shard'] as const;

type Curve = [time: number, value: number][];

interface Burst {
	picture: (typeof PACK_PARTICLES)[number];
	count: number;
	/** How long the burst takes to leave, seconds. */
	over: number;
	/** How long a particle lives, seconds. */
	life: [min: number, max: number];
	alpha: Curve;
	scale: Curve;
	/** px/s outward, and what pulls it: `fall` in px/s². Absent ⇒ it stays where it is born. */
	speed?: [min: number, max: number];
	fall?: number;
	/** Points along its flight, as a spark does. */
	pointed?: boolean;
	/** Degrees per second it tumbles, either way. */
	spin?: number;
	from: { circle: number; inner?: number } | { width: number; height: number };
	at?: { x: number; y: number };
	/** Adds its light to what is behind it. */
	light?: boolean;
	/** Runs all the time, `count` particles every `over` seconds. */
	steady?: boolean;
}

const curve = (points: Curve) => ({ list: points.map(([time, value]) => ({ time, value })) });

const spawn = (from: Burst['from']): EmitterConfigV3['behaviors'][number] =>
	'circle' in from
		? {
				type: 'spawnShape',
				config: {
					type: 'torus',
					data: {
						x: 0,
						y: 0,
						radius: from.circle,
						innerRadius: from.inner ?? 0,
						affectRotation: true,
					},
				},
			}
		: {
				type: 'spawnShape',
				config: {
					type: 'rect',
					data: { x: -from.width / 2, y: -from.height / 2, w: from.width, h: from.height },
				},
			};

const layer = (event: string, assetKey: string, key: string, burst: Burst): EmitterLayer => ({
	key,
	particleKind: 'sprite',
	art: { assetKey, frames: [burst.picture] },
	placement: { space: 'free', offset: burst.at ?? { x: 0, y: 0 } },
	trigger: burst.steady ? { on: 'always' } : { on: 'event', eventType: event },
	config: {
		lifetime: { min: burst.life[0], max: burst.life[1] },
		frequency: burst.over / burst.count,
		emitterLifetime: burst.steady ? -1 : burst.over,
		maxParticles: burst.steady
			? Math.ceil((burst.count * burst.life[1]) / burst.over) + 1
			: burst.count + 1,
		pos: { x: 0, y: 0 },
		addAtBack: false,
		behaviors: [
			{ type: 'alpha', config: { alpha: curve(burst.alpha) } },
			{ type: 'scale', config: { scale: curve(burst.scale), minMult: 0.6 } },
			...(burst.light ? [{ type: 'blendMode', config: { blendMode: 'add' } }] : []),
			burst.spin
				? {
						type: 'rotation',
						config: {
							minStart: 0,
							maxStart: 360,
							minSpeed: -burst.spin,
							maxSpeed: burst.spin,
							accel: 0,
						},
					}
				: { type: 'rotationStatic', config: { min: 0, max: 'circle' in burst.from ? 0 : 360 } },
			spawn(burst.from),
			...(burst.speed
				? [
						{
							type: 'moveAcceleration',
							config: {
								accel: { x: 0, y: burst.fall ?? 0 },
								minStart: burst.speed[0],
								maxStart: burst.speed[1],
								rotate: !!burst.pointed,
							},
						},
					]
				: []),
		],
	},
});

const FADE: Curve = [
	[0, 1],
	[0.6, 0.9],
	[1, 0],
];
const FLASH: Curve = [
	[0, 0],
	[0.15, 0.9],
	[1, 0],
];
const TWINKLE: Curve = [
	[0, 0],
	[0.3, 1],
	[0.55, 0.4],
	[0.75, 1],
	[1, 0],
];

/** The starter's effects, drawn with the sheet at `assetKey`, a project's own manifest key. */
export const packStarterEffects = (assetKey: string): EffectDoc[] => {
	const effect = (id: string, name: string, bursts: Record<string, Burst>): EffectDoc => ({
		version: 1,
		id,
		name,
		layers: Object.entries(bursts).map(([key, burst]) => layer(id, assetKey, key, burst)),
		params: [
			{
				id: 'light',
				kind: 'color',
				default: '#ffffff',
				note: 'The colour of the whole effect.',
				drives: [{ id: 'tint', path: 'effect.tint' }],
			},
		],
	});
	return [
		effect(PACK_EFFECTS.tear, 'Pack tear', {
			flash: {
				picture: 'glow',
				count: 1,
				over: 0.05,
				life: [0.5, 0.5],
				alpha: FLASH,
				scale: [
					[0, 3],
					[1, 8],
				],
				from: { width: 1, height: 1 },
				light: true,
			},
			foil: {
				picture: 'shard',
				count: 46,
				over: 0.12,
				life: [0.7, 1.3],
				alpha: FADE,
				scale: [
					[0, 0.5],
					[1, 0.3],
				],
				speed: [260, 900],
				fall: 1500,
				spin: 540,
				from: { circle: 190, inner: 20 },
			},
			sparks: {
				picture: 'spark',
				count: 40,
				over: 0.16,
				life: [0.35, 0.8],
				alpha: FADE,
				scale: [
					[0, 1.3],
					[1, 0.3],
				],
				speed: [500, 1300],
				fall: 700,
				pointed: true,
				from: { circle: 170, inner: 10 },
				light: true,
			},
		}),
		effect(PACK_EFFECTS.slice, 'Slice sparks', {
			point: {
				picture: 'glow',
				count: 12,
				over: 1,
				life: [0.16, 0.24],
				alpha: FLASH,
				scale: [
					[0, 0.7],
					[1, 1.1],
				],
				from: { width: 1, height: 1 },
				light: true,
				steady: true,
			},
			sparks: {
				picture: 'spark',
				count: 90,
				over: 1,
				life: [0.2, 0.5],
				alpha: FADE,
				scale: [
					[0, 0.9],
					[1, 0.2],
				],
				speed: [160, 620],
				fall: 1100,
				pointed: true,
				from: { circle: 6 },
				light: true,
				steady: true,
			},
		}),
		effect(PACK_EFFECTS.climb, 'Pack climbs a rarity', {
			flash: {
				picture: 'glow',
				count: 1,
				over: 0.05,
				life: [0.3, 0.3],
				alpha: FLASH,
				scale: [
					[0, 3],
					[1, 6],
				],
				from: { width: 1, height: 1 },
				light: true,
			},
			sparks: {
				picture: 'spark',
				count: 34,
				over: 0.06,
				life: [0.35, 0.8],
				alpha: FADE,
				scale: [
					[0, 1.1],
					[1, 0.2],
				],
				speed: [350, 950],
				fall: 1100,
				pointed: true,
				from: { circle: 150, inner: 10 },
				light: true,
			},
		}),
		effect(PACK_EFFECTS.tease, 'Card tease', {
			sparks: {
				picture: 'spark',
				count: 26,
				over: 0.06,
				life: [0.25, 0.5],
				alpha: FADE,
				scale: [
					[0, 1.1],
					[1, 0.2],
				],
				speed: [420, 760],
				pointed: true,
				from: { circle: 200, inner: 150 },
				light: true,
			},
		}),
		effect(PACK_EFFECTS.reveal, 'Card reveal', {
			flash: {
				picture: 'glow',
				count: 1,
				over: 0.05,
				life: [0.55, 0.55],
				alpha: FLASH,
				scale: [
					[0, 6],
					[1, 11],
				],
				from: { width: 1, height: 1 },
				light: true,
			},
			stars: {
				picture: 'star',
				count: 34,
				over: 0.1,
				life: [0.6, 1.1],
				alpha: TWINKLE,
				scale: [
					[0, 0.4],
					[0.4, 1.1],
					[1, 0.2],
				],
				speed: [180, 460],
				from: { circle: 230, inner: 170 },
				light: true,
			},
		}),
		effect(PACK_EFFECTS.best, 'Best card', {
			flash: {
				picture: 'glow',
				count: 3,
				over: 0.3,
				life: [0.8, 1.1],
				alpha: FLASH,
				scale: [
					[0, 5],
					[1, 14],
				],
				from: { width: 1, height: 1 },
				light: true,
			},
			sparks: {
				picture: 'spark',
				count: 60,
				over: 0.18,
				life: [0.6, 1.1],
				alpha: FADE,
				scale: [
					[0, 1.8],
					[1, 0.4],
				],
				speed: [700, 1500],
				fall: 500,
				pointed: true,
				from: { circle: 220, inner: 120 },
				light: true,
			},
			confetti: {
				picture: 'shard',
				count: 60,
				over: 0.35,
				life: [1.2, 2.1],
				alpha: FADE,
				scale: [
					[0, 0.55],
					[1, 0.4],
				],
				speed: [500, 1200],
				fall: 1100,
				spin: 420,
				from: { circle: 200, inner: 60 },
			},
			stars: {
				picture: 'star',
				count: 44,
				over: 1.6,
				life: [0.6, 1.2],
				alpha: TWINKLE,
				scale: [
					[0, 0.3],
					[0.4, 1.3],
					[1, 0.2],
				],
				speed: [60, 200],
				from: { circle: 430, inner: 240 },
				light: true,
			},
		}),
	];
};
