import type { EffectParam } from 'engine-fx';

/**
 * CODED PARTS WITH KEYABLE PARAMETERS (`docs/design/pack-template.md` S1). A coded part (a `bind`
 * node) listed here is animated like a placed effect: its parameters take `fx:<id>` timeline channels
 * and `fxParam` value bindings, rest at the node's own `bind.props`, and reach the part as one
 * `driven` getter it reads every frame. So a component's timelines and state machine pose it, and it
 * holds no sequence of its own.
 */
const number = <const Id extends string>(
	id: Id,
	rest: number,
	min: number,
	max: number,
	note: string,
): EffectParam & { id: Id; default: number } => ({
	id,
	kind: 'number',
	default: rest,
	min,
	max,
	note,
	drives: [],
});

const POSE = [
	number('tiltX', 0, -90, 90, 'Leans the top toward or away from the player, in degrees.'),
	number('tiltY', 0, -90, 90, 'Turns the sides toward or away from the player, in degrees.'),
	number('lift', 0, -400, 800, 'Brings it closer to the player, in pixels.'),
	number(
		'follow',
		0,
		0,
		1,
		'How much it leans toward the pointer, or as the phone is tilted, and sways when neither moves.',
	),
];

/** The Foil Card's: 0 degrees of `flip` is the face, 180 the back. */
export const FOIL_CARD_KEYS = [
	number('flip', 0, -720, 720, 'Turns the card over, in degrees: 0 is the face, 180 the back.'),
	...POSE,
	number('tint', 0, 0, 1, 'How much of the tint colour covers the back.'),
	number('glow', 0, 0, 1, 'How strongly the back and edge glow.'),
	number('foil', 1, 0, 1, 'How strongly the foil shows on the face.'),
	number('glare', 0.8, 0, 1, 'The soft highlight that moves as the card tilts.'),
];

/**
 * The Foil Pack's: `cut` runs along the tear line, then `tear` peels the strip off. A slice the
 * player drags is `sliceAt` and `sliceBy`; `cut` finishes it from wherever it is.
 */
export const FOIL_PACK_KEYS = [
	...POSE,
	number('guide', 0, 0, 1, 'How visible the dotted line to slice along is.'),
	number('sliceAt', 0, 0, 1, 'Where a dragged slice starts: 0 is the left edge, 1 the right.'),
	number('sliceBy', 0, -1, 1, 'How far the slice was dragged: 1 is the pack’s width to the right.'),
	number('cut', 0, 0, 1, 'How far the glowing cut has run across the pack.'),
	number('tear', 0, 0, 1, 'How far the torn strip has flown off.'),
	number('light', 0, 0, 1, 'The light pouring out of the opening.'),
];

/** The Foil Light's: rays and a halo, for behind a pack or a card. */
export const FOIL_LIGHT_KEYS = [
	number('strength', 0.34, 0, 2, 'How bright the rays are.'),
	number('reach', 0.6, 0, 1, 'How far the rays run.'),
	number('halo', 0.7, 0, 1, 'The soft round glow around the middle.'),
];

export const CODED_PART_PARAMS: Readonly<Record<string, readonly EffectParam[]>> = {
	FoilCardPart: FOIL_CARD_KEYS,
	FoilPackPart: FOIL_PACK_KEYS,
	FoilLightPart: FOIL_LIGHT_KEYS,
};
