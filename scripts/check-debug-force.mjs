/**
 * The held force behind the in-game "Force outcome" window (`scripts/mock-force.mjs`), on every mock
 * the test server deals: `…/forces` lists what the game can be forced to deal, `…/force` holds one
 * for the session's next round, the round deals it and spends it, a typo is refused, and a mock
 * built without `allowForce` (a runtime game's player channel) neither lists nor holds anything.
 *
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs scripts/check-debug-force.mjs
 */

import { createServer } from 'node:http';

import {
	HOLD_AND_WIN_PRESETS,
	holdAndWinMockInputs,
	normalizeGameConfigDoc,
} from '../packages/game-config/index.ts';
import { createMockRgs as createBookMock } from './mock-rgs-server-book.mjs';
import { createMockRgs as createHoldAndWinMock } from './mock-rgs-server-holdandwin.mjs';
import { createMockRgs as createPartnerMock } from './mock-rgs-server-holdandwin-partner.mjs';
import { createMockRgs as createLinesMock } from './mock-rgs-server.mjs';
import { createMockRgs as createMatch3Mock } from './mock-rgs-server-match3.mjs';
import { withPotsOverlay } from './mock-pots-overlay.mjs';

let failures = 0;
let passes = 0;
const check = (label, ok, detail = '') => {
	if (ok) passes += 1;
	else {
		failures += 1;
		console.error(`FAIL  ${label}${detail ? `\n        ${detail}` : ''}`);
	}
};

const quietly = async (fn) => {
	const { log, warn } = console;
	console.log = () => {};
	console.warn = () => {};
	try {
		return await fn();
	} finally {
		console.log = log;
		console.warn = warn;
	}
};

const serve = (mock) =>
	new Promise((ok) => {
		const server = createServer((req, res) =>
			mock.handle(req, res, new URL(req.url ?? '/', 'http://mock')),
		);
		server.listen(0, () => ok(server));
	});

const withMock = async (mock, fn) => {
	const server = await serve(mock);
	const base = `http://localhost:${server.address().port}/api/game/authoring`;
	const call = async (path, init) => {
		const response = await fetch(`${base}${path}`, init);
		return { status: response.status, body: await response.json() };
	};
	const api = {
		menu: (sid) => call(`/forces?sid=${sid}`),
		hold: (sid, beat) =>
			call(`/force?sid=${sid}&beat=${encodeURIComponent(beat)}`, { method: 'POST' }),
		engine: (sid, seq, actions) =>
			call(`/rgs/engine?sid=${sid}&seq=${seq}`, { method: 'POST', body: JSON.stringify(actions) }),
	};
	try {
		await quietly(() => fn(api));
	} finally {
		server.close();
	}
};

/** One round on `sid` (config, then bet + play): its events, with what the held force left. */
const playRound = async (api, sid, bet) => {
	await api.engine(sid, 0, [{ action: 'config' }]);
	const round = await api.engine(sid, 0, [
		{ action: 'bet', context: bet },
		{ action: 'play', context: null },
	]);
	const events = round.body.events ?? [];
	const stake = events.find((e) => e.event === 'bet')?.context?.total ?? 0;
	const win = events
		.filter((e) => e.event === 'spinWin')
		.reduce((sum, e) => sum + (e.context?.pay ?? 0), 0);
	const held = (await api.menu(sid)).body.held;
	return { events, names: events.map((e) => e.event), stake, win, held, error: round.body.error };
};

const specsOf = (menu) => menu.body.menu.map((e) => e.spec);

// ---- lines (ways / cluster / scatter share it) ----
for (const winModel of ['lines', 'ways', 'cluster', 'scatter']) {
	await withMock(
		createLinesMock({ quiet: true, seed: `force-${winModel}`, winModel }),
		async (api) => {
			const menu = await api.menu('m');
			check(`${winModel}: forcing is allowed by default`, menu.body.allowed === true);
			for (const spec of ['win:10', 'win:120', 'feature', 'feature,retrigger'])
				check(`${winModel}: the menu offers ${spec}`, specsOf(menu).includes(spec));
			for (const x of [10, 120]) {
				const sid = `${winModel}-win-${x}`;
				check(`${winModel}: win:${x} is held`, (await api.hold(sid, `win:${x}`)).body.ok === true);
				check(
					`${winModel}: the menu reports it held`,
					(await api.menu(sid)).body.held === `win:${x}`,
				);
				const round = await playRound(api, sid, [5, 10]);
				check(
					`${winModel}: win:${x} pays at least ${x}× the stake`,
					round.win >= x * round.stake,
					`${round.win} on ${round.stake}`,
				);
				check(`${winModel}: the round spends the held force`, round.held === null);
			}
			const symbolSpecs = specsOf(menu).filter((spec) => spec.startsWith('symbol:'));
			check(`${winModel}: the menu offers symbol wins`, symbolSpecs.length > 0);
			for (const spec of [symbolSpecs[0], symbolSpecs[symbolSpecs.length - 1]]) {
				const [, symbol, count] = spec.split(':');
				await api.hold(`sym-${spec}`, spec);
				const round = await playRound(api, `sym-${spec}`, [5, 10]);
				const wins = round.events.filter((e) => e.event === 'spinWin').map((e) => e.context);
				check(
					`${winModel}: ${spec} pays ${count} × ${symbol}`,
					wins.some((w) => w.what === symbol && w.occurs === Number(count)),
					JSON.stringify(wins.map((w) => [w.what, w.occurs])),
				);
			}
			check(
				`${winModel}: a count the paytable does not price is refused`,
				(await api.hold('t', 'symbol:PIC1:99')).status === 400,
			);
			check(
				`${winModel}: a symbol win cannot ride the feature`,
				(await api.hold('t', `${symbolSpecs[0]},feature`)).status === 400,
			);
			await api.hold('fs', 'feature');
			const fs = await playRound(api, 'fs', [5, 10]);
			check(`${winModel}: feature enters the free spins`, fs.names.includes('enterBonus'));
			const plain = await playRound(api, 'fs', [5, 10]);
			check(`${winModel}: the next round is dealt as usual`, plain.error === undefined);
			check(`${winModel}: a typo is refused`, (await api.hold('t', 'win:ten')).status === 400);
			check(`${winModel}: an empty beat clears`, (await api.hold('t', '')).body.ok === true);
		},
	);
}

// An authored, sparse cluster table on a stepped board: every row is offered and dealt.
await withMock(
	createLinesMock({
		quiet: true,
		seed: 'force-sparse',
		winModel: 'cluster',
		rowsPerReel: [3, 4, 5, 4, 3],
		symbolPaytable: { PIC1: { 5: 1, 8: 5, 12: 20 } },
	}),
	async (api) => {
		const specs = specsOf(await api.menu('s')).filter((spec) => spec.startsWith('symbol:PIC1:'));
		check(
			'sparse cluster: the authored rows are offered',
			['5', '8', '12'].every((n) => specs.includes(`symbol:PIC1:${n}`)),
			specs.join(' '),
		);
		await api.hold('s', 'symbol:PIC1:12');
		const round = await playRound(api, 's', [5, 10]);
		const wins = round.events.filter((e) => e.event === 'spinWin').map((e) => e.context);
		check(
			'sparse cluster: symbol:PIC1:12 pays a cluster of 12',
			wins.some((w) => w.what === 'PIC1' && w.occurs === 12),
			JSON.stringify(wins.map((w) => [w.what, w.occurs])),
		);
	},
);

await withMock(createLinesMock({ quiet: true, allowForce: false }), async (api) => {
	const menu = await api.menu('p');
	check('player channel: nothing is listed', !menu.body.allowed && !menu.body.menu.length);
	check('player channel: nothing is held', (await api.hold('p', 'win:10')).status === 403);
});

await withMock(createLinesMock({ quiet: true, freeSpins: false }), async (api) => {
	check('no free spins: feature is not offered', !specsOf(await api.menu('n')).includes('feature'));
	check('no free spins: feature is refused', (await api.hold('n', 'feature')).status === 400);
});

// ---- book ----
await withMock(createBookMock({ quiet: true, seed: 'force-book' }), async (api) => {
	const menu = specsOf(await api.menu('b'));
	for (const spec of ['win:40', 'bigwin', 'feature'])
		check(`book: the menu offers ${spec}`, menu.includes(spec));
	await api.hold('big', 'bigwin');
	const big = await playRound(api, 'big', [0, 10]);
	check('book: bigwin pays the captured board', big.win >= 10 * big.stake, `${big.win}`);
	await api.hold('fs', 'feature');
	const fs = await playRound(api, 'fs', [0, 10]);
	check('book: feature enters the free spins', fs.names.includes('enterBonus'));
	const symbolSpecs = menu.filter((spec) => spec.startsWith('symbol:'));
	check('book: the menu offers symbol wins', symbolSpecs.length > 0);
	for (const spec of symbolSpecs) {
		const [, symbol, count] = spec.split(':');
		await api.hold(spec, spec);
		const round = await playRound(api, spec, [0, 10]);
		const wins = round.events.filter((e) => e.event === 'spinWin').map((e) => e.context);
		check(
			`book: ${spec} pays ${count} × ${symbol}`,
			wins.some((w) => w.what === symbol && w.occurs === Number(count)),
			JSON.stringify(wins.map((w) => [w.what, w.occurs])),
		);
	}
	check(
		'book: win:<x> cannot ride a feature',
		(await api.hold('x', 'feature,win:10')).status === 400,
	);
});

// ---- match-3 ----
await withMock(createMatch3Mock({ quiet: true, seed: 'force-match3' }), async (api) => {
	check('match3: the menu offers 10×', specsOf(await api.menu('m')).includes('10'));
	await api.hold('m', '10');
	const round = await playRound(api, 'm', [1, 10]);
	check('match3: the held multiple is spent by the round', round.held === null && !round.error);
});

// ---- Hold and Win (each preset) and the partner wire ----
for (const preset of Object.keys(HOLD_AND_WIN_PRESETS)) {
	const doc = normalizeGameConfigDoc(HOLD_AND_WIN_PRESETS[preset]);
	const mock = createHoldAndWinMock({
		quiet: true,
		seed: `force-${preset}`,
		reels: doc.numReels,
		rows: Math.max(...doc.numRows),
		paylines: Object.values(doc.paylines),
		holdAndWin: holdAndWinMockInputs(doc),
	});
	await withMock(mock, async (api) => {
		const menu = specsOf(await api.menu('h'));
		check(`holdAndWin ${preset}: the menu offers the feature`, menu.includes('trigger'));
		check(
			`holdAndWin ${preset}: every listed beat is one the mock accepts`,
			menu.every((spec) => !mock.parseForce(spec).errors),
		);
		await api.hold('h', 'trigger');
		check(
			`holdAndWin ${preset}: the menu reports it held`,
			(await api.menu('h')).body.held === 'trigger',
		);
		if (mock.coinBoard) return;
		const symbolSpec = menu.find(
			(spec) => spec.startsWith('symbol:') && spec.endsWith(`:${doc.numReels}`),
		);
		check(
			`holdAndWin ${preset}: the menu offers symbol wins and win:1`,
			Boolean(symbolSpec) && menu.includes('win:1'),
		);
		const [, symbol] = symbolSpec.split(':');
		await api.hold('hs', symbolSpec);
		const paid = await playRound(api, 'hs', [1, 10]);
		check(
			`holdAndWin ${preset}: ${symbolSpec} pays ${symbol} ${doc.numReels} of a kind in the base game`,
			paid.events.some(
				(e) =>
					e.event === 'spinWin' && e.context.what === symbol && e.context.occurs === doc.numReels,
			) &&
				!paid.names.includes('enterBonus') &&
				!paid.error,
			JSON.stringify(paid.events.filter((e) => e.event === 'spinWin').map((e) => e.context)),
		);
		for (const x of menu
			.filter((spec) => spec.startsWith('win:'))
			.map((spec) => Number(spec.slice(4)))) {
			await api.hold(`hw${x}`, `win:${x}`);
			const big = await playRound(api, `hw${x}`, [1, 10]);
			check(
				`holdAndWin ${preset}: win:${x} pays at least ${x}× the stake, no feature`,
				big.win >= x * big.stake && !big.names.includes('enterBonus') && !big.error,
				`${big.win} / ${big.stake} ${big.error ?? ''}`,
			);
		}
	});
}

await withMock(createPartnerMock({ quiet: true, seed: 'force-partner' }), async (api) => {
	const menu = specsOf(await api.menu('p'));
	check(
		'partner: the menu offers the bonus and every jackpot',
		menu.includes('trigger') && menu.includes('jackpot:GRAND'),
	);
	await api.hold('p', 'jackpot:GRAND');
	check('partner: the menu reports it held', (await api.menu('p')).body.held === 'jackpot:GRAND');
	check(
		'partner: the menu offers symbol wins and the win steps',
		menu.includes('symbol:PIC1:5') && menu.includes('symbol:PIC9:3') && menu.includes('win:120'),
	);
	for (const spec of ['symbol:PIC1:5', 'symbol:PIC9:3']) {
		const [, symbol, count] = spec.split(':');
		await api.hold(`ps${symbol}`, spec);
		const paid = await playRound(api, `ps${symbol}`, [0, 1]);
		check(
			`partner: ${spec} pays ${symbol} ${count} long, no bonus`,
			paid.events.some(
				(e) =>
					e.event === 'spinWin' && e.context.what === symbol && e.context.occurs === Number(count),
			) &&
				!paid.names.includes('surpriseTrigger') &&
				!paid.names.some((n) => n.startsWith('enterBonus')) &&
				!paid.error,
			JSON.stringify(paid.names),
		);
	}
	for (const x of [20, 120]) {
		await api.hold(`pw${x}`, `win:${x}`);
		const big = await playRound(api, `pw${x}`, [0, 1]);
		check(
			`partner: win:${x} pays at least ${x}× the stake, no bonus`,
			big.win >= x * big.stake && !big.names.includes('surpriseTrigger') && !big.error,
			`${big.win} / ${big.stake} ${big.error ?? ''}`,
		);
	}
});

// ---- the pots overlay over a lines host: its beats and its host's, held together ----
const overlaid = withPotsOverlay(createLinesMock, {
	pots: [{ id: 'red', symbol: 'PIC1', max: 5, bonus: { mode: 'freeSpins' } }],
})({ quiet: true, seed: 'force-overlay' });
await withMock(overlaid, async (api) => {
	const menu = specsOf(await api.menu('o'));
	check('overlay: the host beats stay listed', menu.includes('win:10'));
	check('overlay: its own beats are listed', menu.includes('pot:red'));
	check('overlay: feature is listed once', menu.filter((s) => s === 'feature').length === 1);
	await api.hold('o', 'pot:red,win:10');
	check('overlay: both halves are held', (await api.menu('o')).body.held === 'pot:red,win:10');
	const round = await playRound(api, 'o', [5, 10]);
	check('overlay: the pot fills', round.names.includes('enterBonus'));
	await api.hold('w', 'win:20');
	const win = await playRound(api, 'w', [5, 10]);
	check('overlay: the host beat is dealt', win.win >= 20 * win.stake, `${win.win} on ${win.stake}`);
});

console.log(`check-debug-force: ${passes} passed, ${failures} failed`);
if (failures) process.exit(1);
