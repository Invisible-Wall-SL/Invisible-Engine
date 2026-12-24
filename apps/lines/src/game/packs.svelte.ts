import {
	createPackDriver,
	valueSource,
	type PackCardView,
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
import { normalizeGameConfigDoc, resolvePack } from 'game-config';
import { MockPackRipBackend } from 'game-config/src/packDemo';
import { repeaterSource } from 'components-ui-html';
import { stateBet } from 'state-shared';
import { numberToCurrencyString } from 'utils-shared/amount';

import { bakedGameConfig } from '../editor-scenes';
import { registerBoardEffects, registerBoardValues } from './flowBoardEffects';
import { getFlowV2 } from './flowV2InterpreterHolder';
import { statePacks } from './packsState.svelte';
import { stateLayoutDerived } from './stateLayout';

/**
 * THE PACK RUNTIME (`docs/design/pack-template.md` §4): the shared runtime's family branch for a
 * pack-opening game.
 *
 * `engine-game`'s driver holds the shelf, the pack in hand, its cards and the collection; this module
 * hands them to what the author made. It draws nothing and times nothing: every page is a screen,
 * every pack and card a component, and the opening a Flow graph.
 *
 *  - LISTS for repeaters: `packShelf`, `packCards`, `wonPacks`, `packCollection`.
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
	set(next: Values) {
		this.values = next;
		for (const run of [...this.runs]) run(next);
	}
	subscribe(run: (values: Values) => void) {
		this.runs.add(run);
		run(this.values);
		return () => void this.runs.delete(run);
	}
}

let driver: PackDriver | undefined;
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

const cardValues = (card: PackCardView): Values => ({
	index: card.index,
	name: card.name,
	value: card.value,
	price: numberToCurrencyString(card.value),
	rarity: card.rarity,
	fromTop: card.fromTop,
	rarityLabel: card.rarityLabel,
	glowAmount: card.glow,
	// Art the game has none of is left out, so the component's own stays.
	...(card.image ? { frontImage: card.image } : {}),
	...(card.foilMask ? { foilMaskImage: card.foilMask } : {}),
	...(cardBack ? { backImage: cardBack } : {}),
	foilStyle: card.foil,
	tintColor: tint(card.color),
	glowColor: tint(card.color),
	kept: card.fate === 'kept' ? 1 : 0,
	sold: card.fate === 'sold' ? 1 : 0,
});

const packValues = (pack: PackView): Values => ({
	title: pack.name,
	description: pack.tagline,
	value: pack.price,
	price: numberToCurrencyString(pack.price),
	...(pack.image ? { packImage: pack.image } : {}),
	lightColor: tint(pack.color),
	tintColor: tint(pack.color),
	won: pack.won ? 1 : 0,
	affordable: pack.won || pack.price <= statePacks.balance ? 1 : 0,
});

let cardBack: string | undefined;

/** The cards of the collection keep their own index within their pack, so the list numbers them. */
const cardItem = (card: PackCardView, i: number): RepeaterItem => ({
	key: String(i),
	value: i,
	values: cardValues(card),
});

const packItem = (pack: PackView, take: () => void): RepeaterItem => ({
	key: pack.id,
	value: pack.price,
	values: packValues(pack),
	onSelect: take,
});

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

const cardsLeft = () => statePacks.cards.filter((c) => c.fate === 'open');

/** What `arrangeCards` last asked for: the most cards side by side. */
let across = { any: Infinity, portrait: Infinity };
const most = (value: unknown, unset: number) => {
	const n = Math.floor(Number(value));
	return n >= 1 ? n : unset;
};

/** Each card's place in lines of at most `across`, counted from the middle (-1, 0, 1 for three side
 *  by side), so one multiplication each way in Flow centres any number of them. A short last line is
 *  centred too. */
const inLines = (cards: PackCardView[]) => {
	const portrait = stateLayoutDerived.layoutType() === 'portrait';
	const width = Math.min(portrait ? across.portrait : across.any, Math.max(1, cards.length));
	const lines = Math.ceil(cards.length / width);
	return cards.map((card, i) => {
		const line = Math.floor(i / width);
		const inLine = Math.min(width, cards.length - line * width);
		return {
			...card,
			column: (i % width) - (inLine - 1) / 2,
			line: line - (lines - 1) / 2,
		};
	});
};

const ENGINE_READS: Record<(typeof PACK_ENGINE_KEYS)[number], () => unknown> = {
	cards: () => inLines($state.snapshot(statePacks.cards)),
	cardsBestLast: () =>
		inLines($state.snapshot(statePacks.cards).sort((a, b) => a.rarity - b.rarity)),
	wonPacks: () => $state.snapshot(statePacks.wonPacks),
	shelf: () => $state.snapshot(statePacks.shelf),
	cardCount: () => statePacks.cards.length,
	cardsLeft: () => cardsLeft().length,
	cardsLeftValue: () => cardsLeft().reduce((sum, c) => sum + c.value, 0),
	wonPackCount: () => statePacks.wonPacks.length,
	collectionCount: () => statePacks.collection.length,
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
	cardBack = pack.cardBack;
	stateBet.currency = pack.currency as typeof stateBet.currency;
	driver ??= createPackDriver({
		pack,
		// The game server's wire is agreed at S6; until then every pack game plays the demo.
		backend: new MockPackRipBackend({
			pack,
			faces: pack.rarities.map((_r, i) => ({
				id: `card${i + 1}`,
				name: `Card ${i + 1}`,
				image: '',
			})),
			random: demoRandom(),
		}),
		state: statePacks,
		signal: (name, payload) => {
			watchSpawnedInstances();
			void getFlowV2()?.dispatch(name, payload);
		},
	});
	const d = driver;

	registerBoardEffects({
		buyPack: (payload) => void d.buy(String(payload.tier ?? '')),
		takeWonPack: (payload) => void d.takeWon(typeof payload.pack === 'string' ? payload.pack : ''),
		openPack: () => void d.open(),
		keepCards: (payload) => void d.keep(cardIndex(payload.card)),
		sellCards: (payload) => void d.sell(cardIndex(payload.card)),
		arrangeCards: (payload) => {
			const any = most(payload.across, Infinity);
			across = { any, portrait: most(payload.acrossPortrait, any) };
		},
		showCard: (payload) => {
			const card = statePacks.cards[Number(payload.card)];
			if (card)
				shown.get(instanceIdOf(payload.instance))?.set(cardValues(cardAtStep(card, payload.step)));
		},
		showPack: (payload) => {
			const view = packNamed(payload.pack);
			if (view) shown.get(instanceIdOf(payload.instance))?.set(packValues(view));
		},
	});
	registerBoardValues((key) =>
		Object.hasOwn(ENGINE_READS, key) ? ENGINE_READS[key as keyof typeof ENGINE_READS]() : undefined,
	);
	registerRepeaterSources({
		packShelf: repeaterSource(() =>
			statePacks.shelf.map((p) => packItem(p, () => void d.buy(p.tier))),
		),
		packCards: repeaterSource(() => statePacks.cards.map(cardItem)),
		wonPacks: repeaterSource(() =>
			statePacks.wonPacks.map((p) => packItem(p, () => void d.takeWon(p.id))),
		),
		packCollection: repeaterSource(() => statePacks.collection.map(cardItem)),
	});
	const unregisterValues = registerComponentValues({
		'packs.cardCount': valueSource(() => statePacks.cards.length),
		'packs.cardsLeft': valueSource(() => cardsLeft().length),
		'packs.cardsLeftValue': valueSource(
			() => cardsLeft().reduce((sum, c) => sum + c.value, 0),
			numberToCurrencyString,
		),
		'packs.wonPackCount': valueSource(() => statePacks.wonPacks.length),
		'packs.collectionCount': valueSource(() => statePacks.collection.length),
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
	void driver.stock();
}
