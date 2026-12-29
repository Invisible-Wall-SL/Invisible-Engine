/**
 * Whose projects and games a desktop publish may touch (permissions audit 2026-12-18, A2 + A3: the
 * three publish routes checked the `gamePublish` capability and nothing about the project):
 *   pnpm --filter launcher-api check:publish-access
 *
 * Runs the REAL handlers of `api/launcher/projects` (POST), `api/launcher/register-game` and
 * `api/launcher/game-upload` (PUT, POST, GET), with the real `launcherAuth.ts`, `launcherGates.ts`,
 * `accessRules.ts` and `publishAccess.ts`. Replaced boundaries: the session lookup, the override
 * rows (they grant `gamePublish` to the `developer` role, the grant this gate exists for), and the
 * stores (`projects.ts`, `clients.ts`, `games.ts`, the bundle relay, the manifest pin, the purge),
 * which answer from tables the test owns and record every write.
 *
 * The contract: an admin does everything it did before. A non-admin publisher
 *  - updates the setup of a project they can access, and only under the client it is already in;
 *  - creates a project only under a client they hold a grant for (or unassigned), and never
 *    creates the client;
 *  - writes, commits, lists and registers a game key only when its card is not scoped to a
 *    project they cannot access.
 * Every refusal is a 403 and writes nothing.
 */
import { mock } from 'node:test';

type ProjectRow = { name: string; clientKey: string | null; profile: unknown; deleted: boolean };
type GameRow = { key: string; name: string; url: string; projectKey: string | null };

const projects = new Map<string, ProjectRow>();
const clients = new Set<string>();
const games = new Map<string, GameRow>();
const bundleWrites: string[] = [];
const bundleReads: string[] = [];
const grants: Record<string, { projects: string[]; clients: string[] }> = {
	pub: { projects: ['solo'], clients: ['acme'] },
};
const sessions: Record<string, { id: string; email: string; name: null; role: string }> = {
	'admin-token': { id: 'admin', email: 'a@test', name: null, role: 'admin' },
	'pub-token': { id: 'pub', email: 'p@test', name: null, role: 'developer' },
	'artist-token': { id: 'artist', email: 'r@test', name: null, role: 'artist' },
};

function reset(): void {
	projects.clear();
	clients.clear();
	games.clear();
	bundleWrites.length = 0;
	bundleReads.length = 0;
	for (const client of ['acme', 'rival']) clients.add(client);
	const project = (key: string, clientKey: string | null, deleted = false) =>
		projects.set(key, { name: key, clientKey, profile: null, deleted });
	project('cloud', null);
	project('own', 'acme');
	project('solo', 'rival');
	project('theirs', 'rival');
	project('gone', 'acme', true);
	const game = (key: string, projectKey: string | null) =>
		games.set(key, { key, name: key, url: `https://games.test/${key}/`, projectKey });
	game('owngame', 'own');
	game('theirgame', 'theirs');
	game('gonegame', 'gone');
	game('globalgame', null);
}

const live = (key: string): ProjectRow | undefined => {
	const row = projects.get(key);
	return row && !row.deleted ? row : undefined;
};
const canAccess = (userId: string, role: string, key: string): boolean => {
	const row = live(key);
	if (!row) return false;
	if (role === 'admin' || key === 'cloud') return true;
	const mine = grants[userId] ?? { projects: [], clients: [] };
	return (
		mine.projects.includes(key) || (row.clientKey !== null && mine.clients.includes(row.clientKey))
	);
};

const server = (path: string): string => new URL(`../src/lib/server/${path}`, import.meta.url).href;
mock.module(server('auth.ts'), {
	namedExports: { validateSession: async (raw: string | undefined) => sessions[raw ?? ''] ?? null },
});
mock.module(server('roleToolAccess.ts'), {
	namedExports: {
		getRoleOverrides: async (role: string) => (role === 'developer' ? { gamePublish: true } : {}),
	},
});
mock.module(server('userToolAccess.ts'), { namedExports: { getToolOverrides: async () => ({}) } });
mock.module(server('projects.ts'), {
	namedExports: {
		DEFAULT_PROJECT_KEY: 'cloud',
		isValidProjectKey: (key: string) => /^[a-z0-9_-]+$/.test(key),
		accessibleProjectsWithClient: async () => [],
		projectExists: async (key: string) => live(key) !== undefined,
		projectKeyTaken: async (key: string) => projects.has(key),
		projectClientKey: async (key: string) => projects.get(key)?.clientKey ?? null,
		canAccessProject: async (userId: string, role: string, key: string) =>
			canAccess(userId, role, key),
		createProject: async (key: string, name: string, clientKey: string | null) => {
			projects.set(key, { name, clientKey, profile: null, deleted: false });
		},
		renameProject: async (key: string, name: string) => {
			projects.get(key)!.name = name;
		},
		setLauncherProfile: async (key: string, profile: unknown) => {
			projects.get(key)!.profile = profile;
		},
		getOrMintReadToken: async () => 'read-token',
	},
});
mock.module(server('clients.ts'), {
	namedExports: {
		isValidClientKey: (key: string) => /^[a-z0-9_-]+$/.test(key),
		clientExists: async (key: string) => clients.has(key),
		clientGrantsOf: async (userId: string) => grants[userId]?.clients ?? [],
		createClient: async (key: string) => {
			clients.add(key);
		},
	},
});
mock.module(server('projectMove.ts'), {
	namedExports: {
		ProjectMoveError: class extends Error {},
		moveProjectToClient: async (key: string, clientKey: string | null) => {
			projects.get(key)!.clientKey = clientKey;
		},
	},
});
mock.module(server('games.ts'), {
	namedExports: {
		isValidGameKey: (key: string) => /^[a-z0-9_-]+$/.test(key),
		isValidGameUrl: (url: string) => url.startsWith('https://'),
		isOnlineRuntimeGameUrl: (url: string) => url.includes('runtime=1'),
		getGame: async (key: string) => games.get(key),
		createGame: async (key: string, name: string, url: string, projectKey: string | null) => {
			games.set(key, { key, name, url, projectKey });
		},
		setGameUrl: async (key: string, url: string) => {
			games.get(key)!.url = url;
		},
		renameGame: async (key: string, name: string) => {
			games.get(key)!.name = name;
		},
		setGameProject: async (key: string, projectKey: string | null) => {
			games.get(key)!.projectKey = projectKey;
		},
		setGameBuildInfo: async () => undefined,
	},
});
mock.module(server('gameBundleRelay.ts'), {
	namedExports: {
		relayFileLimitBytes: () => 1024,
		relayBundleFile: async (key: string, path: string) => {
			bundleWrites.push(`put ${key}/${path}`);
			return { key, path, bytes: 1 };
		},
		commitBundlePublish: async ({ key }: { key: string }) => {
			bundleWrites.push(`commit ${key}`);
			return { key, files: 1, pruned: 0 };
		},
		listRelayedFiles: async (key: string) => {
			bundleReads.push(key);
			return [{ path: 'index.html', size: 1, md5: '' }];
		},
		onlineRuntimeOf: async () => null,
	},
});
mock.module(server('testServerManifest.ts'), {
	namedExports: {
		isMockProtocol: (value: unknown) => value === 'lines',
		pinTestServerGameToProject: async () => 'already-pinned',
	},
});
mock.module(server('testServerRefresh.ts'), {
	namedExports: { postTestServerRefresh: async () => new Response(null, { status: 202 }) },
});
mock.module(server('cfPurge.ts'), {
	namedExports: { purgeGameCache: async () => ({ ok: true, purged: 0 }) },
});
mock.module(server('gameKinds.ts'), {
	namedExports: { selectableGameKinds: async () => [{ id: 'lines' }] },
});

const setupRoute = await import('../src/routes/api/launcher/projects/+server.ts');
const registerRoute = await import('../src/routes/api/launcher/register-game/+server.ts');
const uploadRoute = await import('../src/routes/api/launcher/game-upload/+server.ts');

type Handler = (event: never) => Response | Promise<Response>;
async function call(
	handler: Handler,
	method: string,
	token: string | null,
	query: string,
	body?: unknown,
): Promise<number> {
	const url = new URL(`https://launcher.test/api${query}`);
	const request = new Request(url, {
		method,
		headers: token ? { authorization: `Bearer ${token}` } : {},
		body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body),
	});
	try {
		return (await handler({ request, url } as never)).status;
	} catch (e) {
		const http = e as { status?: number };
		if (typeof http.status !== 'number') throw e;
		return http.status;
	}
}

const setup = (token: string | null, key: string, clientKey: string | null, name = 'Renamed') =>
	call(setupRoute.POST as Handler, 'POST', token, '/launcher/projects', {
		key,
		name,
		...(clientKey === null ? {} : { clientKey }),
		profile: { by: token },
	});
const register = (token: string | null, key: string, project: string) =>
	call(registerRoute.POST as Handler, 'POST', token, '/launcher/register-game', {
		key,
		name: 'Registered',
		url: `https://games.test/new/${key}/`,
		project,
	});
const put = (token: string | null, key: string) =>
	call(
		uploadRoute.PUT as Handler,
		'PUT',
		token,
		`/launcher/game-upload?key=${key}&path=index.html`,
		new Uint8Array([1]),
	);
const commit = (token: string | null, key: string) =>
	call(uploadRoute.POST as Handler, 'POST', token, `/launcher/game-upload?key=${key}`, {
		name: 'Game',
		protocol: 'lines',
		files: ['index.html'],
	});
const list = (token: string | null, key: string) =>
	call(
		uploadRoute.GET as Handler,
		'GET',
		token,
		`/launcher/game-upload${key ? `?key=${key}` : ''}`,
	);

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
const snapshot = (): string =>
	JSON.stringify([[...projects], [...clients], [...games], bundleWrites, bundleReads]);
/** A refusal: the status, and that no table or bundle changed. */
async function refused(label: string, attempt: () => Promise<number>, status = 403): Promise<void> {
	const before = snapshot();
	check(label, await attempt(), status);
	check(`${label}: nothing written or read`, snapshot(), before);
}

const ADMIN = 'admin-token';
const PUB = 'pub-token';

// ── POST /api/launcher/projects (A2) ────────────────────────────────────────────────────────────
reset();
await refused('setup: no session is 401', () => setup(null, 'own', 'acme'), 401);
await refused('setup: no gamePublish is 403', () => setup('artist-token', 'own', 'acme'));
await refused("setup: another client's project is refused", () => setup(PUB, 'theirs', 'rival'));
await refused("setup: another client's project cannot be taken over", () =>
	setup(PUB, 'theirs', 'acme'),
);
await refused('setup: an accessible project cannot be moved to another client', () =>
	setup(PUB, 'own', 'rival'),
);
await refused('setup: an accessible project cannot be unassigned', () => setup(PUB, 'own', null));
await refused('setup: a new project under an ungranted client is refused', () =>
	setup(PUB, 'fresh', 'rival'),
);
await refused('setup: a non-admin publish does not create a client', () =>
	setup(PUB, 'fresh', 'newco'),
);

check('setup: an accessible project is updated', await setup(PUB, 'own', 'acme'), 200);
check('setup: … renamed, profile stored, client kept', projects.get('own'), {
	name: 'Renamed',
	clientKey: 'acme',
	profile: { by: PUB },
	deleted: false,
});
check('setup: a project grant alone is enough to update', await setup(PUB, 'solo', 'rival'), 200);
check('setup: a new project under a granted client', await setup(PUB, 'fresh', 'acme'), 200);
check('setup: … lands under that client', projects.get('fresh')?.clientKey, 'acme');
check('setup: a new unassigned project', await setup(PUB, 'loose', null), 200);
check('setup: a deleted key still answers 409', await setup(PUB, 'gone', 'acme'), 409);

reset();
check("setup: an admin updates any client's project", await setup(ADMIN, 'theirs', 'rival'), 200);
check('setup: an admin moves a project', await setup(ADMIN, 'theirs', 'acme'), 200);
check('setup: … and it moved', projects.get('theirs')?.clientKey, 'acme');
check('setup: an admin unassigns a project', await setup(ADMIN, 'own', null), 200);
check('setup: an admin creates under a new client', await setup(ADMIN, 'fresh', 'newco'), 200);
check('setup: … creating the client', clients.has('newco'), true);

// ── POST /api/launcher/register-game (A3) ───────────────────────────────────────────────────────
reset();
await refused("register: another project's card cannot be re-pointed", () =>
	register(PUB, 'theirgame', 'own'),
);
await refused("register: a deleted project's card stays its own", () =>
	register(PUB, 'gonegame', 'own'),
);
await refused('register: the target project needs access too', () =>
	register(PUB, 'owngame', 'theirs'),
);
check("register: the caller's own card is updated", await register(PUB, 'owngame', 'own'), 200);
check('register: … with the new url', games.get('owngame')?.url, 'https://games.test/new/owngame/');
check('register: a new key is created', await register(PUB, 'newgame', 'own'), 200);
check(
	'register: a global card is not bound to a project',
	await register(PUB, 'globalgame', 'own'),
	200,
);
check(
	"register: an admin re-points any project's card",
	await register(ADMIN, 'theirgame', 'own'),
	200,
);
check('register: … and it moved', games.get('theirgame')?.projectKey, 'own');
check(
	"register: an admin re-points a deleted project's card",
	await register(ADMIN, 'gonegame', 'own'),
	200,
);

// ── PUT / POST / GET /api/launcher/game-upload (A3) ─────────────────────────────────────────────
reset();
await refused("upload: another project's bundle is not written", () => put(PUB, 'theirgame'));
await refused("upload: another project's bundle is not committed or pruned", () =>
	commit(PUB, 'theirgame'),
);
await refused("upload: another project's bundle is not listed", () => list(PUB, 'theirgame'));
await refused('upload: no session is 401', () => put(null, 'owngame'), 401);
await refused('upload: no gamePublish is 403', () => put('artist-token', 'owngame'));

check("upload: the caller's own game is written", await put(PUB, 'owngame'), 200);
check("upload: the caller's own game is committed", await commit(PUB, 'owngame'), 200);
check("upload: the caller's own game is listed", await list(PUB, 'owngame'), 200);
check('upload: a key with no card yet is written', await put(PUB, 'newgame'), 200);
check('upload: the limits need no key', await list(PUB, ''), 200);
check("upload: an admin writes any project's game", await put(ADMIN, 'theirgame'), 200);
check("upload: an admin commits any project's game", await commit(ADMIN, 'theirgame'), 200);
check("upload: an admin lists any project's game", await list(ADMIN, 'theirgame'), 200);
check('upload: every write that happened was allowed', bundleWrites, [
	'put owngame/index.html',
	'commit owngame',
	'put newgame/index.html',
	'put theirgame/index.html',
	'commit theirgame',
]);

if (failures) {
	console.error(`publish-access: ${failures} of ${checks} checks FAILED`);
	process.exit(1);
}
console.log(`publish-access: ${checks} checks ok`);
