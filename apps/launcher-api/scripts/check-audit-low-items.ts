/**
 * The low items of the permissions and multi-user audit (2026-12-18: A7, A8, A9, three of C5, and
 * the file browser's move from C6):
 *   pnpm --filter launcher-api check:audit-low-items
 *
 * Runs the REAL handlers of `api/game-maker/{publish-all,publish,rollback,partner,partner-share}`,
 * `api/editor/kind`, `api/rigger/modules` (PUT) and `api/files/move`, with the real
 * `gameMakerAccess.ts`, `http.ts`, `roles.ts`, `toolScope.ts`, `ftpScope.ts`, `admin.ts`,
 * `publishAllJob.ts`, `kindStorage.ts` and the rig template modules. Replaced boundaries: `r2.ts`
 * (an in-memory bucket that honours `If-Match` / `If-None-Match` and gives a body's MD5 as its
 * ETag), the role and user override rows, the session's project, the project and game tables, and
 * `publishGame` (a publish that finishes when the test says so, so a bulk run stays in flight).
 *
 * The contract:
 *  - A7: the one bulk-republish job shows a caller only the games of projects they can open (the
 *    rest are a count), and only its starter or an admin stops it;
 *  - A8: Game Maker's publish actions need the `gameMaker` tool as well as `gamePublish`;
 *  - A9: `adminPanel` is per role: a per-user row neither grants nor revokes it, so what the pages
 *    show (`roleHasCapability` with the user's rows) is what `requireAdminPanel` answers;
 *  - C5: replacing a game kind names the version that was confirmed, and a rig's module set is
 *    written over the `template.json` the request read; either loses to a write in between;
 *  - C6: a file browser move never replaces an existing file.
 * The shader delete of C5 is in `check-shader-pipeline.ts`, the taxonomy in
 * `services/atlas-tool/test_shared_taxonomy.py`.
 *
 * What it cannot prove: R2 itself, and what the pages render.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { setImmediate } from 'node:timers';
import { fileURLToPath } from 'node:url';
import { isHttpError } from '@sveltejs/kit';

const src = (rel: string): string => new URL(`../src/${rel}`, import.meta.url).href;

/** Every runtime export a module declares, so a fake can stand in for all of them. */
function exportNames(rel: string): string[] {
	const text = readFileSync(fileURLToPath(src(rel)), 'utf8');
	const names = new Set<string>();
	for (const m of text.matchAll(/^export (?:async )?(?:function\*?|class|const|let) (\w+)/gm)) {
		names.add(m[1]);
	}
	return [...names];
}

/** Fake a module: the given implementations, and a loud failure for every other export. */
function fake(rel: string, impl: Record<string, unknown>): void {
	const namedExports: Record<string, unknown> = {};
	for (const name of exportNames(rel)) {
		namedExports[name] =
			name in impl
				? impl[name]
				: () => {
						throw new Error(`fixture: ${rel} ${name} is not faked`);
					};
	}
	for (const name of Object.keys(impl)) {
		if (!(name in namedExports)) throw new Error(`fixture: ${rel} has no export ${name}`);
	}
	mock.module(src(rel), { namedExports });
}

// ── In-memory R2 ───────────────────────────────────────────────────────────────────────────────
interface Stored {
	text: string;
	etag: string;
}
interface Cond {
	ifMatch?: string;
	ifNoneMatch?: string;
}
const bucket = new Map<string, Stored>();
/** Runs once, after the next read of an object with its ETag: a colleague's write landing then. */
let afterGet: (() => void) | null = null;

class ConflictError extends Error {
	constructor(readonly key: string) {
		super(`Conditional write failed for ${key}`);
		this.name = 'ConflictError';
	}
}
const etagOf = (text: string): string => `"${createHash('md5').update(text).digest('hex')}"`;
function put(key: string, text: string, cond?: Cond): string {
	const current = bucket.get(key);
	if (cond?.ifNoneMatch === '*' && current) throw new ConflictError(key);
	if (cond?.ifMatch !== undefined && current?.etag !== cond.ifMatch) throw new ConflictError(key);
	const etag = etagOf(text);
	bucket.set(key, { text, etag });
	return etag;
}
const keysUnder = (prefix: string): string[] =>
	[...bucket.keys()].filter((k) => k.startsWith(prefix)).sort();
const snapshot = (): string => JSON.stringify([...bucket].sort());

fake('lib/server/r2.ts', {
	ConflictError,
	precondition: (baseEtag: string | null | undefined): Cond | undefined => {
		if (baseEtag === undefined) return undefined;
		return baseEtag === null ? { ifNoneMatch: '*' } : { ifMatch: baseEtag };
	},
	putObjectText: async (key: string, text: string, _type?: string, cond?: Cond) =>
		put(key, text, cond),
	getObjectText: async (key: string) => bucket.get(key)?.text ?? null,
	getObjectTextWithEtag: async (key: string) => {
		const o = bucket.get(key);
		const read = o ? { text: o.text, etag: o.etag } : null;
		const then = afterGet;
		afterGet = null;
		then?.();
		return read;
	},
	objectExists: async (key: string) => bucket.has(key),
	listAllKeys: async (prefix: string) => keysUnder(prefix),
	copyObject: async (from: string, to: string) => {
		const o = bucket.get(from);
		if (!o) return false;
		bucket.set(to, { ...o });
		return true;
	},
	deleteObjects: async (keys: string[]) => keys.forEach((key) => bucket.delete(key)),
});

// ── Who is who ─────────────────────────────────────────────────────────────────────────────────
type User = { id: string; email: string; name: null; role: string };
const user = (id: string, role: string): User => ({ id, email: `${id}@test`, name: null, role });
const ADMIN = user('admin', 'admin');
/** Developers publish here: the role matrix grants them `gamePublish`. */
const PUB = user('pub', 'developer');
const OTHER = user('other', 'developer');
/** A publisher whose Game Maker was revoked in Admin › Users. */
const NO_TOOL = user('notool', 'developer');
/** An artist with a stray per-user `adminPanel` row; a developer whose role holds the panel. */
const STRAY = user('stray', 'artist');
const ARTIST = user('artist', 'artist');

const ROLE_ROWS: Record<string, Record<string, boolean>> = {
	developer: {
		gamePublish: true,
		gameMaker: true,
		componentPublish: true,
		editor: true,
		rigger: true,
		ftpBrowser: true,
	},
};
const USER_ROWS: Record<string, Record<string, boolean>> = {
	notool: { gameMaker: false },
	stray: { adminPanel: true },
};
fake('lib/server/roleToolAccess.ts', {
	getRoleOverrides: async (role: string) => ROLE_ROWS[role] ?? {},
});
fake('lib/server/userToolAccess.ts', {
	getToolOverrides: async (userId: string) => USER_ROWS[userId] ?? {},
});

const PROJECTS: Record<string, { name: string; clientKey: string }> = {
	own: { name: 'Own', clientKey: 'acme' },
	theirs: { name: 'Theirs', clientKey: 'rival' },
};
const REACH: Record<string, string[]> = { pub: ['own'], other: ['theirs'], notool: ['own'] };
const reach = (userId: string, role: string): string[] =>
	role === 'admin' ? Object.keys(PROJECTS) : (REACH[userId] ?? []);
fake('lib/server/projects.ts', {
	DEFAULT_PROJECT_KEY: 'cloud',
	canAccessProject: async (userId: string, role: string, key: string) =>
		reach(userId, role).includes(key),
	accessibleProjectsWithClient: async (userId: string, role: string) =>
		reach(userId, role).map((key) => ({ key, ...PROJECTS[key], clientName: null })),
	getPartnerLaunch: async () => null,
	setPartnerLaunch: async () => true,
});
fake('lib/server/projectLookup.ts', { clientKeyOf: async () => 'acme' });
fake('lib/server/auth.ts', {
	SESSION_COOKIE: 'session',
	getActiveScope: async () => ({ clientKey: 'acme', projectKey: 'own' }),
	setActiveProjectKey: async () => {},
	clearActiveProjectKey: async () => {},
});
fake('lib/server/db/index.ts', {});
fake('lib/server/games.ts', {
	listGames: async () => Object.keys(PROJECTS).map((key) => ({ key })),
});
fake('lib/server/engineStaleness.ts', {
	engineStalenessIndex: async () => ({ for: () => ({ stale: true }) }),
});
fake('lib/server/director/store.ts', { liveRunOnProject: async () => null });
fake('lib/server/publishedRuntime.ts', {
	isSnapshotId: (v: unknown) => typeof v === 'string' && v.length > 0,
	RollbackRefusedError: class extends Error {},
	UnknownSnapshotError: class extends Error {},
});
fake('lib/server/partnerShare.ts', {
	listShareLinks: async () => [],
	revokeAllShareLinks: async () => 0,
});

/** While set, a publish stays in flight until the test finishes it, so a bulk run can be read. */
let holdPublishes = false;
let inFlight: (() => void)[] = [];
let published: string[] = [];
class PublishBlockedError extends Error {}
fake('lib/server/publishGame.ts', {
	PublishBlockedError,
	publishGame: (key: string) =>
		new Promise<{ draftSounds: string[] }>((resolve) => {
			published.push(key);
			const done = () => resolve({ draftSounds: [] });
			if (holdPublishes) inFlight.push(done);
			else done();
		}),
});

const routes = '../src/routes/api';
const publishAll = await import(`${routes}/game-maker/publish-all/+server.ts`);
const publish = await import(`${routes}/game-maker/publish/+server.ts`);
const rollback = await import(`${routes}/game-maker/rollback/+server.ts`);
const partner = await import(`${routes}/game-maker/partner/+server.ts`);
const partnerShare = await import(`${routes}/game-maker/partner-share/+server.ts`);
const kind = await import(`${routes}/editor/kind/+server.ts`);
const modules = await import(`${routes}/rigger/modules/+server.ts`);
const move = await import(`${routes}/files/move/+server.ts`);
const { roleHasCapability, ADMIN_PANEL_CAPABILITY } = await import('../src/lib/roles.ts');
const { requireAdminPanel } = await import('../src/lib/server/admin.ts');
const { currentPublishAllJob } = await import('../src/lib/server/publishAllJob.ts');
const { RIG_TEMPLATES, RIG_TEMPLATE_SIDECAR } = await import('../src/lib/server/rigTemplates.ts');
const { irigTarget } = await import('../src/lib/server/riggerIrigWrite.ts');
const { bundlePrefixOf } = await import('../src/lib/server/rigFrameSourceStore.ts');
const { editorKindKey } = await import('../src/lib/server/projectPaths.ts');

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

type Handler = (event: never) => Response | Promise<Response>;
interface Answer {
	status: number;
	body: Record<string, unknown>;
}
async function call(
	handler: Handler,
	as: User | null,
	opts: { method?: string; query?: string; body?: unknown } = {},
): Promise<Answer> {
	const url = new URL(`https://launcher.test/api${opts.query ?? ''}`);
	const request = new Request(url, {
		method: opts.method ?? 'POST',
		headers: { 'content-type': 'application/json' },
		body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
	});
	const cookies = { get: () => 'session-token' };
	try {
		const res = await handler({ request, url, locals: { user: as }, cookies } as never);
		return { status: res.status, body: await res.json().catch(() => ({})) };
	} catch (e) {
		if (!isHttpError(e)) throw e;
		return { status: e.status, body: e.body as Record<string, unknown> };
	}
}

// ── A8: Game Maker's publish actions need the Game Maker tool ──────────────────────────────────
console.log('A8. the gameMaker tool');
{
	const actions: [string, Handler, { method?: string; query?: string; body?: unknown }][] = [
		['publish-all GET', publishAll.GET, { method: 'GET' }],
		['publish-all POST', publishAll.POST, { body: { scope: 'published' } }],
		['publish-all DELETE', publishAll.DELETE, { method: 'DELETE' }],
		['publish', publish.POST, { body: { project: 'own' } }],
		['rollback', rollback.POST, { body: { project: 'own', snapshot: 's1' } }],
		['partner', partner.POST, { body: { project: 'own', gameId: '' } }],
		['partner-share GET', partnerShare.GET, { method: 'GET', query: '?project=own' }],
		['partner-share POST', partnerShare.POST, { body: { project: 'own', days: 7 } }],
		['partner-share DELETE', partnerShare.DELETE, { method: 'DELETE', query: '?project=own&id=x' }],
	];
	for (const [label, handler, opts] of actions) {
		check(`${label}: no session is 401`, (await call(handler, null, opts)).status, 401);
		const before = [published.length, snapshot()];
		check(
			`${label}: gamePublish without the gameMaker tool is 403`,
			(await call(handler, NO_TOOL, opts)).status,
			403,
		);
		check(
			`${label}: the gameMaker tool without gamePublish is 403`,
			(await call(handler, ARTIST, opts)).status,
			403,
		);
		check(`${label}: … and nothing ran`, [published.length, snapshot()], before);
	}
	// Past the gate: the holder of both reaches each action's own answer.
	const past = async (
		handler: Handler,
		opts: { method?: string; query?: string; body?: unknown },
	) => (await call(handler, PUB, opts)).status;
	check(
		'a holder of both reaches each action',
		[
			await past(publishAll.GET, { method: 'GET' }),
			await past(publish.POST, { body: {} }),
			await past(rollback.POST, { body: {} }),
			await past(partner.POST, { body: { project: 'own', gameId: '' } }),
			await past(partnerShare.GET, { method: 'GET', query: '?project=own' }),
		],
		[200, 400, 400, 200, 200],
	);
}

// ── A7: the one bulk job, as each caller may see and stop it ───────────────────────────────────
console.log('A7. the bulk republish job');
{
	type Job = {
		running: boolean;
		canCancel: boolean;
		cancelRequested: boolean;
		total: number;
		hidden: number;
		current: string | null;
		items: { key: string }[];
	};
	const view = async (as: User): Promise<Job> =>
		(await call(publishAll.GET, as, { method: 'GET' })).body.job as Job;
	const start = (as: User) => call(publishAll.POST, as, { body: { scope: 'published' } });
	const stop = (as: User) => call(publishAll.DELETE, as, { method: 'DELETE' });
	const seen = (job: Job) => [job.items.map((i) => i.key), job.total, job.hidden, job.canCancel];
	/** Let every publish in flight finish, until the run is over. */
	async function finishPublishes(): Promise<void> {
		while (currentPublishAllJob()?.finishedAt === null) {
			inFlight.splice(0).forEach((done) => done());
			await new Promise((resolve) => setImmediate(resolve));
		}
	}

	// An admin's run covers both clients' games.
	holdPublishes = true;
	published = [];
	check('an admin starts a run', (await start(ADMIN)).status, 202);
	check('the admin sees every game and may stop it', seen(await view(ADMIN)), [
		['own', 'theirs'],
		2,
		0,
		true,
	]);
	check("a publisher sees only their project's game, the rest as a count", seen(await view(PUB)), [
		['own'],
		1,
		1,
		false,
	]);
	check('… and no key of a project they cannot open', seen(await view(OTHER)), [
		['theirs'],
		1,
		1,
		false,
	]);
	check(
		"the game in flight is named only to who can open its project ('own' runs first)",
		[(await view(PUB)).current, (await view(OTHER)).current],
		['own', null],
	);
	const busy = await start(PUB);
	check(
		'a second start is 409, and its job is cut the same way',
		[busy.status, seen(busy.body.job as Job)],
		[409, [['own'], 1, 1, false]],
	);
	const refused = await stop(PUB);
	check("a publisher cannot stop someone else's run", refused.status, 403);
	check('… and the run goes on', (await view(ADMIN)).cancelRequested, false);
	check('… the refusal shows them no more than a read', seen(refused.body.job as Job), [
		['own'],
		1,
		1,
		false,
	]);
	await finishPublishes();
	check('the run published both games', published, ['own', 'theirs']);

	// A publisher's own run: theirs to stop, and an admin's.
	published = [];
	check('a publisher starts a run of what they can open', (await start(PUB)).status, 202);
	check('… and may stop it', seen(await view(PUB)), [['own'], 1, 0, true]);
	check('another publisher sees none of it and cannot stop it', seen(await view(OTHER)), [
		[],
		0,
		1,
		false,
	]);
	check('… the stop is 403', (await stop(OTHER)).status, 403);
	check('… and the run goes on', (await view(PUB)).cancelRequested, false);
	const stopped = await stop(PUB);
	check('the starter stops it', [stopped.status, stopped.body.ok], [200, true]);
	await finishPublishes();

	published = [];
	await start(PUB);
	const byAdmin = await stop(ADMIN);
	check("an admin stops anyone's run", [byAdmin.status, byAdmin.body.ok], [200, true]);
	await finishPublishes();
	const idle = await stop(OTHER);
	check(
		'with no run in flight a stop is a no-op, not a refusal',
		[idle.status, idle.body.ok],
		[200, false],
	);
	holdPublishes = false;
}

// ── A9: adminPanel is per role ─────────────────────────────────────────────────────────────────
console.log('A9. adminPanel');
{
	/** What the pages show (`(app)/+layout.server.ts`: role rows and the user's rows). */
	const shown = (role: string, roleRows = {}, userRows = {}): boolean =>
		roleHasCapability(role, ADMIN_PANEL_CAPABILITY, roleRows, userRows);
	check(
		'a per-user row does not grant the panel',
		shown('artist', {}, { adminPanel: true }),
		false,
	);
	check(
		'a per-user row does not revoke a role grant',
		shown('developer', { adminPanel: true }, { adminPanel: false }),
		true,
	);
	check('a role row grants it', shown('developer', { adminPanel: true }), true);
	check(
		'an admin keeps it whatever the rows say',
		shown('admin', { adminPanel: false }, { adminPanel: false }),
		true,
	);
	check(
		'other capabilities still take a per-user row',
		roleHasCapability('artist', 'gameBugTriage', {}, { gameBugTriage: true }),
		true,
	);
	const gateOf = async (as: User): Promise<number> => {
		try {
			await requireAdminPanel({ user: as } as never, 'api');
			return 200;
		} catch (e) {
			if (!isHttpError(e)) throw e;
			return e.status;
		}
	};
	for (const who of [ADMIN, PUB, STRAY, ARTIST]) {
		check(
			`${who.id}: the page shows the panel exactly when the gate opens`,
			shown(who.role, ROLE_ROWS[who.role] ?? {}, USER_ROWS[who.id] ?? {}),
			(await gateOf(who)) === 200,
		);
	}
	check('… and the stray per-user row is a 403 at the gate', await gateOf(STRAY), 403);
}

// ── C5: a game kind is replaced only as the version that was confirmed ─────────────────────────
console.log('C5. game kind overwrite');
{
	const doc = (label: string) => ({
		version: 1,
		projectKey: 'own',
		gameType: 'crash',
		mainSizesMap: {},
		scenes: [{ id: label, name: label, root: { id: 'root', type: 'container', children: [] } }],
		updatedAt: '',
	});
	const save = (name: string, extra: Record<string, unknown> = {}) =>
		call(kind.POST, PUB, { body: { id: 'crash', name, doc: doc(name), ...extra } });
	const key = editorKindKey('crash');
	const nameOf = (): string => JSON.parse(bucket.get(key)!.text).name;

	check('a new kind is created', (await save('First')).status, 200);
	const taken = await save('Second');
	check(
		'a taken id is 409 and names the stored version',
		[taken.status, taken.body.etag, nameOf()],
		[409, bucket.get(key)!.etag, 'First'],
	);
	// A colleague replaces the kind while this author reads the confirm.
	put(key, JSON.stringify({ id: 'crash', name: 'Theirs', doc: doc('Theirs') }));
	const stale = await save('Second', { baseEtag: taken.body.etag });
	check(
		'confirming an overwrite of a version since replaced is 409, with the newer version',
		[stale.status, stale.body.etag, nameOf()],
		[409, bucket.get(key)!.etag, 'Theirs'],
	);
	check(
		'the retired blind `overwrite: true` replaces nothing',
		[(await save('Second', { overwrite: true })).status, nameOf()],
		[409, 'Theirs'],
	);
	check(
		'confirming the version shown replaces it',
		[(await save('Second', { baseEtag: stale.body.etag })).status, nameOf()],
		[200, 'Second'],
	);
}

// ── C5: a rig's module set is written over the template.json that was read ─────────────────────
console.log('C5. rig modules');
{
	const template = RIG_TEMPLATES.find((t: { modules?: unknown[] }) => t.modules?.length)!;
	const mod = template.modules![0];
	const option = mod.options.find((o: { id: string }) => o.id !== mod.default)!.id;
	const target = irigTarget('acme', 'own', '', 'hero');
	const key = `${bundlePrefixOf(target)}/${RIG_TEMPLATE_SIDECAR}`;
	const stored = (): Record<string, unknown> => JSON.parse(bucket.get(key)!.text);
	const setModules = (choice: Record<string, string>) =>
		call(modules.PUT, PUB, {
			method: 'PUT',
			body: { dir: '', stem: 'hero', projectKey: 'own', modules: choice },
		});
	const ref = { id: template.id, version: template.version };

	put(key, JSON.stringify(ref));
	check('a module set is recorded', (await setModules({ [mod.id]: option })).status, 200);
	check('… in template.json', stored(), { ...ref, modules: { [mod.id]: option } });

	// A colleague's write (here: the rig's fit) lands between this request's read and its write.
	afterGet = () => void put(key, JSON.stringify({ ...stored(), fit: { theirs: true } }));
	const lost = await setModules({});
	check(
		'a write that landed since the read is a 409',
		[lost.status, lost.body.error],
		[409, 'conflict'],
	);
	check("… and the colleague's write is kept", stored(), {
		...ref,
		modules: { [mod.id]: option },
		fit: { theirs: true },
	});
	check('applying again goes through', (await setModules({})).status, 200);
	check('… over what is stored now', stored(), { ...ref, fit: { theirs: true } });
}

// ── C6: a file browser move never replaces a file ──────────────────────────────────────────────
console.log('C6. file browser move');
{
	const base = 'acme/own/';
	const seed = (): void => {
		bucket.clear();
		put(`${base}art/a.png`, 'A');
		put(`${base}art/b.png`, 'B');
		put(`${base}new/a.png`, 'kept');
	};
	const moveAs = (as: User, from: string, to: string) =>
		call(move.POST, as, { body: { from: base + from, to: base + to } });
	const refused = async (label: string, from: string, to: string): Promise<void> => {
		const before = snapshot();
		const answer = await moveAs(PUB, from, to);
		check(`${label}: 409`, answer.status, 409);
		check(`${label}: nothing copied or deleted`, snapshot(), before);
	};

	seed();
	await refused('a rename onto an existing file', 'art/a.png', 'art/b.png');
	await refused('a folder move onto a folder holding one of its names', 'art/', 'new/');
	check(
		'an admin is refused the same',
		(await moveAs(ADMIN, 'art/a.png', 'art/b.png')).status,
		409,
	);
	check(
		'a rename to a free name moves the file',
		(await moveAs(PUB, 'art/a.png', 'art/c.png')).status,
		200,
	);
	check('… and only that file', keysUnder(base), [
		`${base}art/b.png`,
		`${base}art/c.png`,
		`${base}new/a.png`,
	]);
	check(
		'a folder move to free names moves every file',
		(await moveAs(PUB, 'art/', 'new/')).status,
		200,
	);
	check(
		'… beside what was there',
		[keysUnder(base), bucket.get(`${base}new/a.png`)?.text],
		[[`${base}new/a.png`, `${base}new/b.png`, `${base}new/c.png`], 'kept'],
	);
}

if (failures) {
	console.error(`audit-low-items: ${failures} of ${checks} checks FAILED`);
	process.exit(1);
}
console.log(`audit-low-items: ${checks} checks ok`);
