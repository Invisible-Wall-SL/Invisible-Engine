import type { ComponentParam } from './types';

/**
 * THE PACK REVEAL'S LOOK (`docs/design/pack-reveal.md`) — the params of the `packReveal` component
 * and the one reading of them its coded part (`apps/lines` `PackRevealPart`) uses.
 *
 * The rarity ladder is `PACK_REVEAL_RARITY_SLOTS` fixed slots, lowest first: a card's `rarity` picks
 * the slot whose id it equals, and the tease climbs the slots up to it. A slot with a cleared id is
 * left out of the ladder.
 */
export const PACK_REVEAL_RARITY_SLOTS = 5;

export const PACK_REVEAL_FOILS = ['none', 'holo', 'glitter', 'metal'] as const;
export type PackRevealFoil = (typeof PACK_REVEAL_FOILS)[number];

export interface PackRevealRarity {
	id: string;
	tint: number;
	tintAmount: number;
	glow: number;
	foil: PackRevealFoil;
}

const RARITY_DEFAULTS: PackRevealRarity[] = [
	{ id: 'common', tint: 0xc9ced8, tintAmount: 0.25, glow: 0, foil: 'none' },
	{ id: 'uncommon', tint: 0x3b7bff, tintAmount: 0.7, glow: 0.35, foil: 'glitter' },
	{ id: 'rare', tint: 0xffc23a, tintAmount: 0.75, glow: 0.55, foil: 'metal' },
	{ id: 'epic', tint: 0xb04dff, tintAmount: 0.8, glow: 0.8, foil: 'holo' },
	{ id: 'legendary', tint: 0xff4d6a, tintAmount: 0.85, glow: 1, foil: 'holo' },
];

const rarityParams = (slot: number): ComponentParam[] => {
	const group = `Rarity ${slot + 1}`;
	const rarity = RARITY_DEFAULTS[slot];
	return [
		{ key: `rarity${slot + 1}Id`, kind: 'string', default: rarity.id, group, label: 'id' },
		{ key: `rarity${slot + 1}Tint`, kind: 'color', default: rarity.tint, group, label: 'colour' },
		{
			key: `rarity${slot + 1}TintAmount`,
			kind: 'number',
			default: rarity.tintAmount,
			group,
			label: 'colour on the back, 0–1',
		},
		{
			key: `rarity${slot + 1}Glow`,
			kind: 'number',
			default: rarity.glow,
			group,
			label: 'glow, 0–1',
		},
		{
			key: `rarity${slot + 1}Foil`,
			kind: 'string',
			options: [...PACK_REVEAL_FOILS],
			default: rarity.foil,
			group,
			label: 'foil on the face',
		},
	];
};

export const PACK_REVEAL_DEFAULTS = {
	name: 'packReveal',
	areaWidth: 900,
	areaHeight: 900,
	packWidth: 380,
	packHeight: 560,
	cardWidth: 360,
	cardHeight: 504,
	cardRadius: 18,
	lightColor: 0xffe2a8,
};

export const PACK_REVEAL_PARAMS: ComponentParam[] = [
	{ key: 'name', kind: 'string', default: PACK_REVEAL_DEFAULTS.name },
	{ key: 'areaWidth', kind: 'number', default: PACK_REVEAL_DEFAULTS.areaWidth },
	{ key: 'areaHeight', kind: 'number', default: PACK_REVEAL_DEFAULTS.areaHeight },
	{ key: 'packImage', kind: 'image', group: 'Pack', label: 'wrapper art' },
	{
		key: 'packWidth',
		kind: 'number',
		default: PACK_REVEAL_DEFAULTS.packWidth,
		group: 'Pack',
		label: 'width',
	},
	{
		key: 'packHeight',
		kind: 'number',
		default: PACK_REVEAL_DEFAULTS.packHeight,
		group: 'Pack',
		label: 'height',
	},
	{
		key: 'lightColor',
		kind: 'color',
		default: PACK_REVEAL_DEFAULTS.lightColor,
		group: 'Pack',
		label: 'light from the opening',
	},
	{ key: 'cardBackImage', kind: 'image', group: 'Card', label: 'back art' },
	{
		key: 'cardWidth',
		kind: 'number',
		default: PACK_REVEAL_DEFAULTS.cardWidth,
		group: 'Card',
		label: 'width',
	},
	{
		key: 'cardHeight',
		kind: 'number',
		default: PACK_REVEAL_DEFAULTS.cardHeight,
		group: 'Card',
		label: 'height',
	},
	{
		key: 'cardRadius',
		kind: 'number',
		default: PACK_REVEAL_DEFAULTS.cardRadius,
		group: 'Card',
		label: 'corner radius',
	},
	...Array.from({ length: PACK_REVEAL_RARITY_SLOTS }, (_, slot) => rarityParams(slot)).flat(),
];

export interface PackRevealLook {
	/** What a Flow `packRevealOpen` names it by. */
	name: string;
	areaWidth: number;
	areaHeight: number;
	packImage?: string;
	cardBackImage?: string;
	packWidth: number;
	packHeight: number;
	cardWidth: number;
	cardHeight: number;
	cardRadius: number;
	lightColor: number;
	/** The ladder, lowest first. Never empty. */
	rarities: PackRevealRarity[];
}

/**
 * Read the look off an instance's resolved params. A cleared or nonsense value reads as the
 * default; a rarity slot with a cleared id drops out, and a ladder emptied that way is the default
 * ladder's first step.
 */
export function readPackRevealLook(param: (key: string) => unknown): PackRevealLook {
	const str = (key: string): string | undefined => {
		const value = param(key);
		return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
	};
	const num = (key: string): number | undefined => {
		const value = param(key);
		return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
	};
	const positive = (key: string, fallback: number): number => {
		const value = num(key);
		return value !== undefined && value > 0 ? value : fallback;
	};
	const share = (key: string, fallback: number): number =>
		Math.max(0, Math.min(1, num(key) ?? fallback));

	const rarities: PackRevealRarity[] = [];
	for (let slot = 0; slot < PACK_REVEAL_RARITY_SLOTS; slot++) {
		const fallback = RARITY_DEFAULTS[slot];
		const rawId = param(`rarity${slot + 1}Id`);
		const id = rawId === undefined ? fallback.id : str(`rarity${slot + 1}Id`);
		if (!id || rarities.some((rarity) => rarity.id === id)) continue;
		const foil = param(`rarity${slot + 1}Foil`);
		rarities.push({
			id,
			tint: num(`rarity${slot + 1}Tint`) ?? fallback.tint,
			tintAmount: share(`rarity${slot + 1}TintAmount`, fallback.tintAmount),
			glow: share(`rarity${slot + 1}Glow`, fallback.glow),
			foil: PACK_REVEAL_FOILS.includes(foil as PackRevealFoil)
				? (foil as PackRevealFoil)
				: fallback.foil,
		});
	}
	if (rarities.length === 0) rarities.push({ ...RARITY_DEFAULTS[0] });

	return {
		name: str('name') ?? PACK_REVEAL_DEFAULTS.name,
		areaWidth: positive('areaWidth', PACK_REVEAL_DEFAULTS.areaWidth),
		areaHeight: positive('areaHeight', PACK_REVEAL_DEFAULTS.areaHeight),
		packImage: str('packImage'),
		cardBackImage: str('cardBackImage'),
		packWidth: positive('packWidth', PACK_REVEAL_DEFAULTS.packWidth),
		packHeight: positive('packHeight', PACK_REVEAL_DEFAULTS.packHeight),
		cardWidth: positive('cardWidth', PACK_REVEAL_DEFAULTS.cardWidth),
		cardHeight: positive('cardHeight', PACK_REVEAL_DEFAULTS.cardHeight),
		cardRadius: Math.max(0, num('cardRadius') ?? PACK_REVEAL_DEFAULTS.cardRadius),
		lightColor: num('lightColor') ?? PACK_REVEAL_DEFAULTS.lightColor,
		rarities,
	};
}
