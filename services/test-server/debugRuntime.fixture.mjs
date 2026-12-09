/**
 * The debug build of a runtime release (`_runtime/<id>@<version>/_debug/`), over the REAL server
 * (`TEST_SERVER_LOCAL`), offline:
 *
 *   - a player boot is served the release itself, and none of the debug build's files;
 *   - an authoring boot (`ie_authoring=1`) is sent to `/<gameKey>/_debug/`, query kept, which serves
 *     the debug build, its chunks immutable;
 *   - a release built without one keeps every boot on the release, `_debug/` included;
 *   - a desktop game (no runtime) is never redirected.
 *
 *     node services/test-server/debugRuntime.fixture.mjs
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = fileURLToPath(new URL('./server.mjs', import.meta.url));
const IMMUTABLE = 'public, max-age=31536000, immutable';

let failures = 0;
const check = (name, ok, detail = '') => {
	console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `  — ${detail}`}`);
	if (!ok) failures += 1;
};

const writeBuild = (dir, marker) => {
	mkdirSync(join(dir, '_app/immutable'), { recursive: true });
	writeFileSync(
		join(dir, 'index.html'),
		`<!doctype html><script>import("./_app/immutable/bundle.${marker}.js")</script><!-- ${marker} -->`,
	);
	writeFileSync(join(dir, `_app/immutable/bundle.${marker}.js`), `export const m = '${marker}';\n`);
};

const work = mkdtempSync(join(tmpdir(), 'ie-test-server-debug-'));
const RUNTIME_GAME = 'rtgame';
const DESKTOP_GAME = 'dtgame';
mkdirSync(join(work, '_runtime/lines'), { recursive: true });
writeBuild(join(work, '_runtime/lines@a'), 'A');
writeBuild(join(work, '_runtime/lines@a/_debug'), 'ADEBUG');
writeBuild(join(work, '_runtime/lines@b'), 'B');
writeBuild(join(work, DESKTOP_GAME), 'D');
const point = (version) =>
	writeFileSync(join(work, '_runtime/lines/current.json'), JSON.stringify({ version }));
point('a');
writeFileSync(
	join(work, 'games.json'),
	JSON.stringify({
		games: {
			[RUNTIME_GAME]: { name: 'Runtime game', protocol: 'lines', runtime: 'lines' },
			[DESKTOP_GAME]: { name: 'Desktop game', protocol: 'lines' },
		},
	}),
);

const port = await new Promise((resolve) => {
	const probe = createServer().listen(0, '127.0.0.1', () => {
		const { port: free } = probe.address();
		probe.close(() => resolve(free));
	});
});
const env = Object.fromEntries(
	Object.entries(process.env).filter(([k]) => !k.startsWith('R2_') && k !== 'TEST_SERVER_SECRET'),
);
const server = spawn(process.execPath, [SERVER], {
	env: { ...env, PORT: String(port), TEST_SERVER_LOCAL: work },
	stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
server.stdout.on('data', (d) => (log += d));
server.stderr.on('data', (d) => (log += d));
const ORIGIN = `http://127.0.0.1:${port}`;
const get = (path) => fetch(`${ORIGIN}${path}`, { redirect: 'manual' }).catch(() => null);
const text = async (path) => {
	const res = await get(path);
	return res?.ok ? await res.text() : `${res?.status}`;
};
const serving = async (path, marker) => {
	for (let i = 0; i < 200; i++) {
		if ((await text(path)).includes(`<!-- ${marker} -->`)) return true;
		await new Promise((r) => setTimeout(r, 50));
	}
	return false;
};
const lastHydrateAt = async () =>
	(await (await fetch(`${ORIGIN}/healthz`)).json()).lastHydrate?.at ?? 0;
const refresh = async () => {
	const before = await lastHydrateAt();
	await fetch(`${ORIGIN}/refresh`, { method: 'POST' });
	for (let i = 0; i < 400 && (await lastHydrateAt()) <= before; i++)
		await new Promise((r) => setTimeout(r, 25));
};

try {
	check('the server boots', await serving(`/${RUNTIME_GAME}/`, 'A'), log.slice(-600));

	check(
		'a player boot is served the release',
		(await text(`/${RUNTIME_GAME}/?runtime=1`)).includes('<!-- A -->'),
	);
	check(
		"the release does not serve the debug build's chunks",
		(await get(`/${RUNTIME_GAME}/_app/immutable/bundle.ADEBUG.js`))?.status === 404,
	);

	const authoring = await get(`/${RUNTIME_GAME}/?runtime=1&ie_authoring=1`);
	check(
		'an authoring boot is sent to /<gameKey>/_debug/, query kept',
		authoring?.status === 302 &&
			authoring.headers.get('location') === `/${RUNTIME_GAME}/_debug/?runtime=1&ie_authoring=1`,
		`${authoring?.status} ${authoring?.headers.get('location')}`,
	);
	const shell = await get(`/${RUNTIME_GAME}/_debug/?runtime=1&ie_authoring=1`);
	check(
		'/<gameKey>/_debug/ serves the debug build',
		shell?.ok && (await shell.text()).includes('<!-- ADEBUG -->'),
	);
	check(
		'…and names it',
		shell?.headers.get('x-runtime-release') === 'lines@a/_debug',
		`${shell?.headers.get('x-runtime-release')}`,
	);
	check('…its shell no-store', /no-store/.test(shell?.headers.get('cache-control') ?? ''));
	const chunk = await get(`/${RUNTIME_GAME}/_debug/_app/immutable/bundle.ADEBUG.js`);
	check(
		'…its chunks immutable',
		chunk?.status === 200 && chunk.headers.get('cache-control') === IMMUTABLE,
		`${chunk?.status}`,
	);
	const bare = await get(`/${RUNTIME_GAME}/_debug?ie_authoring=1`);
	check(
		'a bare /<gameKey>/_debug answers 301 to the folder',
		bare?.status === 301 &&
			bare.headers.get('location') === `/${RUNTIME_GAME}/_debug/?ie_authoring=1`,
		`${bare?.status} ${bare?.headers.get('location')}`,
	);

	check(
		'a desktop game is never redirected',
		(await text(`/${DESKTOP_GAME}/?ie_authoring=1`)).includes('<!-- D -->'),
	);

	point('b');
	await refresh();
	check(
		'the pointer moves to a release without a debug build',
		await serving(`/${RUNTIME_GAME}/`, 'B'),
	);
	check(
		'an authoring boot then stays on the release',
		(await text(`/${RUNTIME_GAME}/?ie_authoring=1`)).includes('<!-- B -->'),
	);
	check(
		'…and /<gameKey>/_debug/ serves the release too',
		(await text(`/${RUNTIME_GAME}/_debug/`)).includes('<!-- B -->'),
	);
} finally {
	server.kill();
	rmSync(work, { recursive: true, force: true });
}

if (failures) {
	console.error(`\n${failures} check(s) failed`);
	process.exit(1);
}
console.log('\ntest-server debug runtime: all checks passed');
