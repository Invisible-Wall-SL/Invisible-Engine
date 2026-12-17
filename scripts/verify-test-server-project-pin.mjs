// Offline fixture for THE PROJECT PIN — the field that tells the Invisible Test Server which
// launcher project a published game's math belongs to.
//
//   node scripts/verify-test-server-project-pin.mjs
//
// WHY THIS EXISTS. The test server stopped trusting the frozen `grid` snapshot in
// `test_server/games.json` and started PULLING each game's live math contract from
// `GET <docBase>/api/game-config/mock?project=…&k=…`. It asked for `project=<gameKey>`, which is
// right only because the ONLINE Game Maker publishes under `key = projectKey`. Every
// desktop-launcher title names its own key, so the live `waysofwavesbuild` (project `test6`) asked
// for a project called `waysofwavesbuild`, was refused, and fell back to this mock's built-in 5×3
// Hot Fruits default — 7 line symbols + scatter, 5 paylines — while its client drew the stepped
// 5×[3,4,4,4,4] `ways` board `test6` authored. Neither of the two bugs that surfaced looked
// anything like a manifest problem:
//
//   - an out-of-dictionary symbol landed with placeholder art (`PIC7` → `L5`, which `/config` does
//     not declare and `/symbols` only had a stale mock-up row for);
//   - the bottom row never exploded, because with the server dealing 3 rows into a 4-row window the
//     client's last visible row WAS the facade's bottom padding row — and every "the last strip
//     entry is off-screen buffer" guard in the engine correctly skipped it.
//
// WHAT IT PROVES.
//
//   1. THE URL, over the REAL `refreshContract` sliced out of `services/test-server/server.mjs` and
//      run against a stub `fetch`. The project asked for is the ENTRY'S `projectKey`; a game
//      without one still asks under its game key (the parity case — every online-published game);
//      and a game with no pointer at all is not asked for at all, but SAYS so, once.
//   2. THE MANIFEST MERGE in `apps/launcher-api/scripts/publish-game-bundle.mjs`: re-publishing a
//      bundle must not blank a pointer the online publisher wrote, and must add one when told.
//   3. THE TWO WRITERS AGREE with the reader on the field name — a typo here is silent, because
//      every consumer treats an absent pin as "fall back to the game key".
//   1b. THE SOURCE, over the same slice: since published runtime snapshots a runtime game's PLAYERS
//      boot the config frozen at Publish and its AUTHORING boots the live one, so its player mock
//      must ask for `source=published` and its authoring twin for `source=live` — each compared
//      against, and swapped into, its OWN mock. A standalone build keeps following `live`.
//   4. THE REPAIR, over the REAL `pinTestServerGameToProject` sliced out of `testServerManifest.ts`
//      and run against an in-memory R2. The desktop launcher writes this manifest itself with no
//      pointer and REPLACES the entry, so `/api/launcher/register-game` re-stamps it on every
//      publish: it must patch an existing entry without disturbing anything else, must never CREATE
//      one, must not write at all when the pin is already right, and must survive a lost CAS.
//   6. THE /admin STAMP, over the REAL `setTestServerGameTableCapable` (same CAS patch loop): it
//      sets and clears `tableCapable` on an own-bundle entry only, refuses an entry republished
//      since the admin looked (its `updatedAt`), survives a lost manifest CAS, and its action calls
//      `requireAdminPanel(locals, 'page')` before writing.

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileSlice, stripSliceTypes } from './lib/compile-slice.mjs';
import { lfReaderFrom } from './lib/read-lf.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// The repo checks out CRLF on Windows; every slice marker below is written with `\n`.
const read = lfReaderFrom(ROOT);

let failures = 0;
let ran = 0;
/** `await`s the body, so an ASYNC check that rejects fails instead of printing a ✓ and resolving
 *  into an unhandled rejection — which is exactly what the first draft of this file did. */
const check = async (label, fn) => {
	ran += 1;
	try {
		await fn();
		console.info(`  ✓ ${label}`);
	} catch (e) {
		failures += 1;
		console.error(`  ✗ ${label}\n      ${e.message}`);
	}
};
const eq = (actual, expected, what) => {
	const a = JSON.stringify(actual);
	const b = JSON.stringify(expected);
	if (a !== b) throw new Error(`${what}: expected ${b}, got ${a}`);
};

/** Slice one top-level declaration out of a source file by its opening marker and closing line. */
const sliceBetween = (source, label, start, end) => {
	const from = source.indexOf(start);
	if (from === -1) throw new Error(`could not find '${label}' (marker: ${start})`);
	const to = source.indexOf(end, from);
	if (to === -1) throw new Error(`could not find the end of '${label}' (marker: ${end})`);
	return source.slice(from, to + end.length);
};

const server = read('services/test-server/server.mjs');
const publisher = read('apps/launcher-api/scripts/publish-game-bundle.mjs');
const REGISTER = 'apps/launcher-api/src/routes/api/launcher/register-game/+server.ts';

// ---------- 1. the URL the live pull actually asks for ----------

// The REAL function, not a restatement of it: a fixture that hand-rolled the URL would prove the
// fixture. Everything it closes over is injected below.
const refreshSource = sliceBetween(
	server,
	'refreshContract',
	'async function refreshContract(',
	'\n}\n',
);
// From the `unpinnedWarned` Set, not from `warnUnpinned` itself: the once-per-game latch IS half of
// what this asserts, and slicing the arrow alone left the Set undeclared in the harness scope.
const warnSource = sliceBetween(
	server,
	'warnUnpinned',
	'const unpinnedWarned = new Set();',
	'\n};\n',
);

// The channel constants `refreshContract` closes over, sliced rather than restated so a renamed
// segment or a flipped source rule fails here.
const channelSource = sliceBetween(
	server,
	'AUTHORING + contractSourceFor',
	"const AUTHORING = 'authoring';",
	"? 'live' : 'published';\n",
);

const harness = async (entry, calls = 1, channels = Array(calls).fill(null), duringFetch) => {
	const asked = [];
	const warned = [];
	const swapped = [];
	const registry = { waysofwavesbuild: entry };
	const scope = {
		registry,
		contracts: {},
		own: (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined),
		CONTRACT_TTL_MS: 10_000,
		CONTRACT_TIMEOUT_MS: 4_000,
		// The contract the launcher would answer with for `test6` — the real shape, so a fingerprint
		// mismatch drives `swapMock` exactly as it would in the service.
		fetch: async (url) => {
			asked.push(url);
			duringFetch?.(registry);
			return {
				ok: true,
				json: async () => ({
					projectKey: 'test6',
					protocol: 'ways',
					cascade: true,
					grid: { reels: 5, rows: 4, rowsPerReel: [3, 4, 4, 4, 4], paylines: [] },
				}),
			};
		},
		normalizeContract: (raw, fallback) => ({
			protocol: raw?.protocol ?? fallback,
			cascade: raw?.cascade,
			grid: raw?.grid ?? null,
		}),
		fingerprintOf: (c) => JSON.stringify([c.protocol, c.cascade ?? null, c.grid ?? null]),
		swapMock: (key, contract, ch) => swapped.push({ key, channel: ch ?? null }),
		console: { info: () => {}, warn: (m) => warned.push(m) },
		AbortSignal: { timeout: () => undefined },
	};
	const keys = Object.keys(scope);
	// `calls` repeats INSIDE one scope, because the once-per-game latch lives in a module-level Set:
	// calling `harness` twice would build two scopes and two Sets, and prove nothing about it.
	const body =
		`${channelSource}\n${warnSource}\n${refreshSource}\n` +
		`for (const channel of ${JSON.stringify(channels)}) ` +
		`await refreshContract('waysofwavesbuild', channel ?? undefined);`;
	const run = compileSlice({
		what: 'verify-test-server-project-pin / testServerContract.ts#refreshContract',
		names: keys,
		body: `return (async () => { ${body} })();`,
	});
	await run(...keys.map((k) => scope[k]));
	return { asked, warned, swapped };
};

console.info('the live contract pull');

await check('a pinned game is read under its PROJECT key, not its game key', async () => {
	const { asked } = await harness({
		protocol: 'lines',
		projectKey: 'test6',
		docBase: 'https://app.invisiblewall.org',
		readToken: 'tok',
		fingerprint: 'stale',
	});
	eq(asked.length, 1, 'one fetch');
	if (!asked[0].includes('project=test6')) {
		throw new Error(`asked the wrong project: ${asked[0]}`);
	}
	if (asked[0].includes('project=waysofwavesbuild')) {
		throw new Error('still asking under the game key');
	}
});

await check('an unpinned-but-pointed game keeps asking under its game key (parity)', async () => {
	// Every game the online Game Maker published: `key === projectKey`, no `projectKey` field
	// needed, and this must behave exactly as it did before the field existed.
	const { asked } = await harness({
		protocol: 'lines',
		projectKey: null,
		docBase: 'https://app.invisiblewall.org',
		readToken: 'tok',
		fingerprint: 'stale',
	});
	eq(asked.length, 1, 'one fetch');
	if (!asked[0].includes('project=waysofwavesbuild')) {
		throw new Error(`lost the game-key fallback: ${asked[0]}`);
	}
});

await check('a game with no pointer is never fetched — and says so exactly once', async () => {
	// Three calls, because this runs on the RGS PATH: a warning per spin would bury the one that
	// matters as thoroughly as no warning at all.
	const { asked, warned } = await harness(
		{ protocol: 'lines', projectKey: null, docBase: null, readToken: null },
		3,
	);
	eq(asked.length, 0, 'no fetch without a pointer');
	eq(warned.length, 1, 'exactly one warning across three calls');
	if (!/no project pointer/.test(warned[0])) {
		throw new Error(`the warning does not name the cause: ${warned[0]}`);
	}
	if (!/shared default board/.test(warned[0])) {
		throw new Error(`the warning does not name the consequence: ${warned[0]}`);
	}
});

// ---------- 1b. which contract each mock follows ----------

console.info('the contract source');

/** The launcher's answer for `test6`, fingerprinted the way the service does it. */
const TEST6_FINGERPRINT = JSON.stringify([
	'ways',
	true,
	{ reels: 5, rows: 4, rowsPerReel: [3, 4, 4, 4, 4], paylines: [] },
]);
const pointed = (extra) => ({
	protocol: 'ways',
	projectKey: 'test6',
	docBase: 'https://app.invisiblewall.org',
	readToken: 'tok',
	...extra,
});
const sourceOf = (url) => new URL(url).searchParams.get('source');

await check("a runtime game's player mock follows the PUBLISHED contract", async () => {
	const { asked, swapped } = await harness(pointed({ runtime: 'lines', fingerprint: 'stale' }));
	eq(asked.map(sourceOf), ['published'], 'source asked for');
	eq(swapped, [{ key: 'waysofwavesbuild', channel: null }], 'swapped into the player mock');
});

await check(
	"a runtime game's authoring twin follows the LIVE contract, on its own mock",
	async () => {
		const { asked, swapped } = await harness(
			// The player mock already deals this board; the twin does not. Comparing against the player's
			// fingerprint would skip the swap and leave the twin on its stale board.
			pointed({ runtime: 'lines', fingerprint: TEST6_FINGERPRINT, authoringFingerprint: 'stale' }),
			1,
			['authoring'],
		);
		eq(asked.map(sourceOf), ['live'], 'source asked for');
		eq(swapped, [{ key: 'waysofwavesbuild', channel: 'authoring' }], 'swapped into the twin');
	},
);

await check('an unchanged twin is not rebuilt, even when the player mock differs', async () => {
	const { swapped } = await harness(
		pointed({ runtime: 'lines', fingerprint: 'other', authoringFingerprint: TEST6_FINGERPRINT }),
		1,
		['authoring'],
	);
	eq(swapped, [], 'no swap');
});

await check('the two channels poll on separate clocks', async () => {
	// One TTL window shared by both would let a player spin starve the twin's re-read (or the
	// reverse) for the whole window.
	const { asked } = await harness(
		pointed({ runtime: 'lines', fingerprint: 'stale', authoringFingerprint: 'stale' }),
		3,
		[null, 'authoring', null],
	);
	eq(asked.map(sourceOf), ['published', 'live'], 'one read per channel inside one TTL window');
});

await check('a refresh that lands DURING the fetch is compared against, not skipped', async () => {
	// The twin already dealt this board, so against the entry read before the fetch the answer is
	// "unchanged". But a `/refresh` mid-fetch rebuilt the twin on the manifest's board: the swap
	// must still happen, or the next authoring spin is dealt on the published board.
	const { swapped } = await harness(
		pointed({ runtime: 'lines', fingerprint: 'P', authoringFingerprint: TEST6_FINGERPRINT }),
		1,
		['authoring'],
		(registry) => {
			registry.waysofwavesbuild = { ...registry.waysofwavesbuild, authoringFingerprint: 'P' };
		},
	);
	eq(swapped, [{ key: 'waysofwavesbuild', channel: 'authoring' }], 'swapped onto the fresh twin');
});

await check('a game dropped from the manifest during the fetch is not re-created', async () => {
	const { swapped } = await harness(
		pointed({ runtime: 'lines', fingerprint: 'stale', authoringFingerprint: 'stale' }),
		1,
		['authoring'],
		(registry) => {
			delete registry.waysofwavesbuild;
		},
	);
	eq(swapped, [], 'no swap for a game that is gone');
});

await check('a standalone build keeps following LIVE — its config was baked from it', async () => {
	const { asked } = await harness(pointed({ fingerprint: 'stale' }));
	eq(asked.map(sourceOf), ['live'], 'source asked for');
});

// ---------- 2. the publisher's manifest merge ----------

console.info('the standalone publisher');

await check('re-publishing a bundle cannot blank a pointer it was not told about', () => {
	const merge = sliceBetween(
		publisher,
		'the manifest entry merge',
		'const previous = manifest.games[gameKey] ?? {};',
		'\t};\n',
	);
	const run = compileSlice({
		what: 'verify-test-server-project-pin / publish-game-bundle.mjs#manifest entry merge',
		names: [
			'manifest',
			'gameKey',
			'protocol',
			'name',
			'projectKey',
			'launcherOrigin',
			'readToken',
			'tableCapable',
		],
		body: `${merge} return manifest.games[gameKey];`,
	});
	// The online Game Maker wrote a full entry; this script is then run with none of the flags.
	const manifest = {
		games: {
			test6: {
				protocol: 'ways',
				name: 'Ways on Waves',
				projectKey: 'test6',
				docBase: 'https://app.invisiblewall.org',
				readToken: 'tok',
				grid: { reels: 5, rows: 4 },
				cascade: true,
				tableCapable: true,
			},
		},
	};
	const entry = run(
		manifest,
		'test6',
		'lines',
		'Ways on Waves',
		undefined,
		undefined,
		undefined,
		false,
	);
	eq(entry.projectKey, 'test6', 'projectKey survives');
	eq(entry.docBase, 'https://app.invisiblewall.org', 'docBase survives');
	eq(entry.readToken, 'tok', 'readToken survives');
	eq(entry.grid, { reels: 5, rows: 4 }, 'grid survives');
	eq(entry.cascade, true, 'cascade survives');
	eq(JSON.parse(JSON.stringify(entry)).tableCapable, undefined, 'no --table-capable: no stamp');
});

await check('the flags write the pointer the test server reads', () => {
	const merge = sliceBetween(
		publisher,
		'the manifest entry merge',
		'const previous = manifest.games[gameKey] ?? {};',
		'\t};\n',
	);
	const run = compileSlice({
		what: 'verify-test-server-project-pin / publish-game-bundle.mjs#manifest entry merge',
		names: [
			'manifest',
			'gameKey',
			'protocol',
			'name',
			'projectKey',
			'launcherOrigin',
			'readToken',
			'tableCapable',
		],
		body: `${merge} return manifest.games[gameKey];`,
	});
	const manifest = { games: {} };
	const entry = run(
		manifest,
		'waysofwavesbuild',
		'ways',
		'Ways on Waves',
		'test6',
		'https://app.invisiblewall.org',
		'tok',
		true,
	);
	eq(entry.projectKey, 'test6', 'projectKey written');
	eq(entry.tableCapable, true, '--table-capable stamps the build');
	eq(entry.docBase, 'https://app.invisiblewall.org', 'docBase written');
	eq(entry.readToken, 'tok', 'readToken written');
	eq(entry.protocol, 'ways', 'the ways protocol is accepted at all');
});

await check('the publisher accepts every protocol the test server mounts', () => {
	const accepted = /const MOCK_PROTOCOLS = \[([^\]]*)\]/.exec(publisher);
	const mounted = /const MOCK_PROTOCOLS = new Set\(\[([^\]]*)\]\)/.exec(server);
	if (!accepted || !mounted) throw new Error('could not find both protocol lists');
	const parse = (s) => [...s[1].matchAll(/'([a-z]+)'/g)].map((m) => m[1]).sort();
	eq(parse(accepted), parse(mounted), 'the two protocol lists');
});

// ---------- 3. one field name, three files ----------

console.info('the field name');

await check('writer, type and reader all spell the pin the same way', () => {
	const type = read('apps/launcher-api/src/lib/server/testServerManifest.ts');
	const publish = read('apps/launcher-api/src/lib/server/publishGame.ts');
	for (const [label, source, needle] of [
		['the manifest type', type, 'projectKey?: string;'],
		['the online publisher', publish, 'projectKey,'],
		['the standalone publisher', publisher, '{ projectKey }'],
		['the test server hydration', server, 'projectKey: typeof meta.projectKey'],
		['the test server read', server, 'meta.projectKey ?? key'],
		['the repair writer', type, 'pinTestServerGameToProject'],
		['the register endpoint', read(REGISTER), 'pinTestServerGameToProject'],
	]) {
		if (!source.includes(needle)) throw new Error(`${label} no longer carries \`${needle}\``);
	}
});

// ---------- 4. the repair: re-stamping a pointer the desktop launcher wiped ----------

console.info('the register-game repair');

const manifestModule = read('apps/launcher-api/src/lib/server/testServerManifest.ts');

/** One REAL function of the module, from its opening line, TypeScript stripped rather than
 *  re-typed by hand, so a change to its logic is a change to what runs here. */
const manifestSlice = (name, opening) =>
	stripSliceTypes(
		`testServerManifest.ts#${name}`,
		sliceBetween(manifestModule, name, opening, '\n}\n').replace(
			'export async function',
			'async function',
		),
	);
// The pin and the stamp both write through the module's one CAS patch loop, so it rides along.
const patchSource = manifestSlice(
	'patchTestServerGame',
	'async function patchTestServerGame<Stop extends string, Written extends string>(',
);
const pinSource = `${patchSource}\n${manifestSlice('pinTestServerGameToProject', 'export async function pinTestServerGameToProject(')}`;

/** Drive the real function against an in-memory manifest. `conflicts` makes the first N writes lose
 *  their CAS, which is the only way to exercise the retry loop. */
const pinHarness = (games, pin, opts) =>
	manifestHarness(pinSource, 'pinTestServerGameToProject', games, pin, opts);

/** Drive one sliced manifest writer (`fn(gameKey, arg)`) against an in-memory manifest. `rival`
 *  shapes what each CAS winner wrote (by default: a different game). */
const manifestHarness = async (
	source,
	fn,
	games,
	arg,
	{ conflicts = 0, gameKey = 'waysofwavesbuild', rival } = {},
) => {
	const writes = [];
	let store = JSON.stringify({ games }, null, 2);
	let etag = 'etag-0';
	let remaining = conflicts;
	class ConflictError extends Error {}
	const scope = {
		TEST_SERVER_MANIFEST_KEY: 'test_server/games.json',
		MANIFEST_MAX_ATTEMPTS: 6,
		ConflictError,
		parseManifest: (raw) => {
			try {
				const parsed = JSON.parse(raw ?? '');
				return { games: parsed.games ?? {} };
			} catch {
				return { games: {} };
			}
		},
		getObjectTextWithEtag: async () => ({ text: store, etag }),
		precondition: (e) => ({ ifMatch: e }),
		putObjectText: async (_key, text, _ct, cond) => {
			writes.push({ text, cond });
			if (remaining > 0) {
				remaining -= 1;
				const n = conflicts - remaining;
				// A LOST CAS WITH A REAL WINNER BEHIND IT. The store must actually CHANGE here, or the
				// retry proves nothing: a loop that read the manifest once and merely re-sent its stale
				// copy would pass just as well. The winner publishes a different game, so a correct
				// retry — which re-reads before merging — ends with BOTH that game and our pin, while a
				// read-once loop silently drops it. That is the exact bug the CAS exists to prevent.
				const before = JSON.parse(store).games;
				store = JSON.stringify(
					{
						games: rival
							? rival(before, n)
							: { ...before, [`rival${n}`]: { protocol: 'lines', name: `Rival ${n}` } },
					},
					null,
					2,
				);
				etag = `etag-${n}`;
				throw new ConflictError('precondition failed');
			}
			store = text;
		},
	};
	const keys = Object.keys(scope);
	const run = compileSlice({
		what: `verify-test-server-project-pin / testServerManifest.ts#${fn}`,
		names: [...keys, 'gameKey', 'arg'],
		body: `return (async () => { ${source} return ${fn}(gameKey, arg); })();`,
	});
	const outcome = await run(...keys.map((k) => scope[k]), gameKey, arg);
	return { outcome, writes, manifest: JSON.parse(store) };
};

const PIN = {
	projectKey: 'test6',
	docBase: 'https://app.invisiblewall.org',
	readToken: 'tok',
};
/** What the desktop launcher's own manifest write leaves behind: no pointer, and the online
 *  publisher's `grid`/`cascade` gone with it. */
const DESKTOP_WRITE = {
	protocol: 'lines',
	name: 'Ways on Waves',
	updatedAt: '2026-09-10T00:00:00Z',
};

await check('a wiped pointer is repaired', async () => {
	const { outcome, writes, manifest } = await pinHarness({ waysofwavesbuild: DESKTOP_WRITE }, PIN);
	eq(outcome, 'pinned', 'outcome');
	eq(writes.length, 1, 'one write');
	eq(manifest.games.waysofwavesbuild.projectKey, 'test6', 'projectKey');
	eq(manifest.games.waysofwavesbuild.docBase, PIN.docBase, 'docBase');
	eq(manifest.games.waysofwavesbuild.readToken, 'tok', 'readToken');
});

await check('everything the endpoint knows nothing about survives the patch', async () => {
	// The fields only the ONLINE publisher writes. A wholesale replace here would silently send the
	// mock back to its default board — the very bug this endpoint exists to prevent.
	const rich = {
		...DESKTOP_WRITE,
		runtime: 'lines',
		grid: { reels: 5, rows: 4, rowsPerReel: [3, 4, 4, 4, 4], paylines: [] },
		cascade: true,
	};
	const { manifest } = await pinHarness({ waysofwavesbuild: rich, hotfruits: DESKTOP_WRITE }, PIN);
	const e = manifest.games.waysofwavesbuild;
	eq(e.grid, rich.grid, 'grid');
	eq(e.cascade, true, 'cascade');
	eq(e.runtime, 'lines', 'runtime');
	eq(e.updatedAt, rich.updatedAt, 'updatedAt (this endpoint did not publish anything)');
	eq(manifest.games.hotfruits, DESKTOP_WRITE, 'the sibling game');
});

await check('the table-capable stamp follows the registration both ways', async () => {
	const stamped = await pinHarness(
		{ waysofwavesbuild: DESKTOP_WRITE },
		{ ...PIN, tableCapable: true },
	);
	eq(stamped.manifest.games.waysofwavesbuild.tableCapable, true, 'claimed: stamped');
	const again = await pinHarness(stamped.manifest.games, { ...PIN, tableCapable: true });
	eq(again.outcome, 'already-pinned', 'claimed again: nothing to write');
	const cleared = await pinHarness(stamped.manifest.games, PIN);
	eq(cleared.outcome, 'pinned', 'not claimed: written');
	eq(
		'tableCapable' in cleared.manifest.games.waysofwavesbuild,
		false,
		'not claimed: stamp removed',
	);
});

await check('a game with no manifest entry is never invented', async () => {
	// No bundle was uploaded under this key. Creating an entry would register a game the test server
	// would then serve zero files for.
	const { outcome, writes, manifest } = await pinHarness({ hotfruits: DESKTOP_WRITE }, PIN);
	eq(outcome, 'no-entry', 'outcome');
	eq(writes.length, 0, 'no write');
	eq(Object.keys(manifest.games), ['hotfruits'], 'games untouched');
});

await check(
	'a prototype-shadowing key cannot smuggle an entry past the never-create guard',
	async () => {
		// `constructor` passes `isValidGameKey` (lowercase, no separators), and on a plain JSON object
		// `games['constructor']` is the truthy `Object` function — so a truthiness test on the lookup
		// would take it for an existing entry and write a project READ TOKEN into a game nobody
		// published. `toString`/`valueOf`/`__proto__` are already refused by the key regex; this one is
		// not, which is why the guard has to be `Object.hasOwn` rather than the regex.
		const { outcome, writes } = await pinHarness({ hotfruits: DESKTOP_WRITE }, PIN, {
			gameKey: 'constructor',
		});
		eq(outcome, 'no-entry', 'outcome');
		eq(writes.length, 0, 'no write');
	},
);

await check('an already-correct pin costs a read and nothing else', async () => {
	// This runs on EVERY desktop publish, and the refresh it triggers re-hydrates every bundle —
	// so "no change ⇒ no write" is what keeps it cheap enough to sit in that path.
	const { outcome, writes } = await pinHarness(
		{ waysofwavesbuild: { ...DESKTOP_WRITE, ...PIN } },
		PIN,
	);
	eq(outcome, 'already-pinned', 'outcome');
	eq(writes.length, 0, 'no write');
});

await check('a stale pin (project reassigned) is corrected, not left alone', async () => {
	const stale = { ...DESKTOP_WRITE, ...PIN, projectKey: 'test5' };
	const { outcome, manifest } = await pinHarness({ waysofwavesbuild: stale }, PIN);
	eq(outcome, 'pinned', 'outcome');
	eq(manifest.games.waysofwavesbuild.projectKey, 'test6', 'projectKey corrected');
});

await check('a lost CAS is retried against the re-read manifest', async () => {
	const { outcome, writes, manifest } = await pinHarness({ waysofwavesbuild: DESKTOP_WRITE }, PIN, {
		conflicts: 2,
	});
	eq(outcome, 'pinned', 'outcome');
	eq(writes.length, 3, 'two losses then a win');
	eq(manifest.games.waysofwavesbuild.projectKey, 'test6', 'projectKey');
	// THE POINT OF THE TEST: each retry re-read, so the two rival publishers who won the races are
	// still in the manifest we wrote. A loop that reused its first read would have erased them.
	eq(Object.keys(manifest.games).sort(), ['rival1', 'rival2', 'waysofwavesbuild'], 'rivals kept');
	// Every attempt must carry the etag it just read — an unconditional write is how a concurrent
	// publisher's entry gets dropped (the whole reason this manifest is CAS-guarded).
	for (const w of writes) {
		if (!w.cond || typeof w.cond.ifMatch !== 'string') {
			throw new Error(`a write went out unguarded: ${JSON.stringify(w.cond)}`);
		}
	}
});

await check('the endpoint keeps the pin non-fatal and reports it', async () => {
	const src = read(REGISTER);
	// The POST itself lives in the shared helper since #868 (it adds the refresh secret), so the
	// endpoint is checked for CALLING it and the helper for what it sends and where.
	const refresh = read('apps/launcher-api/src/lib/server/testServerRefresh.ts');
	for (const [what, needle] of [
		['the pin result rides the response', 'purge, pin }'],
		['the failure is caught, not thrown', "return { status: 'error'"],
		['the refresh goes through the shared helper', 'postTestServerRefresh('],
		['the refresh is time-boxed', 'AbortSignal.timeout(REFRESH_TIMEOUT_MS)'],
		[
			'the project scope is the one already validated',
			'pinToProject(key, projectKey, launcherUrl.origin, tableCapable)',
		],
	]) {
		if (!src.includes(needle)) throw new Error(`${what}: missing \`${needle}\``);
	}
	// The pin must run AFTER the row is written — the registration is what was asked for.
	if (src.indexOf('pinToProject(key,') < src.indexOf('await createGame(')) {
		throw new Error('the pin runs before the game row is written');
	}
	// BOTH publishers must poke the SAME host. `env.ts` scopes `TEST_SERVER_URL` to the Game Config
	// tool's RGS probe and keeps it separate so that probe can be pointed elsewhere — aiming a
	// control call there would refresh one service while games are served from another.
	const publish = read('apps/launcher-api/src/lib/server/publishGame.ts');
	if (!refresh.includes("method: 'POST'")) {
		throw new Error('the refresh helper no longer POSTs');
	}
	if (!refresh.includes('ENV.GAMES_BASE_URL') || !refresh.includes('/refresh')) {
		throw new Error('the register-game refresh no longer goes to GAMES_BASE_URL');
	}
	if (src.includes('ENV.TEST_SERVER_URL') || refresh.includes('ENV.TEST_SERVER_URL')) {
		throw new Error('the register-game refresh is aimed at the RGS-probe host');
	}
	if (!publish.includes('GAMES_BASE_URL')) {
		throw new Error('publishGame no longer resolves its refresh host from GAMES_BASE_URL');
	}
});

await check('a refresh that arrives mid-hydrate is QUEUED, not dropped', () => {
	// The pin's whole point is that the running registry ends up holding it, and one publish makes
	// that a race: the desktop launcher POSTs /refresh, then register-game writes the pin and POSTs
	// again. Dropped, the second request is answered by a pass that read the manifest BEFORE the
	// write — so the pin stays in R2, unread, and the next publish overwrites it before any hydrate
	// ever sees it. Asserted at SOURCE level because the handler reaches R2, the mocks and the
	// registry, and cannot be stood up in a Node fixture; the behaviour is driven end-to-end by the
	// local-dir smoke run in the PR.
	if (!server.includes('let refreshPending = false;')) {
		throw new Error('the trailing-edge refresh queue is gone');
	}
	if (!/if \(refreshing\) \{\s*\n\s*refreshPending = true;/.test(server)) {
		throw new Error('a mid-hydrate refresh no longer sets the pending flag');
	}
	if (!/refreshPending = false;[\s\S]{0,200}runHydrate\(\)/.test(server)) {
		throw new Error('the queued refresh never re-runs the hydrate');
	}
	// The follow-up must run while `refreshing` is still held, or a third request would start a
	// SECOND concurrent hydrate against the same registry.
	const settle = server.slice(server.indexOf('const runHydrate ='));
	if (/refreshPending = false;[\s\S]{0,120}refreshing = false;/.test(settle)) {
		throw new Error('the follow-up hydrate releases the in-flight guard before it runs');
	}
});

// ---------- 5. operator host settings survive a republish ----------
//
// `hostSettings` is the operator config the test server injects into a game's page. It is set by
// hand on the manifest, so NO publisher writes it — and the online publisher REPLACES the entry, so
// it has to carry the field over the way it carries a runtime pin.

console.info('operator host settings');

const upsertSource = stripSliceTypes(
	'testServerManifest.ts#upsertTestServerGame',
	sliceBetween(
		manifestModule,
		'upsertTestServerGame',
		'export async function upsertTestServerGame(',
		'\n}\n',
	).replace('export async function', 'async function'),
);

const upsertHarness = async (games, entry, gameKey = 'bookofborutremake') => {
	let store = JSON.stringify({ games });
	class ConflictError extends Error {}
	const scope = {
		TEST_SERVER_MANIFEST_KEY: 'test_server/games.json',
		MANIFEST_MAX_ATTEMPTS: 6,
		ConflictError,
		parseManifest: (raw) => ({ games: JSON.parse(raw ?? '{}').games ?? {} }),
		getObjectTextWithEtag: async () => ({ text: store, etag: 'e' }),
		precondition: (e) => ({ ifMatch: e }),
		putObjectText: async (_key, text) => {
			store = text;
		},
	};
	const keys = Object.keys(scope);
	const run = compileSlice({
		what: 'verify-test-server-project-pin / testServerManifest.ts#upsertTestServerGame',
		names: [...keys, 'gameKey', 'entry'],
		body: `return (async () => { ${upsertSource} return upsertTestServerGame(gameKey, entry); })();`,
	});
	await run(...keys.map((k) => scope[k]), gameKey, entry);
	return JSON.parse(store).games[gameKey];
};

const HOST = { minSpinDuration: 3000, clock: true };
const REPUBLISH = { protocol: 'lines', name: 'Book of Borut', runtime: 'lines' };

await check('a republish keeps the operator settings set on the manifest', async () => {
	const after = await upsertHarness(
		{ bookofborutremake: { ...REPUBLISH, hostSettings: HOST } },
		REPUBLISH,
	);
	eq(after.hostSettings, HOST, 'hostSettings');
});

await check('an entry that states its own settings replaces them', async () => {
	const after = await upsertHarness(
		{ bookofborutremake: { ...REPUBLISH, hostSettings: HOST } },
		{ ...REPUBLISH, hostSettings: { clock: false } },
	);
	eq(after.hostSettings, { clock: false }, 'hostSettings');
});

await check('no settings before ⇒ none invented', async () => {
	const after = await upsertHarness({ bookofborutremake: REPUBLISH }, REPUBLISH);
	eq('hostSettings' in after, false, 'no hostSettings key');
});

await check('the runtime pin still survives beside them', async () => {
	const after = await upsertHarness(
		{ bookofborutremake: { ...REPUBLISH, runtimeVersion: '42', hostSettings: HOST } },
		REPUBLISH,
	);
	eq([after.runtimeVersion, after.hostSettings], ['42', HOST], 'pin + settings');
});

await check('the test server reads the same field name', () => {
	if (!server.includes('validHostSettings(meta.hostSettings')) {
		throw new Error('services/test-server/server.mjs no longer reads `hostSettings`');
	}
});

// ---------- 6. the /admin table-capable stamp ----------
//
// The desktop launcher does not claim `tableCapable` on register-game yet, so the owner stamps a
// rebuilt desktop build from /admin (`?/setTableCapable`). The writer is the REAL
// `setTestServerGameTableCapable`, through the same CAS patch loop as the pin.

console.info('the /admin table-capable stamp');

const stampSource = `${patchSource}\n${manifestSlice('setTestServerGameTableCapable', 'export async function setTestServerGameTableCapable(')}`;
const stampHarness = (games, stamp, opts) =>
	manifestHarness(stampSource, 'setTestServerGameTableCapable', games, stamp, opts);
const DESKTOP_BUILD = { ...DESKTOP_WRITE, ...PIN, grid: { reels: 5, rows: 3, paylines: [] } };
const STAMP = { tableCapable: true, seenUpdatedAt: DESKTOP_WRITE.updatedAt };
const CLEAR = { tableCapable: false, seenUpdatedAt: DESKTOP_WRITE.updatedAt };

await check('set: the stamp is written, and nothing else moves', async () => {
	const { outcome, writes, manifest } = await stampHarness(
		{ waysofwavesbuild: DESKTOP_BUILD, hotfruits: DESKTOP_WRITE },
		STAMP,
	);
	eq(outcome, 'stamped', 'outcome');
	eq(writes.length, 1, 'one write');
	eq(writes[0].cond, { ifMatch: 'etag-0' }, 'under the manifest ETag');
	eq(manifest.games.waysofwavesbuild, { ...DESKTOP_BUILD, tableCapable: true }, 'the entry');
	eq(manifest.games.hotfruits, DESKTOP_WRITE, 'the sibling game');
});

await check('clear: the stamp is removed, not set false', async () => {
	const { outcome, manifest } = await stampHarness(
		{ waysofwavesbuild: { ...DESKTOP_BUILD, tableCapable: true } },
		CLEAR,
	);
	eq(outcome, 'cleared', 'outcome');
	eq(manifest.games.waysofwavesbuild, DESKTOP_BUILD, 'the entry, without the key');
});

await check('already so: a read and no write, either way', async () => {
	const on = await stampHarness({ waysofwavesbuild: { ...DESKTOP_BUILD, tableCapable: true } }, STAMP); // prettier-ignore
	const off = await stampHarness({ waysofwavesbuild: DESKTOP_BUILD }, CLEAR);
	eq([on.outcome, on.writes.length, off.outcome, off.writes.length], ['unchanged', 0, 'unchanged', 0], 'outcomes'); // prettier-ignore
});

await check('CAS: a build republished since the admin looked is never stamped', async () => {
	const { outcome, writes } = await stampHarness(
		{ waysofwavesbuild: { ...DESKTOP_BUILD, updatedAt: '2026-10-09T00:00:00Z' } },
		STAMP,
	);
	eq([outcome, writes.length], ['changed', 0], 'refused, nothing written');
});

await check('CAS: a lost manifest race is retried against the re-read manifest', async () => {
	const { outcome, writes, manifest } = await stampHarness({ waysofwavesbuild: DESKTOP_BUILD }, STAMP, {
		conflicts: 2,
	}); // prettier-ignore
	eq([outcome, writes.length], ['stamped', 3], 'two losses then a win');
	eq(Object.keys(manifest.games).sort(), ['rival1', 'rival2', 'waysofwavesbuild'], 'rivals kept');
	for (const w of writes) {
		if (typeof w.cond?.ifMatch !== 'string') throw new Error('a write went out unguarded');
	}
	eq(manifest.games.waysofwavesbuild.tableCapable, true, 'stamped');
});

await check('CAS: a race lost to a republish of THIS build is refused on the re-read', async () => {
	const { outcome, writes, manifest } = await stampHarness({ waysofwavesbuild: DESKTOP_BUILD }, STAMP, {
		conflicts: 1,
		rival: (games) => ({ ...games, waysofwavesbuild: { ...DESKTOP_WRITE, updatedAt: '2026-10-09T00:00:00Z' } }),
	}); // prettier-ignore
	eq([outcome, writes.length], ['changed', 1], 'one lost write, then refused');
	eq(
		'tableCapable' in manifest.games.waysofwavesbuild,
		false,
		'the republished entry is unstamped',
	);
});

await check('a shared-runtime entry is refused: it is sold its table anyway', async () => {
	const { outcome, writes } = await stampHarness(
		{ waysofwavesbuild: { ...DESKTOP_BUILD, runtime: 'lines' } },
		STAMP,
	);
	eq([outcome, writes.length], ['runtime', 0], 'refused, nothing written');
});

await check('no entry, or a prototype key: never invented', async () => {
	const missing = await stampHarness({ hotfruits: DESKTOP_WRITE }, STAMP);
	const proto = await stampHarness({ hotfruits: DESKTOP_WRITE }, STAMP, { gameKey: 'constructor' });
	eq([missing.outcome, missing.writes.length, proto.outcome, proto.writes.length], ['no-entry', 0, 'no-entry', 0], 'outcomes'); // prettier-ignore
});

await check('the admin action is admin-only and goes through this writer', () => {
	const admin = read('apps/launcher-api/src/routes/(app)/admin/+page.server.ts');
	const start = admin.indexOf('\tsetTableCapable: async');
	if (start < 0) throw new Error('admin ?/setTableCapable is gone');
	const next = admin.slice(start + 1).search(/\n\t[a-zA-Z]+: async/);
	const block = admin.slice(start, next < 0 ? undefined : start + 1 + next);
	const gate = block.indexOf("await requireAdminPanel(locals, 'page')");
	if (gate < 0) throw new Error("?/setTableCapable does not call requireAdminPanel(locals, 'page')");
	const write = block.indexOf('setTestServerGameTableCapable(');
	if (write < 0 || write < gate) throw new Error('?/setTableCapable writes before (or without) its admin gate'); // prettier-ignore
});

console.info(failures === 0 ? `\nAll ${ran} checks passed.` : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
