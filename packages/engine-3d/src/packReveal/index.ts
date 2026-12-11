/**
 * The 3D pack reveal plugin (docs/design/pack-rip.md §3D): the same moment as the Pixi pack reveal
 * (`pixi-svelte/packReveal`) — the pack, the slice, the tear, the tease and the flip — drawn by
 * three.js with real lighting, physical foil and bloom. A plugin, not part of a runtime: only a host
 * that imports `engine-3d/packReveal` (dynamically) gets it, so no slot runtime carries three.js.
 */
import {
	ACESFilmicToneMapping,
	CanvasTexture,
	Color,
	DirectionalLight,
	DoubleSide,
	Group,
	Points,
	PointsMaterial,
	BufferGeometry,
	Mesh,
	MeshBasicMaterial,
	MeshPhysicalMaterial,
	MeshStandardMaterial,
	PerspectiveCamera,
	Plane,
	PlaneGeometry,
	PMREMGenerator,
	PointLight,
	Raycaster,
	Scene,
	SRGBColorSpace,
	Texture,
	Vector2,
	Vector3,
	WebGLRenderer,
	AdditiveBlending,
	Float32BufferAttribute,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

import { Burst, Sparks, softDot } from './fx';
import { cardGeometry, pillowPart, tearOffset } from './geometry';

export type Foil3d = 'none' | 'holo' | 'glitter' | 'metal';

export type Rarity3d = { id: string; color: string; foil: Foil3d; glow: number };

export type Picture3d = HTMLCanvasElement | HTMLImageElement;

export type Reveal3dRequest = {
	packArt: Picture3d;
	cardBack: Picture3d;
	face: Picture3d;
	/** An id of `rarities`; an unknown one is the lowest. */
	rarity: string;
	/** `#rrggbb`: the light inside the pack. */
	color: string;
	/** Pack and card size in px (only their proportions matter). */
	packSize: [number, number];
	cardSize: [number, number];
};

export type Reveal3dPhase =
	'idle' | 'enter' | 'armed' | 'tearing' | 'rising' | 'tease' | 'ready' | 'flipping' | 'shown';

export type Reveal3dEvent =
	| { type: 'phase'; phase: Reveal3dPhase }
	| { type: 'sliced' }
	| { type: 'teased'; step: number; rarity: string }
	| { type: 'revealed' };

export type PackReveal3dOptions = {
	/** Lowest to highest: the tease climbs it up to the card's rarity. */
	rarities: Rarity3d[];
	/** The backdrop's colour, `#rrggbb`. */
	background?: string;
};

const SECONDS = {
	enter: 0.7,
	autoSlice: 0.45,
	tearing: 0.75,
	rising: 0.95,
	teaseBeat: 0.6,
	flipping: 0.85,
};
const PACK_H = 4.3;
const CARD_H = 3.7;
const SLICE_DONE = 0.82;
const BLOOM = 0.35;
const SLICE_KEEP = 0.45;

const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
const easeInOut = (t: number) => {
	const x = Math.min(1, Math.max(0, t));
	return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};
const back = (t: number) => {
	const x = Math.min(1, Math.max(0, t));
	const c = 1.70158;
	return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
};

const texture = (pic: Picture3d): Texture => {
	const t = pic instanceof HTMLCanvasElement ? new CanvasTexture(pic) : new Texture(pic);
	t.colorSpace = SRGBColorSpace;
	t.anisotropy = 8;
	t.needsUpdate = true;
	return t;
};

const backdrop = (color: string): Texture => {
	const c = document.createElement('canvas');
	c.width = c.height = 512;
	const g = c.getContext('2d')!;
	const r = g.createRadialGradient(256, 230, 10, 256, 256, 380);
	r.addColorStop(0, color);
	r.addColorStop(1, '#05060b');
	g.fillStyle = r;
	g.fillRect(0, 0, 512, 512);
	const t = new CanvasTexture(c);
	t.colorSpace = SRGBColorSpace;
	return t;
};

const mix = (hex: string, k: number): string => {
	const c = new Color(hex).multiplyScalar(k);
	return `#${c.getHexString()}`;
};

export class PackReveal3d {
	readonly canvas: HTMLCanvasElement;
	speed = 1;
	auto = false;

	private readonly renderer: WebGLRenderer;
	private readonly scene = new Scene();
	private readonly camera = new PerspectiveCamera(32, 1, 0.1, 100);
	private readonly composer: EffectComposer;
	private readonly bloom: UnrealBloomPass;
	private readonly options: PackReveal3dOptions;
	private readonly sparks = new Sparks();
	private readonly burst = new Burst(new Color('#ffffff'));
	private readonly inner = new PointLight('#ffffff', 0, 9, 1.6);
	private readonly root = new Group();
	private readonly raycaster = new Raycaster();
	private readonly pointer = new Vector2();
	private readonly tilt = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, idle: 0 };
	private pack:
		| {
				group: Group;
				body: Group;
				strip: Group;
				guide: Points;
				cut: Mesh;
				w: number;
				h: number;
				tearY: number;
		  }
		| undefined;
	private card:
		| { group: Group; spin: Group; backMat: MeshPhysicalMaterial; frontMat: MeshPhysicalMaterial }
		| undefined;
	private request: Reveal3dRequest | undefined;
	private onEvent: ((event: Reveal3dEvent) => void) | undefined;
	private resolvePlay: (() => void) | undefined;
	private phase: Reveal3dPhase = 'idle';
	private t = 0;
	private clock = 0;
	private frame = 0;
	private last = 0;
	private slicing = false;
	private cutFrom = 0;
	private cutTo = 0;
	private autoCut = false;
	private teaseStep = -1;
	private flipTurns = 1;
	private readonly tierColor = new Color();

	constructor(host: HTMLElement, options: PackReveal3dOptions) {
		this.options = options;
		this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
		this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		this.renderer.toneMapping = ACESFilmicToneMapping;
		this.renderer.toneMappingExposure = 0.92;
		this.renderer.outputColorSpace = SRGBColorSpace;
		this.canvas = this.renderer.domElement;
		this.canvas.style.cssText =
			'position:absolute;inset:0;width:100%;height:100%;touch-action:none';
		host.append(this.canvas);

		const pmrem = new PMREMGenerator(this.renderer);
		this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.3).texture;
		this.scene.environmentIntensity = 0.55;
		this.scene.background = backdrop(options.background ?? '#1a1f33');
		const key = new DirectionalLight('#ffffff', 0.85);
		key.position.set(-3, 4, 6);
		const rim = new DirectionalLight('#9fb8ff', 1.1);
		rim.position.set(4, -2, -3);
		this.scene.add(key, rim, this.root);
		this.root.add(this.burst.glow, this.burst.rays, this.inner, this.sparks.points);
		this.burst.glow.renderOrder = this.burst.rays.renderOrder = -1;

		this.camera.position.set(0, 0, 10);
		this.composer = new EffectComposer(this.renderer);
		this.composer.addPass(new RenderPass(this.scene, this.camera));
		this.bloom = new UnrealBloomPass(new Vector2(256, 256), BLOOM, 0.5, 0.97);
		this.composer.addPass(this.bloom);
		this.composer.addPass(new OutputPass());

		this.canvas.addEventListener('pointerdown', this.onDown);
		this.canvas.addEventListener('pointermove', this.onMove);
		window.addEventListener('pointerup', this.onUp);
		this.resize(host.clientWidth || 800, host.clientHeight || 600);
		this.last = performance.now();
		this.frame = requestAnimationFrame(this.loop);
	}

	/** Play one pack; resolves when its card has landed face up. */
	play(request: Reveal3dRequest, onEvent?: (event: Reveal3dEvent) => void): Promise<void> {
		this.clear();
		this.request = request;
		this.onEvent = onEvent;
		this.tierColor.set(request.color);
		this.scene.background = backdrop(mix(request.color, 0.32));
		this.burst.setColor(this.tierColor);
		this.inner.color.copy(this.tierColor);
		this.buildPack(request);
		this.buildCard(request);
		const rank = this.rank();
		this.flipTurns = rank >= 3 ? 2 : 1;
		this.setPhase('enter');
		return new Promise((resolve) => (this.resolvePlay = resolve));
	}

	/** Jump to the face-up card. */
	skip(): void {
		if (this.phase === 'idle' || this.phase === 'shown' || !this.card || !this.pack) return;
		this.pack.group.visible = false;
		this.card.group.visible = true;
		this.card.group.position.set(0, 0, 0);
		this.card.group.scale.setScalar(1);
		this.teaseStep = this.rank();
		this.applyTease(this.rank(), 1);
		this.card.spin.rotation.y = 0;
		this.land();
	}

	resize(width: number, height: number): void {
		this.renderer.setSize(width, height, false);
		this.composer.setSize(width, height);
		this.camera.aspect = width / Math.max(1, height);
		const visible = 2 * Math.tan((this.camera.fov * Math.PI) / 360);
		this.camera.position.z = Math.max(6.6 / visible, 5 / (visible * this.camera.aspect));
		this.camera.updateProjectionMatrix();
	}

	destroy(): void {
		cancelAnimationFrame(this.frame);
		this.canvas.removeEventListener('pointerdown', this.onDown);
		this.canvas.removeEventListener('pointermove', this.onMove);
		window.removeEventListener('pointerup', this.onUp);
		this.clear();
		this.composer.dispose();
		this.renderer.dispose();
		this.canvas.remove();
	}

	private clear(): void {
		this.sparks.clear();
		this.burst.set(0);
		this.inner.intensity = 0;
		for (const part of [this.pack?.group, this.card?.group]) {
			if (!part) continue;
			this.root.remove(part);
			part.traverse((o) => {
				if (o instanceof Mesh || o instanceof Points) {
					o.geometry.dispose();
					const materials = (
						Array.isArray(o.material) ? o.material : [o.material]
					) as MeshStandardMaterial[];
					for (const m of materials) {
						m.map?.dispose();
						m.dispose();
					}
				}
			});
		}
		this.pack = undefined;
		this.card = undefined;
		this.teaseStep = -1;
		this.cutFrom = this.cutTo = 0;
		this.autoCut = this.slicing = false;
	}

	private rank(): number {
		const i = this.options.rarities.findIndex((r) => r.id === this.request?.rarity);
		return Math.max(0, i);
	}

	private buildPack(request: Reveal3dRequest): void {
		const h = PACK_H;
		const w = (h * request.packSize[0]) / request.packSize[1];
		const tearY = h / 2 - h * 0.13;
		const art = texture(request.packArt);
		const foil = () =>
			new MeshPhysicalMaterial({
				map: art,
				emissiveMap: art,
				emissive: new Color('#ffffff'),
				emissiveIntensity: 0.3,
				metalness: 0.5,
				roughness: 0.32,
				clearcoat: 0.25,
				clearcoatRoughness: 0.45,
				iridescence: 0.25,
				envMapIntensity: 0.3,
				iridescenceIOR: 1.5,
				iridescenceThicknessMinimum: 180,
				iridescenceThicknessMaximum: 620,
			});
		const backing = new MeshPhysicalMaterial({
			color: mix(request.color, 0.35),
			metalness: 0.8,
			roughness: 0.35,
		});
		const part = (y0: number, y1: number) => {
			const g = new Group();
			g.add(new Mesh(pillowPart(w, h, y0, y1, tearY, 1, 1.3), foil()));
			g.add(new Mesh(pillowPart(w, h, y0, y1, tearY, -1, 2.1), backing.clone()));
			return g;
		};
		const body = part(-h / 2, tearY);
		const strip = part(tearY, h / 2);
		const group = new Group();
		group.add(body, strip);

		const points: number[] = [];
		for (let i = 1; i < 30; i++) {
			const x = -w / 2 + (i / 30) * w;
			points.push(x, tearY + tearOffset(x, w, h), w * 0.09);
		}
		const dotGeo = new BufferGeometry();
		dotGeo.setAttribute('position', new Float32BufferAttribute(points, 3));
		const guide = new Points(
			dotGeo,
			new PointsMaterial({
				color: '#ffffff',
				size: 0.075,
				map: softDot(),
				transparent: true,
				depthWrite: false,
			}),
		);
		const cut = new Mesh(
			new PlaneGeometry(1, 0.09),
			new MeshBasicMaterial({
				color: this.tierColor.clone().lerp(new Color('#ffffff'), 0.5),
				blending: AdditiveBlending,
				transparent: true,
				depthWrite: false,
			}),
		);
		cut.position.set(0, tearY, w * 0.1);
		cut.scale.x = 0.0001;
		group.add(guide, cut);
		this.root.add(group);
		this.pack = { group, body, strip, guide, cut, w, h, tearY };
	}

	private buildCard(request: Reveal3dRequest): void {
		const h = CARD_H;
		const w = (h * request.cardSize[0]) / request.cardSize[1];
		const geo = cardGeometry(w, h, w * 0.05, w * 0.018);
		const look = this.options.rarities[this.rank()];
		const foil = look?.foil ?? 'none';
		const faceMap = texture(request.face);
		const frontMat = new MeshPhysicalMaterial({
			map: faceMap,
			emissiveMap: faceMap,
			roughness: foil === 'metal' ? 0.25 : 0.42,
			metalness: foil === 'metal' ? 0.45 : 0.05,
			clearcoat: 0.6,
			clearcoatRoughness: foil === 'glitter' ? 0.35 : 0.12,
			iridescence: foil === 'holo' ? 0.9 : foil === 'glitter' ? 0.4 : 0,
			iridescenceIOR: 1.75,
			iridescenceThicknessMinimum: 120,
			iridescenceThicknessMaximum: 900,
			emissive: new Color('#ffffff'),
			emissiveIntensity: 0.5,
			envMapIntensity: foil === 'none' ? 0.45 : 0.8,
		});
		const backMat = new MeshPhysicalMaterial({
			map: texture(request.cardBack),
			roughness: 0.4,
			metalness: 0.2,
			clearcoat: 0.8,
			emissive: new Color('#000000'),
		});
		const rimMat = [
			new MeshBasicMaterial({ visible: false }),
			new MeshStandardMaterial({ color: '#e9e4d6', roughness: 0.7, side: DoubleSide }),
		];
		const spin = new Group();
		spin.add(new Mesh(geo.front, frontMat), new Mesh(geo.back, backMat), new Mesh(geo.rim, rimMat));
		spin.rotation.y = Math.PI;
		const group = new Group();
		group.add(spin);
		group.visible = false;
		this.root.add(group);
		this.card = { group, spin, backMat, frontMat };
	}

	private setPhase(phase: Reveal3dPhase): void {
		this.phase = phase;
		this.t = 0;
		this.onEvent?.({ type: 'phase', phase });
	}

	private readonly loop = (now: number): void => {
		const dt = Math.min(1 / 15, (now - this.last) / 1000) * this.speed;
		this.last = now;
		this.step(dt);
		this.composer.render();
		this.frame = requestAnimationFrame(this.loop);
	};

	private step(dt: number): void {
		this.t += dt;
		this.clock += dt;
		this.stepTilt(dt);
		this.sparks.step(dt);
		this.burst.step(dt);
		const pack = this.pack;
		const card = this.card;
		if (!pack || !card) return;
		const sway = { x: this.tilt.x, y: this.tilt.y };
		const breathe = Math.sin(this.clock * 1.6) * 0.04;
		switch (this.phase) {
			case 'enter': {
				const k = back(this.t / SECONDS.enter);
				pack.group.position.set(0, (1 - k) * 6, 0);
				pack.group.rotation.set(sway.x, sway.y + (1 - k) * 1.4, (1 - k) * 0.3);
				pack.group.scale.setScalar(0.7 + 0.3 * k);
				if (this.t >= SECONDS.enter) this.setPhase('armed');
				break;
			}
			case 'armed': {
				pack.group.position.set(0, breathe, 0);
				pack.group.rotation.set(sway.x * 0.6, sway.y * 0.6, 0);
				(pack.guide.material as PointsMaterial).opacity = 0.55 + Math.sin(this.clock * 5) * 0.35;
				if (this.auto && !this.autoCut && this.t > 0.5) this.autoCut = true;
				if (this.autoCut) {
					this.cutFrom = 0;
					this.cutTo = Math.min(1, this.t / SECONDS.autoSlice);
				} else if (!this.slicing && this.cutTo - this.cutFrom > 0) {
					const shrink = dt * 2.5;
					this.cutTo = Math.max(this.cutFrom, this.cutTo - shrink);
				}
				this.drawCut();
				if (this.cutTo - this.cutFrom >= SLICE_DONE) this.tear();
				break;
			}
			case 'tearing': {
				const k = ease(this.t / SECONDS.tearing);
				pack.strip.position.set(k * 3.2, k * 2.4, k * 1.5);
				pack.strip.rotation.set(-k * 1.2, k * 0.9, -k * 0.8);
				pack.strip.traverse((o) => {
					if (o instanceof Mesh) {
						const m = o.material as MeshPhysicalMaterial;
						m.transparent = true;
						m.opacity = 1 - k;
					}
				});
				pack.cut.visible = pack.guide.visible = false;
				pack.group.position.y = breathe - Math.sin(k * Math.PI) * 0.12;
				this.burst.set(Math.sin(k * Math.PI * 0.5) * 1.1, 0.7);
				this.burst.glow.position.set(0, pack.tearY, 0.1);
				this.burst.rays.position.copy(this.burst.glow.position);
				this.inner.position.set(0, pack.tearY - 0.3, 0.5);
				this.inner.intensity = k * 40;
				if (this.t >= SECONDS.tearing) {
					card.group.visible = true;
					this.setPhase('rising');
				}
				break;
			}
			case 'rising': {
				const k = easeInOut(this.t / SECONDS.rising);
				const startY = pack.tearY - CARD_H / 2 - 0.1;
				card.group.position.set(0, startY + (0 - startY) * k + k * 0.0, -0.05 + k * 0.6);
				card.group.scale.setScalar(0.92 + 0.08 * k);
				card.spin.rotation.set(0, Math.PI + sway.y * 0.4, 0);
				pack.group.position.y = breathe - k * 7;
				pack.group.rotation.x = -k * 0.5;
				this.burst.set(1.1 - k * 0.5, 0.8 + k * 0.4);
				this.burst.glow.position.set(0, card.group.position.y, -0.3);
				this.burst.rays.position.copy(this.burst.glow.position);
				this.inner.intensity = 40 * (1 - k * 0.6);
				this.inner.position.set(0, card.group.position.y, 1.2);
				if (this.t >= SECONDS.rising) {
					pack.group.visible = false;
					this.setPhase('tease');
				}
				break;
			}
			case 'tease': {
				const rank = this.rank();
				const step = Math.min(rank, Math.floor(this.t / SECONDS.teaseBeat));
				if (step > this.teaseStep) {
					this.teaseStep = step;
					const look = this.options.rarities[step];
					if (step > 0 && look) {
						this.sparks.burst(0, 0, 0.1, new Color(look.color), 20 + step * 15, 3.5 + step, 0.25);
						this.onEvent?.({ type: 'teased', step, rarity: look.id });
					}
				}
				const beat = (this.t % SECONDS.teaseBeat) / SECONDS.teaseBeat;
				this.applyTease(step, 1 - beat);
				const shake = step > 0 ? (1 - beat) * 0.03 * step : 0;
				card.group.position.set(Math.sin(this.clock * 70) * shake, breathe * 0.5, 0.55);
				card.spin.rotation.set(sway.x * 0.5, Math.PI + sway.y * 0.5, 0);
				this.burst.set(0.5 + step * 0.12 + (1 - beat) * 0.2, 1 + step * 0.1);
				if (this.t >= SECONDS.teaseBeat * (rank + 1)) this.setPhase('ready');
				break;
			}
			case 'ready': {
				this.applyTease(this.rank(), 0.3 + Math.sin(this.clock * 4) * 0.2);
				card.group.position.set(0, breathe * 0.5, 0.55);
				card.spin.rotation.set(sway.x * 0.5, Math.PI + sway.y * 0.5, 0);
				if (this.auto && this.t > 0.35) this.setPhase('flipping');
				break;
			}
			case 'flipping': {
				const k = this.t / SECONDS.flipping;
				const e = back(k);
				card.spin.rotation.set(
					sway.x * 0.3,
					Math.PI * (1 - e) - Math.PI * 2 * (this.flipTurns - 1) * (1 - e),
					0,
				);
				card.group.position.set(0, 0, 0.55 + Math.sin(Math.min(1, k) * Math.PI) * 1.6);
				this.burst.set(0.45 + Math.sin(Math.min(1, k) * Math.PI) * 0.25, 1.2);
				if (k >= 1) this.land();
				break;
			}
			case 'shown': {
				card.group.position.set(0, breathe * 0.4, 0.55);
				card.spin.rotation.set(sway.x, sway.y, 0);
				const fade = Math.max(0.35, 1 - this.t * 0.8);
				this.burst.set(fade * (0.45 + this.rank() * 0.08), 1.3);
				this.bloom.strength = BLOOM + Math.max(0, 0.6 - this.t) * 0.3;
				break;
			}
		}
	}

	private applyTease(step: number, pulse: number): void {
		if (!this.card) return;
		const look = this.options.rarities[step];
		if (!look) return;
		const color = new Color(look.color);
		this.card.backMat.emissive.copy(color);
		this.card.backMat.emissiveIntensity = step === 0 ? 0.05 : look.glow * (0.15 + pulse * 0.35);
		this.burst.setColor(step === 0 ? this.tierColor : color);
		this.inner.color.copy(color);
		this.inner.position.set(0, 0, -0.8);
		this.inner.intensity = step * 2 + pulse * 3;
	}

	private land(): void {
		if (!this.card) return;
		const rank = this.rank();
		const look = this.options.rarities[rank];
		const color = new Color(look?.color ?? '#ffffff');
		this.sparks.burst(0, 0, 0.1, color, 40 + rank * 40, 4.5 + rank * 1.2, 0.25);
		this.card.backMat.emissiveIntensity = 0;
		this.inner.intensity = 0;
		this.bloom.strength = BLOOM + 0.2;
		this.setPhase('shown');
		this.onEvent?.({ type: 'revealed' });
		this.resolvePlay?.();
		this.resolvePlay = undefined;
	}

	private tear(): void {
		this.cutFrom = 0;
		this.cutTo = 1;
		this.drawCut();
		if (this.pack) this.sparks.burst(0, this.pack.tearY, 0.4, this.tierColor, 90, 4.5, 0.6);
		this.onEvent?.({ type: 'sliced' });
		this.setPhase('tearing');
	}

	private drawCut(): void {
		if (!this.pack) return;
		const span = Math.max(0.0001, this.cutTo - this.cutFrom);
		this.pack.cut.scale.x = span * this.pack.w;
		this.pack.cut.position.x = -this.pack.w / 2 + (this.cutFrom + span / 2) * this.pack.w;
	}

	private stepTilt(dt: number): void {
		const s = this.tilt;
		s.idle += dt;
		const tx = s.idle > 1.5 ? Math.sin(this.clock * 0.8) * 0.12 : s.tx;
		const ty = s.idle > 1.5 ? Math.sin(this.clock * 0.6) * 0.18 : s.ty;
		s.vx += ((tx - s.x) * 60 - s.vx * 11) * dt;
		s.vy += ((ty - s.y) * 60 - s.vy * 11) * dt;
		s.x += s.vx * dt;
		s.y += s.vy * dt;
	}

	/** The pointer on the pack's front plane, in pack units (x across, from 0 at the left). */
	private onPack(event: PointerEvent): { u: number; y: number } | undefined {
		if (!this.pack) return undefined;
		const rect = this.canvas.getBoundingClientRect();
		this.pointer.set(
			((event.clientX - rect.left) / rect.width) * 2 - 1,
			-((event.clientY - rect.top) / rect.height) * 2 + 1,
		);
		this.raycaster.setFromCamera(this.pointer, this.camera);
		const hit = new Vector3();
		if (
			!this.raycaster.ray.intersectPlane(new Plane(new Vector3(0, 0, 1), -this.pack.w * 0.09), hit)
		)
			return undefined;
		return { u: (hit.x + this.pack.w / 2) / this.pack.w, y: hit.y - this.pack.group.position.y };
	}

	private sliceAnchor = 0;

	private readonly onDown = (event: PointerEvent): void => {
		this.tilt.idle = 0;
		if (this.phase === 'armed' && !this.autoCut) {
			const at = this.onPack(event);
			if (at && this.pack && Math.abs(at.y - this.pack.tearY) < 0.7) {
				this.slicing = true;
				this.sliceAnchor = Math.min(1, Math.max(0, at.u));
				this.cutFrom = this.cutTo = this.sliceAnchor;
			}
			return;
		}
		if (this.phase === 'ready') this.setPhase('flipping');
	};

	private readonly onMove = (event: PointerEvent): void => {
		const rect = this.canvas.getBoundingClientRect();
		this.tilt.idle = 0;
		this.tilt.ty = (((event.clientX - rect.left) / rect.width) * 2 - 1) * 0.45;
		this.tilt.tx = (((event.clientY - rect.top) / rect.height) * 2 - 1) * 0.3;
		if (!this.slicing) return;
		const at = this.onPack(event);
		if (!at) return;
		const u = Math.min(1, Math.max(0, at.u));
		this.cutFrom = Math.min(this.sliceAnchor, u);
		this.cutTo = Math.max(this.sliceAnchor, u);
		if (this.pack && Math.random() < 0.6)
			this.sparks.burst(
				-this.pack.w / 2 + u * this.pack.w,
				this.pack.tearY,
				0.5,
				this.tierColor,
				3,
				1.6,
				0.5,
			);
	};

	private readonly onUp = (): void => {
		if (!this.slicing) return;
		this.slicing = false;
		if (this.cutTo - this.cutFrom >= SLICE_KEEP && this.phase === 'armed') this.tear();
	};
}

export const mountPackReveal3d = (host: HTMLElement, options: PackReveal3dOptions): PackReveal3d =>
	new PackReveal3d(host, options);
