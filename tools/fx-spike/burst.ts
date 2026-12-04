/**
 * Invisible FX — the BURST gate: the `fxBurst` spawn behavior, its timing maths and the `/fx` model,
 * through the real library `Emitter`.
 *
 *   pnpm --filter fx-spike run burst      (root: pnpm check:fx-burst)
 *
 * Proves, offline:
 *  1. `readFxBurst` is the one clamp.
 *  2. Timing: `fxBurstLifetime(N, interval)` makes the real Emitter fire exactly N waves, at any
 *     interval and frame step, and `fxBurstCount` reads it (and a legacy lifetime) back.
 *  3. Back-compat: a stock `spawnBurst` and its `fxBurstFromStock` conversion put every particle at
 *     the same angle and position, bit for bit, under the same random sequence — spacing 0 (random)
 *     included — and the `/fx` model never rewrites a stock burst until a burst field is edited.
 *  4. The patterns: a ring closes at any count, an arc includes both ends, random stays in its arc,
 *     jitter / the radius band / the squash stay in bounds, spin turns each burst and restarts.
 *  5. The model: the burst kind, the timing setters, burst owns direction, and the doc ships verbatim.
 */

import { Container } from 'pixi.js';
import { Emitter, type EmitterConfigV3 } from '@barvynkoa/particle-emitter';
import {
	FX_BEHAVIOR_TYPES,
	FX_BURST_BEHAVIOR_TYPE,
	FxBurstBehavior,
	behaviorsOf,
	fxBurstCount,
	fxBurstFromStock,
	fxBurstLifetime,
	normalizeEffectDoc,
	readFxBurst,
	registerFxBehaviors,
	rewindFxBurst,
	type EffectDoc,
	type FxBurstConfig,
	type FxBurstEmitter,
} from 'engine-fx';
import {
	FX_PRESETS,
	burst,
	defaultEmitterConfig,
	emissionArc,
	newLayer,
	setBurst,
	setBurstAim,
	setBurstTiming,
	setSpawnKind,
	spawnKind,
} from '../../apps/launcher-api/src/routes/(app)/fx/fxModel.client';

let failures = 0;
const assert = (cond: boolean, msg: string): void => {
	if (cond) {
		console.log(`  ✓ ${msg}`);
	} else {
		failures++;
		console.error(`  ✗ ${msg}`);
	}
};
const near = (a: number, b: number, tol = 1e-9): boolean => Math.abs(a - b) <= tol;
const TAU = Math.PI * 2;
/** An angle folded into 0..2π, for comparisons that do not care about whole turns. */
const fold = (a: number): number => ((a % TAU) + TAU) % TAU;
const sameAngle = (a: number, b: number, tol = 1e-9): boolean => {
	const d = Math.abs(fold(a) - fold(b));
	return d <= tol || TAU - d <= tol;
};

/** A deterministic `Math.random` (mulberry32) for the duration of `fn`. */
function seeded<T>(seed: number, fn: () => T): T {
	const real = Math.random;
	let s = seed >>> 0;
	Math.random = () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = s;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	try {
		return fn();
	} finally {
		Math.random = real;
	}
}

registerFxBehaviors(Emitter);

interface LiveParticle {
	x: number;
	y: number;
	rotation: number;
	next: LiveParticle | null;
}
const particles = (em: Emitter): LiveParticle[] => {
	const out: LiveParticle[] = [];
	let p = (em as unknown as { _activeParticlesFirst: LiveParticle | null })._activeParticlesFirst;
	for (; p; p = p.next) out.push(p);
	return out;
};

/** A config whose particles stay where they spawn (no movement), so positions are spawn positions. */
const still = (
	spawn: EmitterConfigV3['behaviors'][number],
	over: Partial<EmitterConfigV3> = {},
): EmitterConfigV3 =>
	({
		lifetime: { min: 50, max: 50 },
		frequency: 1,
		emitterLifetime: -1,
		particlesPerWave: 12,
		maxParticles: 100_000,
		pos: { x: 0, y: 0 },
		addAtBack: false,
		behaviors: [spawn],
		...over,
	}) as EmitterConfigV3;

const fire = (config: EmitterConfigV3, frames = 1, dt = 1 / 60): Emitter => {
	const em = new Emitter(new Container(), config);
	em.emit = true;
	for (let i = 0; i < frames; i++) em.update(dt);
	return em;
};

// ---------------------------------------------------------------------------
console.log('fx burst — the clamp');
const g = readFxBurst({
	pattern: 'spiral' as never,
	arc: 900,
	jitter: -4,
	spacing: Number.NaN,
	radius: 40,
});
assert(g.pattern === 'ring', 'an unknown pattern reads as the ring');
assert(g.arc === 360 && g.jitter === 0, 'arc pinned to 0..360, jitter to 0..180');
assert(g.spacing === 0, 'a missing spacing reads as 0 (the stock reading: random)');
assert(g.innerRadius === 40, 'no inner radius ⇒ a thin ring at the radius');
assert(g.scaleX === 1 && g.scaleY === 1 && g.spin === 0, 'squash 1, spin 0 by default');
assert(readFxBurst(undefined).pattern === 'ring', 'no config reads as the default');

// ---------------------------------------------------------------------------
console.log('');
console.log('fx burst — timing: the lifetime that fires exactly N waves');
const waves = (config: EmitterConfigV3, seconds: number, dt: number): number => {
	const em = new Emitter(new Container(), {
		...config,
		particlesPerWave: 1,
		lifetime: { min: 1e9, max: 1e9 },
	} as EmitterConfigV3);
	em.emit = true;
	let t = 0;
	while (t < seconds) {
		em.update(dt);
		t += dt;
	}
	return (em as unknown as { particleCount: number }).particleCount;
};
const intervals = [0.001, 0.01, 0.05, 0.1, 0.25, 0.3, 1 / 3, 0.7, 1, 2.5];
const counts = [1, 2, 3, 4, 5, 7, 10, 13, 20, 50];
let timingOk = true;
let readOk = true;
for (const f of intervals) {
	for (const n of counts) {
		const life = fxBurstLifetime(n, f);
		if (fxBurstCount(life, f) !== n) readOk = false;
		for (const dt of [1 / 60, 1 / 30, 0.0123, f * 3.7]) {
			const fired = waves(
				still(
					{ type: FX_BURST_BEHAVIOR_TYPE, config: {} },
					{ frequency: f, emitterLifetime: life },
				),
				life + f * 4 + dt * 2,
				dt,
			);
			if (fired !== n) {
				timingOk = false;
				console.error(`    N=${n} interval=${f} dt=${dt}: fired ${fired}`);
			}
		}
	}
}
assert(timingOk, 'the real Emitter fires exactly N waves for every N × interval × frame step');
assert(readOk, 'fxBurstCount reads N back from (N + ½) × interval');
assert(fxBurstLifetime(0, 1) === -1 && fxBurstCount(-1, 1) === Infinity, '0 bursts = endless (-1)');
assert(fxBurstCount(0, 1) === Infinity, 'a 0 lifetime is the library’s "forever" too');
const legacy = { emitterLifetime: 0.12, frequency: 0.001 };
assert(
	fxBurstCount(legacy.emitterLifetime, legacy.frequency) ===
		waves(still({ type: 'spawnBurst', config: { spacing: 8 } }, legacy), 1, 1 / 60),
	`a legacy lifetime reads the count it really plays (${fxBurstCount(0.12, 0.001)})`,
);
const exactMultiple = { emitterLifetime: 3, frequency: 1 };
assert(
	fxBurstCount(3, 1) === waves(still({ type: 'spawnBurst', config: {} }, exactMultiple), 10, 0.1),
	'a lifetime on an exact multiple reads what the library fires (it stops ON the boundary)',
);

// ---------------------------------------------------------------------------
console.log('');
console.log('fx burst — a converted stock burst is bit-identical');
const combos: { spacing: number; ppw: number; start: number; distance: number }[] = [
	{ spacing: 30, ppw: 12, start: 0, distance: 0 },
	{ spacing: 30, ppw: 7, start: 15, distance: 40 },
	{ spacing: 45, ppw: 12, start: 90, distance: 25.5 },
	{ spacing: 8, ppw: 1, start: 0, distance: 4 },
	{ spacing: 137.5, ppw: 20, start: 270, distance: 100 },
	{ spacing: 0, ppw: 10, start: 0, distance: 30 },
	{ spacing: 0, ppw: 6, start: 45, distance: 0 },
	{ spacing: 12, ppw: 30, start: -30, distance: -20 },
];
for (const c of combos) {
	const stock = { spacing: c.spacing, start: c.start, distance: c.distance };
	const over = {
		particlesPerWave: c.ppw,
		frequency: 0.1,
		lifetime: { min: 2, max: 5 },
		behaviors: [] as EmitterConfigV3['behaviors'],
	};
	const a = seeded(7, () =>
		particles(fire(still({ type: 'spawnBurst', config: stock }, over), 30)),
	);
	const b = seeded(7, () =>
		particles(
			fire(still({ type: FX_BURST_BEHAVIOR_TYPE, config: fxBurstFromStock(stock) }, over), 30),
		),
	);
	const same =
		a.length === b.length &&
		a.length > 0 &&
		a.every((p, i) => p.rotation === b[i].rotation && p.x === b[i].x && p.y === b[i].y);
	assert(
		same,
		`spacing ${c.spacing}, ${c.ppw}/wave, start ${c.start}, distance ${c.distance}: ${a.length} particles identical`,
	);
}
const stockCfg = {
	...defaultEmitterConfig(),
	particlesPerWave: 9,
	frequency: 0.2,
	behaviors: [
		...behaviorsOf(defaultEmitterConfig()).filter(
			(b) => !['spawnShape', 'rotation', 'rotationStatic'].includes(b.type),
		),
		{ type: 'spawnBurst', config: { spacing: 40, start: 10, distance: 30 } },
	],
} as EmitterConfigV3;
const stockSnap = JSON.stringify(stockCfg);
const read = burst(stockCfg);
assert(
	spawnKind(stockCfg) === 'burst' && !!read?.classic && !('pattern' in read),
	'a stock spawnBurst reads as the burst kind, marked classic, with no pattern shown',
);
assert(
	read?.start === 10 &&
		read.radius === 30 &&
		read.innerRadius === 30 &&
		read.direction === 190 &&
		read.spread === 180 &&
		!('spacing' in read) &&
		!('jitter' in read),
	'its fields read through: radius = inner radius, all round from 10°; no spacing or jitter shown',
);
const reselected = setSpawnKind(stockCfg, 'burst');
const timed = setBurstTiming(stockCfg, 'bursts', 3);
assert(
	JSON.stringify(stockCfg) === stockSnap &&
		behaviorsOf(reselected).some((b) => b.type === 'spawnBurst') &&
		behaviorsOf(timed).some((b) => b.type === 'spawnBurst'),
	'reading, re-selecting Burst and the timing rows never rewrite a stock burst',
);
const edited = setBurst(stockCfg, 'start', 10);
const editedBursts = behaviorsOf(edited).filter((b) =>
	['spawnBurst', FX_BURST_BEHAVIOR_TYPE].includes(b.type),
);
assert(
	editedBursts.length === 1 && editedBursts[0].type === FX_BURST_BEHAVIOR_TYPE,
	'the first burst-field edit converts it to one fxBurst',
);
assert(
	behaviorsOf(edited).findIndex((b) => b.type === FX_BURST_BEHAVIOR_TYPE) ===
		behaviorsOf(stockCfg).findIndex((b) => b.type === 'spawnBurst'),
	'in the stock burst’s place in the list',
);
const editedCfg = editedBursts[0].config;
assert(
	editedCfg.pattern === 'random' &&
		!('spacing' in editedCfg) &&
		!('jitter' in editedCfg) &&
		editedCfg.start === 10 &&
		editedCfg.arc === 360 &&
		editedCfg.radius === 30,
	'the conversion makes it random all round: spacing and jitter dropped, start and radius kept',
);
const olderFx = (config: FxBurstConfig): EmitterConfigV3 =>
	({
		...stockCfg,
		behaviors: behaviorsOf(stockCfg).map((b) =>
			b.type === 'spawnBurst' ? { type: FX_BURST_BEHAVIOR_TYPE, config } : b,
		),
	}) as EmitterConfigV3;
for (const config of [
	fxBurstFromStock({ spacing: 40, start: 10, distance: 30 }),
	{ pattern: 'ring', start: 20, radius: 50 } as FxBurstConfig,
	{ pattern: 'arc', start: 200, arc: 140, jitter: 5 } as FxBurstConfig,
]) {
	const older = olderFx(config);
	const snap = JSON.stringify(older);
	const converted = behaviorsOf(setBurst(older, 'radius', 12)).find(
		(b) => b.type === FX_BURST_BEHAVIOR_TYPE,
	)!.config;
	assert(
		!!burst(older)?.classic &&
			JSON.stringify(older) === snap &&
			converted.pattern === 'random' &&
			!('spacing' in converted) &&
			!('jitter' in converted) &&
			burst(setBurst(older, 'radius', 12))?.classic === false,
		`an fxBurst with the ${config.pattern} pattern is an older burst; its first edit makes it random`,
	);
}

// ---------------------------------------------------------------------------
console.log('');
console.log('fx burst — the patterns');
const fxb = (config: FxBurstConfig, ppw: number, over: Partial<EmitterConfigV3> = {}) =>
	particles(
		fire(still({ type: FX_BURST_BEHAVIOR_TYPE, config }, { particlesPerWave: ppw, ...over })),
	);
let ringOk = true;
for (const n of [1, 2, 5, 7, 12, 13, 36]) {
	const ps = fxb({ pattern: 'ring', start: 20, radius: 50 }, n);
	if (ps.length !== n) ringOk = false;
	ps.forEach((p, i) => {
		const want = (20 * Math.PI) / 180 + (i * TAU) / n;
		if (!sameAngle(p.rotation, want)) ringOk = false;
		if (!near(Math.hypot(p.x, p.y), 50, 1e-6)) ringOk = false;
		if (!sameAngle(Math.atan2(p.y, p.x), p.rotation, 1e-6)) ringOk = false;
	});
}
assert(ringOk, 'ring: n particles exactly 360/n apart from the start, on the radius, flying out');
const arc = fxb({ pattern: 'arc', start: 200, arc: 140 }, 8);
assert(
	sameAngle(arc[0].rotation, (200 * Math.PI) / 180) &&
		sameAngle(arc[7].rotation, (340 * Math.PI) / 180) &&
		arc.every((p, i) => i === 0 || near(p.rotation - arc[i - 1].rotation, (20 * Math.PI) / 180)),
	'arc: both ends included, evenly spaced (8 over 140° = 20° apart)',
);
const lone = fxb({ pattern: 'arc', start: 0, arc: 90 }, 1);
assert(sameAngle(lone[0].rotation, Math.PI / 4), 'arc of one: the middle of the arc');
const rnd = seeded(11, () => fxb({ pattern: 'random', start: 90, arc: 60 }, 200));
assert(
	rnd.every((p) => p.rotation >= Math.PI / 2 - 1e-12 && p.rotation <= (150 * Math.PI) / 180),
	'random: every angle inside its arc',
);
const jit = seeded(12, () => fxb({ pattern: 'ring', jitter: 5 }, 24));
assert(
	jit.every((p, i) => Math.abs(p.rotation - (i * TAU) / 24) <= (5 * Math.PI) / 180 + 1e-12) &&
		jit.some((p, i) => !near(p.rotation, (i * TAU) / 24)),
	'jitter: each angle moves, within ± jitter',
);
const band = seeded(13, () => fxb({ pattern: 'ring', radius: 80, innerRadius: 30 }, 300));
const radii = band.map((p) => Math.hypot(p.x, p.y));
assert(
	radii.every((r) => r >= 30 - 1e-9 && r <= 80 + 1e-9) &&
		Math.max(...radii) - Math.min(...radii) > 40,
	'radius band: every particle between inner radius and radius, spread across it',
);
const squash = fxb({ pattern: 'ring', radius: 100, scaleX: 1, scaleY: 0.4 }, 16);
assert(
	squash.every((p) => near((p.x / 100) ** 2 + (p.y / 40) ** 2, 1, 1e-9)),
	'squash: the spawn ring becomes an ellipse (100 × 40)',
);
const centre = fxb({ pattern: 'ring', radius: 0 }, 6);
assert(
	centre.every((p) => p.x === 0 && p.y === 0),
	'radius 0: every particle starts at the centre',
);

const spinCfg = still(
	{ type: FX_BURST_BEHAVIOR_TYPE, config: { pattern: 'ring', spin: 10, radius: 10 } },
	{ particlesPerWave: 4, frequency: 0.1, emitterLifetime: fxBurstLifetime(3, 0.1) },
);
const spun = fire(spinCfg, 40);
const firsts = particles(spun).filter((_, i) => i % 4 === 0);
assert(
	firsts.length === 3 && firsts.every((p, k) => sameAngle(p.rotation, (k * 10 * Math.PI) / 180)),
	'spin: each next burst turns by spin (0°, 10°, 20°)',
);
spun.cleanup();
spun.emit = true;
for (let i = 0; i < 40; i++) spun.update(1 / 60);
const again = particles(spun).filter((_, i) => i % 4 === 0);
assert(
	again.length === 3 && sameAngle(again[0].rotation, 0),
	'spin restarts when emission switches back on',
);
const endless = fire({ ...spinCfg, emitterLifetime: -1 }, 25);
rewindFxBurst(endless as unknown as FxBurstEmitter);
endless.cleanup();
endless.update(0.1);
assert(
	sameAngle(particles(endless)[0].rotation, 0),
	'rewindFxBurst restarts an endless spiral (the /fx Replay)',
);
const live = fire({ ...spinCfg, emitterLifetime: -1 }, 7);
const slots = (live as unknown as { initBehaviors: unknown[] }).initBehaviors;
const at = slots.findIndex((b) => b instanceof FxBurstBehavior);
slots[at] = new FxBurstBehavior({ pattern: 'ring', spin: 10, radius: 10 });
live.cleanup();
live.update(0.1);
assert(
	sameAngle(particles(live)[0].rotation, (20 * Math.PI) / 180),
	'a rebuilt behavior (an exposed parameter) keeps the spiral where it was',
);

// ---------------------------------------------------------------------------
console.log('');
console.log('fx burst — the /fx model');
const known = (Emitter as unknown as { knownBehaviors: Record<string, unknown> }).knownBehaviors;
assert(!!known[FX_BURST_BEHAVIOR_TYPE], 'registerFxBehaviors registers fxBurst');
assert(
	FX_BEHAVIOR_TYPES.includes(FX_BURST_BEHAVIOR_TYPE),
	'fxBurst is listed in FX_BEHAVIOR_TYPES',
);
const base = defaultEmitterConfig();
const baseSnap = JSON.stringify(base);
const bz = setSpawnKind(base, 'burst');
const types = behaviorsOf(bz).map((b) => b.type);
assert(JSON.stringify(base) === baseSnap, 'setSpawnKind does not mutate the source');
assert(
	types.filter((t) => t === FX_BURST_BEHAVIOR_TYPE).length === 1 &&
		!types.includes('spawnBurst') &&
		!types.includes('spawnShape') &&
		!types.includes('rotation') &&
		!types.includes('rotationStatic'),
	'a new burst is one fxBurst, no spawnShape, no rotation behavior (burst owns direction)',
);
assert(emissionArc(bz) === undefined, 'no rotation behavior ⇒ the Emission section hides');
const m = burst(bz);
assert(
	!!m && !m.classic && m.spread === 180 && m.perBurst === 12 && m.interval === 1,
	'a single-particle stream becomes 12 at random all round, once a second',
);
const t1 = setBurstTiming(bz, 'bursts', 4);
assert(burst(t1)?.bursts === 4 && t1.emitterLifetime === 4.5, 'Bursts 4 at 1 s ⇒ lifetime 4.5 s');
const t2 = setBurstTiming(t1, 'interval', 0.25);
assert(
	burst(t2)?.bursts === 4 && t2.frequency === 0.25 && t2.emitterLifetime === 1.125,
	'changing the interval keeps the count (lifetime 4.5 × 0.25)',
);
const t3 = setBurstTiming(t2, 'bursts', 0);
assert(burst(t3)?.bursts === 0 && t3.emitterLifetime === -1, 'Bursts 0 ⇒ endless');
const t4 = setBurstTiming(t3, 'perBurst', 400);
assert(
	t4.particlesPerWave === 400 && (t4.maxParticles ?? 0) >= 400,
	'per burst → particlesPerWave; max particles grows to hold one burst',
);
const r1 = setBurst(bz, 'radius', 60);
assert(
	burst(r1)?.radius === 60 && burst(r1)?.innerRadius === 60,
	'a thin ring stays thin when its radius moves',
);
const r2 = setBurst(setBurst(r1, 'innerRadius', 20), 'radius', 90);
assert(burst(r2)?.innerRadius === 20 && burst(r2)?.radius === 90, 'a band keeps its inner radius');
assert(burst(setBurst(r2, 'innerRadius', 500))?.innerRadius === 90, 'inner radius ≤ radius');
assert(
	behaviorsOf(bz).find((b) => b.type === FX_BURST_BEHAVIOR_TYPE)?.config.pattern === 'random',
	'a new burst is the random pattern',
);
const auto = setBurst(base, 'spin', 15);
assert(
	spawnKind(auto) === 'burst' && burst(auto)?.spin === 15,
	'setBurst on a shape config forces the burst kind',
);
const back = setSpawnKind(r2, 'circle');
const backTypes = behaviorsOf(back).map((b) => b.type);
assert(
	!backTypes.includes(FX_BURST_BEHAVIOR_TYPE) &&
		spawnKind(back) === 'circle' &&
		backTypes.filter((t) => t === 'rotation' || t === 'rotationStatic').length === 1,
	'back to a shape: fxBurst gone, a rotation behavior restored',
);
const toPath = setSpawnKind(stockCfg, 'path');
assert(
	!behaviorsOf(toPath).some((b) => b.type === 'spawnBurst' || b.type === FX_BURST_BEHAVIOR_TYPE),
	'switching to a path drops either burst',
);
const aimed = setBurstAim(bz, 10, 30);
const aimedRead = burst(aimed)!;
assert(
	aimedRead.start === 340 &&
		aimedRead.arc === 60 &&
		aimedRead.direction === 10 &&
		aimedRead.spread === 30,
	'Direction 10° ± 30° ⇒ start 340°, arc 60° (wraps), and reads back as 10 ± 30',
);
assert(
	burst(setBurstAim(aimed, 90, 500))!.arc === 360,
	'Spread is capped at ±180° (a full circle)',
);

const explosion = FX_PRESETS.find((p) => p.key === 'explosion')!.build();
assert(spawnKind(explosion) === 'burst', 'the Explosion preset still reads as a burst');
const explosionBurst = burst(explosion);
assert(
	explosionBurst?.classic === false &&
		explosionBurst.spread === 180 &&
		explosionBurst.perBurst === 24 &&
		explosionBurst.bursts === 1,
	'the Explosion preset is one burst of 24, all round',
);

const doc: EffectDoc = {
	version: 1,
	id: 'burst',
	name: 'burst',
	layers: [{ ...newLayer('a'), config: setBurst(bz, 'spin', 4) }],
};
const saved = normalizeEffectDoc(JSON.parse(JSON.stringify(doc)));
const deployed = normalizeEffectDoc(JSON.parse(JSON.stringify(saved, null, '\t')), 'burst');
assert(
	JSON.stringify(deployed.layers[0].config) === JSON.stringify(doc.layers[0].config),
	'the fxBurst behavior travels save → export → bake VERBATIM',
);

console.log('');
if (failures) {
	console.error(`fx burst: ${failures} FAILED`);
	process.exit(1);
}
console.log('fx burst: all green');
