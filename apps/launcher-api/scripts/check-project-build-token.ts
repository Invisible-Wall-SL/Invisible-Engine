/**
 * Contract check for the per-project BUILD token (permissions audit 2026-12-18, A4):
 *   pnpm --filter launcher-api check:project-build-token
 *
 * The deploy token is studio-wide: it reads and re-exports every project, and it was the only
 * thing `GET /api/launcher/deploy-token` could hand a desktop publisher. A publisher granted one
 * project therefore held a token for all of them. A build can now ask for the token of the project
 * it builds (`?project=`), and every build endpoint takes that token for that project only.
 * Pinned here, over the REAL modules:
 *  - `projectBuildToken`: stable, different per project and per deploy token, never the deploy
 *    token itself;
 *  - `requireBuildToken`: the deploy token is `studio`, the named project's token is `project`,
 *    anything else is a 401, and nothing passes while no deploy token is configured;
 *  - every build route gets past its gate with the named project's token and answers 401 to
 *    another project's token and to the project's public READ token (a build also writes);
 *  - `projectReadClient` (layout doc, runtime, the two path-form file routes) reads a project
 *    with its build token and refuses another project's;
 *  - `GET /api/launcher/deploy-token?project=`: a publisher who can open the project gets its
 *    build token, anyone else a 403 that carries no token, and without `?project=` the answer is
 *    what it always was;
 *  - the token the endpoint hands out is the one the routes accept.
 * Replaced: Postgres (`db/index.ts`), the session lookup (`auth.ts`) and the two override tables.
 * Every `R2_*` variable is removed first, so a handler that gets past its gate fails on R2 rather
 * than reaching it. Which tree `/api/deploy` reads with a build token is in `check:deploy-read`.
 */
import { mock } from 'node:test';
import { isHttpError } from '@sveltejs/kit';
import { getTableName, type SQL } from 'drizzle-orm';
import { PgDialect, type PgTable } from 'drizzle-orm/pg-core';

for (const name of Object.keys(process.env)) if (name.startsWith('R2_')) delete process.env[name];
delete process.env.EDITOR_DOC_SECRET;

const DEPLOY = 'deploy-token-0123456789abcdef';

type ProjectRow = {
	key: string;
	name: string;
	clientKey: string | null;
	readToken: string | null;
	deletedAt: null;
	createdAt: Date;
};
const row = (key: string, clientKey: string | null, readToken: string | null): ProjectRow => ({
	key,
	name: key,
	clientKey,
	readToken,
	deletedAt: null,
	createdAt: new Date(0),
});
const PROJECTS = [
	row('borut', 'invisible_wall', 'READ_BORUT'),
	row('hotfruits', 'eagaming', 'READ_HOT'),
	row('cloud', null, null),
];
/** userId → the projects granted one by one, and the clients granted whole. */
const PROJECT_GRANTS: Record<string, string[]> = { 'u-borut': ['borut'], 'u-viewer': ['borut'] };
const CLIENT_GRANTS: Record<string, string[]> = { 'u-eagaming': ['eagaming'] };

let dbToken: string | undefined = DEPLOY;

const dialect = new PgDialect();
function rowsFor(table: PgTable, where: SQL | undefined): unknown[] {
	const name = getTableName(table);
	const { sql, params } = where ? dialect.sqlToQuery(where) : { sql: '', params: [] };
	if (name === 'app_settings')
		return params[0] === 'deployToken' && dbToken ? [{ value: dbToken }] : [];
	if (name === 'projects') {
		if (params.length === 0) return PROJECTS;
		if (!/"key" = \$1$/.test(sql)) throw new Error(`unexpected projects filter: ${sql}`);
		return PROJECTS.filter((p) => p.key === params[0]);
	}
	if (name === 'user_project_access')
		return (PROJECT_GRANTS[String(params[0])] ?? []).map((projectKey) => ({ projectKey }));
	if (name === 'user_client_access')
		return (CLIENT_GRANTS[String(params[0])] ?? []).map((clientKey) => ({ clientKey }));
	throw new Error(`fake db: no table ${name}`);
}
const fakeDb = {
	select: () => ({
		from: (table: PgTable) => {
			let where: SQL | undefined;
			const query = {
				where: (w: SQL) => ((where = w), query),
				orderBy: () => query,
				then: (resolve: (rows: unknown[]) => unknown, reject: (e: unknown) => unknown) =>
					Promise.resolve()
						.then(() => rowsFor(table, where))
						.then(resolve, reject),
			};
			return query;
		},
	}),
};

type Session = { id: string; role: string };
const SESSIONS: Record<string, Session> = {
	'tok-admin': { id: 'u-admin', role: 'admin' },
	'tok-borut': { id: 'u-borut', role: 'developer' },
	'tok-eagaming': { id: 'u-eagaming', role: 'developer' },
	'tok-viewer': { id: 'u-viewer', role: 'artist' },
};

const src = (rel: string) => new URL(`../src/${rel}`, import.meta.url).href;
mock.module(src('lib/server/db/index.ts'), { namedExports: { getDb: () => fakeDb } });
mock.module(src('lib/server/auth.ts'), {
	namedExports: { validateSession: async (raw: string | undefined) => SESSIONS[raw ?? ''] ?? null },
});
mock.module(src('lib/server/roleToolAccess.ts'), {
	namedExports: {
		getRoleOverrides: async (role: string) => (role === 'developer' ? { gamePublish: true } : {}),
	},
});
mock.module(src('lib/server/userToolAccess.ts'), {
	namedExports: { getToolOverrides: async () => ({}) },
});

const { deployTokenVerdict, requireBuildToken } = await import(src('lib/server/deployToken.ts'));
const { isProjectBuildToken, projectBuildToken } = await import(src('lib/server/buildToken.ts'));
const { projectReadClient } = await import(src('lib/server/projects.ts'));
const tokenRoute = await import(src('routes/api/launcher/deploy-token/+server.ts'));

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

// ── The token ──────────────────────────────────────────────────────────────────────────────────
const BORUT = projectBuildToken('borut', DEPLOY) as string;
const HOT = projectBuildToken('hotfruits', DEPLOY) as string;
check(
	'the same project and deploy token give the same token',
	projectBuildToken('borut', DEPLOY),
	BORUT,
);
check('two projects have different tokens', BORUT === HOT, false);
check(
	'another deploy token gives another token',
	projectBuildToken('borut', `${DEPLOY}x`) === BORUT,
	false,
);
check('it is not the deploy token', deployTokenVerdict(BORUT, DEPLOY), 'mismatch');
check('it does not contain the deploy token', BORUT.includes(DEPLOY), false);
check('it is one query-safe word', /^iwb1_[A-Za-z0-9_-]{43}$/.test(BORUT), true);
check(
	'a key that only differs in case is another project',
	projectBuildToken('Borut', DEPLOY) === BORUT,
	false,
);
check('its own project matches', isProjectBuildToken(BORUT, 'borut', DEPLOY), true);
check('another project does not', isProjectBuildToken(BORUT, 'hotfruits', DEPLOY), false);
check('no deploy token: nothing matches', isProjectBuildToken(BORUT, 'borut', undefined), false);
check(
	'no project: nothing matches',
	isProjectBuildToken(projectBuildToken('', DEPLOY), '', DEPLOY),
	false,
);
check('no token: nothing matches', isProjectBuildToken(null, 'borut', DEPLOY), false);

// ── requireBuildToken ──────────────────────────────────────────────────────────────────────────
type Gate = { status: number; message: string } | 'studio' | 'project';
async function gate(project: string, k: string | null): Promise<Gate> {
	const url = new URL('https://app.example/x');
	if (k !== null) url.searchParams.set('k', k);
	try {
		return await requireBuildToken(url, project, 'Thing is not configured.');
	} catch (e) {
		if (isHttpError(e)) return { status: e.status, message: e.body.message };
		throw e;
	}
}
const UNSET = { status: 503, message: 'Thing is not configured.' };
const WRONG = { status: 401, message: 'Invalid or missing token.' };

check('the deploy token is the studio scope', await gate('borut', DEPLOY), 'studio');
check('the deploy token spans a project with no row', await gate('nosuch', DEPLOY), 'studio');
check("the project's build token is the project scope", await gate('borut', BORUT), 'project');
check("another project's build token is a 401", await gate('borut', HOT), WRONG);
check('a build token for no project is a 401', await gate('', BORUT), WRONG);
check('a build-token prefix is a 401', await gate('borut', BORUT.slice(0, 20)), WRONG);
check('the public read token is a 401', await gate('borut', 'READ_BORUT'), WRONG);
check('no ?k= is a 401', await gate('borut', null), WRONG);
check('an empty ?k= is a 401', await gate('borut', ''), WRONG);
dbToken = undefined;
check('unset: 503 for the deploy token', await gate('borut', DEPLOY), UNSET);
check('unset: 503 for a build token minted before', await gate('borut', BORUT), UNSET);
process.env.EDITOR_DOC_SECRET = DEPLOY;
check('the env fallback derives the same build token', await gate('borut', BORUT), 'project');
delete process.env.EDITOR_DOC_SECRET;
dbToken = `${DEPLOY}-rotated`;
check('a rotated deploy token retires every build token', await gate('borut', BORUT), WRONG);
dbToken = DEPLOY;

// ── projectReadClient ──────────────────────────────────────────────────────────────────────────
check(
	'the build token reads its project',
	await projectReadClient('borut', BORUT),
	'invisible_wall',
);
check('and not another project', await projectReadClient('hotfruits', BORUT), null);
check('nor a key with no row', await projectReadClient('nosuch', BORUT), null);
check(
	'the read token still reads',
	await projectReadClient('borut', 'READ_BORUT'),
	'invisible_wall',
);
check('the deploy token still reads', await projectReadClient('hotfruits', DEPLOY), 'eagaming');
dbToken = undefined;
check(
	'deploy token unset: a build token reads nothing',
	await projectReadClient('borut', BORUT),
	null,
);
dbToken = DEPLOY;

// ── Every build route ──────────────────────────────────────────────────────────────────────────
/** route → how it takes the project (`bare` key, or `/api/deploy`'s `<client>/<project>`). */
const ROUTES: Record<string, 'bare' | 'client/project'> = {
	'api/deploy/+server.ts': 'client/project',
	'api/editor/export-art/+server.ts': 'bare',
	'api/editor/export-boot/+server.ts': 'bare',
	'api/editor/export-cinematics/+server.ts': 'bare',
	'api/editor/export-clips/+server.ts': 'bare',
	'api/editor/export-effects/+server.ts': 'bare',
	'api/editor/export-flow/+server.ts': 'bare',
	'api/editor/export-fonts/+server.ts': 'bare',
	'api/editor/export-shaders/+server.ts': 'bare',
	'api/editor/export-sounds/+server.ts': 'bare',
	'api/editor/export-symbols/+server.ts': 'bare',
	'api/editor/symbol-defaults/+server.ts': 'bare',
	'api/game-config/doc/+server.ts': 'bare',
	'api/launcher/publish-check/+server.ts': 'bare',
	'api/localization/strings/+server.ts': 'bare',
	'api/win-text/doc/+server.ts': 'bare',
};

type Outcome = number | 'passed-the-gate';
async function call(
	handler: (e: never) => unknown,
	project: string,
	k: string,
	params: Record<string, string> = {},
): Promise<Outcome> {
	const url = new URL('https://app.example/x');
	url.searchParams.set('project', project);
	url.searchParams.set('k', k);
	const event = {
		request: new Request(url, { method: 'POST', body: '{}' }),
		url,
		params,
		locals: {},
		cookies: { get: () => undefined },
		getClientAddress: () => '127.0.0.1',
		setHeaders: () => {},
		fetch,
	};
	try {
		const res = await handler(event as never);
		if (res instanceof Response && (res.status === 401 || res.status === 503)) return res.status;
		return 'passed-the-gate';
	} catch (e) {
		if (isHttpError(e) && (e.status === 401 || e.status === 503)) return e.status;
		return 'passed-the-gate';
	}
}

const quiet = { error: console.error, warn: console.warn };
async function routeChecks(
	label: string,
	handler: (e: never) => unknown,
	form: 'bare' | 'client/project',
	params: Record<string, string> = {},
): Promise<void> {
	const named = (key: string, client: string) => (form === 'bare' ? key : `${client}/${key}`);
	console.error = console.warn = () => {};
	const own = await call(handler, named('borut', 'invisible_wall'), BORUT, params);
	const other = await call(handler, named('hotfruits', 'eagaming'), BORUT, params);
	const read = await call(handler, named('borut', 'invisible_wall'), 'READ_BORUT', params);
	const studio = await call(handler, named('hotfruits', 'eagaming'), DEPLOY, params);
	dbToken = undefined;
	const unset = await call(handler, named('borut', 'invisible_wall'), BORUT, params);
	dbToken = DEPLOY;
	({ error: console.error, warn: console.warn } = quiet);
	check(`${label}: the project's build token gets past`, own, 'passed-the-gate');
	check(`${label}: another project's build token is a 401`, other, 401);
	check(`${label}: the public read token is a 401`, read, 401);
	check(`${label}: the deploy token still gets past`, studio, 'passed-the-gate');
	check(`${label}: nothing passes while the deploy token is unset`, unset, 503);
}

for (const [path, form] of Object.entries(ROUTES)) {
	const mod = (await import(src(`routes/${path}`))) as Record<string, unknown>;
	const handlers = ['GET', 'POST', 'PUT'].filter((m) => typeof mod[m] === 'function');
	check(`${path} exports a handler`, handlers.length > 0, true);
	for (const method of handlers)
		await routeChecks(`${method} ${path}`, mod[method] as (e: never) => unknown, form);
}
const assetRoute = (await import(src('routes/api/editor/export/[asset]/+server.ts'))) as {
	POST: (e: never) => unknown;
};
for (const path of Object.keys(ROUTES)) {
	const asset = /^api\/editor\/export-(\w+)\//.exec(path)?.[1];
	if (asset)
		await routeChecks(`POST api/editor/export/${asset}`, assetRoute.POST, 'bare', { asset });
}

// ── GET /api/launcher/deploy-token ─────────────────────────────────────────────────────────────
type Answer = { status: number; body: Record<string, unknown>; noStore: boolean };
async function ask(session: string | null, query = ''): Promise<Answer> {
	const url = new URL(`https://app.example/api/launcher/deploy-token${query}`);
	const headers: Record<string, string> = session ? { authorization: `Bearer ${session}` } : {};
	const res: Response = await tokenRoute.GET({
		request: new Request(url, { headers }),
		url,
	} as never);
	return {
		status: res.status,
		body: (await res.json()) as Record<string, unknown>,
		noStore: res.headers.get('cache-control') === 'no-store',
	};
}
const refused = (a: Answer) => ({ status: a.status, token: 'token' in a.body, noStore: a.noStore });
const REFUSED = { status: 403, token: false, noStore: true };

check(
	'a publisher gets the build token of a project granted to them',
	await ask('tok-borut', '?project=borut'),
	{ status: 200, body: { token: BORUT, scope: 'project', project: 'borut' }, noStore: true },
);
check(
	'a publisher granted a client gets the build token of its project',
	(await ask('tok-eagaming', '?project=hotfruits')).body,
	{ token: HOT, scope: 'project', project: 'hotfruits' },
);
check(
	'an admin gets the build token of any project',
	(await ask('tok-admin', '?project=hotfruits')).body.token,
	HOT,
);
check(
	'a project the publisher cannot open is a 403 with no token',
	refused(await ask('tok-borut', '?project=hotfruits')),
	REFUSED,
);
check(
	'a project with no row is a 403 with no token',
	refused(await ask('tok-borut', '?project=nosuch')),
	REFUSED,
);
check(
	'a key that only differs in case is not the project',
	refused(await ask('tok-borut', '?project=Borut')),
	REFUSED,
);
check(
	'a user without the publish capability is a 403, project or not',
	[refused(await ask('tok-viewer', '?project=borut')), refused(await ask('tok-viewer'))],
	[REFUSED, REFUSED],
);
check('no session is a 401', refused(await ask(null, '?project=borut')), {
	status: 401,
	token: false,
	noStore: true,
});
check('without ?project= the answer is the deploy token, as before', await ask('tok-borut'), {
	status: 200,
	body: { token: DEPLOY },
	noStore: true,
});
check('an empty ?project= is the same as none', (await ask('tok-borut', '?project=')).body, {
	token: DEPLOY,
});
dbToken = undefined;
check(
	'deploy token unset: a 404 with no token',
	refused(await ask('tok-borut', '?project=borut')),
	{
		status: 404,
		token: false,
		noStore: true,
	},
);
check(
	'deploy token unset: a project the caller cannot open is still a 403',
	refused(await ask('tok-borut', '?project=hotfruits')),
	REFUSED,
);
dbToken = DEPLOY;

// ── What the endpoint hands out is what the routes take ────────────────────────────────────────
const handed = String((await ask('tok-borut', '?project=borut')).body.token);
check('the handed token passes the gate for its project', await gate('borut', handed), 'project');
check('and for no other project', await gate('hotfruits', handed), WRONG);

console.log();
if (failures) {
	console.error(`${failures} of ${checks} project-build-token checks FAILED`);
	process.exit(1);
}
console.log(`all ${checks} project-build-token checks pass`);
