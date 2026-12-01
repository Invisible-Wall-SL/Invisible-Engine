// The Testing "Win chance" (`winBoost`, set in `/config`, carried by the mock contract) that the
// Invisible Test Server's lines-family and book mocks honour: a base spin that pays nothing is
// redealt, up to `winBoost` deals in all, for a pay that does not trigger the feature. ×1 must deal
// exactly what no option deals; ×5 must clearly raise the rate of paying spins and leave the feature
// trigger at its own rate; a bought, forced or `WIN_X` round must be dealt as it always was; and the
// test server must keep only an integer 2..10.
//
//   node scripts/check-win-boost.mjs

import { createServer, request } from 'node:http';

import { makeMock, validGrid } from '../services/test-server/makeMock.mjs';
import { createMockRgs as createBookMock } from './mock-rgs-server-book.mjs';
import { createMockRgs, winBoostOf } from './mock-rgs-server.mjs';

let failed = 0;
const check = (ok, msg, extra = '') => {
	console.log(`${ok ? '  ✓' : '  ✗'} ${msg}${extra}`);
	if (!ok) failed++;
};

const boot = async (mock) => {
	const server = createServer((req, res) =>
		mock.handle(req, res, new URL(req.url, 'http://127.0.0.1')),
	);
	await new Promise((r) => server.listen(0, '127.0.0.1', r));
	const post = (path, body) =>
		new Promise((resolve, reject) => {
			const payload = JSON.stringify(body);
			const req = request(
				{
					host: '127.0.0.1',
					port: server.address().port,
					path,
					method: 'POST',
					headers: {
						'content-type': 'application/json',
						'content-length': Buffer.byteLength(payload),
						connection: 'close',
					},
				},
				(res) => {
					let text = '';
					res.setEncoding('utf8');
					res.on('data', (c) => (text += c));
					res.on('end', () => resolve(JSON.parse(text)));
				},
			);
			req.on('error', reject);
			req.end(payload);
		});
	return { post, close: () => new Promise((r) => server.close(r)) };
};

const events = (resp, name) => (resp?.events ?? []).filter((e) => e.event === name);

/**
 * `count` base rounds, each in a session of its own so a round the feature leaves open never blocks
 * the next; the mock's one RNG still runs on across them. Returns each round's whole answer (its
 * board, wins and any feature entry) and whether it paid or triggered. The mocks' per-request line
 * is muted: the book mock prints it even when `quiet`, and `makeMock` never passes `quiet`.
 */
const play = async (mock, count, bet) => {
	const { post, close } = await boot(mock);
	const rounds = [];
	const log = console.log;
	console.log = () => {};
	try {
		for (let n = 0; n < count; n++) {
			const resp = await post(`/rgs/engine?sid=wb${n}&seq=0`, [
				{ action: 'bet', context: bet },
				{ action: 'play', context: '' },
			]);
			const win = events(resp, 'spinWin').reduce((sum, e) => sum + e.context.pay, 0);
			const triggered = events(resp, 'spinTrigger').length > 0;
			rounds.push({
				answer: JSON.stringify(resp.events),
				hit: win > 0 || triggered,
				paid: win > 0 && !triggered,
				triggered,
			});
		}
	} finally {
		console.log = log;
	}
	await close();
	return rounds;
};

const rate = (rounds, key) => rounds.filter((r) => r[key]).length / rounds.length;
const hitRate = (rounds) => rate(rounds, 'hit');
/** "Clearly": at least double the unboosted rate and three points over it. Seeded, so stable. */
const clearlyRaised = (plain, boosted) => boosted >= 2 * plain && boosted - plain >= 0.03;
/** The feature keeps its own rate: the boost redeals only for a pay that does not trigger, so the
 *  trigger rate may move by sampling alone, never by the boost's extra deals. */
const keptRate = (plain, boosted) => boosted - plain <= 0.02;
const pct = (plain, boosted) => ` (${(plain * 100).toFixed(1)}% → ${(boosted * 100).toFixed(1)}%)`;
const boards = (rounds) => rounds.map((r) => r.answer).join('|');

const SPINS = 300;
const LINES_BET = [10, 1];
const BOOK_BET = [0, 1];

console.log('\n§1 — winBoostOf');
check(winBoostOf(undefined) === 1, 'absent ⇒ 1');
check(winBoostOf(5) === 5, '5 ⇒ 5');
check(winBoostOf(50) === 10, 'clamped to 10');
check(
	[0, 1, -3, 2.5, '5', null].every((v) => winBoostOf(v) === 1),
	'anything else ⇒ 1',
);

const MOCKS = {
	lines: (o) => createMockRgs({ ...o, winModel: 'lines' }),
	ways: (o) => createMockRgs({ ...o, winModel: 'ways' }),
	cluster: (o) => createMockRgs({ ...o, winModel: 'cluster', cascade: false }),
	scatter: (o) => createMockRgs({ ...o, winModel: 'scatter', cascade: false }),
	'cluster (tumbling)': (o) => createMockRgs({ ...o, winModel: 'cluster', cascade: true }),
	book: (o) => createBookMock({ ...o, autoCollect: true }),
};

for (const [name, make] of Object.entries(MOCKS)) {
	console.log(`\n§ ${name}`);
	const bet = name === 'book' ? BOOK_BET : LINES_BET;
	const run = (winBoost) =>
		play(
			make({ label: `wb-${name}`, seed: 'win-boost', quiet: true, ...(winBoost && { winBoost }) }),
			SPINS,
			bet,
		);
	const plain = await run(undefined);
	const one = await run(1);
	const five = await run(5);
	check(boards(one) === boards(plain), '×1 deals exactly the boards no option deals');
	check(boards(five) !== boards(plain), '×5 deals other boards');
	const [p, f] = [rate(plain, 'paid'), rate(five, 'paid')];
	check(clearlyRaised(p, f), '×5 clearly raises the rate of paying spins', pct(p, f));
	const [pt, ft] = [rate(plain, 'triggered'), rate(five, 'triggered')];
	check(keptRate(pt, ft), '×5 leaves the feature trigger at its own rate', pct(pt, ft));
}

console.log('\n§ a round that is forced or bought is dealt as it always was');
{
	const firstBoards = async (make, bet, count = 3) => {
		const [plain, boosted] = [
			await play(make(undefined), count, bet),
			await play(make(5), count, bet),
		];
		return [boards(plain), boards(boosted)];
	};
	const seeded = (extra) => (winBoost) =>
		createMockRgs({ seed: 'win-boost', quiet: true, ...extra, ...(winBoost && { winBoost }) });
	const [forced, forcedBoosted] = await firstBoards(seeded({ forceTrigger: true }), LINES_BET);
	check(forced === forcedBoosted, 'lines, FORCE_TRIGGER: the same boards');
	const [winX, winXBoosted] = await firstBoards(seeded({ winX: [10, 20] }), LINES_BET, 2);
	check(winX === winXBoosted, 'lines, WIN_X: the forced spins deal the same boards');
	const book = (extra) => (winBoost) =>
		createBookMock({ seed: 'win-boost', quiet: true, ...extra, ...(winBoost && { winBoost }) });
	const [bought, boughtBoosted] = await firstBoards(book({}), [1, 1]);
	check(bought === boughtBoosted, 'book, a bought round: the same boards');
	const [bookX, bookXBoosted] = await firstBoards(book({ winX: [10, 20] }), BOOK_BET, 2);
	check(bookX === bookXBoosted, 'book, WIN_X: the forced spins deal the same boards');
}

console.log('\n§ the test server keeps an integer 2..10 and drops anything else');
{
	const board = { reels: 5, rows: 3, paylines: [] };
	check(validGrid({ ...board, winBoost: 5 })?.winBoost === 5, '5 kept');
	check(validGrid({ ...board, winBoost: 10 })?.winBoost === 10, '10 kept');
	for (const bad of [1, 0, 11, 2.5, '5', null, true]) {
		check(
			!('winBoost' in (validGrid({ ...board, winBoost: bad }) ?? {})),
			`${JSON.stringify(bad)} dropped`,
		);
	}
}

console.log('\n§ the test server forwards it to the mock it builds (lines and book)');
{
	// `makeMock` builds the mock exactly as the server does; SEED makes both runs deal one stream.
	process.env.SEED = 'win-boost';
	const grid = validGrid({ reels: 5, rows: 3, paylines: [[1, 1, 1, 1, 1]] });
	for (const [protocol, bet] of [
		['lines', LINES_BET],
		['book', BOOK_BET],
	]) {
		const build = (winBoost) =>
			makeMock(protocol, `wb-${protocol}`, validGrid({ ...grid, winBoost }), 'wb', false, false);
		const p = hitRate(await play(build(1), SPINS, bet));
		const f = hitRate(await play(build(5), SPINS, bet));
		check(clearlyRaised(p, f), `${protocol}: ×5 raises the hit rate`, pct(p, f));
	}
	delete process.env.SEED;
}

if (failed) {
	console.error(`\n${failed} win-boost check(s) FAILED`);
	process.exit(1);
}
console.log('\nAll win-boost checks passed.');
