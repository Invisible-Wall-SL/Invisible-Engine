import type { ResolvedPack } from 'game-config/src/packGame';

import type { BonusPack, CardRecord, Opening, PackRipBackend, PackTier } from './types';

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

/** A card face from the database. Until it exists: the owner's three placeholder cards. */
export type CardFace = { id: string; name: string; image: string };

export type Scenario = 'random' | 'single' | 'wild' | 'multi' | 'chain';

type Split = { budget: number; card: number; packs: number[] };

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
			cards: this.shares(split.card, tier.cards).map((value, _i, all) =>
				this.card(value, tier.price / all.length),
			),
			bonusPacks,
			fromBonusPack: request.fromBonusPack,
		};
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
		const face = this.faces[Math.floor(this.random() * this.faces.length)];
		return {
			id: `${face.id}-${++this.serial}`,
			name: face.name,
			image: face.image,
			rarity: this.rarityFor(value, price),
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
		const total = this.weights.reduce((sum, w) => sum + w, 0);
		let x = this.random() * total;
		let budget = tier.max;
		for (let i = 0; i < this.weights.length; i++) {
			x -= this.weights[i];
			if (x < 0) {
				budget = tier.values[i];
				break;
			}
		}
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
