import { FOIL_CARD_KEYS, FOIL_PACK_KEYS } from './codedPartParams';
import { PACK_REVEAL_DEFAULTS, PACK_REVEAL_FOILS, type PackRevealFoil } from './packRevealLook';
import type { ComponentParam } from './types';

/**
 * What a Foil Card and a Foil Pack look like (`docs/design/pack-template.md` S1): the params of the
 * built-in components and the one reading of them, by the parts in the game and by the editor's
 * stage. What MOVES on them is not here: those are the parts' keyable parameters.
 */
export const FOIL_CARD_PARAMS: ComponentParam[] = [
	{ key: 'frontImage', kind: 'image', label: 'face art' },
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
	{ key: 'tintColor', kind: 'color', default: 0xffffff, label: 'tint of the back' },
	{ key: 'glowColor', kind: 'color', default: 0xffffff, label: 'glow of the back and edge' },
];

/** The original pack page's proportions. The slots' pack reveal keeps its own. */
const FOIL_PACK_SIZE = { width: 380, height: 669 };

export const FOIL_PACK_PARAMS: ComponentParam[] = [
	{ key: 'packImage', kind: 'image', label: 'wrapper art' },
	{ key: 'packWidth', kind: 'number', default: FOIL_PACK_SIZE.width, label: 'width' },
	{ key: 'packHeight', kind: 'number', default: FOIL_PACK_SIZE.height, label: 'height' },
	{
		key: 'lightColor',
		kind: 'color',
		default: PACK_REVEAL_DEFAULTS.lightColor,
		label: 'light from the opening',
	},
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
	backImage?: string;
	foilMaskImage?: string;
	width: number;
	height: number;
	radius: number;
	foil: PackRevealFoil;
	tint: number;
	glow: number;
}

export function readFoilCardLook(param: ReadParam): FoilCardLook {
	const { text, number } = readers(param);
	const foil = PACK_REVEAL_FOILS.find((f) => f === param('foilStyle')) ?? 'holo';
	return {
		frontImage: text('frontImage'),
		backImage: text('backImage'),
		foilMaskImage: text('foilMaskImage'),
		width: number('cardWidth', PACK_REVEAL_DEFAULTS.cardWidth, 1),
		height: number('cardHeight', PACK_REVEAL_DEFAULTS.cardHeight, 1),
		radius: number('cardRadius', PACK_REVEAL_DEFAULTS.cardRadius),
		foil,
		tint: number('tintColor', 0xffffff),
		glow: number('glowColor', 0xffffff),
	};
}

export interface FoilPackLook {
	packImage?: string;
	width: number;
	height: number;
	light: number;
}

export function readFoilPackLook(param: ReadParam): FoilPackLook {
	const { text, number } = readers(param);
	return {
		packImage: text('packImage'),
		width: number('packWidth', FOIL_PACK_SIZE.width, 1),
		height: number('packHeight', FOIL_PACK_SIZE.height, 1),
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
