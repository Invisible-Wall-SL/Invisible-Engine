/**
 * Publish writes an online arcade game's game server address (`docs/design/phase-11.md` P11.2 (c),
 * `docs/design/realtime-multiplayer.md` §10):
 *   pnpm --filter launcher-api check:online-publish
 *
 * Runs the REAL `publishGame.ts` (its gates, the launch URL it registers, the manifest entry) over
 * an in-memory R2. Stubbed: R2, the project and game rows, the snapshot store, the bundle assemble,
 * the sound and flow checks, the bug store and the test server's refresh. What it pins:
 *  - an online game (`arcade.online`) with `GAME_SERVER_URL` set empty is refused
 *    (`no-game-server`) by the gate and by the publish, before anything of it is written; so is an
 *    address that is not ws(s):// or http(s)://;
 *  - otherwise its launch URL carries `rooms_url` = the address (trailing slash dropped; unset, the
 *    live `wss://rooms.invisiblewall.org`), the exact parameter `apps/lines` `game/online.ts` boots
 *    from, beside the `project` it joins;
 *  - an offline arcade game and a slot publish with no address and carry no `rooms_url`;
 *  - an authoring launch of the online game keeps its `rooms_url`;
 *  - every game card's link as it is handed out (`gameLinks.ts`, the home grid and Game Maker): an
 *    online project's card gets `rooms_url` once (a desktop standalone build's stored URL too, with
 *    `rooms_game` when it names no project), from the launcher's address; one that has it is not
 *    doubled; a card that cannot join (no address, no published online config) is refused with the
 *    reason; any other card is returned byte for byte;
 *  - the runtime says a launch has no game server address on its own screen;
 *  - draft sounds never refuse a publish (the owner's call, 2026-11-13): the gate passes, the
 *    publish names them in its result, and a bulk run through the REAL `publishAllJob.ts` →
 *    `publishAllRunner.ts` publishes the game and records them on its item;
 *  - art that will not ship: a flipbook clip short of frames is refused (`clip-missing`) before
 *    anything is staged or written, and only the owner role may push past it (the REAL
 *    `/api/game-maker/publish`); a placed region or bound symbol frame in no shipped atlas never
 *    refuses, and the result names it;
 *  - a publish that fails after registering the game puts the manifest entry and the game row back
 *    as they were (gone, for a first publish), and a failed put-back never hides the real error;
 *    one whose commit landed and lost only its answer keeps the snapshot and the registration.
 */
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import type { GameConfigDoc } from 'game-config';

const R2 = new Map<string, string>();
const sortedKeys = (prefix: string) => [...R2.keys()].filter((k) => k.startsWith(prefix)).sort();
const src = (rel: string) => new URL(`../src/${rel}`, import.meta.url).href;
function mockAll(rel: string, namedExports: Record<string, unknown>): void {
	const text = readFileSync(new URL(`../src/${rel}`, import.meta.url), 'utf8');
	const all: Record<string, unknown> = {};
	for (const m of text.matchAll(/^export (?:async )?(?:function\*?|class|const|let) (\w+)/gm)) {
		all[m[1]] = () => {
			throw new Error(`fixture: ${rel} ${m[1]} is not faked`);
		};
	}
	for (const name of Object.keys(namedExports)) {
		if (!(name in all)) throw new Error(`fixture: ${rel} has no export ${name}`);
	}
	mock.module(src(rel), { namedExports: { ...all, ...namedExports } });
}

mockAll('lib/server/r2.ts', {
	precondition: () => undefined,
	objectExists: async (key: string) => R2.has(key),
	getObjectText: async (key: string) => R2.get(key) ?? null,
	getObjectTextWithEtag: async (key: string) =>
		R2.has(key) ? { text: R2.get(key)!, etag: '"e"' } : null,
	putObjectText: async (key: string, text: string) => {
		R2.set(key, text);
		return '"e"';
	},
	listAllKeys: async (prefix: string) => sortedKeys(prefix),
	listAllObjects: async (prefix: string) =>
		sortedKeys(prefix).map((key) => ({ key, size: R2.get(key)!.length, lastModified: 1 })),
});

const CLIENT = 'invisible_wall';
const KINDS: Record<string, string> = {
	salmonsonline: 'arcade',
	arcadeoffline: 'arcade',
	slotgame: 'lines',
	draftslot: 'lines',
	shortclip: 'lines',
	blankart: 'lines',
};
const CONFIGS: Record<string, GameConfigDoc> = {
	salmonsonline: {
		family: 'arcade',
		outcome: 'rules',
		arcade: { field: { w: 800, h: 600 }, online: { maxPlayers: 4 } },
	} as GameConfigDoc,
	arcadeoffline: {
		family: 'arcade',
		outcome: 'rules',
		arcade: { field: { w: 800, h: 600 } },
	} as GameConfigDoc,
	slotgame: {} as GameConfigDoc,
	draftslot: {} as GameConfigDoc,
	shortclip: {} as GameConfigDoc,
	blankart: {} as GameConfigDoc,
};
/** What the art export reports as placed but not shipped, per project. */
const ART: Record<string, object> = {
	shortclip: { clipMissing: [{ clipId: 'coinSpin', frames: ['coin_07', 'coin_08'] }] },
	blankart: { missing: ['logo_glow', 'frame_top'] },
};
const SYMBOL_INDEX: Record<string, object> = { blankart: { missing: ['h1_blur'] } };
/** The shipped sounds still marked draft, per project — what the sound check would answer. */
const DRAFTS: Record<string, string[]> = { draftslot: ['sfx_coin', 'sfx_win'] };
mockAll('lib/server/projects.ts', {
	projectGameType: async (key: string) => KINDS[key] ?? null,
	projectClientKey: async () => CLIENT,
	projectName: async (key: string) => key,
	getOrMintReadToken: async (key: string) => `tok-${key}`,
	canAccessProject: async () => true,
	DEFAULT_PROJECT_KEY: 'cloud',
});
const URLS = new Map<string, string>();
const NAMES = new Map<string, string>();
/** How many more writes of a game's URL succeed: 1 lets a publish write it and fails its put-back. */
let urlWritesLeft = Infinity;
mockAll('lib/server/games.ts', {
	gameExists: async (key: string) => URLS.has(key),
	getGame: async (key: string) =>
		URLS.has(key)
			? { key, url: URLS.get(key)!, name: NAMES.get(key) ?? key, projectKey: key }
			: undefined,
	createGame: async (key: string, name: string, url: string) => {
		URLS.set(key, url);
		NAMES.set(key, name);
	},
	deleteGame: async (key: string) => {
		URLS.delete(key);
		NAMES.delete(key);
	},
	setGameUrl: async (key: string, url: string) => {
		if (urlWritesLeft-- <= 0) throw new Error('fixture: the put-back failed');
		URLS.set(key, url);
	},
	renameGame: async (key: string, name: string) => void NAMES.set(key, name),
	setGameProject: async () => undefined,
});
const STAGED: string[] = [];
const DISCARDED: string[] = [];
/** Set to make the step that switches players to the new snapshot fail: `lost` before the pointer
 *  moved, `landed` after it (only the answer is lost). */
let failCommit: false | 'lost' | 'landed' = false;
/** The snapshot the published pointer names, once a commit has landed. */
let live: string | null = null;
mockAll('lib/server/publishedRuntime.ts', {
	currentPointer: async () => null,
	readSnapshotBundle: async () => null,
	stageSnapshot: async (_client: string, project: string) => {
		STAGED.push(project);
		return {
			id: 's1',
			createdAt: '2026-10-29T00:00:00.000Z',
			by: null,
			flow: 'absent',
			files: 0,
			bytes: 0,
		};
	},
	livePointer: async () => (live ? { version: 1, current: live, snapshots: [] } : null),
	commitSnapshot: async (_client: string, _project: string, meta: { id: string }) => {
		if (failCommit === 'landed') live = meta.id;
		if (failCommit) throw new Error('fixture: the commit was lost');
	},
	discardSnapshot: async (_client: string, project: string) => void DISCARDED.push(project),
});
mockAll('lib/server/runtimeBundle.ts', {
	buildRuntimeBundle: async (project: string) => ({
		config: CONFIGS[project],
		symbols: { map: {}, index: { ...SYMBOL_INDEX[project] } },
		doc: { scenes: [] },
		componentDefs: {},
		editorArt: { spinesMissing: [], ...ART[project] },
	}),
});
mockAll('lib/server/soundPublishCheck.ts', {
	checkSoundsForPublish: async (_client: string, project: string) => ({
		unapproved: DRAFTS[project] ?? [],
		licences: { total: 0, approved: 0, byLicence: {} },
	}),
});
mockAll('lib/server/flowV2Validation.ts', {
	checkFlowV2ForPublish: async () => ({ status: 'absent' }),
	checkShippedFlowV2: async () => ({ status: 'absent' }),
	describeFlowErrors: () => [],
	flowGateRefusal: () => null,
	flowScreensMissing: () => [],
});
mockAll('lib/server/runtimeBundleCache.ts', {
	invalidateRuntimeBundle: () => undefined,
	withDeployWrite: async <T>(_project: string, run: () => Promise<T>) => run(),
});
/** Projects whose PUBLISHED config is the online one (what the game server deals a room from). */
const PUBLISHED = new Set(['salmonsonline']);
mockAll('lib/server/gameServerConfig.ts', {
	publishedGameConfig: async (project: string) =>
		PUBLISHED.has(project)
			? { found: true, snapshot: 's1', doc: CONFIGS[project] }
			: { found: false, reason: 'unpublished' },
});
mockAll('lib/server/bugReportsStore.ts', { resolveFixedBugs: async () => undefined });
mockAll('lib/server/director/store.ts', { liveRunOnProject: async () => null });
mockAll('lib/server/auth.ts', {
	SESSION_COOKIE: 'session',
	setActiveProjectKey: async () => undefined,
});
mockAll('lib/server/gameMakerAccess.ts', { canPublishFromGameMaker: async () => true });
mockAll('lib/server/testServerRefresh.ts', {
	postTestServerRefresh: async () => new Response(null, { status: 202 }),
});

const { publishGame, publishGateRefusal, PublishBlockedError } =
	await import('../src/lib/server/publishGame.ts');
const { startPublishAllJob } = await import('../src/lib/server/publishAllJob.ts');
const { gameConfigDocKey } = await import('../src/lib/server/projectPaths.ts');
const { TEST_SERVER_MANIFEST_KEY } = await import('../src/lib/server/testServerManifest.ts');
const { asAuthoringLaunch } = await import('../src/lib/gameLaunch.ts');
const { withGameServerLinks } = await import('../src/lib/server/gameLinks.ts');
const { OWNER_ROLE } = await import('../src/lib/launcherGates.ts');
const publishRoute = await import('../src/routes/api/game-maker/publish/+server.ts');

for (const [key, config] of Object.entries(CONFIGS))
	R2.set(gameConfigDocKey(CLIENT, key), JSON.stringify(config));
R2.set('test_server/_runtime/arcade/current.json', JSON.stringify({ version: 1 }));
R2.set('test_server/_runtime/lines/current.json', JSON.stringify({ version: 1 }));

let failures = 0;
async function check(name: string, fn: () => void | Promise<void>) {
	try {
		await fn();
		console.log(`  ok  ${name}`);
	} catch (e) {
		failures++;
		console.error(`  FAIL ${name}\n       ${e instanceof Error ? e.message : String(e)}`);
	}
}
function assert(cond: unknown, msg: string): asserts cond {
	if (!cond) throw new Error(msg);
}
const ORIGIN = 'https://app.invisiblewall.org';
const publish = (key: string) => publishGame(key, ORIGIN);
const refusedWith = async (key: string, reason: string) => {
	const gate = await publishGateRefusal(key);
	assert(gate?.reason === reason, `the gate said ${gate?.reason ?? 'nothing'}, want ${reason}`);
	try {
		await publish(key);
	} catch (e) {
		assert(e instanceof PublishBlockedError, `threw ${String(e)}`);
		assert(e.reason === reason, `refused for ${e.reason}, want ${reason}`);
		assert(/GAME_SERVER_URL/.test(e.message), `names no GAME_SERVER_URL: ${e.message}`);
		return;
	}
	throw new Error('published');
};
const manifestGames = () =>
	R2.has(TEST_SERVER_MANIFEST_KEY)
		? (JSON.parse(R2.get(TEST_SERVER_MANIFEST_KEY)!) as { games: Record<string, object> }).games
		: {};
const manifestHas = (key: string) => key in manifestGames();
/** The real publish endpoint, as `role` posting `body`. */
const postPublish = async (role: string, body: object) => {
	const url = new URL(`${ORIGIN}/api/game-maker/publish`);
	const res: Response = await publishRoute.POST({
		request: new Request(url, { method: 'POST', body: JSON.stringify(body) }),
		locals: { user: { id: 'u1', role, email: 'publisher@example.test' } },
		url,
		cookies: { get: () => undefined },
	} as never);
	return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
/** The game's registration as players and the test server see it. */
const registration = (key: string) =>
	JSON.stringify({
		entry: manifestGames()[key] ?? null,
		url: URLS.get(key) ?? null,
		name: NAMES.get(key) ?? null,
	});
const failingPublish = async (key: string, how: 'lost' | 'landed' = 'lost') => {
	failCommit = how;
	try {
		await publish(key);
	} catch (e) {
		return e instanceof Error ? e.message : String(e);
	} finally {
		failCommit = false;
		live = null;
	}
	throw new Error('published');
};
const paramsOf = (url: string) => new URL(url).searchParams;

console.log('check:online-publish');

await check('an online game with no game server address is refused, nothing written', async () => {
	process.env.GAME_SERVER_URL = '';
	await refusedWith('salmonsonline', 'no-game-server');
	process.env.GAME_SERVER_URL = ' \n';
	await refusedWith('salmonsonline', 'no-game-server');
	assert(!URLS.has('salmonsonline'), 'a game row was written');
	assert(!manifestHas('salmonsonline'), 'a manifest entry was written');
});

await check('an address that is not ws(s):// or http(s):// is refused', async () => {
	process.env.GAME_SERVER_URL = 'rooms.invisiblewall.org';
	await refusedWith('salmonsonline', 'no-game-server');
	process.env.GAME_SERVER_URL = 'ftp://rooms.invisiblewall.org';
	await refusedWith('salmonsonline', 'no-game-server');
	for (const junk of ['wss://', 'wss://rooms invisible wall', 'wss://rooms.invisiblewall.org x']) {
		process.env.GAME_SERVER_URL = junk;
		await refusedWith('salmonsonline', 'no-game-server');
	}
	assert(!URLS.has('salmonsonline'), 'a game row was written');
});

await check(
	'offline arcade and slot games publish with no address, without rooms_url',
	async () => {
		process.env.GAME_SERVER_URL = '';
		for (const key of ['arcadeoffline', 'slotgame']) {
			assert((await publishGateRefusal(key)) === null, `${key}: the gate refused it`);
			const { url } = await publish(key);
			assert(!paramsOf(url).has('rooms_url'), `${key}: ${url}`);
			assert(URLS.get(key) === url, `${key}: the game row holds another URL`);
		}
		process.env.GAME_SERVER_URL = 'wss://rooms.invisiblewall.org';
		for (const key of ['arcadeoffline', 'slotgame'])
			assert(!paramsOf((await publish(key)).url).has('rooms_url'), `${key} gained rooms_url`);
	},
);

await check('an online game publishes with rooms_url = the address', async () => {
	process.env.GAME_SERVER_URL = 'wss://rooms.invisiblewall.org/\n';
	assert((await publishGateRefusal('salmonsonline')) === null, 'the gate refused it');
	const { url } = await publish('salmonsonline');
	const params = paramsOf(url);
	assert(params.get('rooms_url') === 'wss://rooms.invisiblewall.org', url);
	assert(params.get('project') === 'salmonsonline', `joins no game: ${url}`);
	assert(URLS.get('salmonsonline') === url, 'the game row holds another URL');
	assert(manifestHas('salmonsonline'), 'no manifest entry');
	const authoring = paramsOf(asAuthoringLaunch(url));
	assert(authoring.get('rooms_url') === 'wss://rooms.invisiblewall.org', 'authoring lost it');
	process.env.GAME_SERVER_URL = 'ws://localhost:2567';
	assert(paramsOf((await publish('salmonsonline')).url).get('rooms_url') === 'ws://localhost:2567');
	delete process.env.GAME_SERVER_URL;
	const { url: unset } = await publish('salmonsonline');
	assert(paramsOf(unset).get('rooms_url') === 'wss://rooms.invisiblewall.org', `unset: ${unset}`);
});

await check(
	'draft sounds never refuse a publish: it ships, and its result names them',
	async () => {
		assert((await publishGateRefusal('draftslot')) === null, 'the gate refused it');
		const result = await publish('draftslot');
		assert(result.draftSounds.join() === 'sfx_coin,sfx_win', `drafts: ${result.draftSounds}`);
		assert(URLS.get('draftslot') === result.url, 'no game row');
		assert(manifestHas('draftslot'), 'no manifest entry');
		assert((await publish('slotgame')).draftSounds.length === 0, 'a game with no draft lists some');
	},
);

await check(
	'a bulk run publishes a game with draft sounds and records them on its item',
	async () => {
		URLS.delete('draftslot');
		const job = startPublishAllJob({
			targets: [
				{ key: 'draftslot', name: 'Draft slot' },
				{ key: 'slotgame', name: 'Slot game' },
			],
			scope: 'published',
			launcherOrigin: ORIGIN,
			startedBy: 'publisher@example.test',
		});
		for (let i = 0; job.finishedAt === null && i < 200; i++) {
			await new Promise((tick) => setTimeout(tick, 5));
		}
		assert(job.finishedAt !== null, 'the run never finished');
		const [drafted, clean] = job.items;
		assert(drafted.status === 'ok', `draftslot: ${drafted.status} ${drafted.message ?? ''}`);
		assert(drafted.draftSounds?.join() === 'sfx_coin,sfx_win', `item: ${JSON.stringify(drafted)}`);
		assert(URLS.has('draftslot'), 'draftslot was not published');
		assert(clean.status === 'ok' && clean.draftSounds === undefined, JSON.stringify(clean));
	},
);

await check('a flipbook clip short of frames is refused before anything is written', async () => {
	delete process.env.GAME_SERVER_URL;
	try {
		await publish('shortclip');
	} catch (e) {
		assert(e instanceof PublishBlockedError, `threw ${String(e)}`);
		assert(e.reason === 'clip-missing', `refused for ${e.reason}`);
		assert(e.details.join() === 'clip "coinSpin": coin_07, coin_08', `details: ${e.details}`);
		assert(!STAGED.includes('shortclip'), 'a snapshot was staged');
		assert(!URLS.has('shortclip'), 'a game row was written');
		assert(!manifestHas('shortclip'), 'a manifest entry was written');
		return;
	}
	throw new Error('published');
});

await check('only the owner role may publish past a clip short of frames', async () => {
	const publisher = OWNER_ROLE === 'developer' ? 'artist' : 'developer';
	const refused = await postPublish(publisher, { project: 'shortclip' });
	assert(refused.status === 409 && refused.body.reason === 'clip-missing', JSON.stringify(refused));
	assert(refused.body.canOverride === false, 'a publisher was offered the override');
	const pushed = await postPublish(publisher, { project: 'shortclip', allowClipMissing: true });
	assert(pushed.status === 403, `a publisher's override answered ${pushed.status}`);
	assert(!URLS.has('shortclip') && !manifestHas('shortclip'), 'a publisher published it');

	const asked = await postPublish(OWNER_ROLE, { project: 'shortclip' });
	assert(asked.status === 409 && asked.body.canOverride === true, JSON.stringify(asked));
	assert(!URLS.has('shortclip'), 'the owner published it without overriding');
	const shipped = await postPublish(OWNER_ROLE, { project: 'shortclip', allowClipMissing: true });
	assert(shipped.status === 200, `the owner's override answered ${shipped.status}`);
	const clips = shipped.body.clipMissing as { clipId: string }[];
	assert(clips.map((c) => c.clipId).join() === 'coinSpin', `result: ${JSON.stringify(clips)}`);
	assert(URLS.has('shortclip') && manifestHas('shortclip'), 'the override published nothing');
});

await check(
	'art in no shipped atlas never refuses a publish, and its result names it',
	async () => {
		const result = await publish('blankart');
		assert(result.regionsMissing.scene.join() === 'logo_glow,frame_top', 'no placed regions named');
		assert(result.regionsMissing.symbols.join() === 'h1_blur', 'no symbol frames named');
		assert(result.clipMissing.length === 0, 'a game with whole clips lists some');
		assert(manifestHas('blankart'), 'no manifest entry');
		const clean = await publish('slotgame');
		assert(
			clean.regionsMissing.scene.length === 0 && clean.regionsMissing.symbols.length === 0,
			'a game with all its art lists some as missing',
		);
	},
);

await check('a republish that fails puts the manifest entry and the game row back', async () => {
	await publish('slotgame');
	NAMES.set('slotgame', 'The live name');
	const before = registration('slotgame');
	process.env.GAME_SERVER_URL = 'wss://rooms.invisiblewall.org';
	const beforeOnline = registration('salmonsonline');
	process.env.GAME_SERVER_URL = 'ws://localhost:2567';
	try {
		assert(/the commit was lost/.test(await failingPublish('slotgame')), 'another error surfaced');
		assert(registration('slotgame') === before, `left as ${registration('slotgame')}`);
		assert(/the commit was lost/.test(await failingPublish('salmonsonline')), 'another error');
		assert(
			registration('salmonsonline') === beforeOnline,
			`a failed publish left its new launch URL: ${registration('salmonsonline')}`,
		);
	} finally {
		delete process.env.GAME_SERVER_URL;
	}
});

await check('a first publish that fails leaves no manifest entry and no game row', async () => {
	URLS.delete('draftslot');
	NAMES.delete('draftslot');
	const manifest = JSON.parse(R2.get(TEST_SERVER_MANIFEST_KEY)!) as { games: object };
	delete (manifest.games as Record<string, object>).draftslot;
	R2.set(TEST_SERVER_MANIFEST_KEY, JSON.stringify(manifest));
	const others = Object.keys(manifestGames()).join();
	assert(/the commit was lost/.test(await failingPublish('draftslot')), 'another error surfaced');
	assert(!manifestHas('draftslot'), 'the failed publish left a manifest entry');
	assert(!URLS.has('draftslot'), 'the failed publish left a game row');
	assert(Object.keys(manifestGames()).join() === others, 'another game left the manifest');
});

await check('a commit that landed keeps its snapshot and its registration', async () => {
	await publish('slotgame');
	const before = registration('slotgame');
	process.env.GAME_SERVER_URL = 'wss://rooms.invisiblewall.org';
	await publish('salmonsonline');
	process.env.GAME_SERVER_URL = 'ws://localhost:2567';
	DISCARDED.length = 0;
	try {
		assert(/the commit was lost/.test(await failingPublish('salmonsonline', 'landed')), 'no error');
		assert(!DISCARDED.includes('salmonsonline'), 'the snapshot players are on was deleted');
		const url = paramsOf(URLS.get('salmonsonline')!).get('rooms_url');
		assert(url === 'ws://localhost:2567', `the registration was put back: ${url}`);
		await failingPublish('slotgame');
		assert(DISCARDED.includes('slotgame'), 'a snapshot nobody is on was kept');
		assert(registration('slotgame') === before, 'its registration was not put back');
	} finally {
		delete process.env.GAME_SERVER_URL;
	}
});

await check('a put-back that fails never hides why the publish failed', async () => {
	urlWritesLeft = 1;
	try {
		assert(/the commit was lost/.test(await failingPublish('slotgame')), 'the put-back error won');
		assert(urlWritesLeft < 0, 'the put-back was never tried');
	} finally {
		urlWritesLeft = Infinity;
	}
	await publish('slotgame');
});

await check('a card of a game that is not online is handed out byte for byte', async () => {
	process.env.GAME_SERVER_URL = 'wss://rooms.invisiblewall.org';
	const cards = [
		{ key: 'slotgame', url: 'https://g.test/slotgame/?runtime=1&lang=en', projectKey: 'slotgame' },
		{ key: 'arcadeoffline', url: 'https://g.test/a/?x=1', projectKey: 'arcadeoffline' },
		{ key: 'global', url: 'https://g.test/global/?x=1', projectKey: null },
	];
	for (const [i, out] of (await withGameServerLinks(cards)).entries()) {
		assert(out.url === cards[i].url, `${out.key}: ${out.url}`);
		assert(out.launchRefusal === null, `${out.key} refused: ${out.launchRefusal}`);
	}
});

const DESKTOP =
	'https://games.invisiblewall.org/salmonsbuild/?sessionID=demo' +
	'&rgs_url=games.invisiblewall.org%2Fapi%2Fsalmonsbuild&lang=en&currency=EUR&device=desktop';
const desktopCard = { key: 'salmonsbuild', url: DESKTOP, projectKey: 'salmonsonline' };

await check("a desktop standalone build's card joins its project's rooms", async () => {
	process.env.GAME_SERVER_URL = 'wss://rooms.invisiblewall.org/';
	const [out] = await withGameServerLinks([desktopCard]);
	assert(out.launchRefusal === null, `refused: ${out.launchRefusal}`);
	const params = paramsOf(out.url);
	assert(params.getAll('rooms_url').join() === 'wss://rooms.invisiblewall.org', out.url);
	assert(params.get('rooms_game') === 'salmonsonline', `joins no game: ${out.url}`);
	assert(out.url.startsWith(DESKTOP), `the stored link changed: ${out.url}`);
	const authoring = paramsOf(asAuthoringLaunch(out.url));
	assert(authoring.get('rooms_url') === 'wss://rooms.invisiblewall.org', 'authoring lost it');
});

await check(
	"the card's address is the launcher's, and a published link is not doubled",
	async () => {
		process.env.GAME_SERVER_URL = 'ws://localhost:2567';
		const [local] = await withGameServerLinks([desktopCard]);
		assert(paramsOf(local.url).get('rooms_url') === 'ws://localhost:2567', local.url);
		const published = (await publish('salmonsonline')).url;
		const [again] = await withGameServerLinks([
			{ key: 'salmonsonline', url: published, projectKey: 'salmonsonline' },
		]);
		assert(again.url === published, `a published link was rewritten: ${again.url}`);
		assert(paramsOf(again.url).getAll('rooms_url').length === 1, `doubled: ${again.url}`);
		assert(!paramsOf(again.url).has('rooms_game'), `rooms_game beside project: ${again.url}`);
	},
);

await check("a stale, empty or fragment-split address is set to the launcher's", async () => {
	process.env.GAME_SERVER_URL = 'wss://rooms.invisiblewall.org';
	const cards = [
		`${DESKTOP}&rooms_url=${encodeURIComponent('wss://old.example.test')}`,
		`${DESKTOP}&rooms_url=`,
		`${DESKTOP}#top`,
	].map((url) => ({ key: 'salmonsbuild', url, projectKey: 'salmonsonline' }));
	for (const out of await withGameServerLinks(cards)) {
		const [query, fragment] = out.url.split('#');
		const params = new URLSearchParams(query.split('?')[1]);
		assert(params.getAll('rooms_url').join() === 'wss://rooms.invisiblewall.org', out.url);
		assert(params.get('rooms_game') === 'salmonsonline', out.url);
		assert(fragment === undefined || fragment === 'top', `fragment moved: ${out.url}`);
		assert(query.startsWith(DESKTOP), `the stored link changed: ${out.url}`);
	}
	const [empty] = await withGameServerLinks([{ ...desktopCard, url: '' }]);
	assert(empty.url === '' && empty.launchRefusal === null, `a card with no URL: ${empty.url}`);
});

await check(
	'a card that cannot join a room is refused with the reason, not handed out',
	async () => {
		process.env.GAME_SERVER_URL = '';
		const [noServer] = await withGameServerLinks([desktopCard]);
		assert(/GAME_SERVER_URL/.test(noServer.launchRefusal ?? ''), `${noServer.launchRefusal}`);
		process.env.GAME_SERVER_URL = 'wss://rooms.invisiblewall.org';
		PUBLISHED.delete('salmonsonline');
		try {
			const [unpublished] = await withGameServerLinks([desktopCard]);
			assert(/published/i.test(unpublished.launchRefusal ?? ''), `${unpublished.launchRefusal}`);
		} finally {
			PUBLISHED.add('salmonsonline');
		}
	},
);

await check('the home grid and Game Maker hand out the links with the game server', () => {
	const read = (rel: string) => readFileSync(new URL(`../src/${rel}`, import.meta.url), 'utf8');
	assert(
		/withGameServerLinks\(/.test(read('routes/(app)/+page.server.ts')),
		'the home grid hands out stored links',
	);
	assert(
		/gameServerLink\(\s*game\.url/.test(read('routes/(app)/game-maker/+page.server.ts')),
		'Game Maker hands out stored links',
	);
	for (const rel of ['routes/(app)/+page.svelte', 'routes/(app)/game-maker/+page.svelte'])
		assert(/launchRefusal\}/.test(read(rel)), `${rel} does not show why a card cannot join`);
});

await check('the runtime boots from the parameter publish writes', () => {
	const online = readFileSync(new URL('../../lines/src/game/online.ts', import.meta.url), 'utf8');
	assert(/params\.get\('rooms_url'\)/.test(online), 'online.ts no longer reads rooms_url');
	assert(/params\.get\('project'\)/.test(online), 'online.ts no longer falls back to project');
	for (const rel of ['online.ts', 'online3d.ts']) {
		const text = readFileSync(new URL(`../../lines/src/game/${rel}`, import.meta.url), 'utf8');
		assert(
			/if \(!url\) return refuseNoGameServer\(\)/.test(text),
			`${rel}: no missing-address screen`,
		);
	}
	const scenes = readFileSync(new URL('../../lines/src/editor-scenes.ts', import.meta.url), 'utf8');
	assert(/has no game server address/.test(scenes), 'the missing-address screen says nothing');
});

if (failures) {
	console.error(`\ncheck:online-publish: ${failures} failure(s)`);
	process.exit(1);
}
console.log('\ncheck:online-publish: OK');
