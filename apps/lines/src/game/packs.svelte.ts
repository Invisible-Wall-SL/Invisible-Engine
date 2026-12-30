import {
	createPackDriver,
	PACK_MOST_AT_ONCE,
	valueSource,
	type PackCardView,
	type PackContentView,
	type PackDriver,
	type PackView,
} from 'engine-game';
import type { PACK_ENGINE_KEYS } from 'engine-flow-v2';
import {
	registerComponentValues,
	registerInstanceValues,
	registerRepeaterSources,
	unregisterInstanceValues,
	type InstanceValueSource,
	type RepeaterItem,
} from 'engine-layout';
import { spawnStore } from 'engine-layout/svelte';
import {
	normalizeGameConfigDoc,
	PACK_CARD_FACTS,
	resolvePack,
	type ResolvedPack,
} from 'game-config';
import {
	MockPackRipBackend,
	PACK_DEMO_OPENINGS,
	packFaces,
	type PackDemoOpening,
} from 'game-config/src/packDemo';
import { repeaterSource } from 'components-ui-html';
import { stateBet } from 'state-shared';
import { numberToCurrencyString } from 'utils-shared/amount';

import { bakedGameConfig } from '../editor-scenes';
import { registerBoardEffects, registerBoardValues } from './flowBoardEffects';
import { getFlowV2 } from './flowV2InterpreterHolder';
import { statePacks } from './packsState.svelte';
import { stateApp } from './stateApp';
import { stateLayoutDerived } from './stateLayout';

/**
 * THE PACK RUNTIME (`docs/design/pack-template.md` §4): the shared runtime's family branch for a
 * pack-opening game.
 *
 * `engine-game`'s driver holds the shelf, the pack in hand, its cards and the collection; this module
 * hands them to what the author made. It draws nothing and times nothing: every page is a screen,
 * every pack and card a component, and the opening a Flow graph.
 *
 *  - LISTS for repeaters: the shop's `packShelf`, `packTiers` and `packQuantities`, the opening's
 *    `packPips`, `packCards` and `packWonNow`, `wonPacks`, `packCollection` and `packContents`. A
 *    list of ONE is how a placed component follows something: `packSelected` the pack looked at,
 *    `packInHand` the one being opened, `packResult` what it held, `packFocus` a card up close,
 *    `packInspected` one of the collection, `packStats` the session.
 *  - VALUES for readouts: `packs.*`; the player's balance is the shared `balance`.
 *  - For FLOW: the signals, the actions, and `$engine` reads (`PACK_VOCAB`).
 *  - For a SPAWNED component: `showCard` / `showPack` feed it that card's or pack's values, under
 *    the same names a repeater item carries, so one Card component serves both. It takes the ones it
 *    declares as fed by the engine, and hands them to what is inside it.
 */

/** The URL parameter that pins the demo's draws (the playtester and the screen scripts use it). */
export const PACK_SEED_PARAM = 'pkseed';

type Values = Record<string, unknown>;

/** A spawned instance's values, as a store it subscribes to when it mounts. */
class ShownValues implements InstanceValueSource {
	private values: Values = {};
	private runs = new Set<(values: Values) => void>();
	/** The card it shows, by index: it hears when that card is kept or sold. */
	card?: number;
	set(next: Values) {
		this.values = next;
		for (const run of [...this.runs]) run(next);
	}
	patch(next: Values) {
		this.set({ ...this.values, ...next });
	}
	get(key: string): unknown {
		return this.values[key];
	}
	subscribe(run: (values: Values) => void) {
		this.runs.add(run);
		run(this.values);
		return () => void this.runs.delete(run);
	}
}

let driver: PackDriver | undefined;
let demo: MockPackRipBackend | undefined;
/** What each live spawned instance shows, by instance id. */
// Bookkeeping, never rendered: each `ShownValues` tells its own component.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const shown = new Map<string, ShownValues>();
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const watched = new Map<string, () => void>();

/** `#rrggbb` as the number a tint takes. */
const tint = (color: string) => Number.parseInt(color.slice(1), 16);

/** The card as far as `step` of its climb, so a tease never gives its rarity away early. */
const cardAtStep = (card: PackCardView, step: unknown): PackCardView => {
	const at = typeof step === 'number' ? card.steps[step] : undefined;
	return at ? { ...card, ...at, id: card.id, rarityId: at.id, rarityLabel: at.label } : card;
};

/** An amount as the page writes it: no decimals on a whole one. */
const money = (value: number) => {
	const written = numberToCurrencyString(value);
	return Number.isInteger(value) ? written.replace(/[.,]00(?!\d)/, '') : written;
};
const total = (list: readonly { value: number }[]) =>
	Math.round(list.reduce((sum, { value }) => sum + value, 0) * 100) / 100;

const fateValues = ({ fate }: PackCardView): Values => ({
	kept: fate === 'kept' ? 1 : 0,
	sold: fate === 'sold' ? 1 : 0,
});

const inOneLine = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ');

const cardValues = (card: PackCardView): Values => ({
	index: card.index,
	name: card.name,
	...Object.fromEntries(
		PACK_CARD_FACTS.flatMap((fact) => [
			[fact, card.facts[fact] ?? ''],
			[`${fact}Known`, card.facts[fact] ? 1 : 0],
		]),
	),
	released: inOneLine(card.facts.set, card.facts.year),
	about: inOneLine(card.facts.game, card.facts.year),
	value: card.value,
	price: money(card.value),
	rarity: card.rarity,
	fromTop: card.fromTop,
	rarityLabel: card.rarityLabel,
	rarityCaps: card.rarityLabel.toUpperCase(),
	glowAmount: card.glow,
	// Art the game has none of is left out, so the component's own stays.
	...(card.image ? { frontImage: card.image } : {}),
	...(card.foilMask ? { foilMaskImage: card.foilMask } : {}),
	...(look?.cardBack ? { backImage: look.cardBack } : {}),
	foilStyle: card.foil,
	// Stronger the rarer it is, from half way.
	foilStrength: Math.min(1, 0.45 + 0.14 * card.rarity),
	tintColor: tint(card.color),
	glowColor: tint(card.color),
	lightColor: tint(card.color),
	seen: card.seen ? 1 : 0,
	...fateValues(card),
	size: 1,
});

/** The cards on screen learn that they were kept or sold. */
const tellFates = () => {
	for (const values of shown.values()) {
		const card = statePacks.cards.find(({ index }) => index === values.card);
		if (card) values.patch(fateValues(card));
	}
};

const packValues = (pack: PackView): Values => ({
	title: pack.name,
	titleCaps: pack.name.toUpperCase(),
	description: pack.tagline,
	value: pack.price,
	price: money(pack.price),
	least: money(pack.min),
	most: money(pack.max),
	...(pack.image ? { packImage: pack.image } : {}),
	lightColor: tint(pack.color),
	tintColor: tint(pack.color),
	won: pack.won ? 1 : 0,
	affordable: pack.won || pack.price <= statePacks.balance ? 1 : 0,
	selected: !pack.won && pack.tier === statePacks.selected ? 1 : 0,
});

/** A won pack in a list: it keeps its tier to itself until it is taken in hand. */
const mysteryValues = (pack: PackView): Values => {
	const color = tint(look?.colors.wildcard ?? '#b49aff');
	const title = look?.words.wildcard ?? '';
	const { packImage: _own, ...values } = packValues(pack);
	return {
		...values,
		title,
		titleCaps: title.toUpperCase(),
		description: '',
		price: '',
		mystery: true,
		lightColor: color,
		tintColor: color,
		...(look?.mysteryPackArt ? { packImage: look.mysteryPackArt } : {}),
	};
};

const contentValues = (card: PackContentView): Values => ({
	...cardValues(card),
	price: card.min === card.max ? money(card.max) : `${money(card.min)} – ${money(card.max)}`,
});

let look: ResolvedPack | undefined;
/** What the next packs hold, as the player picked it: demo play only. */
let demoOpening = $state<PackDemoOpening>('random');

/** The cards of the collection keep their own index within their pack, so the list numbers them. */
const cardItem = (card: PackCardView, i: number): RepeaterItem => ({
	key: String(i),
	value: i,
	values: cardValues(card),
});

/** What this opening won, less each once it is taken in hand. */
const wonNowLeft = () =>
	statePacks.wonNow.filter((p) => statePacks.wonPacks.some((left) => left.id === p.id));

const wonItem = (pack: PackView): RepeaterItem => ({
	key: pack.id,
	value: pack.price,
	values: mysteryValues(pack),
	onSelect: () => void driver?.takeWon(pack.id),
});

/** One item under a key that stays, so the component that shows it is never remounted. */
const theOne = (values: Values, onSelect?: () => void): RepeaterItem[] => [
	{ key: 'one', values, ...(onSelect ? { onSelect } : {}) },
];

const selectedPack = () => statePacks.shelf.find((p) => p.tier === statePacks.selected);

const buySelected = () => void driver?.buy(statePacks.selected, statePacks.quantity);

const selectedValues = (pack: PackView): Values => {
	const count = statePacks.quantity;
	const cost = pack.price * count;
	return {
		...packValues(pack),
		count,
		times: `${count}x`,
		cost: money(cost),
		affordable: cost <= statePacks.balance ? 1 : 0,
	};
};

/** The pack in hand, and how many of it. */
const inHandValues = (pack: PackView): Values => {
	const { packs } = statePacks;
	return {
		...packValues(pack),
		count: packs,
		packsShown: packs,
		cardsInside: pack.cards,
		...(look?.cardBack ? { cardBackImage: look.cardBack } : {}),
		times: packs > 1 ? `${packs}x ` : '',
		cost: money(pack.price * packs),
	};
};

/** What the opening came to: `5 cards €4 + 1 bonus pack €50 = €54`, and its best card's rarity. */
const resultValues = (): Values => {
	const { cards, wonNow, pack, packs } = statePacks;
	if (!cards.length || !pack) return {};
	const best = cards.reduce((top, card) => (card.rarity > top.rarity ? card : top));
	const won = wonNow.map(({ price }) => ({ value: price }));
	const all = total([...cards, ...won]);
	const parts = [`${cards.length} ${cards.length === 1 ? 'card' : 'cards'} ${money(total(cards))}`];
	if (won.length) {
		const word = `${look?.words.wildcardFound.toLowerCase()}${won.length > 1 ? 's' : ''}`;
		parts.push(`${won.length} ${word} ${money(total(won))}`);
	}
	return {
		...packValues(pack),
		total: money(all),
		left: money(total(cardsLeft())),
		soldFor: money(total(cards.filter(({ fate }) => fate === 'sold'))),
		rarityLabel: best.rarityLabel,
		rarityCaps: best.rarityLabel.toUpperCase(),
		tintColor: tint(best.color),
		times: packs > 1 ? `${packs}x ` : '',
		price: money(pack.price * packs),
		count: packs,
		cost: money(pack.price * packs),
		sum: `${parts.join(' + ')} = <a>${money(all)}</a> ${look?.words.budget}`,
	};
};

/** One mark per card of the packs in hand, filled once the opening has shown it. */
const pips = (): RepeaterItem[] => {
	const { cards, opened, pack, packs } = statePacks;
	if (opened) return cards.map((card) => ({ key: `${card.index}`, values: cardValues(card) }));
	return Array.from({ length: (pack?.cards ?? 0) * packs }, (_unused, i) => ({
		key: `${i}`,
		values: { seen: 0 },
	}));
};

const focusValues = (): RepeaterItem[] => {
	const card = statePacks.cards.find((c) => c.index === statePacks.focus);
	if (!card) return [];
	const left = cardsLeft();
	const at = left.findIndex((c) => c.index === card.index);
	return theOne({ ...cardValues(card), place: `${at + 1} / ${left.length}` });
};
/** `by` cards further among the ones not settled yet, round and round. */
const focusAfter = (by: number) => {
	const left = cardsLeft();
	const at = left.findIndex((c) => c.index === statePacks.focus);
	return left.length ? left[(Math.max(0, at) + by + left.length) % left.length].index : -1;
};

/**
 * Give every instance spawned into any layer its value store. A component looks its source up once,
 * when it mounts, which is before the Flow node after its spawn runs, so the store must be there
 * first and `showCard` only fills it. Called before each signal: a layer is declared when the flow
 * starts, after this module.
 */
export function watchSpawnedInstances() {
	const live = spawnStore();
	for (const layer of live.layers()) {
		if (watched.has(layer)) continue;
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const mine = new Set<string>();
		watched.set(
			layer,
			live.subscribe(layer, (instances) => {
				// eslint-disable-next-line svelte/prefer-svelte-reactivity
				const now = new Set(instances.map((i) => i.id));
				for (const id of now) {
					if (mine.has(id)) continue;
					mine.add(id);
					const values = new ShownValues();
					shown.set(id, values);
					registerInstanceValues({ [id]: values });
				}
				for (const id of mine) {
					if (now.has(id)) continue;
					mine.delete(id);
					shown.delete(id);
					unregisterInstanceValues(id);
				}
			}),
		);
	}
}

const instanceIdOf = (instance: unknown): string =>
	typeof instance === 'object' && instance !== null && 'id' in instance
		? String(instance.id)
		: String(instance ?? '');

const cardIndex = (card: unknown): number | undefined =>
	typeof card === 'number' ? card : undefined;

const packNamed = (name: unknown): PackView | null | undefined =>
	typeof name === 'string' && name
		? (statePacks.wonPacks.find((p) => p.id === name) ??
			statePacks.shelf.find((p) => p.tier === name))
		: statePacks.pack;

/** From the highest value down: how the opening's cards are laid out and gone through. */
const byValue = () => $state.snapshot(statePacks.cards).sort((a, b) => b.value - a.value);

const cardsLeft = () => byValue().filter((c) => c.fate === 'open');

/** What `arrangeCards` last asked for: how many cards fit side by side and in lines at full size, and
 *  how much larger a few of them may stand. */
type Room = { across: number; down: number; largest: number };
let room: { any: Room; portrait: Room } | undefined;
const atLeast = (value: unknown, least: number, unset: number) => {
	const n = Number(value);
	return Number.isFinite(n) && n >= least ? n : unset;
};

/** The most cards a line can hold for `count` of them to stand as large as `room` allows. */
const bestFit = (count: number, { across, down, largest }: Room) => {
	let best = { width: 1, size: 0 };
	for (let width = 1; width <= count; width++) {
		const lines = Math.ceil(count / width);
		const size = Math.min(largest, across / width, down / lines);
		if (size > best.size) best = { width, size };
	}
	return best;
};

/** Each card's place in centred lines, counted from the middle in cards of full size, with the `size`
 *  it stands at, so one multiplication each way in Flow places any number of them. */
const inLines = (cards: PackCardView[]) => {
	const asked = stateLayoutDerived.layoutType() === 'portrait' ? room?.portrait : room?.any;
	const { width, size } = asked
		? bestFit(cards.length, asked)
		: { width: Math.max(1, cards.length), size: 1 };
	const lines = Math.ceil(cards.length / width);
	return cards.map((card, i) => {
		const line = Math.floor(i / width);
		const inLine = Math.min(width, cards.length - line * width);
		return {
			...card,
			place: card.index,
			along: cards.length > 1 ? i / (cards.length - 1) : 0,
			fromEnd: cards.length > 1 ? 1 - i / (cards.length - 1) : 0,
			column: ((i % width) - (inLine - 1) / 2) * size,
			line: (line - (lines - 1) / 2) * size,
			size,
		};
	});
};

const ENGINE_READS: Record<(typeof PACK_ENGINE_KEYS)[number], () => unknown> = {
	cards: () => inLines($state.snapshot(statePacks.cards)),
	cardsBestLast: () =>
		inLines($state.snapshot(statePacks.cards).sort((a, b) => a.rarity - b.rarity)),
	cardsByValue: () => inLines(byValue()),
	wonPacks: () => $state.snapshot(statePacks.wonPacks),
	shelf: () => $state.snapshot(statePacks.shelf),
	cardCount: () => statePacks.cards.length,
	packCount: () => statePacks.packs,
	packQuantity: () => statePacks.quantity,
	focusedCard: () => statePacks.focus,
	cardsLeft: () => cardsLeft().length,
	cardsLeftValue: () => total(cardsLeft()),
	wonPackCount: () => statePacks.wonPacks.length,
	collectionCount: () => statePacks.collection.length,
	inspectedCard: () => statePacks.inspected,
	turbo: () => stateBet.isTurbo,
};

/** mulberry32: the demo's draws from a pinned seed. */
const seededRandom = (seed: string) => {
	let a = 0;
	for (const c of seed) a = (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), a | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
};

const demoRandom = () => {
	const seed =
		typeof window === 'undefined'
			? null
			: new URLSearchParams(window.location.search).get(PACK_SEED_PARAM);
	return seed ? seededRandom(seed) : Math.random;
};

/**
 * Start the driver and register what the layout and the flow read. Called from `Game.svelte`'s init
 * for a pack game only, BEFORE the layout mounts: a readout or a repeater looks its source up once.
 */
export function startPacks(): () => void {
	const doc = normalizeGameConfigDoc(bakedGameConfig());
	if (!doc) throw new Error('packs: the game has no config');
	const pack = resolvePack(doc.pack);
	look = pack;
	stateBet.currency = pack.currency as typeof stateBet.currency;
	// The game server's wire is agreed at S6; until then every pack game plays the demo.
	demo ??= new MockPackRipBackend({ pack, faces: packFaces(pack), random: demoRandom() });
	driver ??= createPackDriver({
		pack,
		backend: demo,
		state: statePacks,
		signal: (name, payload) => {
			watchSpawnedInstances();
			void getFlowV2()?.dispatch(name, payload);
		},
	});
	const d = driver;

	registerBoardEffects({
		buyPack: (payload) =>
			void d.buy(String(payload.tier || statePacks.selected), atLeast(payload.count, 1, 1)),
		selectPack: (payload) => d.select(String(payload.tier ?? '')),
		setPackQuantity: (payload) =>
			d.setQuantity(
				payload.along === undefined
					? Number(payload.count)
					: 1 + Number(payload.along) * (PACK_MOST_AT_ONCE - 1),
			),
		lookInside: () => void d.lookInside(),
		setDemoOpening: (payload) => {
			const picked = PACK_DEMO_OPENINGS.find((opening) => opening === payload.opening);
			if (!picked || !demo) return;
			demo.scenario = picked;
			demoOpening = picked;
		},
		seeCard: (payload) => d.see(Number(payload.card)),
		focusCard: (payload) =>
			d.focus(
				payload.by === undefined ? (cardIndex(payload.card) ?? -1) : focusAfter(Number(payload.by)),
			),
		takeWonPack: (payload) => void d.takeWon(typeof payload.pack === 'string' ? payload.pack : ''),
		openPack: () => void d.open(),
		keepCards: (payload) => {
			d.keep(cardIndex(payload.card));
			tellFates();
		},
		sellCards: (payload) => {
			d.sell(cardIndex(payload.card));
			tellFates();
		},
		sellCollected: (payload) => void d.sellCollected(cardIndex(payload.card)),
		inspectCard: (payload) => d.inspect(payload.card === undefined ? -1 : Number(payload.card)),
		arrangeCards: (payload) => {
			const read = (across: unknown, down: unknown, unset?: Room): Room => ({
				across: atLeast(across, 1, unset?.across ?? Infinity),
				down: atLeast(down, 1, unset?.down ?? Infinity),
				largest: atLeast(payload.largest, 1, 1),
			});
			const any = read(payload.across, payload.down);
			room = { any, portrait: read(payload.acrossPortrait, payload.downPortrait, any) };
		},
		showCard: (payload) => {
			const card = statePacks.cards[Number(payload.card)];
			const values = shown.get(instanceIdOf(payload.instance));
			if (!card || !values) return;
			values.card = card.index;
			values.set({
				...cardValues(cardAtStep(card, payload.step)),
				size: atLeast(payload.size, 0.01, 1),
			});
		},
		showPack: (payload) => {
			const view = packNamed(payload.pack);
			if (view)
				shown
					.get(instanceIdOf(payload.instance))
					?.set(view === statePacks.pack ? inHandValues(view) : packValues(view));
		},
		takeCards: (payload) => {
			const values = shown.get(instanceIdOf(payload.instance));
			const inside = Number(values?.get('cardsInside'));
			if (values && inside > 0)
				values.patch({ cardsInside: Math.max(0, inside - atLeast(payload.count, 1, 1)) });
		},
		lightPack: (payload) => {
			const card = statePacks.cards[Number(payload.card)];
			if (card)
				shown
					.get(instanceIdOf(payload.instance))
					?.patch({ insideColor: tint(cardAtStep(card, payload.step).color) });
		},
	});
	registerBoardValues((key) =>
		Object.hasOwn(ENGINE_READS, key) ? ENGINE_READS[key as keyof typeof ENGINE_READS]() : undefined,
	);
	registerRepeaterSources({
		packShelf: repeaterSource(() =>
			statePacks.shelf.map((p) => ({
				key: p.id,
				value: p.price,
				values: packValues(p),
				centred: p.tier === statePacks.selected,
				onCentre: () => d.select(p.tier),
				onSelect: buySelected,
			})),
		),
		packTiers: repeaterSource(() =>
			statePacks.shelf.map((p) => ({
				key: p.id,
				value: p.price,
				values: packValues(p),
				onSelect: () => d.select(p.tier),
			})),
		),
		packSelected: repeaterSource(() => {
			const pack = selectedPack();
			return pack ? theOne(selectedValues(pack), buySelected) : [];
		}),
		packQuantities: repeaterSource(() =>
			Array.from({ length: PACK_MOST_AT_ONCE }, (_unused, i) => ({
				key: `${i + 1}`,
				value: i + 1,
				values: {
					times: `${i + 1}x`,
					selected: statePacks.quantity === i + 1 ? 1 : 0,
					lightColor: tint(selectedPack()?.color ?? '#ffffff'),
				},
				onSelect: () => d.setQuantity(i + 1),
			})),
		),
		packContents: repeaterSource(() =>
			statePacks.contents.map((card) => ({ key: card.id, values: contentValues(card) })),
		),
		packInHand: repeaterSource(() => {
			const { pack } = statePacks;
			return pack ? theOne(inHandValues(pack)) : [];
		}),
		packPips: repeaterSource(pips),
		packResult: repeaterSource(() => {
			const { pack, packs } = statePacks;
			return theOne(resultValues(), () => void d.buy(pack?.tier ?? '', packs));
		}),
		packFocus: repeaterSource(focusValues),
		packInspected: repeaterSource(() => {
			const card = statePacks.collection[statePacks.inspected];
			return card ? theOne({ ...cardValues(card), place: '' }) : [];
		}),
		packWonNow: repeaterSource(() => wonNowLeft().map(wonItem)),
		packStats: repeaterSource(() =>
			theOne({
				title: pack.title.toUpperCase(),
				eyebrow: pack.eyebrow.toUpperCase(),
				worth: money(total(statePacks.collection)),
				spent: money(statePacks.spent),
				packsOpened: `${statePacks.packsOpened}`,
				cardCount: `${statePacks.collection.length}`,
				wonCount: `${statePacks.wonPacks.length}`,
				soldFor: money(statePacks.soldFor),
				balance: money(statePacks.balance),
			}),
		),
		packCards: repeaterSource(() => byValue().map(cardItem)),
		wonPacks: repeaterSource(() => statePacks.wonPacks.map(wonItem)),
		packCollection: repeaterSource(() =>
			statePacks.collection.map((card, i) => ({
				...cardItem(card, i),
				onSelect: () => d.inspect(i),
			})),
		),
	});
	const unregisterValues = registerComponentValues({
		'packs.cardCount': valueSource(() => statePacks.cards.length),
		'packs.cardsLeft': valueSource(() => cardsLeft().length),
		'packs.cardsLeftValue': valueSource(() => total(cardsLeft()), numberToCurrencyString),
		'packs.packCount': valueSource(() => statePacks.packs),
		'packs.wonPackCount': valueSource(() => statePacks.wonPacks.length),
		'packs.wonNowCount': valueSource(() => wonNowLeft().length),
		'packs.collectionCount': valueSource(() => statePacks.collection.length),
		'packs.demo': valueSource(() => (demo ? 1 : 0)),
		...Object.fromEntries(
			PACK_DEMO_OPENINGS.flatMap((opening) => {
				const of = (packs: () => boolean) =>
					valueSource(() => (demoOpening === opening && packs() ? 1 : 0));
				return [
					[`packs.demo.${opening}`, of(() => true)],
					[`packs.demo.${opening}.one`, of(() => statePacks.quantity === 1)],
					[`packs.demo.${opening}.several`, of(() => statePacks.quantity > 1)],
				];
			}),
		),
	});
	const stopBalance = $effect.root(() => {
		$effect(() => {
			stateBet.balanceAmount = statePacks.balance;
		});
	});
	return () => {
		stopBalance();
		unregisterValues();
		for (const stop of watched.values()) stop();
		watched.clear();
	};
}

let stocked = false;
/** Stock the shelf once the game is up, so the flow hears `shelfReady`. */
export function stockShelf() {
	watchSpawnedInstances();
	if (stocked || !driver) return;
	stocked = true;
	// A browser takes a moving finger for its own pan and cancels the press (`pointercancel`), which
	// ended every slice and every turn of the shop on a phone: the game keeps the whole touch.
	stateApp.pixiApplication?.canvas.style.setProperty('touch-action', 'none');
	void driver.stock();
}
