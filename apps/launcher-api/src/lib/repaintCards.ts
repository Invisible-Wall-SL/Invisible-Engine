import { normalizePack, packDraft, type PackBlock, type ResolvedPack } from 'game-config';

/**
 * The cards and packs of a pack game as a repaint paints them (ADR-0016 "As built (cards and
 * packs)"). Their pictures are named in the game's config, not on its screens: a wrapper on its tier,
 * the mystery wrapper and the card back on the pack block (`game-config` `packGame.ts`). A card's
 * FACE is not here: faces are the game server's cards.
 *
 * Pure: the Repaint tab lists them with it, and the server writes the config with it.
 */

/** Which picture of the pack block a piece is. */
export type CardSlot = { kind: 'tier'; tier: string } | { kind: 'mystery' } | { kind: 'back' };

/** What the engine prints where the config names no picture (`pixi-svelte` `packReveal/print.ts`). */
export interface CardPrint {
	kind: CardSlot['kind'];
	/** `#rrggbb` */
	color: string;
	title: string;
	price?: string;
	tagline?: string;
}

export interface CardPiece {
	ref: string;
	slot: CardSlot;
	label: string;
	/** The size its picture is painted at: a wrapper is 300:528, a card 255:361. */
	width: number;
	height: number;
	/** The picture the config names now. */
	image?: string;
	print: CardPrint;
}

/** The page these pieces are listed on, and the owner their refs carry. */
export const CARD_OWNER = { kind: 'config', id: 'pack', name: 'Cards and packs' } as const;
export const CARD_PAGE = `${CARD_OWNER.kind}:${CARD_OWNER.id}`;

const PACK_SIZE = { width: 600, height: 1056 };
const BACK_SIZE = { width: 510, height: 722 };
/** The printed card back's own accent. */
const BACK_COLOR = '#d9deea';

export const cardRef = (slot: CardSlot): string =>
	`${CARD_PAGE}/${slot.kind === 'tier' ? `tier:${slot.tier}` : slot.kind}`;

export const isCardRef = (ref: string): boolean => ref.startsWith(`${CARD_PAGE}/`);

const money = (pack: Pick<ResolvedPack, 'currency' | 'locale'>, value: number): string => {
	try {
		return new Intl.NumberFormat(pack.locale, {
			style: 'currency',
			currency: pack.currency,
			maximumFractionDigits: Number.isInteger(value) ? 0 : 2,
		}).format(value);
	} catch {
		return String(value);
	}
};

/** Every picture of the pack block a repaint can paint, the shelf first. */
export function cardPieces(pack: ResolvedPack): CardPiece[] {
	const tiers = pack.tiers.map((tier): CardPiece => {
		const slot: CardSlot = { kind: 'tier', tier: tier.id };
		return {
			ref: cardRef(slot),
			slot,
			label: `${tier.name} pack`,
			...PACK_SIZE,
			...(tier.art ? { image: tier.art } : {}),
			print: {
				kind: 'tier',
				color: tier.color,
				title: tier.name,
				price: money(pack, tier.price),
				...(tier.tagline ? { tagline: tier.tagline } : {}),
			},
		};
	});
	return [
		...tiers,
		{
			ref: cardRef({ kind: 'mystery' }),
			slot: { kind: 'mystery' },
			label: `${pack.words.wildcard} (won pack)`,
			...PACK_SIZE,
			...(pack.mysteryPackArt ? { image: pack.mysteryPackArt } : {}),
			print: { kind: 'mystery', color: pack.colors.wildcard, title: pack.words.wildcard },
		},
		{
			ref: cardRef({ kind: 'back' }),
			slot: { kind: 'back' },
			label: 'Card back',
			...BACK_SIZE,
			...(pack.cardBack ? { image: pack.cardBack } : {}),
			print: { kind: 'back', color: BACK_COLOR, title: 'Card back' },
		},
	];
}

/** The slot a ref names, whatever tiers the game has now. */
export function slotOf(ref: string): CardSlot | null {
	if (!isCardRef(ref)) return null;
	const name = ref.slice(CARD_PAGE.length + 1);
	if (name === 'mystery' || name === 'back') return { kind: name };
	return name.startsWith('tier:') && name.length > 5 ? { kind: 'tier', tier: name.slice(5) } : null;
}

/** The picture `block` names for a slot. */
export function cardArtOf(block: PackBlock | undefined, slot: CardSlot): string | undefined {
	const draft = packDraft(block);
	if (slot.kind === 'back') return draft.cardBack || undefined;
	if (slot.kind === 'mystery') return draft.mysteryPackArt || undefined;
	return draft.tiers.find((t) => t.id === slot.tier)?.art || undefined;
}

/**
 * `block` with the pictures of `art` (by ref; undefined takes a picture away). A tier the game no
 * longer has is passed over. The same block when nothing changes.
 */
export function withCardArt(
	block: PackBlock | undefined,
	art: ReadonlyMap<string, string | undefined>,
): PackBlock | undefined {
	const draft = packDraft(block);
	let changed = false;
	for (const [ref, picture] of art) {
		const slot = slotOf(ref);
		if (!slot || cardArtOf(block, slot) === picture) continue;
		if (slot.kind === 'back') draft.cardBack = picture ?? '';
		else if (slot.kind === 'mystery') draft.mysteryPackArt = picture ?? '';
		else {
			const tier = draft.tiers.find((t) => t.id === slot.tier);
			if (!tier) continue;
			if (picture) tier.art = picture;
			else delete tier.art;
		}
		changed = true;
	}
	return changed ? normalizePack(draft) : block;
}

/** What Apply changed in the game's config, by ref. Absent `was` or `now`: no picture there. */
export type AppliedCards = Record<string, { was?: string; now?: string }>;

/**
 * The pack block with an applied repaint read past: a picture that is still the one Apply set
 * counts as the one it replaced. `theirs` are the refs somebody gave another picture since, which
 * neither Undo nor the next Apply touches.
 */
export function takeOffCards(
	block: PackBlock | undefined,
	applied: AppliedCards | undefined,
): { block: PackBlock | undefined; theirs: string[] } {
	const back = new Map<string, string | undefined>();
	const theirs: string[] = [];
	for (const [ref, { was, now }] of Object.entries(applied ?? {})) {
		const slot = slotOf(ref);
		if (!slot) continue;
		const held = cardArtOf(block, slot);
		if (held === now) back.set(ref, was);
		else if (held !== was) theirs.push(ref);
	}
	return { block: withCardArt(block, back), theirs };
}

/** `#rrggbb` in a word or two, for a model that is told colours in words. */
export function colourWords(hex: string): string {
	const n = Number.parseInt(hex.slice(1), 16);
	const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => c / 255);
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const light = (max + min) / 2;
	if (max - min < 0.12) return light > 0.8 ? 'white' : light < 0.2 ? 'black' : 'silver grey';
	const d = max - min;
	let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
	hue = (hue * 60 + 360) % 360;
	const names: [number, string][] = [
		[15, 'red'],
		[40, 'orange'],
		[65, 'gold yellow'],
		[160, 'green'],
		[195, 'teal'],
		[250, 'blue'],
		[290, 'purple'],
		[345, 'pink'],
		[360, 'red'],
	];
	const name = names.find(([upTo]) => hue <= upTo)![1];
	return light > 0.72 ? `light ${name}` : light < 0.3 ? `dark ${name}` : name;
}
