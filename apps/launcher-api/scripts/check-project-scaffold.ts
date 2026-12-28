/**
 * Contract check for the Game Maker scaffold's Game Config seed:
 *   pnpm --filter launcher-api check:project-scaffold
 *
 * A freshly scaffolded `holdAndWin` project used to have NO authored config, so the test server
 * dealt it plain lines (the compiled lines config has no `holdAndWin` block) until someone saved
 * `/config` once. Runs the REAL `projectScaffold.ts` + `gameConfigStorage.ts` over an in-memory R2;
 * only R2 and the project lookups are stubbed. What it pins:
 *  - a `holdAndWin` project is seeded with the kind's default preset (Pots), whose mock inputs exist;
 *  - every other kind stays UN-authored, so what it plays is byte-identical to before;
 *  - the scaffold never overwrites an authored config, and loses a concurrent first save quietly;
 *  - a `holdAndWin` project's symbols doc binds every Hold and Win symbol of its preset (the game
 *    draws only what that doc binds) on every placeholder state but Post-win, which a Hold and Win
 *    symbol never plays, from the STORED config, so /admin Re-scaffold backfills an older project;
 *    no other kind gets one, and an existing symbols doc is never overwritten;
 *  - a `lines` project created with the Book of Thermopylae preset (book-feature Phase 5c) is seeded
 *    with the preset and the Book-of reference scenes, as a LINES layout; another kind ignores it;
 *  - a flow or layout another family's kind left (a kind changed in /admin, then Re-scaffold — the
 *    salmons Book-of → arcade case) is replaced by the kind's seed and backed up first; a same-kind,
 *    corrupt or kind-less one, and a Book-of one in another slot project (lines, ways, an older
 *    cluster or Hold and Win), are never touched; a concurrent save between the read and the write
 *    wins;
 *  - a `pack` project gets its config and its whole opening (pack-template S4): screens with their captions, the
 *    components they place, a timeline for every state of those, and the flow (`check:pack-starter`
 *    has Publish accept them);
 *    a timeline the author changed is never overwritten.
 */
import { mock } from 'node:test';
import {
	HOLD_AND_WIN_PRESETS,
	HOLD_AND_WIN_SYMBOL_ROLES,
	holdAndWinMockInputs,
	normalizeGameConfigDoc,
	primaryHoldAndWin,
	type GameConfigDoc,
} from 'game-config';
import type { LayoutDoc } from 'engine-layout';

type Obj = { body: string; etag: string };
const R2 = new Map<string, Obj>();
let etagSeq = 0;
/** Keys a "concurrent author" creates between the scaffold's HEAD and its PUT. */
const RACE = new Map<string, string>();

class ConflictError extends Error {
	constructor(readonly key: string) {
		super(`conflict ${key}`);
	}
}
const sortedKeys = (prefix: string) => [...R2.keys()].filter((k) => k.startsWith(prefix)).sort();

const src = (rel: string) => new URL(`../src/${rel}`, import.meta.url).href;
mock.module(src('lib/server/r2.ts'), {
	namedExports: {
		ConflictError,
		precondition: (base: string | null | undefined) =>
			base === undefined ? undefined : base === null ? { ifNoneMatch: '*' } : { ifMatch: base },
		objectExists: async (key: string) => R2.has(key),
		headObject: async (key: string) => (R2.has(key) ? { etag: R2.get(key)!.etag } : null),
		getObjectText: async (key: string) => R2.get(key)?.body ?? null,
		getObjectTextWithEtag: async (key: string) => {
			const o = R2.get(key);
			return o ? { text: o.body, etag: o.etag } : null;
		},
		putObjectText: async (
			key: string,
			text: string,
			_type: string,
			cond?: { ifMatch?: string; ifNoneMatch?: string },
		) => {
			const raced = RACE.get(key);
			if (raced !== undefined) {
				RACE.delete(key);
				R2.set(key, { body: raced, etag: `"e${++etagSeq}"` });
			}
			const cur = R2.get(key);
			if (cond?.ifNoneMatch && cur) throw new ConflictError(key);
			if (cond?.ifMatch && cur?.etag !== cond.ifMatch) throw new ConflictError(key);
			R2.set(key, { body: text, etag: `"e${++etagSeq}"` });
			return R2.get(key)!.etag;
		},
		putObjectBytes: async (
			key: string,
			bytes: Uint8Array,
			_type: string,
			cond?: { ifNoneMatch?: string },
		) => {
			if (cond?.ifNoneMatch && R2.has(key)) throw new ConflictError(key);
			R2.set(key, { body: Buffer.from(bytes).toString('latin1'), etag: `"e${++etagSeq}"` });
			return R2.get(key)!.etag;
		},
		copyObject: async (from: string, to: string) => {
			const o = R2.get(from);
			if (!o) return false;
			R2.set(to, { ...o });
			return true;
		},
		deleteObject: async (key: string) => void R2.delete(key),
		deleteObjects: async (keys: string[]) => keys.forEach((k) => R2.delete(k)),
		listAllKeys: async (prefix: string) => sortedKeys(prefix),
		listAllObjects: async (prefix: string) =>
			sortedKeys(prefix).map((key) => ({ key, size: R2.get(key)!.body.length, lastModified: 1 })),
		listObjects: async () => ({ keys: [], prefixes: [] }),
	},
});

// Arcade scaffolding saves its sample components through `componentStorage`, which is not under
// test here (and reaches far beyond R2): record the calls instead.
const componentSaves: string[] = [];
mock.module(src('lib/server/componentStorage.ts'), {
	namedExports: {
		saveComponent: async (def: { id: string }, project: string) => {
			componentSaves.push(`${project}/${def.id}`);
			return { version: 1, etag: '"c"' };
		},
	},
});

const GAME_TYPES: Record<string, string> = {
	packNew: 'pack',
	packOwn: 'pack',
	arcadeFromBook: 'arcade',
	arcadeOwn: 'arcade',
	arcadeCorrupt: 'arcade',
	arcadeScenes: 'arcade',
	arcadeRace: 'arcade',
	linesBookFlow: 'lines',
	clusterBookFlow: 'cluster',
	hwBookFlow: 'holdAndWin',
	waysBookScenes: 'ways',
	linesBookScenes: 'lines',
	hw: 'holdAndWin',
	hwAuthored: 'holdAndWin',
	hwRace: 'holdAndWin',
	hwClassic: 'holdAndWin',
	hwCollector: 'holdAndWin',
	hwBackfill: 'holdAndWin',
	hwSymbolsAuthored: 'holdAndWin',
	hwSymbolsRace: 'holdAndWin',
	linesPreset: 'lines',
	linesBook: 'lines',
	linesFairy: 'lines',
	waysBook: 'ways',
	linesWithCoins: 'lines',
	lines: 'lines',
	ways: 'ways',
	scatter: 'scatter',
	cluster: 'cluster',
};
mock.module(src('lib/server/projects.ts'), {
	namedExports: {
		projectGameType: async (p: string) => GAME_TYPES[p] ?? 'lines',
	},
});

const { scaffoldProject } = await import('../src/lib/server/projectScaffold.ts');
const { fxDocKey, gameConfigDocKey, soundFileKey, symbolsDocKey } =
	await import('../src/lib/server/projectPaths.ts');
const { symbolDefaultsFor } = await import('../src/lib/server/symbolDefaults.ts');
const { gameConfigDefaultFor, gameConfigSeedFor } =
	await import('../src/lib/server/gameConfigDefaults.ts');
const { editorDocKey } = await import('../src/lib/server/projectPaths.ts');
const { cinematicKey } = await import('../src/lib/server/cinematicStorage.ts');
const { PACK_STARTER_COMPONENTS, PACK_STARTER_TIMELINES, packReferenceLayout } =
	await import('engine-layout/pack-starter');
const {
	BOOK_OF_REFERENCE_SET,
	engineOwnedOnly,
	getFullSceneSet,
	listFullSceneSets,
	listImportableKinds,
	referenceLoadsAs,
} = await import('engine-layout');
const { freshDrivenSeedDoc } = await import('engine-flow-v2');
const { editorDocBackupTarget, flowV2DocBackupTarget, flowV2DocKey } =
	await import('../src/lib/server/projectPaths.ts');
const { rescaffoldMessage } = await import('../src/lib/server/projectScaffold.ts');
const { withPackSheets } = await import('../src/lib/server/packStarterFiles.ts');

const CLIENT = 'invisible_wall';
let failures = 0;
async function check(name: string, fn: () => Promise<void>) {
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
const storedConfig = (project: string) => {
	const o = R2.get(gameConfigDocKey(CLIENT, project));
	return o ? normalizeGameConfigDoc(JSON.parse(o.body)) : null;
};

await check('a holdAndWin project is seeded with the Pots preset', async () => {
	await scaffoldProject(CLIENT, 'hw');
	const doc = storedConfig('hw');
	assert(doc, 'no Game Config stored');
	const pots = gameConfigDefaultFor('holdAndWin');
	const potsBlock = pots && primaryHoldAndWin(pots);
	assert(potsBlock, 'the holdAndWin default has no Hold and Win');
	assert(
		JSON.stringify(primaryHoldAndWin(doc)) === JSON.stringify(potsBlock),
		'the seeded block is not the default preset',
	);
	const stored = JSON.parse(R2.get(gameConfigDocKey(CLIENT, 'hw'))!.body) as object;
	assert(!('holdAndWin' in stored) && !('potsOverlay' in stored), 'the legacy mirror was stored');
	assert(holdAndWinMockInputs(doc), 'the seeded config yields no mock inputs (plain lines)');
});

await check('the preset picked at Create is the one seeded', async () => {
	await scaffoldProject(CLIENT, 'hwClassic', { holdAndWinPreset: 'classic' });
	const doc = storedConfig('hwClassic');
	const classic = normalizeGameConfigDoc(HOLD_AND_WIN_PRESETS.classic);
	const block = doc && primaryHoldAndWin(doc);
	assert(block && classic && primaryHoldAndWin(classic), 'no Hold and Win');
	assert(
		JSON.stringify(block) === JSON.stringify(primaryHoldAndWin(classic)),
		'the seeded block is not the Classic preset',
	);
	await scaffoldProject(CLIENT, 'linesPreset', { holdAndWinPreset: 'classic' });
	assert(!R2.has(gameConfigDocKey(CLIENT, 'linesPreset')), 'a preset seeded a non-preset kind');
});

await check('every other kind stays un-authored', async () => {
	for (const project of ['lines', 'ways', 'scatter', 'cluster']) {
		await scaffoldProject(CLIENT, project);
		assert(!R2.has(gameConfigDocKey(CLIENT, project)), `${project} was seeded a config`);
	}
});

await check('an authored config is never overwritten', async () => {
	const key = gameConfigDocKey(CLIENT, 'hwAuthored');
	const authored = JSON.stringify({ authored: true });
	R2.set(key, { body: authored, etag: '"mine"' });
	await scaffoldProject(CLIENT, 'hwAuthored');
	assert(R2.get(key)?.body === authored, 'the authored config was replaced');
});

await check('a concurrent first save wins, quietly', async () => {
	const key = gameConfigDocKey(CLIENT, 'hwRace');
	const theirs = JSON.stringify({ theirs: true });
	RACE.set(key, theirs);
	await scaffoldProject(CLIENT, 'hwRace');
	assert(R2.get(key)?.body === theirs, 'the scaffold clobbered a concurrent save');
});

const HW_ROLES = new Set<string>(HOLD_AND_WIN_SYMBOL_ROLES.filter((r) => r !== 'blank'));
/** Every Hold and Win symbol of `config` must be bound, cell for cell, to its tool default. */
function assertBindsPreset(project: string, config: GameConfigDoc) {
	const o = R2.get(symbolsDocKey(CLIENT, project));
	assert(o, `${project}: no symbols doc stored`);
	const stored = JSON.parse(o.body) as { symbols: Record<string, Record<string, object>> };
	const defaults = symbolDefaultsFor('holdAndWin').symbols;
	const expected = Object.entries(config.symbols)
		.filter(([, s]) => s.special_properties?.some((r) => HW_ROLES.has(r)))
		.map(([name]) => name);
	assert(expected.length > 0, `${project}: the preset has no Hold and Win symbols`);
	for (const name of expected) {
		const cells = stored.symbols[name];
		assert(cells, `${project}: ${name} is not bound`);
		// Every placeholder state but Post-win: a Hold and Win symbol never lights on a line.
		for (const [state, cell] of Object.entries(defaults[name])) {
			const want =
				state === 'postWinStatic'
					? undefined
					: { type: cell.type, assetKey: cell.assetKey, animationName: cell.animationName };
			assert(
				JSON.stringify(cells[state]) === JSON.stringify(want),
				`${project}: ${name}.${state} = ${JSON.stringify(cells[state])}, want ${JSON.stringify(want)}`,
			);
		}
	}
	const extra = Object.keys(stored.symbols).filter((n) => !expected.includes(n));
	assert(
		!extra.length,
		`${project}: seeded symbols outside the preset's roles: ${extra.join(', ')}`,
	);
}

await check(
	'a holdAndWin symbols doc binds every symbol of its preset, on what it plays',
	async () => {
		await scaffoldProject(CLIENT, 'hwCollector', { holdAndWinPreset: 'collector' });
		for (const [project, preset] of [
			['hw', 'pots'],
			['hwClassic', 'classic'],
			['hwCollector', 'collector'],
		] as const) {
			const config = normalizeGameConfigDoc(HOLD_AND_WIN_PRESETS[preset]);
			assert(config, `${preset} preset does not normalize`);
			assertBindsPreset(project, config);
		}
	},
);

await check('every other kind gets no symbols doc', async () => {
	// Even one whose authored config carries Hold and Win roles (copied from a preset).
	const pots = JSON.stringify(normalizeGameConfigDoc(HOLD_AND_WIN_PRESETS.pots));
	R2.set(gameConfigDocKey(CLIENT, 'linesWithCoins'), { body: pots, etag: '"copied"' });
	await scaffoldProject(CLIENT, 'linesWithCoins');
	for (const project of ['linesWithCoins', 'lines', 'linesPreset', 'ways', 'scatter', 'cluster']) {
		assert(!R2.has(symbolsDocKey(CLIENT, project)), `${project} was seeded a symbols doc`);
	}
});

await check('Re-scaffold backfills an older project from its stored config', async () => {
	const classic = normalizeGameConfigDoc(HOLD_AND_WIN_PRESETS.classic);
	assert(classic, 'classic preset does not normalize');
	R2.set(gameConfigDocKey(CLIENT, 'hwBackfill'), { body: JSON.stringify(classic), etag: '"old"' });
	await scaffoldProject(CLIENT, 'hwBackfill');
	assertBindsPreset('hwBackfill', classic);
});

await check('an existing symbols doc is never overwritten', async () => {
	const key = symbolsDocKey(CLIENT, 'hwSymbolsAuthored');
	const authored = JSON.stringify({ version: 1, symbols: {}, coinLabel: {} });
	R2.set(key, { body: authored, etag: '"mine"' });
	await scaffoldProject(CLIENT, 'hwSymbolsAuthored');
	assert(R2.get(key)?.body === authored, 'the authored symbols doc was replaced');
	const raceKey = symbolsDocKey(CLIENT, 'hwSymbolsRace');
	const theirs = JSON.stringify({ theirs: true });
	RACE.set(raceKey, theirs);
	await scaffoldProject(CLIENT, 'hwSymbolsRace');
	assert(R2.get(raceKey)?.body === theirs, 'the scaffold clobbered a concurrent symbols save');
});

await check(
	'Book of Thermopylae: a lines project seeded with the preset and the Book-of scenes',
	async () => {
		await scaffoldProject(CLIENT, 'linesBook', { linesPreset: 'bookOfThermopylae' });
		const { updatedAt: _stamp, ...doc } = storedConfig('linesBook') ?? {};
		const { updatedAt: _none, ...preset } = gameConfigSeedFor('lines', 'bookOfThermopylae') ?? {};
		assert(JSON.stringify(doc) === JSON.stringify(preset), 'the seeded config is not the preset');
		const layout = JSON.parse(R2.get(editorDocKey(CLIENT, 'linesBook'))?.body ?? '{}');
		const book = engineOwnedOnly(getFullSceneSet(BOOK_OF_REFERENCE_SET)!);
		assert(layout.gameType === 'lines', `the layout is a ${layout.gameType} layout`);
		assert(
			JSON.stringify(layout.scenes) === JSON.stringify(book.scenes),
			'the scenes are not the Book-of reference set',
		);
		await scaffoldProject(CLIENT, 'waysBook', { linesPreset: 'bookOfThermopylae' });
		assert(!R2.has(gameConfigDocKey(CLIENT, 'waysBook')), 'a lines preset seeded a ways project');
		const ways = JSON.parse(R2.get(editorDocKey(CLIENT, 'waysBook'))?.body ?? '{}');
		assert(
			JSON.stringify(ways.scenes) ===
				JSON.stringify(engineOwnedOnly(getFullSceneSet('ways')!).scenes),
			'a ways project lost its own scenes',
		);
	},
);

await check(
	'Fairy Clover: a lines project seeded with the preset and the lines scenes',
	async () => {
		await scaffoldProject(CLIENT, 'linesFairy', { linesPreset: 'fairyClover' });
		const { updatedAt: _stamp, ...doc } = storedConfig('linesFairy') ?? {};
		const { updatedAt: _none, ...preset } = gameConfigSeedFor('lines', 'fairyClover') ?? {};
		assert(JSON.stringify(doc) === JSON.stringify(preset), 'the seeded config is not the preset');
		const layout = JSON.parse(R2.get(editorDocKey(CLIENT, 'linesFairy'))?.body ?? '{}');
		assert(layout.gameType === 'lines', `the layout is a ${layout.gameType} layout`);
		assert(
			JSON.stringify(layout.scenes) ===
				JSON.stringify(engineOwnedOnly(getFullSceneSet('lines')!).scenes),
			'the scenes are not the lines reference set',
		);
	},
);

await check('the editor loads the Book-of reference into a lines project as lines', async () => {
	assert(referenceLoadsAs(BOOK_OF_REFERENCE_SET) === 'lines', 'the Book-of set loads as lines');
	assert(referenceLoadsAs('lines') === 'lines', 'a kind loads as itself');
	assert(referenceLoadsAs('ways') === 'ways', 'so the Book-of set into ways is cross-type');
	assert(
		!listFullSceneSets().some((s) => s.gameType === BOOK_OF_REFERENCE_SET),
		'the Book-of set is not offered as a kind',
	);
	assert(
		listImportableKinds().some((s) => s.id === BOOK_OF_REFERENCE_SET),
		'the Book-of set is offered for import',
	);
});

const backups = (target: { prefix: string }) =>
	sortedKeys(target.prefix).map((k) => R2.get(k)!.body);
const flowBackups = (project: string) => backups(flowV2DocBackupTarget(CLIENT, project));
const scenesBackups = (project: string) => backups(editorDocBackupTarget(CLIENT, project));
const storedFlow = (project: string) =>
	JSON.parse(R2.get(flowV2DocKey(CLIENT, project))?.body ?? '{}') as { templateId?: string };
const put = (key: string, body: string) => R2.set(key, { body, etag: `"e${++etagSeq}"` });

await check('Re-scaffold replaces a Book-of flow in an arcade project, backed up', async () => {
	const key = flowV2DocKey(CLIENT, 'arcadeFromBook');
	const book = JSON.stringify(freshDrivenSeedDoc('bookOf'), null, 2);
	put(key, book);
	const { gameType, replaced } = await scaffoldProject(CLIENT, 'arcadeFromBook');
	assert(
		R2.get(key)?.body === JSON.stringify(freshDrivenSeedDoc('arcade'), null, 2),
		`the flow is ${storedFlow('arcadeFromBook').templateId}, not the arcade starter`,
	);
	assert(flowBackups('arcadeFromBook').includes(book), 'the Book-of flow was not backed up');
	assert(
		JSON.stringify(replaced) === JSON.stringify([{ doc: 'flow', from: 'bookOf' }]),
		`reported ${JSON.stringify(replaced)}`,
	);
	const note = rescaffoldMessage('arcadeFromBook', gameType, replaced);
	assert(
		note ===
			"Rescaffolded arcadeFromBook. Replaced its bookOf flow with the arcade starter (the old one is in Invisible Flow's History…).",
		note,
	);
	const again = await scaffoldProject(CLIENT, 'arcadeFromBook');
	assert(!again.replaced.length, 'a second Re-scaffold replaced the arcade flow');
	assert(flowBackups('arcadeFromBook').length === 1, 'a second Re-scaffold took a backup');
	assert(
		componentSaves.some((k) => k.startsWith('arcadeFromBook/')),
		'no arcade sample components',
	);
});

await check('a same-kind authored flow is never replaced', async () => {
	const key = flowV2DocKey(CLIENT, 'arcadeOwn');
	const mine = freshDrivenSeedDoc('arcade');
	mine.containers = [];
	const authored = JSON.stringify(mine);
	put(key, authored);
	const { replaced } = await scaffoldProject(CLIENT, 'arcadeOwn');
	assert(R2.get(key)?.body === authored, 'the authored arcade flow was replaced');
	assert(!replaced.length && !flowBackups('arcadeOwn').length, 'a backup or report was written');
});

await check('a corrupt or kind-less flow is never replaced', async () => {
	const key = flowV2DocKey(CLIENT, 'arcadeCorrupt');
	for (const body of [
		'{ not json',
		JSON.stringify({ ...freshDrivenSeedDoc('bookOf'), templateId: '' }),
	]) {
		put(key, body);
		const { replaced } = await scaffoldProject(CLIENT, 'arcadeCorrupt');
		assert(R2.get(key)?.body === body, `replaced ${body.slice(0, 20)}`);
		assert(!replaced.length && !flowBackups('arcadeCorrupt').length, 'a backup was written');
	}
});

await check('a Book-of flow in a lines project is its own', async () => {
	const key = flowV2DocKey(CLIENT, 'linesBookFlow');
	const mine = freshDrivenSeedDoc('bookOf');
	mine.containers = [];
	const authored = JSON.stringify(mine);
	put(key, authored);
	const { replaced } = await scaffoldProject(CLIENT, 'linesBookFlow');
	assert(R2.get(key)?.body === authored, 'the lines project lost its Book-of flow');
	assert(!replaced.length && !flowBackups('linesBookFlow').length, 'a backup was written');
});

await check('a Book-of flow in an older cluster or Hold and Win project is kept', async () => {
	// Scaffolded before those kinds had starters of their own, they keep the Book-of flow and play it.
	for (const project of ['clusterBookFlow', 'hwBookFlow']) {
		const key = flowV2DocKey(CLIENT, project);
		const book = JSON.stringify(freshDrivenSeedDoc('bookOf'));
		put(key, book);
		const { replaced } = await scaffoldProject(CLIENT, project);
		assert(R2.get(key)?.body === book, `${project} lost its Book-of flow`);
		assert(
			!replaced.some((r) => r.doc === 'flow') && !flowBackups(project).length,
			`${project}: the flow was reported or backed up`,
		);
	}
});

await check('Re-scaffold replaces a Book-of layout in an arcade project, backed up', async () => {
	const key = editorDocKey(CLIENT, 'arcadeScenes');
	const book = JSON.stringify({
		version: 2,
		projectKey: 'arcadeScenes',
		gameType: 'lines',
		scenes: engineOwnedOnly(getFullSceneSet(BOOK_OF_REFERENCE_SET)!).scenes,
	});
	put(key, book);
	const { gameType, replaced } = await scaffoldProject(CLIENT, 'arcadeScenes');
	const layout = JSON.parse(R2.get(key)?.body ?? '{}');
	assert(layout.gameType === 'arcade', `the layout is a ${layout.gameType} layout`);
	assert(
		JSON.stringify(layout.scenes.map((s: { id: string }) => s.id)) ===
			JSON.stringify(engineOwnedOnly(getFullSceneSet('arcade')!).scenes.map((s) => s.id)),
		'the scenes are not the arcade set',
	);
	assert(scenesBackups('arcadeScenes').includes(book), 'the Book-of layout was not backed up');
	assert(
		replaced.some((r) => r.doc === 'scenes' && r.from === 'lines'),
		`reported ${JSON.stringify(replaced)}`,
	);
	assert(
		rescaffoldMessage('arcadeScenes', gameType, replaced).includes('lines scenes'),
		'the note does not name the scenes',
	);
});

await check('a Book-of layout in a lines project is kept', async () => {
	const key = editorDocKey(CLIENT, 'linesBookScenes');
	const book = JSON.stringify({
		version: 2,
		projectKey: 'linesBookScenes',
		gameType: 'lines',
		scenes: [],
	});
	put(key, book);
	const { replaced } = await scaffoldProject(CLIENT, 'linesBookScenes');
	assert(R2.get(key)?.body === book, 'the Book-of layout was replaced');
	assert(!replaced.length && !scenesBackups('linesBookScenes').length, 'a backup was written');
});

await check('a Book-of layout in another slot kind is kept', async () => {
	const key = editorDocKey(CLIENT, 'waysBookScenes');
	const book = JSON.stringify({ version: 2, gameType: 'lines', scenes: [] });
	put(key, book);
	const { replaced } = await scaffoldProject(CLIENT, 'waysBookScenes');
	assert(R2.get(key)?.body === book, 'the Book-of layout in a ways project was replaced');
	assert(!replaced.length && !scenesBackups('waysBookScenes').length, 'a backup was written');
});

await check('a save between the read and the write wins', async () => {
	const flowKey = flowV2DocKey(CLIENT, 'arcadeRace');
	const scenesKey = editorDocKey(CLIENT, 'arcadeRace');
	put(flowKey, JSON.stringify(freshDrivenSeedDoc('bookOf')));
	put(scenesKey, JSON.stringify({ version: 2, gameType: 'lines', scenes: [] }));
	const theirFlow = JSON.stringify({ ...freshDrivenSeedDoc('bookOf'), theirs: true });
	const theirScenes = JSON.stringify({ version: 2, gameType: 'lines', scenes: [], theirs: true });
	RACE.set(flowKey, theirFlow);
	RACE.set(scenesKey, theirScenes);
	const { replaced } = await scaffoldProject(CLIENT, 'arcadeRace');
	assert(R2.get(flowKey)?.body === theirFlow, 'the scaffold clobbered a concurrent flow save');
	assert(
		R2.get(scenesKey)?.body === theirScenes,
		'the scaffold clobbered a concurrent layout save',
	);
	assert(!replaced.length, `reported ${JSON.stringify(replaced)}`);
});

await check('a pack project is scaffolded with its whole opening', async () => {
	await scaffoldProject(CLIENT, 'packNew');
	const layout = JSON.parse(R2.get(editorDocKey(CLIENT, 'packNew'))!.body) as LayoutDoc;
	assert(
		JSON.stringify(layout.scenes) ===
			JSON.stringify(withPackSheets(CLIENT, 'packNew', packReferenceLayout().scenes)),
		"the screens are not the whole starter set on the project's own sheets",
	);
	const art = [...JSON.stringify(layout.scenes).matchAll(/"([^"]+)::[^"]+"/g)].map((m) => m[1]);
	assert(
		art.length > 0 && art.every((sheet) => R2.has(sheet)),
		'a screen names a sheet the project does not have',
	);
	const config = JSON.parse(R2.get(gameConfigDocKey(CLIENT, 'packNew'))?.body ?? '{}');
	assert(config.family === 'pack', 'it has no pack config, so it would play the lines sample');
	for (const def of PACK_STARTER_COMPONENTS) {
		assert(componentSaves.includes(`packNew/${def.id}`), `${def.id} was not saved`);
		for (const state of (def.stateMachine?.layers ?? []).flatMap((layer) => layer.states)) {
			const stored = R2.get(cinematicKey(CLIENT, 'packNew', state.timeline))?.body;
			assert(
				stored && JSON.parse(stored).id === state.timeline,
				`${def.id} "${state.id}" plays ${state.timeline}, which is not stored under that id`,
			);
		}
	}
	assert(
		R2.get(flowV2DocKey(CLIENT, 'packNew'))?.body ===
			JSON.stringify(freshDrivenSeedDoc('pack'), null, 2),
		'the flow is not the pack starter',
	);
});

await check(
	'Re-scaffold keeps a pack timeline and a sound the author changed, and fills what is missing',
	async () => {
		const [mine, missing] = PACK_STARTER_TIMELINES.map((d) =>
			cinematicKey(CLIENT, 'packOwn', d.id),
		);
		const authored = JSON.stringify({ ...PACK_STARTER_TIMELINES[0], duration: 9 });
		put(mine, authored);
		const sound = soundFileKey(CLIENT, 'packOwn', 'pack_tear.mp3');
		put(sound, 'my own tear');
		await scaffoldProject(CLIENT, 'packOwn');
		assert(R2.get(sound)?.body === 'my own tear', 'the authored sound was replaced');
		assert(R2.has(fxDocKey(CLIENT, 'packOwn', 'pack_tear')), 'a missing effect was not filled');
		assert(R2.get(mine)?.body === authored, 'the authored timeline was replaced');
		assert(R2.has(missing), 'a missing timeline was not filled');
	},
);

if (failures) {
	console.error(`\ncheck:project-scaffold — ${failures} failure(s)`);
	process.exit(1);
}
console.log('\ncheck:project-scaffold — all passed');
