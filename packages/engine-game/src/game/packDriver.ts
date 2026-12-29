import type {
	CardRecord,
	Opening,
	PackContent,
	PackRipBackend,
	PackTier,
} from 'game-config/src/packContract';
import {
	packCardFacts,
	type PackCardFacts,
	type PackFoil,
	type ResolvedPack,
} from 'game-config/src/packGame';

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
	/** What a collector wants to know of it. */
	facts: PackCardFacts;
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
	/** The opening has shown it to the player. */
	seen: boolean;
};

/** A card a pack can contain. */
export type PackContentView = PackCardView & { min: number; max: number };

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
	/** The least and the most a pack of this tier can be worth. */
	min: number;
	max: number;
	/** How many cards one holds, as far as the config knows. */
	cards: number;
};

export type PackDriverState = {
	/** The backend is answering; a purchase waits for it. */
	busy: boolean;
	balance: number;
	shelf: PackView[];
	/** The tier the player is looking at in the shop, and how many of it a purchase takes. */
	selected: string;
	quantity: number;
	/** What a pack of the selected tier can contain, best rarity first; empty until it is asked for. */
	contents: PackContentView[];
	/** The pack in the player's hands, bought or won and not opened yet, or just opened. */
	pack: PackView | null;
	/** How many of it were bought together. */
	packs: number;
	opened: boolean;
	/** The open packs' cards; empty until they are opened. */
	cards: PackCardView[];
	/** The card the player is looking at closely, by index; -1 for none. */
	focus: number;
	/** The packs the last opening held. */
	wonNow: PackView[];
	/** Every pack won and not opened yet, oldest first. */
	wonPacks: PackView[];
	collection: PackCardView[];
	/** The collected card the player is looking at closely, by place; -1 for none. */
	inspected: number;
	/** What the last sale came to. */
	soldFor: number;
	/** This session's: what the packs cost, and how many were opened. */
	spent: number;
	packsOpened: number;
};

/** The most packs one purchase takes. */
export const PACK_MOST_AT_ONCE = 10;

/** Demo credits a session starts with. */
export const PACK_DEMO_BALANCE = 1000;

export const initialPackDriverState = (): PackDriverState => ({
	busy: false,
	balance: 0,
	shelf: [],
	selected: '',
	quantity: 1,
	contents: [],
	pack: null,
	packs: 0,
	opened: false,
	cards: [],
	focus: -1,
	wonNow: [],
	wonPacks: [],
	collection: [],
	inspected: -1,
	soldFor: 0,
	spent: 0,
	packsOpened: 0,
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
		facts: packCardFacts(card),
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
		seen: false,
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
	let sealed: Opening[] = [];

	const packView = (tier: PackTier, won?: string): PackView => {
		const look = pack.tiers.find((t) => t.id === tier.id);
		return {
			id: won ?? tier.id,
			tier: tier.id,
			name: tier.name,
			tagline: look?.tagline ?? '',
			price: tier.price,
			color: look?.color ?? '#9aa4c0',
			image: look?.art ?? '',
			won: won !== undefined,
			min: tier.min,
			max: tier.max,
			cards: look?.cards ?? 1,
		};
	};

	const packPayload = (view: PackView) => ({
		count: state.packs,
		tier: view.tier,
		name: view.name,
		price: view.price,
		won: view.won,
	});

	const refuse = (reason: PackRefusal): false => {
		signal('packRefused', { reason });
		return false;
	};

	/** `count` cards leave the player for `value`. */
	const pay = (count: number, value: number): void => {
		state.balance = add(state.balance, value);
		state.soldFor = value;
		signal('cardsSold', { count, value });
	};

	/** Keep or sell the card at `index`, or every undecided card when there is none. */
	const settle = (fate: 'kept' | 'sold', index?: number): number => {
		const due = state.cards.filter(
			(c) => c.fate === 'open' && (index === undefined || c.index === index),
		);
		if (!due.length) return 0;
		const settled = due.map((c): PackCardView => ({ ...c, fate }));
		state.cards = state.cards.map((c) => settled.find((s) => s.index === c.index) ?? c);
		const value = due.reduce((sum, c) => add(sum, c.value), 0);
		if (fate === 'sold') pay(due.length, value);
		else {
			state.collection = [...state.collection, ...settled];
			signal('cardsKept', { count: due.length, value });
		}
		return due.length;
	};

	/** Ask the backend for `count` openings and put their sealed packs in the player's hands. */
	const take = async (view: PackView, count = 1): Promise<boolean> => {
		if (state.busy) return refuse('busy');
		// A pack bought and not opened is paid for, so another never replaces it.
		if (sealed.length) return refuse('sealed');
		const wanted = view.won ? 1 : Math.min(PACK_MOST_AT_ONCE, Math.max(1, Math.floor(count)));
		const cost = view.won ? 0 : view.price;
		if (add(0, cost * wanted) > state.balance) return refuse('balance');
		settle('kept');
		state.busy = true;
		const got: Opening[] = [];
		try {
			for (let i = 0; i < wanted; i++)
				got.push(
					await backend.open(
						view.won ? { tierId: view.tier, fromBonusPack: view.id } : { tierId: view.tier },
					),
				);
		} catch (error) {
			onError(error);
			// The ones it did hand over are paid for and opened.
			if (!got.length) return refuse('server');
		} finally {
			state.busy = false;
		}
		sealed = got;
		if (view.won) state.wonPacks = state.wonPacks.filter((p) => p.id !== view.id);
		state.balance = add(state.balance, -cost * got.length);
		state.spent = add(state.spent, cost * got.length);
		// How many cards it holds is known now that the backend has answered.
		state.pack = { ...view, cards: got[0].cards.length };
		state.packs = got.length;
		state.opened = false;
		state.cards = [];
		state.wonNow = [];
		state.focus = -1;
		signal('packBought', packPayload(view));
		return true;
	};

	/** The wrapper is torn: its cards and won packs are the player's. Takes effect at once, so the
	 *  Flow node after `openPack` already reads them. */
	const open = (): boolean => {
		if (!sealed.length || !state.pack) return false;
		const openings = sealed;
		sealed = [];
		state.opened = true;
		state.packsOpened += openings.length;
		state.cards = openings
			.flatMap((opening) => opening.cards)
			.map((card, i) => packCardView(card, i, pack));
		const won = openings
			.flatMap((opening) => opening.bonusPacks)
			.flatMap(({ id, tierId }) => {
				const tier = tiers.find((t) => t.id === tierId);
				return tier ? [packView(tier, id)] : [];
			});
		state.wonNow = won;
		state.wonPacks = [...state.wonPacks, ...won];
		signal('packOpened', {
			...packPayload(state.pack),
			cards: state.cards.length,
			wonPacks: won.length,
			bestFromTop: Math.min(...state.cards.map((c) => c.fromTop)),
			value: openings.reduce((sum, opening) => add(sum, opening.budget), 0),
		});
		return true;
	};

	const select = (tier: string): void => {
		if (tier === state.selected || !state.shelf.some((p) => p.tier === tier)) return;
		state.selected = tier;
		state.contents = [];
	};

	let tiers: PackTier[] = [];

	return {
		/** Read the shelf from the backend; its prices win over the config's. */
		async stock(): Promise<void> {
			try {
				tiers = await backend.tiers();
				state.shelf = tiers.map((tier) => packView(tier));
				if (!state.selected) select(tiers[0]?.id ?? '');
				signal('shelfReady', { packs: tiers.length });
			} catch (error) {
				onError(error);
				refuse('server');
			}
		},
		/** Buy a pack of `tier`. Resolves `false`, with a `packRefused` signal, when it cannot be. */
		buy(tier: string, count = 1): Promise<boolean> {
			const view = state.shelf.find((p) => p.tier === tier);
			return view ? take(view, count) : Promise.resolve(refuse('unknown'));
		},
		/** Look at a pack of the shelf: what a purchase and "What's inside" are about. */
		select,
		/** How many packs a purchase takes, 1 to {@link PACK_MOST_AT_ONCE}. */
		setQuantity(count: number): void {
			const wanted = Math.round(count);
			if (Number.isFinite(wanted))
				state.quantity = Math.min(PACK_MOST_AT_ONCE, Math.max(1, wanted));
		},
		/** Ask what a pack of the selected tier can contain. */
		async lookInside(): Promise<void> {
			const tier = state.selected;
			if (state.contents.length || !backend.contents) return;
			try {
				const contents: PackContent[] = await backend.contents(tier);
				if (tier !== state.selected) return;
				state.contents = contents
					.map((card, i): PackContentView => ({
						...packCardView({ ...card, value: card.max }, i, pack),
						min: card.min,
						max: card.max,
					}))
					.sort((a, b) => a.fromTop - b.fromTop);
			} catch (error) {
				onError(error);
			}
		},
		/** The opening showed the card at `index`. */
		see(index: number): void {
			state.cards = state.cards.map((c) => (c.index === index ? { ...c, seen: true } : c));
		},
		/** Look at one card closely, or at none (-1). */
		focus(index: number): void {
			state.focus = state.cards.some((c) => c.index === index) ? index : -1;
		},
		/** Look at one card of the collection closely, or at none (-1). */
		inspect(place: number): void {
			state.inspected = state.collection[place] ? place : -1;
		},
		/** Sell the card at `place` of the collection, or all of it when there is none. */
		sellCollected(place?: number): number {
			const sold = state.collection.filter((_card, i) => place === undefined || i === place);
			if (!sold.length) return 0;
			state.collection = state.collection.filter((card) => !sold.includes(card));
			state.inspected = -1;
			pay(
				sold.length,
				sold.reduce((sum, card) => add(sum, card.value), 0),
			);
			return sold.length;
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
