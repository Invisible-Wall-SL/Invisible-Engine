// Run every offline check in the repo — fixtures, verify/check scripts, package tests, headless
// spikes and codegen `--check`s — and fail if any of them fails.
//
//   pnpm check:all                      # everything, in parallel
//   pnpm check:all --list               # what would run (and what is skipped, and why)
//   pnpm check:all --only flow-spike    # substring filter on the check id
//   pnpm check:all --shard 2/3          # the CI split (deterministic, by id)
//   pnpm check:all --exclude a,b        # drop ids a CI job already runs elsewhere
//
// WHY THIS EXISTS: the repo grew ~400 of these, each with a `Run:` line in its header, and CI ran a
// handful. The rest decayed silently — six flow spikes and an engine-layout test sat red on `main`
// as "known reds" until nobody could tell a new failure from an old one. A check nobody runs is not
// a check.
//
// DISCOVERED, not listed: a new file matching one of the patterns below is run without anyone
// editing this file. The ONLY hand-maintained list is SKIP, and every entry carries its reason — a
// check that needs the network, R2, a GPU, a live server or input arguments has no place in an
// offline gate, and saying so here is what stops it looking forgotten.
//
// HOW EACH ONE RUNS: if a package.json script in the file's own package (or the root) names the
// file, that script is used — it carries the flags the author found were needed (`--tsconfig`,
// `--experimental-test-module-mocks`, a `pre` hook). Otherwise by extension: `.ts`/`.mts` through
// tsx, `.mjs` through node with type-stripping and the repo's extension-resolving loader. A check
// that reads `process.env.PORT ?? 7777` talks to the mock RGS, so it gets a private one, seeded.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { availableParallelism } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LAUNCHER = join(ROOT, 'apps', 'launcher-api');
const TIMEOUT_MS = 5 * 60_000;

/** id → why it is not run here. An id is a repo-relative path, or `<package dir>:<script>`. */
const SKIP = {
	// Not checks: tooling that the gates themselves use.
	'scripts/check-commit-scope.mjs': 'commit-msg hook — takes the message file as its argument',
	'scripts/check-secrets.mjs': 'pre-commit hook — scans the staged diff (its test runs below)',
	'scripts/check-secrets.d.mts': "the hook's types, for the launcher's fix-run secret scan",
	'scripts/check-engine-game-fixtures.mjs': 'meta-runner — its fixtures are discovered directly',
	'scripts/check-all.mjs': 'this file',
	// Need the network, R2 or a deployed service.
	'apps/launcher-api/scripts/check-deployed-page.mjs': 'probes a deployed page over HTTP',
	'apps/launcher-api/scripts/verify-runtime-live.mjs': 'reads R2 and the live launcher',
	// Builds the whole runtime five times (minutes) — `pnpm check:family-runtimes` and, per id, the
	// release workflow run it.
	'scripts/check-family-runtime.mjs': 'five full runtime builds; run by check:family-runtimes',
	// One reproducible build per runtime; its own workflow (runtime-bytes.yml) runs it.
	'scripts/check-runtime-bytes.mjs': 'a full build per runtime; run by the runtime-bytes workflow',
	// Four app builds and a real browser (minutes); run by hand before an engine change that touches
	// how the KTX2 transcoder ships or loads.
	'scripts/check-ktx2-transcoder.mjs': 'four builds + Chromium; run by check:ktx2-transcoder',
	// The same four builds, booted twice each in Chromium (cold, then from cache).
	'scripts/check-runtime-shell.mjs': 'four builds + Chromium; run by check:runtime-shell',
	// Runs the shipped atlas-tool (OpenCV) behind its fake launcher, which this runner has no Python
	// for; its atlas-tool half is the python tests' test_rig_frame_parts.py / test_rig_frame_fill.py.
	'tools/rigger-spike/frame-rig-stale-browser.mjs':
		"needs a Python with atlas-tool's requirements (F2R_PYTHON); run by hand",
	// Print a rig's structure for a human; they assert nothing.
	'tools/rigger-spike/inspect.mjs': 'a rig dump for reading, not a check',
	'tools/rigger-spike/inspect-demo.mjs': 'a rig dump for reading, not a check',
	// Renders a change and its base in a real browser and diffs them: run by hand, with arguments.
	'tools/fx-spike:shader-parity':
		'a before/after pixel comparison, not a check (docs/status/shader-graph.md)',
};

const rigs = (dir, name, atlas = name) => [
	`apps/lines/static/assets/spines/${dir}/${name}.json`,
	`apps/lines/static/assets/spines/${dir}/${atlas}.atlas`,
];
/**
 * The rig every per-rig Rigger spike runs against: regions, a weighted multi-influence mesh, an
 * unweighted mesh and 12 path constraints, so each spike reaches its real path rather than a skip.
 */
const RIG = rigs('anticipation', 'anticipation');
/**
 * What RIG lacks: a sequence timeline and a weighted first mesh (W); an interior fan and 180 linked
 * meshes (S). Every bone of both is deleted too, each delete keeping the setup pose. The IK and
 * transform spikes join W's own constraints (a path at order 0, so an IK at order 0 would switch it
 * off) and S's (whose first offset bone sits on the chain's root). Meshes with deform keys are only in
 * price's `symbolsSpecial` (88 keyed timelines), so the mesh reset puts those back there.
 */
const RIG_EXTRA = {
	'tools/rigger-spike/meshreset.mjs @W': rigs('symbols3', 'W', 'symbols3'),
	'tools/rigger-spike/meshreset.mjs @S': rigs('symbols2', 'S', 'symbols2'),
	'tools/rigger-spike/meshreset.mjs @symbolsSpecial': [
		'apps/price/static/assets/spines/symbolsSpecial/symbols.json',
		'apps/price/static/assets/spines/symbolsSpecial/symbols.atlas',
	],
	'tools/rigger-spike/ik.mjs @W': rigs('symbols3', 'W', 'symbols3'),
	'tools/rigger-spike/ik.mjs @S': rigs('symbols2', 'S', 'symbols2'),
	'tools/rigger-spike/transform.mjs @W': rigs('symbols3', 'W', 'symbols3'),
	'tools/rigger-spike/transform.mjs @S': rigs('symbols2', 'S', 'symbols2'),
	'tools/rigger-spike/sequence.mjs @W': rigs('symbols3', 'W', 'symbols3'),
	'tools/rigger-spike/meshremove.mjs @W': rigs('symbols3', 'W', 'symbols3'),
	'tools/rigger-spike/retriangulate.mjs @S': rigs('symbols2', 'S', 'symbols2'),
	'tools/rigger-spike/linkedmesh.mjs @S': rigs('symbols2', 'S', 'symbols2'),
	'tools/rigger-spike/delete.mjs @W': rigs('symbols3', 'W', 'symbols3'),
	'tools/rigger-spike/delete.mjs @S': rigs('symbols2', 'S', 'symbols2'),
};

/** Rigger browser gates run a second time with the rigs as irig v1 (docs/design/irig-format.md). */
const IRIG_RUNS = ['tools/rigger-spike/rig-undo.mjs', 'tools/rigger-spike/rigtext-panel.mjs'];

/** Extra arguments for a check that needs an input to have anything to check. */
const ARGS = {
	// The config inspector refuses a config that would not save — pointed at the shipped one.
	'tools/game-config-spike:inspect': ['../../apps/lines/src/game/config.ts'],
};

/** A longer limit for a check that is slow by design, and why; every other check gets TIMEOUT_MS. */
const TIMEOUTS = {
	// Drives Chromium through WebGL1 and WebGL2: 172 claims, 2,000 transitions after a warm-up. On a
	// CI runner beside the other checks it took 260–310 s against the 300 s default, so it went red
	// on unrelated changes and on main with every claim holding (2026-11-27).
	'tools/fx-spike:screen-fx': 10 * 60_000,
	// The frame-to-rig maths with its red-first claims, CPU-bound: 250–290 s on a CI runner beside the
	// other checks, and past the 300 s default on an unrelated change with no claim failing.
	'tools/rigger-spike/frame-rig.mjs': 10 * 60_000,
	// Each guard's planted mutants, every one a fresh bundle and a full guard run: 120–293 s on a CI
	// runner when they pass, past the 300 s default with all mutants red (2026-12-17).
	'tools/rigger-spike/sheet-rig-arranged.mjs': 10 * 60_000,
	'tools/rigger-spike/sheet-rig-update.mjs': 10 * 60_000,
	// Up to 282 s on a CI runner (2026-12), with nothing failing.
	'tools/fx-spike:shader-compile': 10 * 60_000,
};

/**
 * The slowest checks, slowest first (CI averages, 2026-12: 330, 255, 225, 220, 220, 180 s). The
 * by-index split put five of them in one shard, where they shared the 2-core runner and that shard
 * took ~1,350 s against the others' ~700 s. `--shard` deals these out first (1, 2, 3, 3, 2, 1) and the
 * rest by index, and every run starts them before the quick ones.
 */
const HEAVY = [
	'tools/rigger-spike/frame-rig.mjs',
	'tools/fx-spike:screen-fx',
	'tools/fx-spike:shader-compile',
	'tools/rigger-spike/sheet-rig-update.mjs',
	'tools/rigger-spike/sheet-rig-arranged.mjs',
	'scripts/check-character-sheet.mjs',
];

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const opt = (name) => {
	const i = argv.indexOf(name);
	return i >= 0 ? argv[i + 1] : undefined;
};

// Tracked plus untracked-but-not-ignored, so a fixture is gated from the moment it is written.
const trackedFiles = spawnSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], {
	cwd: ROOT,
	encoding: 'utf8',
})
	.stdout.split('\0')
	.filter(Boolean);

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** Nearest directory at or above `rel`'s dir that has a package.json, repo-relative. */
function packageDirOf(rel) {
	let dir = dirname(rel);
	while (dir !== '.' && !existsSync(join(ROOT, dir, 'package.json'))) dir = dirname(dir);
	return dir;
}

const scriptsCache = new Map();
function scriptsOf(pkgDir) {
	if (!scriptsCache.has(pkgDir)) {
		const path = join(ROOT, pkgDir, 'package.json');
		scriptsCache.set(pkgDir, existsSync(path) ? (readJson(path).scripts ?? {}) : {});
	}
	return scriptsCache.get(pkgDir);
}

/** A package script whose command runs exactly this file (and no `&&` chain of others). */
function scriptFor(rel) {
	for (const pkgDir of [...new Set([packageDirOf(rel), '.'])]) {
		const local = relative(join(ROOT, pkgDir), join(ROOT, rel)).split(sep).join('/');
		for (const [name, cmd] of Object.entries(scriptsOf(pkgDir))) {
			if (name.startsWith('pre') || name.startsWith('post') || cmd.includes('&&')) continue;
			const tokens = cmd.split(/\s+/);
			if (tokens.includes(local) || tokens.includes(`./${local}`)) return { pkgDir, name };
		}
	}
	return null;
}

const nodeBin = process.execPath;
const tsxCli = createRequire(join(LAUNCHER, 'package.json')).resolve('tsx/cli');
const TS_NODE = [
	'--experimental-strip-types',
	'--no-warnings',
	'--import',
	'./scripts/ts-loader.mjs',
];

/** How to run a discovered file: [cwd, argv[]] with argv[0] = executable. */
function commandFor(rel) {
	const script = scriptFor(rel);
	if (script)
		return { cwd: join(ROOT, script.pkgDir), cmd: ['pnpm', 'run', '--silent', script.name] };
	if (/\.m?ts$/.test(rel)) {
		// The launcher's own sources import `$lib` / `$env`; its scripts tsconfig maps both.
		if (rel.startsWith('apps/launcher-api/'))
			return {
				cwd: LAUNCHER,
				cmd: [nodeBin, tsxCli, '--tsconfig', 'tsconfig.scripts.json', join(ROOT, rel)],
			};
		return { cwd: ROOT, cmd: [nodeBin, tsxCli, rel] };
	}
	// Package-local test scripts document `node scripts/test-x.mjs` from their package dir.
	if (/^packages\/[^/]+\/scripts\//.test(rel)) {
		const pkg = packageDirOf(rel);
		return { cwd: join(ROOT, pkg), cmd: [nodeBin, relative(join(ROOT, pkg), join(ROOT, rel))] };
	}
	return { cwd: ROOT, cmd: [nodeBin, ...TS_NODE, rel] };
}

const FILE_PATTERNS = [
	/\.fixture\.(ts|mts|mjs)$/,
	/^scripts\/(check|verify)-[^/]+\.(mjs|mts)$/,
	/^scripts\/[^/]+\.test\.mjs$/,
	/^scripts\/smoke-[^/]+\.mjs$/,
	/^apps\/[^/]+\/scripts\/(check|verify)-[^/]+\.(ts|mjs|mts)$/,
	/^packages\/[^/]+\/scripts\/test-[^/]+\.mjs$/,
];

/** A check that talks to the mock RGS reads its port this way; the runner starts one for it. */
const MOCK_RGS_CLIENT = /process\.env\.PORT \?\? 7777/;

/**
 * A spike that drives a headless Chrome (through `tools/rigger-spike/chrome.mjs`, imported as
 * `./chrome.mjs` there and `../rigger-spike/chrome.mjs` from another spike package). At most
 * BROWSER_SLOTS run at once: Chrome's first launch on a fresh CI runner pays a one-time start-up of
 * several seconds, and two paying it together beside the shard's other checks on the 2-core runner
 * went past the old 20 s launch limit — both failing in the same second.
 */
const BROWSER_CLIENT = /from '\.\/chrome\.mjs'|from '\.\.\/rigger-spike\/chrome\.mjs'/;
const BROWSER_SLOTS = 1;

/** Codegen whose committed output must match a fresh generation. */
const CODEGEN_CHECKS = trackedFiles.filter(
	(rel) =>
		/^scripts\/(gen|sync)-[^/]+\.mjs$/.test(rel) &&
		readFileSync(join(ROOT, rel), 'utf8').includes("process.argv.includes('--check')"),
);

function discover() {
	const checks = [];
	const seenScripts = new Set();
	for (const rel of trackedFiles) {
		if (!FILE_PATTERNS.some((re) => re.test(rel))) continue;
		const run = commandFor(rel);
		const key = run.cmd.join(' ') + run.cwd;
		if (seenScripts.has(key)) continue;
		seenScripts.add(key);
		checks.push({
			id: rel,
			...run,
			mockRgs: MOCK_RGS_CLIENT.test(readFileSync(join(ROOT, rel), 'utf8')),
		});
	}
	for (const rel of CODEGEN_CHECKS)
		checks.push({ id: `${rel} --check`, cwd: ROOT, cmd: [nodeBin, rel, '--check'] });

	// Launcher `check:*` scripts that do not point at a discovered file (e.g. a `--check` codegen).
	for (const [name, cmd] of Object.entries(scriptsOf('apps/launcher-api'))) {
		if (!name.startsWith('check:')) continue;
		if (checks.some((c) => c.cwd === LAUNCHER && c.cmd.at(-1) === name)) continue;
		const target = cmd.split(/\s+/).find((t) => /\.(ts|mts|mjs)$/.test(t));
		if (
			target &&
			trackedFiles.includes(`apps/launcher-api/${target}`) &&
			FILE_PATTERNS.some((re) => re.test(`apps/launcher-api/${target}`))
		)
			continue;
		checks.push({
			id: `apps/launcher-api:${name}`,
			cwd: LAUNCHER,
			cmd: ['pnpm', 'run', '--silent', name],
		});
	}

	// Headless spikes: every script of every `tools/*-spike` package. One that runs a file driving
	// Chrome waits for a browser slot.
	for (const rel of trackedFiles) {
		const m = /^(tools\/[^/]+-spike)\/package\.json$/.exec(rel);
		if (!m) continue;
		for (const [name, script] of Object.entries(scriptsOf(m[1]))) {
			const file = /^node\s+(\S+\.mjs)\b/.exec(script)?.[1];
			const path = file && join(ROOT, m[1], file);
			checks.push({
				id: `${m[1]}:${name}`,
				cwd: join(ROOT, m[1]),
				cmd: ['pnpm', 'run', '--silent', name],
				browser: Boolean(
					path && existsSync(path) && BROWSER_CLIENT.test(readFileSync(path, 'utf8')),
				),
			});
		}
	}

	// The Rigger's spikes are bare scripts. One whose `node tools/rigger-spike/x.mjs …` line names a
	// skeleton runs against RIG; the rest take no input. A file with no such line is a library.
	for (const rel of trackedFiles) {
		if (!/^tools\/rigger-spike\/[^/]+\.mjs$/.test(rel)) continue;
		const source = readFileSync(join(ROOT, rel), 'utf8');
		const usage = new RegExp(
			`^//\\s+node tools/rigger-spike/${rel.split('/').pop()}(.*)$`,
			'm',
		).exec(source);
		if (!usage) continue;
		const perRig = /\.json|\.atlas/.test(usage[1]);
		checks.push({
			id: rel,
			cwd: ROOT,
			cmd: [nodeBin, rel, ...(perRig ? RIG : [])],
			browser: BROWSER_CLIENT.test(source),
		});
	}
	for (const [id, rig] of Object.entries(RIG_EXTRA))
		checks.push({ id, cwd: ROOT, cmd: [nodeBin, id.split(' @')[0], ...rig] });
	for (const file of IRIG_RUNS)
		checks.push({ id: `${file} @irig`, cwd: ROOT, cmd: [nodeBin, file, '--irig'], browser: true });
	return checks.sort((a, b) => a.id.localeCompare(b.id));
}

function skipReason(id) {
	return SKIP[id] ?? null;
}

/** A meta-runner in Lint stands for the directory it sweeps. */
const COVERS = { 'scripts/check-engine-game-fixtures.mjs': 'packages/engine-game/fixtures' };

/** `--only a,b`: the checks whose id contains `a` or `b`. */
const matchesOnly = (id, only) => only.split(',').some((o) => id.includes(o));

/**
 * Every check id the Lint workflow already runs, read from its `run:` lines so the two jobs can never
 * run a gate twice (nor silently stop running one) as either file changes. A `pnpm <script>` is
 * followed through package.json — root, or the `--filter`ed workspace — down to the files it runs;
 * a `node scripts/check-all.mjs --only …` stands for the checks its filter selects.
 */
function lintGatedIds(checks) {
	const yml = readFileSync(join(ROOT, '.github', 'workflows', 'lint.yml'), 'utf8');
	const ids = new Set();
	const walk = (command, pkgDir, depth = 0) => {
		if (depth > 8) throw new Error(`lint.yml: script recursion too deep at "${command}"`);
		for (const part of command.split('&&').map((p) => p.trim())) {
			const runner = /\bscripts\/check-all\.mjs\b.*\s--only\s+(\S+)/.exec(part);
			if (runner) {
				for (const c of checks) if (matchesOnly(c.id, runner[1])) ids.add(c.id);
				continue;
			}
			const tokens = part.split(/\s+/);
			if (tokens[0] === 'pnpm') {
				const filter = tokens.indexOf('--filter');
				const dir = filter >= 0 ? `apps/${tokens[filter + 1]}` : pkgDir;
				const name = tokens
					.filter((t, i) => i > 0 && !t.startsWith('-') && i !== filter + 1)
					.find((t) => t !== 'run');
				const script = scriptsOf(dir)[name];
				if (script) walk(script, dir, depth + 1);
				continue;
			}
			for (const token of tokens.filter((t) => /\.(mjs|mts|ts)$/.test(t))) {
				const rel = relative(ROOT, join(ROOT, pkgDir, token))
					.split(sep)
					.join('/');
				ids.add(COVERS[rel] ?? rel);
				if (tokens.includes('--check')) ids.add(`${rel} --check`);
			}
		}
	};
	for (const [, command] of yml.matchAll(/^\s+run:\s*(.+)$/gm)) walk(command, '.');
	return [...ids];
}

const all = discover();
const stale = [
	...Object.keys(SKIP),
	...Object.keys(ARGS),
	...Object.keys(TIMEOUTS),
	...HEAVY,
].filter((id) => !all.some((c) => c.id === id) && !existsSync(join(ROOT, id)));
if (stale.length > 0) {
	console.error(
		`SKIP/ARGS/TIMEOUTS/HEAVY name checks that no longer exist — delete them:\n  ${stale.join('\n  ')}`,
	);
	process.exit(1);
}

let selected = all.filter((c) => !skipReason(c.id));
const only = opt('--only');
if (only) {
	// A term that selects nothing is a typo or a renamed check, and Lint would silently stop running it.
	const unmatched = only.split(',').filter((o) => !selected.some((c) => matchesOnly(c.id, o)));
	if (unmatched.length > 0) {
		console.error(`--only names no check that runs here: ${unmatched.join(', ')}`);
		process.exit(1);
	}
	selected = selected.filter((c) => matchesOnly(c.id, only));
}
const exclude = opt('--exclude');
if (exclude) selected = selected.filter((c) => !exclude.split(',').includes(c.id));
if (flag('--exclude-lint')) {
	const gated = lintGatedIds(all);
	selected = selected.filter((c) => !gated.some((id) => c.id === id || c.id.startsWith(`${id}/`)));
}
const shard = opt('--shard');
if (shard) {
	const [i, n] = shard.split('/').map(Number);
	const heavyShard = (idx) => (idx % (2 * n) < n ? idx % (2 * n) : 2 * n - 1 - (idx % (2 * n)));
	const heavy = selected.filter((c) => HEAVY.includes(c.id));
	heavy.sort((a, b) => HEAVY.indexOf(a.id) - HEAVY.indexOf(b.id));
	const rest = selected.filter((c) => !HEAVY.includes(c.id));
	selected = [
		...heavy.filter((_, idx) => heavyShard(idx) === i - 1),
		...rest.filter((_, idx) => idx % n === i - 1),
	];
}
selected.sort((a, b) => Number(HEAVY.includes(b.id)) - Number(HEAVY.includes(a.id)));

if (flag('--list')) {
	for (const c of selected)
		console.log(
			`  ${c.id}\n      (${relative(ROOT, c.cwd) || '.'}) ${c.cmd.map((a) => (a === nodeBin ? 'node' : a === tsxCli ? 'tsx' : a)).join(' ')}`,
		);
	console.log(`\n${selected.length} to run. Skipped:`);
	for (const c of all) if (skipReason(c.id)) console.log(`  ${c.id} — ${skipReason(c.id)}`);
	process.exit(0);
}

if (selected.length === 0) {
	console.error('No checks selected — refusing to pass vacuously.');
	process.exit(1);
}

// The launcher's checks run under its `tsconfig.scripts.json`, which extends the generated
// `.svelte-kit/tsconfig.json`. `pnpm install` writes it (the launcher's `prepare`); this covers a
// checkout where it is missing anyway, once, before the checks run in parallel.
// Through pnpm so the launcher's `node_modules/.bin` (where `svelte-kit` lives) is on PATH.
const setup = spawnSync('pnpm exec node scripts/ensure-svelte-kit.mjs', {
	cwd: LAUNCHER,
	stdio: 'inherit',
	shell: true,
});
if (setup.status !== 0) {
	console.error('`svelte-kit sync` for apps/launcher-api failed — the launcher checks cannot run.');
	process.exit(1);
}

function freePort() {
	return new Promise((done, fail) => {
		const server = createServer();
		server.on('error', fail);
		server.listen(0, '127.0.0.1', () => {
			const { port } = server.address();
			server.close(() => done(port));
		});
	});
}

/**
 * A private mock RGS per check, so no two checks share a wallet or a round. Seeded with the
 * check's id, so it deals the same rounds on every run: unseeded it deals from the clock, and a
 * check that trips only on a rare round goes red one run in N and green when re-run alone. Its
 * other knobs (`WIN_MODEL`, `FORCE_TRIGGER`, …) still come from the environment, which CI leaves
 * empty.
 */
async function startMockRgs(seed) {
	const port = await freePort();
	const mock = spawn(nodeBin, ['scripts/mock-rgs-server.mjs'], {
		cwd: ROOT,
		env: { ...process.env, PORT: String(port), SEED: seed },
	});
	let log = '';
	await new Promise((ready, fail) => {
		const timer = setTimeout(
			() =>
				fail(
					new Error(`mock RGS did not start:
${log}`),
				),
			20_000,
		);
		const onData = (d) => {
			log += d;
			if (log.includes('listening')) {
				clearTimeout(timer);
				ready();
			}
		};
		mock.stdout.on('data', onData);
		mock.stderr.on('data', (d) => (log += d));
		mock.on('exit', () =>
			fail(
				new Error(`mock RGS exited:
${log}`),
			),
		);
	});
	return { port, stop: () => mock.kill() };
}

async function runOne(check) {
	const started = Date.now();
	let mock;
	try {
		mock = check.mockRgs ? await startMockRgs(check.id) : undefined;
	} catch (err) {
		return { check, ok: false, ms: Date.now() - started, out: String(err) };
	}
	const result = await new Promise((done) => {
		const [exe, ...args] = [...check.cmd, ...(ARGS[check.id] ?? [])];
		const env = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' };
		if (mock) env.PORT = String(mock.port);
		// pnpm is a `.cmd` shim on Windows, so it needs a shell — given as ONE string, because a
		// shell with an argv array is deprecated (DEP0190). Its arguments here are script names/paths.
		const child =
			exe === 'pnpm'
				? spawn([exe, ...args].join(' '), { cwd: check.cwd, shell: true, env })
				: spawn(exe, args, { cwd: check.cwd, env });
		let out = '';
		child.stdout.on('data', (d) => (out += d));
		child.stderr.on('data', (d) => (out += d));
		const limit = TIMEOUTS[check.id] ?? TIMEOUT_MS;
		const timer = setTimeout(() => {
			out += `\n… timed out after ${limit / 1000}s`;
			child.kill('SIGKILL');
		}, limit);
		child.on('close', (code) => {
			clearTimeout(timer);
			done({ check, ok: code === 0, ms: Date.now() - started, out });
		});
	});
	mock?.stop();
	return result;
}

const jobs = Number(opt('--jobs')) || Math.max(2, Math.floor(availableParallelism() / 2));
const results = [];
const queue = [...selected];
let browsers = 0;
const browserWaiters = [];
async function worker() {
	while (queue.length > 0) {
		const i = queue.findIndex((c) => !c.browser || browsers < BROWSER_SLOTS);
		if (i < 0) {
			await new Promise((wake) => browserWaiters.push(wake));
			continue;
		}
		const [check] = queue.splice(i, 1);
		if (check.browser) browsers++;
		const result = await runOne(check);
		if (check.browser) {
			browsers--;
			for (const wake of browserWaiters.splice(0)) wake();
		}
		results.push(result);
		const secs = (result.ms / 1000).toFixed(1);
		console.log(`${result.ok ? '✓' : '✗'} ${result.check.id} (${secs}s)`);
		// How long Chrome took to start, and any launch it retried — even when the spike passed, so a
		// retry is never a flake nobody sees.
		if (check.browser)
			for (const line of result.out.split('\n'))
				if (line.startsWith('[chrome]')) console.log(`    ${line}`);
	}
}
const started = Date.now();
await Promise.all(Array.from({ length: jobs }, worker));

const failed = results.filter((r) => !r.ok);
for (const r of failed) {
	const tail = r.out
		.trimEnd()
		.split('\n')
		.slice(-40)
		.map((line) => (line.length > 300 ? `${line.slice(0, 300)} …` : line))
		.join('\n');
	console.log(
		`\n──── ✗ ${r.check.id}\n(${relative(ROOT, r.check.cwd) || '.'}) ${r.check.cmd.join(' ')}\n${tail}`,
	);
}
const total = ((Date.now() - started) / 1000).toFixed(0);
console.log(`\n${results.length - failed.length}/${results.length} checks passed in ${total}s.`);
if (failed.length > 0) {
	console.error(`FAILED:\n${failed.map((r) => `  ${r.check.id}`).join('\n')}`);
	process.exit(1);
}
