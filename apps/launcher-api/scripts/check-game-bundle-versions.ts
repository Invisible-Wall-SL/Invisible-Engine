/**
 * A relayed desktop publish goes live in ONE write (`$lib/server/gameBundleRelay`), over the real
 * module and an in-memory R2: `pnpm --filter launcher-api check:game-bundle-versions`.
 *
 *   1. an upload that never commits leaves the live files and the manifest byte for byte;
 *   2. the listing a publisher resumes from is the live build overlaid with THEIR uploads only;
 *   3. a commit assembles a new version folder (uploads + the unchanged live files), switches the
 *      entry's `bundleVersion` to it, keeps the pin, and never writes the folder that was live;
 *   4. a commit that cannot be whole (a file missing, wrong bytes, a file replaced mid-commit)
 *      switches nothing;
 *   5. two publishers of one game each get a whole build, and the later commit wins;
 *   6. old version folders are pruned, never the live one or the one that was live before it;
 *   7. a build published only as a version still counts as the game's own bundle.
 *
 * The test server's half (it serves the folder the entry names) is
 * `services/test-server/bundleVersions.fixture.mjs`.
 */
import { createHash } from 'node:crypto';
import { mock } from 'node:test';

let checks = 0;
let failures = 0;
const check = (label: string, ok: boolean, detail = ''): void => {
	checks += 1;
	if (!ok) failures += 1;
	console.log(`${ok ? '  ok ' : 'FAIL '} ${label}${ok || !detail ? '' : `\n        ${detail}`}`);
};

const MANIFEST = 'test_server/games.json';
const R2 = new Map<string, Uint8Array>();
const md5 = (bytes: Uint8Array | string) => createHash('md5').update(bytes).digest('hex');
const text = (key: string) => {
	const bytes = R2.get(key);
	return bytes ? new TextDecoder().decode(bytes) : null;
};
const under = (prefix: string) => [...R2.keys()].filter((k) => k.startsWith(prefix)).sort();
/** Run once, just before the next copy — a file replaced while a commit assembles. */
let beforeNextCopy: (() => void) | null = null;

const r2Url = new URL('../src/lib/server/r2.ts', import.meta.url).href;
const r2 = await import(r2Url);
const put = (
	key: string,
	body: Uint8Array | string,
	cond?: { ifMatch?: string; ifNoneMatch?: string },
) => {
	const current = R2.get(key);
	if (cond?.ifNoneMatch && current) throw new r2.ConflictError(key);
	if (cond?.ifMatch && (!current || md5(current) !== cond.ifMatch)) throw new r2.ConflictError(key);
	const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
	R2.set(key, bytes);
	return md5(bytes);
};
mock.module(r2Url, {
	namedExports: {
		...r2,
		putObjectBytes: async (
			key: string,
			body: Uint8Array,
			_contentType?: string,
			cond?: { ifMatch?: string; ifNoneMatch?: string },
		) => put(key, body, cond),
		putObjectText: async (
			key: string,
			body: string,
			_contentType?: string,
			cond?: { ifMatch?: string; ifNoneMatch?: string },
		) => put(key, body, cond),
		getObjectText: async (key: string) => text(key),
		getObjectTextWithEtag: async (key: string) => {
			const bytes = R2.get(key);
			return bytes ? { text: new TextDecoder().decode(bytes), etag: md5(bytes) } : null;
		},
		listAllObjects: async (prefix: string) =>
			under(prefix).map((key) => ({
				key,
				size: R2.get(key)!.length,
				lastModified: 1,
				etag: md5(R2.get(key)!),
			})),
		copyObject: async (from: string, to: string, _contentType?: string, sourceEtag?: string) => {
			beforeNextCopy?.();
			beforeNextCopy = null;
			const bytes = R2.get(from);
			if (!bytes || (sourceEtag && md5(bytes) !== sourceEtag)) return false;
			R2.set(to, bytes);
			return true;
		},
		deleteObjects: async (keys: string[]) => keys.forEach((k) => R2.delete(k)),
	},
});

const relay = await import('../src/lib/server/gameBundleRelay.ts');
const { hasOwnBuiltBundle } = await import('../src/lib/server/publishGame.ts');

const bytes = (s: string) => new TextEncoder().encode(s);
const upload = (key: string, user: string, files: Record<string, string>) =>
	Promise.all(
		Object.entries(files).map(([rel, body]) => relay.relayBundleFile(key, rel, bytes(body), user)),
	);
const commit = (key: string, user: string, files: Record<string, string>, declared?: string[]) =>
	relay.commitBundlePublish({
		key,
		name: 'Old game',
		protocol: 'ways',
		files: declared ?? Object.keys(files),
		digests: Object.fromEntries(Object.entries(files).map(([rel, body]) => [rel, md5(body)])),
		uploader: user,
	});
const status = async (run: () => Promise<unknown>): Promise<number> => {
	try {
		await run();
		return 200;
	} catch (e) {
		return (e as { status?: number }).status ?? 500;
	}
};
const entryOf = (key: string) =>
	(
		JSON.parse(text(MANIFEST) ?? '{"games":{}}') as {
			games: Record<string, Record<string, unknown>>;
		}
	).games[key];
/** `rel → body` of one folder. */
const folder = (prefix: string): Record<string, string | null> =>
	Object.fromEntries(under(prefix).map((k) => [k.slice(prefix.length), text(k)]));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// A game published in place before versions existed, pinned to its project, plus two version
// folders an old publish left behind.
const IN_PLACE = { 'a.js': 'A1', 'gone.js': 'G', 'index.html': 'I1', 'keep.png': 'K' };
for (const [rel, body] of Object.entries(IN_PLACE)) put(`test_server/old/${rel}`, body);
const ANCIENT = 'test_server/old@20200101t000000z-aaaaaa/index.html';
const LESS_ANCIENT = 'test_server/old@20200102t000000z-bbbbbb/index.html';
put(ANCIENT, 'ancient');
put(LESS_ANCIENT, 'less ancient');
put(
	MANIFEST,
	JSON.stringify({
		games: {
			old: {
				protocol: 'ways',
				name: 'Old game',
				projectKey: 'test6',
				readToken: 'tok',
				updatedAt: 'then',
			},
			online: { protocol: 'lines', name: 'Online', runtime: 'lines', updatedAt: 'then' },
		},
	}),
);
const manifestBefore = text(MANIFEST);

console.log('1. an upload that never commits changes nothing a player is served');
await upload('old', 'ana', { 'index.html': 'I2', 'a.js': 'A2' });
check('the live files are byte for byte', same(folder('test_server/old/'), IN_PLACE));
check('the manifest is byte for byte', text(MANIFEST) === manifestBefore);
check(
	'no version folder was written',
	same(under('test_server/old@'), [ANCIENT, LESS_ANCIENT]),
	under('test_server/old@').join(', '),
);

console.log('2. the listing a publisher resumes from');
const listing = async (user: string) =>
	Object.fromEntries((await relay.listRelayedFiles('old', user)).map((f) => [f.path, f.md5]));
const mine = await listing('ana');
check(
	'their own upload overlays the live file',
	mine['index.html'] === md5('I2'),
	mine['index.html'],
);
check('an unchanged live file is still listed', mine['keep.png'] === md5('K'));
check('another publisher sees none of it', (await listing('ben'))['index.html'] === md5('I1'));

console.log('3. the commit switches to a new version folder');
const first = await commit('old', 'ana', { 'index.html': 'I2', 'a.js': 'A2' }, [
	'index.html',
	'a.js',
	'keep.png',
]);
const v1 = String(first.version);
check('it names a version', relay.bundleVersionMintedAt(v1) !== null, v1);
check('the entry names that version', entryOf('old').bundleVersion === v1);
check(
	'the entry keeps its pin',
	entryOf('old').projectKey === 'test6' && entryOf('old').readToken === 'tok',
);
check("another game's entry is untouched", entryOf('online').runtime === 'lines');
check(
	'the folder is the uploads plus the unchanged live file, and nothing else',
	same(folder(`test_server/old@${v1}/`), { 'a.js': 'A2', 'index.html': 'I2', 'keep.png': 'K' }),
	JSON.stringify(folder(`test_server/old@${v1}/`)),
);
check('it reports the file the build dropped', first.pruned === 1, String(first.pruned));
check('the folder that was live is byte for byte', same(folder('test_server/old/'), IN_PLACE));
check('the upload folder is cleared', under('test_server/_uploads/').length === 0);
check('version folders no entry names any more are pruned', under('test_server/old@').length === 3);

console.log('4. a commit that cannot be whole switches nothing');
const liveBefore = folder(`test_server/old@${v1}/`);
const unswitched = () =>
	entryOf('old').bundleVersion === v1 && same(folder(`test_server/old@${v1}/`), liveBefore);
const again = await commit('old', 'cai', {}, ['index.html', 'a.js', 'keep.png']);
check('a re-run with nothing new keeps the version', again.version === v1, String(again.version));
check('…and writes no folder', under('test_server/old@').length === 3);

await upload('old', 'ana', { 'index.html': 'I3' });
check(
	'a declared file that never arrived is refused',
	(await status(() => commit('old', 'ana', { 'index.html': 'I3' }, ['index.html', 'new.js']))) ===
		409 && unswitched(),
);
check(
	'a file that is not the build’s bytes is refused',
	(await status(() => commit('old', 'ana', { 'index.html': 'I4' }, ['index.html', 'a.js']))) ===
		409 && unswitched(),
);
const stagedIndex = under('test_server/_uploads/old/').find((k) => k.endsWith('/index.html'));
beforeNextCopy = () => put(String(stagedIndex), 'I5');
check(
	'a file replaced while the commit assembles is refused',
	(await status(() => commit('old', 'ana', { 'index.html': 'I3' }, ['index.html', 'a.js']))) ===
		409 && unswitched(),
);
check(
	'a bundle with no index.html is refused',
	(await status(() => commit('old', 'ana', {}, ['a.js']))) === 400 && unswitched(),
);
check(
	'a path that leaves the folder is refused',
	(await status(() => commit('old', 'ana', {}, ['index.html', '../games.json']))) === 400 &&
		unswitched(),
);
check(
	'a key the online Game Maker publishes is refused',
	(await status(() => upload('online', 'ana', { 'index.html': 'X' }))) === 409 &&
		entryOf('online').runtime === 'lines',
);

console.log('5. two publishers of one game');
const X = { 'index.html': 'X-index', 'a.js': 'X-a' };
const Y = { 'index.html': 'Y-index', 'a.js': 'Y-a', 'y.js': 'Y-only' };
await upload('old', 'ana', { 'index.html': X['index.html'] });
await upload('old', 'ben', { 'index.html': Y['index.html'], 'y.js': Y['y.js'] });
await upload('old', 'ana', { 'a.js': X['a.js'] });
await upload('old', 'ben', { 'a.js': Y['a.js'] });
const byBen = await commit('old', 'ben', Y);
check(
	'the first commit is live, whole',
	same(folder(`test_server/old@${byBen.version}/`), {
		'a.js': 'Y-a',
		'index.html': 'Y-index',
		'y.js': 'Y-only',
	}),
);
const byAna = await commit('old', 'ana', X);
check(
	'the later commit is whole — none of the other build',
	same(folder(`test_server/old@${byAna.version}/`), { 'a.js': 'X-a', 'index.html': 'X-index' }),
	JSON.stringify(folder(`test_server/old@${byAna.version}/`)),
);
check('…and it is the one live', entryOf('old').bundleVersion === byAna.version);
check(
	'…and the build it replaced is still whole in R2',
	same(Object.keys(folder(`test_server/old@${byBen.version}/`)), ['a.js', 'index.html', 'y.js']),
);

console.log('6. which version folders a commit may delete');
const HOUR = 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 19, 12);
const at = (ms: number, tag: string) => relay.mintBundleVersion(new Date(ms)).slice(0, -6) + tag;
const [oldest, older, previous, live, assembling] = [
	at(now - 50 * HOUR, 'aaaaaa'),
	at(now - 40 * HOUR, 'bbbbbb'),
	at(now - 30 * HOUR, 'cccccc'),
	at(now - 20 * HOUR, 'dddddd'),
	at(now - HOUR / 2, 'eeeeee'),
];
const prunable = relay.prunableBundleVersions(
	[assembling, 'handmade', live, oldest, previous, older],
	[live, previous],
	now,
);
check(
	'not the live build, the one before it, a fresh one or a hand-made one',
	same([...prunable].sort(), [oldest, older]),
	prunable.join(', '),
);
check(
	'a game that was live in place keeps only its new build',
	same(relay.prunableBundleVersions([previous, live], [live, null], now), [previous]),
);

console.log('7. a first publish, and what counts as a game’s own bundle');
check('a key with nothing is not an own bundle', (await hasOwnBuiltBundle('fresh')) === false);
await upload('fresh', 'ana', { 'index.html': 'F' });
check('an upload alone is not one either', (await hasOwnBuiltBundle('fresh')) === false);
const fresh = await relay.commitBundlePublish({
	key: 'fresh',
	name: 'Fresh',
	protocol: 'lines',
	files: ['index.html'],
	uploader: 'ana',
});
check('a first publish is versioned', entryOf('fresh').bundleVersion === fresh.version);
check('…with nothing in place', under('test_server/fresh/').length === 0);
check('…and is the game’s own bundle', (await hasOwnBuiltBundle('fresh')) === true);
check('so is a build published in place', (await hasOwnBuiltBundle('old')) === true);

console.log(
	failures === 0
		? `\ngame-bundle versions: OK (${checks} checks)`
		: `\ngame-bundle versions: ${failures} of ${checks} FAILED`,
);
process.exit(failures === 0 ? 0 : 1);
