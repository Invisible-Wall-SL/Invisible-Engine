import {
	AdditiveBlending,
	BufferGeometry,
	CanvasTexture,
	Color,
	Float32BufferAttribute,
	Points,
	PointsMaterial,
	Sprite,
	SpriteMaterial,
	type Texture,
} from 'three';

const glowCanvas = (size: number, draw: (g: CanvasRenderingContext2D, s: number) => void) => {
	const c = document.createElement('canvas');
	c.width = c.height = size;
	draw(c.getContext('2d')!, size);
	return new CanvasTexture(c);
};

export const softDot = (): Texture =>
	glowCanvas(64, (g, s) => {
		const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
		r.addColorStop(0, 'rgba(255,255,255,1)');
		r.addColorStop(0.25, 'rgba(255,255,255,0.8)');
		r.addColorStop(1, 'rgba(255,255,255,0)');
		g.fillStyle = r;
		g.fillRect(0, 0, s, s);
	});

const rays = (): Texture =>
	glowCanvas(256, (g, s) => {
		g.translate(s / 2, s / 2);
		for (let i = 0; i < 18; i++) {
			g.rotate((Math.PI * 2) / 18);
			const grad = g.createLinearGradient(0, 0, s / 2, 0);
			grad.addColorStop(0, 'rgba(255,255,255,0.9)');
			grad.addColorStop(1, 'rgba(255,255,255,0)');
			g.fillStyle = grad;
			g.beginPath();
			g.moveTo(0, 0);
			g.lineTo(s / 2, -s * (i % 2 ? 0.02 : 0.04));
			g.lineTo(s / 2, s * (i % 2 ? 0.02 : 0.04));
			g.fill();
		}
	});

/** A glow and turning rays: the light that pours out of the opened pack and behind a landed card. */
export class Burst {
	readonly glow: Sprite;
	readonly rays: Sprite;
	strength = 0;
	private turn = 0;

	constructor(color: Color) {
		const additive = { blending: AdditiveBlending, depthWrite: false, transparent: true, color };
		this.glow = new Sprite(new SpriteMaterial({ map: softDot(), ...additive }));
		this.rays = new Sprite(new SpriteMaterial({ map: rays(), ...additive }));
		this.set(0);
	}

	set(strength: number, scale = 1): void {
		this.strength = strength;
		this.glow.material.opacity = Math.min(0.75, strength * 0.75);
		this.rays.material.opacity = Math.min(1, strength) * 0.5;
		this.glow.scale.setScalar(6 * scale * (0.6 + strength * 0.4));
		this.rays.scale.setScalar(9 * scale * (0.5 + strength * 0.5));
		this.glow.visible = this.rays.visible = strength > 0.01;
	}

	step(dt: number): void {
		this.turn += dt * 0.35;
		this.rays.material.rotation = this.turn;
	}

	setColor(color: Color): void {
		this.glow.material.color.copy(color);
		this.rays.material.color.copy(color);
	}
}

const MAX = 600;

/** CPU sparks: bursts and trails, drawn as one additive `Points`. */
export class Sparks {
	readonly points: Points;
	private readonly pos = new Float32Array(MAX * 3);
	private readonly col = new Float32Array(MAX * 3);
	private readonly vel = new Float32Array(MAX * 3);
	private readonly life = new Float32Array(MAX);
	private readonly base = new Float32Array(MAX * 3);
	private next = 0;

	constructor() {
		const g = new BufferGeometry();
		g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
		g.setAttribute('color', new Float32BufferAttribute(this.col, 3));
		this.points = new Points(
			g,
			new PointsMaterial({
				size: 0.16,
				map: softDot(),
				vertexColors: true,
				blending: AdditiveBlending,
				depthWrite: false,
				transparent: true,
			}),
		);
		this.points.frustumCulled = false;
	}

	burst(
		x: number,
		y: number,
		z: number,
		color: Color,
		count: number,
		speed: number,
		spread = 1,
	): void {
		for (let n = 0; n < count; n++) {
			const i = this.next++ % MAX;
			const a = Math.random() * Math.PI * 2;
			const e = (Math.random() - 0.5) * Math.PI * spread;
			const v = speed * (0.35 + Math.random() * 0.9);
			this.pos.set([x, y, z], i * 3);
			this.vel.set(
				[
					Math.cos(a) * Math.cos(e) * v,
					Math.sin(a) * Math.cos(e) * v + speed * 0.25,
					Math.sin(e) * v,
				],
				i * 3,
			);
			const tint = 0.65 + Math.random() * 0.35;
			this.base.set([color.r * tint, color.g * tint, color.b * tint], i * 3);
			this.life[i] = 0.6 + Math.random() * 0.8;
		}
	}

	step(dt: number): void {
		for (let i = 0; i < MAX; i++) {
			if (this.life[i] <= 0) {
				this.col[i * 3] = this.col[i * 3 + 1] = this.col[i * 3 + 2] = 0;
				continue;
			}
			this.life[i] -= dt;
			const k = i * 3;
			this.vel[k + 1] -= 3.2 * dt;
			for (let j = 0; j < 3; j++) {
				this.vel[k + j] *= 1 - dt * 1.2;
				this.pos[k + j] += this.vel[k + j] * dt;
				this.col[k + j] = this.base[k + j] * Math.min(1, Math.max(0, this.life[i]) * 1.6);
			}
		}
		this.points.geometry.attributes.position.needsUpdate = true;
		this.points.geometry.attributes.color.needsUpdate = true;
	}

	clear(): void {
		this.life.fill(0);
	}
}
