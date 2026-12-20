// Publish an ALREADY-BUILT game bundle to the Invisible Test Server THROUGH the portal, for a
// machine that cannot reach R2 directly.
//
//   node apps/launcher-api/scripts/publish-game-via-portal.mjs <gameKey> <buildDir> \
//     [--protocol lines|ways|cluster|scatter|holdAndWin] [--name "Display Name"] \
//     [--project <projectKey>] [--launcher <origin>] [--token <t>] [--no-register] [--register-only] [--dry-run] \
//     [--table-capable]
//
// --table-capable tells register-game the build prices a bet-option table (an engine from
// book-feature Phase 3 on), which stamps its manifest entry so the test server sells it the
// project's buy and the Book-of migration accepts it. Without it the registration CLEARS the stamp.
// With --register-only it stamps an already-uploaded build without re-sending it.
//
// WHY THIS EXISTS, and when to reach for it instead of the desktop launcher's own Build & publish:
// Spanish ISPs null-route whole Cloudflare anycast ranges under the LaLiga anti-piracy orders, and
// `<account>.r2.cloudflarestorage.com` resolves INTO them. On a blocked line DNS answers but TCP
// 443 never connects, so the launcher's first R2 call dies with a bare `ConnectTimeoutError` and
// the publish stops before uploading anything — while the portal, the test server and the rest of
// the zone stay reachable. This script sends the same bytes to `PUT /api/launcher/game-upload`, and
// Railway (not behind the block) writes them to R2. The build is NOT re-run: it ships exactly the
// files already on disk, so a publish the launcher refused is recoverable without rebuilding.
//
// It is also the plain-node twin of `publish-game-bundle.mjs`: same positional arguments, same
// resulting manifest entry and portal card. Use that one when your line can reach R2 (it talks
// straight to the bucket, no portal round trip); use this one when it can't.
//
// The upload is IDEMPOTENT and resumable — re-running re-PUTs and finishes the job, which is the
// behaviour you want on a line that drops mid-matchday. Nothing players are served changes until
// the commit: the portal holds the files, and the commit assembles them into a new version folder
// and switches the game to it in one write (`src/lib/server/gameBundleRelay.ts`). A run that drops
// leaves the live game exactly as it was.
//
// Auth: an admin session token, the same one the desktop launcher gets. Pass `--token`, or set
// LAUNCHER_TOKEN, or let the script ask for your portal email + password (never echoed, never
// stored) and mint one via POST /api/launcher/login.

import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

const args = process.argv.slice(2);
const positional = args.filter((a) => !a.startsWith('--'));
const flag = (name) => {
	const i = args.indexOf(`--${name}`);
	return i >= 0 ? args[i + 1] : undefined;
};
const has = (name) => args.includes(`--${name}`);

const gameKey = positional[0];
const buildDir = positional[1];
if (!gameKey || !buildDir) {
	console.error(
		'Usage: node publish-game-via-portal.mjs <gameKey> <buildDir> ' +
			'[--protocol lines|ways|cluster|scatter|holdAndWin] [--name "Display Name"] ' +
			'[--project <projectKey>] [--launcher <origin>] [--token <t>] [--no-register] [--register-only] [--dry-run] [--table-capable]',
	);
	process.exit(1);
}

// MUST match isValidGameKey() in src/lib/server/games.ts and publish_game() in Invisible_Launcher.py.
const GAME_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
if (!GAME_KEY_RE.test(gameKey)) {
	console.error(`Invalid gameKey '${gameKey}' — must match ${GAME_KEY_RE} (lowercase, no spaces).`);
	process.exit(1);
}

// Matches MOCK_PROTOCOLS in services/test-server/server.mjs. It is only the FALLBACK once the game
// is pinned to a project: the test server then reads the protocol, grid, symbol pool, cascade and
// paytable from the project's LIVE config, which is the one place they cannot go stale.
const MOCK_PROTOCOLS = [
	'lines',
	'ways',
	'cluster',
	'scatter',
	'holdAndWin',
	'match3',
	'freePlay',
];
const protocol = flag('protocol') ?? 'lines';
if (!MOCK_PROTOCOLS.includes(protocol)) {
	console.error(`Unknown --protocol '${protocol}' — one of ${MOCK_PROTOCOLS.join(', ')}.`);
	process.exit(1);
}

const name = flag('name') ?? gameKey;
const projectKey = flag('project');
const launcherOrigin = (flag('launcher') ?? 'https://app.invisiblewall.org').replace(/\/+$/, '');
const gamesOrigin = (flag('games') ?? 'https://games.invisiblewall.org').replace(/\/+$/, '');
const register = !has('no-register');
// Re-register the portal card WITHOUT re-sending the bundle: the repair path for a card whose
// stored launch URL is wrong, on a line where re-uploading 137 MB to fix a query string is absurd.
// It still refreshes and proves what is live, because that check is the point of the card.
const registerOnly = has('register-only');
const dryRun = has('dry-run');
const tableCapable = has('table-capable');

if (register && !projectKey) {
	console.error(
		'--project <projectKey> is required to register the portal card (it scopes the game and ' +
			'pins it to its live Game Config). Pass --no-register to upload the bundle only.\n' +
			'NOTE: the project key is NOT the cloud key — e.g. game `waysofwavesbuild` is project `test6`.',
	);
	process.exit(1);
}

// ── The bundle on disk ────────────────────────────────────────────────────────
async function walk(dir) {
	const out = [];
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		const abs = join(dir, entry.name);
		if (entry.isDirectory()) out.push(...(await walk(abs)));
		else if (entry.isFile()) out.push(abs);
	}
	return out;
}

const root = buildDir;
if (!(await stat(root).catch(() => null))?.isDirectory()) {
	console.error(`Not a directory: ${root}`);
	process.exit(1);
}
if (!(await stat(join(root, 'index.html')).catch(() => null))?.isFile()) {
	console.error(`No index.html in ${root} — did the build run? (that is the build output dir)`);
	process.exit(1);
}

const absFiles = (await walk(root)).sort();
// R2 keys are posix; a Windows build dir yields `assets\x.png` from relative().
const rels = absFiles.map((abs) => relative(root, abs).split(sep).join('/'));
const totalBytes = (await Promise.all(absFiles.map(async (f) => (await stat(f)).size))).reduce(
	(a, b) => a + b,
	0,
);
console.info(
	`${rels.length} file(s), ${(totalBytes / 1024 / 1024).toFixed(1)} MB in ${root}\n` +
		`  → ${launcherOrigin}/api/launcher/game-upload  (key '${gameKey}', protocol '${protocol}')`,
);
if (dryRun) {
	console.info('--dry-run: nothing sent.');
	process.exit(0);
}

// ── Auth ──────────────────────────────────────────────────────────────────────
function ask(question, { hidden = false } = {}) {
	return new Promise((resolve, reject) => {
		const stdin = process.stdin;
		if (!stdin.isTTY) {
			reject(new Error('No TTY to prompt on — pass --token or set LAUNCHER_TOKEN.'));
			return;
		}
		process.stdout.write(question);
		stdin.setRawMode(true);
		stdin.resume();
		stdin.setEncoding('utf8');
		let buf = '';
		const done = (fn, arg) => {
			stdin.setRawMode(false);
			stdin.pause();
			stdin.off('data', onData);
			process.stdout.write('\n');
			fn(arg);
		};
		const onData = (chunk) => {
			for (const ch of chunk) {
				if (ch === '\r' || ch === '\n') return done(resolve, buf);
				if (ch.charCodeAt(0) === 3) return done(reject, new Error('Cancelled.')); // ctrl-c
				if (ch.charCodeAt(0) === 127 || ch.charCodeAt(0) === 8) {
					if (buf) {
						buf = buf.slice(0, -1);
						if (!hidden) process.stdout.write('\b \b');
					}
				} else {
					buf += ch;
					if (!hidden) process.stdout.write(ch);
				}
			}
		};
		stdin.on('data', onData);
	});
}

async function mintToken() {
	const fromFlag = flag('token') ?? process.env.LAUNCHER_TOKEN;
	if (fromFlag) return fromFlag;
	console.info(`\nPortal sign-in (${launcherOrigin}) — needed to publish; nothing is stored.`);
	const email = await ask('  email: ');
	const password = await ask('  password: ', { hidden: true });
	const res = await fetch(`${launcherOrigin}/api/launcher/login`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ email: email.trim(), password }),
	});
	if (!res.ok) {
		throw new Error(`Sign-in failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
	}
	const { token } = await res.json();
	if (!token) throw new Error('Sign-in returned no token.');
	return token;
}

const token = await mintToken();
const auth = { authorization: `Bearer ${token}` };

// ── Upload ────────────────────────────────────────────────────────────────────
/** Retry the transient things only: a connect/read failure or a 5xx. A 4xx is a decision. */
async function send(url, init, { attempts = 3, label } = {}) {
	for (let attempt = 1; ; attempt++) {
		let res;
		try {
			res = await fetch(url, init);
		} catch (e) {
			if (attempt >= attempts) throw new Error(`${label}: ${e.message}`, { cause: e });
			await new Promise((r) => setTimeout(r, 500 * attempt));
			continue;
		}
		if (res.ok) return res;
		const text = (await res.text()).slice(0, 400);
		if (res.status === 413) {
			throw new Error(
				`${label}: 413 too large. adapter-node caps request bodies at 512 KB by default — ` +
					`set BODY_SIZE_LIMIT on the launcher-api Railway service (e.g. 64M) and redeploy.`,
			);
		}
		if (res.status >= 500 && attempt < attempts) {
			await new Promise((r) => setTimeout(r, 500 * attempt));
			continue;
		}
		throw new Error(`${label}: ${res.status} ${text}`);
	}
}

const uploadUrl = (rel) =>
	`${launcherOrigin}/api/launcher/game-upload?key=${encodeURIComponent(gameKey)}` +
	`&path=${encodeURIComponent(rel)}`;

let uploaded = 0;
let sentBytes = 0;
/** rel → MD5 hex of what was sent, so the commit checks every file is THIS build's bytes. */
const digests = {};
for (const [i, rel] of registerOnly ? [] : rels.entries()) {
	const body = await readFile(absFiles[i]);
	digests[rel] = createHash('md5').update(body).digest('hex');
	await send(
		uploadUrl(rel),
		{ method: 'PUT', headers: { ...auth, 'content-type': 'application/octet-stream' }, body },
		{ label: rel },
	);
	uploaded++;
	sentBytes += body.length;
	if (rel === 'index.html' || uploaded % 25 === 0 || uploaded === rels.length) {
		const pct = ((sentBytes / totalBytes) * 100).toFixed(0);
		console.info(
			`  [${uploaded}/${rels.length}] ${pct}% — ${rel} (${(body.length / 1024).toFixed(0)} KB)`,
		);
	}
}
console.info(
	registerOnly
		? '--register-only: skipped the upload and the manifest merge.'
		: `Uploaded ${uploaded} file(s), ${(sentBytes / 1024 / 1024).toFixed(1)} MB.`,
);

// ── Commit: assemble the version folder, verify it, switch games.json to it ───
const commit = registerOnly
	? null
	: await (
			await send(
				`${launcherOrigin}/api/launcher/game-upload?key=${encodeURIComponent(gameKey)}`,
				{
					method: 'POST',
					headers: { ...auth, 'content-type': 'application/json' },
					body: JSON.stringify({ name, protocol, files: rels, digests }),
				},
				{ label: 'commit' },
			)
		).json();
if (commit) {
	console.info(
		`Registered '${gameKey}' in test_server/games.json ` +
			`(${commit.files} file(s)${commit.pruned ? `, pruned ${commit.pruned} stale` : ''}` +
			`${commit.version ? `, version ${commit.version}` : ''}).`,
	);
}

// ── Make it LIVE, then PROVE it ───────────────────────────────────────────────
// Uploading is not publishing. The test server loads every game's files into memory on boot and on
// `POST /refresh` (`services/test-server/server.mjs` — `hydrate()`), so until it re-hydrates it
// keeps serving its previous in-memory bundle and 404s every newly uploaded file. Skipping this is
// how a completed publish still shows the OLD build: R2 was right, the server had not looked again.
//
// `/refresh` is a fire-and-forget 202 that hydrates in the BACKGROUND and coalesces, so a 202 is
// not evidence of anything. We match the served `index.html` against this build's content-hashed
// bundle marker — unique per build, so a match proves THIS build is live rather than "a" build.
// Deliberately the same contract as `verify_deploy_live()` in `Invisible_Launcher.py`.
//
// Do NOT lean on `register-game` for the refresh: it only pokes `/refresh` when its project pin
// actually CHANGED something, so a re-publish of an already-pinned game pokes nothing at all.
const localIndex = await readFile(join(root, 'index.html'), 'utf8');
const marker =
	/bundle\.[A-Za-z0-9_-]+\.js/.exec(localIndex)?.[0] ??
	/_app\/immutable\/[^"']+?\.js/.exec(localIndex)?.[0];

async function pokeRefresh() {
	const secret = flag('refresh-secret') ?? process.env.TEST_SERVER_SECRET;
	const url = `${gamesOrigin}/refresh${secret ? `?secret=${encodeURIComponent(secret)}` : ''}`;
	try {
		const res = await fetch(url, { method: 'POST' });
		if (!res.ok)
			console.warn(`  ⚠ /refresh answered ${res.status} — the hydrate may not have started.`);
		return res.ok;
	} catch (e) {
		console.warn(`  ⚠ /refresh unreachable (${e.message}).`);
		return false;
	}
}

const LIVE_TIMEOUT_MS = 240_000;
let live = false;
if (!marker) {
	console.warn('No content-hashed marker in the local index.html — cannot prove what is live.');
	await pokeRefresh();
} else {
	console.info(`Refreshing the test server and waiting for ${marker} to go live…`);
	await pokeRefresh();
	const deadline = Date.now() + LIVE_TIMEOUT_MS;
	let nudgedAt = Date.now();
	while (Date.now() < deadline) {
		await new Promise((r) => setTimeout(r, 5000));
		let served = '';
		try {
			served = await (await fetch(`${gamesOrigin}/${gameKey}/index.html?cb=${Date.now()}`)).text();
		} catch {
			/* transient — keep polling */
		}
		if (served.includes(marker)) {
			live = true;
			break;
		}
		// A hydrate that started before our last file landed can finish without it; nudge again.
		if (Date.now() - nudgedAt > 45_000) {
			nudgedAt = Date.now();
			await pokeRefresh();
		}
	}
	console.info(
		live
			? `LIVE — the test server is serving this build (${marker}).`
			: `⚠ Uploaded, but after ${LIVE_TIMEOUT_MS / 1000}s the test server is still serving an ` +
					`older build. The files ARE in R2; it just has not re-hydrated. Re-run ` +
					`\`curl -X POST ${gamesOrigin}/refresh\` and reload in a minute.`,
	);
}

// ── Portal card + project pin + edge purge ────────────────────────────────────
// Exactly what the desktop launcher does after its own upload: this is what makes the game appear
// in the portal's Games section, re-stamps the project pointer onto the manifest entry (so the
// mock deals THIS project's math and not its default board) and purges the game's edge cache.
// `new URL().host`, NOT a hand-rolled split. The Python this mirrors uses
// `base.split("://", 1)[-1]`, where the 2nd argument is a MAXSPLIT — so it yields the host. The
// same expression in JS takes a LIMIT on the returned elements, so `split('://', 1)` is `['https']`
// and `.pop()` is the string "https". That shipped once: every game registered with
// `rgs_url=https/api/<key>`, so the bundle loaded and then died on `TypeError: Failed to fetch`
// the moment it called its RGS — a broken URL stored in the portal's games row, not a broken build.
const host = new URL(gamesOrigin).host;
const playUrl =
	`${gamesOrigin}/${gameKey}/?sessionID=demo&rgs_url=${host}/api/${gameKey}` +
	`&lang=en&currency=USD&device=desktop`;

if (register) {
	const res = await send(
		`${launcherOrigin}/api/launcher/register-game`,
		{
			method: 'POST',
			headers: { ...auth, 'content-type': 'application/json' },
			body: JSON.stringify({
				key: gameKey,
				name,
				url: playUrl,
				project: projectKey,
				...(tableCapable ? { tableCapable: true } : {}),
			}),
		},
		{ label: 'register-game' },
	);
	const body = await res.json();
	const pin = body.pin?.status ?? 'unknown';
	console.info(`Portal card upserted (project '${projectKey}', pin: ${pin}).`);
	if (pin === 'skipped' || pin === 'error') {
		console.warn(
			`  ⚠ The project pin did not land (${body.pin?.error ?? 'no detail'}). The game will deal ` +
				`the mock's DEFAULT board until it does — re-run this, or publish again from the launcher.`,
		);
	}
} else {
	console.info('--no-register: skipped the portal card, project pin and cache purge.');
}

console.info(`\nPlay: ${playUrl}`);
