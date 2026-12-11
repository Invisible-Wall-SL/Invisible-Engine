/**
 * Pack Rip's front-end contract (docs/design/pack-rip.md). The backend owns the prize pool, the
 * outcome of every opening and the card database; the front end only shows what it is handed.
 * `mockBackend.ts` implements this until the real one exists.
 */

/** One price tier of pack on the shelf. Amounts are in the currency's whole units. */
export type PackTier = {
	id: string;
	name: string;
	price: number;
	/** The smallest and largest reward budget one opening of this tier can draw. */
	min: number;
	max: number;
};

/** A card from the database: the face the reveal ends on. */
export type CardRecord = {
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
 * One opening. `card.value + Σ bonus pack prices = budget`: the budget is fixed when the pack is
 * opened and is split between the card and the bonus packs.
 */
export type Opening = {
	id: string;
	tierId: string;
	budget: number;
	card: CardRecord;
	bonusPacks: BonusPack[];
	/** The bonus pack this opening used up; absent for a pack bought from the shelf. */
	fromBonusPack?: string;
};

export interface PackRipBackend {
	tiers(): Promise<PackTier[]>;
	/** Buy and open a pack of `tierId`, or open the bonus pack `fromBonusPack` (its tier is the server's). */
	open(request: { tierId: string; fromBonusPack?: string }): Promise<Opening>;
}

/** What one rip needs to draw: the pack's look and the card it ends on. */
export type RipRequest = {
	tier: PackTier;
	packArt: HTMLCanvasElement | HTMLImageElement;
	cardBack: HTMLCanvasElement | HTMLImageElement;
	card: CardRecord;
	face: HTMLImageElement | HTMLCanvasElement;
	/** The tier's colour, `#rrggbb`: the light that pours out of the pack. */
	color: string;
};

export type RipEvent =
	| { type: 'sliced' }
	| { type: 'teased'; step: number; rarity: string }
	| { type: 'revealed' }
	| { type: 'hint'; text: string };

/**
 * Draws the rip: the pack, the slice, the tease and the flip, in a canvas inside `host`. Two
 * implementations share it — the Pixi one (`renderers/pixi.ts`, the same drawing slot games use)
 * and the three.js plugin (`renderers/three.ts` → `engine-3d/packReveal`).
 */
export interface RipRenderer {
	readonly id: '2d' | '3d';
	/** Plays one rip and resolves once the card has been turned face up. */
	play(request: RipRequest, onEvent: (event: RipEvent) => void): Promise<void>;
	/** Jump to the card. */
	skip(): void;
	/** Every beat is divided by this (turbo). */
	setSpeed(speed: number): void;
	resize(width: number, height: number): void;
	destroy(): void;
}

export type RipRendererFactory = (host: HTMLElement) => Promise<RipRenderer>;
