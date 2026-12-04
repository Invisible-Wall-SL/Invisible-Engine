/**
 * Invisible FX — BURST: particles sent out from a point or a ring in a pattern, as ONE custom
 * `@barvynkoa/particle-emitter` spawn behavior (`fxBurst`).
 *
 * The stock `spawnBurst` gives particle `i` of a wave the angle `start + spacing·i` (`spacing` 0 ⇒ a
 * random angle) and places it `distance` px out along it. The fan only closes into a ring when
 * `particlesPerWave × spacing` is exactly 360, and the two live in different places, so moving one
 * opened the ring, overlapped it, or (at 0) turned the burst into a spray. `fxBurst` counts the wave
 * it is handed and lays the pattern over that count, so the ring stays a ring whatever the count:
 *  - `ring`    — the wave evenly over 360°;
 *  - `arc`     — the wave evenly over `arc`°, both ends included;
 *  - `spacing` — one every `spacing`° from `start`: the stock maths exactly (0 ⇒ random), so a stock
 *                burst converted to `fxBurst` renders the same particles;
 *  - `random`  — random angles within `arc`°.
 * `jitter` scatters each angle, `spin` turns each successive burst of an emission (a spiral), the
 * spawn radius is a band (`innerRadius`..`radius`) and `scaleX` / `scaleY` squash it into an ellipse.
 * The launch direction stays the particle's angle, as with the stock behavior.
 *
 * Timing (particles per burst, how many bursts, how far apart) is the emitter's own
 * `particlesPerWave` / `frequency` / `emitterLifetime`; {@link fxBurstCount} and
 * {@link fxBurstLifetime} map between a burst count and the lifetime that fires exactly that many.
 *
 * The burst counter `spin` needs lives on the emitter (like `fxPath`'s clock), so an exposed
 * parameter that rebuilds the behavior keeps the spiral where it was; it restarts when emission
 * switches back on, when `init` runs, or on {@link rewindFxBurst}. Pure: no PixiJS, no library code.
 */

export const FX_BURST_BEHAVIOR_TYPE = 'fxBurst';

export type FxBurstPattern = 'ring' | 'arc' | 'spacing' | 'random';
export const FX_BURST_PATTERNS: FxBurstPattern[] = ['ring', 'arc', 'spacing', 'random'];

/** `fxBurst`'s config, as stored. Angles are degrees, radii px. Read it through {@link readFxBurst}. */
export interface FxBurstConfig {
	pattern?: FxBurstPattern;
	/** The first particle's angle (`random`: where the arc starts). */
	start?: number;
	/** `arc` / `random`: the span the wave covers. */
	arc?: number;
	/** `spacing`: the angle between neighbours. */
	spacing?: number;
	/** ± random degrees added to each particle's angle. */
	jitter?: number;
	/** Degrees added to `start` on each successive burst of one emission. */
	spin?: number;
	/** Spawn distance from the centre. */
	radius?: number;
	/** Spawn at a random distance between this and `radius`; absent ⇒ `radius` (a thin ring). */
	innerRadius?: number;
	/** Squash of the spawn ring (1 = round). */
	scaleX?: number;
	scaleY?: number;
}

/** The clamped, defaulted form every reader goes through. */
export interface FxBurst {
	pattern: FxBurstPattern;
	start: number;
	arc: number;
	spacing: number;
	jitter: number;
	spin: number;
	radius: number;
	innerRadius: number;
	scaleX: number;
	scaleY: number;
}

export const FX_BURST_DEFAULT: FxBurst = {
	pattern: 'ring',
	start: 0,
	arc: 360,
	spacing: 30,
	jitter: 0,
	spin: 0,
	radius: 0,
	innerRadius: 0,
	scaleX: 1,
	scaleY: 1,
};

const finite = (v: unknown, fallback: number): number => {
	const n = Number(v);
	return Number.isFinite(n) ? n : fallback;
};

/**
 * The one clamp. `spacing` defaults to 0 (the stock reading of a missing spacing: random); radii and
 * angles are kept as written so a converted stock burst (negative distance included) is unchanged.
 */
export function readFxBurst(config: FxBurstConfig | undefined | null): FxBurst {
	const pattern = FX_BURST_PATTERNS.includes(config?.pattern as FxBurstPattern)
		? (config?.pattern as FxBurstPattern)
		: FX_BURST_DEFAULT.pattern;
	const radius = finite(config?.radius, FX_BURST_DEFAULT.radius);
	return {
		pattern,
		start: finite(config?.start, FX_BURST_DEFAULT.start),
		arc: Math.min(360, Math.max(0, finite(config?.arc, FX_BURST_DEFAULT.arc))),
		spacing: finite(config?.spacing, 0),
		jitter: Math.min(180, Math.max(0, finite(config?.jitter, 0))),
		spin: finite(config?.spin, 0),
		radius,
		innerRadius: finite(config?.innerRadius, radius),
		scaleX: finite(config?.scaleX, 1),
		scaleY: finite(config?.scaleY, 1),
	};
}

/** The stock `spawnBurst` config, as stored. */
export interface StockBurstConfig {
	spacing?: number;
	start?: number;
	distance?: number;
}

/**
 * The `fxBurst` config that renders a stock `spawnBurst` exactly: `spacing` pattern, same start /
 * spacing, a thin ring at `distance`. Only an author's edit converts — a saved burst is never
 * rewritten on load.
 */
export function fxBurstFromStock(stock: StockBurstConfig | undefined | null): FxBurstConfig {
	const distance = finite(stock?.distance, 0);
	return {
		pattern: 'spacing',
		start: finite(stock?.start, 0),
		arc: 360,
		spacing: finite(stock?.spacing, 0),
		jitter: 0,
		spin: 0,
		radius: distance,
		innerRadius: distance,
		scaleX: 1,
		scaleY: 1,
	};
}

/**
 * How many waves an emitter fires before its lifetime stops it — the library's own loop: before each
 * wave `life -= frequency`, and `life <= 0` stops it first. `emitterLifetime <= 0` (the library reads
 * 0 and -1 as "forever") ⇒ `Infinity`. Stepped exactly as the library does, so a float-edge lifetime
 * reads the count it really plays.
 */
export function fxBurstCount(emitterLifetime: unknown, frequency: unknown): number {
	const life0 = Number(emitterLifetime);
	if (!(life0 > 0)) return Infinity;
	const f = Number(frequency);
	if (!(f > 0)) return Infinity;
	if (life0 / f > 100_000) return Math.floor(life0 / f);
	let life = life0;
	let n = 0;
	for (;;) {
		life -= f;
		if (life <= 0) return n;
		n++;
	}
}

/**
 * The `emitterLifetime` that fires exactly `bursts` waves `interval` s apart (the first at once), or
 * -1 for an endless burst. Half an interval past the last wave: the stop check falls mid-way between
 * two waves, so float drift in the library's repeated subtraction can never add or drop one.
 */
export function fxBurstLifetime(bursts: number, interval: number): number {
	if (!Number.isFinite(bursts) || bursts <= 0) return -1;
	return (Math.round(bursts) + 0.5) * interval;
}

/** The library's `DEG_TO_RADS`, the same constant, so a converted stock burst is bit-identical. */
const DEG_TO_RADS = Math.PI / 180;

/** The library's `rotatePoint`, the same arithmetic (see `DEG_TO_RADS`). */
function rotatePoint(angle: number, p: { x: number; y: number }): void {
	if (!angle) return;
	const s = Math.sin(angle);
	const c = Math.cos(angle);
	const xnew = p.x * c - p.y * s;
	const ynew = p.x * s + p.y * c;
	p.x = xnew;
	p.y = ynew;
}

/** The emitter slice the burst counter lives on (the library's `Emitter` satisfies it). */
export interface FxBurstEmitter {
	emit: boolean;
	initBehaviors?: unknown[];
	fxBurstClock?: FxBurstClock;
}

export interface FxBurstClock {
	/** Bursts already fired in this emission. */
	index: number;
	/** `emit` as last seen, to restart on a rising edge. */
	emitting: boolean;
	/** The `initBehaviors` array the count belongs to; `init` replaces it. */
	behaviors: unknown[] | undefined;
}

function clockOf(em: FxBurstEmitter): FxBurstClock {
	let c = em.fxBurstClock;
	if (!c || c.behaviors !== em.initBehaviors) {
		c = { index: 0, emitting: !!em.emit, behaviors: em.initBehaviors };
		em.fxBurstClock = c;
	}
	return c;
}

/** Start the spiral over (a Replay that restarts the emitter without re-initialising it). */
export function rewindFxBurst(em: FxBurstEmitter): void {
	if (em.fxBurstClock) em.fxBurstClock.index = 0;
}

/** The slice of the library's `Particle` this behavior touches (structural — no PixiJS import). */
export interface FxBurstParticleLike {
	rotation: number;
	position: { x: number; y: number };
	emitter?: unknown;
	next: FxBurstParticleLike | null;
}

/** The library's `BehaviorOrder.Spawn`, where the stock `spawnBurst` runs. */
const ORDER_SPAWN = 0;

export class FxBurstBehavior {
	static type = FX_BURST_BEHAVIOR_TYPE;
	order = ORDER_SPAWN;
	readonly burst: FxBurst;

	constructor(config: FxBurstConfig) {
		this.burst = readFxBurst(config);
	}

	tickEmitter(em: FxBurstEmitter): void {
		if (!this.burst.spin) return;
		const c = clockOf(em);
		const emitting = !!em.emit;
		if (emitting && !c.emitting) c.index = 0;
		c.emitting = emitting;
	}

	/** The angle of particle `i` of `n`, radians, before jitter. */
	private angleOf(i: number, n: number, startRad: number, spacingRad: number): number {
		const b = this.burst;
		switch (b.pattern) {
			case 'ring':
				return startRad + (i * Math.PI * 2) / n;
			case 'arc':
				return n > 1
					? startRad + (b.arc * DEG_TO_RADS * i) / (n - 1)
					: startRad + (b.arc * DEG_TO_RADS) / 2;
			case 'random':
				return startRad + Math.random() * b.arc * DEG_TO_RADS;
			case 'spacing':
				return spacingRad ? startRad + spacingRad * i : Math.random() * Math.PI * 2;
		}
	}

	initParticles(first: FxBurstParticleLike): void {
		const b = this.burst;
		let n = 0;
		for (let p: FxBurstParticleLike | null = first; p; p = p.next) n++;
		let start = b.start;
		if (b.spin) {
			const em = first.emitter as FxBurstEmitter | undefined;
			if (em && typeof em === 'object') {
				const c = clockOf(em);
				start += (((b.spin * c.index) % 360) + 360) % 360;
				c.index++;
			}
		}
		const startRad = start * DEG_TO_RADS;
		const spacingRad = b.spacing * DEG_TO_RADS;
		const jitterRad = b.jitter * DEG_TO_RADS;
		const band = b.radius - b.innerRadius;
		let i = 0;
		for (let p: FxBurstParticleLike | null = first; p; p = p.next, i++) {
			let angle = this.angleOf(i, n, startRad, spacingRad);
			if (jitterRad) angle += (Math.random() * 2 - 1) * jitterRad;
			p.rotation = angle;
			const r = band ? b.innerRadius + Math.random() * band : b.radius;
			if (r) {
				p.position.x = r;
				p.position.y = 0;
				rotatePoint(angle, p.position);
				if (b.scaleX !== 1) p.position.x *= b.scaleX;
				if (b.scaleY !== 1) p.position.y *= b.scaleY;
			}
		}
	}
}
