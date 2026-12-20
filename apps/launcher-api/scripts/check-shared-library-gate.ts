/**
 * Who may write or delete in a studio-shared library (permissions audit A5):
 *   pnpm --filter launcher-api check:shared-library-gate
 *
 * The Scene Editor's templates and custom kinds, the Rigger's rig, animation and rig-template
 * libraries and the Flow function library are each one set of objects under `_shared/` that every
 * project reads. Their writes and deletes took the tool grant alone; they now also need the
 * `componentPublish` capability (`$lib/server/sharedLibraryAccess`), as shared components, fonts,
 * shaders and timelines do.
 *
 * Runs the REAL route handlers, the real `toolScope.gate`, `http.ts` grants, `roles.ts` and the
 * real storage modules. Replaced: `r2.ts` (an in-memory bucket that honours `If-Match` /
 * `If-None-Match` and logs every mutation), the Postgres catalog of the rig and animation libraries
 * (`riggerLibrary.ts`, logged), the role and user override rows (the test picks them) and the
 * session's project (`auth.ts`: always the default project).
 *
 * For each of the nine endpoints:
 *  - no session is 401, and a role without the tool gets the TOOL's 403 even when it holds the
 *    capability (the tool gate still answers first);
 *  - a role with the tool and without `componentPublish` is 403, naming the library, with nothing
 *    written, deleted or catalogued — also for a body that is not JSON (the gate is before the body);
 *  - the same role granted `componentPublish` in the role matrix succeeds as before, and so does an
 *    admin with no override at all.
 * And: only `admin` holds the capability by default, reads stay under the tool alone, and
 * `canWriteSharedLibraries` (what the pages show their controls by) gives the routes' answer.
 *
 * What it cannot prove: R2 itself, and that each page hides its control (`/editor`, `/flow-v2`,
 * `static/rigger/view.html`).
 */
import { createHash } from 'node:crypto';
import { mock } from 'node:test';
import { isHttpError } from '@sveltejs/kit';

interface Stored {
	text: string;
	etag: string;
}
interface Cond {
	ifMatch?: string;
	ifNoneMatch?: string;
}

const bucket = new Map<string, Stored>();
/** Every mutation, in order: an R2 `put` / `delete`, or a catalog row saved / deleted. */
const writes: string[] = [];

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
	writes.push(`put ${key}`);
	return etag;
}
function remove(key: string): void {
	if (bucket.delete(key)) writes.push(`delete ${key}`);
}
const keysUnder = (prefix: string): string[] =>
	[...bucket.keys()].filter((k) => k.startsWith(prefix)).sort();

const server = (path: string): string => new URL(`../src/lib/server/${path}`, import.meta.url).href;
/** The rest of `r2.ts`, which other modules in the routes' import graph name and no request here
 *  may reach. */
const unreachable = (name: string) => async (): Promise<never> => {
	throw new Error(`check-shared-library-gate: r2.${name} was not expected`);
};
const UNUSED_R2 = [
	'getObjectBytesBounded',
	'getObjectBytes',
	'getObjectTextBounded',
	'getObjectStream',
	'presignGet',
	'presignPut',
	'createMultipartUpload',
	'presignUploadPart',
	'uploadPart',
	'completeMultipartUpload',
	'abortMultipartUpload',
	'presignManifestEntries',
	'putObjectBytes',
	'copyObject',
	'objectExists',
	'listObjects',
	'listFolder',
];
mock.module(server('r2.ts'), {
	namedExports: {
		...Object.fromEntries(UNUSED_R2.map((name) => [name, unreachable(name)])),
		ConflictError,
		precondition: (baseEtag: string | null | undefined): Cond | undefined => {
			if (baseEtag === undefined) return undefined;
			return baseEtag === null ? { ifNoneMatch: '*' } : { ifMatch: baseEtag };
		},
		jsonBaseEtag: (v: unknown) => (v === null ? null : typeof v === 'string' ? v : undefined),
		formBaseEtag: (v: unknown) => (typeof v !== 'string' ? undefined : v === '' ? null : v),
		putObjectText: async (key: string, text: string, _type?: string, cond?: Cond) =>
			put(key, text, cond),
		getObjectText: async (key: string) => bucket.get(key)?.text ?? null,
		getObjectTextWithEtag: async (key: string) => {
			const o = bucket.get(key);
			return o ? { text: o.text, etag: o.etag } : null;
		},
		headObject: async (key: string) => {
			const o = bucket.get(key);
			return o ? { etag: o.etag, size: o.text.length, lastModified: 0 } : null;
		},
		listAllKeys: async (prefix: string) => keysUnder(prefix),
		listAllObjects: async (prefix: string) =>
			keysUnder(prefix).map((key) => ({
				key,
				size: bucket.get(key)!.text.length,
				lastModified: 0,
				etag: bucket.get(key)!.etag.replace(/"/g, ''),
			})),
		deleteObject: async (key: string) => remove(key),
		deleteObjects: async (keys: string[]) => keys.forEach(remove),
	},
});
mock.module(server('riggerLibrary.ts'), {
	namedExports: {
		saveRig: async (row: { id: string }) => void writes.push(`catalog rig ${row.id}`),
		deleteRig: async (id: string) => void writes.push(`catalog delete rig ${id}`),
		saveAnimation: async (row: { id: string }) => void writes.push(`catalog animation ${row.id}`),
		deleteAnimation: async (id: string) => void writes.push(`catalog delete animation ${id}`),
	},
});
mock.module(server('auth.ts'), {
	namedExports: {
		SESSION_COOKIE: 'session',
		getActiveScope: async () => ({ clientKey: '_unassigned', projectKey: 'cloud' }),
		setActiveProjectKey: async () => {},
		clearActiveProjectKey: async () => {},
	},
});

/** The role-matrix override rows, by role: what an admin set in /admin → Roles. */
let roleRows: Record<string, Record<string, boolean>> = {};
mock.module(server('roleToolAccess.ts'), {
	namedExports: { getRoleOverrides: async (role: string) => roleRows[role] ?? {} },
});
mock.module(server('userToolAccess.ts'), { namedExports: { getToolOverrides: async () => ({}) } });

const routes = '../src/routes/api';
const template = await import(`${routes}/editor/template/+server.ts`);
const kind = await import(`${routes}/editor/kind/+server.ts`);
const rigSave = await import(`${routes}/rigger/rigs/save/+server.ts`);
const rigDelete = await import(`${routes}/rigger/rigs/delete/+server.ts`);
const animSave = await import(`${routes}/rigger/animations/save/+server.ts`);
const animDelete = await import(`${routes}/rigger/animations/delete/+server.ts`);
const tplSave = await import(`${routes}/rigger/templates/save/+server.ts`);
const tplDelete = await import(`${routes}/rigger/templates/delete/+server.ts`);
const tplList = await import(`${routes}/rigger/templates/+server.ts`);
const flowLibrary = await import(`${routes}/flow-v2/library/save/+server.ts`);
const { COMPONENT_PUBLISH_CAPABILITY, ROLES, roleHasCapability } =
	await import('../src/lib/roles.ts');
const { canWriteSharedLibraries } = await import('../src/lib/server/sharedLibraryAccess.ts');
const { BUST_FACE, templateRig } = await import('../src/lib/server/rigTemplates.ts');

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
type User = { id: string; role: string } | null;
interface Answer {
	status: number;
	body: Record<string, unknown>;
}
async function call(handler: Handler, user: User, body?: unknown, query = ''): Promise<Answer> {
	const url = new URL(`http://launcher.test/api${query}`);
	const init =
		body === undefined
			? {}
			: { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) };
	const event = {
		request: new Request(url, init),
		url,
		locals: { user },
		cookies: { get: () => 'session-token' },
	};
	try {
		const res = await handler(event as never);
		return { status: res.status, body: (await res.json()) as Record<string, unknown> };
	} catch (e) {
		if (isHttpError(e)) return { status: e.status, body: { message: e.body.message } };
		throw e;
	}
}

// The callers. `artist` is given every tool these routes gate on, so a 403 it gets is the
// capability's; `animator` is denied them all and handed the capability, so a 403 it gets is the
// tool's; `developer` is the artist plus the grant an admin makes in the role matrix.
const TOOLS_ON = { editor: true, rigger: true, flow: true };
const AUTHOR = { id: 'author', role: 'artist' };
const GRANTED = { id: 'granted', role: 'developer' };
const NO_TOOL = { id: 'no-tool', role: 'animator' };
const ADMIN = { id: 'admin', role: 'admin' };
roleRows = {
	artist: TOOLS_ON,
	developer: { ...TOOLS_ON, [COMPONENT_PUBLISH_CAPABILITY]: true },
	animator: { editor: false, rigger: false, flow: false, [COMPONENT_PUBLISH_CAPABILITY]: true },
};

check(
	'only admin holds componentPublish by default',
	ROLES.filter((role: string) => roleHasCapability(role, COMPONENT_PUBLISH_CAPABILITY)),
	['admin'],
);
check(
	'canWriteSharedLibraries: nobody, the author, the granted role, the tool-less holder, admin',
	await Promise.all(
		[null, AUTHOR, GRANTED, NO_TOOL, ADMIN].map((user) =>
			canWriteSharedLibraries({ user } as never),
		),
	),
	[false, false, true, true, true],
);

const bustRig = {
	...templateRig(
		BUST_FACE,
		BUST_FACE.parts.map((p: { name: string; size: [number, number] }) => ({
			name: p.name,
			w: p.size[0],
			h: p.size[1],
		})),
	).skeleton,
	animations: {
		wave: { bones: { head: { rotate: [{ value: 0 }, { time: 0.5, value: 8 }, { time: 1 }] } } },
	},
};
const bustSpec = {
	label: 'My bust',
	required: BUST_FACE.parts
		.filter((p: { required?: boolean }) => p.required)
		.map((p: { name: string }) => p.name),
	channels: BUST_FACE.channels,
	clips: ['wave'],
	motion: Object.fromEntries(Object.entries(BUST_FACE.motion!).filter(([k]) => k !== 'bones3d')),
};
const kindDoc = {
	version: 1,
	projectKey: 'cloud',
	gameType: 'crash',
	mainSizesMap: {},
	scenes: [{ id: 'base', name: 'Base', nodes: [] }],
	updatedAt: '',
};
const libraryRig = { name: 'Hero', skeleton: { bones: [{ name: 'root' }], slots: [], skins: [] } };
const clip = { name: 'Wave', animation: { bones: { root: { rotate: [{ value: 1 }] } } } };

interface Endpoint {
	name: string;
	handler: Handler;
	/** The tool gate's own 403, which a role without the tool must still get. */
	toolMessage: string;
	/** What the capability's 403 calls the library. */
	what: string;
	/** Put what the request needs in place (as an admin), and answer the request's body. */
	arrange: () => Promise<unknown>;
	/** A mutation the allowed request must make. */
	writes: string;
}
const EDITOR_403 = 'Your role does not have access to Invisible Editor.';
const RIGGER_403 = 'Your role does not have access to the Invisible Rigger.';
const FLOW_403 = 'Your role does not have access to Invisible Flow.';
const must = async (label: string, answer: Promise<Answer>): Promise<Answer> => {
	const a = await answer;
	if (a.status !== 200) throw new Error(`arrange: ${label} answered ${JSON.stringify(a)}`);
	return a;
};

const ENDPOINTS: Endpoint[] = [
	{
		name: 'editor/template POST',
		handler: template.POST,
		toolMessage: EDITOR_403,
		what: 'the shared game-type templates',
		arrange: async () => ({
			gameType: 'lines',
			version: 1,
			scenes: [{ id: 'base', name: 'Base', slots: [] }],
			baseEtag: null,
		}),
		writes: 'put _shared/editor-templates/lines.json',
	},
	{
		name: 'editor/kind POST',
		handler: kind.POST,
		toolMessage: EDITOR_403,
		what: 'the shared game kinds',
		arrange: async () => ({ id: 'crash', name: 'Crash', doc: kindDoc }),
		writes: 'put _shared/editor-kinds/crash.json',
	},
	{
		name: 'rigger/rigs/save',
		handler: rigSave.POST,
		toolMessage: RIGGER_403,
		what: 'the shared rig library',
		arrange: async () => ({ ...libraryRig, baseEtag: null }),
		writes: 'put _shared/rigs/hero.json',
	},
	{
		name: 'rigger/rigs/delete',
		handler: rigDelete.POST,
		toolMessage: RIGGER_403,
		what: 'the shared rig library',
		arrange: async () => {
			await must('rig save', call(rigSave.POST, ADMIN, { ...libraryRig, baseEtag: null }));
			return { id: 'hero' };
		},
		writes: 'delete _shared/rigs/hero.json',
	},
	{
		name: 'rigger/animations/save',
		handler: animSave.POST,
		toolMessage: RIGGER_403,
		what: 'the shared animation library',
		arrange: async () => ({ ...clip, baseEtag: null }),
		writes: 'put _shared/animations/wave.json',
	},
	{
		name: 'rigger/animations/delete',
		handler: animDelete.POST,
		toolMessage: RIGGER_403,
		what: 'the shared animation library',
		arrange: async () => {
			await must('animation save', call(animSave.POST, ADMIN, { ...clip, baseEtag: null }));
			return { id: 'wave' };
		},
		writes: 'delete _shared/animations/wave.json',
	},
	{
		name: 'rigger/templates/save',
		handler: tplSave.POST,
		toolMessage: RIGGER_403,
		what: 'the shared rig templates',
		arrange: async () => ({ name: 'My bust', rig: bustRig, spec: bustSpec, baseEtag: null }),
		writes: 'put _shared/rig-templates/my_bust/head.json',
	},
	{
		name: 'rigger/templates/delete',
		handler: tplDelete.POST,
		toolMessage: RIGGER_403,
		what: 'the shared rig templates',
		arrange: async () => {
			const saved = await must(
				'template save',
				call(tplSave.POST, ADMIN, {
					name: 'My bust',
					rig: bustRig,
					spec: bustSpec,
					baseEtag: null,
				}),
			);
			return { id: saved.body.id, etag: saved.body.etag };
		},
		writes: 'delete _shared/rig-templates/my_bust/head.json',
	},
	{
		name: 'flow-v2/library/save',
		handler: flowLibrary.POST,
		toolMessage: FLOW_403,
		what: 'the shared function library',
		arrange: async () => ({ library: { version: 2, functions: [] }, baseEtag: null }),
		writes: 'put _shared/flow-v2/functions.json',
	},
];

const snapshot = (): string => JSON.stringify([...bucket.entries()].sort());

for (const ep of ENDPOINTS) {
	/** A fresh store with the request's subject in place; the log then holds this request only. */
	const fresh = async (): Promise<{ body: unknown; before: string }> => {
		bucket.clear();
		const body = await ep.arrange();
		writes.length = 0;
		return { body, before: snapshot() };
	};
	/** `user`'s request is refused with `status` / `message`, and nothing changed. */
	const refused = async (label: string, user: User, status: number, message: string) => {
		const { body, before } = await fresh();
		const a = await call(ep.handler, user, body);
		check(
			`${ep.name}: ${label}`,
			[a.status, a.body.message, writes, snapshot() === before],
			[status, message, [], true],
		);
	};
	const denied = `Your role cannot change ${ep.what} — ask an admin.`;

	await refused('no session is 401', null, 401, 'Not authenticated');
	await refused(
		'a role without the tool gets the tool 403, capability or not',
		NO_TOOL,
		403,
		ep.toolMessage,
	);
	await refused('the tool without componentPublish is 403, nothing changed', AUTHOR, 403, denied);
	{
		const { before } = await fresh();
		const a = await call(ep.handler, AUTHOR, 'not json');
		check(
			`${ep.name}: the 403 comes before the body is read`,
			[a.status, a.body.message, writes, snapshot() === before],
			[403, denied, [], true],
		);
	}
	for (const [label, user] of [
		['a role granted componentPublish', GRANTED],
		['an admin, with no override', ADMIN],
	] as const) {
		const { body } = await fresh();
		const a = await call(ep.handler, user, body);
		check(
			`${ep.name}: ${label} succeeds`,
			[a.status, a.body.ok, writes.includes(ep.writes)],
			[200, true, true],
		);
	}
}

// Reads stay under the tool alone: the author still opens what it can no longer change.
{
	bucket.clear();
	await must('kind save', call(kind.POST, ADMIN, { id: 'crash', name: 'Crash', doc: kindDoc }));
	await must(
		'template save',
		call(tplSave.POST, ADMIN, { name: 'My bust', rig: bustRig, spec: bustSpec, baseEtag: null }),
	);
	const gotKind = await call(kind.GET, AUTHOR, undefined, '?id=crash');
	const gotTemplate = await call(template.GET, AUTHOR, undefined, '?gameType=lines');
	const listed = await call(tplList.GET, AUTHOR);
	check(
		'reads: the author opens a kind, a game-type template and the rig template list',
		[
			gotKind.status,
			gotKind.body.id,
			gotTemplate.status,
			listed.status,
			(listed.body.templates as { id: string }[]).some((t) => t.id === 'my_bust'),
		],
		[200, 'crash', 200, 200, true],
	);
}

if (failures) {
	console.error(`\n${failures} of ${checks} shared-library-gate checks FAILED`);
	process.exit(1);
}
console.log(`all ${checks} shared-library-gate checks pass`);
