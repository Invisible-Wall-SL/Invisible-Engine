import type { CardMesh, FoilStyle } from './CardMesh';
import type { PackMesh } from './PackMesh';

const RADIANS = Math.PI / 180;

/** What a timeline keys on a Foil Card (`engine-layout` `FOIL_CARD_KEYS`). Angles in degrees. */
export type FoilCardKeys = Record<
	'flip' | 'tiltX' | 'tiltY' | 'lift' | 'follow' | 'tint' | 'glow' | 'foil' | 'glare',
	number
>;

/** What a timeline keys on a Foil Pack (`engine-layout` `FOIL_PACK_KEYS`). Angles in degrees. */
export type FoilPackKeys = Record<
	| 'tiltX'
	| 'tiltY'
	| 'lift'
	| 'follow'
	| 'guide'
	| 'sliceAt'
	| 'sliceBy'
	| 'cut'
	| 'tear'
	| 'light',
	number
>;

/** A lean to add to a pose, in radians: a {@link PointerLean}'s, scaled by the part's `follow`. */
export type Lean = { rotX: number; rotY: number };
const UPRIGHT: Lean = { rotX: 0, rotY: 0 };

/** Draw a card as its keys say, `time` seconds into the glitter's twinkle. The game's part and the
 *  editor's stage both pose the mesh here, so a keyed card looks the same in the two. */
export function poseFoilCard(
	card: CardMesh,
	keys: FoilCardKeys,
	look: { foil: FoilStyle; foilStrength: number; tint: number; glow: number },
	time: number,
	lean = UPRIGHT,
): void {
	card.pose.rotX = keys.tiltX * RADIANS + lean.rotX * keys.follow;
	card.pose.rotY = (keys.flip + keys.tiltY) * RADIANS + lean.rotY * keys.follow;
	card.pose.lift = keys.lift;
	card.setTint(look.tint, keys.tint);
	card.setGlow(look.glow, keys.glow);
	card.setFoil(look.foil, keys.foil * look.foilStrength, keys.glare);
	card.time = time;
	card.update();
}

/** Draw a pack as its keys say; see {@link poseFoilCard}. */
export function poseFoilPack(
	pack: PackMesh,
	keys: FoilPackKeys,
	look: { inside: number },
	time: number,
	lean = UPRIGHT,
): void {
	pack.pose.rotX = keys.tiltX * RADIANS + lean.rotX * keys.follow;
	pack.pose.rotY = keys.tiltY * RADIANS + lean.rotY * keys.follow;
	pack.pose.lift = keys.lift;
	pack.tear = keys.tear;
	pack.time = time;
	const { sliceAt, sliceBy, cut } = keys;
	const from = Math.min(sliceAt, sliceAt + sliceBy);
	const to = Math.max(sliceAt, sliceAt + sliceBy);
	pack.setSlice(keys.guide, from * (1 - cut), to + (1 - to) * cut);
	pack.setOpen(keys.light, look.inside);
	pack.update();
}
