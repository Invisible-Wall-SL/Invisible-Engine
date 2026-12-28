import type {
	BonusPack,
	CardRecord,
	Opening,
	PackContent,
	PackRipBackend,
	PackTier,
} from './packContract';
import { packCardFacts, type PackCardFacts, type ResolvedPack } from './packGame';

/**
 * A stand-in for the backend, with the rules of the backend brief: every opening draws ONE reward
 * budget from the tier's ladder; if a strictly higher tier fits while leaving at least 1 for the card,
 * there is a 35% chance the budget is split into a card and 1–3 higher-tier won packs (after each,
 * 50% to try another). The cards get the rest, so cards + won pack prices = budget. The top tier
 * awards no pack. A pack of several cards shares the cards' part of the budget out unevenly.
 *
 * Demo credits only. The weights are placeholders, not a proposed RTP.
 */

export type MockTier = PackTier & { values: number[]; cards: number };

/** The shelf the mock deals from: the pack block's tiers, cheapest first, with their demo rewards. */
export const mockTiers = (pack: ResolvedPack): MockTier[] =>
	pack.tiers
		.map((t) => ({
			id: t.id,
			name: t.name,
			price: t.price,
			min: t.rewards[0],
			max: t.rewards[t.rewards.length - 1],
			values: t.rewards,
			cards: t.cards,
		}))
		.sort((x, y) => x.price - y.price);

/** A card face from the database. Until it exists: placeholder cards, or ones with no picture. */
export type CardFace = PackCardFacts & {
	id: string;
	name: string;
	image: string;
	/** The one rarity it is dealt at; unset for any. */
	rarity?: string;
};

/** The faces of a pack block's own card list. */
export const packFaces = (pack: ResolvedPack): CardFace[] =>
	pack.cards.map(({ image = '', ...card }) => ({ ...card, image }));

/** What the next packs hold in demo play, as a player picks it: whatever the odds give, or one card
 *  or several, with or without a mystery pack. */
export const PACK_DEMO_OPENINGS = [
	'random',
	'noMystery',
	'mystery',
	'card',
	'cards',
	'cardPack',
	'cardsPack',
] as const;
export type PackDemoOpening = (typeof PACK_DEMO_OPENINGS)[number];

export type Scenario = PackDemoOpening | 'single' | 'wild' | 'multi' | 'chain';

/** `count`: how many cards share `card`; unset for as many as the tier holds. */
type Split = { budget: number; card: number; packs: number[]; count?: number };

/** The fewest cards that are several. */
const SEVERAL = 3;

/**
 * Card value ÷ the card's share of the tier's price, at or above which the card climbs one more step
 * of the ladder: 1, 2, 5 and 20 on a ladder of five, spread over the same range on any other.
 */
const RARITY_STEPS = [1, 2, 5, 20];
export const raritySteps = (rarities: number): number[] => {
	const steps = rarities - 1;
	const last = RARITY_STEPS.length - 1;
	return Array.from({ length: Math.max(0, steps) }, (_unused, i) => {
		const at = steps === 1 ? 0 : (i * last) / (steps - 1);
		const low = Math.floor(at);
		const from = RARITY_STEPS[low];
		return low === at ? from : from * (RARITY_STEPS[low + 1] / from) ** (at - low);
	});
};

export type MockBackendOptions = {
	pack: ResolvedPack;
	faces: CardFace[];
	scenario?: Scenario;
	random?: () => number;
	/** Pretend network time, ms. */
	latency?: number;
};

export class MockPackRipBackend implements PackRipBackend {
	scenario: Scenario;
	private readonly shelf: MockTier[];
	private readonly weights: number[];
	private readonly rarities: string[];
	private readonly steps: number[];
	private readonly faces: CardFace[];
	private readonly random: () => number;
	private readonly latency: number;
	private readonly bonus = new Map<string, { tierId: string; used: boolean }>();
	private serial = 0;

	constructor(options: MockBackendOptions) {
		this.shelf = mockTiers(options.pack);
		this.weights = options.pack.demoWeights;
		this.rarities = options.pack.rarities.map((r) => r.id);
		this.steps = raritySteps(this.rarities.length);
		this.faces = options.faces;
		this.scenario = options.scenario ?? 'random';
		this.random = options.random ?? Math.random;
		this.latency = options.latency ?? 120;
	}

	async tiers(): Promise<PackTier[]> {
		return this.shelf.map(({ values: _values, cards: _cards, ...tier }) => tier);
	}

	async open(request: { tierId: string; fromBonusPack?: string }): Promise<Opening> {
		await new Promise((resolve) => setTimeout(resolve, this.latency));
		let tierId = request.tierId;
		if (request.fromBonusPack) {
			const pack = this.bonus.get(request.fromBonusPack);
			if (!pack || pack.used)
				throw new Error(`Unknown or used bonus pack ${request.fromBonusPack}`);
			pack.used = true;
			tierId = pack.tierId;
		}
		const tier = this.shelf.find((t) => t.id === tierId);
		if (!tier) throw new Error(`Unknown tier ${tierId}`);
		const split = this.split(tier, Boolean(request.fromBonusPack));
		const bonusPacks: BonusPack[] = split.packs.map((price) => {
			const id = `b${++this.serial}`;
			const packTier = this.shelf.find((t) => t.price === price)!;
			this.bonus.set(id, { tierId: packTier.id, used: false });
			return { id, tierId: packTier.id };
		});
		return {
			id: `o${++this.serial}`,
			tierId,
			budget: split.budget,
			cards: this.shares(split.card, split.count ?? tier.cards).map((value, _i, all) =>
				this.card(value, tier.price / all.length),
			),
			bonusPacks,
			fromBonusPack: request.fromBonusPack,
		};
	}

	/** Each face at each rarity it can have, worth what puts a card of this tier on that step. */
	async contents(tierId: string): Promise<PackContent[]> {
		const tier = this.shelf.find((t) => t.id === tierId);
		if (!tier) throw new Error(`Unknown tier ${tierId}`);
		const price = tier.price / tier.cards;
		const cents = (value: number) => Math.round(value * 100) / 100;
		return this.rarities.flatMap((rarity, i) => {
			const min = i ? cents(this.steps[i - 1] * price) : 0.05;
			const next = i < this.steps.length ? cents(this.steps[i] * price - 0.05) : tier.max;
			if (min > tier.max) return [];
			return this.facesOf(rarity).map((face) => ({
				...packCardFacts(face),
				id: `${face.id}-${rarity}`,
				name: face.name,
				image: face.image,
				rarity,
				min,
				max: Math.max(min, Math.min(next, tier.max)),
			}));
		});
	}

	/** The faces a rarity can show: its own and the ones of any, or all of them when it has none. */
	private facesOf(rarity: string): CardFace[] {
		const own = this.faces.filter((face) => !face.rarity || face.rarity === rarity);
		return own.length ? own : this.faces;
	}

	/** `total` in up to `count` parts of at least a cent each, some much larger than others. */
	private shares(total: number, count: number): number[] {
		if (count <= 1) return [total];
		const cents = Math.round(total * 100);
		const weights = Array.from({ length: count }, () => 0.08 + this.random() ** 3);
		const sum = weights.reduce((a, b) => a + b, 0);
		const parts = weights.map((w) => Math.floor((cents * w) / sum / 5) * 5);
		parts[0] += cents - parts.reduce((a, b) => a + b, 0);
		return parts.filter((part) => part > 0).map((part) => part / 100);
	}

	private card(value: number, price: number): CardRecord {
		const rarity = this.rarityFor(value, price);
		const faces = this.facesOf(rarity);
		const face = faces[Math.floor(this.random() * faces.length)];
		return {
			...packCardFacts(face),
			id: `${face.id}-${++this.serial}`,
			name: face.name,
			image: face.image,
			rarity,
			value,
		};
	}

	private rarityFor(value: number, price: number): string {
		return this.rarities[this.steps.filter((ratio) => value / price >= ratio).length];
	}

	/** The scripted scenarios this shelf is tall enough for, with what each deals. */
	scenarios(money: (amount: number) => string): { id: Scenario; title: string; sub: string }[] {
		const [a, b, c] = this.shelf.map((t) => money(t.price));
		const list: { id: Scenario; title: string; sub: string }[] = [
			{ id: 'random', title: 'Random', sub: 'Sample odds' },
		];
		if (!a) return list;
		list.push({
			id: 'single',
			title: 'Single card',
			sub: `${a} → ${money(this.shelf[0].price * 4)} card`,
		});
		if (b) list.push({ id: 'wild', title: 'Wildcard', sub: `${a} → ${a} card + ${b} pack` });
		if (c)
			list.push({ id: 'multi', title: 'Multi-pack', sub: `${a} → ${a} card + ${b} + ${c} packs` });
		if (b)
			list.push({
				id: 'chain',
				title: 'Tier ladder',
				sub: `${this.shelf.map((t) => money(t.price)).join(' → ')} pack`,
			});
		return list;
	}

	private split(tier: MockTier, bonus: boolean): Split {
		const preset = this.preset(tier, bonus);
		if (preset) return preset;
		const budget = this.draw(tier);
		const picked = bonus ? undefined : this.picked(tier, budget);
		if (picked) return picked;
		const packs: number[] = [];
		let remaining = budget;
		const eligible = () =>
			this.shelf.filter((t) => t.price > tier.price && t.price <= remaining - 1);
		if (eligible().length && this.random() < 0.35)
			for (let i = 0; i < 3; i++) {
				const options = eligible();
				if (!options.length) break;
				const next = options[Math.floor(this.random() * options.length)].price;
				packs.push(next);
				remaining -= next;
				if (this.random() >= 0.5) break;
			}
		return { budget, card: remaining, packs };
	}

	/** One reward off the tier's ladder, at the demo's odds. */
	private draw(tier: MockTier): number {
		const total = this.weights.reduce((sum, w) => sum + w, 0);
		let x = this.random() * total;
		for (let i = 0; i < this.weights.length; i++) {
			x -= this.weights[i];
			if (x < 0) return tier.values[i];
		}
		return tier.max;
	}

	/** What the player picked: `worth` in the pack's own cards, in one or in several, and a pack one tier
	 *  up on top where they asked for a mystery pack. */
	private picked(tier: MockTier, worth: number): Split | undefined {
		const counts: Partial<Record<Scenario, number>> = {
			noMystery: tier.cards,
			mystery: tier.cards,
			card: 1,
			cardPack: 1,
			cards: Math.max(SEVERAL, tier.cards),
			cardsPack: Math.max(SEVERAL, tier.cards),
		};
		const count = counts[this.scenario];
		if (count === undefined) return undefined;
		const next = this.shelf[this.shelf.indexOf(tier) + 1] ?? tier;
		const packs = ['mystery', 'cardPack', 'cardsPack'].includes(this.scenario) ? [next.price] : [];
		return {
			budget: packs.reduce((sum, price) => sum + price, worth),
			card: worth,
			packs,
			count,
		};
	}

	private preset(tier: MockTier, bonus: boolean): Split | undefined {
		const s = this.scenario;
		const [first, second, third] = this.shelf;
		const base = first.price;
		if (!bonus && tier.id === first.id) {
			if (s === 'single') return { budget: base * 4, card: base * 4, packs: [] };
			if ((s === 'wild' || s === 'chain') && second)
				return { budget: base + second.price, card: base, packs: [second.price] };
			if (s === 'multi' && third)
				return {
					budget: base + second.price + third.price,
					card: base,
					packs: [second.price, third.price],
				};
		}
		if (bonus && s === 'chain') {
			const next = this.shelf[this.shelf.indexOf(tier) + 1];
			const top = tier.values[2] ?? tier.max;
			return next
				? { budget: next.price + base, card: base, packs: [next.price] }
				: { budget: top, card: top, packs: [] };
		}
		return undefined;
	}
}
