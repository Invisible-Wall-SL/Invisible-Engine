/**
 * Contract check for "Add a bonus mode…" (docs/design/bonus-games.md §1, §2.4, Phase 6):
 *   pnpm --filter launcher-api check:add-bonus-mode
 *
 * Runs the REAL `projectBonusImport.ts` (`importRespinMode` underneath), the scaffold, the coin
 * overlay add-on and the doc stores over an in-memory R2; only R2, the project lookup, leases and the
 * bundle cache are stubbed. The source is `hw-classic-sample` as the Game Maker creates it (the
 * Classic preset, set to play Manual), with art bound in `/symbols`, its starter Flow tab and its own
 * Win Text. What it pins:
 *  1. into a host that already has `holdAndWin` (a 3 Pots overlay over a Book-of game), the mode
 *     becomes `holdAndWin_2`: its rules with `play`, its strips and renamed symbols, its art, its
 *     screens as `<reference id>-holdAndWin_2`, its Flow tab (which publishes clean) and its Win Text
 *     under `modes.holdAndWin_2`, with a pot routed to it — and nothing else of the host moves;
 *  2. a re-sync after a source edit updates only `holdAndWin_2`;
 *  3. a plain lines host with no overlay takes it on a buy route, and the bought round plays it on
 *     the coin overlay over the lines mock (bonus-games Phase 7a: the deal is decided by the doc);
 *     with no route it is refused with what to do; and it takes it on a pot once "＋ Coin overlay…
 *     → 3 Pots" gave it one;
 *  4. the Hold and Win presets and the coin overlay add-on now write the split form, and normalize
 *     to exactly the config they wrote before;
 *  5. the "Hold and Win" template (bonus-games §0, Phase 6b) is the plain game: with Jackpots on and
 *     off it stores the template, validates clean, has one respin mode and no pots, drops or
 *     collector, seeds no pots screen (and with jackpots off no jackpot bar or tiers), and its mock
 *     deals a full triggered round: respins, coins landing, the coins paying their total.
 */
import { createServer } from 'node:http';
import { mock } from 'node:test';
import type { FlowDoc as FlowDocV2 } from 'engine-flow-v2';
import type { LayoutDoc, Scene, WinTextDoc } from 'engine-layout';
import type { GameConfigDoc, ModeRoute } from 'game-config';
import type { RuntimeBundle } from '../src/lib/server/runtimeBundle.ts';

type Obj = { body: string; etag: string };
const R2 = new Map<string, Obj>();
let etagSeq = 0;
/** Keys a "concurrent author" saves between the import's read and its write. */
const RACE = new Map<string, string>();

class ConflictError extends Error {
	constructor(readonly key: string) {
		super(`conflict ${key}`);
	}
}
const sortedKeys = (prefix: string) => [...R2.keys()].filter((k) => k.startsWith(prefix)).sort();
const put = (key: string, body: unknown) =>
	R2.set(key, {
		body: typeof body === 'string' ? body : JSON.stringify(body),
		etag: `"e${++etagSeq}"`,
	});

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
				put(key, raced);
			}
			const cur = R2.get(key);
			if (cond?.ifNoneMatch && cur) throw new ConflictError(key);
			if (cond?.ifMatch && cur?.etag !== cond.ifMatch) throw new ConflictError(key);
			put(key, text);
			return R2.get(key)!.etag;
		},
		copyObject: async (from: string, to: string) => {
			const o = R2.get(from);
			if (!o) return false;
			put(to, o.body);
			return true;
		},
		deleteObjects: async (keys: string[]) => keys.forEach((k) => R2.delete(k)),
		listAllKeys: async (prefix: string) => sortedKeys(prefix),
		listAllObjects: async (prefix: string) =>
			sortedKeys(prefix).map((key) => ({ key, size: R2.get(key)!.body.length, lastModified: 1 })),
		listObjects: async () => ({ keys: [], prefixes: [] }),
		// Never reached by an import; the rig module's graph imports them.
		getObjectBytes: async (key: string) =>
			R2.has(key) ? { bytes: Buffer.from(R2.get(key)!.body), etag: R2.get(key)!.etag } : null,
		putObjectBytes: async () => {
			throw new Error('unexpected putObjectBytes');
		},
		getObjectStream: async () => null,
		presignGet: async () => '',
		presignPut: async () => '',
		presignManifestEntries: async <T>(entries: T) => entries,
		jsonBaseEtag: () => undefined,
		formBaseEtag: () => undefined,
		deleteObject: async (key: string) => void R2.delete(key),
		listFolder: async () => ({ folders: [], files: [] }),
	},
});

const SOURCE = 'hw-classic-sample';
const HOST = 'borut-pots-sample';
const PLAIN = 'plain-lines';
/** A second plain lines project, for the buy route (so `PLAIN` stays plain for the pot route). */
const PLAIN_BUY = 'plain-lines-buy';
const KINDS: Record<string, string> = {
	[SOURCE]: 'holdAndWin',
	[HOST]: 'lines',
	[PLAIN]: 'lines',
	[PLAIN_BUY]: 'lines',
};
mock.module(src('lib/server/projects.ts'), {
	namedExports: {
		DEFAULT_PROJECT_KEY: 'cloud',
		projectGameType: async (p: string) => KINDS[p] ?? 'lines',
		projectClientKey: async () => CLIENT,
	},
});

/** The edit leases "held" right now; none, but the import reads them. */
mock.module(src('lib/server/lease.ts'), { namedExports: { liveLeases: async () => [] } });
mock.module(src('lib/server/runtimeBundleCache.ts'), {
	namedExports: { invalidateRuntimeBundle: () => undefined },
});
const ME = 'session-me';

const { modeRouteOptions } = await import('../src/lib/bonusImport.ts');
const { mockContractOfBundle } = await import('../src/lib/server/mockContract.ts');
const { withPotsOverlay } = await import('../../../scripts/mock-pots-overlay.mjs');
const { createMockRgs: createLinesMock } = await import('../../../scripts/mock-rgs-server.mjs');
const { applyBonusImport, respinModeCopyId } =
	await import('../src/lib/server/projectBonusImport.ts');
const { applyPotsOverlayAddOn } = await import('../src/lib/server/projectAddOn.ts');
const { scaffoldProject } = await import('../src/lib/server/projectScaffold.ts');
const {
	gameConfigDefaultFor,
	gameConfigPresetsFor,
	gameConfigSeedFor,
	holdAndWinCoinBoardSeed,
	holdAndWinEnhancementsSeed,
	holdAndWinTemplateSeed,
} = await import('../src/lib/server/gameConfigDefaults.ts');
const { cleanOverlayPresets } = await import('../src/lib/server/projectAddOn.ts');
const { noJackpotTiers, projectAddOns, respinMaxRows, respinModesOf, sceneSetOptionsFor } =
	await import('../src/lib/addOns.ts');
const { getFullSceneSet, isSelfMountedBannerScreen, kindCapabilities } =
	await import('engine-layout');
const { createMockRgs: createHoldAndWinMock } =
	await import('../../../scripts/mock-rgs-server-holdandwin.mjs');
const { validateFlowV2Against } = await import('../src/lib/server/flowV2Validation.ts');
const { symbolsPageConfig } = await import('../src/lib/server/symbolsPageConfig.ts');
const { symbolDefaultsFor } = await import('../src/lib/server/symbolDefaults.ts');
const { freshDrivenSeedDoc } = await import('engine-flow-v2');
const { editorDocKey, flowV2DocKey, gameConfigDocKey, symbolsDocKey, winTextDocKey } =
	await import('../src/lib/server/projectPaths.ts');
const {
	HOLD_AND_WIN_PRESET_IDS,
	POTS_OVERLAY_PRESET_IDS,
	addPotsOverlay,
	flowAddOnsOf,
	gameConfigErrors,
	normalizeGameConfigDoc,
	renameRespinMode,
	migrateLegacyBonus,
	gameModeById,
	potsOverlayOf,
	primaryHoldAndWin,
	respinModeDecls,
} = await import('game-config');

const CLIENT = 'invisible_wall';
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
const same = (a: unknown, b: unknown, msg: string) =>
	assert(
		JSON.stringify(a) === JSON.stringify(b),
		`${msg}\n  got  ${JSON.stringify(a)}\n  want ${JSON.stringify(b)}`,
	);
const stored = (key: string) => R2.get(key)?.body;
const storedJson = <T>(key: string): T => JSON.parse(stored(key) ?? 'null') as T;
const under = (prefix: string) =>
	JSON.stringify(sortedKeys(prefix).map((k) => [k, R2.get(k)!.body]));
const normalize = (raw: unknown): GameConfigDoc => {
	const doc = normalizeGameConfigDoc(raw);
	assert(doc, 'config did not normalize');
	return doc;
};
/** A stored config without its save stamp. */
const content = (doc: GameConfigDoc | null): string => {
	const { updatedAt: _at, ...rest } = doc ?? ({} as GameConfigDoc);
	return JSON.stringify(rest);
};
const modeOf = (doc: GameConfigDoc, id: string) => doc.modes?.find((m) => m.id === id);
const docsOf = (project: string) => ({
	config: storedJson<GameConfigDoc>(gameConfigDocKey(CLIENT, project)),
	layout: storedJson<LayoutDoc>(editorDocKey(CLIENT, project)),
	flow: storedJson<FlowDocV2>(flowV2DocKey(CLIENT, project)),
	symbols: storedJson<{ symbols: Record<string, unknown> }>(symbolsDocKey(CLIENT, project)),
	winText: storedJson<WinTextDoc | null>(winTextDocKey(CLIENT, project)),
});
const screensOf = (layout: LayoutDoc, mode: string): Scene[] =>
	layout.scenes.filter((s: Scene) => s.role === 'mode' && s.modeId === mode);
const flowNodeIds = (flow: FlowDocV2): string[] => [
	...flow.graph.nodes.map((n) => n.id),
	...Object.values(flow.modes ?? {}).flatMap((m) => m.graph.nodes.map((n) => n.id)),
];
const publishErrors = (project: string) => {
	const docs = docsOf(project);
	return validateFlowV2Against(
		docs.flow,
		docs.layout.scenes,
		null,
		{ version: 2, functions: [] },
		[],
		flowAddOnsOf(docs.config),
	);
};
const describe = (issues: { code: string; message: string }[]) =>
	issues.map((i) => `${i.code}: ${i.message}`).join(' | ');

// ─── the projects ─────────────────────────────────────────────────────────────────────────────

const ART = { static: { type: 'sprite', assetKey: 'art/coin.png' } };

/** `hw-classic-sample` as the Game Maker creates it, set to play Manual, its coin art bound and its
 *  own Win Text written. Its Flow tab is the scaffold's starter. */
async function makeSource() {
	await scaffoldProject(CLIENT, SOURCE, { holdAndWinPreset: 'classic' });
	const config = storedJson<GameConfigDoc>(gameConfigDocKey(CLIENT, SOURCE));
	const split = migrateLegacyBonus(config);
	modeOf(split, 'holdAndWin')!.holdAndWin!.play = 'manual';
	put(gameConfigDocKey(CLIENT, SOURCE), normalize(split));
	const symbols = storedJson<{ version: 1; symbols: Record<string, unknown> }>(
		symbolsDocKey(CLIENT, SOURCE),
	);
	symbols.symbols.BONUS = ART;
	put(symbolsDocKey(CLIENT, SOURCE), symbols);
	put(winTextDocKey(CLIENT, SOURCE), {
		version: 1,
		jackpots: { award: '{jackpot} — CLASSIC' },
		respins: { counter: 'classic {count}' },
		feature: { intro: 'Classic respins!', potLabel: 'source pot (never copied)' },
	});
}

/** `borut-pots-sample`: a Book-of game (lines with the Book of Thermopylae preset) with the 3 Pots
 *  overlay and its Flow graft. */
async function makeHost() {
	await scaffoldProject(CLIENT, HOST, { linesPreset: 'bookOfThermopylae' });
	const out = await applyPotsOverlayAddOn(CLIENT, HOST, {
		sessionId: ME,
		preset: 'threePots',
		flow: true,
	});
	assert(out.ok, `the add-on refused: ${out.ok ? '' : out.error}`);
	put(winTextDocKey(CLIENT, HOST), {
		version: 1,
		jackpots: { award: 'host jackpot line' },
		feature: { intro: 'host intro', potLabel: '{pot} pot' },
	});
}

/** A plain lines project that saved its config: no overlay, a buy-bonus bet mode. */
async function makePlain() {
	for (const project of [PLAIN, PLAIN_BUY]) {
		await scaffoldProject(CLIENT, project);
		put(gameConfigDocKey(CLIENT, project), lines());
	}
}
const lines = (): GameConfigDoc => structuredClone(gameConfigDefaultFor('lines')!);

await makeSource();
await makeHost();
await makePlain();
KINDS['tpl-collector'] = 'holdAndWin';
const sourceBytes = under(`${CLIENT}/${SOURCE.replace(/-/g, '_')}`);
assert(sourceBytes.length > 10, 'the source prefix holds nothing');
const source = docsOf(SOURCE);
const sourceMode = respinModeDecls(source.config).find((m) => m.id === 'holdAndWin')!;
const AT = '2026-10-08T08:00:00.000Z';
const NEW = 'holdAndWin_2';

// ─── 1. into a host that already has holdAndWin ──────────────────────────────────────────────

console.log('\n1. into a host that already has holdAndWin');
const before = docsOf(HOST);
assert(modeOf(before.config, 'holdAndWin'), 'the host has no holdAndWin');
const issuesBefore = publishErrors(HOST);
const added = await applyBonusImport(CLIENT, HOST, {
	source: SOURCE,
	mode: 'holdAndWin',
	asMode: true,
	routes: [{ kind: 'pot', pot: 'green' }],
	sessionId: ME,
	at: AT,
});
const after = docsOf(HOST);

await check('it is added as holdAndWin_2, never in place of holdAndWin', () => {
	assert(added.ok, `refused: ${added.ok ? '' : added.error}`);
	same([added.mode, added.resynced, added.replaced], [NEW, false, false], 'outcome');
	same(
		after.config.modes?.map((m) => m.id),
		[...(before.config.modes ?? []).map((m) => m.id), NEW],
		'modes',
	);
	same(modeOf(after.config, 'holdAndWin'), modeOf(before.config, 'holdAndWin'), 'holdAndWin');
	same(primaryHoldAndWin(after.config), primaryHoldAndWin(before.config), 'the primary');
	assert(!('holdAndWin' in after.config) && !('potsOverlay' in after.config), 'a legacy key');
});

await check("its rules travel whole, play: 'manual' included, its blank renamed", () => {
	const mode = modeOf(after.config, NEW)!;
	assert(mode.board === 'respinBoard' && mode.holdAndWin, 'not a respin mode with rules');
	same(mode.holdAndWin.play, 'manual', 'play');
	const { blank: a, ...rules } = mode.holdAndWin;
	const { blank: b, ...want } = sourceMode.holdAndWin;
	same(rules, want, 'rules');
	assert(!b || a === `${b}_2` || a === b, `blank ${a} from ${b}`);
	same(mode.label, `${sourceMode.label} (${SOURCE})`, 'label');
});

await check('its strips and symbols come under free names, recorded for a re-sync', () => {
	const mode = modeOf(after.config, NEW)!;
	const strips = after.config.paddingReels[mode.gameType ?? NEW];
	assert(strips?.length === after.config.numReels, `strips ${JSON.stringify(mode.gameType)}`);
	const record = after.config.imports?.find((i) => i.mode === NEW);
	assert(record?.asMode, 'no asMode record');
	same(record.importedFrom, { project: SOURCE, mode: 'holdAndWin', at: AT }, 'provenance');
	for (const [from, to] of Object.entries(record.symbols)) {
		assert(after.config.symbols[to], `${to} missing`);
		assert(!before.config.symbols[to], `${to} took over a host symbol (${from})`);
	}
	for (const name of Object.keys(before.config.symbols)) {
		same(after.config.symbols[name], before.config.symbols[name], `host symbol ${name}`);
	}
});

await check('the pot routes to it; the others keep theirs', () => {
	const pots = (doc: GameConfigDoc) =>
		Object.fromEntries((doc.coinOverlay?.pots ?? []).map((p) => [p.id, p.bonus.mode]));
	same(pots(after.config), { ...pots(before.config), green: NEW }, 'pots');
});

await check('the stored config saves clean and normalizes to itself', () => {
	same(gameConfigErrors(after.config), [], 'errors');
	same(content(normalize(after.config)), content(after.config), 'a fixed point');
});

await check('its art is bound under its name here', () => {
	const record = after.config.imports!.find((i) => i.mode === NEW)!;
	same(after.symbols.symbols[record.symbols.BONUS], ART, 'BONUS art');
	for (const [name, cell] of Object.entries(before.symbols.symbols)) {
		same(after.symbols.symbols[name], cell, `host binding ${name}`);
	}
});

await check("its screens are copied as <reference id>-holdAndWin_2, the host's kept", () => {
	const sourceScreens = screensOf(source.layout, 'holdAndWin');
	assert(sourceScreens.length, 'the source has no mode screens');
	const copies = screensOf(after.layout, NEW);
	same(
		copies.map((s) => s.id),
		sourceScreens.map((s) => `${s.id}-${NEW}`),
		'screen ids',
	);
	assert(
		copies.some((s) => s.id === `featureIntro-${NEW}`),
		'no featureIntro-holdAndWin_2',
	);
	same(
		copies.map((s) => s.name),
		sourceScreens.map((s) => `${s.name} (${sourceMode.label} (${SOURCE}))`),
		"screen names carry the mode's label, as the Scene Editor names them",
	);
	for (const copy of copies) {
		for (const node of copy.nodes) {
			assert(node.id.endsWith(`-${NEW}`), `node ${node.id} of ${copy.id}`);
		}
	}
	same(
		after.layout.scenes.filter((s) => s.modeId !== NEW),
		before.layout.scenes,
		"the host's screens",
	);
	same(
		respinModeCopyId(NEW, 'holdAndWin_3')(`featureIntro-${NEW}`),
		'featureIntro-holdAndWin_3',
		'a second copy of a copy',
	);
});

await check("its Flow tab is the source's, rehomed, and publishes clean", () => {
	const tab = after.flow.modes?.[NEW]?.graph;
	assert(tab, 'no Flow tab');
	const sourceTab = source.flow.modes?.holdAndWin?.graph;
	assert(sourceTab, 'the source has no Flow tab');
	same(tab.nodes.length, sourceTab.nodes.length, 'node count');
	const ids = flowNodeIds(after.flow);
	same(
		ids.filter((id, at) => ids.indexOf(id) !== at),
		[],
		'duplicate node ids',
	);
	for (const node of tab.nodes) {
		if (node.kind === 'modeTrigger') same(node.modeId, NEW, 'mode trigger');
		if (node.kind === 'showContainer' || node.kind === 'hideContainer') {
			assert(node.ref.endsWith(`-${NEW}`), `shows ${node.ref}`);
			assert(
				after.layout.scenes.some((s) => s.id === node.ref),
				`${node.ref} is not a screen here`,
			);
			assert(
				after.flow.containers.some((c) => c.id === node.ref),
				`${node.ref} is not declared`,
			);
		}
	}
	for (const [mode, scope] of Object.entries(before.flow.modes ?? {})) {
		same(after.flow.modes?.[mode], scope, `the host's ${mode} tab`);
	}
	same(after.flow.graph, before.flow.graph, 'the global graph');
	const issues = publishErrors(HOST);
	const errors = issues.filter((i) => i.severity === 'error');
	same(describe(errors), describe(issuesBefore.filter((i) => i.severity === 'error')), 'errors');
	assert(!errors.length, describe(errors));
	const fresh = issues.filter(
		(i) => !issuesBefore.some((b) => b.code === i.code && b.message === i.message),
	);
	same(describe(fresh), '', 'new warnings');
});

await check('its Win Text is under modes.holdAndWin_2; no family replaced', () => {
	const lines = after.winText?.modes?.[NEW];
	assert(lines, 'no modes.holdAndWin_2');
	same(lines.respins?.counter, 'classic {count}', 'counter');
	same(lines.feature?.intro, 'Classic respins!', 'intro');
	const { modes: _modes, updatedAt: _a, ...families } = after.winText!;
	const { updatedAt: _b, ...was } = before.winText!;
	same(families, was, 'the families');
});

await check('the source is never written', () => {
	same(under(`${CLIENT}/${SOURCE.replace(/-/g, '_')}`), sourceBytes, 'source bytes');
});

await check('adding the same mode again is refused: re-sync it', async () => {
	const again = await applyBonusImport(CLIENT, HOST, {
		source: SOURCE,
		mode: 'holdAndWin',
		asMode: true,
		sessionId: ME,
		at: AT,
	});
	assert(!again.ok && /Re-sync/.test(again.error), JSON.stringify(again));
	same(content(docsOf(HOST).config), content(after.config), 'nothing written');
});

// ─── 2. re-sync after a source edit ────────────────────────────────────────────────────────────

console.log('\n2. re-sync after a source edit');
const edited = migrateLegacyBonus(storedJson<GameConfigDoc>(gameConfigDocKey(CLIENT, SOURCE)));
modeOf(edited, 'holdAndWin')!.holdAndWin!.respins.start = 5;
delete modeOf(edited, 'holdAndWin')!.holdAndWin!.play;
put(gameConfigDocKey(CLIENT, SOURCE), normalize(edited));
put(winTextDocKey(CLIENT, SOURCE), {
	...storedJson<WinTextDoc>(winTextDocKey(CLIENT, SOURCE)),
	respins: { counter: 'edited {count}' },
});
const AT2 = '2026-10-08T09:00:00.000Z';
const resynced = await applyBonusImport(CLIENT, HOST, {
	mode: NEW,
	resync: true,
	sessionId: ME,
	at: AT2,
});
const later = docsOf(HOST);

await check('it updates only holdAndWin_2: rules, play, Win Text', () => {
	assert(resynced.ok && resynced.resynced, JSON.stringify(resynced));
	same(resynced.mode, NEW, 'mode');
	const mode = modeOf(later.config, NEW)!;
	same(mode.holdAndWin?.respins.start, 5, 'the edit');
	same(mode.holdAndWin?.play, undefined, 'play back to auto');
	same(later.winText?.modes?.[NEW]?.respins?.counter, 'edited {count}', 'Win Text');
	same(later.config.imports?.find((i) => i.mode === NEW)?.importedFrom.at, AT2, 'the record');
});

await check('…and nothing else moves', () => {
	const strip = (doc: GameConfigDoc) => {
		const out = structuredClone(doc) as Partial<GameConfigDoc>;
		delete out.updatedAt;
		out.modes = out.modes?.filter((m) => m.id !== NEW);
		out.imports = out.imports?.map((i) =>
			i.mode === NEW ? { ...i, importedFrom: { ...i.importedFrom, at: '' } } : i,
		);
		return out;
	};
	same(strip(later.config), strip(after.config), 'the config but holdAndWin_2');
	same(later.layout, after.layout, 'the layout (the source screens did not change)');
	same(later.flow, after.flow, 'the flow (the source tab did not change)');
	same(later.symbols, after.symbols, 'the symbols');
	const { modes: m1, updatedAt: _a, ...f1 } = later.winText!;
	const { modes: m2, updatedAt: _b, ...f2 } = after.winText!;
	same(f1, f2, 'the Win Text families');
	same(Object.keys(m1 ?? {}), Object.keys(m2 ?? {}), 'the Win Text modes');
});

// ─── 2b. a /config rename, then a re-sync ─────────────────────────────────────────────────────

console.log('\n2b. a /config rename, then a re-sync');
const GOLD = 'gold';
{
	const renamed = renameRespinMode(docsOf(HOST).config, NEW, GOLD);
	assert(renamed.ok, `rename refused: ${renamed.ok ? '' : renamed.reason}`);
	put(gameConfigDocKey(CLIENT, HOST), normalize(renamed.doc));
	const sourceFlow = storedJson<FlowDocV2>(flowV2DocKey(CLIENT, SOURCE));
	sourceFlow.modes!.holdAndWin.graph.nodes.push({
		id: 'cine',
		kind: 'playCinematic',
		pos: { x: 0, y: 900 },
		ref: 'intro-cine',
	});
	put(flowV2DocKey(CLIENT, SOURCE), sourceFlow);
}
const goldSync = await applyBonusImport(CLIENT, HOST, {
	mode: GOLD,
	resync: true,
	sessionId: ME,
	at: AT2,
});
const gold = docsOf(HOST);

await check('the re-sync writes the pieces under the new id and clears the old ones', () => {
	assert(goldSync.ok, JSON.stringify(goldSync));
	same(goldSync.mode, GOLD, 'mode');
	same(screensOf(gold.layout, NEW), [], 'screens left under the old id');
	same(
		gold.layout.scenes.filter((s) => s.id.endsWith(`-${NEW}`)).map((s) => s.id),
		[],
		'screen ids left with the old suffix',
	);
	same(
		screensOf(gold.layout, GOLD).map((s) => s.id),
		screensOf(source.layout, 'holdAndWin').map((s) => `${s.id}-${GOLD}`),
		'one copy of each screen under gold',
	);
	same(
		gold.layout.scenes.filter((s) => s.modeId !== GOLD),
		later.layout.scenes.filter((s) => s.modeId !== NEW),
		'the other screens',
	);
	assert(!gold.flow.modes?.[NEW], 'the old Flow tab is still there');
	assert(gold.flow.modes?.[GOLD], 'no gold Flow tab');
	same(
		gold.flow.containers.filter((c) => c.id.endsWith(`-${NEW}`)).map((c) => c.id),
		[],
		'containers left for the old screens',
	);
	const ids = flowNodeIds(gold.flow);
	same(
		ids.filter((id, at) => ids.indexOf(id) !== at),
		[],
		'duplicate node ids',
	);
	assert(!gold.winText?.modes?.[NEW], 'the old Win Text lines are still there');
	assert(gold.winText?.modes?.[GOLD], 'no gold Win Text lines');
	same(
		gold.config.imports?.find((i) => i.mode === GOLD)?.wroteAs,
		GOLD,
		'the record now names gold as written',
	);
	const errors = publishErrors(HOST).filter((i) => i.severity === 'error');
	same(describe(errors), '', 'publish errors');
});

await check("the copied tab's cinematic this project lacks is named in the Flow note", () => {
	assert(goldSync.ok, 'refused');
	assert(
		/cinematic intro-cine/.test(goldSync.parts.flow.note ?? ''),
		`note: ${goldSync.parts.flow.note}`,
	);
});

// ─── 3. a plain lines host with no overlay ────────────────────────────────────────────────────

console.log('\n3. into a plain lines host with no overlay');
const plainBefore = docsOf(PLAIN);
const plainBytes = stored(gameConfigDocKey(CLIENT, PLAIN));
const addToPlain = (routes?: ModeRoute[], project = PLAIN) =>
	applyBonusImport(CLIENT, project, {
		source: SOURCE,
		mode: 'holdAndWin',
		asMode: true,
		routes,
		sessionId: ME,
		at: AT,
	});

/** Deal one round of `config` through the mock the test server builds for it (its contract; the
 *  lines mock with the coin overlay over it), betting `option`, and return the events. */
const dealOne = async (config: GameConfigDoc, option: number) => {
	const { grid } = mockContractOfBundle(
		'lines',
		{ config, symbols: { map: {}, index: {} } } as Parameters<typeof mockContractOfBundle>[1],
		PLAIN_BUY,
	);
	const inputs = (grid as { potsOverlay?: unknown } | undefined)?.potsOverlay;
	assert(inputs, 'the contract carries the coin overlay');
	const mockRgs = withPotsOverlay(
		createLinesMock,
		inputs,
	)({
		label: 'add-bonus-mode',
		seed: 'add-bonus-mode',
		quiet: true,
		cascade: false,
		...grid,
	}) as { handle: (req: unknown, res: unknown, url: URL) => Promise<void> };
	const server = createServer((req, res) =>
		mockRgs.handle(req, res, new URL(req.url ?? '/', 'http://127.0.0.1')),
	);
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as { port: number };
	const post = async (query: string, body: unknown) =>
		(await (
			await fetch(`http://127.0.0.1:${port}/rgs/engine?${query}`, {
				method: 'POST',
				body: JSON.stringify(body),
			})
		).json()) as { events: { event: string; context?: Record<string, unknown> }[] };
	try {
		await post('sid=s&seq=0', [{ action: 'config' }]);
		const opened = await post('sid=s&seq=0', [
			{ action: 'bet', context: [option, 1] },
			{ action: 'play', context: null },
		]);
		return opened.events;
	} finally {
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
};

await check(
	'a buy route is taken (bonus-games Phase 7a: a lines game deals it), and the buy plays it',
	async () => {
		assert(!plainBefore.config.coinOverlay && !plainBefore.config.modes, 'the host is not plain');
		const out = await addToPlain([{ kind: 'buy', betMode: 'bonus' }], PLAIN_BUY);
		assert(out.ok, `refused: ${out.ok ? '' : out.error}`);
		const config = docsOf(PLAIN_BUY).config;
		same(
			config.coinOverlay?.trigger?.buy?.map((tier) => [tier.betMode, tier.mode]),
			[['bonus', out.mode]],
			'the buy tier starts it',
		);
		same(gameConfigErrors(config), [], 'errors');
		same(config.paddingReels.basegame, plainBefore.config.paddingReels.basegame, 'base strips');
		const option = Object.keys(config.betModes).indexOf('bonus');
		const events = await dealOne(config, option);
		const trigger = events.find((e) => e.event === 'spinTrigger');
		same(
			[trigger?.context?.cause, trigger?.context?.bonus],
			['buy', 'respin'],
			'the bought round starts the respin mode by its buy',
		);
		assert(
			!events.some((e) => e.event === 'enterBonus' && e.context?.bonus === 'feature'),
			'the lines host does not also enter its free spins',
		);
	},
);
await check('…the dialog offers the buy there', () => {
	same(
		modeRouteOptions(plainBefore.config, 'lines').map((o) => o.key),
		['buy:bonus'],
		'options',
	);
});

await check('…with no route it says something must start it, and writes nothing', async () => {
	const out = await addToPlain();
	assert(!out.ok && /something must start it/.test(out.error), JSON.stringify(out));
	same(stored(gameConfigDocKey(CLIENT, PLAIN)), plainBytes, 'nothing written');
});

await check('＋ Coin overlay… → 3 Pots, then a pot route: it is added', async () => {
	const overlay = await applyPotsOverlayAddOn(CLIENT, PLAIN, {
		sessionId: ME,
		preset: 'threePots',
	});
	assert(overlay.ok, `the add-on refused: ${overlay.ok ? '' : overlay.error}`);
	const withPots = docsOf(PLAIN).config;
	same(
		modeRouteOptions(withPots, 'lines').map((o) => o.key),
		[...(withPots.coinOverlay?.pots ?? []).map((p) => `pot:${p.id}`), 'count', 'buy:bonus'],
		'the dialog offers the pots, the coin count its dropped value coins fill, and the buy',
	);
	const out = await addToPlain([{ kind: 'pot', pot: 'red' }]);
	assert(out.ok, `refused: ${out.ok ? '' : out.error}`);
	same(out.mode, NEW, 'beside the 3 Pots bonus');
	const config = docsOf(PLAIN).config;
	same(
		config.coinOverlay?.pots?.find((p) => p.id === 'red')?.bonus,
		{ mode: NEW },
		'red starts it',
	);
	same(gameConfigErrors(config), [], 'errors');
	same(config.paylines, plainBefore.config.paylines, 'paylines');
	same(config.paddingReels.basegame, plainBefore.config.paddingReels.basegame, 'base strips');
});

await check('…while a second mode may wait unstarted (routed later in /config)', async () => {
	await scaffoldProject(CLIENT, 'tpl-collector', { holdAndWinPreset: 'collector' });
	// The source has no Flow tab, and this flow has one a removed mode of the same id left behind.
	const sourceFlow = storedJson<FlowDocV2>(flowV2DocKey(CLIENT, 'tpl-collector'));
	put(flowV2DocKey(CLIENT, 'tpl-collector'), { ...sourceFlow, modes: {} });
	const hostFlow = storedJson<FlowDocV2>(flowV2DocKey(CLIENT, HOST));
	put(flowV2DocKey(CLIENT, HOST), {
		...hostFlow,
		modes: {
			...hostFlow.modes,
			holdAndWin_2: {
				graph: {
					nodes: [{ id: 'stale', kind: 'delay', pos: { x: 0, y: 0 } }],
					exec: [],
					data: [],
				},
			},
		},
	});
	const out = await applyBonusImport(CLIENT, HOST, {
		source: 'tpl-collector',
		mode: 'holdAndWin',
		asMode: true,
		sessionId: ME,
		at: AT,
	});
	assert(out.ok, `refused: ${out.ok ? '' : out.error}`);
	same(out.mode, 'holdAndWin_2', 'mode (free again since the rename to gold)');
	const config = docsOf(HOST).config;
	same(gameConfigErrors(config), [], 'errors');
	const tab = docsOf(HOST).flow.modes?.holdAndWin_2?.graph;
	assert(tab && !tab.nodes.some((n) => n.id === 'stale'), 'the stale tab was kept');
	assert(
		tab.nodes.some((n) => n.kind === 'modeTrigger' && n.modeId === 'holdAndWin_2'),
		'not the starter tab',
	);
});

await check('a scatter is never a route; an unknown pot is refused', async () => {
	const out = await applyBonusImport(CLIENT, HOST, {
		source: SOURCE,
		mode: 'holdAndWin',
		asMode: true,
		routes: [{ kind: 'pot', pot: 'nope' }],
		sessionId: ME,
		at: AT,
	});
	assert(!out.ok, 'not refused');
});

// ─── 4. the template and the coin overlay add-on write the split form ─────────────────────────

console.log('\n4. the presets and the coin overlay add-on write the split form');

await check('the Hold and Win template stores the split form, no legacy mirror', async () => {
	for (const preset of HOLD_AND_WIN_PRESET_IDS) {
		const project = `tpl-${preset}`;
		KINDS[project] = 'holdAndWin';
		await scaffoldProject(CLIENT, project, { holdAndWinPreset: preset });
		const saved = storedJson<GameConfigDoc>(gameConfigDocKey(CLIENT, project));
		const seed = gameConfigSeedFor('holdAndWin', preset)!;
		same(
			content(normalize(saved)),
			content(normalize(seed)),
			`${preset}: byte-identical after normalize`,
		);
		same(content(saved), content(normalize(seed)), `${preset}: stored as before`);
		for (const doc of [seed, saved]) {
			assert(!('holdAndWin' in doc) && !('potsOverlay' in doc), `${preset}: legacy keys written`);
		}
		same(
			seed.modes?.filter((m) => m.board === 'respinBoard').map((m) => m.id),
			['holdAndWin'],
			`${preset}: one respin mode`,
		);
		assert(seed.coinOverlay, `${preset}: no coin overlay`);
	}
});

await check('the coin overlay add-on normalizes to what it wrote before, on every host', () => {
	const hosts: [string, GameConfigDoc][] = [
		['lines', lines()],
		...HOLD_AND_WIN_PRESET_IDS.map(
			(p) => [`holdAndWin:${p}`, gameConfigSeedFor('holdAndWin', p)!] as [string, GameConfigDoc],
		),
	];
	let compared = 0;
	for (const [name, doc] of hosts) {
		for (const preset of POTS_OVERLAY_PRESET_IDS) {
			const out = addPotsOverlay(doc, preset);
			if (!out.ok) continue;
			compared++;
			assert(
				!('holdAndWin' in out.doc) && !('potsOverlay' in out.doc),
				`${name} + ${preset}: legacy keys written`,
			);
			same(
				JSON.stringify(normalize(migrateLegacyBonus(out.doc))),
				JSON.stringify(normalize(out.doc)),
				`${name} + ${preset}`,
			);
		}
	}
	assert(compared >= 6, `only ${compared} cases`);
});

// ─── 5. the plain Hold and Win template (bonus-games §0, Phase 6b) ───────────────────────────

console.log('\n5. the plain Hold and Win template: coins only, jackpots on or off');

type MockEvent = { event: string; context?: unknown };
type MockResponse = { events?: MockEvent[]; platform?: { gameRound?: { id?: string } } };
type Mock = { handle: (req: unknown, res: unknown, url: URL) => Promise<void> };

/** Boot the mock the test server builds for a stored config (`makeMock`: a lines contract carrying
 *  the Hold and Win inputs runs on the Hold and Win engine), POST to it as the client does, close. */
async function withMock<T>(
	config: GameConfigDoc,
	run: (post: (path: string, body: unknown) => Promise<MockResponse>) => Promise<T>,
): Promise<T> {
	const { grid } = mockContractOfBundle(
		'lines',
		{ config, symbols: { stacked: false, map: {} } } as unknown as Pick<
			RuntimeBundle,
			'config' | 'symbols'
		>,
		'plain-hold-and-win',
		'holdAndWin',
	);
	assert(grid?.holdAndWin, 'the contract carries no Hold and Win inputs');
	const mockRgs = createHoldAndWinMock({
		label: 'plain-hold-and-win',
		seed: 'plain-hold-and-win',
		quiet: true,
		...grid,
	}) as Mock;
	const server = createServer((req, res) =>
		mockRgs.handle(req, res, new URL(req.url ?? '/', 'http://127.0.0.1')),
	);
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const address = server.address();
	const port = typeof address === 'object' && address ? address.port : 0;
	const post = (path: string, body: unknown) =>
		fetch(`http://127.0.0.1:${port}${path}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body),
		}).then((r) => r.json() as Promise<MockResponse>);
	try {
		return await run(post);
	} finally {
		await new Promise<void>((done) => server.close(() => done()));
	}
}

/** The boot `config` event, and `count` rounds played to their end the way the client plays them:
 *  bet + play (`force:trigger` starts the respins), `play` while the feature runs, `collect` if the
 *  round is left open. */
/** `option`: the bet's first argument for a game with bet modes (their option index), else the
 *  line count. */
async function dealTriggeredRounds(config: GameConfigDoc, count: number, option?: number) {
	return withMock(config, async (post) => {
		const sid = 'plain';
		const booted = await post(`/rgs/engine?sid=${sid}&seq=0`, [{ action: 'config' }]);
		const boot = booted.events?.find((e) => e.event === 'config')?.context as {
			paylines?: unknown[];
			availablePayLines?: unknown[];
			holdAndWin?: { jackpots?: unknown[] };
		};
		const lines = (boot?.paylines ?? boot?.availablePayLines ?? []).length;
		const rounds: MockEvent[][] = [];
		for (let i = 0; i < count; i++) {
			const events: MockEvent[] = [];
			let seq = 0;
			let resp = await post(`/rgs/engine?sid=${sid}&seq=${seq}`, [
				{ action: 'bet', context: [option ?? lines, 1] },
				{ action: 'play', context: 'force:trigger' },
			]);
			seq += 2;
			events.push(...(resp.events ?? []));
			const gid = resp.platform?.gameRound?.id;
			const ended = () => events.some((e) => e.event === 'gameEnd');
			for (let guard = 0; gid && !ended() && guard < 100; guard++) {
				resp = await post(`/rgs/engine?sid=${sid}&seq=${seq}&gid=${gid}`, [{ action: 'play' }]);
				seq += 1;
				events.push(...(resp.events ?? []));
			}
			if (gid && !events.some((e) => e.event === 'gameRoundOver')) {
				resp = await post(`/rgs/engine?sid=${sid}&seq=${seq}&gid=${gid}`, [{ action: 'collect' }]);
				events.push(...(resp.events ?? []));
			}
			rounds.push(events);
		}
		return { boot, rounds };
	});
}

for (const jackpots of ['on', 'off'] as const) {
	const project = `tpl-plain-${jackpots}`;
	KINDS[project] = 'holdAndWin';
	await scaffoldProject(CLIENT, project, { holdAndWinJackpots: jackpots });
	const { config, layout, flow } = docsOf(project);

	await check(
		`Jackpots ${jackpots}: stored as the template, normalizes and validates clean`,
		() => {
			const seed = holdAndWinTemplateSeed(jackpots);
			assert(seed, 'no template');
			same(content(normalize(config)), content(normalize(seed)), 'byte-identical after normalize');
			same(content(config), content(normalize(seed)), 'stored as the template');
			same(gameConfigErrors(config), [], 'errors');
		},
	);

	await check(
		`Jackpots ${jackpots}: one respin mode, coins only — no pots, drops or collector`,
		() => {
			const modes = respinModeDecls(config);
			same(
				modes.map((m) => m.id),
				['holdAndWin'],
				'respin modes',
			);
			const rules = modes[0].holdAndWin;
			same(rules.specials, {}, 'specials');
			same(rules.respins, { start: 3, reset: 'anyCoin' }, 'respins');
			same(rules.stickiness, 'allCoins', 'stickiness');
			const overlay = config.coinOverlay;
			assert(!overlay?.pots?.length, 'pots');
			assert(!potsOverlayOf(config) && !('potsOverlay' in config), 'a pots overlay');
			const primary = primaryHoldAndWin(config);
			assert(!overlay?.meters?.length && !primary?.meters?.length, 'meters');
			same(overlay?.style ?? 'classic', 'classic', 'style');
			same(primary?.trigger.count?.min, 6, 'a count trigger of 6');
			assert(
				Object.values(config.symbols).every(
					(s) =>
						!(s.special_properties ?? []).some(
							(r) => r !== 'coin' && r !== 'jackpot' && r !== 'wild' && r !== 'blank',
						),
				),
				'a symbol with a special role',
			);
			const base = new Set(config.paddingReels.basegame.flat().map((c) => c.name));
			assert(base.has('BONUS'), 'no coin on the base strips');
		},
	);

	await check(`Jackpots ${jackpots}: the tiers, board end and screens follow the choice`, () => {
		const [mode] = respinModesOf(config);
		const tiers = jackpots === 'on' ? ['MINI', 'MINOR', 'MAJOR', 'GRAND'] : [];
		same(mode.jackpotTiers, tiers, 'jackpot tiers the tools list');
		same(
			primaryHoldAndWin(config)?.boardEnd.type,
			jackpots === 'on' ? 'fullBoardJackpot' : 'none',
			'board end',
		);
		const caps = kindCapabilities('holdAndWin', projectAddOns(config).addOns);
		assert(caps.holdAndWin && caps.coinSymbols && !caps.potsOverlay, JSON.stringify(caps));
		const scenes = layout.scenes.map((s) => s.id);
		assert(!scenes.includes('pots'), 'a pots screen');
		same(scenes.includes('jackpotBar'), jackpots === 'on', 'the jackpot bar screen');
		const containers = flow.containers.map((c) => c.id);
		assert(!containers.includes('pots'), 'the flow declares the pots');
		same(containers.includes('jackpotBar'), jackpots === 'on', 'the flow declares the jackpot bar');
		const issues = publishErrors(project);
		same(describe(issues.filter((i) => i.severity === 'error')), '', 'flow errors');
		same(
			describe(issues.filter((i) => i.code === 'container-scene-missing')),
			'',
			'a flow step on a screen the layout lacks',
		);
	});

	await check(
		`Jackpots ${jackpots}: the mock deals a full respin round — coins land, respin, pay`,
		async () => {
			const { boot, rounds } = await dealTriggeredRounds(config, 20);
			same(boot?.holdAndWin?.jackpots?.length ?? 0, jackpots === 'on' ? 4 : 0, 'boot jackpots');
			for (const events of rounds) {
				const names = events.map((e) => e.event);
				assert(names.includes('holdAndWinTrigger'), `no trigger: ${names.join(',')}`);
				assert(
					names.filter((n) => n === 'respinUpdate').length >= 3,
					`fewer than 3 respins: ${names.join(',')}`,
				);
				const end = events.find((e) => e.event === 'holdAndWinEnd')?.context as
					{ cells: { amount: number }[]; total: number } | undefined;
				assert(end, `no holdAndWinEnd: ${names.join(',')}`);
				assert(end.total > 0, 'the coins paid nothing');
				same(
					end.cells.reduce((sum, c) => sum + c.amount, 0),
					end.total,
					'the coins pay their total',
				);
				assert(names.includes('gameEnd'), 'the round never ended');
			}
			assert(
				rounds.some((events) => events.some((e) => e.event === 'coinsLand')),
				'no respin landed a coin in 20 rounds',
			);
			const dealtJackpot = rounds.some((events) => /JACKPOT/.test(JSON.stringify(events)));
			same(dealtJackpot, jackpots === 'on', 'a jackpot coin dealt in 20 rounds');
		},
	);
}

await check('each offered overlay adds cleanly to the plain template', () => {
	const plain = holdAndWinTemplateSeed('on');
	assert(plain, 'no template');
	const offered = cleanOverlayPresets(plain);
	assert(offered.length, 'no coin overlay fits the plain template');
	for (const preset of offered) {
		const added = addPotsOverlay(plain, preset);
		assert(added.ok, `${preset}: ${added.ok ? '' : added.reason}`);
		same(gameConfigErrors(normalize(migrateLegacyBonus(added.doc))), [], `${preset}: errors`);
	}
});

await check("the Scene Editor's full set never puts back what the template left out", () => {
	for (const jackpots of ['on', 'off'] as const) {
		const { config, layout } = docsOf(`tpl-plain-${jackpots}`);
		const { addOns, potIds } = projectAddOns(config);
		const modes = respinModesOf(config);
		// The editor's `sceneSetOptions` (editor/+page.svelte), from its load's data.
		const full = getFullSceneSet('holdAndWin', {
			...(noJackpotTiers(modes) ? { jackpotBar: false as const } : {}),
			respinModes: modes.map(({ id, label }) => ({ id, label })),
			...addOns,
			...(potIds ? { potIds } : {}),
		});
		assert(full, 'no scene set');
		const missing = full.scenes.filter(
			(ref) =>
				!isSelfMountedBannerScreen(ref) &&
				!layout.scenes.some((cur) => cur.id === ref.id) &&
				!(ref.role && ref.role !== 'mode' && layout.scenes.some((cur) => cur.role === ref.role)),
		);
		same(
			missing.map((scene) => scene.id),
			[],
			`Jackpots ${jackpots}: "Add missing screens" offers`,
		);
		const forAddOn = getFullSceneSet('holdAndWin', sceneSetOptionsFor('holdAndWin', config));
		assert(forAddOn, 'no add-on scene set');
		same(
			forAddOn.scenes.some((scene) => scene.id === 'jackpotBar'),
			jackpots === 'on',
			`Jackpots ${jackpots}: the add-on's scene set has the jackpot bar`,
		);
	}
});

{
	const project = 'tpl-coin-board';
	KINDS[project] = 'holdAndWin';
	await scaffoldProject(CLIENT, project, { holdAndWinJackpots: 'on', holdAndWinBase: 'coinBoard' });
	const { config, symbols, layout, flow } = docsOf(project);

	await check('Coin board only: stored as its template, validates clean, no line game', () => {
		const seed = holdAndWinCoinBoardSeed();
		assert(seed, 'no coin board template');
		same(content(config), content(normalize(seed)), 'stored as the template');
		same(gameConfigErrors(config), [], 'errors');
		same(gameModeById(config, 'basegame')?.board, 'respinBoard', 'the base game board');
		same(Object.keys(config.symbols).sort(), ['BLANK', 'BONUS', 'JACKPOT'], 'symbols');
		same(
			Object.keys(symbols?.symbols ?? {}).sort(),
			['BONUS', 'JACKPOT'],
			'symbols seeded (a blank draws nothing)',
		);
	});

	await check('Coin board only: the coins are bound to the placeholder coin art', () => {
		const plain = docsOf('tpl-plain-on').symbols;
		for (const name of ['BONUS', 'JACKPOT']) {
			assert(Object.keys(symbols?.symbols[name] ?? {}).length, `${name} has no states`);
			same(symbols?.symbols[name], plain?.symbols[name], `${name} binds the plain template's art`);
		}
	});

	await check('Coin board only: its screens are the coin board template (13e)', () => {
		const scene = (id: string) => layout.scenes.find((s: Scene) => s.id === id);
		const ids = (sc: Scene | undefined) =>
			(sc?.nodes ?? []).map((n) => (n.kind === 'componentInstance' ? n.componentId : n.kind));
		const board = scene('respinBoard');
		assert(board && board.role === undefined, 'the board is a base screen, up from the start');
		same(
			ids(board),
			['respinCells', 'lineOverlay'],
			'the board holds the cell tiles + Line Overlay',
		);
		same(ids(scene('basegame')), ['reelGrid', 'infoBar'], 'the base game: board position + host');
		assert(scene('jackpotBar') && !scene('jackpotBar')?.role, 'the jackpot bar is always up');
		assert(!scene('pots'), 'a pots screen');
		for (const id of ['respinCounter', 'totalWinBar', 'respinBackground', 'letters']) {
			same(scene(id)?.modeId, 'holdAndWin', `${id} is a feature screen`);
		}
		same(ids(scene('linesSelector')), ['linesSelector'], 'the Lines selector screen');
		assert(
			!scene('hudBar')?.nodes.some((n) => n.id === 'hud-lines'),
			'the HUD bar has the coded selector anchor',
		);
		const full = getFullSceneSet('holdAndWin', sceneSetOptionsFor('holdAndWin', config));
		assert(full, 'no scene set');
		same(
			full.scenes
				.filter((ref) => !isSelfMountedBannerScreen(ref) && !scene(ref.id))
				.map((ref) => ref.id),
			[],
			'"Add missing screens" offers',
		);
		const plain = docsOf('tpl-plain-on').layout;
		assert(
			!plain.scenes.some((sc: Scene) => sc.nodes.some((n) => n.id === 'line-overlay')),
			'the plain template places a Line Overlay',
		);
	});

	await check('Coin board only: the starter flow shows the board, never swaps it (13e)', () => {
		const shows = (graph: { nodes: { kind: string; ref?: string }[] }, kind: string) =>
			graph.nodes.filter((n) => n.kind === kind).map((n) => n.ref);
		const containers = flow.containers.map((c) => c.id);
		assert(containers.includes('respinBoard') && containers.includes('jackpotBar'), 'containers');
		assert(!containers.includes('pots'), 'the flow declares the pots');
		const global = shows(flow.graph, 'showContainer');
		for (const id of ['basegame', 'jackpotBar', 'respinBoard']) {
			assert(global.includes(id), `the base game never shows ${id}`);
		}
		const mode = flow.modes?.holdAndWin?.graph;
		assert(mode, 'no holdAndWin section');
		const modeShows = shows(mode, 'showContainer');
		const modeHides = shows(mode, 'hideContainer');
		for (const id of ['respinBackground', 'respinCounter', 'totalWinBar', 'letters']) {
			assert(modeShows.includes(id) && modeHides.includes(id), `the feature does not swap ${id}`);
		}
		assert(
			!modeShows.includes('respinBoard') && !modeHides.includes('respinBoard'),
			'the feature swaps the board',
		);
		const lineWins = (doc: FlowDocV2) => doc.graph.exec.some((e) => e.from.pin === 'winInfo');
		assert(!lineWins(flow), 'a line-win chain is seeded');
		assert(lineWins(docsOf('tpl-plain-on').flow), '…while the plain starter has one');
		same(
			JSON.stringify(flow),
			JSON.stringify(freshDrivenSeedDoc('holdAndWin', { coinBoard: true })),
			'stored as the coin board starter',
		);
		const issues = publishErrors(project);
		same(describe(issues.filter((i) => i.severity === 'error')), '', 'flow errors');
		same(
			describe(issues.filter((i) => i.code === 'container-scene-missing')),
			'',
			'a flow step on a screen the layout lacks',
		);
	});

	await check('Coin board only: a plain project keeps the plain starter', () => {
		const plain = docsOf('tpl-plain-on').flow;
		const mode = plain.modes?.holdAndWin?.graph;
		assert(
			mode?.nodes.some((n) => n.kind === 'showContainer' && n.ref === 'respinBoard'),
			'the plain feature no longer shows its board',
		);
		same(
			JSON.stringify(freshDrivenSeedDoc('holdAndWin', { coinBoard: false })),
			JSON.stringify(freshDrivenSeedDoc('holdAndWin')),
			'the flag off is the plain starter',
		);
		same(
			JSON.stringify(freshDrivenSeedDoc('lines', { coinBoard: true })),
			JSON.stringify(freshDrivenSeedDoc('lines')),
			'another kind ignores the flag',
		);
	});

	await check('Coin board only: /symbols lists the coins and the coin label only (13e)', () => {
		const page = symbolsPageConfig('holdAndWin', symbolDefaultsFor('holdAndWin'), {
			doc: config,
			source: 'authored',
			etag: null,
		} as Parameters<typeof symbolsPageConfig>[2]);
		same(page.symbols, ['BONUS', 'JACKPOT', 'BLANK'], 'the rows');
		assert(page.coinBoard, 'the page is not told it is a coin board');
		same(Object.keys(page.holdAndWinRoles).sort(), ['BLANK', 'BONUS', 'JACKPOT'], 'role chips');
		assert(kindCapabilities('holdAndWin', page.addOns).coinSymbols, 'no coin label section');
		same(
			page.respinModes.map((m) => m.jackpotTiers),
			[['MINI', 'MINOR', 'MAJOR', 'GRAND']],
			'the coin label jackpot tiers',
		);
		const plain = symbolsPageConfig('holdAndWin', symbolDefaultsFor('holdAndWin'), {
			doc: docsOf('tpl-plain-on').config,
			source: 'authored',
			etag: null,
		} as Parameters<typeof symbolsPageConfig>[2]);
		assert(!plain.coinBoard, 'a plain project is told it is a coin board');
	});
}

{
	const project = 'tpl-enhancements';
	KINDS[project] = 'holdAndWin';
	await scaffoldProject(CLIENT, project, {
		holdAndWinJackpots: 'on',
		holdAndWinBase: 'enhancements',
	});
	const { config, symbols, layout, flow } = docsOf(project);
	const scene = (id: string) => layout.scenes.find((s: Scene) => s.id === id);
	/** The editor's "Add missing screens" and banner popups, from its load's data
	 *  (editor/+page.server.ts → +page.svelte's `sceneSetOptions`). */
	const offers = (doc: LayoutDoc, cfg: GameConfigDoc) => {
		const { addOns, potIds } = projectAddOns(cfg);
		const modes = respinModesOf(cfg);
		const maxRows = respinMaxRows(modes);
		const full = getFullSceneSet('holdAndWin', {
			...(maxRows ? { maxRows } : {}),
			...(noJackpotTiers(modes) ? { jackpotBar: false as const } : {}),
			...(sceneSetOptionsFor('holdAndWin', cfg).enhancements
				? { enhancements: true as const }
				: {}),
			respinModes: modes.map(({ id, label, maxRows: rows }) => ({
				id,
				label,
				...(rows ? { maxRows: rows } : {}),
			})),
			...addOns,
			...(potIds ? { potIds } : {}),
		});
		assert(full, 'no scene set');
		const missing = full.scenes.filter((ref) => !doc.scenes.some((c) => c.id === ref.id));
		return {
			screens: missing.filter((ref) => !isSelfMountedBannerScreen(ref)).map((ref) => ref.id),
			banners: missing.filter((ref) => isSelfMountedBannerScreen(ref)).map((ref) => ref.id),
		};
	};

	await check('Collector + enhancements: stored as its template, validates clean (14e)', () => {
		const seed = holdAndWinEnhancementsSeed();
		assert(seed, 'no collector + enhancements template');
		same(content(config), content(normalize(seed)), 'stored as the template');
		same(gameConfigErrors(config), [], 'errors');
		const rules = primaryHoldAndWin(config);
		same(rules?.enhancements, true, 'the server draws enhancements');
		same(rules?.stickiness, 'collectorsOnly', 'only the collectors stick');
		same(config.numRows, [3, 3, 3, 3, 3], 'a 5×3 board');
		same(Object.keys(config.paylines).length, 5, 'five lines');
		for (const [name, roles] of [
			['COIN', ['coin', 'jackpot']],
			['COLLECT', ['collector']],
			['BLANK', ['blank']],
		] as const) {
			same(config.symbols[name]?.special_properties, roles, `${name}'s roles (the partner wire)`);
		}
		same(
			Object.keys(config.betModes),
			['base', 'powerup', 'buycentercoin', 'goldstrike'],
			'bet modes keyed in the partner option order',
		);
		const shown = config.betModePresentation ?? {};
		same(
			[shown.powerup?.kind, shown.powerup?.toggle, shown.powerup?.refusable],
			['ante', true, true],
			'the ante is a refusable HUD switch',
		);
		same(shown.powerup?.fillerSymbols, ['COIN', 'COLLECT', 'BLANK'], 'the ante roll');
		same(
			[shown.buycentercoin?.kind, shown.goldstrike?.kind, shown.goldstrike?.refusable],
			['buy', 'buy', true],
			'two refusable buys',
		);
		const titles = Object.values(shown).map((p) => p.text?.title ?? '');
		for (const theirs of [/gold\s*strike/i, /force\s*5/i, /power\s*roll/i, /center\s*coin/i]) {
			assert(!titles.some((t) => theirs.test(t)), `a title uses the partner's name: ${titles}`);
		}
		same(Object.keys(symbols?.symbols ?? {}).sort(), ['COIN', 'COLLECT'], 'symbols seeded');
	});

	await check('Collector + enhancements: the dials, the total and the ante switch (14e)', () => {
		const dials = (scene('enhancements')?.nodes ?? []).filter(
			(n) => n.bind?.component === 'EnhancementDialPart',
		);
		same(
			dials.map((n) => n.bind?.props?.kind),
			['extraRow', 'boost', 'multiply', 'extraRespins'],
			'one dial per enhancement, Expand to Respin, drawn as the coded dials, in the base game too',
		);
		// The Boost and Multiply dials roll every respin (2026-12-28): a Dial Roll for each on its own
		// screen, each drawing its strip where it stands (2026-12-30). The collector roll is off by
		// default: no table, no screen.
		const roll = scene('dialRoll');
		same(
			[
				roll?.role,
				roll?.modeId,
				roll?.nodes.map((n) => n.kind === 'componentInstance' && [n.componentId, n.params]),
			],
			[
				'mode',
				'holdAndWin',
				[
					['dialRoll', { place: 'here', dials: 'boost' }],
					['dialRoll', { place: 'here', dials: 'multiply' }],
				],
			],
			'the Dial roll screen places a Boost roll and a Multiply roll, each drawn where it stands',
		);
		same(scene('collectorRoll'), undefined, 'no Collector roll screen by default');
		const total = scene('enhancements')?.nodes.find(
			(n) => n.kind === 'componentInstance' && n.params?.source === 'collectorsTotal',
		);
		assert(total, "no collectors' total");
		same(
			total.valueBindings,
			[{ target: 'visible', source: 'cellsTotal' }],
			"the collectors' total shows only while the respin board is up",
		);
		same(
			[scene('enhancements')?.role, scene('enhancements')?.modeId],
			[undefined, undefined],
			'the Enhancements screen is a base screen',
		);
		assert(
			scene('hudBar')?.nodes.some(
				(n) => n.kind === 'componentInstance' && n.params?.action === 'ante',
			),
			'no HUD ante switch',
		);
		assert(scene('jackpotBar') && !scene('pots'), 'the jackpot bar, no pots');
		const reelGrid = scene('basegame')?.nodes.find((n) => n.id === 'reel-grid');
		assert(reelGrid, 'no reel grid');
		same(respinModesOf(config)[0]?.maxRows, 5, 'the board reserves the 5 rows Expand opens');
		const { screens, banners } = offers(layout, config);
		same(screens, [], '"Add missing screens" offers');
		same(banners, [], 'the banner screens a new game lacks');
		for (const id of ['enhancementsBanner', 'superBonusBanner']) {
			assert(scene(id), `a new game has no ${id} screen`);
		}
	});

	await check('Collector + enhancements: the starter flow shows the dials from the start', () => {
		const shows = (graph: { nodes: { kind: string; ref?: string }[] }, kind: string) =>
			graph.nodes.filter((n) => n.kind === kind).map((n) => n.ref);
		assert(
			flow.containers.some((c) => c.id === 'enhancements'),
			'the flow declares no Enhancements screen',
		);
		const mode = flow.modes?.holdAndWin?.graph;
		assert(mode, 'no holdAndWin section');
		assert(
			shows(flow.graph, 'showContainer').includes('enhancements'),
			'the game start does not show the Enhancements screen',
		);
		for (const graph of [flow.graph, mode]) {
			assert(
				!shows(graph, 'hideContainer').includes('enhancements'),
				'a chain hides the Enhancements screen',
			);
		}
		const plain = docsOf('tpl-plain-on').flow;
		same(
			flow.containers.map((c) => c.id).filter((id) => id !== 'enhancements'),
			plain.containers.map((c) => c.id),
			"the plain template's other screens",
		);
		same(
			shows(flow.graph, 'showContainer').filter((id) => id !== 'enhancements'),
			shows(plain.graph, 'showContainer'),
			'the base game shows what the plain template does, and the Enhancements screen',
		);
		same(
			JSON.stringify(mode),
			JSON.stringify(plain.modes?.holdAndWin?.graph),
			"the feature section is the plain template's",
		);
		same(
			JSON.stringify(freshDrivenSeedDoc('holdAndWin', { enhancements: false })),
			JSON.stringify(freshDrivenSeedDoc('holdAndWin')),
			'the flag off is the plain starter',
		);
		same(
			JSON.stringify(freshDrivenSeedDoc('lines', { enhancements: true })),
			JSON.stringify(freshDrivenSeedDoc('lines')),
			'another kind ignores the flag',
		);
		const issues = publishErrors(project);
		same(describe(issues.filter((i) => i.severity === 'error')), '', 'flow errors');
	});

	await check('Collector + enhancements: an existing game turns it on in /config (14e)', () => {
		const plain = docsOf('tpl-plain-on');
		same(offers(plain.layout, plain.config).screens, [], 'a plain game is offered nothing');
		assert(
			!sceneSetOptionsFor('holdAndWin', plain.config).enhancements,
			'a plain game has the enhancements option',
		);
		const marked = structuredClone(plain.config);
		const mode = respinModeDecls(marked)[0];
		assert(mode, 'no respin mode');
		modeOf(marked, mode.id)!.holdAndWin!.enhancements = true;
		const { screens, banners } = offers(plain.layout, normalize(marked));
		same(
			screens,
			['enhancements', 'dialRoll'],
			'"Add missing screens" offers the dials and, stacked over them, their roll',
		);
		assert(banners.includes('superBonusBanner'), 'the super bonus popup is not offered');
		assert(
			!sceneSetOptionsFor('lines', normalize(marked)).enhancements,
			'another kind gets the enhancements option',
		);
	});

	await check('Collector + enhancements: our own mock deals it (a full respin round)', async () => {
		const { rounds } = await dealTriggeredRounds(config, 10, 0);
		for (const events of rounds) {
			const names = events.map((e) => e.event);
			assert(names.includes('holdAndWinTrigger'), `no trigger: ${names.join(',')}`);
			assert(names.includes('gameEnd'), 'the round never ended');
		}
	});
}

await check(
	'/config → Reset to preset offers the plain template, the coin board, the enhancements, then the three',
	() => {
		const presets = gameConfigPresetsFor('holdAndWin');
		same(
			presets.map((p) => p.id),
			[
				'holdAndWin.plain',
				'holdAndWin.plainNoJackpots',
				'holdAndWin.coinBoard',
				'holdAndWin.enhancements',
				...HOLD_AND_WIN_PRESET_IDS,
			],
			'ids',
		);
		same(presets[2].doc, holdAndWinCoinBoardSeed(), 'the coin board is its template');
		same(presets[3].doc, holdAndWinEnhancementsSeed(), 'the enhancements is its template');
		for (const [at, jackpots] of (['on', 'off'] as const).entries()) {
			const seed = holdAndWinTemplateSeed(jackpots);
			assert(seed, 'no template');
			same(presets[at].doc, seed, `Plain (Jackpots ${jackpots}) is the template`);
		}
	},
);

if (failures) {
	console.error(`\ncheck:add-bonus-mode — ${failures} failed`);
	process.exit(1);
}
console.log('\ncheck:add-bonus-mode — all passed');
