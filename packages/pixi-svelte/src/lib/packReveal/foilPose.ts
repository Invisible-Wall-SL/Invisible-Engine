import type { CardMesh, FoilStyle } from './CardMesh';
import type { PackMesh } from './PackMesh';

const RADIANS = Math.PI / 180;

/** What a timeline keys on a Foil Card (`engine-layout` `FOIL_CARD_KEYS`). Angles in degrees. */
export type FoilCardKeys = Record<
	'flip' | 'tiltX' | 'tiltY' | 'lift' | 'tint' | 'glow' | 'foil' | 'glare',
	number
>;

/** What a timeline keys on a Foil Pack (`engine-layout` `FOIL_PACK_KEYS`). Angles in degrees. */
export type FoilPackKeys = Record<
	'tiltX' | 'tiltY' | 'lift' | 'guide' | 'cut' | 'tear' | 'light',
	number
>;

/** Draw a card as its keys say, `time` seconds into the glitter's twinkle. The game's part and the
 *  editor's stage both pose the mesh here, so a keyed card looks the same in the two. */
export function poseFoilCard(
	card: CardMesh,
	keys: FoilCardKeys,
	look: { foil: FoilStyle; tint: number; glow: number },
	time: number,
): void {
	card.pose.rotX = keys.tiltX * RADIANS;
	card.pose.rotY = (keys.flip + keys.tiltY) * RADIANS;
	card.pose.lift = keys.lift;
	card.setTint(look.tint, keys.tint);
	card.setGlow(look.glow, keys.glow);
	card.setFoil(look.foil, keys.foil, keys.glare);
	card.time = time;
	card.update();
}

/** Draw a pack as its keys say; see {@link poseFoilCard}. */
export function poseFoilPack(
	pack: PackMesh,
	keys: FoilPackKeys,
	look: { light: number },
	time: number,
): void {
	pack.pose.rotX = keys.tiltX * RADIANS;
	pack.pose.rotY = keys.tiltY * RADIANS;
	pack.pose.lift = keys.lift;
	pack.tear = keys.tear;
	pack.time = time;
	pack.setSlice(keys.guide, 0, keys.cut);
	pack.setOpen(keys.light, look.light);
	pack.update();
}
