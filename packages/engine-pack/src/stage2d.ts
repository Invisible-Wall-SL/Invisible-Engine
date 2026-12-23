import {
	packCardBeats,
	type PackAnchor,
	type PackEasing,
	type ResolvedPackReveal,
} from 'game-config/src/packGame';
import { Application, Container, Sprite, Texture } from 'pixi.js';
import { CardMesh, LightBurst, PackMesh, type FoilStyle } from 'pixi-svelte/packReveal';
import { Sparks, defaultSparkTexture } from 'pixi-svelte/packReveal/sparks';

import { SLICE_DONE, STAGE_SECONDS } from './timeline';
import type {
	PackStage,
	RipRequest,
	StageOptions,
	StageCard,
	StagePack,
	StagePhase,
	StageRect,
	StageSlot,
	StageSource,
} from './stage';

/**
 * The shaded 2D stage: every pack and card on the page is one of the Pixi pack reveal's meshes
 * (`pixi-svelte/packReveal`), bent, turned and lit as foil, in ONE transparent canvas behind the
 * page. The page names rectangles (`setSlot`) and the stage fits its packs and cards into them.
 */

const PACK_W = 300;
const PACK_H = 528;
const CARD_W = 255;
const CARD_H = 361;
const CARD_IN_PACK = 0.86;
const SLICE_KEEP = 0.4;
/** How long a card that rises spends leaving the pack; the rest of its beat it settles. */
const RISE_SHARE = 0.6 / 1.15;
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const easeInOut = (t: number) => {
	const x = clamp01(t);
	return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};
/** Goes a little past the end and comes back. */
const backOut = (t: number) => {
	const x = clamp01(t) - 1;
	return 1 + 2.4 * x * x * x + 1.4 * x * x;
};
const EASE: Record<PackEasing, (t: number) => number> = {
	linear: clamp01,
	in: (t) => clamp01(t) ** 3,
	out: easeOut,
	inOut: easeInOut,
	backOut,
};
const bell = (t: number) => Math.sin(clamp01(t) * Math.PI);
const hex = (color: string) => parseInt(color.replace('#', ''), 16);
const mixColor = (a: number, b: number, k: number) => {
	const ch = (shift: number) =>
		Math.round(lerp((a >> shift) & 255, (b >> shift) & 255, clamp01(k))) << shift;
	return ch(16) | ch(8) | ch(0);
};

/** Where something sits: centre in CSS px, scale, turn in radians, lift toward the eye, opacity. */
type Pose = {
	x: number;
	y: number;
	s: number;
	rx: number;
	ry: number;
	rz: number;
	lift: number;
	a: number;
};
const POSE_KEYS = ['x', 'y', 's', 'rx', 'ry', 'rz', 'lift', 'a'] as const;
const pose = (over: Partial<Pose> = {}): Pose => ({
	x: 0,
	y: 0,
	s: 1,
	rx: 0,
	ry: 0,
	rz: 0,
	lift: 0,
	a: 1,
	...over,
});
/** From one place to another: `arc` is how far it bows upward in card heights, `spin` whole turns. */
const flight = (
	from: Pose,
	to: Pose,
	t: number,
	{ easing, arc, spin }: { easing: PackEasing; arc: number; spin: number },
): Pose => {
	const e = EASE[easing](t);
	const out = pose();
	for (const key of POSE_KEYS) out[key] = lerp(from[key], to[key], e);
	out.s = Math.max(0.0001, out.s);
	out.y -= bell(t) * arc * CARD_H * Math.max(from.s, to.s);
	out.rz += (1 - e) * spin * Math.PI * 2;
	out.a = 1;
	return out;
};
const nothing = (): Pose => pose({ s: 0, a: 0 });

/** Something the stage places: it eases toward `target`, and `offset` is added on top each frame. */
class Placed {
	pose = pose();
	target = pose();
	offset = nothing();
	rate = 8;

	jump(to: Pose): void {
		this.pose = { ...to };
		this.target = { ...to };
	}

	follow(dt: number): void {
		const k = 1 - Math.exp(-dt * this.rate);
		for (const key of POSE_KEYS) this.pose[key] += (this.target[key] - this.pose[key]) * k;
	}

	protected now(): Pose {
		const out = pose();
		for (const key of POSE_KEYS) out[key] = this.pose[key] + this.offset[key];
		this.offset = nothing();
		return out;
	}
}

class PackItem extends Placed {
	mesh: PackMesh;
	id: string;
	color: number;
	/** Seconds until it shows (a won pack waits its turn to come out). */
	delay = 0;
	/** 0..1 while it turns from one wrapper into another; negative when it is not turning. */
	unmask = -1;
	unmaskTo: StagePack | undefined;

	constructor(
		private readonly layer: Container,
		pack: StagePack,
	) {
		super();
		this.id = pack.id;
		this.color = hex(pack.color);
		this.mesh = this.build(pack);
	}

	private build(pack: StagePack): PackMesh {
		const mesh = new PackMesh({
			art: Texture.from(pack.art),
			width: PACK_W,
			height: PACK_H,
			cutAt: 0.115,
		});
		mesh.setOpen(0, hex(pack.color));
		mesh.setSlice(0, 0, 0);
		this.layer.addChild(mesh);
		return mesh;
	}

	/** Change wrapper, keeping its place in the drawing order. */
	wear(pack: StagePack): void {
		const { zIndex, visible } = this.mesh;
		this.dispose();
		this.id = pack.id;
		this.color = hex(pack.color);
		this.mesh = this.build(pack);
		this.mesh.zIndex = zIndex;
		this.mesh.visible = visible;
	}

	/** Whole again: the strip back on, the cut closed. */
	mend(): void {
		this.mesh.tear = 0;
		this.mesh.setSlice(0, 0, 0);
		this.mesh.setOpen(0);
	}

	apply(time: number): void {
		const p = this.now();
		const { mesh } = this;
		mesh.position.set(p.x, p.y);
		mesh.scale.set(Math.max(0.0001, p.s));
		mesh.pose.rotX = p.rx;
		mesh.pose.rotY = p.ry;
		mesh.pose.rotZ = p.rz;
		mesh.pose.lift = p.lift;
		mesh.time = time;
		mesh.setFade(p.a);
		if (mesh.visible) mesh.update();
	}

	dispose(): void {
		this.mesh.removeFromParent();
		this.mesh.geometry.destroy();
		this.mesh.destroy();
	}
}

class CardItem extends Placed {
	readonly mesh: CardMesh;
	readonly id: string;
	/** The card's own turn about Y: π is back to the eye. */
	turn = Math.PI;
	leaving = -1;
	/** Where it was when the cards came back together, and how long it has been on its way. */
	from = pose();

	constructor(
		layer: Container,
		back: RipRequest['cardBack'],
		card: StageCard,
		/** Its step on the rarity ladder. */
		readonly rank: number,
	) {
		super();
		this.id = card.id;
		this.mesh = new CardMesh({
			front: Texture.from(card.face),
			back: Texture.from(back),
			width: CARD_W,
			height: CARD_H,
			radius: 12,
		});
		this.mesh.visible = false;
		layer.addChild(this.mesh);
	}

	apply(time: number): void {
		const p = this.now();
		const { mesh } = this;
		mesh.position.set(p.x, p.y);
		mesh.scale.set(Math.max(0.0001, p.s));
		mesh.pose.rotX = p.rx;
		mesh.pose.rotY = this.turn + p.ry;
		mesh.pose.rotZ = p.rz;
		mesh.pose.lift = p.lift;
		mesh.time = time;
		if (mesh.visible) mesh.update();
	}

	dispose(): void {
		this.mesh.removeFromParent();
		this.mesh.geometry.destroy();
		this.mesh.destroy();
	}
}

/** A soft round glow, white: the stage tints it to the pack's colour. */
const haloTexture = (): Texture => {
	const size = 256;
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = size;
	const g = canvas.getContext('2d')!;
	const fade = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
	fade.addColorStop(0, 'rgba(255,255,255,0.85)');
	fade.addColorStop(0.45, 'rgba(255,255,255,0.55)');
	fade.addColorStop(0.75, 'rgba(255,255,255,0.16)');
	fade.addColorStop(1, 'rgba(255,255,255,0)');
	g.fillStyle = fade;
	g.fillRect(0, 0, size, size);
	return Texture.from(canvas);
};

type Look = { id: string; tint: number; tintAmount: number; glow: number; foil: FoilStyle };

export class PackStage2d implements PackStage {
	speed = 1;
	auto = false;
	paused = false;

	private readonly canvas: HTMLCanvasElement;
	private readonly root = new Container();
	private readonly halo = new Sprite(haloTexture());
	private readonly glow = new LightBurst(1000);
	private readonly items = new Container();
	private readonly sparkLayer = new Container();
	private readonly sparks = new Sparks(this.sparkLayer);
	private readonly flashSprite = new Sprite(Texture.WHITE);
	private readonly spark = defaultSparkTexture();
	private looks: Look[] = [];
	reveal: ResolvedPackReveal;
	private readonly slots = new Map<string, StageRect>();
	private readonly tilt = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, idle: 9 };
	private readonly light = { strength: 0, reach: 0.5, size: 600, color: 0xffffff, halo: 0 };

	private width = 1;
	private height = 1;
	private mode: 'shelf' | 'rip' | 'result' = 'shelf';
	private phase: StagePhase = 'idle';
	private t = 0;
	private clock = 0;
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
	private request: RipRequest | undefined;
	private resolvePlay: (() => void) | undefined;
	/** The cards of the opening, in the order they are shown, and the one on stage. */
	private cards: CardItem[] = [];
	private at = 0;
	private readonly gone: CardItem[] = [];
	private bonus: PackItem[] = [];
	private readonly leaving: PackItem[] = [];
	private slicing = false;
	private finishing = false;
	private sliceAnchor = 0;
	private cutFrom = 0;
	private cutTo = 0;
	private autoCut = false;
	private teaseStep = -1;

	constructor(
		private readonly app: Application,
		host: HTMLElement,
		private readonly options: StageOptions,
	) {
		this.setRarities(options.rarities);
		this.reveal = options.reveal;
		this.canvas = app.canvas;
		this.canvas.style.cssText =
			'position:absolute;inset:0;width:100%;height:100%;touch-action:none;display:block';
		host.append(this.canvas);

		this.items.sortableChildren = true;
		this.flashSprite.blendMode = 'add';
		this.flashSprite.visible = false;
		this.halo.anchor.set(0.5);
		this.halo.blendMode = 'add';
		this.root.addChild(this.halo, this.glow, this.items, this.sparkLayer);
		app.stage.addChild(this.root, this.flashSprite);

		this.canvas.addEventListener('pointerdown', this.onDown);
		window.addEventListener('pointermove', this.onMove);
		window.addEventListener('pointerup', this.onUp);
		window.addEventListener('pointercancel', this.onUp);
		window.addEventListener('deviceorientation', this.onOrientation);
		this.resize(host.clientWidth || 800, host.clientHeight || 600);
		app.ticker.add(this.tick);
	}

	/* ───────────── host API ───────────── */

	setRarities(rarities: StageOptions['rarities']): void {
		this.looks = rarities.map((r, i) => ({
			id: r.id,
			tint: hex(r.color),
			tintAmount: i === 0 ? 0.25 : 0.75,
			glow: r.glow,
			foil: r.foil,
		}));
	}

	setSlot(name: StageSlot, rect: StageRect): void {
		this.slots.set(name, rect);
	}

	setShelf(packs: StagePack[], index = 0): void {
		for (const item of this.shelf) item.dispose();
		this.shelf = packs.map((pack) => new PackItem(this.items, pack));
		this.shelfPos = this.shelfTo = this.shelfNear = index;
		this.shelfVel = 0;
		this.layoutShelf(true);
	}

	reset(): void {
		this.finishPlay();
		this.sparks.trailAt(0, 0, false, this.spark, 0xffffff);
		this.sparks.clear();
		if (this.hero && !this.heroFromShelf) this.hero.dispose();
		else if (this.hero) {
			this.hero.mend();
			this.hero.unmask = -1;
		}
		this.hero = undefined;
		for (const item of [...this.cards, ...this.gone, ...this.bonus, ...this.leaving])
			item.dispose();
		this.cards = [];
		this.gone.length = this.leaving.length = 0;
		this.bonus = [];
		this.request = undefined;
		this.at = this.flash = this.shake = this.clock = this.away = 0;
		this.mode = 'shelf';
		this.layoutShelf(true);
		this.setPhase('idle');
	}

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

	shelfDrag(dx: number): void {
		const spacing = this.shelfSpacing();
		const edge = this.shelf.length - 1;
		let next = this.shelfPos - dx / spacing;
		if (next < 0) next *= 0.4;
		if (next > edge) next = edge + (next - edge) * 0.4;
		this.shelfPos = next;
		this.tilt.vy += dx * 0.05;
		this.tilt.idle = 0;
		this.noteShelf(Math.round(Math.min(edge, Math.max(0, next))));
	}

	shelfRelease(velocity: number): void {
		if (!this.shelfHeld) return;
		this.shelfHeld = false;
		const coast = Math.max(-1.2, Math.min(1.2, (-velocity / this.shelfSpacing()) * 0.22));
		this.shelfGo(Math.round(this.shelfPos + coast));
	}

	shelfPick(clientX: number, clientY: number): number | undefined {
		const rect = this.canvas.getBoundingClientRect();
		const x = clientX - rect.left;
		const y = clientY - rect.top;
		let best: number | undefined;
		let bestScale = 0;
		this.shelf.forEach((item, i) => {
			const p = item.pose;
			const inside =
				Math.abs(x - p.x) < (PACK_W * p.s) / 2 && Math.abs(y - p.y) < (PACK_H * p.s) / 2;
			if (inside && p.s > bestScale) {
				best = i;
				bestScale = p.s;
			}
		});
		return best;
	}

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
			if (!won) return;
			this.bonus = this.bonus.filter((b) => b !== won);
			hero = won;
		} else {
			hero = new PackItem(this.items, source.pack);
			hero.jump(pose({ x: this.width / 2, y: this.height + PACK_H, s: 0.6, rz: 0.3 }));
		}
		if (previous && previous !== hero) this.dropHero();
		else if (previous) previous.jump(pose({ ...previous.pose, y: this.height + PACK_H }));
		this.dismissResult();
		this.hero = hero;
		this.heroFromShelf = fromShelf;
		hero.mend();
		hero.delay = 0;
		hero.unmask = -1;
		hero.mesh.visible = true;
		hero.mesh.zIndex = 10;
		hero.rate = 7;
		this.request = undefined;
		this.cutFrom = this.cutTo = 0;
		this.autoCut = this.slicing = this.finishing = false;
		this.teaseStep = -1;
		this.mode = 'rip';
		this.setPhase('enter');
	}

	play(request: RipRequest): Promise<void> {
		if (this.mode !== 'rip' || !this.hero || this.phase !== 'enter')
			this.prepare({ kind: 'fresh', pack: request.pack });
		this.request = request;
		for (const card of this.cards) card.dispose();
		this.cards = request.cards.map(
			(card) => new CardItem(this.items, request.cardBack, card, this.rankOf(card.rarity)),
		);
		this.at = 0;
		for (const card of this.cards) card.mesh.zIndex = 9;
		this.applyRarity(0, 0);
		return new Promise((resolve) => (this.resolvePlay = resolve));
	}

	cancel(): void {
		if (this.mode !== 'rip' || this.request) return;
		this.showShelf();
	}

	advance(): void {
		if (this.phase === 'armed') this.autoCut = true;
		else this.tap();
	}

	skip(): void {
		const card = this.card;
		if (this.mode !== 'rip' || !this.request || !card) return;
		if (this.phase === 'shown' && !this.several) return;
		const hero = this.hero;
		if (hero) {
			if (this.request.unmask && hero.id !== this.request.pack.id) hero.wear(this.request.pack);
			hero.mesh.visible = false;
			hero.unmask = -1;
		}
		this.sparks.trailAt(0, 0, false, this.spark, 0xffffff);
		this.slicing = false;
		if (this.several) {
			this.setPhase('done');
			this.finishPlay();
			return;
		}
		card.mesh.visible = true;
		card.mesh.zIndex = 20;
		card.jump(this.cardHome());
		card.turn = 0;
		this.teaseStep = card.rank;
		this.land();
	}

	showResult(bonus: StagePack[]): void {
		const { cards } = this;
		if (!cards.length) return;
		this.mode = 'result';
		this.t = 0;
		let wait = 0;
		const from = cards[0].pose;
		if (this.several) {
			const { summary } = this.reveal;
			cards.forEach((card, i) => {
				card.from = card.mesh.visible
					? { ...card.pose }
					: this.anchor(summary.from, this.cardHome().s * 0.7, i);
				card.jump(card.from);
				card.turn = 0;
				card.mesh.visible = true;
				card.mesh.zIndex = 20 + i;
				this.applyRarity(card.rank, 0, card);
			});
			wait = summary.seconds + summary.stagger * (cards.length - 1);
		} else cards[0].rate = 6;
		this.bonus = bonus.map((pack, i) => {
			const item = new PackItem(this.items, pack);
			item.jump(pose({ ...from, s: 0.05, a: 0 }));
			item.delay = wait + 0.12 + i * 0.16;
			item.rate = 6.5;
			item.mesh.visible = false;
			item.mesh.zIndex = 5 + i;
			return item;
		});
	}

	unmaskBonus(id: string, pack: StagePack): void {
		const item = this.bonus.find((b) => b.id === id);
		if (!item || item.unmask >= 0) return;
		item.unmask = 0;
		item.unmaskTo = pack;
	}

	resize(width: number, height: number): void {
		this.width = Math.max(1, width);
		this.height = Math.max(1, height);
		this.app.renderer.resize(this.width, this.height);
		this.flashSprite.width = this.width;
		this.flashSprite.height = this.height;
	}

	destroy(): void {
		this.app.ticker.remove(this.tick);
		this.canvas.removeEventListener('pointerdown', this.onDown);
		window.removeEventListener('pointermove', this.onMove);
		window.removeEventListener('pointerup', this.onUp);
		window.removeEventListener('pointercancel', this.onUp);
		window.removeEventListener('deviceorientation', this.onOrientation);
		this.sparks.clear();
		this.app.destroy(true, { children: true });
	}

	/* ───────────── layout ───────────── */

	private slotPose(name: string, w: number, h: number, fill: number): Pose {
		const rect = this.slots.get(name) ?? { x: 0, y: 0, width: this.width, height: this.height };
		return pose({
			x: rect.x + rect.width / 2,
			y: rect.y + rect.height / 2,
			s: Math.max(0.02, Math.min((rect.height * fill) / h, (rect.width * fill) / w)),
		});
	}

	/** Where a card is looked at, alone. */
	private cardHome(): Pose {
		return this.slotPose('hero', CARD_W, CARD_H, 0.8);
	}

	/** The open pack while its cards fly out of it: low enough that a card hides only its body. */
	private packAside(): Pose {
		const home = this.slotPose('hero', PACK_W, PACK_H, 0.8);
		return pose({ ...home, y: this.height + PACK_H * home.s * 0.2, rx: -0.25 });
	}

	/** A named place as a card's pose there, for the `i`th card of the opening. */
	private anchor(name: PackAnchor, s: number, i: number): Pose {
		const home = this.cardHome();
		const w = CARD_W * s;
		const h = CARD_H * s;
		switch (name) {
			case 'pack': {
				const at = this.hero ? this.mouth(this.hero) : { x: home.x, y: this.height };
				return pose({ x: at.x, y: at.y, s: s * 0.35 });
			}
			case 'stack': {
				const small = home.s * 0.22;
				const step = CARD_W * small * 0.45;
				return pose({
					x: 24 + (CARD_W * small) / 2 + i * step,
					y: this.height - 24 - (CARD_H * small) / 2,
					s: small,
					rz: (i % 2 ? 1 : -1) * 0.05,
				});
			}
			case 'offLeft':
				return pose({ x: -w, y: home.y, s });
			case 'offRight':
				return pose({ x: this.width + w, y: home.y, s });
			case 'offTop':
				return pose({ x: home.x, y: -h, s });
			case 'offBottom':
				return pose({ x: home.x, y: this.height + h, s });
		}
	}

	/** Where each card of the opening sits when they are shown together. */
	private summaryPoses(count: number): Pose[] {
		const rect = this.slots.get('card') ?? { x: 0, y: 0, width: this.width, height: this.height };
		const cx = rect.x + rect.width / 2;
		const cy = rect.y + rect.height / 2;
		const { layout } = this.reveal.summary;
		if (layout === 'fan') {
			const spread = 0.5;
			const wide = CARD_W * (1.15 + spread * (count - 1));
			const s = Math.min((rect.height * 0.72) / CARD_H, (rect.width * 0.92) / wide);
			return Array.from({ length: count }, (_unused, i) => {
				const d = i - (count - 1) / 2;
				return pose({
					x: cx + d * CARD_W * s * spread,
					y: cy + d * d * CARD_H * s * 0.02,
					s,
					rz: d * 0.07,
				});
			});
		}
		const GAP = 1.1;
		const sizeAt = (cols: number) =>
			Math.min(
				(rect.width * 0.94) / (CARD_W * GAP * cols),
				(rect.height * 0.92) / (CARD_H * GAP * Math.ceil(count / cols)),
			);
		let cols = count;
		if (layout === 'grid') for (let k = 1; k <= count; k++) if (sizeAt(k) > sizeAt(cols)) cols = k;
		const s = sizeAt(cols);
		const rows = Math.ceil(count / cols);
		return Array.from({ length: count }, (_unused, i) => {
			const row = Math.floor(i / cols);
			const inRow = row === rows - 1 ? count - row * cols : cols;
			return pose({
				x: cx + ((i % cols) - (inRow - 1) / 2) * CARD_W * GAP * s,
				y: cy + (row - (rows - 1) / 2) * CARD_H * GAP * s,
				s,
			});
		});
	}

	private shelfCentre(): Pose {
		return this.slotPose('shelf', PACK_W * 1.2, PACK_H, 0.86);
	}

	private shelfSpacing(): number {
		return PACK_W * this.shelfCentre().s * 1.12;
	}

	private layoutShelf(jump = false): void {
		const centre = this.shelfCentre();
		const spacing = this.shelfSpacing();
		this.shelf.forEach((item, i) => {
			if (item === this.hero) return;
			const d = i - this.shelfPos;
			const near = Math.min(1, Math.abs(d));
			const side = Math.sign(d);
			const to = pose({
				x: centre.x + d * spacing * (1 - 0.06 * Math.min(2, Math.abs(d))),
				y: centre.y + near * PACK_H * centre.s * 0.03,
				s: centre.s * (1 - 0.22 * near),
				ry: side * near * 0.42,
				a: 1 - 0.45 * near,
			});
			if (this.away > 0.001) {
				if (Math.abs(d) < 0.5) to.y += this.away * (this.height + PACK_H * centre.s);
				else to.x += side * this.away * (this.width + PACK_W);
			}
			item.rate = 14;
			item.target = to;
			if (jump) item.jump(to);
			item.mesh.zIndex = -Math.abs(d);
			item.mesh.visible =
				Math.abs(item.pose.x - this.width / 2) < this.width / 2 + PACK_W &&
				item.pose.y < this.height + PACK_H * centre.s * 0.6;
			if (this.mode === 'shelf') {
				const lift = 1 - near;
				item.offset.y += Math.sin(this.clock * 1.3 + i * 1.7) * 5 * to.s;
				item.offset.ry += this.tilt.y * (0.5 + 0.7 * lift) + Math.sin(this.clock * 0.7 + i) * 0.05;
				item.offset.rx += this.tilt.x * (0.3 + 0.7 * lift);
				item.offset.rz += Math.sin(this.clock * 0.9 + i * 2.1) * 0.012;
			}
		});
	}

	private noteShelf(index: number): void {
		if (index === this.shelfNear) return;
		this.shelfNear = index;
		this.options.onEvent?.({ type: 'shelf', index });
	}

	/* ───────────── loop ───────────── */

	private readonly tick = (): void => {
		if (!this.paused) this.step(Math.min(1 / 15, this.app.ticker.deltaMS / 1000));
	};

	step(real: number): void {
		const dt = real * this.speed;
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
			item.apply(this.clock);
		}
		if (this.hero) {
			this.hero.follow(dt);
			this.hero.apply(this.clock);
		}
		for (const card of [...this.cards, ...this.gone]) {
			card.follow(dt);
			card.apply(this.clock);
		}

		this.sparks.update(dt);
		this.flash = Math.max(0, this.flash - real * 3);
		this.shake = Math.max(0, this.shake - real * 3.2);
		this.flashSprite.alpha = this.flash * 0.5;
		this.flashSprite.visible = this.flash > 0.01;
		const s = this.shake * this.shake * 9;
		this.root.position.set(Math.sin(this.clock * 83) * s, Math.sin(this.clock * 97 + 1) * s);
		const l = this.light;
		this.glow.scale.set(l.size / 1000);
		this.glow.set(l.strength, this.clock, l.reach, l.color);
		this.halo.position.copyFrom(this.glow.position);
		this.halo.width = this.halo.height = l.size * (0.8 + 0.03 * Math.sin(this.clock * 1.4));
		this.halo.tint = l.color;
		this.halo.alpha = l.halo;
	}

	private stepTilt(dt: number): void {
		const s = this.tilt;
		s.idle += dt;
		const idle = s.idle > 2;
		const tx = idle ? Math.sin(this.clock * 0.8) * 0.09 : s.tx;
		const ty = idle ? Math.sin(this.clock * 0.55) * 0.24 : s.ty;
		s.vx += ((tx - s.x) * 70 - s.vx * 12) * dt;
		s.vy += ((ty - s.y) * 70 - s.vy * 12) * dt;
		s.x += s.vx * dt;
		s.y = Math.max(-1.1, Math.min(1.1, s.y + s.vy * dt));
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
		const centre = this.shelfCentre();
		const at = Math.min(this.shelf.length - 1, Math.max(0, this.shelfPos));
		const a = this.shelf[Math.floor(at)];
		const b = this.shelf[Math.ceil(at)];
		if (a && b)
			this.setGlow(
				centre.x,
				centre.y,
				mixColor(a.color, b.color, at - Math.floor(at)),
				0.3,
				0.55,
				PACK_H * centre.s * 2.7,
				1,
			);
	}

	private setGlow(
		x: number,
		y: number,
		color: number,
		strength: number,
		reach: number,
		size: number,
		halo = 0.3,
	): void {
		const l = this.light;
		this.glow.position.set(x, y);
		l.color = mixColor(l.color, color, 0.2);
		l.strength += (strength - l.strength) * 0.14;
		l.reach += (reach - l.reach) * 0.14;
		l.size += (size - l.size) * 0.14;
		l.halo += (halo - l.halo) * 0.14;
	}

	private burst(x: number, y: number, color: number, count: number, speed: number, box = 0): void {
		this.sparks.burst(x, y, {
			texture: this.spark,
			color,
			count,
			speed,
			angleMin: 0,
			angleMax: 360,
			width: box,
			height: box * 1.3,
			gravity: 500,
			life: 0.9,
			size: 0.4,
		});
	}

	/** Won packs that wait, turn into their tier or fall away, and the card on its way out. */
	private stepExtras(dt: number): void {
		for (const item of this.bonus) {
			if (item.delay > 0) {
				item.delay -= dt;
				if (item.delay <= 0) {
					item.mesh.visible = true;
					this.burst(item.pose.x, item.pose.y, item.color, 26, 520);
					this.options.onEvent?.({ type: 'bonus', id: item.id });
				}
			}
			this.stepUnmask(item, dt);
		}
		for (let i = this.leaving.length - 1; i >= 0; i--) {
			const item = this.leaving[i];
			if (item.pose.y < this.height + PACK_H * item.pose.s * 0.55) continue;
			item.dispose();
			this.leaving.splice(i, 1);
		}
		for (let i = this.gone.length - 1; i >= 0; i--) {
			const card = this.gone[i];
			card.leaving += dt;
			if (card.leaving <= 0.45) continue;
			card.dispose();
			this.gone.splice(i, 1);
		}
	}

	/** The pack turns edge on, changes wrapper where it cannot be seen, and comes back round. */
	private stepUnmask(item: PackItem, dt: number): void {
		if (item.unmask < 0) return;
		const before = item.unmask;
		item.unmask += dt / STAGE_SECONDS.unmask;
		const k = clamp01(item.unmask);
		if (before < 0.5 && item.unmask >= 0.5 && item.unmaskTo) {
			item.wear(item.unmaskTo);
			item.unmaskTo = undefined;
			this.burst(item.pose.x, item.pose.y, item.color, 80, 760, PACK_W * item.pose.s * 0.6);
			this.flash = Math.max(this.flash, 0.45);
			this.options.onEvent?.({ type: 'unmasked', id: item.id });
		}
		item.offset.ry +=
			k < 0.5 ? (easeInOut(k * 2) * Math.PI) / 2 : (-(1 - easeOut(k * 2 - 1)) * Math.PI) / 2;
		item.offset.lift += bell(k) * 90;
		if (item.unmask >= 1) item.unmask = -1;
	}

	/* ───────────── the rip ───────────── */

	private get card(): CardItem | undefined {
		return this.cards[this.at];
	}

	private get several(): boolean {
		return this.cards.length > 1;
	}

	private rankOf(rarity: string): number {
		return Math.max(
			0,
			this.looks.findIndex((r) => r.id === rarity),
		);
	}

	private rank(): number {
		return this.card?.rank ?? 0;
	}

	/** What this card plays: the reveal's beats, with what its rarity changes. */
	private beats() {
		return packCardBeats(this.reveal, this.looks[this.rank()]?.id ?? '');
	}

	private firstOfCard(): void {
		this.teaseStep = -1;
		if (this.beats().ladder.on) this.setPhase('tease');
		else this.cardIn();
	}

	private cardIn(): void {
		this.setPhase(this.beats().cardIn.by === 'rise' ? 'rising' : 'flyIn');
	}

	/** A tap moves on from whatever waits for one. */
	private tap(): void {
		if (this.phase === 'ready') this.setPhase('flipping');
		else if (this.phase === 'shown' && this.several && this.t > 0.15) this.setPhase('cardOut');
	}

	private nextCard(): void {
		const card = this.card;
		if (card && this.beats().cardOut.to !== 'stack') card.mesh.visible = false;
		if (this.at >= this.cards.length - 1) {
			if (this.hero) this.hero.mesh.visible = false;
			this.setPhase('done');
			this.finishPlay();
			return;
		}
		this.at++;
		this.applyRarity(0, 0);
		const hero = this.hero;
		if (hero && !hero.mesh.visible) {
			hero.mesh.visible = true;
			hero.jump(this.packAside());
		}
		this.firstOfCard();
	}

	private setPhase(phase: StagePhase): void {
		this.phase = phase;
		this.t = 0;
		this.options.onEvent?.({ type: 'phase', phase });
	}

	/** The back's tease colour and rim glow at `rank`, and the front's own foil. */
	private applyRarity(rank: number, pulse: number, card = this.card): void {
		const look = this.looks[rank];
		if (!card || !look) return;
		card.mesh.setTint(look.tint, look.tintAmount);
		card.mesh.setGlow(look.tint, look.glow + pulse * 0.6 * (rank > 0 ? 1 : 0.3));
		card.mesh.setFoil(
			this.looks[card.rank]?.foil ?? 'none',
			Math.min(1, 0.45 + 0.14 * card.rank),
			0.8,
		);
	}

	/** How far the open pack has come toward the eye after `steps` rarity steps, in its own px. */
	private heroLift(steps: number): number {
		return Math.max(0, steps) * PACK_H * 0.09;
	}

	private mouth(hero: PackItem): { x: number; y: number } {
		return { x: hero.pose.x, y: hero.pose.y + hero.mesh.cutY * hero.pose.s };
	}

	private stepRip(dt: number): void {
		const hero = this.hero;
		const card = this.card;
		const breathe = Math.sin(this.clock * 1.6);
		const home = this.slotPose('hero', PACK_W, PACK_H, 0.8);
		const cardHome = this.cardHome();
		const beats = this.beats();
		const sway = this.tilt;
		const tier = hero?.color ?? 0xffffff;
		if (hero && this.phase !== 'settle') {
			hero.target = this.packWaits() ? this.packAside() : home;
			hero.offset.y += breathe * 4 * home.s;
			hero.offset.rx += sway.x * 0.8;
			hero.offset.ry += sway.y * 0.9;
			this.stepUnmask(hero, dt);
		}
		switch (this.phase) {
			case 'enter': {
				if (!hero) break;
				this.setGlow(hero.pose.x, hero.pose.y, tier, 0.34, 0.6, PACK_H * home.s * 2.6, 0.7);
				if (this.t < STAGE_SECONDS.enter || !this.request) break;
				if (this.request.unmask && hero.id !== this.request.pack.id) {
					hero.unmask = 0;
					hero.unmaskTo = this.request.pack;
					this.setPhase('unmask');
				} else this.arm();
				break;
			}
			case 'unmask': {
				if (!hero) break;
				this.setGlow(hero.pose.x, hero.pose.y, tier, 0.5, 0.8, PACK_H * home.s * 2.6);
				if (this.t >= STAGE_SECONDS.unmask + 0.3) this.arm();
				break;
			}
			case 'armed': {
				if (!hero) break;
				this.setGlow(hero.pose.x, hero.pose.y, tier, 0.34, 0.6, PACK_H * home.s * 2.6, 0.7);
				hero.offset.rz += Math.sin(this.clock * 0.9) * 0.02;
				if (this.finishing) {
					const k = clamp01(this.t / STAGE_SECONDS.finishCut);
					this.cutFrom *= 1 - k;
					this.cutTo += (1 - this.cutTo) * k;
				} else {
					const { by } = this.reveal.open;
					if ((this.auto || by === 'auto') && !this.autoCut && this.t > STAGE_SECONDS.armed)
						this.autoCut = true;
					if (this.autoCut && by === 'tap') {
						this.tear();
						break;
					}
					if (this.autoCut) {
						this.cutFrom = 0;
						this.cutTo = Math.min(1, this.cutTo + dt / STAGE_SECONDS.autoSlice);
						const at = this.mouth(hero);
						this.sparks.trailAt(
							at.x + (this.cutTo - 0.5) * PACK_W * hero.pose.s,
							at.y,
							this.cutTo < 1,
							this.spark,
							mixColor(tier, 0xffffff, 0.5),
						);
						this.options.onEvent?.({ type: 'cut', progress: this.cutTo });
					} else if (!this.slicing && this.cutTo > this.cutFrom) {
						const mid = (this.cutFrom + this.cutTo) / 2;
						this.cutFrom = lerp(this.cutFrom, mid, 0.15);
						this.cutTo = lerp(this.cutTo, mid, 0.15);
						if (this.cutTo - this.cutFrom < 0.01) this.cutFrom = this.cutTo = 0;
					}
				}
				hero.mesh.setSlice(1, this.cutFrom, this.cutTo);
				const span = this.cutTo - this.cutFrom;
				if (span >= SLICE_DONE || (this.finishing && this.t >= STAGE_SECONDS.finishCut))
					this.tear();
				break;
			}
			case 'tearing': {
				if (!hero) break;
				const k = clamp01(this.t / this.reveal.open.seconds);
				const at = this.mouth(hero);
				hero.mesh.tear = k * k * (3 - 2 * k);
				hero.mesh.setOpen(clamp01(k * 5));
				hero.offset.rz += (1 - k) * Math.sin(this.clock * 70) * 0.03;
				this.setGlow(at.x, at.y, tier, 1.1, 0.5 + 0.5 * k, PACK_H * home.s * 3.2);
				this.light.strength = bell(Math.min(1, k * 1.4)) * 1.1 + 0.25 * k;
				if (k >= 1 && card) this.firstOfCard();
				break;
			}
			case 'tease': {
				// The open pack climbs the rarity ladder before the card shows, from common up: one beat per
				// step, each a shake, a flash and the light turning that rarity's colour, the pack closer.
				if (!hero) break;
				const rank = this.rank();
				const step = Math.min(rank, Math.floor(this.t / beats.ladder.seconds));
				const into = this.t / beats.ladder.seconds - step;
				const look = this.looks[step];
				const at = this.mouth(hero);
				if (step !== this.teaseStep && look) {
					this.teaseStep = step;
					this.flashSprite.tint = look.tint;
					this.flash = Math.max(this.flash, beats.ladder.flash + 0.16 * step);
					this.shake = Math.max(this.shake, beats.ladder.shake + step * 0.12);
					this.sparks.burst(at.x, at.y, {
						texture: this.spark,
						color: look.tint,
						count: 24 + step * 14,
						speed: (620 + step * 110) * hero.pose.s,
						angleMin: 205,
						angleMax: 335,
						width: PACK_W * hero.pose.s * 0.8,
						height: 8,
						gravity: 900,
						life: 0.9,
					});
					this.options.onEvent?.({ type: 'teased', step, rarity: look.id });
				}
				const punch = bell(Math.min(1, into * 2.2));
				const rattle = Math.max(0, 1 - into * 1.6);
				hero.mesh.tear = 1;
				hero.mesh.setOpen(0.8 + punch * 0.6, look?.tint);
				hero.offset.lift += this.heroLift(step + easeOut(into * 2.5));
				hero.offset.rz += rattle * Math.sin(this.clock * 62) * (0.03 + 0.008 * step);
				hero.offset.x += rattle * Math.sin(this.clock * 85) * (3 + step) * home.s;
				this.setGlow(
					at.x,
					at.y,
					look?.tint ?? tier,
					0.5 + 0.12 * step + punch * 0.6,
					1,
					PACK_H * home.s * (3.2 + 0.25 * step),
					0.5 + 0.1 * step,
				);
				this.light.color = mixColor(this.light.color, look?.tint ?? tier, 0.35);
				if (this.t >= (rank + 1) * beats.ladder.seconds + STAGE_SECONDS.ladderTail) this.cardIn();
				break;
			}
			case 'rising': {
				if (!hero || !card) break;
				const k = clamp01(this.t / (beats.cardIn.seconds * RISE_SHARE));
				const rank = this.rank();
				const lift = this.heroLift(rank + 1);
				hero.mesh.tear = 1;
				hero.offset.lift += lift;
				card.mesh.visible = true;
				card.jump(
					pose({
						x: hero.pose.x,
						y: hero.pose.y + lerp(0.04, -0.5, easeOut(k)) * PACK_H * hero.pose.s,
						s: hero.pose.s * CARD_IN_PACK,
						rx: sway.x * 0.8,
						ry: sway.y * 0.9,
						lift: (lift * CARD_H) / PACK_H,
					}),
				);
				card.turn = Math.PI;
				this.applyRarity(rank, 1 - k);
				const at = this.mouth(hero);
				this.setGlow(at.x, at.y, this.looks[rank]?.tint ?? tier, 0.45, 1, PACK_H * home.s * 3.2);
				if (k >= 1) this.setPhase('settle');
				break;
			}
			case 'settle': {
				if (!hero || !card) break;
				const k = clamp01(this.t / (beats.cardIn.seconds * (1 - RISE_SHARE)));
				const e = EASE[beats.cardIn.easing](k);
				const rank = this.rank();
				const lift = this.heroLift(rank + 1) * (1 - e);
				const from = pose({
					x: home.x,
					y: home.y - 0.5 * PACK_H * home.s,
					s: home.s * CARD_IN_PACK,
				});
				card.jump(
					pose({
						x: lerp(from.x, cardHome.x, e),
						y: lerp(from.y, cardHome.y, e),
						s: lerp(from.s, cardHome.s, e),
						rx: sway.x * 0.8,
						ry: sway.y * 0.9,
						lift: (lift * CARD_H) / PACK_H + bell(k) * CARD_W * 0.12,
					}),
				);
				this.applyRarity(rank, 0);
				hero.jump(
					pose({
						...home,
						y: home.y + easeOut(k * 1.5) * this.height * 0.9,
						a: 1 - clamp01(k * 1.8),
					}),
				);
				hero.offset.rx += sway.x * 0.8;
				hero.offset.ry += sway.y * 0.9;
				hero.offset.lift += lift;
				hero.mesh.setOpen(1 - k);
				this.setGlow(
					card.pose.x,
					card.pose.y,
					this.looks[rank]?.tint ?? tier,
					0.45 * (1 - k),
					1,
					CARD_H * cardHome.s * 3,
				);
				if (k >= 1) {
					hero.mesh.visible = false;
					card.mesh.zIndex = 20;
					this.arrived();
				}
				break;
			}
			case 'flyIn': {
				if (!hero || !card) break;
				const { cardIn, flip } = beats;
				const k = clamp01(this.t / cardIn.seconds);
				const rank = card.rank;
				const from = this.anchor(cardIn.from, cardHome.s, this.at);
				hero.mesh.tear = 1;
				hero.mesh.setOpen(0.9);
				// Out of the mouth it starts behind the wrapper's front, then passes over it.
				card.mesh.zIndex = cardIn.from === 'pack' && k < 0.18 ? 9 : 20;
				card.mesh.visible = true;
				card.jump(flight(from, cardHome, k, cardIn));
				card.pose.lift = bell(k) * CARD_W * 0.3;
				card.turn = flip.by === 'arrives' ? 0 : Math.PI;
				this.applyRarity(rank, 1 - k);
				this.setGlow(
					card.pose.x,
					card.pose.y,
					this.looks[rank]?.tint ?? tier,
					0.4,
					1,
					CARD_H * cardHome.s * 3,
				);
				if (k >= 1) this.arrived();
				break;
			}
			case 'ready': {
				if (!card) break;
				const rank = this.rank();
				const pulse = 0.5 + 0.5 * Math.sin(this.clock * 4);
				this.applyRarity(rank, pulse * 0.35);
				card.target = cardHome;
				card.offset.rx += sway.x;
				card.offset.ry += sway.y;
				card.offset.rz += Math.sin(this.clock * 0.7) * 0.015;
				card.offset.lift += pulse * CARD_W * 0.02;
				this.setGlow(
					cardHome.x,
					cardHome.y,
					this.looks[rank]?.tint ?? 0xffffff,
					0.08 + 0.12 * rank + 0.05 * pulse,
					1,
					CARD_H * cardHome.s * 3,
				);
				if ((this.auto || beats.flip.by === 'auto') && this.t > beats.flip.delay)
					this.setPhase('flipping');
				break;
			}
			case 'flipping': {
				if (!card) break;
				const k = clamp01(this.t / beats.flip.seconds);
				card.turn = lerp(Math.PI, 0, easeOut(k) + Math.sin(k * Math.PI) * 0.06);
				card.target = cardHome;
				card.offset.rx += sway.x;
				card.offset.ry += sway.y;
				card.offset.lift += bell(k) * CARD_W * 0.35;
				if (k >= 1) this.land();
				break;
			}
			case 'shown': {
				if (!card) break;
				const rank = this.rank();
				card.target = cardHome;
				card.offset.y += breathe * 3 * cardHome.s;
				card.offset.rx += sway.x;
				card.offset.ry += sway.y;
				this.setGlow(
					cardHome.x,
					cardHome.y,
					this.looks[rank]?.tint ?? 0xffffff,
					0.12 + 0.1 * rank + 0.5 * Math.exp(-this.t * 3),
					1,
					CARD_H * cardHome.s * 3,
				);
				const { hold } = beats;
				if (this.several && (this.auto || hold.by === 'auto') && this.t >= hold.seconds)
					this.setPhase('cardOut');
				break;
			}
			case 'cardOut': {
				if (!card) break;
				const k = clamp01(this.t / beats.cardOut.seconds);
				const to = this.anchor(beats.cardOut.to, cardHome.s * 0.7, this.at);
				card.jump(flight(cardHome, to, k, { ...beats.cardOut, spin: 0 }));
				card.pose.rz += EASE[beats.cardOut.easing](k) * beats.cardOut.spin * Math.PI * 2;
				if (k >= 1) {
					card.mesh.zIndex = 12 + this.at;
					this.nextCard();
				}
				break;
			}
		}
	}

	/** The pack stands aside while a card that flew out of it is on show. */
	private packWaits(): boolean {
		if (!this.several && this.phase !== 'flyIn') return false;
		return ['flyIn', 'ready', 'flipping', 'shown', 'cardOut'].includes(this.phase);
	}

	/** The card is where it is looked at: it waits to be flipped, or it came face up. */
	private arrived(): void {
		const hero = this.hero;
		if (hero && this.at === this.cards.length - 1 && hero.mesh.visible) {
			hero.mesh.visible = false;
			this.burst(hero.pose.x, this.height, hero.color, 20, 500, PACK_W * hero.pose.s);
		}
		if (this.beats().flip.by === 'arrives' && this.beats().cardIn.by === 'flyIn') this.land();
		else this.setPhase('ready');
	}

	private stepResult(): void {
		const { cards } = this;
		if (!cards.length) return;
		const best = cards.reduce((a, b) => (b.rank > a.rank ? b : a));
		if (this.several) this.stepSummary();
		else {
			cards[0].target = this.slotPose('card', CARD_W, CARD_H, 0.86);
			cards[0].offset.y += Math.sin(this.clock * 1.4) * 3 * cards[0].pose.s;
			cards[0].offset.rx += this.tilt.x;
			cards[0].offset.ry += this.tilt.y;
		}
		const centre = this.several ? this.slotPose('card', CARD_W, CARD_H, 0.86) : cards[0].pose;
		this.setGlow(
			centre.x,
			centre.y,
			this.looks[best.rank]?.tint ?? 0xffffff,
			0.14 + 0.07 * best.rank,
			1,
			CARD_H * centre.s * 2.8,
		);
		this.bonus.forEach((item, i) => {
			if (item.delay > 0) {
				item.jump(pose({ ...centre, s: 0.05, a: 0 }));
				return;
			}
			item.target = this.slotPose(`bonus:${item.id}`, PACK_W, PACK_H, 0.9);
			item.offset.y += Math.sin(this.clock * 1.5 + i * 1.9) * 3 * item.pose.s;
			item.offset.ry += this.tilt.y * 0.9 + Math.sin(this.clock * 0.9 + i * 2.3) * 0.14;
			item.offset.rx += this.tilt.x * 0.7;
		});
	}

	/** Every card of the opening flies in to its place among the others, then idles there. */
	private stepSummary(): void {
		const { summary } = this.reveal;
		const places = this.summaryPoses(this.cards.length);
		this.cards.forEach((card, i) => {
			const t = (this.t - i * summary.stagger) / summary.seconds;
			if (t < 1) card.jump(flight(card.from, places[i], clamp01(t), summary));
			else {
				if (card.mesh.zIndex >= 20) {
					card.mesh.zIndex = i;
					card.jump(places[i]);
					const look = this.looks[card.rank];
					if (look && card.rank > 0)
						this.burst(card.pose.x, card.pose.y, look.tint, 10 + card.rank * 8, 420);
					this.options.onEvent?.({ type: 'gathered', index: i });
				}
				card.target = places[i];
			}
			card.offset.y += Math.sin(this.clock * 1.4 + i * 0.9) * 3 * card.pose.s;
			card.offset.rx += this.tilt.x * 0.7;
			card.offset.ry += this.tilt.y * 0.7;
		});
	}

	private arm(): void {
		this.cutFrom = this.cutTo = 0;
		this.finishing = false;
		this.setPhase('armed');
	}

	private tear(): void {
		const hero = this.hero;
		if (!hero) return;
		const at = this.mouth(hero);
		const hot = mixColor(hero.color, 0xffffff, 0.45);
		this.slicing = this.finishing = false;
		this.sparks.trailAt(0, 0, false, this.spark, hot);
		hero.mesh.setSlice(0, 0, 1);
		hero.mesh.setOpen(0, hot);
		this.sparks.burst(at.x, at.y, {
			texture: this.spark,
			color: hot,
			count: this.reveal.open.sparks,
			speed: 900 * hero.pose.s,
			angleMin: 200,
			angleMax: 340,
			width: PACK_W * hero.pose.s * 0.9,
			height: 8,
			gravity: 1100,
			life: 1,
		});
		this.flashSprite.tint = hot;
		this.flash = this.reveal.open.flash;
		this.shake = this.reveal.open.shake;
		this.options.onEvent?.({ type: 'sliced' });
		this.setPhase('tearing');
	}

	private land(): void {
		const card = this.card;
		if (!card) return;
		const rank = this.rank();
		const look = this.looks[rank];
		card.turn = 0;
		this.applyRarity(rank, 0);
		if (look && rank > 0) {
			this.flashSprite.tint = look.tint;
			this.flash = Math.max(this.flash, 0.4 + rank * 0.24);
			this.shake = Math.max(this.shake, 0.25 + rank * 0.14);
			this.burst(
				card.pose.x,
				card.pose.y,
				look.tint,
				24 + rank * 22,
				700 + rank * 120,
				CARD_W * card.pose.s * 0.8,
			);
		}
		this.setPhase('shown');
		this.options.onEvent?.({ type: 'revealed', id: card.id });
		if (!this.several) this.finishPlay();
	}

	private finishPlay(): void {
		this.resolvePlay?.();
		this.resolvePlay = undefined;
	}

	/** The pack that was opened leaves the stage: a tier pack goes back to the shelf whole. */
	private dropHero(): void {
		const hero = this.hero;
		if (!hero) return;
		this.sparks.trailAt(0, 0, false, this.spark, 0xffffff);
		if (this.heroFromShelf) {
			hero.mend();
			hero.jump(pose({ ...hero.pose, y: this.height + PACK_H, a: 1 }));
		} else if (this.phase === 'enter' || this.phase === 'armed' || this.phase === 'unmask') {
			hero.target = pose({ ...hero.pose, y: this.height + PACK_H });
			this.leaving.push(hero);
		} else hero.dispose();
		this.hero = undefined;
	}

	private dismissResult(): void {
		for (const card of this.cards) {
			card.leaving = 0;
			card.rate = 9;
			card.target = pose({ x: this.width * 0.95, y: -CARD_H * 0.1, s: 0.05, rz: 0.6 });
			this.gone.push(card);
		}
		this.cards = [];
		this.at = 0;
		for (const item of this.bonus) {
			item.target = pose({ ...item.pose, y: this.height + PACK_H });
			item.rate = 5;
			item.mesh.visible = item.delay <= 0;
			item.delay = 0;
			this.leaving.push(item);
		}
		this.bonus = [];
	}

	/* ───────────── input ───────────── */

	/** The pointer on the pack's cut line: 0 at its left end, 1 at its right. */
	private along(event: PointerEvent): number {
		const hero = this.hero;
		if (!hero) return 0;
		const rect = this.canvas.getBoundingClientRect();
		return clamp01((event.clientX - rect.left - hero.pose.x) / (PACK_W * hero.pose.s) + 0.5);
	}

	private readonly onDown = (event: PointerEvent): void => {
		this.tilt.idle = 0;
		if (this.phase === 'armed' && !this.autoCut && !this.finishing) {
			if (this.reveal.open.by === 'tap') {
				this.autoCut = true;
				return;
			}
			this.slicing = true;
			this.sliceAnchor = this.along(event);
			this.cutFrom = this.cutTo = this.sliceAnchor;
			return;
		}
		this.tap();
	};

	private readonly onMove = (event: PointerEvent): void => {
		const rect = this.canvas.getBoundingClientRect();
		this.tilt.idle = 0;
		this.tilt.ty = clamp01((event.clientX - rect.left) / rect.width) * 0.8 - 0.4;
		this.tilt.tx = 0.26 - clamp01((event.clientY - rect.top) / rect.height) * 0.52;
		const hero = this.hero;
		if (!this.slicing || this.phase !== 'armed' || !hero) return;
		const u = this.along(event);
		this.cutFrom = Math.min(this.sliceAnchor, u);
		this.cutTo = Math.max(this.sliceAnchor, u);
		this.options.onEvent?.({ type: 'cut', progress: this.cutTo - this.cutFrom });
		const at = this.mouth(hero);
		this.sparks.trailAt(
			at.x + (u - 0.5) * PACK_W * hero.pose.s,
			at.y,
			true,
			this.spark,
			mixColor(hero.color, 0xffffff, 0.5),
		);
	};

	private readonly onUp = (): void => {
		if (!this.slicing) return;
		this.slicing = false;
		this.sparks.trailAt(0, 0, false, this.spark, 0xffffff);
		if (this.phase === 'armed' && this.cutTo - this.cutFrom >= SLICE_KEEP) {
			this.finishing = true;
			this.t = 0;
		}
	};

	private readonly onOrientation = (event: DeviceOrientationEvent): void => {
		if (event.beta === null || event.gamma === null) return;
		this.tilt.idle = 0;
		this.tilt.ty = Math.max(-0.4, Math.min(0.4, event.gamma / 60));
		this.tilt.tx = Math.max(-0.26, Math.min(0.26, -(event.beta - 50) / 80));
	};
}

export const mountPackStage2d = async (
	host: HTMLElement,
	options: StageOptions,
): Promise<PackStage2d> => {
	const app = new Application();
	await app.init({
		backgroundAlpha: 0,
		antialias: true,
		resolution: options.quality === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, 2),
		autoDensity: true,
		preference: 'webgl',
	});
	return new PackStage2d(app, host, options);
};
