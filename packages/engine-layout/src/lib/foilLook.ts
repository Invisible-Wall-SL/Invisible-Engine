import { FOIL_CARD_KEYS, FOIL_LIGHT_KEYS, FOIL_PACK_KEYS } from './codedPartParams';
import { PACK_REVEAL_DEFAULTS, PACK_REVEAL_FOILS, type PackRevealFoil } from './packRevealLook';
import type { ComponentParam } from './types';

/**
 * What a Foil Card, a Foil Pack and a Foil Light look like (`docs/design/pack-template.md` S1): the params of the
 * built-in components and the one reading of them, by the parts in the game and by the editor's
 * stage. What MOVES on them is not here: those are the parts' keyable parameters.
 */
export const FOIL_CARD_PARAMS: ComponentParam[] = [
	{ key: 'frontImage', kind: 'image', label: 'face art' },
	{ key: 'name', kind: 'string', label: 'name printed on a card with no face art' },
	{ key: 'backImage', kind: 'image', label: 'back art' },
	{ key: 'foilMaskImage', kind: 'image', label: 'where the foil shows (white)' },
	{ key: 'cardWidth', kind: 'number', default: PACK_REVEAL_DEFAULTS.cardWidth, label: 'width' },
	{ key: 'cardHeight', kind: 'number', default: PACK_REVEAL_DEFAULTS.cardHeight, label: 'height' },
	{
		key: 'cardRadius',
		kind: 'number',
		default: PACK_REVEAL_DEFAULTS.cardRadius,
		label: 'corner radius',
	},
	{
		key: 'foilStyle',
		kind: 'string',
		options: [...PACK_REVEAL_FOILS],
		default: 'holo',
		label: 'foil on the face',
	},
	{ key: 'foilStrength', kind: 'number', default: 1, label: 'how strong its foil is (0 to 1)' },
	{ key: 'tintColor', kind: 'color', default: 0xffffff, label: 'tint of the back' },
	{ key: 'glowColor', kind: 'color', default: 0xffffff, label: 'glow of the back and edge' },
];

/** The original pack page's proportions. The slots' pack reveal keeps its own. */
const FOIL_PACK_SIZE = { width: 380, height: 669 };

/** The most packs one Foil Pack draws. */
const MOST_PACKS_SHOWN = 10;

export const FOIL_PACK_PARAMS: ComponentParam[] = [
	{ key: 'packImage', kind: 'image', label: 'wrapper art (unset: printed in the light’s colour)' },
	{ key: 'title', kind: 'string', label: 'printed name' },
	{ key: 'price', kind: 'string', label: 'printed price' },
	{ key: 'description', kind: 'string', label: 'printed line' },
	{ key: 'mystery', kind: 'boolean', label: 'print the mystery wrapper' },
	{ key: 'packWidth', kind: 'number', default: FOIL_PACK_SIZE.width, label: 'width' },
	{ key: 'packHeight', kind: 'number', default: FOIL_PACK_SIZE.height, label: 'height' },
	{
		key: 'lightColor',
		kind: 'color',
		default: PACK_REVEAL_DEFAULTS.lightColor,
		label: 'light from the opening',
	},
	{ key: 'insideColor', kind: 'color', label: 'light from inside (unset: the light’s colour)' },
	{
		key: 'packsShown',
		kind: 'number',
		default: 1,
		label: `packs fanned out, one behind the other (1 to ${MOST_PACKS_SHOWN})`,
	},
	{
		key: 'cardsInside',
		kind: 'number',
		default: 0,
		label: 'cards standing out of each pack once it is torn',
	},
	{ key: 'cardBackImage', kind: 'image', label: 'back of the cards inside (unset: printed)' },
	{ key: 'roomWidth', kind: 'number', label: 'room for several: width' },
	{ key: 'roomHeight', kind: 'number', label: 'room for several: height' },
	{ key: 'tallRoomWidth', kind: 'number', label: 'room for several: width, portrait' },
	{ key: 'tallRoomHeight', kind: 'number', label: 'room for several: height, portrait' },
];

export const FOIL_LIGHT_PARAMS: ComponentParam[] = [
	{
		key: 'lightColor',
		kind: 'color',
		default: PACK_REVEAL_DEFAULTS.lightColor,
		label: 'colour',
	},
	{ key: 'lightSize', kind: 'number', default: 1400, label: 'size' },
];

type ReadParam = (key: string) => unknown;

const readers = (param: ReadParam) => ({
	text: (key: string): string | undefined => {
		const raw = param(key);
		return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
	},
	/** A finite number of at least `min`, else `rest`. */
	number: (key: string, rest: number, min = 0): number => {
		const raw = param(key);
		return typeof raw === 'number' && Number.isFinite(raw) && raw >= min ? raw : rest;
	},
});

export interface FoilCardLook {
	frontImage?: string;
	name: string;
	backImage?: string;
	foilMaskImage?: string;
	width: number;
	height: number;
	radius: number;
	foil: PackRevealFoil;
	foilStrength: number;
	tint: number;
	glow: number;
}

export function readFoilCardLook(param: ReadParam): FoilCardLook {
	const { text, number } = readers(param);
	const foil = PACK_REVEAL_FOILS.find((f) => f === param('foilStyle')) ?? 'holo';
	return {
		frontImage: text('frontImage'),
		name: text('name') ?? '',
		backImage: text('backImage'),
		foilMaskImage: text('foilMaskImage'),
		width: number('cardWidth', PACK_REVEAL_DEFAULTS.cardWidth, 1),
		height: number('cardHeight', PACK_REVEAL_DEFAULTS.cardHeight, 1),
		radius: number('cardRadius', PACK_REVEAL_DEFAULTS.cardRadius),
		foil,
		foilStrength: number('foilStrength', 1),
		tint: number('tintColor', 0xffffff),
		glow: number('glowColor', 0xffffff),
	};
}

export interface FoilPackLook {
	packImage?: string;
	/** What is printed when there is no `packImage`. */
	title: string;
	price: string;
	tagline: string;
	mystery: boolean;
	width: number;
	height: number;
	light: number;
	/** What pours out once it is open. */
	inside: number;
	/** The back of the cards inside it. */
	cardBackImage?: string;
}

export function readFoilPackLook(param: ReadParam): FoilPackLook {
	const { text, number } = readers(param);
	const light = number('lightColor', PACK_REVEAL_DEFAULTS.lightColor);
	return {
		packImage: text('packImage'),
		title: text('title') ?? '',
		price: text('price') ?? '',
		tagline: text('description') ?? '',
		mystery: Boolean(param('mystery')),
		width: number('packWidth', FOIL_PACK_SIZE.width, 1),
		height: number('packHeight', FOIL_PACK_SIZE.height, 1),
		light,
		inside: number('insideColor', light),
		cardBackImage: text('cardBackImage'),
	};
}

/** How many packs one Foil Pack draws fanned out, the room they share (none given ⇒ as much as they
 *  take) and how many cards stand out of each once torn. Apart from the look, which each of them has. */
export function readFoilPackSpread(
	param: ReadParam,
	portrait = false,
): { count: number; room: { width: number; height: number }; cardsInside: number } {
	const { number } = readers(param);
	const room = (side: 'Width' | 'Height') => {
		const wide = number(`room${side}`, Infinity, 1);
		return portrait ? number(`tallRoom${side}`, wide, 1) : wide;
	};
	return {
		count: Math.min(Math.round(number('packsShown', 1, 1)), MOST_PACKS_SHOWN),
		room: { width: room('Width'), height: room('Height') },
		cardsInside: Math.round(number('cardsInside', 0)),
	};
}

/** What a pack's mesh is made from and keeps for life: another key means another mesh. */
export const foilPackShape = (look: FoilPackLook, count = 1): string =>
	JSON.stringify([
		count,
		look.width,
		look.height,
		look.cardBackImage,
		...(look.packImage
			? [look.packImage]
			: [look.title, look.price, look.tagline, look.mystery, look.light]),
	]);

/** The same for a card. */
export const foilCardShape = (look: FoilCardLook): string =>
	JSON.stringify([
		look.frontImage ?? `name:${look.name}`,
		look.backImage,
		look.foilMaskImage,
		look.width,
		look.height,
		look.radius,
	]);

export interface FoilLightLook {
	size: number;
	light: number;
}

export function readFoilLightLook(param: ReadParam): FoilLightLook {
	const { number } = readers(param);
	return {
		size: number('lightSize', 1400, 1),
		light: number('lightColor', PACK_REVEAL_DEFAULTS.lightColor),
	};
}

type KeyId<T extends readonly { id: string }[]> = T[number]['id'];
/** Every keyable parameter's value: what drives the part now, else its rest. */
const keyValues =
	<T extends readonly { id: string; default: number }[]>(keys: T) =>
	(driven: Readonly<Record<string, unknown>> | undefined): Record<KeyId<T>, number> =>
		Object.fromEntries(
			keys.map(({ id, default: rest }) => {
				const value = driven?.[id];
				return [id, typeof value === 'number' ? value : rest];
			}),
		) as Record<KeyId<T>, number>;

export const foilCardKeys = keyValues(FOIL_CARD_KEYS);
export const foilPackKeys = keyValues(FOIL_PACK_KEYS);
export const foilLightKeys = keyValues(FOIL_LIGHT_KEYS);
