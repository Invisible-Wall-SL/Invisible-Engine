/**
 * Contract check for retiring a desktop build from the Invisible Test Server:
 *   pnpm --filter launcher-api check:remove-test-server-game
 *
 * Runs the REAL `removeTestServerGame` (testServerManifest.ts) over an in-memory R2. What it pins:
 *  - the build's entry leaves the manifest, and every other game's entry is byte-for-byte as it was;
 *  - a page older than the build's last publish (`updatedAt`) is `changed`, and nothing is written;
 *  - a shared-runtime entry is `runtime` while its project is live (the project republishes it), and
 *    is removed once the project is deleted; an unknown key is `no-entry`, and `constructor` (an
 *    inherited key of a parsed object) is not an entry;
 *  - `listOrphanedRuntimeGames` lists only the shared-runtime entries whose project is gone;
 *  - a concurrent publish of another game between the read and the write is kept (the retried CAS);
 *  - the `/admin` action is admin-gated, sends the listed `updatedAt`, asks which projects are live,
 *    and deletes the portal card; the page offers the remove on builds and on orphaned entries.
 */
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';

type Obj = { body: string; etag: string };
const R2 = new Map<string, Obj>();
let etagSeq = 0;
/** A body a "concurrent publisher" writes between the next read and its write. */
let race: string | null = null;

class ConflictError extends Error {}

const src = (rel: string) => new URL(`../src/${rel}`, import.meta.url).href;
mock.module(src('lib/server/r2.ts'), {
	namedExports: {
		ConflictError,
		precondition: (base: string | null | undefined) =>
			base === undefined ? undefined : base === null ? { ifNoneMatch: '*' } : { ifMatch: base },
		headObject: async () => null,
		getObjectText: async (key: string) => R2.get(key)?.body ?? null,
		getObjectTextWithEtag: async (key: string) => {
			const o = R2.get(key);
			return o ? { text: o.body, etag: o.etag } : null;
		},
		putObjectText: async (
			key: string,
			text: string,
			_type: string,
			cond?: { ifMatch?: string; ifNoneMatch?: string },
		) => {
			if (race !== null) {
				R2.set(key, { body: race, etag: `"e${++etagSeq}"` });
				race = null;
			}
			const cur = R2.get(key);
			if (cond?.ifNoneMatch && cur) throw new ConflictError(key);
			if (cond?.ifMatch && cur?.etag !== cond.ifMatch) throw new ConflictError(key);
			R2.set(key, { body: text, etag: `"e${++etagSeq}"` });
			return R2.get(key)!.etag;
		},
	},
});

const { listOrphanedRuntimeGames, removeTestServerGame, TEST_SERVER_MANIFEST_KEY } =
	await import('../src/lib/server/testServerManifest.ts');

let failures = 0;
async function check(name: string, fn: () => void | Promise<void>) {
	try {
		await fn();
		console.log(`  ok  ${name}`);
	} catch (e) {
		failures++;
		console.error(`  FAIL ${name}\n       ${e instanceof Error ? e.message : String(e)}`);
	}
}
function assert(cond: unknown, msg: string): asserts cond {
	if (!cond) throw new Error(msg);
}

const ESTATE = {
	games: {
		bookofborut: {
			protocol: 'book',
			name: 'Book of Borut',
			projectKey: 'bookofborut',
			updatedAt: '2026-06-23T17:43:09.859Z',
		},
		bookofborutremakebuild: {
			protocol: 'lines',
			name: 'Book Of Borut Remake (Build)',
			projectKey: 'bookofborutremake',
			updatedAt: '2026-12-17T10:53:28.875Z',
			tableCapable: true,
		},
		hotfruits: { protocol: 'lines', name: 'Hot Fruits', runtime: 'lines', updatedAt: 'x' },
	},
};
const seed = () => {
	R2.set(TEST_SERVER_MANIFEST_KEY, { body: JSON.stringify(ESTATE, null, 2), etag: `"e${++etagSeq}"` }); // prettier-ignore
};
const games = () =>
	(JSON.parse(R2.get(TEST_SERVER_MANIFEST_KEY)!.body) as typeof ESTATE).games as Record<
		string,
		unknown
	>;
const SEEN = ESTATE.games.bookofborut.updatedAt;

console.info('removeTestServerGame');

await check('the build leaves the manifest; every other entry is as it was', async () => {
	seed();
	assert((await removeTestServerGame('bookofborut', SEEN)) === 'removed', 'removed');
	const left = games();
	assert(!Object.hasOwn(left, 'bookofborut'), 'bookofborut is gone');
	for (const key of ['bookofborutremakebuild', 'hotfruits'] as const) {
		assert(
			JSON.stringify(left[key]) === JSON.stringify(ESTATE.games[key]),
			`${key} untouched: ${JSON.stringify(left[key])}`,
		);
	}
	assert(
		(await removeTestServerGame('bookofborut', SEEN)) === 'no-entry',
		'a second run: no-entry',
	);
});

await check('a page older than the last publish is `changed`, and nothing is written', async () => {
	seed();
	const before = R2.get(TEST_SERVER_MANIFEST_KEY)!;
	const out = await removeTestServerGame('bookofborut', '2026-01-01T00:00:00.000Z');
	assert(out === 'changed', `changed, got ${out}`);
	assert(R2.get(TEST_SERVER_MANIFEST_KEY) === before, 'not written');
});

await check('a runtime entry, an unknown key and `constructor` are refused', async () => {
	seed();
	const before = R2.get(TEST_SERVER_MANIFEST_KEY)!;
	assert((await removeTestServerGame('hotfruits', 'x')) === 'runtime', 'runtime');
	assert((await removeTestServerGame('nosuchgame', '')) === 'no-entry', 'unknown');
	assert((await removeTestServerGame('constructor', '')) === 'no-entry', 'constructor');
	assert(R2.get(TEST_SERVER_MANIFEST_KEY) === before, 'not written');
});

await check('a runtime entry whose project is deleted is removed; others untouched', async () => {
	seed();
	const out = await removeTestServerGame('hotfruits', 'x', (project) => project !== 'hotfruits');
	assert(out === 'removed', `removed, got ${out}`);
	const left = games();
	assert(!Object.hasOwn(left, 'hotfruits'), 'hotfruits is gone');
	for (const key of ['bookofborut', 'bookofborutremakebuild'] as const) {
		assert(JSON.stringify(left[key]) === JSON.stringify(ESTATE.games[key]), `${key} untouched`);
	}
	seed();
	assert(
		(await removeTestServerGame('hotfruits', 'old', () => false)) === 'changed',
		'an orphan republished since is `changed` too',
	);
});

await check('a concurrent publish of another game is kept', async () => {
	seed();
	const raced = structuredClone(ESTATE) as { games: Record<string, unknown> };
	raced.games.newgame = { protocol: 'lines', name: 'New', updatedAt: 'y' };
	race = JSON.stringify(raced);
	assert((await removeTestServerGame('bookofborut', SEEN)) === 'removed', 'removed on the retry');
	const left = games();
	assert(Object.hasOwn(left, 'newgame'), 'the racing publish survived');
	assert(!Object.hasOwn(left, 'bookofborut'), 'and the build is gone');
});

console.info('listOrphanedRuntimeGames');

await check('lists only the runtime entries whose project is gone', async () => {
	seed();
	const orphans = await listOrphanedRuntimeGames(new Set(['bookofborutremake']));
	assert(orphans.length === 1, `one orphan, got ${JSON.stringify(orphans)}`);
	const [g] = orphans;
	assert(g.key === 'hotfruits' && g.projectKey === 'hotfruits', 'hotfruits, by its key');
	assert(g.protocol === 'lines' && g.updatedAt === 'x', 'with its protocol and updatedAt');
	assert((await listOrphanedRuntimeGames(new Set(['hotfruits']))).length === 0, 'none when live');
});

console.info('the /admin action');

await check('admin-gated, sends updatedAt and the live projects, deletes the card, refuses', () => {
	const page = readFileSync(new URL('../src/routes/(app)/admin/+page.server.ts', import.meta.url), 'utf8'); // prettier-ignore
	const start = page.indexOf('removeTestServerGame: async');
	assert(start > 0, 'the action exists');
	const body = page.slice(start, page.indexOf('\n\t},', start));
	assert(body.includes("await requireAdminPanel(locals, 'page')"), 'admin-gated');
	assert(body.includes("String(data.get('updatedAt') ?? '')"), 'updatedAt');
	assert(body.includes('(project) => live.has(project)'), 'asks which projects are live');
	assert(body.includes('const live = new Set((await listProjects())'), 'live = listed projects');
	assert(/if \(card\) await deleteGame\(key\)/.test(body), 'deletes the card');
	for (const refusal of ["'no-entry': [404", 'runtime: [400', 'changed: [409']) {
		assert(body.includes(refusal), `refuses ${refusal}`);
	}
	const svelte = readFileSync(new URL('../src/routes/(app)/admin/+page.svelte', import.meta.url), 'utf8'); // prettier-ignore
	assert(svelte.includes('action="?/removeTestServerGame"'), 'the page posts to it');
	assert(svelte.includes('<input type="hidden" name="updatedAt" value={updatedAt} />'), 'with updatedAt'); // prettier-ignore
	assert(/\{@render removeFromTestServer\(\s*b\.key,\s*b\.updatedAt,/.test(svelte), 'on a build');
	assert(/\{@render removeFromTestServer\(\s*g\.key,\s*g\.updatedAt,/.test(svelte), 'on an orphan');
});

if (failures) {
	console.error(`\ncheck:remove-test-server-game — ${failures} failure(s)`);
	process.exit(1);
}
console.log('\ncheck:remove-test-server-game — all passed');
