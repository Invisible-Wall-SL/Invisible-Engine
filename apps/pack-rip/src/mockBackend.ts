import type { BonusPack, CardRecord, Opening, PackRipBackend, PackTier } from './types';

/**
 * A stand-in for the backend, with the owner's Pack Lab prototype's rules (pack_ripping_poc.html):
 * every opening draws ONE reward budget from the tier's ladder; if a strictly higher tier fits while
 * leaving at least 1 for the card, there is a 35% chance the budget is split into a card and 1–3
 * higher-tier bonus packs (after each, 50% to try another). The card gets the rest, so
 * card + bonus pack prices = budget. The top tier has no higher tier to win, so it wins packs of the
 * lower tiers instead (the prototype gave it none).
 *
 * Demo credits only. The weights are placeholders, not a proposed RTP.
 */

export type MockTier = PackTier & { values: number[] };

export const MOCK_TIERS: MockTier[] = [
	{ id: 'core', name: 'Core', price: 5, min: 1, max: 100, values: [1, 5, 15, 20, 50, 100] },
	{ id: 'rare', name: 'Rare', price: 10, min: 2, max: 250, values: [2, 10, 25, 50, 100, 250] },
	{ id: 'epic', name: 'Epic', price: 20, min: 4, max: 750, values: [4, 20, 55, 100, 300, 750] },
	{
		id: 'mythic',
		name: 'Mythic',
		price: 50,
		min: 10,
		max: 3000,
		values: [10, 50, 105, 250, 1000, 3000],
	},
	{
		id: 'apex',
		name: 'Apex',
		price: 100,
		min: 20,
		max: 10000,
		values: [20, 100, 250, 1000, 2500, 10000],
	},
];

export const MOCK_WEIGHTS = [45, 30, 15, 7, 2.8, 0.2];

/** A card face from the database. Until it exists: the owner's three placeholder cards. */
export type CardFace = { id: string; name: string; image: string };

export type Scenario = 'random' | 'single' | 'wild' | 'multi' | 'chain';

export const SCENARIOS: { id: Scenario; title: string; sub: string }[] = [
	{ id: 'random', title: 'Random', sub: 'Sample odds' },
	{ id: 'single', title: 'Single card', sub: '€5 → €20 card' },
	{ id: 'wild', title: 'Wildcard', sub: '€5 → €5 + €10 pack' },
	{ id: 'multi', title: 'Multi-pack', sub: '€5 → €5 + €10 + €20' },
	{ id: 'chain', title: 'Tier ladder', sub: '€5 → … → €100 pack' },
];

type Split = { budget: number; card: number; packs: number[] };

/** Card value ÷ tier price → rarity id. */
const rarityFor = (value: number, price: number): string => {
	const ratio = value / price;
	if (ratio >= 20) return 'legendary';
	if (ratio >= 5) return 'epic';
	if (ratio >= 2) return 'rare';
	if (ratio >= 1) return 'uncommon';
	return 'common';
};

export type MockBackendOptions = {
	faces: CardFace[];
	scenario?: Scenario;
	random?: () => number;
	/** Pretend network time, ms. */
	latency?: number;
};

export class MockPackRipBackend implements PackRipBackend {
	scenario: Scenario;
	private readonly faces: CardFace[];
	private readonly random: () => number;
	private readonly latency: number;
	private readonly bonus = new Map<string, { tierId: string; used: boolean }>();
	private serial = 0;

	constructor(options: MockBackendOptions) {
		this.faces = options.faces;
		this.scenario = options.scenario ?? 'random';
		this.random = options.random ?? Math.random;
		this.latency = options.latency ?? 120;
	}

	async tiers(): Promise<PackTier[]> {
		return MOCK_TIERS.map(({ values: _values, ...tier }) => tier);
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
		const tier = MOCK_TIERS.find((t) => t.id === tierId);
		if (!tier) throw new Error(`Unknown tier ${tierId}`);
		const split = this.split(tier, Boolean(request.fromBonusPack));
		const bonusPacks: BonusPack[] = split.packs.map((price) => {
			const id = `b${++this.serial}`;
			const packTier = MOCK_TIERS.find((t) => t.price === price)!;
			this.bonus.set(id, { tierId: packTier.id, used: false });
			return { id, tierId: packTier.id };
		});
		return {
			id: `o${++this.serial}`,
			tierId,
			budget: split.budget,
			card: this.card(split.card, tier.price),
			bonusPacks,
			fromBonusPack: request.fromBonusPack,
		};
	}

	private card(value: number, price: number): CardRecord {
		const face = this.faces[Math.floor(this.random() * this.faces.length)];
		return {
			id: `${face.id}-${++this.serial}`,
			name: face.name,
			image: face.image,
			rarity: rarityFor(value, price),
			value,
		};
	}

	private split(tier: MockTier, bonus: boolean): Split {
		const preset = this.preset(tier.price, bonus);
		if (preset) return preset;
		let x = this.random() * 100;
		let budget = tier.max;
		for (let i = 0; i < MOCK_WEIGHTS.length; i++) {
			x -= MOCK_WEIGHTS[i];
			if (x < 0) {
				budget = tier.values[i];
				break;
			}
		}
		const packs: number[] = [];
		let remaining = budget;
		const top = tier.price === Math.max(...MOCK_TIERS.map((t) => t.price));
		const eligible = () =>
			MOCK_TIERS.filter(
				(t) => (top ? t.price < tier.price : t.price > tier.price) && t.price <= remaining - 1,
			);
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

	private preset(price: number, bonus: boolean): Split | undefined {
		const s = this.scenario;
		if (!bonus && price === 5) {
			if (s === 'single') return { budget: 20, card: 20, packs: [] };
			if (s === 'wild' || s === 'chain') return { budget: 15, card: 5, packs: [10] };
			if (s === 'multi') return { budget: 35, card: 5, packs: [10, 20] };
		}
		if (bonus && s === 'chain') {
			const next = ({ 10: 20, 20: 50, 50: 100 } as Record<number, number>)[price];
			return next
				? { budget: next + 5, card: 5, packs: [next] }
				: { budget: 250, card: 250, packs: [] };
		}
		return undefined;
	}
}
