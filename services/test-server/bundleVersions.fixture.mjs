/**
 * Which folder the test server serves a desktop game from, over the REAL server
 * (`TEST_SERVER_LOCAL`), offline, in a few seconds:
 *
 *   - an entry with `bundleVersion` is served from `<key>@<version>/`, never from `<key>/` — so a
 *     folder being uploaded, or left half uploaded, is not what a `/refresh` reads;
 *   - a new version folder is not served until the entry names it, and then it is, whole;
 *   - an entry with no `bundleVersion` (a build published in place) is served from `<key>/`;
 *   - an entry naming a version that is not there keeps the build already in memory;
 *   - an invalid `bundleVersion` is ignored.
 *
 * The publisher's half (what writes the folder and the entry) is the launcher's
 * `check:game-bundle-versions`.
 *
 *     node services/test-server/bundleVersions.fixture.mjs
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = fileURLToPath(new URL('./server.mjs', import.meta.url));

let failures = 0;
const check = (name, ok, detail = '') => {
	console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `  — ${detail}`}`);
	if (!ok) failures += 1;
};

const work = mkdtempSync(join(tmpdir(), 'ie-test-server-bundle-versions-'));
/** A build: a shell carrying `marker`, and one asset named after it. */
const writeBuild = (folder, marker, { shell = true } = {}) => {
	mkdirSync(join(work, folder, 'assets'), { recursive: true });
	if (shell) writeFileSync(join(work, folder, 'index.html'), `<!doctype html><!-- ${marker} -->`);
	writeFileSync(join(work, folder, `assets/${marker}.json`), '{}');
};
const IN_PLACE = 'legacy';
const VERSIONED = 'vgame';
const BROKEN = 'badver';
const entries = {
	[IN_PLACE]: { name: 'In place', protocol: 'lines' },
	[VERSIONED]: { name: 'Versioned', protocol: 'lines', bundleVersion: 'v1' },
	[BROKEN]: { name: 'Bad version', protocol: 'lines', bundleVersion: '../vgame@v1' },
};
const writeManifest = () =>
	writeFileSync(join(work, 'games.json'), JSON.stringify({ games: entries }));
const point = (version) => {
	entries[VERSIONED].bundleVersion = version;
	writeManifest();
};

writeBuild(IN_PLACE, 'L1');
writeBuild(`${VERSIONED}@v1`, 'V1');
// The in-place folder of a game that has moved to versions: a publish still uploading into it.
writeBuild(VERSIONED, 'HALF');
writeBuild(BROKEN, 'B1');
writeManifest();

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
const status = async (path) => (await get(path))?.status;
/** The marker of the shell `/<key>/` serves right now ('' when it serves none). */
const marker = async (key) => {
	const res = await get(`/${key}/index.html?cb=${Date.now()}`);
	return res?.ok ? (/<!-- (\w+) -->/.exec(await res.text())?.[1] ?? '') : '';
};
const booted = async () => {
	for (let i = 0; i < 200; i++) {
		if (await marker(IN_PLACE)) return true;
		await new Promise((r) => setTimeout(r, 50));
	}
	return false;
};
const lastHydrateAt = async () =>
	(await (await fetch(`${ORIGIN}/healthz`)).json()).lastHydrate?.at ?? 0;
/** POST /refresh and wait for THAT hydrate to finish (the server answers 202 first). */
const refresh = async () => {
	const before = await lastHydrateAt();
	await fetch(`${ORIGIN}/refresh`, { method: 'POST' });
	for (let i = 0; i < 400 && (await lastHydrateAt()) <= before; i++)
		await new Promise((r) => setTimeout(r, 25));
};

try {
	check('the server boots', await booted(), log.slice(-600));
	check('a build published in place is served from <key>/', (await marker(IN_PLACE)) === 'L1');
	check(
		'a versioned game is served from <key>@<version>/, not <key>/',
		(await marker(VERSIONED)) === 'V1',
		await marker(VERSIONED),
	);
	check(
		'…with that version’s files only',
		(await status(`/${VERSIONED}/assets/V1.json`)) === 200 &&
			(await status(`/${VERSIONED}/assets/HALF.json`)) === 404,
	);
	check(
		'an invalid bundleVersion is ignored — the in-place folder is served',
		(await marker(BROKEN)) === 'B1',
		await marker(BROKEN),
	);

	// A publish in flight: its folder exists, the entry does not name it yet.
	writeBuild(`${VERSIONED}@v2`, 'V2', { shell: false });
	await refresh();
	check(
		'a refresh during an upload still serves the live build',
		(await marker(VERSIONED)) === 'V1' && (await status(`/${VERSIONED}/assets/V2.json`)) === 404,
		await marker(VERSIONED),
	);

	writeBuild(`${VERSIONED}@v2`, 'V2');
	point('v2');
	await refresh();
	check(
		'the commit’s switch makes the new version live, whole',
		(await marker(VERSIONED)) === 'V2' &&
			(await status(`/${VERSIONED}/assets/V2.json`)) === 200 &&
			(await status(`/${VERSIONED}/assets/V1.json`)) === 404,
		await marker(VERSIONED),
	);

	point('v9');
	await refresh();
	check(
		'an entry naming a version that is not there keeps the build in memory',
		(await marker(VERSIONED)) === 'V2' && (await status(`/${VERSIONED}/assets/V2.json`)) === 200,
		await marker(VERSIONED),
	);

	delete entries[VERSIONED].bundleVersion;
	writeManifest();
	await refresh();
	check(
		'an entry that drops its version (a direct publish) is served from <key>/ again',
		(await marker(VERSIONED)) === 'HALF',
		await marker(VERSIONED),
	);
	check('the in-place game was served throughout', (await marker(IN_PLACE)) === 'L1');
} finally {
	server.kill();
	rmSync(work, { recursive: true, force: true });
}

if (failures) {
	console.error(`\n${failures} check(s) failed`);
	process.exit(1);
}
console.log('\ntest-server bundle versions: all checks passed');
