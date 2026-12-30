import { Container, Mesh, MeshGeometry, type Texture } from 'pixi.js';

import type { CardPose } from './CardMesh';
import { perspectiveScale, rotation } from './pose';

export type PackCardsOptions = {
	/** The cards' back: all that is ever seen of them here. */
	back: Texture;
	/** The pack they are in, at rest and face on, in px. */
	width: number;
	height: number;
	/** The tear line's height, in px from the pack's middle. */
	cutY: number;
};

/** The most cards drawn: more than that are in there, but could not be counted anyway. */
const MOST = 12;
/** A card against the pack's width, and its height against its own width. */
const WIDE = 0.76;
const TALL = 1.4;
/** How far the front card's top stands above the tear line, and each one behind above the one in
 *  front of it, against the pack's width. They close up when there are many. */
const PEEK = 0.07;
const STAIR = 0.034;
const STAIRS = 0.2;
/** Each one stands this far to the right of the one in front, against the pack's width. */
const ASIDE = 0.016;
/** Seconds a card takes to slide in or out of sight. */
const SLIDE = 0.24;
/** Rounded top corners, as arcs of this many pieces; the bottom ones are never seen. */
const ROUND = 0.07;
const ARC = 5;

const blend = (from: number, to: number, by: number) => {
	const channel = (shift: number) =>
		Math.round(((from >> shift) & 255) + (((to >> shift) & 255) - ((from >> shift) & 255)) * by);
	return (channel(16) << 16) | (channel(8) << 8) | channel(0);
};

/**
 * The cards still inside a torn pack: the top of each one's back standing out of the opening, one
 * behind the other like stairs, so they can be counted and nothing else is given away. Drawn UNDER
 * the pack, which hides the rest of them, and posed with it. A card that is taken slides up out of
 * the pack and is gone; the one furthest back goes first.
 */
export class PackCards extends Container {
	private readonly cards: Mesh<MeshGeometry>[];
	private readonly outline: Float32Array;
	private readonly size: { width: number; height: number };
	private readonly cutY: number;
	/** How far each card is in the pack, 0 (gone) to 1 (there). */
	private readonly there = new Float32Array(MOST);
	private held = -1;

	constructor({ back, width, height, cutY }: PackCardsOptions) {
		super();
		this.size = { width, height };
		this.cutY = cutY;
		const w = width * WIDE;
		const h = w * TALL;
		const r = w * ROUND;
		// From the top left corner round to the bottom left, about the card's top middle.
		const points: number[] = [];
		for (let i = 0; i <= ARC; i++) {
			const a = Math.PI + (i / ARC) * (Math.PI / 2);
			points.push(-w / 2 + r + Math.cos(a) * r, r + Math.sin(a) * r);
		}
		for (let i = 0; i <= ARC; i++) {
			const a = -Math.PI / 2 + (i / ARC) * (Math.PI / 2);
			points.push(w / 2 - r + Math.cos(a) * r, r + Math.sin(a) * r);
		}
		points.push(w / 2, h, -w / 2, h);
		this.outline = new Float32Array(points);
		const corners = points.length / 2;
		const uvs = new Float32Array(points.length);
		for (let k = 0; k < corners; k++) {
			uvs[k * 2] = points[k * 2] / w + 0.5;
			uvs[k * 2 + 1] = points[k * 2 + 1] / h;
		}
		const indices: number[] = [];
		for (let k = 1; k < corners - 1; k++) indices.push(0, k, k + 1);
		// The furthest back is drawn first.
		this.cards = Array.from({ length: MOST }, () => {
			const geometry = new MeshGeometry({
				positions: new Float32Array(points.length),
				uvs: uvs.slice(),
				indices: new Uint32Array(indices),
			});
			const card = new Mesh({ geometry, texture: back });
			card.visible = false;
			return card;
		});
		for (let i = MOST - 1; i >= 0; i--) this.addChild(this.cards[i]);
	}

	/**
	 * Draw `count` cards in a pack posed as `pose`, `out` (0..1) of the way out of its opening, lit by
	 * `light` in `glow`. `seconds` since the last call move the ones coming and going.
	 */
	update(
		count: number,
		out: number,
		pose: CardPose,
		focal: number,
		seconds: number,
		glow: number,
		light: number,
	): void {
		const held = Math.max(0, Math.min(MOST, Math.round(count)));
		// More of them than before is another pack's worth: they are simply there.
		const fresh = held > this.held;
		this.held = held;
		if (out <= 0 && !fresh && this.there.every((share, i) => share === (i < held ? 1 : 0))) {
			for (const card of this.cards) card.visible = false;
			return;
		}
		const { width } = this.size;
		const stair = width * Math.min(STAIR, STAIRS / Math.max(1, held - 1));
		const [m00, m01, m02, m10, m11, m12, m20, m21, m22] = rotation(pose.rotX, pose.rotY, pose.rotZ);
		const warm = Math.min(1, Math.max(0, light)) * 0.3;
		for (let i = 0; i < MOST; i++) {
			const card = this.cards[i];
			const want = i < held ? 1 : 0;
			const step = seconds / SLIDE;
			this.there[i] = fresh
				? want
				: want > this.there[i]
					? Math.min(1, this.there[i] + step)
					: Math.max(0, this.there[i] - step);
			const there = this.there[i];
			card.visible = there > 0 && out > 0;
			if (!card.visible) continue;
			// Leaving, it runs up out of the pack as it fades.
			const gone = 1 - there;
			const top =
				this.cutY -
				out * (width * PEEK + i * stair) +
				(1 - out) * width * 0.08 -
				gone * gone * width * 0.9;
			const left = (i - (held - 1) / 2) * width * ASIDE;
			const z = 2 + i * 1.5;
			const positions = card.geometry.positions;
			for (let k = 0; k < this.outline.length; k += 2) {
				const x = this.outline[k] + left;
				const y = this.outline[k + 1] + top;
				const wx = m00 * x + m01 * y + m02 * z;
				const wy = m10 * x + m11 * y + m12 * z;
				const wz = m20 * x + m21 * y + m22 * z - pose.lift;
				const q = perspectiveScale(focal, wz);
				positions[k] = wx * q;
				positions[k + 1] = wy * q;
			}
			card.geometry.getBuffer('aPosition').update();
			card.alpha = there;
			// Darker the further back, and warmed by the light from inside.
			const shade = Math.round(255 * (1 - 0.5 * (i / MOST)));
			card.tint = blend((shade << 16) | (shade << 8) | shade, glow, warm);
		}
	}
}
