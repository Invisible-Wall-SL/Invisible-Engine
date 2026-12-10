import { Container, type FederatedPointerEvent, Rectangle, Sprite, Texture } from 'pixi.js';

import { CardMesh, type FoilStyle } from './CardMesh';
import { LightBurst } from './LightBurst';
import { PackMesh } from './PackMesh';
import { Sparks, defaultSparkTexture } from './sparks';
import { TiltSpring } from './TiltSpring';

/** How one rarity looks: the back's tease colour and glow, and the front's foil. */
export type RarityLook = {
	tint: number;
	tintAmount: number;
	glow: number;
	foil: FoilStyle;
	foilStrength?: number;
};

/** One pack's card, with its art already loaded. */
export type RevealCardArt = {
	id?: string;
	front: Texture;
	/** Absent ⇒ the stage's `cardBack`. */
	back?: Texture;
	foilMask?: Texture;
	/** A key of `rarities`; an unknown one is treated as the lowest. */
	rarity: string;
};

export type PackRevealOptions = {
	packArt: Texture;
	cardBack: Texture;
	packWidth: number;
	packHeight: number;
	cardWidth: number;
	cardHeight: number;
	cardRadius?: number;
	rarities: Record<string, RarityLook>;
	/** Lowest to highest: the tease climbs this ladder up to the card's own rarity. */
	rarityOrder: string[];
	sparkTexture?: Texture;
	/** The light that pours out of the pack. */
	lightColor?: number;
};

export type PackRevealPhase =
	| 'idle'
	| 'enter'
	| 'armed'
	| 'tearing'
	| 'rising'
	| 'settle'
	| 'tease'
	| 'ready'
	| 'flipping'
	| 'shown'
	| 'leaving';

export type PackRevealEvent =
	| { type: 'phase'; phase: PackRevealPhase }
	| { type: 'pack'; index: number; count: number }
	| { type: 'sliced'; index: number }
	| { type: 'teased'; index: number; step: number; rarity: string }
	| { type: 'revealed'; index: number; card: RevealCardArt }
	| { type: 'done'; count: number };

const SECONDS = {
	enter: 0.55,
	autoSlice: 0.4,
	tearing: 0.6,
	rising: 0.6,
	settle: 0.55,
	teaseBeat: 0.55,
	flipping: 0.7,
	leaving: 0.35,
	autoArmed: 0.5,
	autoReady: 0.3,
	autoShown: 1.3,
};

/** The slice completes itself once it spans this share of the pack, or on release past `SLICE_KEEP`. */
const SLICE_DONE = 0.8;
const SLICE_KEEP = 0.45;
const CARD_IN_PACK = 0.84;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOutBack = (t: number) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;
const bell = (t: number) => Math.sin(clamp01(t) * Math.PI);

/**
 * The whole pack-opening moment as one Pixi container: a pack that sways and waits to be sliced,
 * the tear, the light and sparks, the card rising out back first, the rarity tease on its back, the
 * flip and the foil. `open(cards)` plays one pack per card, one after another.
 *
 * The host drives it: `update(dt)` once a frame, `layout(width, height)` when its area changes (the
 * stage's origin is that area's centre), and listens on `onEvent`. The player slices by dragging
 * along the dotted line and taps to flip and to move on; `auto` plays those for them, `speed`
 * shortens every beat (turbo) and `skip()` jumps to the current pack's card.
 */
export class PackRevealStage extends Container {
	/** Every beat is divided by this: 1 normal, 2–3 turbo. */
	speed = 1;
	/** The host's own time scale (a game's turbo clock), multiplied into `speed` every frame. */
	timeScale: (() => number) | undefined;
	/** Slice, flip and move on without the player. */
	auto = false;
	/** Stay on a revealed card until the host calls `next()` (its own Keep / Sell buttons). */
	holdOnReveal = false;
	onEvent: ((event: PackRevealEvent) => void) | undefined;

	private readonly options: PackRevealOptions;
	private readonly content = new Container();
	private readonly flash = new Sprite(Texture.WHITE);
	private readonly burst: LightBurst;
	private readonly pack: PackMesh;
	private readonly sparkLayer = new Container();
	private readonly sparks: Sparks;
	private readonly tilt = new TiltSpring();
	private readonly sparkTexture: Texture;
	private readonly lightColor: number;
	private card: CardMesh | undefined;

	private cards: RevealCardArt[] = [];
	private index = 0;
	private phaseValue: PackRevealPhase = 'idle';
	private t = 0;
	private clock = 0;
	private viewHeight = 0;

	private slicing = false;
	private cutFrom = 0;
	private cutTo = 0;
	private autoCut = false;
	private teaseStep = -1;
	private flashStrength = 0;
	private flipFrom = Math.PI;

	constructor(options: PackRevealOptions) {
		super();
		this.options = options;
		this.sparkTexture = options.sparkTexture ?? defaultSparkTexture();
		this.lightColor = options.lightColor ?? 0xffe2a8;

		this.flash.anchor.set(0.5);
		this.flash.blendMode = 'add';
		this.flash.visible = false;
		this.burst = new LightBurst(Math.max(options.packWidth, options.packHeight) * 2.6);
		this.pack = new PackMesh({
			art: options.packArt,
			width: options.packWidth,
			height: options.packHeight,
		});
		this.pack.visible = false;
		this.sparks = new Sparks(this.sparkLayer);
		this.content.addChild(this.burst, this.pack, this.sparkLayer);
		this.addChild(this.content, this.flash);

		this.eventMode = 'static';
		this.addEventListener('pointerdown', this.onPointerDown);
		this.addEventListener('globalpointermove', this.onPointerMove);
		this.addEventListener('pointerup', this.onPointerUp);
		this.addEventListener('pointerupoutside', this.onPointerUp);
		this.layout(options.packWidth * 2, options.packHeight * 1.4);
	}

	get phase(): PackRevealPhase {
		return this.phaseValue;
	}

	/** The pack being opened, from 0, and how many there are. */
	get progress(): { index: number; count: number } {
		return { index: this.index, count: this.cards.length };
	}

	/** Fit the moment into an area of `width` × `height` px centred on the stage's origin. */
	layout(width: number, height: number): void {
		const { packHeight, cardHeight, packWidth, cardWidth } = this.options;
		const tall = Math.max(packHeight, cardHeight) * 1.3;
		const wide = Math.max(packWidth, cardWidth) * 1.25;
		this.content.scale.set(Math.min(1, height / tall, width / wide));
		this.viewHeight = height / this.content.scale.x;
		this.hitArea = new Rectangle(-width / 2, -height / 2, width, height);
		this.flash.width = width;
		this.flash.height = height;
	}

	/** Play one pack per card. Calling it mid-play restarts with the new cards. */
	open(cards: RevealCardArt[]): void {
		this.cards = cards;
		this.index = 0;
		if (cards.length === 0) {
			this.reset();
			return;
		}
		this.startPack();
	}

	/** Jump to the current pack's revealed card; on a revealed card, move on. */
	skip(): void {
		if (this.phaseValue === 'idle' || this.phaseValue === 'leaving') return;
		if (this.phaseValue === 'shown') {
			this.next();
			return;
		}
		const card = this.ensureCard();
		this.sparks.trailAt(0, 0, false, this.sparkTexture, this.lightColor);
		this.slicing = false;
		this.pack.visible = false;
		this.burst.set(0, this.clock);
		this.content.setChildIndex(card, this.content.children.length - 2);
		card.visible = true;
		card.position.set(0, 0);
		card.scale.set(1);
		this.applyRarity(card, this.rank(), 1);
		this.landCard();
	}

	/** Leave the revealed card: the next pack, or `done` after the last. */
	next(): void {
		if (this.phaseValue === 'shown') this.setPhase('leaving');
	}

	/** Slice the pack for the player (the auto path, or a host's "Open" button). */
	slice(): void {
		if (this.phaseValue !== 'armed' || this.autoCut) return;
		this.autoCut = true;
		this.slicing = false;
		this.t = 0;
	}

	/** Advance the moment by `dtSeconds` of real time. */
	update(dtSeconds: number): void {
		const dt = Math.min(dtSeconds, 1 / 15) * this.speed * (this.timeScale?.() ?? 1);
		this.clock += dt;
		this.t += dt;
		const sway = this.tilt.step(dt);
		this.sparks.update(dt);
		this.flashStrength = Math.max(0, this.flashStrength - dt * 3.2);
		this.flash.alpha = this.flashStrength;
		this.flash.visible = this.flashStrength > 0.01;
		this[this.phaseValue](sway);
	}

	override destroy(options?: Parameters<Container['destroy']>[0]): void {
		this.sparks.clear();
		super.destroy(options);
	}

	private setPhase(phase: PackRevealPhase): void {
		this.phaseValue = phase;
		this.t = 0;
		this.onEvent?.({ type: 'phase', phase });
	}

	private reset(): void {
		this.pack.visible = false;
		this.burst.set(0, this.clock);
		this.card?.destroy();
		this.card = undefined;
		this.setPhase('idle');
	}

	private startPack(): void {
		this.card?.destroy();
		this.card = undefined;
		this.cutFrom = 0;
		this.cutTo = 0;
		this.autoCut = false;
		this.slicing = false;
		this.teaseStep = -1;
		const { pack } = this;
		pack.visible = true;
		pack.tear = 0;
		pack.setSlice(0, 0, 0);
		pack.setOpen(0, this.lightColor);
		pack.setFade(0);
		pack.position.set(0, 0);
		this.burst.set(0, this.clock);
		this.onEvent?.({ type: 'pack', index: this.index, count: this.cards.length });
		this.setPhase('enter');
	}

	private rank(): number {
		return Math.max(0, this.options.rarityOrder.indexOf(this.cards[this.index].rarity));
	}

	private look(rank: number): RarityLook {
		const { rarities, rarityOrder } = this.options;
		return rarities[rarityOrder[rank]] ?? { tint: 0xffffff, tintAmount: 0, glow: 0, foil: 'none' };
	}

	private ensureCard(): CardMesh {
		if (this.card) return this.card;
		const art = this.cards[this.index];
		const { cardWidth, cardHeight, cardRadius, cardBack } = this.options;
		const card = new CardMesh({
			front: art.front,
			back: art.back ?? cardBack,
			foilMask: art.foilMask,
			width: cardWidth,
			height: cardHeight,
			radius: cardRadius,
		});
		card.pose.rotY = Math.PI;
		card.visible = false;
		this.content.addChildAt(card, this.content.getChildIndex(this.pack));
		this.card = card;
		return card;
	}

	private applyRarity(card: CardMesh, rank: number, pulse: number): void {
		const look = this.look(rank);
		card.setTint(look.tint, look.tintAmount);
		card.setGlow(look.tint, look.glow + pulse * 0.6 * (rank > 0 ? 1 : 0.3));
		const own = this.look(this.rank());
		card.setFoil(own.foil, own.foilStrength ?? 1, 1);
	}

	private poseCard(sway: { rotX: number; rotY: number }, rotY: number, lift = 0): void {
		const card = this.card;
		if (!card) return;
		card.pose.rotX = sway.rotX;
		card.pose.rotY = rotY + sway.rotY;
		card.pose.rotZ = Math.sin(this.clock * 0.7) * 0.015;
		card.pose.lift = lift;
		card.time = this.clock;
		card.update();
	}

	private posePack(sway: { rotX: number; rotY: number }, shake = 0): void {
		const { pack } = this;
		pack.pose.rotX = sway.rotX * 0.8;
		pack.pose.rotY = sway.rotY * 1.2;
		pack.pose.rotZ = Math.sin(this.clock * 0.9) * 0.02 + shake * Math.sin(this.clock * 70) * 0.03;
		pack.time = this.clock;
		pack.update();
	}

	private idle(): void {}

	private enter(sway: { rotX: number; rotY: number }): void {
		const k = clamp01(this.t / SECONDS.enter);
		this.pack.position.y = lerp(this.viewHeight * 0.75, 0, easeOutBack(k));
		this.pack.setFade(clamp01(k * 3));
		this.pack.setSlice(clamp01(k * 2 - 1), 0, 0);
		this.posePack(sway);
		if (k >= 1) this.setPhase('armed');
	}

	private armed(sway: { rotX: number; rotY: number }): void {
		if (this.auto && !this.autoCut && !this.slicing && this.t > SECONDS.autoArmed) this.slice();
		if (this.autoCut) {
			const k = clamp01(this.t / SECONDS.autoSlice);
			this.cutFrom = Math.min(this.cutFrom, 0);
			this.cutTo = Math.max(this.cutTo, easeInOutCubic(k));
			const half = this.options.packWidth / 2;
			this.sparks.trailAt(
				lerp(-half, half, this.cutTo),
				this.pack.cutY,
				k < 1,
				this.sparkTexture,
				this.lightColor,
			);
		} else if (!this.slicing && this.cutTo > this.cutFrom) {
			// let go too early: the cut closes again
			const mid = (this.cutFrom + this.cutTo) / 2;
			const close = Math.min(1, 9 * (1 / 60));
			this.cutFrom = lerp(this.cutFrom, mid, close);
			this.cutTo = lerp(this.cutTo, mid, close);
			if (this.cutTo - this.cutFrom < 0.01) this.cutFrom = this.cutTo = 0;
		}
		this.pack.setSlice(1, this.cutFrom, this.cutTo);
		this.posePack(sway);
		if (this.cutTo - this.cutFrom >= SLICE_DONE || (this.autoCut && this.cutTo >= 1))
			this.tearOpen();
	}

	private tearOpen(): void {
		const { packWidth } = this.options;
		this.slicing = false;
		this.sparks.trailAt(0, 0, false, this.sparkTexture, this.lightColor);
		this.pack.setSlice(0, 0, 1);
		this.flashStrength = 0.5;
		this.flash.tint = this.lightColor;
		this.sparks.burst(0, this.pack.cutY, {
			texture: this.sparkTexture,
			color: this.lightColor,
			count: 70,
			speed: 900,
			angleMin: 200,
			angleMax: 340,
			width: packWidth * 0.9,
			height: 8,
			gravity: 1100,
			life: 1,
		});
		this.ensureCard();
		this.onEvent?.({ type: 'sliced', index: this.index });
		this.setPhase('tearing');
	}

	private tearing(sway: { rotX: number; rotY: number }): void {
		const k = clamp01(this.t / SECONDS.tearing);
		this.pack.tear = k * k * (3 - 2 * k);
		this.pack.setOpen(clamp01(k * 5));
		this.burst.position.set(0, this.pack.cutY);
		this.burst.set(
			bell(Math.min(1, k * 1.4)) * 1.1 + 0.25 * k,
			this.clock,
			0.5 + 0.5 * k,
			this.lightColor,
		);
		this.posePack(sway, 1 - k);
		if (k >= 1) this.setPhase('rising');
	}

	private rising(sway: { rotX: number; rotY: number }): void {
		const k = clamp01(this.t / SECONDS.rising);
		const card = this.ensureCard();
		card.visible = true;
		card.scale.set(CARD_IN_PACK);
		card.position.y = lerp(
			this.options.packHeight * 0.04,
			-this.options.packHeight * 0.52,
			easeOutCubic(k),
		);
		this.applyRarity(card, 0, 0);
		this.poseCard({ rotX: sway.rotX * 0.8, rotY: sway.rotY * 1.2 }, Math.PI);
		this.pack.tear = 1;
		this.burst.set(0.25 + 0.2 * (1 - k), this.clock, 1, this.lightColor);
		this.posePack(sway);
		if (k >= 1) this.setPhase('settle');
	}

	private settle(sway: { rotX: number; rotY: number }): void {
		const k = clamp01(this.t / SECONDS.settle);
		const e = easeInOutCubic(k);
		const card = this.ensureCard();
		card.position.y = lerp(-this.options.packHeight * 0.52, 0, e);
		card.scale.set(lerp(CARD_IN_PACK, 1, e));
		this.poseCard(sway, Math.PI, bell(k) * this.options.cardWidth * 0.12);
		this.pack.position.y = easeOutCubic(clamp01(k * 1.5)) * this.viewHeight * 0.9;
		this.pack.setFade(1 - clamp01(k * 1.8));
		this.pack.setOpen(1 - k);
		this.burst.set(0.45 * (1 - k), this.clock, 1);
		this.posePack(sway);
		if (k >= 1) {
			this.pack.visible = false;
			this.burst.set(0, this.clock);
			this.content.setChildIndex(card, this.content.children.length - 2);
			this.teaseStep = -1;
			this.setPhase('tease');
		}
	}

	private tease(sway: { rotX: number; rotY: number }): void {
		const card = this.ensureCard();
		const rank = this.rank();
		const step = Math.min(rank, Math.floor(this.t / SECONDS.teaseBeat));
		const into = this.t / SECONDS.teaseBeat - step;
		if (step !== this.teaseStep) {
			this.teaseStep = step;
			const look = this.look(step);
			if (step > 0) {
				this.flash.tint = look.tint;
				this.flashStrength = 0.18 + 0.08 * step;
				this.cardSparks(look.tint, 16 + step * 10, 520);
			}
			this.onEvent?.({
				type: 'teased',
				index: this.index,
				step,
				rarity: this.options.rarityOrder[step] ?? this.cards[this.index].rarity,
			});
		}
		const punch = bell(Math.min(1, into * 2.2));
		this.applyRarity(card, step, punch);
		if (step > 0) {
			this.burst.position.set(0, 0);
			this.burst.set(punch * 0.5 + 0.12 * step, this.clock, 1, this.look(step).tint);
		}
		this.poseCard(sway, Math.PI, punch * this.options.cardWidth * (step > 0 ? 0.14 : 0.04));
		const beats = rank === 0 ? 0.6 : rank + 1;
		if (this.t >= beats * SECONDS.teaseBeat) this.setPhase('ready');
	}

	private ready(sway: { rotX: number; rotY: number }): void {
		const card = this.ensureCard();
		const rank = this.rank();
		const breathe = 0.5 + 0.5 * Math.sin(this.clock * 4);
		this.applyRarity(card, rank, breathe * 0.35);
		if (rank > 0) this.burst.set(0.12 * rank + 0.05 * breathe, this.clock, 1);
		this.poseCard(sway, Math.PI, breathe * this.options.cardWidth * 0.02);
		if (this.auto && this.t > SECONDS.autoReady) this.flip();
	}

	private flip(): void {
		if (this.phaseValue !== 'ready') return;
		this.flipFrom = Math.PI;
		this.setPhase('flipping');
	}

	private flipping(sway: { rotX: number; rotY: number }): void {
		const k = clamp01(this.t / SECONDS.flipping);
		const ease = easeOutCubic(k) + Math.sin(k * Math.PI) * 0.06;
		this.poseCard(sway, lerp(this.flipFrom, 0, ease), bell(k) * this.options.cardWidth * 0.35);
		if (k >= 1) this.landCard();
	}

	private landCard(): void {
		const rank = this.rank();
		const look = this.look(rank);
		this.burst.position.set(0, 0);
		if (rank > 0) {
			this.flash.tint = look.tint;
			this.flashStrength = 0.2 + 0.12 * rank;
			this.cardSparks(look.tint, 24 + rank * 22, 700 + rank * 120);
		}
		this.onEvent?.({ type: 'revealed', index: this.index, card: this.cards[this.index] });
		this.setPhase('shown');
	}

	private shown(sway: { rotX: number; rotY: number }): void {
		const rank = this.rank();
		const settle = Math.exp(-this.t * 3);
		if (rank > 0) {
			this.burst.set(0.1 * rank + 0.5 * settle, this.clock, 1, this.look(rank).tint);
		} else {
			this.burst.set(0, this.clock);
		}
		this.poseCard(sway, 0);
		if (this.auto && !this.holdOnReveal && this.t > SECONDS.autoShown) this.next();
	}

	private leaving(sway: { rotX: number; rotY: number }): void {
		const k = clamp01(this.t / SECONDS.leaving);
		const card = this.card;
		if (card) {
			card.position.y = -k * k * this.viewHeight;
			card.scale.set(1 - 0.3 * k);
			this.poseCard(sway, k * 1.2);
		}
		this.burst.set(0, this.clock);
		if (k < 1) return;
		if (this.index + 1 < this.cards.length) {
			this.index += 1;
			this.startPack();
			return;
		}
		const count = this.cards.length;
		this.reset();
		this.onEvent?.({ type: 'done', count });
	}

	private cardSparks(color: number, count: number, speed: number): void {
		const { cardWidth, cardHeight } = this.options;
		this.sparks.burst(0, 0, {
			texture: this.sparkTexture,
			color,
			count,
			speed,
			angleMin: 0,
			angleMax: 360,
			width: cardWidth * 0.8,
			height: cardHeight * 0.8,
			gravity: 500,
			life: 0.9,
			size: 0.4,
		});
	}

	private readonly onPointerDown = (event: FederatedPointerEvent): void => {
		const at = this.content.toLocal(event.global);
		if (this.phaseValue === 'armed' && !this.autoCut) {
			this.slicing = true;
			this.cutFrom = this.cutTo = 0;
			this.sliceTo(at.x, at.y, true);
		}
		this.pressed = true;
		this.moved = 0;
		this.lastX = at.x;
		this.lastY = at.y;
	};

	private pressed = false;
	private moved = 0;
	private lastX = 0;
	private lastY = 0;

	private readonly onPointerMove = (event: FederatedPointerEvent): void => {
		const at = this.content.toLocal(event.global);
		const { cardWidth, cardHeight } = this.options;
		this.tilt.aim(at.x / (cardWidth * 0.6), at.y / (cardHeight * 0.6));
		if (!this.pressed) return;
		this.moved += Math.hypot(at.x - this.lastX, at.y - this.lastY);
		this.lastX = at.x;
		this.lastY = at.y;
		if (this.slicing && this.phaseValue === 'armed') this.sliceTo(at.x, at.y, false);
	};

	private readonly onPointerUp = (): void => {
		const tap = this.pressed && this.moved < 12;
		this.pressed = false;
		if (this.slicing) {
			this.slicing = false;
			this.sparks.trailAt(0, 0, false, this.sparkTexture, this.lightColor);
			if (this.phaseValue === 'armed' && this.cutTo - this.cutFrom >= SLICE_KEEP) {
				this.autoCut = true;
				this.t = SECONDS.autoSlice * this.cutTo * 0.8;
			}
		}
		if (!tap) return;
		if (this.phaseValue === 'ready') this.flip();
		else if (this.phaseValue === 'shown' && !this.holdOnReveal) this.next();
	};

	/** Grow the cut to the pointer while it stays near the tear line. */
	private sliceTo(x: number, y: number, first: boolean): void {
		const { packWidth, packHeight } = this.options;
		const lineY = this.pack.y + this.pack.cutY;
		const near = Math.abs(y - lineY) < packHeight * 0.22;
		const u = clamp01(x / packWidth + 0.5);
		const within = Math.abs(x) < packWidth * 0.75;
		if (!near || !within) {
			this.sparks.trailAt(x, y, false, this.sparkTexture, this.lightColor);
			return;
		}
		if (first || this.cutTo <= this.cutFrom) {
			this.cutFrom = u;
			this.cutTo = u + 0.001;
		} else {
			this.cutFrom = Math.min(this.cutFrom, u);
			this.cutTo = Math.max(this.cutTo, u);
		}
		this.sparks.trailAt(
			lerp(-packWidth / 2, packWidth / 2, u),
			this.pack.cutY,
			true,
			this.sparkTexture,
			this.lightColor,
		);
	}
}
