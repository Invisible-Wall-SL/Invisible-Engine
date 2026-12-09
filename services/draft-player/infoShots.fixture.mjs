// The draft-player's `mode: 'infoShots'` (docs/design/game-info-pages.md §8.2), offline: what the
// service accepts and refuses, how it uploads a slot's WebP and reports the others, that a body
// without `mode` is still a Director play, and `playInfoShots`' refusals that need no browser (the
// real play in a browser is `playDraft.browser.mjs`'s companion proof in the PR).
//
//   node services/draft-player/infoShots.fixture.mjs

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { boardClip } from '../../scripts/info-shots/crop.mjs';
import { infoShotSlots, resolveBlock } from '../../scripts/info-shots/slots.mjs';
import { subjectRect } from '../../scripts/info-shots/shoot.mjs';
import { remember, splitAtWaits, stateMatches } from '../../scripts/info-shots/wait.mjs';
import { loadInfoScript, playInfoShots, reasonFor } from './src/playInfoShots.mjs';
import { createDraftPlayer } from './src/server.mjs';
import { SIGNATURE_HEADER, signRequest } from './src/signing.mjs';

const SECRET = 'fixture-secret-0123456789';
const work = mkdtempSync(join(tmpdir(), 'draft-player-infoshots-'));

// ---- the crop ----
{
	assert.equal(boardClip(undefined), null);
	assert.equal(boardClip({ x: 1, y: 1, w: 2, h: 2 }), null, 'a board with no area on screen');
	assert.equal(boardClip({ x: NaN, y: 0, w: 100, h: 100 }), null);
	const clip = boardClip({ x: 373, y: 198, w: 540, h: 324 });
	assert.deepEqual(clip, { x: 346, y: 171, width: 594, height: 378, scale: 1 });
	const edge = boardClip({ x: 0, y: 0, w: 1280, h: 720 });
	assert.deepEqual(
		[edge.x, edge.y, edge.width, edge.height],
		[0, 0, 1280, 720],
		'kept inside the page',
	);
	assert.deepEqual(boardClip({ x: 100, y: 100, w: 200, h: 200 }, undefined, 90), {
		x: 10,
		y: 10,
		width: 380,
		height: 380,
		scale: 1,
	});
}

// ---- slots ----
{
	const script = loadInfoScript('lines');
	assert.ok(script.scenarios.length >= 3);
	assert.equal(loadInfoScript('arcade'), null, 'a kind with no script');
	const all = infoShotSlots(script, { contract: {}, blocks: null });
	assert.ok(all.slots.some((s) => s.block === 'scatter'));
	assert.equal(resolveBlock('holdAndWin.*', ['wild', 'holdAndWin.respin']), 'holdAndWin.respin');
	assert.equal(resolveBlock('holdAndWin.*', ['wild']), undefined);
	assert.equal(resolveBlock('lineWins', ['scatter']), undefined);
}

// ---- reasons ----
{
	assert.match(reasonFor({ bootStopped: 'bundle shape invalid' }), /refused to boot/);
	assert.match(
		reasonFor({
			error: 'force wilds: HTTP 400 {"errors":["wilds: this game has no expanding wilds"]}',
		}),
		/^the force was refused \(400\)/,
	);
	assert.equal(
		reasonFor({ error: 'step 9 (waitFor): not reached — {"frame":3}' }),
		'a wait timed out at step 9 (waitFor)',
	);
	assert.match(reasonFor({}), /did not reach/);
}

// ---- playInfoShots refusals that need no browser ----
{
	const draftDir = join(work, 'draft');
	mkdirSync(draftDir, { recursive: true });
	writeFileSync(join(draftDir, 'runtime.json'), '{}');
	writeFileSync(join(draftDir, 'draft.json'), JSON.stringify({ draftId: 'd1', name: 'G' }));
	const run = (kind, shots, contract = {}) =>
		playInfoShots({
			draftDir,
			runtimeDir: work,
			contract,
			kind,
			shots,
			chrome: '/bin/true',
			out: join(work, 'out'),
		});
	const arcade = await run('arcade', [{ scenario: 'base', screen: 'idle', block: 'x', key: 'k' }]);
	assert.equal(arcade.mode, 'infoShots');
	assert.match(arcade.slots[0].reason, /no info-shot script/);
	assert.equal(arcade.slots[0].ok, false);
	const lines = await run('lines', [
		{ scenario: 'nope', screen: 'a', block: 'scatter', key: 'k' },
		{ scenario: 'expanding-wilds', screen: 'expanding-wild', block: 'expandingWilds', key: 'k2' },
	]);
	assert.match(lines.slots[0].reason, /no scenario "nope"/);
	assert.match(lines.slots[1].reason, /no grid\.expandingWilds/, 'requires, from the contract');
	assert.deepEqual(lines.scenarios, [], 'nothing was booted');
}

// ---- the service ----
const SIG = SIGNATURE_HEADER;
const store = { puts: {}, callbacks: [] };
const launcher = createServer(async (req, res) => {
	const chunks = [];
	for await (const c of req) chunks.push(c);
	const body = Buffer.concat(chunks);
	if (req.method === 'GET') return res.writeHead(200).end(`file:${req.url}`);
	if (req.method === 'PUT') {
		store.puts[req.url] = { body, type: req.headers['content-type'] };
		return res.writeHead(200).end();
	}
	store.callbacks.push(JSON.parse(body.toString()));
	res.writeHead(200).end();
});
await new Promise((ok) => launcher.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${launcher.address().port}`;

const calls = { director: 0, shots: [] };
const player = createDraftPlayer({
	secret: SECRET,
	workDir: join(work, 'w'),
	chrome: '/bin/true',
	allowHttp: true,
	play: async ({ out }) => {
		calls.director++;
		mkdirSync(join(out, 'units/u'), { recursive: true });
		writeFileSync(join(out, 'units/u/idle.png'), 'PNG');
		return { scenarios: [{ id: 'base', shots: { idle: 'units/u/idle.png' } }] };
	},
	playShots: async ({ shots, out, kind }) => {
		calls.shots.push({ shots, kind });
		mkdirSync(join(out, 'shots'), { recursive: true });
		writeFileSync(join(out, 'shots/a.webp'), 'WEBP-a');
		return {
			mode: 'infoShots',
			slots: [
				{
					...shots[0],
					ok: true,
					w: 594,
					h: 378,
					bytes: 6,
					board: { x: 1, y: 2, w: 3, h: 4 },
					file: 'shots/a.webp',
				},
				{ ...shots[1], ok: false, reason: 'a wait timed out at step 9 (waitFor)' },
			],
		};
	},
});
const port = await player.listen(0, '127.0.0.1');
const origin = `http://127.0.0.1:${port}`;
const call = async (body) => {
	const raw = JSON.stringify(body);
	const res = await fetch(`${origin}/play`, {
		method: 'POST',
		headers: { [SIG]: signRequest(SECRET, 'POST', '/play', raw) },
		body: raw,
	});
	return { status: res.status, body: await res.json() };
};
const request = (n, over = {}) => ({
	jobRef: `dp_${String(n).padStart(16, '0')}`,
	kind: 'lines',
	contract: { protocol: 'lines' },
	draft: {
		files: ['runtime.json', 'draft.json'].map((path) => ({ path, url: `${base}/d/${path}` })),
	},
	runtime: {
		version: '1.2.3',
		commit: 'abc',
		files: [{ path: 'index.html', url: `${base}/r/index.html` }],
	},
	put: {
		report: `${base}/put/${n}/report.json`,
		shots: [
			{
				scenario: 'fs-trigger',
				screen: 'scatters',
				block: 'scatter',
				key: `k${n}a`,
				url: `${base}/put/${n}/a.webp`,
			},
			{
				scenario: 'retrigger',
				screen: 'retrigger',
				block: 'freeSpins.retrigger',
				key: `k${n}b`,
				url: `${base}/put/${n}/b.webp`,
			},
		],
	},
	callback: { url: `${base}/cb`, token: 'tok' },
	...over,
});

// refusals
assert.equal((await call(request(1, { mode: 'screenshots' }))).status, 400, 'an unknown mode');
const noBlock = request(2, { mode: 'infoShots' });
delete noBlock.put.shots[0].block;
assert.equal((await call(noBlock)).status, 400, 'an info-shot slot names its rule');
assert.equal(
	(await call(request(3, { mode: 'infoShots', put: { report: `${base}/r`, shots: [] } }))).status,
	400,
	'no slots',
);

// a good info-shot play
{
	const res = await call(request(4, { mode: 'infoShots' }));
	assert.equal(res.status, 202);
	await player.idle();
	assert.equal(calls.shots.length, 1);
	assert.equal(calls.director, 0, 'not a Director play');
	assert.equal(calls.shots[0].shots[0].block, 'scatter');
	assert.equal(store.puts['/put/4/a.webp'].body.toString(), 'WEBP-a');
	assert.equal(store.puts['/put/4/a.webp'].type, 'image/webp');
	assert.ok(!('/put/4/b.webp' in store.puts), 'a slot not taken uploads nothing');
	const report = JSON.parse(store.puts['/put/4/report.json'].body.toString());
	assert.ok(
		report.slots.every((s) => !('file' in s)),
		'the local path never leaves the service',
	);
	assert.equal(report.slots[0].ok, true);
	assert.equal(report.slots[1].reason, 'a wait timed out at step 9 (waitFor)');
	const cb = store.callbacks.at(-1);
	assert.equal(cb.status, 'finished');
	assert.equal(cb.report.mode, 'infoShots');
}

// a body without mode is a Director play, as before
{
	const body = request(5, { scenarios: ['base'] });
	body.put.shots = [{ scenario: 'base', screen: 'idle', key: 'kd', url: `${base}/put/5/idle.png` }];
	assert.equal((await call(body)).status, 202);
	await player.idle();
	assert.equal(calls.director, 1);
	assert.equal(calls.shots.length, 1);
	assert.equal(store.puts['/put/5/idle.png'].type, 'image/png');
	const cb = store.callbacks.at(-1);
	assert.deepEqual(cb.report.scenarios[0].shots, { idle: 'kd' });
	assert.ok(!('mode' in cb.report));
}

// the crop widens to the pots only when the capture asks for them
{
	const state = {
		boardRect: { x: 100, y: 200, w: 300, h: 200 },
		infoShot: { pots: { x: 120, y: 80, w: 260, h: 60 } },
	};
	assert.deepEqual(subjectRect(state, {}), state.boardRect);
	assert.deepEqual(subjectRect(state, { include: ['pots'] }), { x: 100, y: 80, w: 300, h: 320 });
	assert.deepEqual(subjectRect(state, { include: ['respins'] }), state.boardRect);
}

// settle-based waits read the probe, never a frame count
{
	const full = (n) => ({
		cells: [
			['W', 'W', 'W'],
			['A', 'W', 'B'],
		].concat(n > 1 ? [['W', 'W', 'W']] : []),
	});
	assert.ok(stateMatches({ reelsFull: 1, reelSymbol: '^W$' }, { infoShot: full(1) }));
	assert.ok(!stateMatches({ reelsFull: 2, reelSymbol: '^W$' }, { infoShot: full(1) }));
	assert.ok(stateMatches({ reelsFull: 2 }, { infoShot: full(2) }));
	assert.ok(!stateMatches({ reelsFull: 1, reelSymbol: '^X$' }, { infoShot: full(1) }));
	const respin = (held, busy) => ({ infoShot: { respin: { shown: true, held, left: 2, busy } } });
	assert.ok(stateMatches({ respinHeld: 6, respinSettled: true }, respin(6, false)));
	assert.ok(!stateMatches({ respinHeld: 6, respinSettled: true }, respin(5, false)));
	assert.ok(!stateMatches({ respinHeld: 6, respinSettled: true }, respin(6, true)));
	assert.ok(!stateMatches({ respinHeld: 1 }, { infoShot: { respin: { shown: false, held: 3 } } }));
	const pots = (level) => ({ infoShot: { meters: [{ id: 'a', level, max: 12 }] } });
	assert.ok(stateMatches({ potFull: true }, pots(12)));
	assert.ok(!stateMatches({ potFull: true }, pots(11)));
	assert.ok(stateMatches({ potLevelAbove: 0 }, pots(1)));
	assert.ok(!stateMatches({ potLevelAbove: 0 }, pots(0)));
	// changed + still: a spin that landed and then stood for N frames
	const memo = {};
	const read = (frame, cells, rolling) => {
		const state = { frame, infoShot: { cells, rolling } };
		return stateMatches({ changed: true, still: 40 }, state, remember(memo, state));
	};
	assert.ok(!read(0, [['A']], false));
	assert.ok(!read(5, [['A']], true));
	assert.ok(!read(30, [['B']], false));
	assert.ok(!read(60, [['B']], false));
	assert.ok(read(75, [['B']], false));
	assert.ok(!stateMatches({ winAbove: 0 }, { win: 0 }));
	assert.ok(stateMatches({ winAbove: 0 }, { win: 3 }));
	assert.deepEqual(
		splitAtWaits([{ op: 'a' }, { op: 'waitState', until: {} }, { op: 'b' }, { op: 'c' }]).map(
			(part) => (part.steps ? part.steps.map((st) => st.op).join('') : 'wait'),
		),
		['a', 'wait', 'bc'],
	);
}

// no capture of any kind waits on a frame count after the feature starts, unless it names why
for (const kind of ['lines', 'bookOf', 'holdAndWin', 'cluster', 'scatter', 'ways']) {
	for (const sc of loadInfoScript(kind).scenarios) {
		const long = sc.steps.filter((st) => st.op === 'step' && st.frames > 100);
		assert.ok(
			sc.id === 'retrigger' || long.length === 0,
			`${kind}/${sc.id}: a long frame wait where a state wait belongs`,
		);
	}
}

await player.close();
launcher.close();
launcher.closeAllConnections();
rmSync(work, { recursive: true, force: true });
console.log('infoShots.fixture: ok');
