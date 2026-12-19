/**
 * Whose components `GET /api/editor/components/all` hands out (permissions audit 2026-12-18, H1:
 * the gallery listing returned every project's components to any holder of the `editor` tool):
 *   pnpm --filter launcher-api check:components-all-scope
 *
 * Runs the REAL route handler and `listAllComponents` over an in-memory R2. Replaced boundaries:
 * `r2.ts`, and `projects.ts` `accessibleProjects`, which answers from a grant table the test owns
 * (the real one is `check-project-scope.ts`).
 *
 * The contract: an admin gets every project's components; anyone else gets the shared library
 * plus the projects they can access and nothing of any other project — matched on the stored
 * folder segment (`r2Slug`), so a key with capitals or a dash still matches its own folder; no
 * session ⇒ 401, no `editor` tool ⇒ 403.
 */
import { mock } from 'node:test';

const bucket = new Map<string, string>();
const reads: string[] = [];
const server = (path: string): string => new URL(`../src/lib/server/${path}`, import.meta.url).href;
mock.module(server('r2.ts'), {
	namedExports: {
		ConflictError: class ConflictError extends Error {},
		precondition: () => undefined,
		putObjectText: async () => '"e"',
		getObjectTextWithEtag: async (key: string) => {
			const text = bucket.get(key);
			return text === undefined ? null : { text, etag: '"e"' };
		},
		getObjectText: async (key: string) => {
			reads.push(key);
			return bucket.get(key) ?? null;
		},
		headObject: async () => null,
		copyObject: async () => false,
		deleteObject: async () => undefined,
		deleteObjects: async () => undefined,
		listAllObjects: async (prefix: string) =>
			[...bucket.keys()]
				.filter((key) => key.startsWith(prefix))
				.map((key) => ({ key, size: 0, lastModified: 0 })),
		listAllKeys: async (prefix: string) => [...bucket.keys()].filter((k) => k.startsWith(prefix)),
		listObjects: async () => ({ keys: [], prefixes: [] }),
		jsonBaseEtag: () => undefined,
		formBaseEtag: () => undefined,
		objectExists: async (key: string) => bucket.has(key),
	},
});
mock.module(server('rig.ts'), { namedExports: { loadSharedSkeletonIndex: async () => [] } });

const PROJECTS = ['Alpha-Game', 'beta', 'gamma'];
const grants: Record<string, string[]> = { artist: ['Alpha-Game'], nobody: [] };
mock.module(server('projects.ts'), {
	namedExports: {
		DEFAULT_PROJECT_KEY: 'cloud',
		projectClientKey: async () => 'client',
		accessibleProjects: async (userId: string, role: string) =>
			(role === 'admin' ? PROJECTS : (grants[userId] ?? [])).map((key) => ({ key })),
	},
});
let editorRoles = new Set(['admin', 'artist']);
mock.module(server('roleToolAccess.ts'), { namedExports: { getRoleOverrides: async () => ({}) } });
mock.module(server('userToolAccess.ts'), { namedExports: { getToolOverrides: async () => ({}) } });
mock.module(new URL('../src/lib/roles.ts', import.meta.url).href, {
	namedExports: {
		roleHasTool: (role: string, tool: string) => tool === 'editor' && editorRoles.has(role),
		roleHasCapability: () => false,
		COMPONENT_PUBLISH_CAPABILITY: 'componentPublish',
	},
});

const { projectComponentKey, editorComponentKey } =
	await import('../src/lib/server/projectPaths.ts');
const route = await import('../src/routes/api/editor/components/all/+server.ts');

const { SEGMENTED_COUNTER_SEGMENT_DEF } = await import('engine-layout');
const def = (id: string) => JSON.stringify({ ...SEGMENTED_COUNTER_SEGMENT_DEF, id });
bucket.set(editorComponentKey('SharedBadge'), def('SharedBadge'));
for (const project of PROJECTS) {
	bucket.set(projectComponentKey(project, `Of_${project}`), def(`Of_${project}`));
}

type RouteEvent = Parameters<typeof route.GET>[0];
async function listAs(
	user: { id: string; role: string } | null,
): Promise<{ status: number; ids: string[] }> {
	reads.length = 0;
	try {
		const res = await route.GET({ locals: { user } } as unknown as RouteEvent);
		const rows = (await res.json()) as { def: { id: string } }[];
		return { status: res.status, ids: rows.map((row) => row.def.id).sort() };
	} catch (e) {
		const http = e as { status?: number };
		if (typeof http.status !== 'number') throw e;
		return { status: http.status, ids: [] };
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

check('the fixture stores all four components', bucket.size, 4);
check(
	'an admin lists every project and the shared library',
	await listAs({ id: 'a', role: 'admin' }),
	{
		status: 200,
		ids: ['Of_Alpha-Game', 'Of_beta', 'Of_gamma', 'SharedBadge'],
	},
);
check(
	'a non-admin lists the shared library and only the granted project',
	await listAs({ id: 'artist', role: 'artist' }),
	{ status: 200, ids: ['Of_Alpha-Game', 'SharedBadge'] },
);
check(
	'a project outside the caller reach is never read',
	reads.filter((key) => /editor\/(beta|gamma)\//.test(key)),
	[],
);
check(
	'a non-admin with no project lists the shared library alone',
	await listAs({ id: 'nobody', role: 'artist' }),
	{
		status: 200,
		ids: ['SharedBadge'],
	},
);
check('no session is 401', (await listAs(null)).status, 401);
editorRoles = new Set(['admin']);
check('no editor tool is 403', (await listAs({ id: 'artist', role: 'artist' })).status, 403);

if (failures) {
	console.error(`components-all-scope: ${failures} of ${checks} checks FAILED`);
	process.exit(1);
}
console.log(`components-all-scope: ${checks} checks ok`);
