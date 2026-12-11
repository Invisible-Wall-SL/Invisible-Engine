/**
 * Everything Pack Rip draws that an artist owns: per-tier pack art and colours, the card back, the
 * mystery pack's wrapper, the rarity ladder's looks, the page's colours and words. A project supplies
 * a partial theme (JSON) and `resolveTheme` fills the rest from `DEFAULT_THEME`; an unset wrapper or
 * back is painted from the tier's colour (`art.ts`), so a theme with no images still plays.
 */

export type FoilLook = 'none' | 'holo' | 'glitter' | 'metal';

export type RarityTheme = {
	id: string;
	label: string;
	/** The card back's tease colour and the badge colour, `#rrggbb`. */
	color: string;
	foil: FoilLook;
	/** 0..1: how strongly the back glows on the tease. */
	glow: number;
};

export type TierTheme = {
	/** `#rrggbb`: the tier's accent, its pack wrapper and the light that pours out. */
	color: string;
	/** URL of the pack wrapper art (300:440, the whole front, seals included); unset ⇒ painted from `color`. */
	packArt?: string;
	/** A line printed on the shelf and the painted wrapper. */
	tagline?: string;
};

export type PackRipTheme = {
	title: string;
	eyebrow: string;
	/** `Intl.NumberFormat` currency and locale. */
	currency: string;
	locale: string;
	colors: {
		background: string;
		panel: string;
		line: string;
		text: string;
		muted: string;
		/** The mystery pack's colour: a won pack before it shows its tier. */
		wildcard: string;
		positive: string;
	};
	/** URL of the card back (255:361); unset ⇒ painted. */
	cardBack?: string;
	/** URL of the mystery pack's wrapper (300:440); unset ⇒ painted from `colors.wildcard`. */
	mysteryPackArt?: string;
	tiers: Record<string, TierTheme>;
	/** Lowest to highest. The tease climbs this ladder up to the card's own rarity. */
	rarities: RarityTheme[];
	words: {
		rip: string;
		sliceHint: string;
		flipHint: string;
		wildcard: string;
		wildcardFound: string;
		bonusPack: string;
		openNext: string;
		budget: string;
		ripAnother: string;
		backToPacks: string;
		yourPacks: string;
		collection: string;
	};
};

export type ThemeOverride = Partial<Omit<PackRipTheme, 'colors' | 'words' | 'tiers'>> & {
	colors?: Partial<PackRipTheme['colors']>;
	words?: Partial<PackRipTheme['words']>;
	tiers?: Record<string, Partial<TierTheme>>;
};

export const DEFAULT_THEME: PackRipTheme = {
	title: 'PACK LAB',
	eyebrow: 'Open a pack · uncover what is inside',
	currency: 'EUR',
	locale: 'en-IE',
	colors: {
		background: '#050508',
		panel: '#12131c',
		line: '#2a2c3a',
		text: '#f4f5ff',
		muted: '#a1a8bc',
		wildcard: '#b49aff',
		positive: '#73e8bd',
	},
	tiers: {
		core: { color: '#69d7cc', tagline: 'Starter pull' },
		rare: { color: '#78aaff', tagline: 'Better odds' },
		epic: { color: '#b49aff', tagline: 'Big swings' },
		mythic: { color: '#ff9db7', tagline: 'High roller' },
		apex: { color: '#ffd382', tagline: 'Top shelf' },
	},
	rarities: [
		{ id: 'common', label: 'Common', color: '#c9ced8', foil: 'none', glow: 0 },
		{ id: 'uncommon', label: 'Uncommon', color: '#4f8dff', foil: 'glitter', glow: 0.35 },
		{ id: 'rare', label: 'Rare', color: '#ffc23a', foil: 'metal', glow: 0.55 },
		{ id: 'epic', label: 'Epic', color: '#b04dff', foil: 'holo', glow: 0.8 },
		{ id: 'legendary', label: 'Legendary', color: '#ff5a7a', foil: 'holo', glow: 1 },
	],
	words: {
		rip: 'Rip pack',
		sliceHint: 'Slice to open',
		flipHint: 'Tap the card to flip',
		wildcard: 'Mystery pack',
		wildcardFound: 'Bonus pack',
		bonusPack: 'pack',
		openNext: 'Open next pack',
		budget: 'reward',
		ripAnother: 'Rip another',
		backToPacks: 'All packs',
		yourPacks: 'Your packs',
		collection: 'Collection',
	},
};

export const resolveTheme = (override: ThemeOverride = {}): PackRipTheme => {
	const tiers: Record<string, TierTheme> = { ...DEFAULT_THEME.tiers };
	for (const [id, tier] of Object.entries(override.tiers ?? {}))
		tiers[id] = { ...(tiers[id] ?? { color: '#9aa4c0' }), ...tier };
	return {
		...DEFAULT_THEME,
		...override,
		colors: { ...DEFAULT_THEME.colors, ...override.colors },
		words: { ...DEFAULT_THEME.words, ...override.words },
		tiers,
		rarities: override.rarities?.length ? override.rarities : DEFAULT_THEME.rarities,
	};
};

export const tierTheme = (theme: PackRipTheme, tierId: string): TierTheme =>
	theme.tiers[tierId] ?? { color: '#9aa4c0' };

export const rarityTheme = (theme: PackRipTheme, rarity: string): RarityTheme =>
	theme.rarities.find((r) => r.id === rarity) ?? theme.rarities[0];

export const rarityRank = (theme: PackRipTheme, rarity: string): number =>
	Math.max(
		0,
		theme.rarities.findIndex((r) => r.id === rarity),
	);

export const formatMoney = (theme: PackRipTheme, amount: number): string =>
	new Intl.NumberFormat(theme.locale, {
		style: 'currency',
		currency: theme.currency,
		maximumFractionDigits: 0,
	}).format(amount);

/** `#rrggbb` → `r,g,b`, for `rgba(var(--rgb), a)` in CSS. */
export const rgbOf = (hex: string): string => {
	const n = parseInt(hex.replace('#', ''), 16);
	return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
};

export const hexNumber = (hex: string): number => parseInt(hex.replace('#', ''), 16);
