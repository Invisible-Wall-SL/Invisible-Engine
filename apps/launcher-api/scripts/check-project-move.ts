/**
 * Contract check for a project's client change (`projectMove.ts`) and the purge of a project whose
 * client was changed before one moved the files (`projectPurge.ts`):
 *   pnpm --filter launcher-api check:project-move
 *
 * 2026-12-29: Pack Lab was created with no client, then given one in Admin. Only the column changed,
 * so every tool read an empty folder, and the purge refused because the files were at `unassigned/`.
 *
 * Runs the REAL move, purge, folder rule and re-base over an in-memory R2 that honours ETags and
 * preconditions. The database is a stand-in holding the `projects` rows; with
 * `PROJECT_MOVE_DATABASE_URL` naming a migrated, EMPTY Postgres the real one is used instead, which
 * is what proves the SQL that repoints the readings:
 *   PROJECT_MOVE_DATABASE_URL=postgres://… pnpm --filter launcher-api check:project-move
 */
import { mock } from 'node:test';
import { getTableName } from 'drizzle-orm';
import { argsOf, recordingDb, renderSql } from './lib/recordingDb.ts';

const DATABASE_URL = process.env.PROJECT_MOVE_DATABASE_URL ?? '';
if (DATABASE_URL) process.env.DATABASE_URL = DATABASE_URL;

// ── R2 ──────────────────────────────────────────────────────────────────────
type Obj = { body: string; etag: string };
const R2 = new Map<string, Obj>();
let seq = 0;
const put = (key: string, body: string) => {
	const etag = `e${++seq}`;
	R2.set(key, { body, etag });
	return `"${etag}"`;
};
class ConflictError extends Error {}
/** Runs before each write of the copy; a check uses it to save, or fail, in the middle of a move. */
let onWrite: (key: string) => void = () => undefined;
const keysUnder = (prefix: string) => [...R2.keys()].filter((k) => k.startsWith(prefix)).sort();
const read = async (key: string) => {
	const o = R2.get(key);
	return o ? { text: o.body, etag: `"${o.etag}"` } : null;
};
const src = (rel: string) => new URL(`../src/${rel}`, import.meta.url).href;
mock.module(src('lib/server/r2.ts'), {
	namedExports: {
		ConflictError,
		getObjectText: async (key: string) => R2.get(key)?.body ?? null,
		getObjectTextWithEtag: read,
		putObjectText: async (key: string, text: string, _type?: string, c?: { ifMatch?: string }) => {
			onWrite(key);
			if (c?.ifMatch && c.ifMatch !== `"${R2.get(key)?.etag}"`) throw new ConflictError(key);
			return put(key, text);
		},
		copyObject: async (from: string, to: string, _type?: string, etag?: string) => {
			onWrite(to);
			const o = R2.get(from);
			if (!o || (etag && etag !== `"${o.etag}"`)) return false;
			R2.set(to, { ...o });
			return true;
		},
		deleteObject: async (key: string) => void R2.delete(key),
		deleteObjects: async (keys: string[]) => keys.forEach((k) => R2.delete(k)),
		listAllKeys: async (prefix: string) => keysUnder(prefix),
		listAllObjects: async (prefix: string) =>
			keysUnder(prefix).map((key) => {
				const { body, etag } = R2.get(key)!;
				return { key, size: body.length, lastModified: 0, etag };
			}),
		listObjects: async (prefix: string) => {
			const rest = keysUnder(prefix).map((k) => k.slice(prefix.length));
			return {
				keys: rest.filter((r) => !r.includes('/')).map((r) => prefix + r),
				prefixes: [
					...new Set(
						rest.filter((r) => r.includes('/')).map((r) => `${prefix}${r.split('/')[0]}/`),
					),
				],
			};
		},
	},
});
mock.module(src('lib/server/runtimeBundle.ts'), {
	namedExports: { buildRuntimeBundle: async () => ({}) },
});

// ── The database: a stand-in, or a Postgres ─────────────────────────────────
const PROJECTS = new Map<string, string | null>();
let leases: { toolId: string; docKey: string; holderSessionId: string; holderName: string }[] = [];
/** Runs once the client change has committed. */
let onCommit: () => void = () => undefined;
const repointed: string[] = [];
const { db } = recordingDb((call) => {
	const where = argsOf(call, 'where');
	const params = where ? renderSql(where[0]).params : [];
	const named = [...PROJECTS].filter(([key]) => params.includes(key));
	if (call.op === 'update') {
		const set = argsOf(call, 'set')![0] as { clientKey: string | null };
		if (call.table === 'projects') for (const [key] of named) PROJECTS.set(key, set.clientKey);
		else repointed.push(call.table);
		return [];
	}
	if (call.table === 'doc_leases') return leases;
	if (call.table === 'clients') return [{ key: 'borut' }, { key: 'acme' }];
	if (call.table !== 'projects') throw new Error(`fixture: unexpected read of ${call.table}`);
	const text = where ? renderSql(where[0]).sql : '';
	const row = ([key, clientKey]: [string, string | null]) => ({ key, clientKey });
	if (text.includes('regexp_replace')) {
		const [slug, , client] = params as string[];
		return [...PROJECTS]
			.filter(([k, c]) => k.replace(/-/g, '_') === slug && (c ?? 'unassigned') === client)
			.map(row);
	}
	if (!text.includes('<>')) return named.map(row);
	const others = [...PROJECTS].filter(([key]) => key !== params[0]);
	return (
		params.length > 1 ? others.filter(([, c]) => (c ?? 'unassigned') === params.at(-1)) : others
	).map(row);
});
type Fn = (tx: unknown) => Promise<unknown>;
const standIn = {
	...db,
	execute: async () => [],
	transaction: async (fn: Fn) => {
		const before = new Map(PROJECTS);
		try {
			const out = await fn({ ...db, execute: async () => [] });
			onCommit();
			return out;
		} catch (e) {
			PROJECTS.clear();
			for (const [k, c] of before) PROJECTS.set(k, c);
			throw e;
		}
	},
};
if (!DATABASE_URL) {
	mock.module(src('lib/server/db/index.ts'), {
		namedExports: { getDb: () => standIn, schema: {} },
	});
}
const pg = DATABASE_URL
	? (await import('postgres')).default(DATABASE_URL, { max: 1, onnotice: () => undefined })
	: null;

const { ProjectMoveError, moveProjectToClient, projectMoveMessage } =
	await import('../src/lib/server/projectMove.ts');
const { PurgeUnsafeError, purgeFootprint, purgeProjectR2 } =
	await import('../src/lib/server/projectPurge.ts');
const { perfReports } = await import('../src/lib/server/db/schema.ts');

let checks = 0;
let failures = 0;
function check(label: string, actual: unknown, expected: unknown): void {
	checks++;
	const [a, e] = [JSON.stringify(actual), JSON.stringify(expected)];
	if (a === e) return;
	failures++;
	console.error(`FAIL  ${label}\n        expected ${e}\n        got      ${a}`);
}

const OLD = 'unassigned/pack_lab/';
const NEW = 'borut/pack_lab/';
const PARTS = 'editor/pack_lab/components/packcard.json';
const scenes = (root: string) =>
	JSON.stringify({ projectKey: 'pack-lab', assetKey: `${root}manifests/pack_ui.json::sun` });
/** Pack Lab as Game Maker creates it with no client, beside another project of that folder. */
async function reset(): Promise<void> {
	R2.clear();
	onWrite = () => undefined;
	onCommit = () => undefined;
	leases = [];
	repointed.length = 0;
	put(`${OLD}editor/scenes.json`, scenes(OLD));
	put(`${OLD}editor/backups/scenes-1.json`, scenes(OLD));
	put(`${OLD}atlas/pack_ui.png`, 'PNG');
	put(`${OLD}deploy/ui/ui.png`, 'DEPLOYED');
	put(`${OLD}published/pointer.json`, '{"live":"v1"}');
	put(PARTS, scenes(OLD));
	put('unassigned/other/editor/scenes.json', '{}');
	PROJECTS.clear();
	PROJECTS.set('pack-lab', null).set('other', null);
	if (pg) {
		await pg`delete from projects`;
		await pg`insert into clients (key, name) values ('borut', 'Borut'), ('acme', 'Acme') on conflict do nothing`;
		await pg`insert into projects (key, name) values ('pack-lab', 'Pack Lab'), ('other', 'Other')`;
	}
}
const clientNow = async () =>
	pg
		? (await pg`select client_key from projects where key = 'pack-lab'`)[0].client_key
		: PROJECTS.get('pack-lab');
const move = async (client: string | null) => {
	try {
		return await moveProjectToClient('pack-lab', client);
	} catch (e) {
		return e instanceof ProjectMoveError ? `refused: ${e.message}` : `threw: ${e}`;
	}
};
const snapshot = () => JSON.stringify([...R2].map(([k, o]) => [k, o.body]).sort());

console.log(`move (${pg ? 'Postgres' : 'stand-in database'})`);
await reset();
if (pg) {
	await pg`insert into perf_reports (id, project_key, client_key, r2_key, bytes, source, perf_version)
		values ('r1', 'pack-lab', 'unassigned', ${`${OLD}perf/reports/r1.json`}, 1, 'lab', 1)`.catch(
		(e) => {
			throw new Error(`fixture: a perf_reports row needs more columns: ${e.message}`);
		},
	);
}
const art = R2.get(`${OLD}atlas/pack_ui.png`)!.etag;
const result = await move('borut');
check('every file moves, and the answer counts them', result, { moved: 5, warning: null });
check('…to the new client', await clientNow(), 'borut');
check('…leaving nothing behind', keysUnder(OLD), []);
check(
	'…published version and History included, no marker left',
	keysUnder(NEW),
	[
		'atlas/pack_ui.png',
		'deploy/ui/ui.png',
		'editor/backups/scenes-1.json',
		'editor/scenes.json',
		'published/pointer.json',
	].map((k) => NEW + k),
);
check(
	'its docs name their art in the new folder',
	R2.get(`${NEW}editor/scenes.json`)?.body,
	scenes(NEW),
);
check('…its components too, where they are', R2.get(PARTS)?.body, scenes(NEW));
check('art is copied byte for byte', R2.get(`${NEW}atlas/pack_ui.png`)?.etag, art);
check('another project is untouched', keysUnder('unassigned/').length, 1);
check(
	'the words Admin shows',
	projectMoveMessage('pack-lab', { moved: 5, warning: null }),
	'Moved pack-lab and its 5 files.',
);
if (pg) {
	const [row] = await pg`select client_key, r2_key from perf_reports where id = 'r1'`;
	check(
		'a reading is found at its new key',
		{ ...row },
		{
			client_key: 'borut',
			r2_key: `${NEW}perf/reports/r1.json`,
		},
	);
} else {
	check('the rows that carry the client follow', repointed.sort(), [
		'director_runs',
		'info_shot_jobs',
		'perf_builds',
		getTableName(perfReports),
	]);
}
check(
	'back to no client brings them all back',
	[await move(null), keysUnder(OLD).length],
	[{ moved: 5, warning: null }, 5],
);

console.log('writes during the move');
await reset();
onWrite = (key) => {
	if (!key.startsWith(NEW) || key.endsWith('.moving.json')) return;
	onWrite = () => undefined;
	put(`${OLD}atlas/pack_ui.png`, 'NEWER');
	put(`${OLD}atlas/added.png`, 'ADDED');
	R2.delete(`${OLD}published/pointer.json`);
};
await move('borut');
check(
	'a save, a new file and a delete that land during the copy travel',
	[
		R2.get(`${NEW}atlas/pack_ui.png`)?.body,
		R2.get(`${NEW}atlas/added.png`)?.body,
		R2.has(`${NEW}published/pointer.json`),
		keysUnder(OLD),
	],
	['NEWER', 'ADDED', false, []],
);
if (!pg) {
	await reset();
	onCommit = () => void put(`${OLD}atlas/pack_ui.png`, 'LATE');
	const late = await move('borut');
	check(
		'one that lands after the client changed is kept and reported, never deleted',
		[late, R2.get(`${OLD}atlas/pack_ui.png`)?.body],
		[{ moved: 5, warning: `1 file written while it moved stayed at ${OLD}.` }, 'LATE'],
	);
}

console.log('failures');
await reset();
let before = snapshot();
onWrite = (key) => {
	if (key === `${NEW}deploy/ui/ui.png`) throw new Error('R2 is down');
};
check('a copy that fails says so', await move('borut'), 'threw: Error: R2 is down');
check(
	'…and leaves the project as it was',
	[await clientNow(), snapshot() === before],
	[null, true],
);

await reset();
put(`${NEW}.moving.json`, '{}');
put(`${NEW}atlas/half.png`, 'HALF');
check('the leftovers of a move cut short do not block the next', await move('borut'), {
	moved: 5,
	warning: null,
});
check('…and do not join the project', R2.has(`${NEW}atlas/half.png`), false);

await reset();
onWrite = (key) => {
	if (key === PARTS) throw new Error('R2 is down');
};
check(
	'a component that cannot be re-based keeps the old files it still names',
	[((await move('borut')) as { warning: string }).warning.includes(OLD), keysUnder(OLD).length],
	[true, 5],
);

console.log('refusals');
const refusal = async (label: string, words: string) => {
	before = snapshot();
	const got = String(await move('borut'));
	check(
		label,
		[got.startsWith('refused') && got.includes(words), await clientNow(), snapshot() === before],
		[true, null, true],
	);
};
await reset();
put(`${NEW}board/board.json`, '{}');
await refusal('files already in the target folder: nothing is mixed or overwritten', NEW);
await reset();
put('unassigned/other/editor/scenes.json', scenes(OLD));
await refusal('another project draws its files: named', 'other uses files');
await reset();
put('_shared/editor-components/badge.json', scenes(OLD));
await refusal('a shared component draws its files: named', '_shared/editor-components/badge.json');
if (!pg) {
	await reset();
	leases = [{ toolId: 'symbols', docKey: 'x', holderSessionId: 's', holderName: 'Ana' }];
	await refusal('open in a launcher tool: who and where', 'Ana in Invisible Symbols');
}
const atlasLease = `${OLD}_leases/atlasMaker/doc.json`;
const lease = (expiresAt: number, toolId = 'atlasMaker') =>
	JSON.stringify({ toolId, holderName: 'Bo', expiresAt });
await reset();
put(atlasLease, lease(Date.now() + 30_000));
await refusal('open in Atlas Maker, whose lease is in R2', 'Bo in Invisible Atlas Maker');
await reset();
put(atlasLease, lease(Date.now() + 30_000, 'sheetMaker'));
await refusal('…and in Sheet Maker', 'Bo in Invisible Sheet Maker');
await reset();
put(`${OLD}_jobs/still/j1/render.json`, '{"status":"running"}');
await refusal('a render still running', 'a render in Invisible Atlas Maker');
await reset();
put(atlasLease, lease(Date.now() - 1));
check(
	'an expired lease neither refuses nor travels',
	[await move('borut'), keysUnder(OLD), R2.has(atlasLease.replace(OLD, NEW))],
	[{ moved: 5, warning: null }, [], false],
);

console.log('purge of a project split by an older client change');
await reset();
PROJECTS.set('pack-lab', 'borut');
if (pg) await pg`update projects set client_key = 'borut' where key = 'pack-lab'`;
put(`${NEW}board/board.json`, '{}');
const footprint = await purgeFootprint('pack-lab');
check(
	'the dialog names and counts both folders, and nothing blocks',
	[footprint.roots, footprint.objects, footprint.strayPrefixes, footprint.collidesWith],
	[[NEW, 'editor/pack_lab/', OLD], 7, [], []],
);
put('acme/pack_lab/director/mockups/m.json', '{}');
check(
	'a folder of nothing but Director mockups may be a key not created yet: it blocks',
	(await purgeFootprint('pack-lab')).strayPrefixes,
	['acme/pack_lab/'],
);
R2.delete('acme/pack_lab/director/mockups/m.json');
put('test_server/pack_lab/index.html', 'x');
const refused = await purgeProjectR2('pack-lab').catch((e) => e);
check(
	"a folder that is no client's still refuses, and nothing is deleted",
	[refused instanceof PurgeUnsafeError, keysUnder(OLD).length, keysUnder(NEW).length],
	[true, 5, 1],
);
R2.delete('test_server/pack_lab/index.html');
await purgeProjectR2('pack-lab');
check(
	'the purge takes both, and only this project',
	[...R2.keys()],
	['unassigned/other/editor/scenes.json'],
);

await pg?.end();
console.log();
if (failures) {
	console.error(`${failures} of ${checks} project-move checks FAILED`);
	process.exit(1);
}
console.log(`all ${checks} project-move checks pass`);
process.exit(0);
