import { Emitter, type EmitterConfigV3 } from '@barvynkoa/particle-emitter';
import { type Container, Texture } from 'pixi.js';

let sparkTexture: Texture | undefined;

/** A texture from art painted on a canvas (placeholder art, generated sprites). */
export const canvasTexture = (canvas: HTMLCanvasElement): Texture => Texture.from(canvas);

/** A soft round spark, painted once. */
export const defaultSparkTexture = (): Texture => {
	if (sparkTexture) return sparkTexture;
	const size = 48;
	const canvas = document.createElement('canvas');
	canvas.width = size;
	canvas.height = size;
	const g = canvas.getContext('2d')!;
	const glow = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
	glow.addColorStop(0, 'rgba(255,255,255,1)');
	glow.addColorStop(0.25, 'rgba(255,255,255,0.85)');
	glow.addColorStop(1, 'rgba(255,255,255,0)');
	g.fillStyle = glow;
	g.fillRect(0, 0, size, size);
	sparkTexture = Texture.from(canvas);
	return sparkTexture;
};

const hex = (color: number) => color.toString(16).padStart(6, '0');

export type SparkBurst = {
	texture: Texture;
	color: number;
	count: number;
	/** Fastest launch speed, px/s. */
	speed: number;
	/** The launch fan, degrees (0 = right, 90 = down). */
	angleMin: number;
	angleMax: number;
	/** The spawn box, centred on the emitter. */
	width: number;
	height: number;
	gravity?: number;
	life?: number;
	size?: number;
};

const burstConfig = (burst: SparkBurst): EmitterConfigV3 => ({
	lifetime: { min: (burst.life ?? 0.8) * 0.4, max: burst.life ?? 0.8 },
	frequency: 1,
	particlesPerWave: burst.count,
	maxParticles: burst.count,
	pos: { x: 0, y: 0 },
	emit: false,
	autoUpdate: false,
	behaviors: [
		{
			type: 'alpha',
			config: {
				alpha: {
					list: [
						{ value: 1, time: 0 },
						{ value: 0.9, time: 0.6 },
						{ value: 0, time: 1 },
					],
				},
			},
		},
		{
			type: 'scale',
			config: {
				scale: {
					list: [
						{ value: burst.size ?? 0.5, time: 0 },
						{ value: (burst.size ?? 0.5) * 0.15, time: 1 },
					],
				},
				minMult: 0.35,
			},
		},
		{
			type: 'color',
			config: {
				color: {
					list: [
						{ value: 'ffffff', time: 0 },
						{ value: hex(burst.color), time: 0.3 },
						{ value: hex(burst.color), time: 1 },
					],
				},
			},
		},
		{ type: 'rotationStatic', config: { min: burst.angleMin, max: burst.angleMax } },
		{
			type: 'moveAcceleration',
			config: {
				accel: { x: 0, y: burst.gravity ?? 900 },
				minStart: burst.speed * 0.25,
				maxStart: burst.speed,
				rotate: false,
			},
		},
		{ type: 'blendMode', config: { blendMode: 'add' } },
		{
			type: 'spawnShape',
			config: {
				type: 'rect',
				data: { x: -burst.width / 2, y: -burst.height / 2, w: burst.width, h: burst.height },
			},
		},
		{ type: 'textureSingle', config: { texture: burst.texture } },
	],
});

/**
 * The reveal's sparks: one-shot bursts and a trail that follows the slicing pointer, all
 * `@barvynkoa/particle-emitter` emitters stepped by the stage's own clock (so turbo speeds them up).
 */
export class Sparks {
	private readonly live: Emitter[] = [];
	private trail: Emitter | undefined;

	constructor(private readonly parent: Container) {}

	burst(x: number, y: number, burst: SparkBurst): void {
		const emitter = new Emitter(this.parent, burstConfig(burst));
		emitter.updateSpawnPos(x, y);
		emitter.emitNow();
		this.live.push(emitter);
	}

	/** Start, move or (with `on` false) stop the slice trail. */
	trailAt(x: number, y: number, on: boolean, texture: Texture, color: number): void {
		if (!this.trail) {
			if (!on) return;
			this.trail = new Emitter(this.parent, {
				...burstConfig({
					texture,
					color,
					count: 2,
					speed: 260,
					angleMin: 0,
					angleMax: 360,
					width: 6,
					height: 6,
					gravity: 500,
					life: 0.45,
					size: 0.32,
				}),
				frequency: 0.012,
				maxParticles: 160,
			});
		}
		this.trail.updateSpawnPos(x, y);
		this.trail.emit = on;
	}

	update(dt: number): void {
		this.trail?.update(dt);
		for (let i = this.live.length - 1; i >= 0; i--) {
			const emitter = this.live[i];
			emitter.update(dt);
			if (emitter.particleCount === 0) {
				emitter.destroy();
				this.live.splice(i, 1);
			}
		}
	}

	clear(): void {
		for (const emitter of this.live) emitter.destroy();
		this.live.length = 0;
		this.trail?.destroy();
		this.trail = undefined;
	}
}
