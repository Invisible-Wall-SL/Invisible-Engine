/**
 * Invisible Flipbook's `.plist` import never replaces a clip the author was not shown
 * (permissions audit 2026-12-18, C3: it force-wrote every clip, and named what it would replace
 * from the page's own list, which is as old as the page load):
 *   pnpm --filter launcher-api check:flipbook-import
 *
 * Runs the REAL `$lib/flipbook/plistImport.ts` over the real transport (`fetchClipWrites`) into
 * the REAL handlers of `api/flipbook/clip` and `api/flipbook/save`, with the real
 * `flipbookStorage` / `writeGuard` / `conflict`. Replaced boundaries: `r2.ts` is an in-memory
 * bucket that honours `If-Match` / `If-None-Match` the way R2 does, the session gate answers one
 * fixed project, and the bake's atlas-ref repair (not on this path) is stubbed out.
 *
 * The contract:
 *  - the plan reads each clip's stored version when the import runs, under the id the save stores
 *    it at, so a clip a colleague saved after the page loaded is named as replaced;
 *  - every save carries a `baseEtag` (`null` for a free id, the ETag read otherwise), never `force`;
 *  - a clip created, saved or deleted by someone else between the confirm and the write is not
 *    written, is reported by name, and the rest of the file still imports;
 *  - the save endpoint refuses a save with no precondition (400) and a lost one (409 `conflict`).
 *
 * What it cannot prove: R2 itself, and the confirm dialog in a browser.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { error, isHttpError } from '@sveltejs/kit';
import type { FlipbookClip } from 'engine-flipbook';

interface Stored {
	text: string;
	etag: string;
}
interface Cond {
	ifMatch?: string;
	ifNoneMatch?: string;
}

const bucket = new Map<string, Stored>();

class ConflictError extends Error {
	constructor(readonly key: string) {
		super(`Conditional write failed for ${key}`);
		this.name = 'ConflictError';
	}
}
const etagOf = (text: string): string => `"${createHash('md5').update(text).digest('hex')}"`;

const server = (path: string): string => new URL(`../src/lib/server/${path}`, import.meta.url).href;
mock.module(server('r2.ts'), {
	namedExports: {
		ConflictError,
		precondition: (baseEtag: string | null | undefined): Cond | undefined => {
			if (baseEtag === undefined) return undefined;
			return baseEtag === null ? { ifNoneMatch: '*' } : { ifMatch: baseEtag };
		},
		jsonBaseEtag: (v: unknown) => (v === null ? null : typeof v === 'string' ? v : undefined),
		formBaseEtag: (v: unknown) => (typeof v !== 'string' ? undefined : v === '' ? null : v),
		getObjectText: async (key: string) => bucket.get(key)?.text ?? null,
		getObjectTextWithEtag: async (key: string) => bucket.get(key) ?? null,
		putObjectText: async (key: string, text: string, _type: string, cond?: Cond) => {
			const current = bucket.get(key);
			if (cond?.ifNoneMatch === '*' && current) throw new ConflictError(key);
			if (cond?.ifMatch !== undefined && current?.etag !== cond.ifMatch) {
				throw new ConflictError(key);
			}
			const etag = etagOf(text);
			bucket.set(key, { text, etag });
			return etag;
		},
		deleteObject: async (key: string) => void bucket.delete(key),
		deleteObjects: async (keys: string[]) => keys.forEach((key) => bucket.delete(key)),
		headObject: async () => null,
		copyObject: async () => false,
		listAllObjects: async () => [],
		listObjects: async (prefix: string) => ({
			keys: [...bucket.keys()].filter((key) => key.startsWith(prefix)),
		}),
	},
});

// The bake's atlas-ref repair (`loadFlipbookDoc`), which no save or read of one clip reaches.
mock.module(server('manifestBasename.ts'), {
	namedExports: { createAtlasRefResolver: () => null, needsAtlasRefRepair: () => false },
});

const SESSION = { clientKey: 'acme', projectKey: 'borut' };
mock.module(server('toolScope.ts'), {
	namedExports: {
		gate: async (locals: { user?: unknown }) => {
			if (!locals.user) throw error(401, 'Not authenticated');
			return { ...SESSION, prefixes: [] };
		},
	},
});

const clipRoute = await import('../src/routes/api/flipbook/clip/+server.ts');
const saveRoute = await import('../src/routes/api/flipbook/save/+server.ts');
const { clipDocKey } = await import('../src/lib/server/projectPaths.ts');
const { fetchClipWrites } = await import('../src/lib/flipbook/characterWrites.ts');
const { importSummary, planImport, replacedBy, runImport } =
	await import('../src/lib/flipbook/plistImport.ts');

type Handler = (event: never) => Promise<Response>;

/** Every save body the import sent, in order. */
const sent: Record<string, unknown>[] = [];
/** Runs just before the next save reaches its handler: a colleague's write landing in between. */
let beforeSave: (() => void) | null = null;

async function route(input: string, init?: RequestInit): Promise<Response> {
	const url = new URL(input, 'http://launcher.test');
	const isSave = url.pathname === '/api/flipbook/save';
	if (isSave) {
		sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
		const hook = beforeSave;
		beforeSave = null;
		hook?.();
	}
	const event = {
		request: new Request(url, init),
		url,
		locals: { user: { id: 'u', role: 'artist' } },
		cookies: { get: () => 'session-token' },
	};
	try {
		return await ((isSave ? saveRoute.POST : clipRoute.GET) as Handler)(event as never);
	} catch (e) {
		if (isHttpError(e)) return Response.json({ message: e.body.message }, { status: e.status });
		throw e;
	}
}

let failures = 0;
let passes = 0;
function ok(name: string, cond: boolean, detail?: unknown): void {
	if (cond) {
		passes++;
		console.log(`  ✓ ${name}`);
	} else {
		failures++;
		console.log(`  ✗ ${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
	}
}
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const clip = (id: string, frames: string[] = ['f1', 'f2'], name = id): FlipbookClip => ({
	id,
	name,
	assetKey: 'acme/borut/manifests/atlas_manifest_hero.json',
	frames,
	fps: 12,
	loop: true,
});
const keyOf = (id: string): string => clipDocKey(SESSION.clientKey, SESSION.projectKey, id);
/** A colleague's save, written straight to the bucket. */
function colleagueSaves(id: string, frames: string[]): void {
	const text = JSON.stringify(clip(id, frames, `theirs ${id}`));
	bucket.set(keyOf(id), { text, etag: etagOf(text) });
}
const storedFrames = (id: string): string[] | null => {
	const stored = bucket.get(keyOf(id));
	return stored ? (JSON.parse(stored.text) as FlipbookClip).frames : null;
};
function reset(): void {
	bucket.clear();
	sent.length = 0;
	beforeSave = null;
}
const writes = fetchClipWrites(route, SESSION.projectKey);
const outcomes = (results: { id: string; outcome: string }[]): string[] =>
	results.map((r) => `${r.id}:${r.outcome}`);

console.log('\n1. the plan is read from the store, not from a list');
{
	reset();
	colleagueSaves('walk', ['old']);
	// The page's list predates this one: the audit's case.
	colleagueSaves('bear_run', ['theirs']);
	const plan = await planImport([clip('walk'), clip('Bear Run'), clip('idle')], writes);
	ok(
		'a stored clip is planned against its ETag, a free id against null',
		same(
			plan.targets.map((t) => [t.clip.id, t.baseEtag]),
			[
				['walk', bucket.get(keyOf('walk'))!.etag],
				['bear_run', bucket.get(keyOf('bear_run'))!.etag],
				['idle', null],
			],
		),
		plan.targets,
	);
	ok(
		'the confirm names every stored clip, by the id the save stores it under',
		same(
			replacedBy(plan).map((c) => c.id),
			['walk', 'bear_run'],
		),
	);
	ok('planning writes nothing', sent.length === 0);

	const twice = await planImport([clip('idle', ['a']), clip('IDLE', ['b'])], writes);
	ok(
		'two animations of one id are one write, the later one',
		same(
			twice.targets.map((t) => [t.clip.id, t.clip.frames]),
			[['idle', ['b']]],
		),
		twice.targets,
	);
}

console.log('\n2. every save is conditional');
{
	reset();
	colleagueSaves('walk', ['old']);
	const plan = await planImport([clip('walk', ['n1']), clip('idle', ['n2'])], writes);
	const results = await runImport(plan.targets, writes);
	ok(
		'both land',
		same(outcomes(results), ['walk:replaced', 'idle:created']) &&
			same(storedFrames('walk'), ['n1']) &&
			same(storedFrames('idle'), ['n2']),
		results,
	);
	ok(
		'each body carries baseEtag and none carries force',
		sent.length === 2 && sent.every((b) => 'baseEtag' in b && !('force' in b)),
		sent,
	);
	ok(
		'null for the new id, a string for the stored one',
		typeof sent[0].baseEtag === 'string' && sent[1].baseEtag === null,
	);
	ok(
		'each names the project',
		sent.every((b) => b.projectKey === SESSION.projectKey),
	);
}

console.log('\n3. a colleague writes between the confirm and the import');
{
	reset();
	colleagueSaves('walk', ['old']);
	colleagueSaves('jump', ['old']);
	const plan = await planImport(
		[clip('walk', ['mine']), clip('idle', ['mine']), clip('jump', ['mine']), clip('run', ['mine'])],
		writes,
	);
	colleagueSaves('walk', ['theirs']);
	colleagueSaves('idle', ['theirs']);
	bucket.delete(keyOf('jump'));
	const results = await runImport(plan.targets, writes);
	ok(
		'an edited clip is `changed`, a created one `taken`, a deleted one `changed`',
		same(outcomes(results), ['walk:changed', 'idle:taken', 'jump:changed', 'run:created']),
		results,
	);
	ok(
		'their clips are as they left them',
		same(storedFrames('walk'), ['theirs']) &&
			same(storedFrames('idle'), ['theirs']) &&
			storedFrames('jump') === null,
	);
	ok('the rest of the file still imports', same(storedFrames('run'), ['mine']));
	const summary = importSummary(results);
	ok('the note counts what landed', summary.note === 'Imported 1 of 4 animation(s).', summary);
	ok(
		'the error names each clip that did not, by reason',
		summary.error ===
			'Not imported — created by someone else just now: idle; changed by someone else just ' +
				'now: walk, jump. Import again to see what it replaces.',
		summary,
	);
}

console.log('\n4. a write landing during the run itself');
{
	reset();
	const plan = await planImport([clip('walk', ['mine'])], writes);
	beforeSave = () => colleagueSaves('walk', ['theirs']);
	const results = await runImport(plan.targets, writes);
	ok(
		'is not replaced',
		same(outcomes(results), ['walk:taken']) && same(storedFrames('walk'), ['theirs']),
		results,
	);
}

console.log('\n5. a clip whose stored version cannot be established is not written');
{
	reset();
	colleagueSaves('walk', ['theirs']);
	const elsewhere = fetchClipWrites(route, 'another-project');
	const plan = await planImport([clip('walk', ['mine'])], elsewhere);
	ok(
		'a tab in another project plans nothing',
		plan.targets.length === 0 && same(outcomes(plan.skipped), ['walk:failed']),
		plan,
	);
	const forced = await runImport([{ clip: clip('walk', ['mine']), baseEtag: null }], elsewhere);
	ok(
		'and a save from it is refused, not counted as a lost race',
		same(outcomes(forced), ['walk:failed']) && same(storedFrames('walk'), ['theirs']),
		forced,
	);
	const summary = importSummary(plan.skipped);
	ok(
		'reported with the reason',
		summary.note === 'Imported 0 of 1 animation(s).' &&
			summary.error.startsWith('Could not be saved: walk ('),
		summary,
	);
	ok(
		'a clean import has no error line',
		importSummary([{ id: 'a', name: 'a', frames: 1, outcome: 'created' }]).error === '',
	);
}

console.log('\n6. the save endpoint holds the precondition');
{
	reset();
	colleagueSaves('walk', ['theirs']);
	const post = async (body: Record<string, unknown>): Promise<Response> =>
		route('/api/flipbook/save', { method: 'POST', body: JSON.stringify(body) });
	const none = await post({ clip: clip('walk', ['mine']), projectKey: SESSION.projectKey });
	ok('no baseEtag and no force is a 400', none.status === 400, none.status);
	const create = await post({ clip: clip('walk', ['mine']), baseEtag: null });
	const createBody = (await create.json()) as { error?: string };
	ok(
		'baseEtag null over a stored clip is a 409 `conflict`',
		create.status === 409 && createBody.error === 'conflict',
		createBody,
	);
	const stale = await post({ clip: clip('walk', ['mine']), baseEtag: '"stale"' });
	ok('a stale baseEtag is a 409', stale.status === 409, stale.status);
	ok('none of the three wrote', same(storedFrames('walk'), ['theirs']));
	const current = await post({
		clip: clip('walk', ['mine']),
		baseEtag: bucket.get(keyOf('walk'))!.etag,
	});
	ok(
		'the current ETag writes',
		current.status === 200 && same(storedFrames('walk'), ['mine']),
		current.status,
	);
}

console.log('\n7. the page imports through the plan');
{
	const page = readFileSync(
		new URL('../src/routes/(app)/flipbook/+page.svelte', import.meta.url),
		'utf8',
	);
	const start = page.indexOf('async function importAnimationPlist');
	const body = page.slice(start, page.indexOf('// --- source sheets + regions', start));
	ok('the import function was found', start !== -1 && body.length > 0);
	ok('it never sends force', !/\bforce\b/.test(body));
	ok('it plans from the store', /\bplanImport\(incoming, writes\)/.test(body));
	ok('it confirms from the plan', /\breplacedBy\(plan\)/.test(body));
	ok('it writes the plan', /\brunImport\(plan\.targets, writes\)/.test(body));
	ok('it does not post saves itself', !body.includes('/api/flipbook/save'));
}

console.log(`\n${failures === 0 ? '✅' : '❌'} ${passes} passed, ${failures} failed`);
if (failures) process.exit(1);
