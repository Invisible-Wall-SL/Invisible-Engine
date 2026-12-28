import { Container, type DestroyOptions } from 'pixi.js';

import { poseFoilPack, type FoilPackKeys, type Lean } from './foilPose';
import { PackMesh, type PackMeshOptions } from './PackMesh';
import { packPlaces, type SpreadRoom } from './packPlaces';
import { defaultSparkTexture, Sparks } from './sparks';

/** How many sparks fly as several packs tear, between them. */
const TEAR_SPARKS = 160;

/** A sealed pack, or several side by side that are cut, torn and lit as one, each with its own sparks:
 *  a lone one takes the effects its component places on it. */
export class PackSpread extends Container {
	private readonly packs: PackMesh[];
	private readonly size: { width: number; height: number };
	private readonly sparks?: Sparks;
	private last = 0;
	private torn = false;

	constructor(options: PackMeshOptions, count = 1) {
		super();
		this.size = { width: options.width, height: options.height };
		this.packs = Array.from({ length: count }, () => new PackMesh(options));
		this.addChild(...this.packs);
		if (count > 1) this.sparks = new Sparks(this.addChild(new Container()));
	}

	/** Draw them as the keys say; see `poseFoilPack`. Without `room` they stand as if it had no end. */
	pose(
		keys: FoilPackKeys,
		look: { light: number; inside: number },
		time: number,
		room: SpreadRoom = { width: Infinity, height: Infinity },
		lean?: Lean,
	): void {
		const places = packPlaces(this.packs.length, this.size, room);
		places.forEach(({ x, y, scale }, i) => {
			const pack = this.packs[i];
			pack.position.set(x, y);
			pack.scale.set(scale);
			poseFoilPack(pack, keys, look, time, lean);
		});
		const tears = keys.tear > 0 && !this.torn;
		this.torn = keys.tear > 0;
		if (tears)
			places.forEach(({ x, y, scale }, i) => {
				this.sparks?.burst(x, y + this.packs[i].cutY * scale, {
					texture: defaultSparkTexture(),
					color: look.light,
					count: Math.round(TEAR_SPARKS / places.length),
					speed: 1100 * scale,
					angleMin: 200,
					angleMax: 340,
					width: this.size.width * scale * 0.9,
					height: 8,
					gravity: 1200,
					life: 1,
				});
			});
		this.sparks?.update(Math.max(0, time - this.last));
		this.last = time;
	}

	override destroy(options?: DestroyOptions): void {
		this.sparks?.clear();
		super.destroy(options);
	}
}
