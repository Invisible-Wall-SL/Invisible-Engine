/**
 * The three deletes that had no precondition and no backup (permissions and multi-user audit
 * 2026-12-18, C2): an editor component, a Flipbook clip, a cinematic. A stale list plus a confirm
 * removed a colleague's newer save, and nothing was kept:
 *   pnpm --filter launcher-api check:delete-guards
 *
 * Runs the REAL handlers of `api/flipbook/delete`, `api/cinematics/delete` and
 * `api/editor/component` (DELETE, and POST to seed real versions), with the real storage modules,
 * `docBackups.ts`, `writeGuard.ts`, `scopeGuard.ts` and `cinematicAccess.ts`. Replaced boundaries:
 * `r2.ts` is an in-memory bucket that honours `If-Match` / `If-None-Match` and gives a body's MD5
 * as its ETag, as R2 does; the session gate is a fixed caller in project `route` holding the tools
 * the test picks; `requireOptionalProjectKey` refuses the one project this caller cannot access
 * (the real access rule is `check-project-scope.ts`).
 *
 * The contract, for each delete: without the version the caller last saw (or `force`) it is a 400;
 * for another project it is refused; with a version someone has saved over it is a 409 `conflict`;
 * and every refusal leaves the bucket exactly as it was. With the current version it deletes and
 * the deleted bytes are in the doc's backup folder. A component's version snapshots move beside
 * its backup, so the id can be created again. The last block holds the three clients to sending
 * the project and the version.
 *
 * What it cannot prove: R2 itself, and the browser (the "Delete anyway?" prompt).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { error, isHttpError } from '@sveltejs/kit';

interface Stored {
	text: string;
	etag: string;
}
interface Cond {
	ifMatch?: string;
	ifNoneMatch?: string;
}

const bucket = new Map<string, Stored>();
/** Runs after the next read of a doc with its ETag: a save landing between a check and the delete. */
let afterGet: (() => void) | null = null;
/** When set, the next key listing throws it. */
let listFailure: Error | null = null;

class ConflictError extends Error {
	constructor(readonly key: string) {
		super(`Conditional write failed for ${key}`);
		this.name = 'ConflictError';
	}
}
const etagOf = (text: string): string => `"${createHash('md5').update(text).digest('hex')}"`;
const put = (key: string, text: string): string => {
	const etag = etagOf(text);
	bucket.set(key, { text, etag });
	return etag;
};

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
		putObjectText: async (key: string, text: string, _type: string, cond?: Cond) => {
			const current = bucket.get(key);
			if (cond?.ifNoneMatch === '*' && current) throw new ConflictError(key);
			if (cond?.ifMatch !== undefined && current?.etag !== cond.ifMatch) {
				throw new ConflictError(key);
			}
			return put(key, text);
		},
		getObjectText: async (key: string) => bucket.get(key)?.text ?? null,
		getObjectTextWithEtag: async (key: string) => {
			const found = bucket.get(key);
			const out = found ? { ...found } : null;
			const late = afterGet;
			afterGet = null;
			late?.();
			return out;
		},
		headObject: async (key: string) => {
			const o = bucket.get(key);
			return o ? { etag: o.etag, size: o.text.length, lastModified: 0 } : null;
		},
		copyObject: async (src: string, dest: string) => {
			const o = bucket.get(src);
			if (!o) return false;
			bucket.set(dest, { ...o });
			return true;
		},
		deleteObject: async (key: string) => void bucket.delete(key),
		deleteObjects: async (keys: string[]) => keys.forEach((k) => bucket.delete(k)),
		listAllObjects: async (prefix: string) =>
			[...bucket]
				.filter(([key]) => key.startsWith(prefix))
				.map(([key, o]) => ({ key, size: o.text.length, lastModified: 0 })),
		listAllKeys: async (prefix: string) => {
			const e = listFailure;
			listFailure = null;
			if (e) throw e;
			return [...bucket.keys()].filter((key) => key.startsWith(prefix));
		},
		listObjects: async () => ({ keys: [], prefixes: [] }),
		objectExists: async (key: string) => bucket.has(key),
	},
});

const SESSION = { clientKey: 'r', projectKey: 'route' };
/** The project `requireOptionalProjectKey` refuses this caller. */
const FOREIGN = 'theirs';
/** The tools the current caller holds. */
let entitled = new Set<string>();
mock.module(server('toolScope.ts'), {
	namedExports: {
		gate: async (locals: { user?: unknown }, _cookies: unknown, opts: { tool: string }) => {
			if (!locals.user) throw error(401, 'Not authenticated');
			if (!entitled.has(opts.tool)) throw error(403, 'forbidden');
			return { ...SESSION, prefixes: [] };
		},
		requireOptionalProjectKey: async (_user: unknown, project: string | null | undefined) => {
			if (project === FOREIGN) throw error(403, 'You do not have access to that project.');
			return project?.trim() || undefined;
		},
	},
});
mock.module(server('rig.ts'), { namedExports: { loadSharedSkeletonIndex: async () => [] } });
mock.module(server('projects.ts'), {
	namedExports: { DEFAULT_PROJECT_KEY: 'cloud', projectClientKey: async () => SESSION.clientKey },
});
mock.module(server('roleToolAccess.ts'), { namedExports: { getRoleOverrides: async () => ({}) } });
mock.module(server('userToolAccess.ts'), { namedExports: { getToolOverrides: async () => ({}) } });

const { clipDocKey, editorComponentKey, projectComponentKey, projectComponentVersionKey } =
	await import('../src/lib/server/projectPaths.ts');
const { cinematicKey } = await import('../src/lib/server/cinematicStorage.ts');
const { listComponentVersions } = await import('../src/lib/server/componentStorage.ts');
const { BUILTIN_LIBRARY_COMPONENTS } = await import('engine-layout');
const flipbookDelete = await import('../src/routes/api/flipbook/delete/+server.ts');
const cinematicDelete = await import('../src/routes/api/cinematics/delete/+server.ts');
const componentRoute = await import('../src/routes/api/editor/component/+server.ts');

type Handler = (event: never) => Promise<Response>;
interface Answer {
	status: number;
	error?: unknown;
}
/** Run a real handler as an admin; a thrown `error()` reads as its response. */
async function call(
	handler: Handler,
	method: string,
	path: string,
	body?: unknown,
): Promise<Answer> {
	const url = new URL(`http://launcher.test${path}`);
	const init = body === undefined ? { method } : { method, body: JSON.stringify(body) };
	const event = {
		request: new Request(url, init),
		url,
		locals: { user: { id: 'u', role: 'admin' } },
		cookies: { get: () => 'session-token' },
	};
	try {
		const res = await handler(event as never);
		const out = (await res.json()) as { error?: unknown };
		return { status: res.status, error: out.error };
	} catch (e) {
		if (isHttpError(e)) return { status: e.status };
		throw e;
	}
}

let checks = 0;
let failures = 0;
function check(label: string, actual: unknown, expected: unknown): void {
	checks++;
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) return;
	failures++;
	console.error(`FAIL  ${label}\n        expected ${e}\n        got      ${a}`);
}
const snapshot = (): string => JSON.stringify([...bucket].sort(([a], [b]) => a.localeCompare(b)));
const keysUnder = (prefix: string): string[] =>
	[...bucket.keys()].filter((k) => k.startsWith(prefix)).sort();
/** A backup's file name: `<stem>-<UTC stamp>-<8 hex of the deleted ETag>.json`. */
const backupName = (stem: string): RegExp =>
	new RegExp(`^${stem}-\\d{8}T\\d{9}Z-[0-9a-f]{8}\\.json$`);

// ── The two session-scoped deletes: a Flipbook clip and a cinematic ───────────
interface SessionDelete {
	name: string;
	handler: Handler;
	path: string;
	tool: string;
	id: string;
	docKey: string;
	backups: string;
	stem: string;
}
const SESSION_DELETES: SessionDelete[] = [
	{
		name: 'flipbook clip',
		handler: flipbookDelete.POST as Handler,
		path: '/api/flipbook/delete',
		tool: 'flipbook',
		id: 'spin',
		docKey: clipDocKey(SESSION.clientKey, SESSION.projectKey, 'spin'),
		backups: 'r/route/clip-backups/spin/',
		stem: 'clip',
	},
	{
		name: 'cinematic',
		handler: cinematicDelete.POST as Handler,
		path: '/api/cinematics/delete',
		tool: 'rigger',
		id: 'intro',
		docKey: cinematicKey(SESSION.clientKey, SESSION.projectKey, 'intro'),
		backups: 'r/route/cinematic-backups/intro/',
		stem: 'cinematic',
	},
];
const cinematicDoc = (id: string, name: string, host?: unknown): string =>
	JSON.stringify({
		schemaVersion: 1,
		id,
		name,
		duration: 2,
		fps: 30,
		stage: { sceneId: null, cast: [] },
		...(host ? { host } : {}),
		tracks: [],
		markers: [],
	});

for (const d of SESSION_DELETES) {
	bucket.clear();
	entitled = new Set([d.tool]);
	const del = (body: Record<string, unknown>): Promise<Answer> =>
		call(d.handler, 'POST', d.path, { id: d.id, ...body });
	const mine = { projectKey: SESSION.projectKey };
	const opened = put(d.docKey, cinematicDoc(d.id, 'as I opened it'));
	let before = snapshot();

	check(`${d.name}: no version and no force is a 400`, (await del(mine)).status, 400);
	check(
		`${d.name}: baseEtag null (nothing to delete) is a 400`,
		(await del({ ...mine, baseEtag: null })).status,
		400,
	);
	check(`${d.name}: no projectKey is refused`, await del({ baseEtag: opened }), {
		status: 400,
		error: 'project-required',
	});
	check(
		`${d.name}: another project's tab is refused, force included`,
		[
			await del({ projectKey: 'other', baseEtag: opened }),
			await del({ projectKey: 'other', force: true }),
		],
		[
			{ status: 409, error: 'scope-mismatch' },
			{ status: 409, error: 'scope-mismatch' },
		],
	);
	entitled = new Set();
	check(
		`${d.name}: without the tool it is a 403`,
		(await del({ ...mine, force: true })).status,
		403,
	);
	entitled = new Set([d.tool]);
	check(`${d.name}: every refusal left the bucket alone`, snapshot() === before, true);

	const theirs = cinematicDoc(d.id, 'a colleague saved this ten minutes ago');
	const current = put(d.docKey, theirs);
	before = snapshot();
	check(`${d.name}: a stale version is a 409 conflict`, await del({ ...mine, baseEtag: opened }), {
		status: 409,
		error: 'conflict',
	});
	check(`${d.name}: the stale delete deleted and wrote nothing`, snapshot() === before, true);

	afterGet = () => put(d.docKey, cinematicDoc(d.id, 'saved while the delete ran'));
	check(
		`${d.name}: a save landing mid-delete is a 409 conflict`,
		await del({ ...mine, baseEtag: current }),
		{ status: 409, error: 'conflict' },
	);
	check(
		`${d.name}: and that save is still the stored doc`,
		bucket.get(d.docKey)?.text,
		cinematicDoc(d.id, 'saved while the delete ran'),
	);
	for (const key of keysUnder(d.backups)) bucket.delete(key);

	const latest = put(d.docKey, theirs);
	check(
		`${d.name}: the current version deletes`,
		[(await del({ ...mine, baseEtag: latest })).status, bucket.has(d.docKey)],
		[200, false],
	);
	const kept = keysUnder(d.backups);
	check(
		`${d.name}: one backup, named for the stem`,
		[kept.length, backupName(d.stem).test(kept[0]?.slice(d.backups.length) ?? '')],
		[1, true],
	);
	check(`${d.name}: the backup is the deleted version`, bucket.get(kept[0] ?? '')?.text, theirs);
	check(
		`${d.name}: deleting what is already gone is a no-op`,
		[(await del({ ...mine, baseEtag: latest })).status, keysUnder(d.backups).length],
		[200, 1],
	);

	put(d.docKey, cinematicDoc(d.id, 'made again'));
	check(
		`${d.name}: force deletes whatever is stored, with a backup`,
		[
			(await del({ ...mine, force: true })).status,
			bucket.has(d.docKey),
			keysUnder(d.backups).length,
		],
		[200, false, 2],
	);
}

// ── A Scene Editor-only caller deletes only the version its host check read ───
{
	bucket.clear();
	entitled = new Set(['editor']);
	const key = cinematicKey(SESSION.clientKey, SESSION.projectKey, 'intro');
	const del = (body: Record<string, unknown>): Promise<Answer> =>
		call(cinematicDelete.POST as Handler, 'POST', '/api/cinematics/delete', {
			id: 'intro',
			projectKey: SESSION.projectKey,
			...body,
		});
	const screen = { kind: 'screen', sceneId: 'base' };
	const rigEtag = put(key, cinematicDoc('intro', 'a Rigger cinematic'));
	let before = snapshot();
	check(
		'hosted: a Rigger cinematic is not deletable, by version or by force',
		[(await del({ baseEtag: rigEtag })).status, (await del({ force: true })).status],
		[403, 403],
	);
	check('hosted: it is still there', snapshot() === before, true);

	const opened = put(key, cinematicDoc('intro', 'a screen timeline', screen));
	put(key, cinematicDoc('intro', 'saved since', screen));
	before = snapshot();
	check('hosted: a stale version is a 409 conflict', await del({ baseEtag: opened }), {
		status: 409,
		error: 'conflict',
	});
	check('hosted: the stale delete deleted and wrote nothing', snapshot() === before, true);

	afterGet = () => put(key, cinematicDoc('intro', 'a Rigger cinematic under the same id'));
	check(
		'hosted: a forced delete does not take a doc written after its host check',
		[await del({ force: true }), bucket.get(key)?.text],
		[
			{ status: 409, error: 'conflict' },
			cinematicDoc('intro', 'a Rigger cinematic under the same id'),
		],
	);

	bucket.clear();
	const mine = put(key, cinematicDoc('intro', 'a screen timeline', screen));
	check(
		'hosted: its own current version deletes, with a backup',
		[
			(await del({ baseEtag: mine })).status,
			bucket.has(key),
			keysUnder('r/route/cinematic-backups/intro/').length,
		],
		[200, false, 1],
	);
}

// ── An editor component: the latest pointer and its version snapshots ─────────
{
	bucket.clear();
	const PROJECT = SESSION.projectKey;
	const del = (query: Record<string, string>): Promise<Answer> =>
		call(
			componentRoute.DELETE as Handler,
			'DELETE',
			`/api/editor/component?${new URLSearchParams(query).toString()}`,
		);
	/** Save through the real route, so the pointer and its snapshot are what a save writes. */
	async function save(def: Record<string, unknown>, baseEtag: string | null): Promise<string> {
		const url = new URL('http://launcher.test/api/editor/component');
		const request = new Request(url, {
			method: 'POST',
			body: JSON.stringify({ ...def, project: PROJECT, baseEtag }),
		});
		const event = { request, url, locals: { user: { id: 'u', role: 'admin' } } };
		const res = await componentRoute.POST(event as never);
		const out = (await res.json()) as { etag?: string };
		if (res.status !== 200 || !out.etag) throw new Error(`seed save answered ${res.status}`);
		return out.etag;
	}
	const base = structuredClone(BUILTIN_LIBRARY_COMPONENTS[0]) as unknown as Record<string, unknown>;
	const probe = (name: string, category: string): Record<string, unknown> => ({
		...base,
		id: 'probe',
		name,
		scope: 'project',
		version: 1,
		category,
	});
	const pointer = projectComponentKey(PROJECT, 'probe');
	const v = (n: number): string => projectComponentVersionKey(PROJECT, 'probe', n);
	const BACKUPS = 'editor/route/component-backups/probe/';
	const mine = { id: 'probe', scope: 'project', project: PROJECT };

	const foreignKey = projectComponentKey(FOREIGN, 'probe');
	/** Two saved versions (the second is the colleague's), a neighbour whose id starts the same
	 *  way, and another project's def under the same id. */
	async function seed(): Promise<{ listed: string; current: string; foreignEtag: string }> {
		bucket.clear();
		const listed = await save(probe('as my list showed it', 'ui'), null);
		const current = await save(probe('a colleague saved this ten minutes ago', 'overlay'), listed);
		put(projectComponentKey(PROJECT, 'probe2'), '{"id":"probe2"}');
		put(projectComponentVersionKey(PROJECT, 'probe2', 1), '{"id":"probe2"}');
		return { listed, current, foreignEtag: put(foreignKey, '{"id":"probe"}') };
	}

	{
		const { current, foreignEtag } = await seed();
		check(
			"component: the colleague's save made version 2",
			[bucket.has(v(1)), bucket.has(v(2))],
			[true, true],
		);
		const before = snapshot();
		check('component: no version and no force is a 400', (await del(mine)).status, 400);
		check(
			'component: a project the caller cannot access is refused',
			(await del({ id: 'probe', scope: 'project', project: FOREIGN, baseEtag: foreignEtag }))
				.status,
			403,
		);
		check(
			'component: a project delete with no project is a 400',
			(await del({ id: 'probe', scope: 'project', baseEtag: current })).status,
			400,
		);
		listFailure = new Error('storage is down');
		check(
			'component: a failed snapshot listing is a 502, not a delete',
			(await del({ ...mine, baseEtag: current })).status,
			502,
		);
		listFailure = null;
		check('component: every refusal left the bucket alone', snapshot() === before, true);
	}
	{
		const { listed } = await seed();
		const before = snapshot();
		check(
			'component: a stale version is a 409 conflict',
			await del({ ...mine, baseEtag: listed }),
			{
				status: 409,
				error: 'conflict',
			},
		);
		check('component: the stale delete deleted and wrote nothing', snapshot() === before, true);
	}

	const { current } = await seed();
	const deletedText = bucket.get(pointer)?.text;
	const snapshots = [bucket.get(v(1))?.text, bucket.get(v(2))?.text];
	check(
		'component: the current version deletes the pointer and its snapshots',
		[
			(await del({ ...mine, baseEtag: current })).status,
			bucket.has(pointer),
			bucket.has(v(1)),
			bucket.has(v(2)),
		],
		[200, false, false, false],
	);
	const backup = keysUnder(BACKUPS).filter((k) =>
		backupName('component').test(k.slice(BACKUPS.length)),
	);
	check('component: one backup of the pointer', backup.length, 1);
	check(
		'component: the backup is the deleted version',
		deletedText !== undefined && bucket.get(backup[0] ?? '')?.text === deletedText,
		true,
	);
	const folder = (backup[0] ?? '').replace(/\.json$/, '/');
	check(
		'component: every snapshot moved beside that backup, byte for byte',
		[
			keysUnder(folder).map((k) => k.slice(folder.length)),
			bucket.get(`${folder}v1.json`)?.text === snapshots[0],
			bucket.get(`${folder}v2.json`)?.text === snapshots[1],
		],
		[['v1.json', 'v2.json'], true, true],
	);
	check(
		'component: the neighbour and the other project keep theirs',
		[
			bucket.has(projectComponentKey(PROJECT, 'probe2')),
			bucket.has(projectComponentVersionKey(PROJECT, 'probe2', 1)),
			bucket.has(foreignKey),
		],
		[true, true, true],
	);
	check(
		'component: no version of it is left to list',
		await listComponentVersions('probe', 'project', PROJECT),
		{ versions: [] },
	);
	const recreated = await save(probe('made again', 'scenery'), null).catch((e: unknown) =>
		e instanceof Error ? e.message : String(e),
	);
	check('component: the id can be created again at version 1', bucket.has(v(1)), true);
	check(
		'component: force deletes whatever is stored, with a backup',
		[
			(await del({ ...mine, force: '1' })).status,
			bucket.has(pointer),
			bucket.has(v(1)),
			keysUnder(BACKUPS).filter((k) => backupName('component').test(k.slice(BACKUPS.length)))
				.length,
		],
		[200, false, false, 2],
	);
	check('component: the re-created def had saved', recreated.startsWith('"'), true);

	// The shared library is one global key: the version is its only guard.
	const sharedKey = editorComponentKey('probe');
	const sharedListed = put(sharedKey, '{"id":"probe","name":"as listed"}');
	put(sharedKey, '{"id":"probe","name":"saved by another project\'s author"}');
	const before = snapshot();
	check(
		'shared component: a stale version is a 409 conflict and deletes nothing',
		[await del({ id: 'probe', scope: 'shared', baseEtag: sharedListed }), snapshot() === before],
		[{ status: 409, error: 'conflict' }, true],
	);
	check(
		'shared component: the current version deletes, backed up under _shared/',
		[
			(await del({ id: 'probe', scope: 'shared', baseEtag: bucket.get(sharedKey)?.etag ?? '' }))
				.status,
			bucket.has(sharedKey),
			keysUnder('_shared/editor-component-backups/probe/').length,
		],
		[200, false, 1],
	);
}

// ── The clients send the project and the version they hold ────────────────────
{
	const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');
	/** The source from `marker` on: the call and the answer handling that follows it. */
	const around = (text: string, marker: string): string => {
		const at = text.indexOf(marker);
		return at === -1 ? '' : text.slice(at, at + 1600);
	};
	const flipbook = around(
		read('../src/routes/(app)/flipbook/+page.svelte'),
		"'/api/flipbook/delete'",
	);
	check(
		"/flipbook sends its project and the open clip's version",
		[
			flipbook.includes('projectKey: data.projectKey'),
			flipbook.includes('{ baseEtag: etag }'),
			flipbook.includes("out.error !== 'conflict'"),
		],
		[true, true, true],
	);
	const panel = around(
		read('../src/routes/(app)/editor/EditorTimelinePanel.svelte'),
		"'/api/cinematics/delete'",
	);
	check(
		"the Timeline panel sends its project and the open timeline's version",
		[
			panel.includes('{ id: doc.id, projectKey, ...guard }'),
			panel.includes('{ baseEtag: etag }'),
			panel.includes("out.error !== 'conflict'"),
		],
		[true, true, true],
	);
	const rigger = around(read('../static/rigger/cinematic.js'), "'/api/cinematics/delete'");
	check(
		"/rigger sends its project and the loaded cinematic's version",
		[
			rigger.includes('projectKey: ctx.projectKey ? ctx.projectKey() : undefined'),
			rigger.includes('{ baseEtag: r2Etag }'),
			rigger.includes("r.body.error === 'conflict'"),
		],
		[true, true, true],
	);
	const workspace = read('../src/routes/(app)/editor/ComponentWorkspace.svelte');
	const row = around(workspace, 'async function deleteComponentDef(');
	check(
		'the component list sends the version it listed',
		[
			/const etag = componentEtags\[def\.id\];/.test(workspace),
			workspace.includes("send(etag ? { baseEtag: etag } : { force: '1' })"),
			row.length > 0 && workspace.includes("params.set('project', data.projectKey)"),
		],
		[true, true, true],
	);
}

if (failures > 0) {
	console.error(`\ncheck:delete-guards — ${failures} of ${checks} checks FAILED`);
	process.exit(1);
}
console.log(`check:delete-guards — ${checks} checks passed`);
