import type { PackFoil, ResolvedPack, ResolvedPackReveal } from 'game-config/src/packGame';

/**
 * Everything Pack Rip draws that an artist owns: per-tier pack art and colours, the card back, the
 * mystery pack's wrapper, the rarity ladder's looks, the page's colours and words. It is the game's
 * `pack` block (`game-config` `packGame.ts`, where the defaults live), shaped for the page; an
 * unset wrapper or back is painted from the tier's colour (`art.ts`), so a block with no images
 * still plays.
 */

export type FoilLook = PackFoil;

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
	/** How an opening plays. */
	reveal: ResolvedPackReveal;
	words: {
		rip: string;
		sliceHint: string;
		tapHint: string;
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

export const themeOf = (pack: ResolvedPack): PackRipTheme => ({
	title: pack.title,
	eyebrow: pack.eyebrow,
	currency: pack.currency,
	locale: pack.locale,
	colors: pack.colors,
	cardBack: pack.cardBack,
	mysteryPackArt: pack.mysteryPackArt,
	tiers: Object.fromEntries(
		pack.tiers.map((t) => [t.id, { color: t.color, packArt: t.art, tagline: t.tagline }]),
	),
	rarities: pack.rarities,
	reveal: pack.reveal,
	words: pack.words,
});

export const tierTheme = (theme: PackRipTheme, tierId: string): TierTheme =>
	theme.tiers[tierId] ?? { color: '#9aa4c0' };

export const rarityTheme = (theme: PackRipTheme, rarity: string): RarityTheme =>
	theme.rarities.find((r) => r.id === rarity) ?? theme.rarities[0];

export const rarityRank = (theme: PackRipTheme, rarity: string): number =>
	Math.max(
		0,
		theme.rarities.findIndex((r) => r.id === rarity),
	);

/** Whole amounts as they are, anything else with its cents; the symbol after the amount, as every
 *  game prints it. */
export const formatMoney = (theme: PackRipTheme, amount: number): string => {
	const parts = new Intl.NumberFormat(theme.locale, {
		style: 'currency',
		currency: theme.currency,
		minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
		maximumFractionDigits: Number.isInteger(amount) ? 0 : 2,
	}).formatToParts(amount);
	const symbol = parts.find((part) => part.type === 'currency')?.value ?? theme.currency;
	const digits = parts
		.filter((part) => part.type !== 'currency' && part.type !== 'literal')
		.map((part) => part.value)
		.join('');
	return `${digits}\u00a0${symbol}`;
};

/** `#rrggbb` → `r,g,b`, for `rgba(var(--rgb), a)` in CSS. */
export const rgbOf = (hex: string): string => {
	const n = parseInt(hex.replace('#', ''), 16);
	return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
};

export const hexNumber = (hex: string): number => parseInt(hex.replace('#', ''), 16);
