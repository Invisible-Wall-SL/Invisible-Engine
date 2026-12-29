import { hexColor, isObject, num } from './normalizeParts';
import {
	normalizePackReveal,
	resolvePackReveal,
	validatePackReveal,
	type PackReveal,
	type ResolvedPackReveal,
} from './packReveal';
import type { GameConfigIssue } from './validate';

export * from './packReveal';

/**
 * A PACK GAME's authored look and shelf (`docs/design/pack-template.md` §2): the `pack` block of a
 * pack-opening game such as Pack Lab (`apps/pack-rip`). It holds what an author owns: the tiers on
 * the shelf, the rarity ladder, the card back and mystery-pack art, the page's colours and words.
 * It never holds an outcome: the game server decides every opening, and the card faces are the
 * server's (`docs/design/pack-rip.md` §3).
 *
 * SPARSE: a field at its default is not stored, and a block with nothing in it is not stored, so a
 * new default reaches every game that never changed it. Read it through {@link resolvePack}.
 */

export const PACK_FOILS = ['none', 'glitter', 'metal', 'holo'] as const;

export type PackFoil = (typeof PACK_FOILS)[number];

/** One step of the rarity ladder, lowest first. The pack climbs it up to the card's own rarity. */
export type PackRarity = {
	id: string;
	label: string;
	/** The tease colour on the open pack and the card's badge, `#rrggbb`. */
	color: string;
	foil: PackFoil;
	/** 0..1: how strongly the card's back glows. */
	glow: number;
};

/** One price tier of pack on the shelf. */
export type PackTierDef = {
	id: string;
	name: string;
	/** In whole units of the currency. The game server's own price wins where it sends one. */
	price: number;
	/** `#rrggbb`: the tier's accent, its painted wrapper and the light that pours out. */
	color: string;
	/** A line on the shelf and on the painted wrapper. */
	tagline?: string;
	/** The wrapper picture (300:528, the whole front). Unset ⇒ painted from `color`. */
	art?: string;
	/** Demo play only: the reward budgets one opening can draw, lowest first, one per entry of
	 *  {@link PackBlock.demoWeights}. Unset ⇒ {@link PACK_DEMO_LADDER} times the price. */
	rewards?: number[];
	/** Demo play only: how many cards one pack holds. Unset ⇒ 1. The game server decides otherwise. */
	cards?: number;
};

/** What a collector wants to know of a card besides its name, rarity and worth, as it is written on
 *  the page. Every one is optional. */
export const PACK_CARD_FACTS = [
	'game',
	'set',
	'number',
	'year',
	'language',
	'finish',
	'condition',
	'grade',
	'artist',
] as const;

export type PackCardFacts = Partial<Record<(typeof PACK_CARD_FACTS)[number], string>>;

/** One card of the demo's card list: what a pack holds until the game server's card database does. */
export type PackCardDef = PackCardFacts & {
	id: string;
	name: string;
	/** The face: an atlas region (`<sheet>::<region>`) or a URL. Unset ⇒ a blank card with its name. */
	image?: string;
	/** The one rarity it is dealt at. Unset ⇒ any. */
	rarity?: string;
};

export const PACK_COLOR_KEYS = [
	'background',
	'panel',
	'line',
	'text',
	'muted',
	'wildcard',
	'positive',
] as const;

export type PackColors = Record<(typeof PACK_COLOR_KEYS)[number], string>;

export const PACK_WORD_KEYS = [
	'rip',
	'sliceHint',
	'tapHint',
	'flipHint',
	'wildcard',
	'wildcardFound',
	'bonusPack',
	'openNext',
	'budget',
	'ripAnother',
	'backToPacks',
	'yourPacks',
	'collection',
] as const;

export type PackWords = Record<(typeof PACK_WORD_KEYS)[number], string>;

export type PackBlock = {
	title?: string;
	eyebrow?: string;
	/** An ISO 4217 code, for `Intl.NumberFormat`. */
	currency?: string;
	/** A BCP 47 tag, for `Intl.NumberFormat`. */
	locale?: string;
	colors?: Partial<PackColors>;
	/** The card back picture (255:361). Unset ⇒ painted. */
	cardBack?: string;
	/** The mystery pack's wrapper (300:528). Unset ⇒ painted from `colors.wildcard`. */
	mysteryPackArt?: string;
	/** The whole shelf, cheapest first. Present ⇒ it replaces the default shelf. */
	tiers?: PackTierDef[];
	/** The whole ladder, lowest first. Present ⇒ it replaces the default ladder. */
	rarities?: PackRarity[];
	words?: Partial<PackWords>;
	/** How an opening plays. Unset ⇒ the "Slice and rise" preset. */
	reveal?: PackReveal;
	/** Demo play only: the cards packs hold. Unset ⇒ a blank card per rarity. */
	cards?: PackCardDef[];
	/** Demo play only: the chance (any positive scale) of each entry of a tier's `rewards`. */
	demoWeights?: number[];
};

export type ResolvedPackTier = Required<Omit<PackTierDef, 'tagline' | 'art'>> &
	Pick<PackTierDef, 'tagline' | 'art'>;

export type ResolvedPack = {
	title: string;
	eyebrow: string;
	currency: string;
	locale: string;
	colors: PackColors;
	cardBack?: string;
	mysteryPackArt?: string;
	tiers: ResolvedPackTier[];
	rarities: PackRarity[];
	words: PackWords;
	reveal: ResolvedPackReveal;
	cards: PackCardDef[];
	demoWeights: number[];
};

/** Demo play: a tier with no `rewards` draws these multiples of its price. */
export const PACK_DEMO_LADDER = Object.freeze([0.2, 1, 2.5, 5, 10, 25]);

export const PACK_LIMITS = Object.freeze({
	tiers: 12,
	rarities: 8,
	rewards: 12,
	cards: 10,
	cardList: 200,
	text: 80,
	id: 32,
});

export const PACK_DEFAULTS: Readonly<ResolvedPack> = Object.freeze<ResolvedPack>({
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
	tiers: [
		{
			id: 'core',
			name: 'Core',
			price: 5,
			color: '#69d7cc',
			tagline: 'Starter pull',
			rewards: [1, 5, 15, 20, 50, 100],
			cards: 3,
		},
		{
			id: 'rare',
			name: 'Rare',
			price: 10,
			color: '#78aaff',
			tagline: 'Better odds',
			rewards: [2, 10, 25, 50, 100, 250],
			cards: 4,
		},
		{
			id: 'epic',
			name: 'Epic',
			price: 20,
			color: '#b49aff',
			tagline: 'Big swings',
			rewards: [4, 20, 55, 100, 300, 750],
			cards: 5,
		},
		{
			id: 'mythic',
			name: 'Mythic',
			price: 50,
			color: '#ff9db7',
			tagline: 'High roller',
			rewards: [10, 50, 105, 250, 1000, 3000],
			cards: 5,
		},
		{
			id: 'apex',
			name: 'Apex',
			price: 100,
			color: '#ffd382',
			tagline: 'Top shelf',
			rewards: [20, 100, 250, 1000, 2500, 10000],
			cards: 6,
		},
	],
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
		tapHint: 'Tap to open',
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
	reveal: resolvePackReveal(undefined, []),
	cards: [],
	demoWeights: [45, 30, 15, 7, 2.8, 0.2],
});

const ID = /^[a-z0-9][a-z0-9_-]*$/;
/** Whether a tier or a rarity can be called this. */
export const isPackId = (v: string): boolean => v.length <= PACK_LIMITS.id && ID.test(v);

const text = (v: unknown, max: number = PACK_LIMITS.text): string | undefined => {
	const s = typeof v === 'string' ? v.trim() : '';
	return s ? s.slice(0, max) : undefined;
};

const id = (v: unknown): string | undefined => {
	const s = text(v, PACK_LIMITS.id);
	return s && ID.test(s) ? s : undefined;
};

const positive = (v: unknown): number | undefined => {
	const n = num(v);
	return n !== undefined && n > 0 ? n : undefined;
};

const positives = (v: unknown, max: number): number[] | undefined => {
	if (!Array.isArray(v)) return undefined;
	const list = v.map(positive).filter((n): n is number => n !== undefined);
	return list.length && list.length === v.length ? list.slice(0, max) : undefined;
};

const cardCount = (v: unknown): number | undefined => {
	const count = positive(v);
	return count !== undefined && Number.isInteger(count) && count <= PACK_LIMITS.cards
		? count
		: undefined;
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const normalizeTier = (raw: unknown): PackTierDef | undefined => {
	if (!isObject(raw)) return undefined;
	const tierId = id(raw.id);
	const price = positive(raw.price);
	if (!tierId || price === undefined) return undefined;
	const tier: PackTierDef = {
		id: tierId,
		name: text(raw.name) ?? tierId,
		price,
		color: hexColor(raw.color) ?? '#9aa4c0',
	};
	const tagline = text(raw.tagline);
	if (tagline) tier.tagline = tagline;
	const art = text(raw.art, 2048);
	if (art) tier.art = art;
	const rewards = positives(raw.rewards, PACK_LIMITS.rewards);
	if (rewards) tier.rewards = rewards.sort((a, b) => a - b);
	const cards = cardCount(raw.cards);
	if (cards) tier.cards = cards;
	return tier;
};

const normalizeRarity = (raw: unknown): PackRarity | undefined => {
	if (!isObject(raw)) return undefined;
	const rarityId = id(raw.id);
	if (!rarityId) return undefined;
	const glow = num(raw.glow);
	return {
		id: rarityId,
		label: text(raw.label) ?? rarityId,
		color: hexColor(raw.color) ?? '#c9ced8',
		foil: PACK_FOILS.find((f) => f === raw.foil) ?? 'none',
		glow: glow === undefined ? 0 : Math.min(1, Math.max(0, glow)),
	};
};

/** The facts `raw` states, and nothing else of it. */
export const packCardFacts = (raw: Partial<Record<string, unknown>>): PackCardFacts => {
	const facts: PackCardFacts = {};
	for (const key of PACK_CARD_FACTS) {
		// A year may come as a number.
		const fact = text(typeof raw[key] === 'number' ? String(raw[key]) : raw[key]);
		if (fact) facts[key] = fact;
	}
	return facts;
};

const normalizeCard = (raw: unknown): PackCardDef | undefined => {
	if (!isObject(raw)) return undefined;
	const cardId = id(raw.id);
	if (!cardId) return undefined;
	const image = text(raw.image, 2048);
	const rarity = id(raw.rarity);
	return {
		id: cardId,
		name: text(raw.name) ?? cardId,
		...(image ? { image } : {}),
		...(rarity ? { rarity } : {}),
		...packCardFacts(raw),
	};
};

/** A list of entries with ids: unreadable entries are dropped and a repeated id keeps the first. */
const listOf = <T extends { id: string }>(
	raw: unknown,
	read: (entry: unknown) => T | undefined,
	max: number,
): T[] => {
	const seen = new Set<string>();
	const list: T[] = [];
	for (const entry of Array.isArray(raw) ? raw : []) {
		const item = read(entry);
		if (!item || seen.has(item.id)) continue;
		seen.add(item.id);
		list.push(item);
	}
	return list.slice(0, max);
};

const overrides = <K extends string>(
	raw: unknown,
	keys: readonly K[],
	defaults: Record<K, string>,
	read: (v: unknown) => string | undefined,
): Partial<Record<K, string>> | undefined => {
	if (!isObject(raw)) return undefined;
	const out: Partial<Record<K, string>> = {};
	for (const key of keys) {
		const value = read(raw[key]);
		if (value !== undefined && value !== defaults[key]) out[key] = value;
	}
	return Object.keys(out).length ? out : undefined;
};

/**
 * Normalize an authored `pack` block, or `undefined` when nothing in it departs from the defaults.
 * A reader: what it cannot read it drops (`docs/conventions/doc-readers.md`), so a stored block
 * always resolves; {@link validatePack} is what refuses an author's mistake.
 */
export function normalizePack(raw: unknown): PackBlock | undefined {
	if (!isObject(raw)) return undefined;
	const d = PACK_DEFAULTS;
	const block: PackBlock = {};

	const title = text(raw.title);
	if (title && title !== d.title) block.title = title;
	const eyebrow = text(raw.eyebrow, 160);
	if (eyebrow && eyebrow !== d.eyebrow) block.eyebrow = eyebrow;
	const currency = text(raw.currency, 3)?.toUpperCase();
	if (currency && /^[A-Z]{3}$/.test(currency) && currency !== d.currency) block.currency = currency;
	const locale = text(raw.locale, 35);
	if (locale && locale !== d.locale) block.locale = locale;

	const colors = overrides(raw.colors, PACK_COLOR_KEYS, d.colors, hexColor);
	if (colors) block.colors = colors;
	const words = overrides(raw.words, PACK_WORD_KEYS, d.words, text);
	if (words) block.words = words;

	const cardBack = text(raw.cardBack, 2048);
	if (cardBack) block.cardBack = cardBack;
	const mysteryPackArt = text(raw.mysteryPackArt, 2048);
	if (mysteryPackArt) block.mysteryPackArt = mysteryPackArt;

	const tiers = listOf(raw.tiers, normalizeTier, PACK_LIMITS.tiers);
	if (tiers.length && !same(tiers, d.tiers)) block.tiers = tiers;
	const rarities = listOf(raw.rarities, normalizeRarity, PACK_LIMITS.rarities);
	if (rarities.length && !same(rarities, d.rarities)) block.rarities = rarities;

	const ladder = (rarities.length ? rarities : d.rarities).map((r) => r.id);
	const reveal = normalizePackReveal(raw.reveal, ladder);
	if (reveal) block.reveal = reveal;

	const cards = listOf(raw.cards, normalizeCard, PACK_LIMITS.cardList);
	if (cards.length) block.cards = cards;

	const demoWeights = positives(raw.demoWeights, PACK_LIMITS.rewards);
	if (demoWeights && !same(demoWeights, d.demoWeights)) block.demoWeights = demoWeights;

	return Object.keys(block).length ? block : undefined;
}

const demoRewards = (price: number, steps: number): number[] => {
	const ladder = Array.from({ length: steps }, (_unused, i) => {
		const known = PACK_DEMO_LADDER[i];
		const factor = known ?? PACK_DEMO_LADDER[PACK_DEMO_LADDER.length - 1] * 2 ** (i - 5);
		return Math.max(1, Math.round(price * factor));
	});
	// Rounding a cheap tier can repeat a value; a ladder climbs, so each step is at least one more.
	for (let i = 1; i < ladder.length; i++) ladder[i] = Math.max(ladder[i], ladder[i - 1] + 1);
	return ladder;
};

/**
 * The block with every default filled in, as an author edits it: a tier keeps only the demo rewards
 * it was given, so changing something else never freezes the ones {@link resolvePack} derives.
 * `normalizePack` of an unchanged draft is the stored block again.
 */
export function packDraft(block: PackBlock | null | undefined): Required<PackBlock> {
	const d = PACK_DEFAULTS;
	const b = normalizePack(block) ?? {};
	return {
		title: b.title ?? d.title,
		eyebrow: b.eyebrow ?? d.eyebrow,
		currency: b.currency ?? d.currency,
		locale: b.locale ?? d.locale,
		colors: { ...d.colors, ...b.colors },
		cardBack: b.cardBack ?? '',
		mysteryPackArt: b.mysteryPackArt ?? '',
		tiers: (b.tiers ?? d.tiers).map((tier) => ({
			...tier,
			...(tier.rewards ? { rewards: [...tier.rewards] } : {}),
		})),
		rarities: (b.rarities ?? d.rarities).map((r) => ({ ...r })),
		words: { ...d.words, ...b.words },
		reveal: b.reveal ?? {},
		cards: (b.cards ?? d.cards).map((card) => ({ ...card })),
		demoWeights: [...(b.demoWeights ?? d.demoWeights)],
	};
}

/** Everything a pack game draws from its config, with every default filled in. */
export function resolvePack(block: PackBlock | null | undefined): ResolvedPack {
	const d = PACK_DEFAULTS;
	const b = normalizePack(block) ?? {};
	const demoWeights = b.demoWeights ?? [...d.demoWeights];
	const rarities = (b.rarities ?? d.rarities).map((r) => ({ ...r }));
	return {
		title: b.title ?? d.title,
		eyebrow: b.eyebrow ?? d.eyebrow,
		currency: b.currency ?? d.currency,
		locale: b.locale ?? d.locale,
		colors: { ...d.colors, ...b.colors },
		...(b.cardBack ? { cardBack: b.cardBack } : {}),
		...(b.mysteryPackArt ? { mysteryPackArt: b.mysteryPackArt } : {}),
		tiers: (b.tiers ?? d.tiers).map((tier) => ({
			...tier,
			cards: tier.cards ?? 1,
			rewards:
				tier.rewards?.length === demoWeights.length
					? [...tier.rewards]
					: demoRewards(tier.price, demoWeights.length),
		})),
		rarities,
		words: { ...d.words, ...b.words },
		reveal: resolvePackReveal(
			b.reveal,
			rarities.map((r) => r.id),
		),
		cards: b.cards
			? b.cards.map((card) => ({ ...card }))
			: rarities.map((_rarity, i) => ({ id: `card${i + 1}`, name: `Card ${i + 1}` })),
		demoWeights,
	};
}

const supportedLocale = (locale: string): boolean => {
	try {
		return Intl.NumberFormat.supportedLocalesOf(locale).length > 0;
	} catch {
		return false;
	}
};

const supportedCurrency = (currency: string): boolean => {
	try {
		new Intl.NumberFormat('en', { style: 'currency', currency });
		return true;
	} catch {
		return false;
	}
};

const duplicates = (ids: string[]): string[] => [
	...new Set(ids.filter((value, i) => ids.indexOf(value) !== i)),
];

/**
 * What is wrong with a `pack` block AS AN AUTHOR SUBMITTED IT (before {@link normalizePack}, which
 * would quietly drop most of this). Errors refuse a save; a warning is something the game still
 * plays with.
 */
export function validatePack(raw: unknown, path = 'pack'): GameConfigIssue[] {
	const issues: GameConfigIssue[] = [];
	const error = (at: string, message: string) =>
		issues.push({ severity: 'error', path: `${path}.${at}`, message });
	const warning = (at: string, message: string) =>
		issues.push({ severity: 'warning', path: `${path}.${at}`, message });
	if (raw === undefined || raw === null) return issues;
	if (!isObject(raw)) {
		issues.push({ severity: 'error', path, message: 'The pack block must be an object.' });
		return issues;
	}

	if (raw.currency !== undefined) {
		const currency = typeof raw.currency === 'string' ? raw.currency.trim().toUpperCase() : '';
		if (!/^[A-Z]{3}$/.test(currency) || !supportedCurrency(currency))
			error('currency', 'The currency must be a three-letter code such as EUR.');
	}
	if (raw.locale !== undefined && !(typeof raw.locale === 'string' && supportedLocale(raw.locale)))
		error('locale', 'The locale must be a language tag such as en-IE.');

	if (isObject(raw.colors))
		for (const [key, value] of Object.entries(raw.colors)) {
			if (!PACK_COLOR_KEYS.some((k) => k === key)) warning(`colors.${key}`, 'Not a page colour.');
			else if (hexColor(value) === undefined)
				error(`colors.${key}`, 'A colour is written as #rrggbb.');
		}
	if (isObject(raw.words))
		for (const [key, value] of Object.entries(raw.words)) {
			if (!PACK_WORD_KEYS.some((k) => k === key))
				warning(`words.${key}`, 'Not a word of the page.');
			else if (typeof value !== 'string') error(`words.${key}`, 'A word must be text.');
		}

	let weights: number = PACK_DEFAULTS.demoWeights.length;
	if (raw.demoWeights !== undefined) {
		const list = positives(raw.demoWeights, PACK_LIMITS.rewards + 1);
		if (!list) error('demoWeights', 'The demo chances must be a list of numbers above 0.');
		else if (list.length > PACK_LIMITS.rewards)
			error('demoWeights', `At most ${PACK_LIMITS.rewards} demo chances.`);
		else weights = list.length;
	}

	if (raw.tiers !== undefined) {
		const tiers = Array.isArray(raw.tiers) ? raw.tiers : [];
		if (!tiers.length) error('tiers', 'A pack game needs at least one tier.');
		if (tiers.length > PACK_LIMITS.tiers) error('tiers', `At most ${PACK_LIMITS.tiers} tiers.`);
		const ids: string[] = [];
		const prices: number[] = [];
		tiers.forEach((tier, i) => {
			const at = `tiers.${i}`;
			if (!isObject(tier)) return error(at, 'A tier must be an object.');
			if (!id(tier.id))
				error(`${at}.id`, 'A tier id is lower-case letters, digits, - and _, e.g. "core".');
			else ids.push(id(tier.id)!);
			if (!text(tier.name)) error(`${at}.name`, 'A tier needs a name.');
			const price = positive(tier.price);
			if (price === undefined) error(`${at}.price`, 'A tier needs a price above 0.');
			else prices.push(price);
			if (hexColor(tier.color) === undefined)
				error(`${at}.color`, 'A tier needs a colour, written as #rrggbb.');
			if (tier.cards !== undefined && !cardCount(tier.cards))
				error(`${at}.cards`, `A pack holds 1 to ${PACK_LIMITS.cards} cards.`);
			if (tier.rewards !== undefined) {
				const rewards = positives(tier.rewards, PACK_LIMITS.rewards + 1);
				if (!rewards) error(`${at}.rewards`, 'The demo rewards must be numbers above 0.');
				else if (rewards.length !== weights)
					error(
						`${at}.rewards`,
						`A tier has one demo reward per demo chance: ${weights}, not ${rewards.length}.`,
					);
			}
		});
		for (const dup of duplicates(ids)) error('tiers', `Two tiers share the id "${dup}".`);
		// A won pack is of a strictly higher tier, so two tiers at one price leave one unreachable.
		for (const dup of duplicates(prices.map(String)))
			error('tiers', `Two tiers cost ${dup}: every tier needs its own price.`);
		if (prices.some((price, i) => i > 0 && price < prices[i - 1]))
			warning('tiers', 'The shelf shows tiers in this order; they are not cheapest first.');
	}

	if (raw.rarities !== undefined) {
		const rarities = Array.isArray(raw.rarities) ? raw.rarities : [];
		if (!rarities.length) error('rarities', 'The rarity ladder needs at least one step.');
		if (rarities.length > PACK_LIMITS.rarities)
			error('rarities', `At most ${PACK_LIMITS.rarities} rarities.`);
		const ids: string[] = [];
		rarities.forEach((rarity, i) => {
			const at = `rarities.${i}`;
			if (!isObject(rarity)) return error(at, 'A rarity must be an object.');
			if (!id(rarity.id))
				error(`${at}.id`, 'A rarity id is lower-case letters, digits, - and _, e.g. "rare".');
			else ids.push(id(rarity.id)!);
			if (!text(rarity.label)) error(`${at}.label`, 'A rarity needs a label.');
			if (hexColor(rarity.color) === undefined)
				error(`${at}.color`, 'A rarity needs a colour, written as #rrggbb.');
			if (!PACK_FOILS.some((f) => f === rarity.foil))
				error(`${at}.foil`, `The foil is one of ${PACK_FOILS.join(', ')}.`);
			const glow = num(rarity.glow);
			if (glow === undefined || glow < 0 || glow > 1)
				error(`${at}.glow`, 'The glow is a number from 0 to 1.');
		});
		for (const dup of duplicates(ids)) error('rarities', `Two rarities share the id "${dup}".`);
	}

	const rarityIds = (Array.isArray(raw.rarities) ? raw.rarities : PACK_DEFAULTS.rarities).flatMap(
		(r) => (isObject(r) && typeof r.id === 'string' ? [r.id] : []),
	);
	if (raw.cards !== undefined) {
		const cards = Array.isArray(raw.cards) ? raw.cards : [];
		if (cards.length > PACK_LIMITS.cardList)
			error('cards', `At most ${PACK_LIMITS.cardList} cards.`);
		const ids: string[] = [];
		cards.forEach((card, i) => {
			const at = `cards.${i}`;
			if (!isObject(card)) return error(at, 'A card must be an object.');
			if (!id(card.id))
				error(`${at}.id`, 'A card id is lower-case letters, digits, - and _, e.g. "dragon".');
			else ids.push(id(card.id)!);
			if (!text(card.name)) error(`${at}.name`, 'A card needs a name.');
			if (card.rarity !== undefined && !rarityIds.some((r) => r === card.rarity))
				error(`${at}.rarity`, `No rarity is called "${String(card.rarity)}".`);
		});
		for (const dup of duplicates(ids)) error('cards', `Two cards share the id "${dup}".`);
	}
	issues.push(...validatePackReveal(raw.reveal, `${path}.reveal`, rarityIds));

	return issues;
}

const ART_REF = /^(.+)::([^:]+)$/;

/** Every atlas region a pack block's pictures name, as the sheet and the frame, so an export ships
 *  them though no screen places them. A URL is the server's own to serve. */
export function packArtRefs(doc: { pack?: PackBlock }): { assetKey: string; region: string }[] {
	const { cards = [], tiers = [], cardBack, mysteryPackArt } = doc.pack ?? {};
	const refs = [...cards.map((c) => c.image), ...tiers.map((t) => t.art), cardBack, mysteryPackArt];
	return refs.flatMap((ref) => {
		const [, assetKey, region] = ART_REF.exec(ref ?? '') ?? [];
		return assetKey && region ? [{ assetKey, region }] : [];
	});
}
