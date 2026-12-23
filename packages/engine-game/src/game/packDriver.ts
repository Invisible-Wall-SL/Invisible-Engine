import type { CardRecord, Opening, PackRipBackend, PackTier } from 'game-config/src/packContract';
import type { PackFoil, ResolvedPack } from 'game-config/src/packGame';

/**
 * A pack game's DRIVER (`docs/design/pack-template.md` §4): the shelf, the pack in the player's
 * hands, the cards it held, the won packs and the collection, and which Flow signals each step
 * raises. Plain logic: the runtime (`apps/lines` `packs.ts`) feeds it to screens and Flow, and the
 * headless `check:pack-runtime` gate runs it with neither.
 *
 * It decides no outcome: the backend (the game server, or the demo) does, when a pack is bought. How
 * an opening LOOKS is the Flow graph's and the components' business; this only says what is in it.
 *
 * Signals are raised, never awaited: the chain a purchase starts waits for the player and then calls
 * `openPack` itself, so a driver that waited for the chain would never answer it.
 */

/** One step of the rarity ladder a card climbs, lowest first. */
export type PackStepView = {
	/** The card climbing it, by index: a loop inside the cards' loop has no other way to name it. */
	card: number;
	rarity: number;
	fromTop: number;
	id: string;
	label: string;
	color: string;
};

/** What a player did with a card: nothing yet, or kept or sold it. */
export type PackCardFate = 'open' | 'kept' | 'sold';

/** A card of the open pack, as screens and Flow read it. */
export type PackCardView = {
	index: number;
	id: string;
	name: string;
	image: string;
	foilMask: string;
	value: number;
	/** The rarity's place on the ladder, 0 = the lowest. */
	rarity: number;
	/** The same place counted from the best rarity, 0 = the best: stays true when a rarity is added. */
	fromTop: number;
	rarityId: string;
	rarityLabel: string;
	color: string;
	foil: PackFoil;
	glow: number;
	steps: PackStepView[];
	fate: PackCardFate;
};

/** A pack: one on the shelf, the one in the player's hands, or one won in an opening. */
export type PackView = {
	/** A won pack's own id; a shelf pack's tier. */
	id: string;
	tier: string;
	name: string;
	tagline: string;
	price: number;
	color: string;
	image: string;
	won: boolean;
};

export type PackDriverState = {
	/** The backend is answering; a purchase waits for it. */
	busy: boolean;
	balance: number;
	shelf: PackView[];
	/** The pack in the player's hands, bought or won and not opened yet, or just opened. */
	pack: PackView | null;
	opened: boolean;
	/** The open pack's cards; empty until it is opened. */
	cards: PackCardView[];
	/** Every pack won and not opened yet, oldest first. */
	wonPacks: PackView[];
	collection: PackCardView[];
};

/** Demo credits a session starts with. */
export const PACK_DEMO_BALANCE = 1000;

export const initialPackDriverState = (): PackDriverState => ({
	busy: false,
	balance: 0,
	shelf: [],
	pack: null,
	opened: false,
	cards: [],
	wonPacks: [],
	collection: [],
});

/** Why a pack was not handed over. `sealed`: the one in hand is not open yet. */
export const PACK_REFUSALS = ['busy', 'unknown', 'balance', 'sealed', 'server'] as const;
export type PackRefusal = (typeof PACK_REFUSALS)[number];

/** Amounts are in whole units with cents as decimals: added in cents, so 0.1 + 0.2 is 0.3. */
const add = (a: number, b: number): number => Math.round((a + b) * 100) / 100;

export function packCardView(card: CardRecord, index: number, pack: ResolvedPack): PackCardView {
	const ladder = pack.rarities;
	// A rarity the config does not know (the server's, not authored yet) plays as the lowest.
	const rarity = Math.max(
		0,
		ladder.findIndex((r) => r.id === card.rarity),
	);
	const own = ladder[rarity];
	return {
		index,
		id: card.id,
		name: card.name,
		image: card.image,
		foilMask: card.foilMask ?? '',
		value: card.value,
		rarity,
		fromTop: ladder.length - 1 - rarity,
		rarityId: own.id,
		rarityLabel: own.label,
		color: own.color,
		foil: own.foil,
		glow: own.glow,
		steps: ladder.slice(0, rarity + 1).map((r, i) => ({
			card: index,
			rarity: i,
			fromTop: ladder.length - 1 - i,
			id: r.id,
			label: r.label,
			color: r.color,
		})),
		fate: 'open',
	};
}

export type PackDriver = ReturnType<typeof createPackDriver>;

export function createPackDriver({
	pack,
	backend,
	state,
	signal,
	balance = PACK_DEMO_BALANCE,
	onError = (error) => console.error('[packs] the opening failed:', error),
}: {
	pack: ResolvedPack;
	backend: PackRipBackend;
	state: PackDriverState;
	/** Raise a Flow signal. Not awaited (see the module's note). */
	signal: (name: string, payload: Record<string, unknown>) => void;
	balance?: number;
	onError?: (error: unknown) => void;
}) {
	state.balance = balance;
	let sealed: Opening | undefined;

	const packView = (tier: PackTier, won?: string): PackView => {
		const look = pack.tiers.find((t) => t.id === tier.id);
		return {
			id: won ?? tier.id,
			tier: tier.id,
			name: tier.name,
			tagline: look?.tagline ?? '',
			price: tier.price,
			color: look?.color ?? '#9aa4c0',
			image: (won ? pack.mysteryPackArt : undefined) ?? look?.art ?? '',
			won: won !== undefined,
		};
	};

	const packPayload = (view: PackView) => ({
		tier: view.tier,
		name: view.name,
		price: view.price,
		won: view.won,
	});

	const refuse = (reason: PackRefusal): false => {
		signal('packRefused', { reason });
		return false;
	};

	/** Keep or sell the card at `index`, or every undecided card when there is none. */
	const settle = (fate: 'kept' | 'sold', index?: number): number => {
		const due = state.cards.filter(
			(c) => c.fate === 'open' && (index === undefined || c.index === index),
		);
		if (!due.length) return 0;
		const settled = due.map((c): PackCardView => ({ ...c, fate }));
		state.cards = state.cards.map((c) => settled.find((s) => s.index === c.index) ?? c);
		if (fate === 'kept') state.collection = [...state.collection, ...settled];
		const value = due.reduce((sum, c) => add(sum, c.value), 0);
		if (fate === 'sold') state.balance = add(state.balance, value);
		signal(fate === 'kept' ? 'cardsKept' : 'cardsSold', { count: due.length, value });
		return due.length;
	};

	/** Ask the backend for an opening and put its sealed pack in the player's hands. */
	const take = async (view: PackView): Promise<boolean> => {
		if (state.busy) return refuse('busy');
		// A pack bought and not opened is paid for, so another never replaces it.
		if (sealed) return refuse('sealed');
		if (!view.won && view.price > state.balance) return refuse('balance');
		settle('kept');
		state.busy = true;
		try {
			sealed = await backend.open(
				view.won ? { tierId: view.tier, fromBonusPack: view.id } : { tierId: view.tier },
			);
		} catch (error) {
			onError(error);
			return refuse('server');
		} finally {
			state.busy = false;
		}
		if (view.won) state.wonPacks = state.wonPacks.filter((p) => p.id !== view.id);
		else state.balance = add(state.balance, -view.price);
		state.pack = view;
		state.opened = false;
		state.cards = [];
		signal('packBought', packPayload(view));
		return true;
	};

	/** The wrapper is torn: its cards and won packs are the player's. Takes effect at once, so the
	 *  Flow node after `openPack` already reads them. */
	const open = (): boolean => {
		if (!sealed || !state.pack) return false;
		const opening = sealed;
		sealed = undefined;
		state.opened = true;
		state.cards = opening.cards.map((card, i) => packCardView(card, i, pack));
		const won = opening.bonusPacks.flatMap(({ id, tierId }) => {
			const tier = tiers.find((t) => t.id === tierId);
			return tier ? [packView(tier, id)] : [];
		});
		state.wonPacks = [...state.wonPacks, ...won];
		signal('packOpened', {
			...packPayload(state.pack),
			cards: state.cards.length,
			wonPacks: won.length,
			bestFromTop: Math.min(...state.cards.map((c) => c.fromTop)),
			value: opening.budget,
		});
		return true;
	};

	let tiers: PackTier[] = [];

	return {
		/** Read the shelf from the backend; its prices win over the config's. */
		async stock(): Promise<void> {
			try {
				tiers = await backend.tiers();
				state.shelf = tiers.map((tier) => packView(tier));
				signal('shelfReady', { packs: tiers.length });
			} catch (error) {
				onError(error);
				refuse('server');
			}
		},
		/** Buy a pack of `tier`. Resolves `false`, with a `packRefused` signal, when it cannot be. */
		buy(tier: string): Promise<boolean> {
			const view = state.shelf.find((p) => p.tier === tier);
			return view ? take(view) : Promise.resolve(refuse('unknown'));
		},
		/** Take the won pack `id` in hand, or the oldest one when `id` is empty. */
		takeWon(id = ''): Promise<boolean> {
			const view = id ? state.wonPacks.find((p) => p.id === id) : state.wonPacks[0];
			return view ? take(view) : Promise.resolve(refuse('unknown'));
		},
		open,
		keep: (index?: number) => settle('kept', index),
		sell: (index?: number) => settle('sold', index),
	};
}
