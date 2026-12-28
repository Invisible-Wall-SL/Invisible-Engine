import { Color, Container, Sprite, Texture } from 'pixi.js';

import { LightBurst } from './LightBurst';

/** What a timeline keys on a Foil Light (`engine-layout` `FOIL_LIGHT_KEYS`). */
export type FoilLightKeys = Record<'strength' | 'reach' | 'halo', number>;

let halo: Texture | undefined;
/** A soft round glow, white: the light tints it. Painted once. */
const haloTexture = (): Texture => {
	if (halo) return halo;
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
	halo = Texture.from(canvas);
	return halo;
};

/** How fast the light turns to another colour, per second. */
const TURN = 9;

/** The light behind a pack or a card: a soft halo and slowly turning rays, `size` px across. */
export class PackLight extends Container {
	private readonly halo: Sprite;
	private readonly burst: LightBurst;
	private readonly shown = { r: 0, g: 0, b: 0 };
	private lit = false;
	private last = 0;

	constructor(private readonly size: number) {
		super();
		this.halo = new Sprite(haloTexture());
		this.halo.anchor.set(0.5);
		this.halo.blendMode = 'add';
		this.burst = new LightBurst(size);
		this.addChild(this.halo, this.burst);
	}

	/** Light it as its keys say, `time` seconds in. It glides to a new `color`. */
	pose({ strength, reach, halo }: FoilLightKeys, color: number, time: number): void {
		const to = Color.shared.setValue(color);
		const share = this.lit ? 1 - Math.exp(-Math.max(0, time - this.last) * TURN) : 1;
		this.lit = true;
		this.last = time;
		this.shown.r += (to.red - this.shown.r) * share;
		this.shown.g += (to.green - this.shown.g) * share;
		this.shown.b += (to.blue - this.shown.b) * share;
		const { r, g, b } = this.shown;
		const now = Color.shared.setValue([r, g, b]).toNumber();
		this.burst.set(strength, time, reach, now);
		this.halo.width = this.halo.height = this.size * (0.8 + 0.03 * Math.sin(time * 1.4));
		this.halo.tint = now;
		this.halo.alpha = Math.min(1, Math.max(0, halo));
	}
}
