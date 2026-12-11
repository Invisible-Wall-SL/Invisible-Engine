import {
	AdditiveBlending,
	BufferGeometry,
	CanvasTexture,
	Color,
	Float32BufferAttribute,
	Group,
	LineBasicMaterial,
	LineSegments,
	Mesh,
	MeshBasicMaterial,
	PlaneGeometry,
	Points,
	PointsMaterial,
	Sprite,
	SpriteMaterial,
	type Texture,
} from 'three';

const paint = (
	w: number,
	h: number,
	draw: (g: CanvasRenderingContext2D, w: number, h: number) => void,
): Texture => {
	const c = document.createElement('canvas');
	c.width = w;
	c.height = h;
	draw(c.getContext('2d')!, w, h);
	return new CanvasTexture(c);
};

export const softDot = (): Texture =>
	paint(64, 64, (g, s) => {
		const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
		r.addColorStop(0, 'rgba(255,255,255,1)');
		r.addColorStop(0.22, 'rgba(255,255,255,0.75)');
		r.addColorStop(1, 'rgba(255,255,255,0)');
		g.fillStyle = r;
		g.fillRect(0, 0, s, s);
	});

const haze = (): Texture =>
	paint(256, 256, (g, s) => {
		const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
		r.addColorStop(0, 'rgba(255,255,255,0.9)');
		r.addColorStop(0.3, 'rgba(255,255,255,0.32)');
		r.addColorStop(0.65, 'rgba(255,255,255,0.08)');
		r.addColorStop(1, 'rgba(255,255,255,0)');
		g.fillStyle = r;
		g.fillRect(0, 0, s, s);
	});

const rays = (): Texture =>
	paint(512, 512, (g, s) => {
		g.translate(s / 2, s / 2);
		const count = 28;
		for (let i = 0; i < count; i++) {
			const a = (Math.PI * 2 * i) / count + Math.sin(i * 12.9) * 0.08;
			const width = 0.012 + (Math.sin(i * 78.2) * 0.5 + 0.5) * 0.035;
			const reach = (0.55 + (Math.sin(i * 37.7) * 0.5 + 0.5) * 0.45) * (s / 2);
			const grad = g.createLinearGradient(0, 0, Math.cos(a) * reach, Math.sin(a) * reach);
			grad.addColorStop(0, 'rgba(255,255,255,0.85)');
			grad.addColorStop(1, 'rgba(255,255,255,0)');
			g.fillStyle = grad;
			g.beginPath();
			g.moveTo(0, 0);
			g.lineTo(Math.cos(a - width) * reach, Math.sin(a - width) * reach);
			g.lineTo(Math.cos(a + width) * reach, Math.sin(a + width) * reach);
			g.fill();
		}
	});

const ringTexture = (): Texture =>
	paint(256, 256, (g, s) => {
		const r = g.createRadialGradient(s / 2, s / 2, s * 0.3, s / 2, s / 2, s / 2);
		r.addColorStop(0, 'rgba(255,255,255,0)');
		r.addColorStop(0.72, 'rgba(255,255,255,0.05)');
		r.addColorStop(0.9, 'rgba(255,255,255,0.9)');
		r.addColorStop(1, 'rgba(255,255,255,0)');
		g.fillStyle = r;
		g.fillRect(0, 0, s, s);
	});

const shaftTexture = (): Texture =>
	paint(128, 256, (g, w, h) => {
		const up = g.createLinearGradient(0, h, 0, 0);
		up.addColorStop(0, 'rgba(255,255,255,1)');
		up.addColorStop(0.35, 'rgba(255,255,255,0.45)');
		up.addColorStop(1, 'rgba(255,255,255,0)');
		g.fillStyle = up;
		g.fillRect(0, 0, w, h);
		g.globalCompositeOperation = 'destination-in';
		const across = g.createLinearGradient(0, 0, w, 0);
		across.addColorStop(0, 'rgba(0,0,0,0)');
		across.addColorStop(0.3, 'rgba(0,0,0,0.25)');
		across.addColorStop(0.5, 'rgba(0,0,0,1)');
		across.addColorStop(0.7, 'rgba(0,0,0,0.25)');
		across.addColorStop(1, 'rgba(0,0,0,0)');
		g.fillStyle = across;
		g.fillRect(0, 0, w, h);
	});

const additive = { blending: AdditiveBlending, depthWrite: false, transparent: true } as const;

/** A soft glow and slowly turning rays, behind whatever the stage is showing off. */
export class Halo {
	readonly group = new Group();
	private readonly glow: Sprite;
	private readonly rays: Sprite;
	private readonly color = new Color('#ffffff');
	private readonly to = new Color('#ffffff');
	private turn = 0;
	glowLevel = 0;
	rayLevel = 0;
	size = 1;

	constructor() {
		this.glow = new Sprite(new SpriteMaterial({ map: haze(), ...additive }));
		this.rays = new Sprite(new SpriteMaterial({ map: rays(), ...additive }));
		this.glow.renderOrder = this.rays.renderOrder = -2;
		this.group.add(this.glow, this.rays);
	}

	tint(color: Color, now = false): void {
		this.to.copy(color);
		if (now) this.color.copy(color);
	}

	step(dt: number): void {
		this.turn += dt * 0.22;
		this.color.lerp(this.to, 1 - Math.exp(-dt * 6));
		this.glow.material.color.copy(this.color);
		this.rays.material.color.copy(this.color);
		this.rays.material.rotation = this.turn;
		this.glow.material.opacity = Math.min(1, this.glowLevel);
		this.rays.material.opacity = Math.min(1, this.rayLevel);
		this.glow.scale.setScalar(13 * this.size);
		this.rays.scale.setScalar(15 * this.size * (0.75 + 0.25 * Math.min(1, this.rayLevel * 2)));
		this.rays.visible = this.rayLevel > 0.005;
	}
}

/** The column of light that stands up out of the torn pack. */
export class Shaft {
	readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;

	constructor() {
		const geometry = new PlaneGeometry(1, 1);
		geometry.translate(0, 0.5, 0);
		this.mesh = new Mesh(
			geometry,
			new MeshBasicMaterial({ map: shaftTexture(), ...additive, depthTest: false }),
		);
		this.mesh.renderOrder = 3;
		this.mesh.visible = false;
	}

	set(level: number, width: number, height: number, color: Color): void {
		this.mesh.visible = level > 0.005;
		this.mesh.material.opacity = Math.min(1, level) * 0.75;
		this.mesh.material.color.copy(color).lerp(new Color('#ffffff'), 0.6);
		this.mesh.scale.set(width, height, 1);
	}
}

/** Shock rings: a few sprites that swell and fade. */
export class Rings {
	readonly group = new Group();
	private readonly items: { sprite: Sprite; life: number; span: number; reach: number }[] = [];

	constructor() {
		const map = ringTexture();
		for (let i = 0; i < 6; i++) {
			const sprite = new Sprite(new SpriteMaterial({ map, ...additive, depthTest: false }));
			sprite.visible = false;
			sprite.renderOrder = 2;
			this.group.add(sprite);
			this.items.push({ sprite, life: 0, span: 1, reach: 1 });
		}
	}

	emit(x: number, y: number, z: number, color: Color, reach: number, span = 0.7): void {
		const item = this.items.find((r) => r.life <= 0) ?? this.items[0];
		item.life = item.span = span;
		item.reach = reach;
		item.sprite.position.set(x, y, z);
		item.sprite.material.color.copy(color);
		item.sprite.visible = true;
	}

	step(dt: number): void {
		for (const item of this.items) {
			if (item.life <= 0) continue;
			item.life -= dt;
			const k = 1 - Math.max(0, item.life) / item.span;
			item.sprite.scale.setScalar(item.reach * (0.25 + 0.75 * (1 - (1 - k) ** 3)));
			item.sprite.material.opacity = (1 - k) ** 1.5;
			if (item.life <= 0) item.sprite.visible = false;
		}
	}

	clear(): void {
		for (const item of this.items) {
			item.life = 0;
			item.sprite.visible = false;
		}
	}
}

const MAX = 900;

/**
 * CPU sparks: each is a bright head (a point) dragging a streak (a line back along its velocity), so
 * a burst reads as thrown light rather than confetti.
 */
export class Sparks {
	readonly group = new Group();
	private readonly heads: Points<BufferGeometry, PointsMaterial>;
	private readonly streaks: LineSegments<BufferGeometry, LineBasicMaterial>;
	private readonly pos = new Float32Array(MAX * 3);
	private readonly col = new Float32Array(MAX * 3);
	private readonly line = new Float32Array(MAX * 6);
	private readonly lineCol = new Float32Array(MAX * 6);
	private readonly vel = new Float32Array(MAX * 3);
	private readonly base = new Float32Array(MAX * 3);
	private readonly life = new Float32Array(MAX);
	private readonly span = new Float32Array(MAX);
	private readonly pull = new Float32Array(MAX);
	private next = 0;
	private alive = 0;

	constructor() {
		const headGeo = new BufferGeometry();
		headGeo.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
		headGeo.setAttribute('color', new Float32BufferAttribute(this.col, 3));
		this.heads = new Points(
			headGeo,
			new PointsMaterial({ size: 0.13, map: softDot(), vertexColors: true, ...additive }),
		);
		const lineGeo = new BufferGeometry();
		lineGeo.setAttribute('position', new Float32BufferAttribute(this.line, 3));
		lineGeo.setAttribute('color', new Float32BufferAttribute(this.lineCol, 3));
		this.streaks = new LineSegments(
			lineGeo,
			new LineBasicMaterial({ vertexColors: true, ...additive }),
		);
		this.heads.frustumCulled = this.streaks.frustumCulled = false;
		this.heads.renderOrder = this.streaks.renderOrder = 4;
		this.group.add(this.streaks, this.heads);
	}

	/**
	 * `cone` 0..1 narrows the throw around straight up (1 = every direction); `gravity` pulls the
	 * sparks down afterwards.
	 */
	burst(
		at: [number, number, number],
		color: Color,
		count: number,
		speed: number,
		options: { cone?: number; gravity?: number; life?: number; width?: number } = {},
	): void {
		const { cone = 1, gravity = 3, life = 0.9, width = 0 } = options;
		for (let n = 0; n < count; n++) {
			const i = this.next++ % MAX;
			const a = Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 2 * cone;
			const depth = (Math.random() - 0.5) * 0.9;
			const v = speed * (0.3 + Math.random() ** 1.6 * 0.9);
			const k = i * 3;
			this.pos[k] = at[0] + (Math.random() - 0.5) * width;
			this.pos[k + 1] = at[1];
			this.pos[k + 2] = at[2];
			this.vel[k] = Math.cos(a) * v;
			this.vel[k + 1] = Math.sin(a) * v;
			this.vel[k + 2] = depth * v;
			const white = Math.random() * 0.55;
			this.base[k] = color.r + (1 - color.r) * white;
			this.base[k + 1] = color.g + (1 - color.g) * white;
			this.base[k + 2] = color.b + (1 - color.b) * white;
			this.life[i] = this.span[i] = life * (0.45 + Math.random() * 0.8);
			this.pull[i] = gravity;
		}
		this.alive = Math.max(this.alive, 1);
	}

	step(dt: number): void {
		if (!this.alive) return;
		let alive = 0;
		for (let i = 0; i < MAX; i++) {
			const k = i * 3;
			const l = i * 6;
			if (this.life[i] <= 0) {
				this.col[k] = this.col[k + 1] = this.col[k + 2] = 0;
				for (let j = 0; j < 6; j++) this.lineCol[l + j] = 0;
				continue;
			}
			alive++;
			this.life[i] -= dt;
			this.vel[k + 1] -= this.pull[i] * dt;
			const fade = Math.min(1, (Math.max(0, this.life[i]) / this.span[i]) * 1.8);
			for (let j = 0; j < 3; j++) {
				this.vel[k + j] *= 1 - Math.min(1, dt * 1.6);
				this.pos[k + j] += this.vel[k + j] * dt;
				const c = this.base[k + j] * fade;
				this.col[k + j] = c;
				this.line[l + j] = this.pos[k + j];
				this.line[l + 3 + j] = this.pos[k + j] - this.vel[k + j] * 0.07;
				this.lineCol[l + j] = c;
				this.lineCol[l + 3 + j] = 0;
			}
		}
		this.alive = alive;
		for (const geometry of [this.heads.geometry, this.streaks.geometry]) {
			geometry.attributes.position.needsUpdate = true;
			geometry.attributes.color.needsUpdate = true;
		}
	}

	clear(): void {
		this.life.fill(0);
		this.alive = 1;
		this.step(0);
	}
}

/** Motes that drift up through the dark, in the colour of whatever is on stage. */
export class Dust {
	readonly points: Points<BufferGeometry, PointsMaterial>;
	private readonly pos: Float32Array;
	private readonly col: Float32Array;
	private readonly seed: Float32Array;
	private readonly color = new Color('#ffffff');
	private readonly to = new Color('#ffffff');
	private clock = 0;

	constructor(
		private readonly count: number,
		private readonly halfWidth: number,
		private readonly halfHeight: number,
	) {
		this.pos = new Float32Array(count * 3);
		this.col = new Float32Array(count * 3);
		this.seed = new Float32Array(count * 4);
		for (let i = 0; i < count; i++) {
			this.seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
			this.pos[i * 3 + 2] = -6 + Math.random() * 9;
		}
		const geometry = new BufferGeometry();
		geometry.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
		geometry.setAttribute('color', new Float32BufferAttribute(this.col, 3));
		this.points = new Points(
			geometry,
			new PointsMaterial({ size: 0.09, map: softDot(), vertexColors: true, ...additive }),
		);
		this.points.frustumCulled = false;
		this.points.renderOrder = -1;
	}

	tint(color: Color): void {
		this.to.copy(color);
	}

	step(dt: number): void {
		this.clock += dt;
		this.color.lerp(this.to, 1 - Math.exp(-dt * 3));
		for (let i = 0; i < this.count; i++) {
			const [a, b, c, d] = this.seed.subarray(i * 4, i * 4 + 4);
			const rise = (b + this.clock * (0.015 + c * 0.035)) % 1;
			this.pos[i * 3] = (a * 2 - 1) * this.halfWidth + Math.sin(this.clock * 0.4 + d * 40) * 0.35;
			this.pos[i * 3 + 1] = (rise * 2 - 1) * this.halfHeight;
			const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(this.clock * (0.8 + d * 2) + a * 30));
			const edge = Math.min(1, rise * 6, (1 - rise) * 6);
			const white = d > 0.7 ? 0.7 : 0.1;
			const level = twinkle * edge * (0.25 + c * 0.5);
			this.col[i * 3] = (this.color.r + (1 - this.color.r) * white) * level;
			this.col[i * 3 + 1] = (this.color.g + (1 - this.color.g) * white) * level;
			this.col[i * 3 + 2] = (this.color.b + (1 - this.color.b) * white) * level;
		}
		this.points.geometry.attributes.position.needsUpdate = true;
		this.points.geometry.attributes.color.needsUpdate = true;
	}
}

/** The cut the player draws across the pack: a hot line with a bright blade at its leading end. */
export class Cut {
	readonly group = new Group();
	private readonly line: Mesh<PlaneGeometry, MeshBasicMaterial>;
	private readonly blade: Sprite;

	constructor() {
		this.line = new Mesh(
			new PlaneGeometry(1, 1),
			new MeshBasicMaterial({ map: softDot(), ...additive, depthTest: false }),
		);
		this.blade = new Sprite(new SpriteMaterial({ map: softDot(), ...additive, depthTest: false }));
		this.line.renderOrder = this.blade.renderOrder = 5;
		this.group.add(this.line, this.blade);
		this.group.visible = false;
	}

	/** `from`..`to` and `blade` are x positions on the tear line; `blade` undefined hides the blade. */
	set(from: number, to: number, blade: number | undefined, color: Color, pulse: number): void {
		const span = to - from;
		this.line.visible = span > 0.001;
		this.line.scale.set(span * 1.08, 0.16 + pulse * 0.05, 1);
		this.line.position.x = from + span / 2;
		this.line.material.color.copy(color).lerp(new Color('#ffffff'), 0.7);
		this.blade.visible = blade !== undefined;
		if (blade !== undefined) {
			this.blade.position.x = blade;
			this.blade.scale.setScalar(0.5 + pulse * 0.2);
		}
	}
}
