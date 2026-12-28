/**
 * A pack game's front-end contract (docs/design/pack-rip.md): the live page and the `pack` family of
 * the shared runtime both play it. The backend owns the prize pool, the outcome of every opening and
 * the card database; the front end only shows what it is handed. `packDemo.ts` implements this until
 * the real one exists.
 */

import type { PackCardFacts } from './packGame';

/** One price tier of pack on the shelf. Amounts are in the currency's units, cents as decimals. */
export type PackTier = {
	id: string;
	name: string;
	price: number;
	/** The smallest and largest reward budget one opening of this tier can draw. */
	min: number;
	max: number;
};

/** A card from the database: the face the reveal ends on, with what the page tells a collector of it
 *  (`PACK_CARD_FACTS`), each as it is written. */
export type CardRecord = PackCardFacts & {
	id: string;
	name: string;
	/** URL of the card face (the backend's CDN). Served with CORS headers: the reveal draws it in WebGL. */
	image: string;
	/** An id of the theme's rarity ladder; drives the back's tease and the front's foil. */
	rarity: string;
	value: number;
	/** Optional URL: where on the face the foil shows (red channel). */
	foilMask?: string;
};

/** A wildcard won in an opening: a sealed pack of a strictly higher tier. */
export type BonusPack = {
	id: string;
	tierId: string;
};

/**
 * One opening. `Σ card values + Σ bonus pack prices = budget`: the budget is fixed when the pack is
 * opened and is split between the cards and the bonus packs.
 */
export type Opening = {
	id: string;
	tierId: string;
	budget: number;
	/** Every card found in the pack, at least one. */
	cards: CardRecord[];
	bonusPacks: BonusPack[];
	/** The bonus pack this opening used up; absent for a pack bought from the shelf. */
	fromBonusPack?: string;
};

/** A card a tier's packs can contain, and what it can be worth there. */
export type PackContent = Omit<CardRecord, 'value'> & {
	/** The least and the most it is worth in this tier. */
	min: number;
	max: number;
};

export interface PackRipBackend {
	tiers(): Promise<PackTier[]>;
	/** Every card a pack of `tierId` can contain. A backend without it has no "What's inside". */
	contents?(tierId: string): Promise<PackContent[]>;
	/** Buy and open a pack of `tierId`, or open the bonus pack `fromBonusPack` (its tier is the server's). */
	open(request: { tierId: string; fromBonusPack?: string }): Promise<Opening>;
}
