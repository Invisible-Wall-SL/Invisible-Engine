/**
 * AUTOMATIC FEATURE PICTURES, the launcher half (`docs/design/game-info-pages.md` §8.2), over the
 * REAL modules and an in-memory R2 that honours write preconditions:
 *
 *   1. the scripts — every `scripts/info-shots/<kind>.json` names a rule on every capture, uses only
 *      ops the harness's interpreter plays, and the six kinds are the ones with a script;
 *   2. slot derivation — per kind, from the committed default configs: a game gets the pictures of
 *      the features it has and none for those it lacks (with the reason); Hold and Win's rule id is
 *      the config's own; pots only with meters in the contract; arcade / match-3 / card get none;
 *   3. the `/play` body for `mode: 'infoShots'` — presigned files and PUTs, one entry per slot,
 *      a callback token that verifies, a request signature that verifies; nothing but the draft's
 *      own files and the runtime's;
 *   4. Director's play body is what it was (key order, no `mode`, PNG slots);
 *   5. applying a report — a taken slot is checked, stored as `auto-<slug>.webp`, indexed with its
 *      capture fields and the staging cleared; a failed slot is skipped with its reason; garbage,
 *      oversized and non-WebP files are refused; applying twice changes nothing; an upload cannot
 *      take an `auto-` key; the 25th image is refused; a report cannot make the module read a key
 *      it did not stage;
 *   6. the basis — stable, and moved by exactly the things it names.
 *
 *   pnpm --filter launcher-api check:info-shot-play   (chained from `check:game-info-shots`)
 *
 * The player's own side (the real play in a browser) is `services/draft-player/playDraft.browser.mjs`
 * and the proofs in the PR; this is the contract between the two.
 */
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';

// ── In-memory R2 with ETags and write preconditions ─────────────────────────────────────────────
interface Stored {
	body: Uint8Array;
	contentType: string;
	rev: number;
}
const bucket = new Map<string, Stored>();
let revision = 0;
const etagOf = (o: Stored) => `"r${o.rev}"`;
const under = (prefix: string) => [...bucket.keys()].filter((k) => k.startsWith(prefix)).sort();
const text = (key: string) => new TextDecoder().decode(bucket.get(key)?.body);
const put = (key: string, body: string | Uint8Array, contentType = 'application/octet-stream') =>
	void bucket.set(key, {
		body: typeof body === 'string' ? new TextEncoder().encode(body) : body,
		contentType,
		rev: ++revision,
	});

const r2Url = new URL('../src/lib/server/r2.ts', import.meta.url).href;
const realR2 = await import(r2Url);
type Cond = { ifMatch?: string; ifNoneMatch?: string } | undefined;
const write = (key: string, body: Uint8Array, contentType: string, cond: Cond) => {
	const current = bucket.get(key);
	if (cond?.ifNoneMatch === '*' && current) throw new realR2.ConflictError(key);
	if (cond?.ifMatch && (!current || etagOf(current) !== cond.ifMatch)) {
		throw new realR2.ConflictError(key);
	}
	const stored = { body, contentType, rev: ++revision };
	bucket.set(key, stored);
	return etagOf(stored);
};
mock.module(r2Url, {
	namedExports: {
		...realR2,
		getObjectText: async (key: string) => (bucket.has(key) ? text(key) : null),
		getObjectTextWithEtag: async (key: string) => {
			const o = bucket.get(key);
			return o ? { text: text(key), etag: etagOf(o) } : null;
		},
		getObjectBytes: async (key: string) => {
			const o = bucket.get(key);
			return o ? { body: o.body, contentType: o.contentType, etag: etagOf(o) } : null;
		},
		putObjectText: async (key: string, body: string, contentType: string, cond: Cond) =>
			write(key, new TextEncoder().encode(body), contentType, cond),
		putObjectBytes: async (key: string, body: Uint8Array, contentType: string, cond: Cond) =>
			write(key, body, contentType, cond),
		deleteObject: async (key: string) => void bucket.delete(key),
		deleteObjects: async (keys: string[]) => keys.forEach((key) => bucket.delete(key)),
		listAllKeys: async (prefix: string) => under(prefix),
		listAllObjects: async (prefix: string) =>
			under(prefix).map((key) => {
				const o = bucket.get(key)!;
				return { key, size: o.body.length, lastModified: 0, etag: etagOf(o) };
			}),
		headObject: async (key: string) => {
			const o = bucket.get(key);
			return o ? { etag: etagOf(o), size: o.body.length, lastModified: 0 } : null;
		},
		objectExists: async (key: string) => bucket.has(key),
		presignGet: async (key: string) => `https://r2.test/get/${key}?sig=g`,
		presignPut: async (key: string, contentType: string) =>
			`https://r2.test/put/${key}?sig=p&type=${encodeURIComponent(contentType)}`,
	},
});

const { INFO_IMAGE_MAX_BYTES, INFO_IMAGE_MAX_COUNT, infoShotAutoKey, normalizeGameConfigDoc } =
	await import('game-config');
type GameConfigDoc = ReturnType<typeof normalizeGameConfigDoc>;
const { infoShotKeyFor, infoShotStem } = await import('../src/lib/server/infoShotImage.ts');
const { addInfoShot, loadInfoShots } = await import('../src/lib/server/infoShotsStorage.ts');
const { SUB, gameConfigDocKey, infoShotKey } = await import('../src/lib/server/projectPaths.ts');
const play = await import('../src/lib/server/infoShotPlay.ts');
const { createHttpDraftPlayer } = await import('../src/lib/server/director/draftJobs.ts');
const { DRAFT_TOKEN_SCOPE, verifyCallbackToken } =
	await import('../src/lib/server/director/atlasCallback.ts');
const { SIGNATURE_HEADER, verifyDraftRequest } =
	await import('../src/lib/server/director/draftSigning.ts');
const { INFO_SHOT_KINDS, scriptCaptures } = await import('../../../scripts/info-shots/slots.mjs');

let failures = 0;
let checks = 0;
const check = (name: string, ok: boolean, extra: unknown = ''): void => {
	checks += 1;
	if (ok) return;
	failures += 1;
	console.log(`FAIL  ${name}${extra === '' ? '' : ` — ${JSON.stringify(extra)}`}`);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const scope = { clientKey: 'acme', projectKey: 'game_a' };
const JOB = 'dp_0123456789abcdef';
const configOf = (name: string): GameConfigDoc =>
	normalizeGameConfigDoc(
		JSON.parse(
			readFileSync(new URL(`../src/lib/data/gameConfig/${name}.json`, import.meta.url), 'utf8'),
		),
	);

// ── 1. the scripts ──────────────────────────────────────────────────────────────────────────────
console.log('1. the scripts');
const PLAYED_OPS = new Set([
	'waitFor',
	'until',
	'step',
	'space',
	'hold',
	'tapToStart',
	'force',
	'settle',
	'spinUntilWin',
	'tap',
	'swap',
	'capture',
]);
const harness = readFileSync(
	new URL('../../../scripts/current-games/lib/play.mjs', import.meta.url),
	'utf8',
);
check(
	'every op the scripts use is one the harness interpreter plays',
	[...PLAYED_OPS].every((op) => harness.includes(`case '${op}'`)),
);
for (const kind of INFO_SHOT_KINDS) {
	const script = JSON.parse(
		readFileSync(new URL(`../../../scripts/info-shots/${kind}.json`, import.meta.url), 'utf8'),
	);
	const ops = new Set<string>(
		script.scenarios.flatMap((s: { steps: { op: string }[] }) => s.steps.map((o) => o.op)),
	);
	check(
		`${kind}: every op is the harness' or this folder's waitState`,
		[...ops].every((op) => PLAYED_OPS.has(op) || op === 'waitState'),
		[...ops],
	);
	check(
		`${kind}: every scenario ends in a capture that names its rule`,
		script.scenarios.every(
			(s: { steps: { op: string; block?: string }[] }) =>
				s.steps.some((o) => o.op === 'capture') &&
				s.steps
					.filter((o) => o.op === 'capture')
					.every((o) => typeof o.block === 'string' && o.block),
		),
	);
	const shots = scriptCaptures(script);
	check(
		`${kind}: capture screens are unique within a scenario`,
		shots.every(
			(c, i) => shots.findIndex((d) => d.scenario === c.scenario && d.screen === c.screen) === i,
		),
	);
	check(
		`${kind}: no capture names a rule that is not a block id shape`,
		shots.every((c) => /^[A-Za-z0-9][A-Za-z0-9._*-]*$/.test(c.block)),
	);
}
check(
	'the kinds with a script are the five slot kinds',
	same([...INFO_SHOT_KINDS].sort(), ['cluster', 'holdAndWin', 'lines', 'scatter', 'ways']),
);

// ── 2. slots ────────────────────────────────────────────────────────────────────────────────────
console.log('2. which pictures a game gets');
const blocksOf = (plan: { slots: { block: string }[] }) => plan.slots.map((s) => s.block);
const linesPlan = play.planInfoShotSlots('lines', {
	contract: { grid: { reels: 5 } },
	config: configOf('lines'),
});
check(
	'lines (default config): scatter, free spins award, retrigger, line wins, how wins pay',
	same(blocksOf(linesPlan), [
		'scatter',
		'freeSpins.award',
		'freeSpins.retrigger',
		'lineWins',
		'howWinsPay',
	]),
	blocksOf(linesPlan),
);
check(
	'lines: no wild feature in the contract ⇒ the wild scenarios are skipped, each with its reason',
	linesPlan.skipped.some(
		(s) => s.scenario === 'expanding-wilds' && /grid\.expandingWilds/.test(s.reason),
	) && linesPlan.skipped.some((s) => s.scenario === 'growing-wild'),
	linesPlan.skipped,
);
check(
	'lines: a slot names its scenario and screen',
	linesPlan.slots.every((s) => s.scenario && s.screen),
);
const wildPlan = play.planInfoShotSlots('lines', {
	contract: { grid: { expandingWilds: { symbols: [] } } },
	config: configOf('lines.bookOfThermopylae'),
});
check(
	'a game with expanding wilds in its contract gets the wild slot',
	wildPlan.slots.some((s) => s.block === 'wild'),
	wildPlan.slots,
);
check(
	'a game whose info page has no rule for a feature gets no slot for it',
	!blocksOf(linesPlan).includes('freeSpins') && !blocksOf(linesPlan).includes('wild'),
);
check(
	'a rule two captures could picture keeps one slot',
	new Set(blocksOf(wildPlan)).size === blocksOf(wildPlan).length,
);
const book = play.planInfoShotSlots('lines', {
	contract: { grid: { expandingSymbol: { candidates: [] } } },
	config: configOf('lines.bookOfThermopylae'),
});
check(
	'a Book-of game (lines with an expanding symbol in its contract): the expanding slot is there',
	book.slots.some((s) => s.block === 'expandingSymbol' && s.scenario === 'expanding'),
	blocksOf(book),
);
check(
	'a Book-of game without the pots overlay: the pots scenario is skipped, naming the missing contract path',
	book.skipped.some((s) => s.scenario === 'pots' && /grid\.potsOverlay/.test(s.reason)),
	book.skipped,
);
const bookPots = play.planInfoShotSlots('lines', {
	contract: { grid: { potsOverlay: { pots: [{ id: 'red' }] } } },
	config: { ...configOf('holdAndWin.pots') },
});
check(
	'a lines game with the overlay in its contract and a pots rule: the pots slot is there',
	blocksOf(bookPots).includes('pots'),
	blocksOf(bookPots),
);
const hw = play.planInfoShotSlots('holdAndWin', {
	contract: { grid: { holdAndWin: { block: {} } } },
	config: configOf('holdAndWin.classic'),
});
check(
	"holdAndWin: the rule id is the config's own mode id",
	blocksOf(hw).includes('holdAndWin.holdAndWin'),
	blocksOf(hw),
);
check(
	'holdAndWin without meters: no pots slot',
	!blocksOf(hw).includes('pots') && hw.skipped.some((s) => s.scenario === 'pots'),
);
const hwPots = play.planInfoShotSlots('holdAndWin', {
	contract: { grid: { holdAndWin: { block: { meters: [{ id: 'red' }] } } } },
	config: configOf('holdAndWin.pots'),
});
check(
	'holdAndWin with meters and a pots rule: the pots slot is there',
	blocksOf(hwPots).includes('pots'),
	blocksOf(hwPots),
);
for (const kind of ['arcade', 'match3', 'card', 'arcade3d']) {
	const plan = play.planInfoShotSlots(kind, { contract: {}, config: null });
	check(
		`${kind}: no script, no slots, and it says so`,
		!plan.slots.length && !!plan.unsupported,
		plan,
	);
}
for (const [kind, config] of [
	['cluster', 'lines'],
	['scatter', 'scatter'],
	['ways', 'ways'],
] as const) {
	const plan = play.planInfoShotSlots(kind, { contract: {}, config: configOf(config) });
	check(
		`${kind}: scatter / free spins / how wins pay`,
		blocksOf(plan).includes('scatter') && blocksOf(plan).includes('howWinsPay'),
		blocksOf(plan),
	);
	check(`${kind}: no line wins rule`, !blocksOf(plan).includes('lineWins'));
}
const limited = play.planInfoShotSlots('lines', {
	contract: {},
	config: configOf('lines'),
	scenarios: ['retrigger'],
});
check(
	'a play limited to one scenario plans only it',
	same(blocksOf(limited), ['freeSpins.retrigger']),
	blocksOf(limited),
);
check(
	'no config ⇒ the info-page check is skipped, the slots stay',
	play.planInfoShotSlots('lines', { contract: {}, config: null }).slots.length >= 5,
);

// ── 3. the /play body ───────────────────────────────────────────────────────────────────────────
console.log('3. the /play body for mode infoShots');
const staging = play.infoShotCapturePrefix(scope, JOB);
check(
	"staging is under the project's info-shots/captures/<jobRef>/",
	staging === `acme/game_a/info-shots/captures/${JOB}/`,
	staging,
);
let threw = false;
try {
	play.infoShotCapturePrefix(scope, '../x');
} catch {
	threw = true;
}
check('a job ref that is not dp_<16 hex> never makes a path', threw);
put(`${staging}draft/runtime.json`, '{}');
put(`${staging}draft/draft.json`, '{}');
put(`${staging}draft/deploy/a.png`, 'x');
put(`${staging}draft/deploy/b/c.json`, '{}');
put(`${staging}draft/plays/old.json`, 'no');
put('test_server/_runtime/lines@1.2.3/index.html', '<html>');
put('test_server/_runtime/lines@1.2.3/_app/x.js', 'js');
put('test_server/_runtime/lines@1.2.2/index.html', 'old');
const frozen = {
	source: { kind: 'project' as const },
	draftId: '20261207T101530Z-3fa9',
	filesPrefix: `${staging}draft/`,
	runtime: { id: 'lines', version: '1.2.3', commit: 'abc' },
	gameType: 'lines',
	contract: { protocol: 'lines', grid: { reels: 5 } },
	config: configOf('lines'),
};
const slots = linesPlan.slots.slice(0, 3);
const bodyText = await play.buildInfoShotPlayBody(scope, {
	jobRef: JOB,
	frozen,
	slots,
	callbackUrl: 'https://app.test/api/cb?job=1',
	secret: 'sekret',
});
const body = JSON.parse(bodyText);
check(
	'mode, kind, jobRef and contract',
	body.mode === 'infoShots' &&
		body.kind === 'lines' &&
		body.jobRef === JOB &&
		same(body.contract, frozen.contract),
);
check(
	'the draft is runtime.json, draft.json and deploy/** — no old play, no shot',
	same(body.draft.files.map((f: { path: string }) => f.path).sort(), [
		'deploy/a.png',
		'deploy/b/c.json',
		'draft.json',
		'runtime.json',
	]),
	body.draft.files,
);
check(
	'the runtime is its release folder only',
	same(body.runtime.files.map((f: { path: string }) => f.path).sort(), [
		'_app/x.js',
		'index.html',
	]) && body.runtime.version === '1.2.3',
);
check(
	'every file is a presigned URL',
	[...body.draft.files, ...body.runtime.files].every((f: { url: string }) =>
		/^https:\/\/r2\.test\/get\/.+sig=g$/.test(f.url),
	),
);
check(
	'put.shots: one { scenario, screen, block, key, url } per slot, keys under the staging folder, WebP',
	body.put.shots.length === slots.length &&
		body.put.shots.every(
			(s: Record<string, string>, i: number) =>
				same(Object.keys(s), ['scenario', 'screen', 'block', 'key', 'url']) &&
				s.scenario === slots[i].scenario &&
				s.screen === slots[i].screen &&
				s.block === slots[i].block &&
				s.key.startsWith(staging) &&
				s.key.endsWith('.webp') &&
				/type=image%2Fwebp/.test(s.url),
		),
	body.put.shots,
);
check(
	'the report goes to staging as JSON',
	body.put.report.includes(`${staging}report.json`) && /application%2Fjson/.test(body.put.report),
);
check(
	'the callback token verifies for that url only',
	verifyCallbackToken(
		'sekret',
		'https://app.test/api/cb?job=1',
		body.callback.token,
		Date.now(),
		DRAFT_TOKEN_SCOPE,
	) &&
		!verifyCallbackToken(
			'sekret',
			'https://app.test/api/cb?job=2',
			body.callback.token,
			Date.now(),
			DRAFT_TOKEN_SCOPE,
		),
);
const seen: { url: string; headers: Record<string, string>; body: string }[] = [];
const fakeFetch = (status: number) =>
	(async (url: string, init: RequestInit) => {
		seen.push({ url, headers: init.headers as Record<string, string>, body: String(init.body) });
		return new Response('{}', { status });
	}) as unknown as typeof fetch;
await play.submitInfoShotPlay(bodyText, {
	url: 'https://player.test',
	secret: 'sekret',
	fetch: fakeFetch(202),
});
check(
	'the POST goes to /play with a signature the player verifies',
	seen[0].url === 'https://player.test/play' &&
		verifyDraftRequest('sekret', 'POST', '/play', bodyText, seen[0].headers[SIGNATURE_HEADER]),
);
let refused = '';
try {
	await play.submitInfoShotPlay(bodyText, {
		url: 'https://player.test',
		secret: 'sekret',
		fetch: fakeFetch(500),
	});
} catch (e) {
	refused = (e as Error).message;
}
check('a player that does not answer 202 is an error', /500/.test(refused), refused);
let noPlayer = '';
try {
	await play.startInfoShotPlay(
		scope,
		{ jobRef: JOB, source: { kind: 'project' }, callbackUrl: 'https://x.test/cb' },
		{ url: '', secret: '' },
	);
} catch (e) {
	noPlayer = (e as { code?: string }).code ?? '';
}
check('no draft player deployed ⇒ a no_player refusal', noPlayer === 'no_player');
await play.discardInfoShotStaging(scope, JOB);
check('discarding removes the whole staging folder', under(staging).length === 0);

// ── 4. Director's body ──────────────────────────────────────────────────────────────────────────
console.log("4. Director's play body is what it was");
{
	const prefix = 'acme/game_a/director/drafts/20261207T101530Z-3fa9/';
	put(
		`${prefix}draft.json`,
		JSON.stringify({
			runtime: { id: 'lines', version: '1.2.3', commit: 'abc' },
			contract: { protocol: 'lines' },
		}),
	);
	put(`${prefix}runtime.json`, '{}');
	put(`${prefix}deploy/a.png`, 'x');
	put(`${prefix}plays/dp_1/report.json`, '{}');
	const sent: string[] = [];
	const player = createHttpDraftPlayer({
		url: 'https://player.test',
		secret: 'sekret',
		fetch: (async (_u: string, init: RequestInit) => {
			sent.push(String(init.body));
			return new Response('{}', { status: 202 });
		}) as unknown as typeof fetch,
	});
	await player.submit({
		jobRef: JOB,
		runId: 'run1',
		clientKey: 'acme',
		projectKey: 'game_a',
		gameType: 'lines',
		draftId: '20261207T101530Z-3fa9',
		scenarios: ['line-win'],
	});
	const b = JSON.parse(sent[0]);
	check(
		'keys, in order: jobRef, kind, contract, scenarios, draft, runtime, put, callback',
		same(Object.keys(b), [
			'jobRef',
			'kind',
			'contract',
			'scenarios',
			'draft',
			'runtime',
			'put',
			'callback',
		]),
		Object.keys(b),
	);
	check('no mode', !('mode' in b));
	check(
		"a slot is { scenario, screen, key, url }, a PNG under the play's folder",
		b.put.shots.length > 0 &&
			b.put.shots.every(
				(s: Record<string, string>) =>
					same(Object.keys(s), ['scenario', 'screen', 'key', 'url']) &&
					s.key === `${prefix}plays/${JOB}/${s.scenario}-${s.screen}.png` &&
					/type=image%2Fpng/.test(s.url),
			),
		b.put.shots[0],
	);
	check(
		'the draft is its own files only',
		same(b.draft.files.map((f: { path: string }) => f.path).sort(), [
			'deploy/a.png',
			'draft.json',
			'runtime.json',
		]),
	);
	check(
		"the slots are the regression screens' (line-win, one capture)",
		same(
			b.put.shots.map((s: { scenario: string; screen: string }) => `${s.scenario}/${s.screen}`),
			['line-win/line-win'],
		),
	);
	for (const k of under('acme/')) bucket.delete(k);
}

// ── 5. applying a report ────────────────────────────────────────────────────────────────────────
console.log('5. applying the report');
const b64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));
const WEBP = b64(
	'UklGRjYAAABXRUJQVlA4ICoAAACQAQCdASoDAAIAAsBMJaACdLoAA5gA/uwmX18AU9Uf/OJfyR+gXaAAAAA=',
);
const PNG = b64(
	'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWM4oaEBQQxwFgBFdAaRHdDwtgAAAABJRU5ErkJggg==',
);
const stage = (scenario: string, screen: string, bytes: Uint8Array) =>
	put(play.infoShotStagedKey(scope, JOB, scenario, screen), bytes, 'image/webp');
const rs = (scenario: string, screen: string, block: string, ok = true, extra = {}) => ({
	scenario,
	screen,
	block,
	ok,
	...extra,
});
stage('fs-trigger', 'scatters', WEBP);
stage(
	'fs-trigger',
	'fs-award',
	new Uint8Array([
		1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26,
		27, 28, 29, 30,
	]),
);
stage('retrigger', 'retrigger', new Uint8Array(INFO_IMAGE_MAX_BYTES + 1));
stage('line-win', 'line-win', PNG);
put(`${staging}draft/runtime.json`, '{}');
put(`${staging}report.json`, '{}');
const report = {
	slots: [
		rs('fs-trigger', 'scatters', 'scatter'),
		rs('fs-trigger', 'fs-award', 'freeSpins.award'),
		rs('retrigger', 'retrigger', 'freeSpins.retrigger'),
		rs('line-win', 'line-win', 'lineWins'),
		rs('line-win', 'how-wins-pay', 'howWinsPay', false, {
			reason: 'a wait timed out at step 9 (waitFor)',
		}),
		rs('../../x', 'y', 'scatter'),
		rs('fs-trigger', 'scatters', 'bad block!'),
	],
};
const now = () => new Date('2026-12-07T12:00:00.000Z');
const first = await play.applyInfoShotReport(scope, JOB, report, { basis: 'b1', now });
const key = infoShotAutoKey('scatter');
check(
	'the taken slot is stored as auto-<slug>.webp',
	key === 'auto-scatter.webp' &&
		bucket.has(infoShotKey('acme', 'game_a', key)) &&
		bucket.get(infoShotKey('acme', 'game_a', key))!.contentType === 'image/webp',
);
check(
	'and only it',
	same(
		first.taken.map((t) => t.key),
		['auto-scatter.webp'],
	),
	first,
);
const index = (await loadInfoShots('acme', 'game_a')).doc.shots;
check(
	'its index entry carries the capture fields',
	same(index[key], {
		w: 3,
		h: 2,
		bytes: WEBP.length,
		source: 'capture',
		block: 'scatter',
		scenario: 'fs-trigger',
		screen: 'scatters',
		capturedAt: '2026-12-07T12:00:00.000Z',
		basis: 'b1',
	}),
	index[key],
);
check('the index lists nothing else', Object.keys(index).length === 1, Object.keys(index));
const why = (block: string) => first.skipped.find((s) => s.block === block)?.reason ?? '';
check(
	'garbage bytes are refused as not an image',
	/PNG, WebP and JPEG/.test(why('freeSpins.award')),
	why('freeSpins.award'),
);
check(
	'an oversized file is refused',
	/at most/.test(why('freeSpins.retrigger')),
	why('freeSpins.retrigger'),
);
check(
	'a PNG is refused: a captured picture is a WebP',
	/WebP/.test(why('lineWins')),
	why('lineWins'),
);
check(
	"a failed slot is skipped with the player's reason",
	why('howWinsPay') === 'a wait timed out at step 9 (waitFor)',
);
check(
	'a report naming a path or a bad block is ignored',
	first.skipped.length === 4 && first.taken.length === 1,
	first.skipped,
);
check(
	'no refused file reached the folder',
	under('acme/game_a/info-shots/').filter((k) => !k.endsWith('index.json')).length === 1,
	under('acme/game_a/info-shots/'),
);
check('the staging folder is gone', under(staging).length === 0, under(staging));
const snapshot = JSON.stringify([...bucket.entries()].map(([k, v]) => [k, v.rev]));
const again = await play.applyInfoShotReport(scope, JOB, report, {
	basis: 'b1',
	now: () => new Date('2027-01-01T00:00:00.000Z'),
});
check(
	'applying the same report again writes nothing',
	JSON.stringify([...bucket.entries()].map(([k, v]) => [k, v.rev])) === snapshot,
);
check(
	'and says the key was already stored',
	same(again.unchanged, [key]) && !again.taken.length,
	again,
);
const stale = await play.applyInfoShotReport(scope, JOB, report, { basis: 'b2', now });
check(
	'a report applied against another basis, with its staging gone, is skipped, not rewritten',
	!stale.taken.length &&
		!stale.unchanged.length &&
		stale.skipped.some((s) => s.block === 'scatter'),
	stale,
);
// A recapture replaces the file in place and moves the entry.
stage('fs-trigger', 'scatters', WEBP);
const redo = await play.applyInfoShotReport(
	scope,
	JOB,
	{ slots: [rs('fs-trigger', 'scatters', 'scatter')] },
	{ basis: 'b2', now: () => new Date('2027-01-01T00:00:00.000Z') },
);
const index2 = (await loadInfoShots('acme', 'game_a')).doc.shots;
check(
	"a recapture replaces its rule's file in place",
	redo.taken.length === 1 &&
		Object.keys(index2).length === 1 &&
		index2[key].basis === 'b2' &&
		index2[key].capturedAt === '2027-01-01T00:00:00.000Z',
	index2,
);
check(
	"the slug is the block id's: freeSpins.award ⇒ auto-freespins-award.webp",
	infoShotAutoKey('freeSpins.award') === 'auto-freespins-award.webp',
);
// An upload can never take an auto- key.
check(
	'an upload named auto-scatter.png is stored as scatter.png',
	infoShotStem('auto-scatter.png') === 'scatter' &&
		infoShotKeyFor('auto-scatter.png', 'png', new Set()) === 'scatter.png',
);
check(
	'even after several auto- prefixes',
	infoShotKeyFor('AUTO-auto-x.webp', 'webp', new Set()) === 'x.webp',
);
const added = await addInfoShot({
	clientKey: 'acme',
	projectKey: 'game_a',
	name: 'auto-scatter.webp',
	bytes: WEBP,
});
check(
	'addInfoShot never lands on auto-scatter.webp',
	added.key === 'scatter.webp' && index2[key].source === 'capture',
	added.key,
);
// A project at the image limit takes no new capture.
{
	const { updateInfoShots } = await import('../src/lib/server/infoShotsStorage.ts');
	await updateInfoShots('acme', 'game_a', (shots) => {
		for (let i = Object.keys(shots).length; i < INFO_IMAGE_MAX_COUNT; i++)
			shots[`u${i}.png`] = { w: 1, h: 1, bytes: 1, source: 'upload' };
	});
	stage('line-win', 'how-wins-pay', WEBP);
	const full = await play.applyInfoShotReport(
		scope,
		JOB,
		{ slots: [rs('line-win', 'how-wins-pay', 'howWinsPay')] },
		{ basis: 'b2', now },
	);
	check(
		'the 25th image is refused and its file removed',
		!full.taken.length &&
			/at most/.test(full.skipped[0]?.reason ?? '') &&
			!bucket.has(infoShotKey('acme', 'game_a', infoShotAutoKey('howWinsPay'))),
		full,
	);
	const replaced =
		(stage('fs-trigger', 'scatters', WEBP),
		await play.applyInfoShotReport(
			scope,
			JOB,
			{ slots: [rs('fs-trigger', 'scatters', 'scatter')] },
			{ basis: 'b3', now },
		));
	check(
		'a recapture of an existing rule still works at the limit',
		replaced.taken.length === 1,
		replaced,
	);
}
// A report with no slots (a failed play) just clears staging.
put(`${staging}draft/runtime.json`, '{}');
const none = await play.applyInfoShotReport(scope, JOB, {}, { basis: 'b3', now });
check(
	'a report with no slots applies nothing and clears staging',
	!none.taken.length && under(staging).length === 0,
);

// ── 6. the basis ────────────────────────────────────────────────────────────────────────────────
console.log('6. the basis');
const parts = {
	symbols: 's1',
	layout: 'l1',
	grid: { numReels: 5, numRows: [3, 3, 3, 3, 3] },
	art: ['m/a.json:1', 'm/b.json:2'],
};
const basis = play.infoShotBasisOf(parts);
check('16 hex digits', /^[0-9a-f]{16}$/.test(basis), basis);
check(
	'stable, and not moved by the order of the art list',
	play.infoShotBasisOf({ ...parts, art: [...parts.art].reverse() }) === basis,
);
for (const [name, change] of Object.entries({
	symbols: { symbols: 's2' },
	layout: { layout: 'l2' },
	grid: { grid: { numReels: 6, numRows: parts.grid.numRows } },
	art: { art: ['m/a.json:1', 'm/b.json:3'] },
}))
	check(
		`a change of the ${name} moves it`,
		play.infoShotBasisOf({ ...parts, ...change }) !== basis,
	);
check(
	'the engine is not one of its parts: it is the art and the board, nothing else',
	play.infoShotBasisOf({ ...parts, runtime: 'lines@1.2.4' } as typeof parts) === basis,
);
{
	for (const k of under('')) bucket.delete(k);
	const lines = configOf('lines');
	put(gameConfigDocKey('acme', 'game_a'), JSON.stringify(lines), 'application/json');
	put(`${SUB.symbols('acme', 'game_a')}/symbols.json`, '{"a":1}');
	put(`${SUB.editor('acme', 'game_a')}/scenes.json`, '{"a":1}');
	put(`${SUB.manifests('acme', 'game_a')}/atlas.json`, '{"v":1}');
	put(
		'test_server/_runtime/lines/current.json',
		JSON.stringify({ runtimeId: 'lines', version: '1.2.3', commit: 'abc' }),
	);
	const b0 = await play.infoShotBasis(scope);
	check(
		"the project's basis is stable while nothing moves",
		(await play.infoShotBasis(scope)) === b0,
	);
	put(`${SUB.symbols('acme', 'game_a')}/symbols.json`, '{"a":2}');
	const b1 = await play.infoShotBasis(scope);
	check('a symbols edit moves it', b1 !== b0);
	put(`${SUB.manifests('acme', 'game_a')}/atlas.json`, '{"v":2}');
	const b2 = await play.infoShotBasis(scope);
	check('an art manifest re-export moves it', b2 !== b1);
	put(
		'test_server/_runtime/lines/current.json',
		JSON.stringify({ runtimeId: 'lines', version: '1.2.4', commit: 'def' }),
	);
	check(
		'a runtime release does not: pictures of the same art stay current across an engine release',
		(await play.infoShotBasis(scope)) === b2,
	);
	const before = await play.infoShotBasis(scope);
	put(
		gameConfigDocKey('acme', 'game_a'),
		JSON.stringify({ ...lines, info: { sections: {} }, rtp: 0.5 }),
		'application/json',
	);
	check('rule copy and RTP are not in it', (await play.infoShotBasis(scope)) === before);
}

console.log(`\n${checks} checks, ${failures} failed`);
process.exit(failures ? 1 : 0);
