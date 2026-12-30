import { Container, type DestroyOptions, type Texture } from 'pixi.js';

import { poseFoilPack, type FoilPackKeys, type Lean } from './foilPose';
import { PackCards } from './PackCards';
import { PackMesh, type PackMeshOptions } from './PackMesh';
import { packPlaces, type SpreadRoom } from './packPlaces';
import { defaultSparkTexture, Sparks } from './sparks';

/** How many sparks fly as several packs tear, between them. */
const TEAR_SPARKS = 160;
/** How much of the tear has passed before the last pack of a fan starts its own: the rip runs through
 *  them from the front one back. */
const RIPPLE = 0.3;
/** How far the strip has flown before the cards inside stand all the way out. */
const CARDS_OUT = { from: 0.15, to: 0.7 };
const DEGREES = 180 / Math.PI;

const smoothstep = (a: number, b: number, x: number) => {
	const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** A sealed pack, or several fanned out one behind the other that are cut, torn and lit as one, each
 *  with its own sparks: a lone one takes the effects its component places on it. Once torn, the cards
 *  inside (`cardBack` given) stand out of each one's opening. */
export class PackSpread extends Container {
	private readonly packs: PackMesh[];
	private readonly cards: PackCards[] = [];
	private readonly size: { width: number; height: number };
	private readonly sparks?: Sparks;
	private last = 0;
	private torn = false;

	constructor(options: PackMeshOptions, count = 1, cardBack?: Texture) {
		super();
		this.size = { width: options.width, height: options.height };
		this.packs = Array.from({ length: count }, () => new PackMesh(options));
		// The first stands in front.
		for (let i = count - 1; i >= 0; i--) {
			const pack = this.packs[i];
			if (cardBack)
				this.cards[i] = this.addChild(
					new PackCards({ back: cardBack, ...this.size, cutY: pack.cutY }),
				);
			this.addChild(pack);
		}
		if (count > 1) this.sparks = new Sparks(this.addChild(new Container()));
	}

	/** Draw them as the keys say, each holding `cardsInside` cards; see `poseFoilPack`. Without `room`
	 *  they stand as if it had no end. */
	pose(
		keys: FoilPackKeys,
		look: { light: number; inside: number },
		time: number,
		room: SpreadRoom = { width: Infinity, height: Infinity },
		lean?: Lean,
		cardsInside = 0,
	): void {
		const count = this.packs.length;
		const places = packPlaces(count, this.size, room);
		const seconds = Math.max(0, time - this.last);
		this.last = time;
		places.forEach(({ x, y, scale, turn }, i) => {
			const pack = this.packs[i];
			pack.position.set(x, y);
			pack.scale.set(scale);
			pack.pose.rotZ = turn;
			const behind = count > 1 ? i / (count - 1) : 0;
			const tear = Math.max(0, Math.min(1, keys.tear * (1 + RIPPLE) - RIPPLE * behind));
			poseFoilPack(pack, tear === keys.tear ? keys : { ...keys, tear }, look, time, lean);
			const cards = this.cards[i];
			if (!cards) return;
			cards.position.set(x, y);
			cards.scale.set(scale);
			cards.update(
				cardsInside,
				smoothstep(CARDS_OUT.from, CARDS_OUT.to, tear),
				pack.pose,
				pack.focal * Math.max(this.size.width, this.size.height),
				seconds,
				look.inside,
				keys.light,
			);
		});
		const tears = keys.tear > 0 && !this.torn;
		this.torn = keys.tear > 0;
		if (tears)
			places.forEach(({ x, y, scale, turn }, i) => {
				const down = this.packs[i].cutY * scale;
				this.sparks?.burst(x - Math.sin(turn) * down, y + Math.cos(turn) * down, {
					texture: defaultSparkTexture(),
					color: look.light,
					count: Math.round(TEAR_SPARKS / places.length),
					speed: 1100 * scale,
					angleMin: 200 + turn * DEGREES,
					angleMax: 340 + turn * DEGREES,
					width: this.size.width * scale * 0.9,
					height: 8,
					gravity: 1200,
					life: 1,
				});
			});
		this.sparks?.update(seconds);
	}

	override destroy(options?: DestroyOptions): void {
		this.sparks?.clear();
		super.destroy(options);
	}
}
