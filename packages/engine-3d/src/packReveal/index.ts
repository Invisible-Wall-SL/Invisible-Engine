/**
 * The 3D pack stage (docs/design/pack-rip.md §2): one three.js scene that carries a pack opening from
 * end to end — the shelf of tier packs as a carousel, the slice, the tear, the light, the card's rise,
 * the rarity tease, the flip, and the won packs that come out after it. A plugin, not part of a
 * runtime: only a host that imports `engine-3d/packReveal` (dynamically) gets it, so no slot runtime
 * carries three.js.
 *
 * The host owns the layout: it names rectangles of its page (`setSlot`) and the stage fits its
 * objects into them, so the page's own CSS decides where the packs and the card sit at every size.
 */
import {
	ACESFilmicToneMapping,
	BufferGeometry,
	Color,
	DirectionalLight,
	Float32BufferAttribute,
	Group,
	Mesh,
	PerspectiveCamera,
	PointLight,
	Points,
	PointsMaterial,
	Scene,
	SRGBColorSpace,
	Vector2,
	WebGLRenderer,
	type MeshPhysicalMaterial,
	type Texture,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

import { Cut, Dust, Halo, Rings, Shaft, Sparks, softDot } from './fx';
import { bulge, cardGeometry, packPart, PACK_H, PACK_W, TEAR_V, TEAR_Y } from './geometry';
import {
	cardBackMaterial,
	cardFaceMaterial,
	cardRimMaterials,
	foilNormalMap,
	packBackMaterial,
	packFrontMaterial,
	pictureTexture,
	studioEnvironment,
	type FaceUniforms,
	type Foil3d,
	type Picture3d,
} from './materials';

export type { Foil3d, Picture3d } from './materials';

export type Rarity3d = { id: string; color: string; foil: Foil3d; glow: number };

/** A pack as the stage draws it: its wrapper art and the colour of its light. */
export type StagePack = { id: string; art: Picture3d; color: string };

/** A rectangle of the host page, in CSS px from the canvas's top-left corner. */
export type StageRect = { x: number; y: number; width: number; height: number };

/**
 * The names the stage reads: `shelf` (the carousel), `hero` (the pack being opened, then its card),
 * `card` (the card among its rewards) and `bonus:<pack id>` (one won pack each).
 */
export type StageSlot = 'shelf' | 'hero' | 'card' | `bonus:${string}`;

/** Where the pack being opened comes from. */
export type StageSource =
	| { kind: 'shelf'; index: number }
	| { kind: 'bonus'; id: string }
	| { kind: 'fresh'; pack: StagePack };

export type RipRequest3d = {
	/** The pack as it is opened. With `unmask`, the pack on stage turns into this one first. */
	pack: StagePack;
	unmask?: boolean;
	cardBack: Picture3d;
	face: Picture3d;
	/** An id of `rarities`; an unknown one is the lowest. */
	rarity: string;
};

export type StagePhase =
	| 'idle'
	| 'enter'
	| 'unmask'
	| 'armed'
	| 'cutting'
	| 'tearing'
	| 'rising'
	| 'tease'
	| 'ready'
	| 'flipping'
	| 'shown';

export type StageEvent =
	| { type: 'phase'; phase: StagePhase }
	| { type: 'shelf'; index: number }
	| { type: 'unmasked'; id: string }
	| { type: 'cut'; progress: number }
	| { type: 'sliced' }
	| { type: 'teased'; step: number; rarity: string }
	| { type: 'revealed' }
	| { type: 'bonus'; id: string };

export type PackStageOptions = {
	/** Lowest to highest: the tease climbs it up to the card's rarity. */
	rarities: Rarity3d[];
	/** The backdrop's colour, `#rrggbb`. */
	background?: string;
	onEvent?: (event: StageEvent) => void;
	/** `auto` (default) steps the drawing down when the device cannot hold the frame rate. */
	quality?: 'auto' | 'high' | 'low';
};

const SECONDS = {
	enter: 0.7,
	unmask: 1,
	autoSlice: 0.4,
	finishCut: 0.14,
	tearing: 0.45,
	rising: 1.05,
	teaseBeat: 0.55,
	flipping: 0.8,
};
const VIEW_H = 12;
const FOV = 30;
const CARD_H = 3.72;
const CARD_W = (CARD_H * 255) / 361;
const SLICE_DONE = 0.8;
const SLICE_KEEP = 0.4;
const BLOOM = 0.3;
const WHITE = new Color('#ffffff');
const TEAR_Z = bulge(0.5, TEAR_V);

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const easeOut = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const easeInOut = (t: number) => {
	const x = clamp01(t);
	return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};
const overshoot = (t: number) => {
	const x = clamp01(t);
	const c = 1.70158;
	return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
};

type Pose = { x: number; y: number; z: number; s: number; rx: number; ry: number; rz: number };
const POSE_KEYS = ['x', 'y', 'z', 's', 'rx', 'ry', 'rz'] as const;
const pose = (over: Partial<Pose> = {}): Pose => ({
	x: 0,
	y: 0,
	z: 0,
	s: 1,
	rx: 0,
	ry: 0,
	rz: 0,
	...over,
});
const mixPose = (a: Pose, b: Pose, k: number): Pose => {
	const out = pose();
	for (const key of POSE_KEYS) out[key] = a[key] + (b[key] - a[key]) * k;
	return out;
};

/** Something the stage places: it eases toward `target`, and `offset` is added on top each frame. */
class Placed {
	readonly group = new Group();
	pose = pose();
	target = pose();
	offset = pose({ s: 0 });
	rate = 8;

	jump(to: Pose): void {
		this.pose = { ...to };
		this.target = { ...to };
	}

	follow(dt: number): void {
		const k = 1 - Math.exp(-dt * this.rate);
		for (const key of POSE_KEYS) this.pose[key] += (this.target[key] - this.pose[key]) * k;
	}

	apply(): void {
		const p = this.pose;
		const o = this.offset;
		this.group.position.set(p.x + o.x, p.y + o.y, p.z + o.z);
		this.group.rotation.set(p.rx + o.rx, p.ry + o.ry, p.rz + o.rz);
		this.group.scale.setScalar(Math.max(0.0001, p.s + o.s));
		this.offset = pose({ s: 0 });
	}
}

type PackShared = {
	body: [BufferGeometry, BufferGeometry];
	strip: [BufferGeometry, BufferGeometry];
	normal: Texture;
};

class PackItem extends Placed {
	readonly strip = new Group();
	readonly color = new Color();
	id: string;
	/** Seconds until it shows (a won pack waits its turn to come out). */
	delay = 0;
	/** 0..1 while it turns from one wrapper into another; negative when it is not turning. */
	unmask = -1;
	unmaskTo: StagePack | undefined;
	leaving = false;
	private readonly front: MeshPhysicalMaterial;
	private readonly back: MeshPhysicalMaterial;
	private art: Texture;

	constructor(shared: PackShared, pack: StagePack) {
		super();
		this.id = pack.id;
		this.color.set(pack.color);
		this.art = pictureTexture(pack.art);
		this.front = packFrontMaterial(this.art, shared.normal);
		this.back = packBackMaterial(this.color, shared.normal);
		const body = new Group();
		body.add(new Mesh(shared.body[0], this.front), new Mesh(shared.body[1], this.back));
		this.strip.add(new Mesh(shared.strip[0], this.front), new Mesh(shared.strip[1], this.back));
		this.group.add(body, this.strip);
	}

	wear(pack: StagePack): void {
		this.id = pack.id;
		this.color.set(pack.color);
		this.art.dispose();
		this.art = pictureTexture(pack.art);
		this.front.map = this.front.emissiveMap = this.art;
		this.back.color.copy(this.color).multiplyScalar(0.55);
	}

	mend(): void {
		this.strip.position.set(0, 0, 0);
		this.strip.rotation.set(0, 0, 0);
		this.strip.visible = true;
	}

	dispose(): void {
		this.group.removeFromParent();
		this.art.dispose();
		this.front.dispose();
		this.back.dispose();
	}
}

class CardItem extends Placed {
	readonly spin = new Group();
	readonly back: MeshPhysicalMaterial;
	readonly uniforms: FaceUniforms;
	private readonly face: MeshPhysicalMaterial;
	private readonly textures: Texture[];
	leaving = -1;

	constructor(request: RipRequest3d, foil: Foil3d) {
		super();
		const geometry = cardGeometry(CARD_W, CARD_H, CARD_W * 0.045, CARD_W * 0.02);
		const faceMap = pictureTexture(request.face);
		const backMap = pictureTexture(request.cardBack);
		this.textures = [faceMap, backMap];
		const face = cardFaceMaterial(faceMap, foil);
		this.face = face.material;
		this.uniforms = face.uniforms;
		this.back = cardBackMaterial(backMap);
		this.spin.add(
			new Mesh(geometry.front, this.face),
			new Mesh(geometry.back, this.back),
			new Mesh(geometry.rim, cardRimMaterials()),
		);
		this.spin.rotation.y = Math.PI;
		this.group.add(this.spin);
		this.group.visible = false;
	}

	dispose(): void {
		this.group.removeFromParent();
		for (const t of this.textures) t.dispose();
		this.spin.traverse((o) => {
			if (!(o instanceof Mesh)) return;
			o.geometry.dispose();
			for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
		});
	}
}

export class PackStage3d {
	readonly canvas: HTMLCanvasElement;
	/** Every beat is divided by this. */
	speed = 1;
	/** Slices and flips by itself. */
	auto = false;

	private readonly renderer: WebGLRenderer;
	private readonly scene = new Scene();
	private readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 200);
	private readonly composer: EffectComposer;
	private readonly bloom: UnrealBloomPass;
	private readonly options: PackStageOptions;
	private readonly shared: PackShared;
	private readonly root = new Group();
	private readonly halo = new Halo();
	private readonly shaft = new Shaft();
	private readonly rings = new Rings();
	private readonly sparks = new Sparks();
	private readonly dust: Dust;
	private readonly cut = new Cut();
	private readonly guide: Points<BufferGeometry, PointsMaterial>;
	private readonly inner = new PointLight('#ffffff', 0, 14, 1.4);
	private readonly slots = new Map<string, StageRect>();
	private readonly tilt = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, idle: 9 };
	private readonly cameraHome: number;

	private width = 1;
	private height = 1;
	private mode: 'shelf' | 'rip' | 'result' = 'shelf';
	private phase: StagePhase = 'idle';
	private t = 0;
	private clock = 0;
	private frame = 0;
	private last = 0;
	private shake = 0;
	private flash = 0;

	private shelf: PackItem[] = [];
	private shelfPos = 0;
	private shelfTo = 0;
	private shelfVel = 0;
	private shelfHeld = false;
	private shelfNear = 0;
	private away = 0;

	private hero: PackItem | undefined;
	private heroFromShelf = false;
	private request: RipRequest3d | undefined;
	private resolvePlay: (() => void) | undefined;
	private card: CardItem | undefined;
	private bonus: PackItem[] = [];
	private readonly leaving: PackItem[] = [];
	private stripVel: [number, number, number] | undefined;
	private slicing = false;
	private sliceAnchor = 0;
	private cutFrom = 0;
	private cutTo = 0;
	private autoCut = false;
	private teaseStep = -1;
	private flipTurns = 1;

	private quality = 2;
	private readonly autoQuality: boolean;
	private sampleFrames = 0;
	private sampleTime = 0;

	constructor(host: HTMLElement, options: PackStageOptions) {
		this.options = options;
		this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
		this.renderer.toneMapping = ACESFilmicToneMapping;
		this.renderer.toneMappingExposure = 1;
		this.renderer.outputColorSpace = SRGBColorSpace;
		this.canvas = this.renderer.domElement;
		this.canvas.style.cssText =
			'position:absolute;inset:0;width:100%;height:100%;touch-action:none;display:block';
		host.append(this.canvas);

		this.scene.environment = studioEnvironment(this.renderer);
		this.scene.background = new Color(options.background ?? '#050508');
		const key = new DirectionalLight('#ffffff', 1.5);
		key.position.set(-4, 7, 10);
		const fill = new DirectionalLight('#a8bcff', 0.7);
		fill.position.set(7, -2, 6);
		const rim = new DirectionalLight('#ffffff', 1.6);
		rim.position.set(3, 4, -8);
		this.scene.add(key, fill, rim, this.root);

		this.cameraHome = VIEW_H / 2 / Math.tan((FOV * Math.PI) / 360);
		this.camera.position.set(0, 0, this.cameraHome);
		this.dust = new Dust(150, VIEW_H * 1.6, VIEW_H * 0.62);
		this.root.add(
			this.halo.group,
			this.dust.points,
			this.rings.group,
			this.sparks.group,
			this.shaft.mesh,
			this.inner,
		);

		this.shared = {
			body: [packPart(0, TEAR_V, 1), packPart(0, TEAR_V, -1)],
			strip: [packPart(TEAR_V, 1, 1), packPart(TEAR_V, 1, -1)],
			normal: foilNormalMap(),
		};
		const dots: number[] = [];
		for (let i = 1; i < 34; i++) {
			const u = i / 34;
			dots.push((u - 0.5) * PACK_W * 0.97, TEAR_Y, bulge(u, TEAR_V) + 0.03);
		}
		const dotGeometry = new BufferGeometry();
		dotGeometry.setAttribute('position', new Float32BufferAttribute(dots, 3));
		this.guide = new Points(
			dotGeometry,
			new PointsMaterial({ size: 0.075, map: softDot(), transparent: true, depthWrite: false }),
		);
		this.cut.group.position.set(0, TEAR_Y, TEAR_Z + 0.05);

		this.composer = new EffectComposer(this.renderer);
		this.composer.addPass(new RenderPass(this.scene, this.camera));
		this.bloom = new UnrealBloomPass(new Vector2(256, 256), BLOOM, 0.5, 1.02);
		this.composer.addPass(this.bloom);
		this.composer.addPass(new OutputPass());

		this.autoQuality = (options.quality ?? 'auto') === 'auto';
		this.setQuality(options.quality === 'low' ? 0 : 2);

		this.canvas.addEventListener('pointerdown', this.onDown);
		window.addEventListener('pointermove', this.onMove);
		window.addEventListener('pointerup', this.onUp);
		window.addEventListener('pointercancel', this.onUp);
		window.addEventListener('deviceorientation', this.onOrientation);
		this.resize(host.clientWidth || 800, host.clientHeight || 600);
		this.last = performance.now();
		this.frame = requestAnimationFrame(this.loop);
	}

	/* ───────────── host API ───────────── */

	/** Fit an object of the stage into a rectangle of the page (CSS px from the canvas's corner). */
	setSlot(name: StageSlot, rect: StageRect): void {
		this.slots.set(name, rect);
	}

	/** The tier packs of the carousel, in order, and the one in the middle. */
	setShelf(packs: StagePack[], index = 0): void {
		for (const item of this.shelf) item.dispose();
		this.shelf = packs.map((pack) => {
			const item = new PackItem(this.shared, pack);
			this.root.add(item.group);
			return item;
		});
		this.shelfPos = this.shelfTo = this.shelfNear = index;
		this.shelfVel = 0;
		this.layoutShelf(true);
	}

	/** Back to the carousel. */
	showShelf(): void {
		this.finishPlay();
		this.dismissResult();
		this.dropHero();
		this.mode = 'shelf';
		this.setPhase('idle');
	}

	shelfGo(index: number): void {
		this.shelfTo = Math.min(this.shelf.length - 1, Math.max(0, index));
		this.noteShelf(this.shelfTo);
	}

	shelfGrab(): void {
		this.shelfHeld = true;
		this.shelfVel = 0;
	}

	/** Drag the carousel by `dx` CSS px. */
	shelfDrag(dx: number): void {
		const spacing = this.shelfSpacing() / this.unitsPerPx();
		const edge = this.shelf.length - 1;
		let next = this.shelfPos - dx / spacing;
		if (next < 0) next *= 0.4;
		if (next > edge) next = edge + (next - edge) * 0.4;
		this.shelfPos = next;
		this.tilt.vy += dx * 0.035;
		this.tilt.idle = 0;
		this.noteShelf(Math.round(Math.min(edge, Math.max(0, next))));
	}

	/** Let go, moving at `velocity` CSS px per second: it coasts to the pack it would stop on. */
	shelfRelease(velocity: number): void {
		if (!this.shelfHeld) return;
		this.shelfHeld = false;
		const spacing = this.shelfSpacing() / this.unitsPerPx();
		const coast = Math.max(-1.2, Math.min(1.2, (-velocity / spacing) * 0.22));
		this.shelfGo(Math.round(this.shelfPos + coast));
	}

	/** The pack of the carousel under a point of the page, if any. */
	shelfPick(clientX: number, clientY: number): number | undefined {
		const rect = this.canvas.getBoundingClientRect();
		const upp = this.unitsPerPx();
		const x = (clientX - rect.left - this.width / 2) * upp;
		const y = (this.height / 2 - (clientY - rect.top)) * upp;
		let best: number | undefined;
		let bestZ = -Infinity;
		this.shelf.forEach((item, i) => {
			const p = item.pose;
			const inside =
				Math.abs(x - p.x) < (PACK_W * p.s) / 2 && Math.abs(y - p.y) < (PACK_H * p.s) / 2;
			if (inside && p.z > bestZ) {
				best = i;
				bestZ = p.z;
			}
		});
		return best;
	}

	/**
	 * Bring a pack to the middle before its outcome is known, so the wait for the backend is spent on
	 * the pack's entrance. `play` then carries on from there.
	 */
	prepare(source: StageSource): void {
		this.finishPlay();
		const previous = this.hero;
		let hero: PackItem;
		let fromShelf = false;
		if (source.kind === 'shelf') {
			hero = this.shelf[source.index];
			fromShelf = true;
			this.shelfPos = this.shelfTo = this.shelfNear = source.index;
		} else if (source.kind === 'bonus') {
			const won = this.bonus.find((b) => b.id === source.id);
			if (won) {
				this.bonus = this.bonus.filter((b) => b !== won);
				hero = won;
			} else return;
		} else {
			hero = new PackItem(this.shared, source.pack);
			hero.jump(pose({ y: -VIEW_H, s: 0.6, rz: 0.3 }));
			this.root.add(hero.group);
		}
		if (previous && previous !== hero) this.dropHero();
		else if (previous)
			previous.jump(pose({ ...previous.pose, y: -VIEW_H, s: previous.pose.s * 0.7 }));
		this.dismissResult();
		this.hero = hero;
		this.heroFromShelf = fromShelf;
		hero.mend();
		hero.delay = 0;
		hero.unmask = -1;
		hero.group.visible = true;
		hero.rate = 7;
		this.request = undefined;
		this.stripVel = undefined;
		this.cutFrom = this.cutTo = 0;
		this.autoCut = this.slicing = false;
		this.teaseStep = -1;
		this.mode = 'rip';
		this.setPhase('enter');
	}

	/** Open the pack on stage (or `request.pack`, if none was prepared). Resolves once the card is face up. */
	play(request: RipRequest3d): Promise<void> {
		if (this.mode !== 'rip' || !this.hero || this.phase !== 'enter')
			this.prepare({ kind: 'fresh', pack: request.pack });
		this.request = request;
		this.card?.dispose();
		const look = this.options.rarities[this.rank()];
		this.card = new CardItem(request, look?.foil ?? 'none');
		this.root.add(this.card.group);
		this.flipTurns = this.rank() >= 3 ? 2 : 1;
		return new Promise((resolve) => (this.resolvePlay = resolve));
	}

	/** The outcome did not arrive: put the pack back. */
	cancel(): void {
		if (this.mode !== 'rip' || this.request) return;
		this.showShelf();
	}

	/** Slice (armed) or flip (ready), for a key or a button. */
	advance(): void {
		if (this.phase === 'armed') this.autoCut = true;
		else if (this.phase === 'ready') this.setPhase('flipping');
	}

	/** Jump to the face-up card. */
	skip(): void {
		if (this.mode !== 'rip' || !this.request || !this.card || this.phase === 'shown') return;
		const hero = this.hero;
		if (hero) {
			if (this.request.unmask && hero.id !== this.request.pack.id) hero.wear(this.request.pack);
			hero.group.remove(this.guide, this.cut.group);
			hero.group.visible = false;
			hero.unmask = -1;
		}
		this.stripVel = undefined;
		this.shaft.set(0, 1, 1, WHITE);
		this.inner.intensity = 0;
		this.card.group.visible = true;
		this.card.jump(this.slotPose('hero', CARD_W, CARD_H, 0.8));
		this.card.spin.rotation.set(0, 0, 0);
		this.teaseStep = this.rank();
		this.land();
	}

	/** The card among its rewards: it settles in `card` and the won packs come out to `bonus:<id>`. */
	showResult(bonus: StagePack[]): void {
		if (!this.card) return;
		this.mode = 'result';
		this.card.rate = 6;
		this.bonus = bonus.map((pack, i) => {
			const item = new PackItem(this.shared, pack);
			item.jump(pose({ ...this.card!.pose, z: -0.6, s: 0.05 }));
			item.delay = 0.35 + i * 0.22;
			item.rate = 6.5;
			item.group.visible = false;
			this.root.add(item.group);
			return item;
		});
	}

	/** A won pack shows which pack it is: it turns once and comes round in its own wrapper. */
	unmaskBonus(id: string, pack: StagePack): void {
		const item = this.bonus.find((b) => b.id === id);
		if (!item || item.unmask >= 0) return;
		item.unmask = 0;
		item.unmaskTo = pack;
	}

	resize(width: number, height: number): void {
		this.width = Math.max(1, width);
		this.height = Math.max(1, height);
		this.renderer.setSize(this.width, this.height, false);
		this.composer.setSize(this.width, this.height);
		this.camera.aspect = this.width / this.height;
		this.camera.updateProjectionMatrix();
	}

	destroy(): void {
		cancelAnimationFrame(this.frame);
		this.canvas.removeEventListener('pointerdown', this.onDown);
		window.removeEventListener('pointermove', this.onMove);
		window.removeEventListener('pointerup', this.onUp);
		window.removeEventListener('pointercancel', this.onUp);
		window.removeEventListener('deviceorientation', this.onOrientation);
		for (const item of [...this.shelf, ...this.bonus, ...this.leaving]) item.dispose();
		if (this.hero && !this.heroFromShelf) this.hero.dispose();
		this.card?.dispose();
		for (const g of [...this.shared.body, ...this.shared.strip]) g.dispose();
		this.shared.normal.dispose();
		this.scene.environment?.dispose();
		this.composer.dispose();
		this.renderer.dispose();
		this.canvas.remove();
	}

	/* ───────────── layout ───────────── */

	private unitsPerPx(): number {
		return VIEW_H / this.height;
	}

	private slotPose(name: string, w: number, h: number, fill: number): Pose {
		const rect = this.slots.get(name) ?? { x: 0, y: 0, width: this.width, height: this.height };
		const upp = this.unitsPerPx();
		return pose({
			x: (rect.x + rect.width / 2 - this.width / 2) * upp,
			y: (this.height / 2 - rect.y - rect.height / 2) * upp,
			s: Math.max(0.05, Math.min((rect.height * upp * fill) / h, (rect.width * upp * fill) / w)),
		});
	}

	private shelfSpacing(): number {
		return PACK_W * this.slotPose('shelf', PACK_W * 1.25, PACK_H, 0.84).s * 1.32;
	}

	private layoutShelf(jump = false): void {
		const centre = this.slotPose('shelf', PACK_W * 1.25, PACK_H, 0.84);
		const spacing = this.shelfSpacing();
		const halfWidth = (this.width / 2) * this.unitsPerPx();
		this.shelf.forEach((item, i) => {
			if (item === this.hero) return;
			const d = i - this.shelfPos;
			const near = Math.min(1, Math.abs(d));
			const side = Math.sign(d);
			const to = pose({
				x: centre.x + d * spacing * (1 - 0.07 * Math.min(2, Math.abs(d))),
				y: centre.y - near * centre.s * 0.12,
				z: -near * 1.6 - Math.max(0, Math.abs(d) - 1) * 0.8,
				s: centre.s * (1 - 0.2 * near),
				ry: -side * near * 0.3,
			});
			if (this.away > 0.001) {
				if (Math.abs(d) < 0.5) to.y -= this.away * VIEW_H * 1.1;
				else to.x += side * this.away * (halfWidth * 2 + PACK_W);
			}
			item.rate = 14;
			item.target = to;
			if (jump) item.jump(to);
			item.group.visible = Math.abs(to.x) < halfWidth + PACK_W * 2 && to.y > -VIEW_H;
			if (this.mode === 'shelf') {
				const lift = 1 - near;
				item.offset.y += Math.sin(this.clock * 1.3 + i * 1.7) * 0.07 * to.s;
				item.offset.ry += this.tilt.y * (0.4 + 0.7 * lift) + Math.sin(this.clock * 0.7 + i) * 0.04;
				item.offset.rx += this.tilt.x * (0.25 + 0.6 * lift);
			}
		});
	}

	private noteShelf(index: number): void {
		if (index === this.shelfNear) return;
		this.shelfNear = index;
		this.options.onEvent?.({ type: 'shelf', index });
	}

	/* ───────────── loop ───────────── */

	private readonly loop = (now: number): void => {
		const real = Math.min(1 / 15, (now - this.last) / 1000);
		this.last = now;
		this.watchQuality(real);
		this.step(real * this.speed, real);
		if (this.quality > 0) this.composer.render();
		else this.renderer.render(this.scene, this.camera);
		this.frame = requestAnimationFrame(this.loop);
	};

	private step(dt: number, real: number): void {
		this.t += dt;
		this.clock += real;
		this.stepTilt(real);
		this.stepShelf(real);
		if (this.mode === 'rip') this.stepRip(dt);
		if (this.mode === 'result') this.stepResult();
		this.stepExtras(dt);

		for (const item of [...this.shelf, ...this.bonus, ...this.leaving]) {
			if (item === this.hero) continue;
			item.follow(real);
			item.apply();
		}
		if (this.hero) {
			this.hero.follow(dt);
			this.hero.apply();
		}
		if (this.card) {
			this.card.follow(dt);
			this.card.apply();
		}

		this.halo.step(real);
		this.rings.step(dt);
		this.sparks.step(dt);
		this.dust.step(real);
		this.flash = Math.max(0, this.flash - real * 2.6);
		this.shake = Math.max(0, this.shake - real * 3.2);
		this.bloom.strength = BLOOM + this.flash * 0.9;
		this.renderer.toneMappingExposure = 1 + this.flash * 0.5;
		const s = this.shake * this.shake * 0.22;
		this.camera.position.set(
			Math.sin(this.clock * 83) * s,
			Math.sin(this.clock * 97 + 1) * s,
			this.cameraHome - this.flash * 0.5,
		);
	}

	private stepTilt(dt: number): void {
		const s = this.tilt;
		s.idle += dt;
		const idle = s.idle > 2;
		const tx = idle ? Math.sin(this.clock * 0.8) * 0.1 : s.tx;
		const ty = idle ? Math.sin(this.clock * 0.55) * 0.26 : s.ty;
		s.vx += ((tx - s.x) * 70 - s.vx * 12) * dt;
		s.vy += ((ty - s.y) * 70 - s.vy * 12) * dt;
		s.x += s.vx * dt;
		s.y += s.vy * dt;
	}

	private stepShelf(dt: number): void {
		const awayTo = this.mode === 'shelf' ? 0 : 1;
		this.away += (awayTo - this.away) * (1 - Math.exp(-dt * 5));
		if (!this.shelfHeld) {
			this.shelfVel += ((this.shelfTo - this.shelfPos) * 130 - this.shelfVel * 21) * dt;
			this.shelfPos += this.shelfVel * dt;
		}
		this.layoutShelf();
		if (this.mode !== 'shelf') return;
		const centre = this.slotPose('shelf', PACK_W * 1.25, PACK_H, 0.84);
		const a = this.shelf[Math.floor(Math.min(this.shelf.length - 1, Math.max(0, this.shelfPos)))];
		const b = this.shelf[Math.ceil(Math.min(this.shelf.length - 1, Math.max(0, this.shelfPos)))];
		if (a && b) {
			const tint = a.color
				.clone()
				.lerp(b.color, clamp01(this.shelfPos - Math.floor(this.shelfPos)));
			this.setGlow(centre.x, centre.y, tint, 0.5, 0, centre.s * 1.05);
		}
	}

	private setGlow(
		x: number,
		y: number,
		color: Color,
		glow: number,
		rays: number,
		size: number,
	): void {
		this.halo.group.position.set(x, y, -2.5);
		this.halo.tint(color);
		this.halo.glowLevel += (glow - this.halo.glowLevel) * 0.12;
		this.halo.rayLevel += (rays - this.halo.rayLevel) * 0.12;
		this.halo.size += (size - this.halo.size) * 0.12;
		this.dust.tint(color);
	}

	/** Won packs that wait, turn into their tier or fall away, and the card on its way out. */
	private stepExtras(dt: number): void {
		for (const item of this.bonus) {
			if (item.delay > 0) {
				item.delay -= dt;
				if (item.delay <= 0) {
					item.group.visible = true;
					this.sparks.burst([item.pose.x, item.pose.y, 0.4], item.color, 26, 5, { gravity: 1.5 });
					this.options.onEvent?.({ type: 'bonus', id: item.id });
				}
			}
			this.stepUnmask(item, dt);
		}
		for (let i = this.leaving.length - 1; i >= 0; i--) {
			const item = this.leaving[i];
			if (item.pose.y > -VIEW_H * 0.85) continue;
			item.dispose();
			this.leaving.splice(i, 1);
		}
		const card = this.card;
		if (card && card.leaving >= 0) {
			card.leaving += dt;
			if (card.leaving > 0.45) {
				card.dispose();
				this.card = undefined;
			}
		}
	}

	private stepUnmask(item: PackItem, dt: number): void {
		if (item.unmask < 0) return;
		const before = item.unmask;
		item.unmask += dt / SECONDS.unmask;
		const k = clamp01(item.unmask);
		item.offset.ry += easeInOut(k) * Math.PI * 2;
		item.offset.s += Math.sin(k * Math.PI) * item.pose.s * 0.16;
		item.offset.z += Math.sin(k * Math.PI) * 1.2;
		if (before < 0.5 && item.unmask >= 0.5 && item.unmaskTo) {
			item.wear(item.unmaskTo);
			item.unmaskTo = undefined;
			const at: [number, number, number] = [item.pose.x, item.pose.y, 0.5];
			this.sparks.burst(at, item.color, 90, 7, { gravity: 1.2 });
			this.rings.emit(at[0], at[1], 0.2, item.color, PACK_H * item.pose.s * 2.4);
			this.flash = Math.max(this.flash, 0.5);
			this.options.onEvent?.({ type: 'unmasked', id: item.id });
		}
		if (item.unmask >= 1) item.unmask = -1;
	}

	/* ───────────── the rip ───────────── */

	private rank(): number {
		const i = this.options.rarities.findIndex((r) => r.id === this.request?.rarity);
		return Math.max(0, i);
	}

	private setPhase(phase: StagePhase): void {
		this.phase = phase;
		this.t = 0;
		this.options.onEvent?.({ type: 'phase', phase });
	}

	private stepRip(dt: number): void {
		const hero = this.hero;
		const card = this.card;
		const breathe = Math.sin(this.clock * 1.6) * 0.05;
		const home = this.slotPose('hero', PACK_W, PACK_H, 0.74);
		const cardHome = this.slotPose('hero', CARD_W, CARD_H, 0.8);
		const sway = this.tilt;
		if (hero && this.phase !== 'rising') {
			hero.target = home;
			hero.offset.y += breathe * home.s;
			hero.offset.rx += sway.x * 0.55;
			hero.offset.ry += sway.y * 0.6;
			this.stepUnmask(hero, dt);
		}
		if (this.stripVel && hero) {
			const v = this.stripVel;
			v[1] -= 13 * dt;
			hero.strip.position.x += v[0] * dt;
			hero.strip.position.y += v[1] * dt;
			hero.strip.position.z += v[2] * dt;
			hero.strip.rotation.x -= 3.2 * dt;
			hero.strip.rotation.z -= 4.4 * dt;
			hero.strip.rotation.y += 1.6 * dt;
			if (hero.strip.position.y < -VIEW_H) {
				hero.strip.visible = false;
				this.stripVel = undefined;
			}
		}
		const tierColor = hero?.color ?? WHITE;
		switch (this.phase) {
			case 'enter': {
				if (!hero) break;
				this.setGlow(hero.pose.x, hero.pose.y, hero.color, 0.6, 0, hero.pose.s);
				hero.offset.rz += Math.sin(this.clock * 9) * 0.012;
				if (this.t < SECONDS.enter || !this.request) break;
				if (this.request.unmask && hero.id !== this.request.pack.id) {
					hero.unmask = 0;
					hero.unmaskTo = this.request.pack;
					this.setPhase('unmask');
				} else this.arm();
				break;
			}
			case 'unmask': {
				if (!hero) break;
				this.setGlow(hero.pose.x, hero.pose.y, hero.color, 0.75, 0.25, hero.pose.s);
				if (this.t >= SECONDS.unmask + 0.3) this.arm();
				break;
			}
			case 'armed':
			case 'cutting': {
				if (!hero) break;
				this.setGlow(hero.pose.x, hero.pose.y, hero.color, 0.6, 0, hero.pose.s);
				this.guide.material.opacity = 0.6 + Math.sin(this.clock * 5) * 0.3;
				const half = PACK_W / 2;
				if (this.phase === 'cutting') {
					const k = clamp01(this.t / SECONDS.finishCut);
					this.cutFrom *= 1 - k;
					this.cutTo += (1 - this.cutTo) * k;
				} else {
					if (this.auto && !this.autoCut && this.t > 0.45) this.autoCut = true;
					if (this.autoCut) {
						this.sliceAnchor = 0;
						this.cutFrom = 0;
						this.cutTo = Math.min(1, this.cutTo + dt / SECONDS.autoSlice);
						this.options.onEvent?.({ type: 'cut', progress: this.cutTo });
					} else if (!this.slicing && this.cutTo > this.cutFrom)
						this.cutTo = Math.max(this.cutFrom, this.cutTo - dt * 2.5);
				}
				const span = this.cutTo - this.cutFrom;
				if (span > 0.001 || this.slicing) {
					const lead = this.sliceAnchor <= this.cutFrom + 0.001 ? this.cutTo : this.cutFrom;
					this.cut.set(
						-half + this.cutFrom * PACK_W,
						-half + this.cutTo * PACK_W,
						-half + lead * PACK_W,
						tierColor,
						Math.sin(this.clock * 30) * 0.5 + 0.5,
					);
				} else {
					const loop = (this.t % 1.9) / 1.3;
					const at = easeInOut(loop);
					const x = -half + at * PACK_W;
					this.cut.set(Math.max(-half, x - 0.9 * at), x, loop <= 1 ? x : undefined, tierColor, 0.4);
					this.cut.group.visible = loop <= 1;
				}
				if (span > 0.001 || this.slicing) this.cut.group.visible = true;
				this.inner.color.copy(tierColor);
				this.inner.position.set(hero.pose.x, hero.pose.y + TEAR_Y * hero.pose.s, 1.5);
				this.inner.intensity = span * 30;
				if (span >= SLICE_DONE || (this.phase === 'cutting' && this.t >= SECONDS.finishCut))
					this.tear();
				break;
			}
			case 'tearing': {
				if (!hero) break;
				const k = clamp01(this.t / SECONDS.tearing);
				const mouthY = hero.pose.y + TEAR_Y * hero.pose.s;
				hero.offset.y -= Math.sin(k * Math.PI) * 0.25 * hero.pose.s;
				hero.offset.s += Math.sin(k * Math.PI) * 0.04 * hero.pose.s;
				this.setGlow(hero.pose.x, mouthY, tierColor, 1, 0.6, hero.pose.s * 1.2);
				this.shaft.mesh.position.set(hero.pose.x, mouthY, 0.6);
				this.shaft.set(
					easeOut(k),
					PACK_W * hero.pose.s * 1.5,
					easeOut(k) * VIEW_H * 0.8,
					tierColor,
				);
				this.inner.intensity = 60;
				if (this.t >= SECONDS.tearing && card) {
					card.group.visible = true;
					this.setPhase('rising');
				}
				break;
			}
			case 'rising': {
				if (!hero || !card) break;
				const up = easeOut(this.t / 0.5);
				const out = easeInOut((this.t - 0.38) / (SECONDS.rising - 0.38));
				hero.target = pose({ ...home, y: home.y - out * VIEW_H * 1.3, rx: -out * 0.5 });
				hero.rate = 30;
				const inPack = pose({
					x: hero.pose.x,
					y: hero.pose.y + (TEAR_Y - CARD_H / 2 - 0.05) * hero.pose.s,
					s: hero.pose.s * 0.98,
				});
				const risen = pose({ ...inPack, y: inPack.y + CARD_H * 0.62 * hero.pose.s });
				card.jump(mixPose(mixPose(inPack, risen, up), pose({ ...cardHome, z: 0.5 }), out));
				card.spin.rotation.set(0, Math.PI + sway.y * 0.4 * out, 0);
				const mouthY = home.y + TEAR_Y * home.s;
				this.shaft.mesh.position.set(home.x, mouthY - out * VIEW_H * 1.3, 0.6);
				this.shaft.set((1 - out) * 0.9, PACK_W * home.s * 1.5, VIEW_H * 0.8, tierColor);
				this.setGlow(
					card.pose.x,
					card.pose.y,
					tierColor,
					0.9 - out * 0.3,
					0.6 - out * 0.4,
					card.pose.s,
				);
				this.inner.intensity = 60 * (1 - out);
				if (Math.random() < 0.5 * (1 - out))
					this.sparks.burst([home.x, mouthY, 0.5], tierColor, 2, 5, {
						cone: 0.2,
						gravity: 4,
						width: PACK_W * home.s * 0.8,
					});
				if (this.t >= SECONDS.rising) {
					hero.group.visible = false;
					this.shaft.set(0, 1, 1, WHITE);
					this.setPhase('tease');
				}
				break;
			}
			case 'tease': {
				if (!card) break;
				const rank = this.rank();
				const step = Math.min(rank, Math.floor(this.t / SECONDS.teaseBeat));
				const look = this.options.rarities[step];
				if (step > this.teaseStep) {
					this.teaseStep = step;
					if (step > 0 && look) {
						const color = new Color(look.color);
						this.sparks.burst(
							[cardHome.x, cardHome.y, 0.6],
							color,
							30 + step * 22,
							5 + step * 1.4,
							{
								gravity: 1.5,
							},
						);
						this.rings.emit(
							cardHome.x,
							cardHome.y,
							0.1,
							color,
							CARD_H * cardHome.s * (1.7 + step * 0.3),
						);
						this.flash = Math.max(this.flash, 0.12 + step * 0.07);
						this.shake = Math.max(this.shake, 0.25 + step * 0.12);
						this.options.onEvent?.({ type: 'teased', step, rarity: look.id });
					}
				}
				const beat = (this.t % SECONDS.teaseBeat) / SECONDS.teaseBeat;
				this.tease(step, 1 - beat);
				card.target = pose({ ...cardHome, z: 0.5 });
				card.offset.x += Math.sin(this.clock * 70) * (step > 0 ? (1 - beat) * 0.02 * step : 0);
				card.offset.y += breathe * 0.5;
				card.offset.s += step > 0 ? (1 - beat) ** 2 * 0.05 * cardHome.s : 0;
				card.spin.rotation.set(sway.x * 0.5, Math.PI + sway.y * 0.5, 0);
				if (this.t >= SECONDS.teaseBeat * (rank + 1)) this.setPhase('ready');
				break;
			}
			case 'ready': {
				if (!card) break;
				this.tease(this.rank(), 0.35 + Math.sin(this.clock * 4.5) * 0.25);
				card.target = pose({ ...cardHome, z: 0.5 });
				card.offset.y += breathe * 0.5;
				card.offset.rz += Math.sin(this.clock * 2.2) * 0.012;
				card.spin.rotation.set(sway.x * 0.5, Math.PI + sway.y * 0.5, 0);
				if (this.auto && this.t > 0.3) this.setPhase('flipping');
				break;
			}
			case 'flipping': {
				if (!card) break;
				const k = this.t / SECONDS.flipping;
				const e = overshoot(k);
				const arc = Math.sin(clamp01(k) * Math.PI);
				card.spin.rotation.set(
					sway.x * 0.3 - arc * 0.25,
					(Math.PI + Math.PI * 2 * (this.flipTurns - 1)) * (1 - e),
					0,
				);
				card.target = pose({ ...cardHome, z: 0.5 });
				card.offset.z += arc * 2.4;
				this.tease(this.rank(), 0.6);
				if (k >= 1) this.land();
				break;
			}
			case 'shown': {
				if (!card) break;
				const look = this.options.rarities[this.rank()];
				card.target = pose({ ...cardHome, z: 0.5 });
				card.offset.y += breathe * 0.4;
				card.spin.rotation.set(sway.x * 0.9, sway.y * 0.9, 0);
				this.setGlow(
					card.pose.x,
					card.pose.y,
					new Color(look?.color ?? '#ffffff'),
					0.7,
					0.18 + this.rank() * 0.12,
					card.pose.s * 1.05,
				);
				break;
			}
		}
	}

	private stepResult(): void {
		const card = this.card;
		if (!card || card.leaving >= 0) return;
		const look = this.options.rarities[this.rank()];
		card.target = this.slotPose('card', CARD_W, CARD_H, 0.84);
		card.offset.y += Math.sin(this.clock * 1.4) * 0.05 * card.pose.s;
		card.spin.rotation.set(this.tilt.x * 0.9, this.tilt.y * 0.9, 0);
		this.setGlow(
			card.pose.x,
			card.pose.y,
			new Color(look?.color ?? '#ffffff'),
			0.5,
			0.06 + this.rank() * 0.07,
			card.pose.s * 1.05,
		);
		this.bonus.forEach((item, i) => {
			if (item.delay > 0) {
				item.jump(pose({ ...card.pose, z: -0.6, s: 0.05 }));
				return;
			}
			item.target = this.slotPose(`bonus:${item.id}`, PACK_W, PACK_H, 0.84);
			item.offset.y += Math.sin(this.clock * 1.5 + i * 1.9) * 0.05 * item.pose.s;
			item.offset.ry += this.tilt.y * 0.5 + Math.sin(this.clock * 0.9 + i * 2.3) * 0.12;
			item.offset.rx += this.tilt.x * 0.4;
		});
	}

	private arm(): void {
		if (!this.hero) return;
		this.hero.group.add(this.guide, this.cut.group);
		this.cut.group.visible = false;
		this.cutFrom = this.cutTo = 0;
		this.setPhase('armed');
	}

	private tear(): void {
		const hero = this.hero;
		if (!hero) return;
		hero.group.remove(this.guide, this.cut.group);
		const mouth: [number, number, number] = [hero.pose.x, hero.pose.y + TEAR_Y * hero.pose.s, 0.6];
		const side = this.sliceAnchor > 0.5 ? -1 : 1;
		this.stripVel = [side * 3.4, 7.5, 2.2];
		const hot = hero.color.clone().lerp(WHITE, 0.35);
		this.sparks.burst(mouth, hot, 170, 15, {
			cone: 0.3,
			gravity: 9,
			life: 1.1,
			width: PACK_W * hero.pose.s * 0.9,
		});
		this.sparks.burst(mouth, WHITE, 60, 6, { cone: 0.55, gravity: 5, width: PACK_W * hero.pose.s });
		this.rings.emit(mouth[0], mouth[1], 0.3, hot, PACK_W * hero.pose.s * 3.2, 0.55);
		this.flash = 1;
		this.shake = 1;
		this.inner.color.copy(hero.color);
		this.options.onEvent?.({ type: 'sliced' });
		this.setPhase('tearing');
	}

	private tease(step: number, pulse: number): void {
		const card = this.card;
		const look = this.options.rarities[step];
		if (!card || !look) return;
		const color = new Color(look.color);
		const lit = step > 0 ? look.glow : 0;
		card.back.emissive.copy(WHITE).lerp(color, Math.min(1, lit * 1.4));
		card.back.emissiveIntensity = 0.3 + lit * (0.25 + pulse * 0.7);
		this.inner.color.copy(color);
		this.inner.position.set(card.pose.x, card.pose.y, -1.2);
		this.inner.intensity = step * 6 + pulse * 8 * lit;
		this.setGlow(
			card.pose.x,
			card.pose.y,
			step === 0 ? WHITE : color,
			0.35 + lit * (0.35 + pulse * 0.3),
			lit * (0.2 + pulse * 0.25),
			card.pose.s * (1 + step * 0.06),
		);
	}

	private land(): void {
		const card = this.card;
		if (!card) return;
		const rank = this.rank();
		const color = new Color(this.options.rarities[rank]?.color ?? '#ffffff');
		const at: [number, number, number] = [card.pose.x, card.pose.y, 0.8];
		this.sparks.burst(at, color, 70 + rank * 60, 7 + rank * 2, {
			gravity: 2,
			life: 1 + rank * 0.15,
		});
		this.sparks.burst(at, WHITE, 30 + rank * 15, 4, { gravity: 1 });
		this.rings.emit(at[0], at[1], 0.1, color, CARD_H * card.pose.s * (2 + rank * 0.5));
		if (rank >= 2)
			this.rings.emit(at[0], at[1], 0.1, WHITE, CARD_H * card.pose.s * (3 + rank * 0.5), 1);
		card.back.emissive.copy(WHITE);
		card.back.emissiveIntensity = 0.3;
		this.inner.intensity = 0;
		this.flash = Math.max(this.flash, 0.35 + rank * 0.14);
		this.shake = Math.max(this.shake, 0.3 + rank * 0.16);
		this.setPhase('shown');
		this.options.onEvent?.({ type: 'revealed' });
		this.finishPlay();
	}

	private finishPlay(): void {
		this.resolvePlay?.();
		this.resolvePlay = undefined;
	}

	/** The pack that was opened leaves the stage: a tier pack goes back to the shelf whole. */
	private dropHero(): void {
		const hero = this.hero;
		if (!hero) return;
		hero.group.remove(this.guide, this.cut.group);
		this.shaft.set(0, 1, 1, WHITE);
		this.inner.intensity = 0;
		this.stripVel = undefined;
		if (this.heroFromShelf) {
			hero.mend();
			hero.jump(pose({ ...hero.pose, y: -VIEW_H * 1.1 }));
		} else if (this.phase === 'enter' || this.phase === 'armed' || this.phase === 'unmask') {
			hero.target = pose({ ...hero.pose, y: -VIEW_H });
			this.leaving.push(hero);
		} else hero.dispose();
		this.hero = undefined;
	}

	private dismissResult(): void {
		const card = this.card;
		if (card && card.leaving < 0) {
			const halfWidth = (this.width / 2) * this.unitsPerPx();
			card.leaving = 0;
			card.rate = 9;
			card.target = pose({ x: halfWidth * 0.9, y: VIEW_H * 0.6, s: 0.1, rz: -0.6 });
		}
		for (const item of this.bonus) {
			item.target = pose({ ...item.pose, y: -VIEW_H, s: item.pose.s * 0.7 });
			item.rate = 5;
			item.group.visible = item.delay <= 0;
			item.delay = 0;
			this.leaving.push(item);
		}
		this.bonus = [];
		this.rings.clear();
	}

	/* ───────────── quality ───────────── */

	/** 2: full; 1: one device pixel per CSS px; 0: no bloom either. */
	private setQuality(level: number): void {
		this.quality = level;
		this.renderer.setPixelRatio(level === 2 ? Math.min(window.devicePixelRatio || 1, 2) : 1);
		this.resize(this.width, this.height);
	}

	private watchQuality(dt: number): void {
		if (!this.autoQuality || this.quality === 0 || document.hidden) return;
		this.sampleFrames++;
		if (this.sampleFrames <= 20) return;
		this.sampleTime += dt;
		if (this.sampleFrames < 100) return;
		const average = this.sampleTime / 80;
		this.sampleFrames = this.sampleTime = 0;
		if (average > 1 / 38) this.setQuality(this.quality - 1);
	}

	/* ───────────── input ───────────── */

	/** The pointer on the pack's cut line: 0 at its left end, 1 at its right. */
	private along(event: PointerEvent): number {
		const hero = this.hero;
		if (!hero) return 0;
		const rect = this.canvas.getBoundingClientRect();
		const x = (event.clientX - rect.left - this.width / 2) * this.unitsPerPx();
		return clamp01((x - hero.pose.x) / (PACK_W * hero.pose.s) + 0.5);
	}

	private readonly onDown = (event: PointerEvent): void => {
		this.tilt.idle = 0;
		if (this.phase === 'armed' && !this.autoCut) {
			this.slicing = true;
			this.sliceAnchor = this.along(event);
			this.cutFrom = this.cutTo = this.sliceAnchor;
			return;
		}
		if (this.phase === 'ready') this.setPhase('flipping');
	};

	private readonly onMove = (event: PointerEvent): void => {
		const rect = this.canvas.getBoundingClientRect();
		this.tilt.idle = 0;
		this.tilt.ty = clamp01((event.clientX - rect.left) / rect.width) * 0.9 - 0.45;
		this.tilt.tx = clamp01((event.clientY - rect.top) / rect.height) * 0.56 - 0.28;
		if (!this.slicing || this.phase !== 'armed' || !this.hero) return;
		const u = this.along(event);
		this.cutFrom = Math.min(this.sliceAnchor, u);
		this.cutTo = Math.max(this.sliceAnchor, u);
		this.options.onEvent?.({ type: 'cut', progress: this.cutTo - this.cutFrom });
		const hero = this.hero;
		if (Math.random() < 0.7)
			this.sparks.burst(
				[hero.pose.x + (u - 0.5) * PACK_W * hero.pose.s, hero.pose.y + TEAR_Y * hero.pose.s, 0.6],
				hero.color.clone().lerp(WHITE, 0.5),
				3,
				3.5,
				{ cone: 0.6, gravity: 6, life: 0.5 },
			);
	};

	private readonly onUp = (): void => {
		if (!this.slicing) return;
		this.slicing = false;
		if (this.phase === 'armed' && this.cutTo - this.cutFrom >= SLICE_KEEP) this.setPhase('cutting');
	};

	private readonly onOrientation = (event: DeviceOrientationEvent): void => {
		if (event.beta === null || event.gamma === null) return;
		this.tilt.idle = 0;
		this.tilt.ty = Math.max(-0.45, Math.min(0.45, event.gamma / 60));
		this.tilt.tx = Math.max(-0.28, Math.min(0.28, (event.beta - 50) / 80));
	};
}

export const mountPackStage3d = (host: HTMLElement, options: PackStageOptions): PackStage3d =>
	new PackStage3d(host, options);
