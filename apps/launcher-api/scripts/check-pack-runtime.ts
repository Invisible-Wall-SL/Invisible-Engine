/**
 * A pack game, played headless end to end (`docs/design/pack-template.md` S2):
 *   pnpm --filter launcher-api check:pack-runtime
 *
 *  1. THE MECHANIC: a pack config is playable, with no reels, bets, slot session or slot wallet, and
 *     is the only one with `packs`.
 *  2. THE SHOP on the demo: buying takes the price, opening gives the tier's cards, their values and
 *     the won packs add up to the reward, selling pays, keeping collects, a won pack is free. Several
 *     packs are bought and opened as one, the player can ask for one card or several, with or without a
 *     mystery pack, and every card says what its author wrote of it.
 *  3. A REFUSAL IS A SIGNAL and changes nothing: no such pack, too little balance, a pack in hand not
 *     opened, a purchase under way, a server that does not answer.
 *  4. RARITIES ARE THE AUTHOR'S: on a ladder of any length a card's `fromTop` is 0 for the best and its
 *     steps climb to its own; a rarity the config lacks plays as the lowest.
 *  5. A FLOW PLAYS THE OPENING: on the real interpreter a graph buys a five-card pack, waits for the
 *     player, opens it, loops the cards one by one (spawn, show, one tease per step, despawn), then
 *     all together. It validates clean, and it reads the cards on the node right after `openPack`.
 *  6. THE VOCABULARY AND THE RUNTIME AGREE: every action and `$engine` key declared is answered, every
 *     signal the driver raises is declared with exactly its payload.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
	awaitCompleteContainerIds,
	createContainerMountModel,
	createFlowState,
	createFlowV2Env,
	createSpawnStore,
	PACK_ACTIONS,
	PACK_ENGINE_KEYS,
	PACK_REFUSAL_REASONS,
	PACK_VOCAB,
	runFlowEvent,
	validateFlowDoc,
	type FlowDoc,
} from 'engine-flow-v2';
import { mechanicFor, REELS_MECHANIC } from 'engine-game/src/game/mechanic';
import {
	createPackDriver,
	initialPackDriverState,
	PACK_REFUSALS,
	packCardView,
	type PackDriverState,
} from 'engine-game/src/game/packDriver';
import { normalizeGameConfigDoc, resolvePack, type PackBlock } from 'game-config';
import type { PackRipBackend } from 'game-config/src/packContract';
import { MockPackRipBackend } from 'game-config/src/packDemo';

import { packPlaces } from '../../../packages/pixi-svelte/src/lib/packReveal/packPlaces';

let fails = 0;
let passes = 0;
const check = (name: string, ok: boolean, detail = ''): void => {
	if (ok) {
		passes++;
		console.log(`  PASS  ${name}`);
	} else {
		fails++;
		console.error(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
	}
};
const eq = (name: string, got: unknown, want: unknown) =>
	check(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);

const ROOT = resolve(import.meta.dirname, '../../..');
const FACES = [{ id: 'face', name: 'Face', image: 'face.png', game: 'Our game', year: '2026' }];
const FIVE: PackBlock = {
	tiers: [
		{ id: 'small', name: 'Small', price: 5, color: '#112233', cards: 5 },
		{ id: 'big', name: 'Big', price: 20, color: '#445566', cards: 3 },
	],
};

/** A repeatable stream of draws. */
const draws = (seed: number) => () => {
	seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
	return seed / 0x7fffffff;
};

type Signal = { name: string; payload: Record<string, unknown> };
const shop = (
	block: PackBlock = FIVE,
	options: { seed?: number; balance?: number; backend?: PackRipBackend } = {},
) => {
	const pack = resolvePack(block);
	const mock = new MockPackRipBackend({
		pack,
		faces: FACES,
		random: draws(options.seed ?? 7),
		latency: 0,
	});
	const state: PackDriverState = initialPackDriverState();
	const signals: Signal[] = [];
	const driver = createPackDriver({
		pack,
		backend: options.backend ?? mock,
		state,
		signal: (name, payload) => void signals.push({ name, payload }),
		...(options.balance === undefined ? {} : { balance: options.balance }),
		onError: () => {},
	});
	return { driver, state, signals, mock, pack };
};
const names = (signals: Signal[]) => signals.map((s) => s.name);
const everySignal: Signal[] = [];

// ── 1. the mechanic ────────────────────────────────────────────────────────────────────────────
{
	const m = mechanicFor(normalizeGameConfigDoc({ family: 'pack', pack: FIVE }));
	check(
		'1. a pack config plays, with no reels, bets, slot session or slot wallet',
		m.id === 'pack' &&
			m.packs === true &&
			!m.unplayable &&
			!m.spins &&
			!m.bets &&
			!m.rgsSession &&
			!m.wallet &&
			!m.playField &&
			!m.cardTable,
	);
	check('1. a slot is not one', REELS_MECHANIC.packs === undefined);
}

// ── 2. the shop ────────────────────────────────────────────────────────────────────────────────
{
	const { driver, state, signals, mock } = shop(FIVE, { balance: 100 });
	await driver.stock();
	eq(
		'2. the shelf is the config tiers',
		state.shelf.map((p) => [p.tier, p.price]),
		[
			['small', 5],
			['big', 20],
		],
	);
	mock.scenario = 'wild';
	check('2. a pack is bought', await driver.buy('small'));
	check('2. it costs its price and is sealed', state.balance === 95 && !state.opened);
	eq('2. its cards are not told before it is opened', state.cards.length, 0);
	check('2. it opens', driver.open());
	eq('2. it holds its five cards', state.cards.length, 5);
	const opened = signals.find((s) => s.name === 'packOpened')!;
	const cards = state.cards.reduce((sum, c) => sum + c.value, 0);
	const won = state.wonPacks.reduce((sum, p) => sum + p.price, 0);
	check(
		'2. cards and won packs add up to the reward',
		won === 20 && Math.abs(cards + won - Number(opened.payload.value)) < 0.001,
		`${cards} + ${won} vs ${opened.payload.value}`,
	);
	check('2. an opened pack does not open again', !driver.open());
	const first = state.cards[0].value;
	eq('2. one card is sold', driver.sell(0), 1);
	check('2. it pays its value', Math.abs(state.balance - (95 + first)) < 0.001);
	eq('2. it is not sold twice', driver.sell(0), 0);
	eq('2. the rest are kept', driver.keep(), 4);
	eq('2. the collection holds them', state.collection.length, 4);
	const before = state.balance;
	mock.scenario = 'single';
	check('2. a won pack is taken', await driver.takeWon());
	check(
		'2. it is free and leaves the list',
		state.balance === before && state.wonPacks.length === 0 && state.pack?.won === true,
	);
	driver.open();
	await driver.buy('small');
	eq('2. cards nobody chose for are kept on the next purchase', state.collection.length, 7);
	const [had, one] = [state.balance, state.collection[2]];
	const rest = state.collection.filter((card) => card !== one);
	const worth = rest.reduce((sum, card) => sum + card.value, 0);
	driver.inspect(2);
	eq('2. a collected card is sold', driver.sellCollected(2), 1);
	check(
		'2. …it leaves the collection, pays its value and is no longer looked at',
		state.collection.length === 6 &&
			!state.collection.includes(one) &&
			state.inspected === -1 &&
			Math.abs(state.balance - had - one.value) < 0.001,
	);
	eq('2. no such card sells nothing', driver.sellCollected(-1), 0);
	eq('2. all of it is sold', driver.sellCollected(), 6);
	check(
		'2. …for what it is worth together',
		!state.collection.length &&
			Math.abs(state.soldFor - worth) < 0.001 &&
			Math.abs(state.balance - had - one.value - worth) < 0.001,
	);
	everySignal.push(...signals);
}

{
	const { driver, state, signals, mock } = shop(FIVE, { balance: 1000 });
	await driver.stock();
	mock.scenario = 'cardsPack';
	check('2. three packs are bought together', await driver.buy('small', 3));
	eq('2. …for three times the price', state.balance, 985);
	driver.open();
	eq(
		'2. …and opened together, each with its cards and its mystery pack',
		[state.cards.length, state.wonPacks.map((p) => p.tier)],
		[15, ['big', 'big', 'big']],
	);
	eq('2. a card says what a collector reads on it', state.cards[0].facts, {
		game: 'Our game',
		year: '2026',
	});
	for (const [opening, one, packs] of [
		['card', true, 0],
		['cards', false, 0],
		['cardPack', true, 1],
		['noMystery', false, 0],
		['mystery', false, 1],
	] as const) {
		mock.scenario = opening;
		const before = state.wonPacks.length;
		await driver.buy('small');
		driver.open();
		eq(
			`2. asked for "${opening}"`,
			[state.cards.length === 1, state.wonPacks.length - before],
			[one, packs],
		);
	}
	await driver.lookInside();
	check(
		"2. what's inside lists a card per rarity, each with its details and a price range",
		state.contents.length === resolvePack(FIVE).rarities.length &&
			state.contents.every((c) => c.facts.game === 'Our game' && c.min <= c.max),
	);
	everySignal.push(...signals);
}

{
	const size = { width: 380, height: 669 };
	const rooms = { wide: { width: 1950, height: 890 }, tall: { width: 600, height: 850 } };
	for (const [name, room] of Object.entries(rooms))
		for (let count = 1; count <= 10; count++) {
			const places = packPlaces(count, size, room);
			const corners = places.flatMap(({ x, y, scale, turn }) =>
				[-1, 1].flatMap((cx) =>
					[-1, 1].map((cy) => {
						const px = (cx * size.width * scale) / 2;
						const py = (cy * size.height * scale) / 2;
						return {
							x: x + px * Math.cos(turn) - py * Math.sin(turn),
							y: y + px * Math.sin(turn) + py * Math.cos(turn),
						};
					}),
				),
			);
			check(
				`2. ${count} packs fan out inside their ${name} room`,
				places.length === count &&
					corners.every(
						(c) =>
							Math.abs(c.x) <= room.width / 2 + 1e-6 && Math.abs(c.y) <= room.height / 2 + 1e-6,
					),
			);
			check(
				`2. ${count} packs in a ${name} room: the first upright, each one behind turned further left and no larger`,
				places[0].turn === 0 &&
					places.every(
						(p, i) => i === 0 || (p.turn < places[i - 1].turn && p.scale <= places[i - 1].scale),
					) &&
					places[count - 1].turn >= -(40 * Math.PI) / 180 - 1e-9,
			);
		}
}

// ── 3. refusals ────────────────────────────────────────────────────────────────────────────────
{
	const { driver, state, signals } = shop(FIVE, { balance: 12 });
	await driver.stock();
	const reasonAfter = async (run: () => Promise<boolean>) => {
		const before = [state.balance, state.pack?.id, state.wonPacks.length];
		const ok = await run();
		const same =
			JSON.stringify(before) ===
			JSON.stringify([state.balance, state.pack?.id, state.wonPacks.length]);
		const last = signals.at(-1);
		return !ok && same && last?.name === 'packRefused' ? last.payload.reason : 'not refused';
	};
	eq('3. no such pack', await reasonAfter(() => driver.buy('nope')), 'unknown');
	eq('3. no won pack', await reasonAfter(() => driver.takeWon()), 'unknown');
	eq('3. too little balance', await reasonAfter(() => driver.buy('big')), 'balance');
	const buying = driver.buy('small');
	eq(
		'3. a purchase under way',
		(await driver.buy('small'), signals.find((s) => s.payload.reason === 'busy')?.name),
		'packRefused',
	);
	await buying;
	eq('3. it was charged once', state.balance, 7);
	eq('3. the pack in hand is not open', await reasonAfter(() => driver.buy('small')), 'sealed');
	everySignal.push(...signals);

	const down = shop(FIVE, {
		backend: {
			tiers: async () => [{ id: 'small', name: 'Small', price: 5, min: 1, max: 2 }],
			open: () => Promise.reject(new Error('down')),
		},
	});
	await down.driver.stock();
	check('3. no answer from the server', !(await down.driver.buy('small')));
	check(
		'3. …charges nothing and lets the player try again',
		down.state.balance === 1000 &&
			!down.state.busy &&
			down.signals.at(-1)?.payload.reason === 'server',
	);
}

// ── 4. rarities ────────────────────────────────────────────────────────────────────────────────
for (const count of [1, 3, 8]) {
	const rarities = Array.from({ length: count }, (_unused, i) => ({
		id: `r${i}`,
		label: `R${i}`,
		color: '#abcdef',
		foil: 'none' as const,
		glow: 0,
	}));
	const pack = resolvePack({ rarities });
	const view = (rarity: string) =>
		packCardView({ id: 'c', name: 'C', image: '', rarity, value: 1 }, 0, pack);
	const best = view(`r${count - 1}`);
	const lowest = view('r0');
	check(
		`4. on a ladder of ${count}, the best is 0 from the top and climbs every step`,
		best.fromTop === 0 &&
			best.steps.length === count &&
			best.steps.at(-1)?.id === best.rarityId &&
			lowest.fromTop === count - 1 &&
			lowest.steps.length === 1,
	);
	eq(`4. …an unknown rarity plays as the lowest (${count})`, view('gone').rarityId, 'r0');
}

// ── 5. a flow plays the opening ────────────────────────────────────────────────────────────────
{
	const engine = (key: string) => ({ kind: 'accessor', path: { on: 'engine', key } }) as const;
	const item = (member: string) => ({ kind: 'accessor', path: { on: 'item', member } }) as const;
	const zero = { kind: 'literal', type: { t: 'float' }, value: 0 } as const;
	const pos = { x: 0, y: 0 };
	const exec = (from: string, pin: string, to: string) => ({
		from: { node: from, pin },
		to: { node: to, pin: 'exec' },
	});
	const doc: FlowDoc = {
		version: 2,
		templateId: PACK_VOCAB.templateId,
		containers: [{ id: 'opening', sceneId: 'opening', z: 1 }],
		graph: {
			nodes: [
				{ id: 'signals', kind: 'gameSignals', pos },
				{ id: 'show', kind: 'showContainer', ref: 'opening', awaitComplete: true, pos },
				{ id: 'open', kind: 'action', ref: 'openPack', pos },
				{ id: 'each', kind: 'forEach', mode: 'sequence', inputs: { in: engine('cards') }, pos },
				{
					id: 'spawn',
					kind: 'spawn',
					layer: 'stage',
					componentId: 'Card',
					inputs: { x: zero, y: zero },
					pos,
				},
				{ id: 'dress', kind: 'action', ref: 'showCard', inputs: { card: item('index') }, pos },
				{ id: 'steps', kind: 'forEach', mode: 'sequence', inputs: { in: item('steps') }, pos },
				{ id: 'tease', kind: 'fireCue', ref: 'uiShow', pos },
				{ id: 'gone', kind: 'despawn', pos },
				{ id: 'all', kind: 'forEach', mode: 'parallel', inputs: { in: engine('cards') }, pos },
				{
					id: 'spawnAll',
					kind: 'spawn',
					layer: 'gathered',
					componentId: 'Card',
					inputs: { x: zero, y: zero },
					pos,
				},
				{ id: 'dressAll', kind: 'action', ref: 'showCard', inputs: { card: item('index') }, pos },
				{ id: 'keep', kind: 'action', ref: 'keepCards', pos },
			],
			exec: [
				exec('signals', 'packBought', 'show'),
				exec('show', 'exec', 'open'),
				exec('open', 'exec', 'each'),
				exec('each', 'body', 'spawn'),
				exec('spawn', 'exec', 'dress'),
				exec('dress', 'exec', 'steps'),
				exec('steps', 'body', 'tease'),
				exec('steps', 'done', 'gone'),
				exec('each', 'done', 'all'),
				exec('all', 'body', 'spawnAll'),
				exec('spawnAll', 'exec', 'dressAll'),
				exec('all', 'done', 'keep'),
			],
			data: [
				{ from: { node: 'spawn', pin: 'instance' }, to: { node: 'dress', pin: 'instance' } },
				{ from: { node: 'spawn', pin: 'instance' }, to: { node: 'gone', pin: 'instance' } },
				{ from: { node: 'spawnAll', pin: 'instance' }, to: { node: 'dressAll', pin: 'instance' } },
			],
		},
	} as FlowDoc;
	const errors = validateFlowDoc(doc, PACK_VOCAB, { version: 2, functions: [] }).filter(
		(i) => i.severity === 'error',
	);
	eq(
		'5. the graph validates clean',
		errors.map((e) => `${e.code} ${e.message}`),
		[],
	);

	const pack = resolvePack(FIVE);
	const state = initialPackDriverState();
	const live = createSpawnStore();
	for (const id of ['stage', 'gathered'])
		live.declare({ id, spawnable: ['Card'], cap: 20, placement: 'free' });
	const mount = createContainerMountModel(
		doc.containers,
		undefined,
		awaitCompleteContainerIds(doc),
	);
	const beats: string[] = [];
	/** Which card each component of the last, parallel loop was told to show. */
	const gathered = new Map<string, unknown>();
	const settle = async () => {
		for (let i = 0; i < 100; i++) await new Promise((r) => setTimeout(r, 0));
	};
	const effects: Record<string, (p: Record<string, unknown>) => void> = {
		openPack: () => void driver.open(),
		keepCards: () => void driver.keep(),
		showCard: (p) => {
			const { id, layer } = p.instance as { id: string; layer: string };
			if (layer === 'gathered') gathered.set(id, p.card);
			else beats.push(`card ${p.card} on ${layer}`);
		},
	};
	const ctx = {
		vocab: PACK_VOCAB,
		library: { version: 2 as const, functions: [] },
		env: createFlowV2Env({
			mount,
			effect: (name) => effects[name],
			broadcast: () => void beats.push('tease'),
			waitForTimeout: async () => {},
			timeScale: () => 1,
			engineRead: (key) => (state as unknown as Record<string, unknown>)[key],
			state: createFlowState(doc),
			spawn: (layer, componentId, at) => {
				const result = live.spawn(layer, componentId, at);
				return result.ok ? result.instance : undefined;
			},
			despawn: (instance) => void live.despawn(instance as { id: string } as never),
		}),
	};
	const driver = createPackDriver({
		pack,
		backend: new MockPackRipBackend({ pack, faces: FACES, random: draws(3), latency: 0 }),
		state,
		signal: (name, payload) => void runFlowEvent(doc, ctx, name, payload),
	});
	await driver.stock();
	await driver.buy('small');
	await settle();
	check(
		'5. the opening waits for the player, sealed',
		mount.isShown('opening') && !state.opened && beats.length === 0,
	);
	mount.complete('opening');
	await settle();
	eq(
		'5. each card is shown alone, with one tease per step it climbs',
		beats,
		state.cards.flatMap((c) => [`card ${c.index} on stage`, ...c.steps.map(() => 'tease')]),
	);
	check('5. there were five', state.cards.length === 5);
	check(
		'5. each one left, then all five came back together',
		live.live('stage').length === 0 && live.live('gathered').length === 5,
	);
	eq(
		'5. each showing its own card, though the loop runs them at once',
		live.live('gathered').map((i) => gathered.get(i.id)),
		[0, 1, 2, 3, 4],
	);
	eq('5. and the player kept them', state.collection.length, 5);
}

// ── 6. the vocabulary and the runtime agree ────────────────────────────────────────────────────
{
	const runtime = readFileSync(resolve(ROOT, 'apps/lines/src/game/packs.svelte.ts'), 'utf8');
	const effects = runtime.slice(runtime.indexOf('registerBoardEffects({'));
	for (const action of PACK_ACTIONS)
		check(`6. the runtime backs ${action}`, new RegExp(`\\n\\t\\t${action}: `).test(effects));
	const declared = [...PACK_VOCAB.collections, ...PACK_VOCAB.values].map((v) => v.name);
	eq(
		'6. every $engine key is answered: by the runtime, or `balance` by the shared reader',
		declared.filter((k) => k !== 'balance').sort(),
		[...PACK_ENGINE_KEYS].sort(),
	);
	eq('6. the refusal reasons agree', [...PACK_REFUSAL_REASONS], [...PACK_REFUSALS]);
	for (const name of new Set(names(everySignal))) {
		const event = PACK_VOCAB.events.find((e) => e.name === name);
		const raised = everySignal.find((s) => s.name === name)!;
		eq(
			`6. ${name} is declared with its payload`,
			event?.payload.map((p) => p.name).sort(),
			Object.keys(raised.payload).sort(),
		);
	}
	const heard = new Set(names(everySignal));
	eq(
		'6. every pack signal declared was raised here',
		PACK_VOCAB.events
			.map((e) => e.name)
			.filter((n) => /^(shelf|pack|cards)/.test(n) && !heard.has(n)),
		[],
	);
}

console.log(`\n${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
