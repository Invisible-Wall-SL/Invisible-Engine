/**
 * check:pack-project — a pack project Game Maker makes is a whole game, and what an author changes in
 * it is what ships (`docs/design/pack-template.md` S4). Over an in-memory R2, through the real
 * `scaffoldProject`, the editors' own stores and `buildRuntimeBundle`:
 *
 *   1. THE NEW PROJECT SHIPS WHOLE: its bundle has the pack config, the starter's screens and flow, a
 *      definition for every component the screens place or the flow spawns, the timeline of every
 *      state of those, and every sound and effect those timelines set off.
 *   2. AN AUTHOR'S CHANGE SHIPS: a node moved on a screen, a timeline re-timed and a component's own
 *      text, each saved as its editor saves it, are in the next bundle, and nothing else moved.
 *   3. AN OLDER PROJECT TAKES A NEWER STARTER (/admin's Re-scaffold): every part its author never
 *     touched, and none of the others. The gate knows every version of a part by its fingerprint
 *     (`packStarterPrints.json`); after changing the starter, add the new ones with `--update`.
 *
 *   pnpm --filter launcher-api check:pack-project [--update]
 *
 * `PACK_PROJECT_OUT=<dir>` writes what the first bundle ships, `runtime.json` and `deploy/`, which
 * `scripts/playtest/pack-play.mjs --project <dir>` plays in a browser.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mock } from 'node:test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EffectDoc } from 'engine-fx';
import type {
	CinematicDoc,
	ComponentDef,
	LayoutDoc,
	LayoutNode,
	SoundCatalog,
} from 'engine-layout';
import type { FlowDoc } from 'engine-flow-v2';
import type { GameConfigDoc } from 'game-config';
import type { StarterPrints } from '../src/lib/server/packStarterUpdate';

let failures = 0;
let checks = 0;
const check = (label: string, problems: readonly string[]): void => {
	checks += 1;
	if (!problems.length) return;
	failures += 1;
	console.log(`FAIL  ${label}\n        ${problems.join('\n        ')}`);
};

const src = (rel: string): string => new URL(`../src/${rel}`, import.meta.url).href;

function exportNames(rel: string): string[] {
	const text = readFileSync(fileURLToPath(src(rel)), 'utf8');
	const names = new Set<string>();
	for (const m of text.matchAll(/^export (?:async )?(?:function\*?|class|const|let) (\w+)/gm)) {
		names.add(m[1]);
	}
	return [...names];
}

/** Fake a module: the given implementations, and a loud failure for every other export. */
function fake(rel: string, impl: Record<string, unknown>): void {
	const namedExports: Record<string, unknown> = {};
	for (const name of exportNames(rel)) {
		namedExports[name] =
			name in impl
				? impl[name]
				: () => {
						throw new Error(`fixture: ${rel} ${name} is not faked`);
					};
	}
	for (const name of Object.keys(impl)) {
		if (!(name in namedExports)) throw new Error(`fixture: ${rel} has no export ${name}`);
	}
	mock.module(src(rel), { namedExports });
}

// ── In-memory R2 ───────────────────────────────────────────────────────────────────────────────
type Obj = { body: Uint8Array; etag: string };
const utf8 = { in: new TextEncoder(), out: new TextDecoder() };
const textAt = (key: string): string | null => {
	const o = R2.get(key);
	return o ? utf8.out.decode(o.body) : null;
};
const R2 = new Map<string, Obj>();
let etagSeq = 0;
const keysUnder = (prefix: string): string[] =>
	[...R2.keys()].filter((key) => key.startsWith(prefix)).sort();

class ConflictError extends Error {
	constructor(readonly key: string) {
		super(`Conditional write failed for ${key}`);
		this.name = 'ConflictError';
	}
}
type Cond = { ifMatch?: string; ifNoneMatch?: string };
function put(key: string, body: Uint8Array, cond?: Cond): string {
	const current = R2.get(key);
	if (cond?.ifNoneMatch && current) throw new ConflictError(key);
	if (cond?.ifMatch && current?.etag !== cond.ifMatch) throw new ConflictError(key);
	const etag = `"e${++etagSeq}"`;
	R2.set(key, { body, etag });
	return etag;
}
fake('lib/server/r2.ts', {
	ConflictError,
	precondition: (base: string | null | undefined) =>
		base === undefined ? undefined : base === null ? { ifNoneMatch: '*' } : { ifMatch: base },
	getObjectText: async (key: string) => textAt(key),
	getObjectTextWithEtag: async (key: string) => {
		const o = R2.get(key);
		return o ? { text: textAt(key)!, etag: o.etag } : null;
	},
	getObjectBytes: async (key: string) => {
		const o = R2.get(key);
		return o ? { body: o.body, etag: o.etag, contentType: '' } : null;
	},
	putObjectText: async (key: string, text: string, _type: string, cond?: Cond) =>
		put(key, utf8.in.encode(text), cond),
	putObjectBytes: async (key: string, body: Uint8Array, _type: string, cond?: Cond) =>
		put(key, body, cond),
	deleteObject: async (key: string) => void R2.delete(key),
	deleteObjects: async (keys: string[]) => keys.forEach((key) => R2.delete(key)),
	listAllKeys: async (prefix: string) => keysUnder(prefix),
	listFolder: async (prefix: string) => {
		const folders = new Set<string>();
		const files: { key: string; size: number; lastModified: null }[] = [];
		for (const key of keysUnder(prefix)) {
			const slash = key.indexOf('/', prefix.length);
			if (slash >= 0) folders.add(key.slice(0, slash + 1));
			else files.push({ key, size: R2.get(key)!.body.length, lastModified: null });
		}
		return { files, folders: [...folders].sort() };
	},
	objectExists: async (key: string) => R2.has(key),
	listObjects: async (prefix: string) => {
		const keys: string[] = [];
		const prefixes = new Set<string>();
		for (const key of keysUnder(prefix)) {
			const slash = key.indexOf('/', prefix.length);
			if (slash < 0) keys.push(key);
			else prefixes.add(key.slice(0, slash + 1));
		}
		return { keys, prefixes: [...prefixes] };
	},
	headObject: async (key: string) =>
		R2.has(key)
			? { etag: R2.get(key)!.etag, size: R2.get(key)!.body.length, lastModified: 1 }
			: null,
	copyObject: async (from: string, to: string, _type?: string, sourceEtag?: string) => {
		const o = R2.get(from);
		if (!o || (sourceEtag && o.etag !== sourceEtag)) return false;
		R2.set(to, { ...o });
		return true;
	},
	listAllObjects: async (prefix: string) =>
		keysUnder(prefix).map((key) => ({ key, size: R2.get(key)!.body.length, lastModified: 1 })),
});

const CLIENT = 'acme';
const PROJECT = 'vault';
fake('lib/server/projects.ts', {
	DEFAULT_PROJECT_KEY: 'cloud',
	projectClientKey: async () => CLIENT,
	projectGameType: async () => 'pack',
	projectName: async () => 'Vault',
	projectAllowsRead: async () => true,
});
fake('lib/server/appSettings.ts', {
	getDeployToken: async () => 'deploy-token',
	getAppSetting: async () => undefined,
});
fake('lib/server/runtimeBundleCache.ts', {
	withDeployWrite: async <T>(_project: string, run: () => Promise<T>) => run(),
});

const { scaffoldProject } = await import('../src/lib/server/projectScaffold.ts');
const { storedStarterPrints, updatePackStarter } =
	await import('../src/lib/server/packStarterUpdate.ts');
const { buildRuntimeBundle } = await import('../src/lib/server/runtimeBundle.ts');
const { loadDocWithEtag, saveDoc } = await import('../src/lib/server/editorStorage.ts');
const { loadCinematic, saveCinematic } = await import('../src/lib/server/cinematicStorage.ts');
const { loadComponentWithEtag, saveComponent } =
	await import('../src/lib/server/componentStorage.ts');
const {
	PACK_COMPONENTS,
	PACK_LAYERS,
	PACK_STARTER_COMPONENTS,
	PACK_STARTER_TIMELINES,
	packReferenceLayout,
} = await import('engine-layout/pack-starter');
const { findNodeByName } = await import('engine-layout');
const { freshDrivenSeedDoc } = await import('engine-flow-v2');

type Bundle = {
	doc: LayoutDoc;
	config?: GameConfigDoc;
	componentDefs: Record<string, ComponentDef>;
	flowV2?: FlowDoc;
	cinematics?: CinematicDoc[];
	effects?: EffectDoc[];
	sounds: { catalog: SoundCatalog };
	editorArt: { sheets: { key: string }[] };
};
const ship = async (): Promise<Bundle> => {
	const quiet = [console.info, console.log, console.warn];
	console.info = console.log = console.warn = () => {};
	try {
		return structuredClone((await buildRuntimeBundle(PROJECT)) as unknown as Bundle);
	} finally {
		[console.info, console.log, console.warn] = quiet;
	}
};
const placed = (nodes: readonly LayoutNode[]): string[] =>
	nodes.flatMap((node) => [
		...('componentId' in node && node.componentId ? [node.componentId] : []),
		...('spawnable' in node ? (node.spawnable ?? []) : []),
		...('children' in node ? placed(node.children ?? []) : []),
	]);

// ── 1. The new project ships whole ─────────────────────────────────────────────────────────────
await scaffoldProject(CLIENT, PROJECT);
const made = await ship();
const PRINTS = fileURLToPath(src('lib/server/packStarterPrints.json'));
const prints = JSON.parse(readFileSync(PRINTS, 'utf8')) as StarterPrints;
const newest = await storedStarterPrints(CLIENT, PROJECT);
if (process.argv.includes('--update')) {
	for (const [part, print] of Object.entries(newest))
		if (prints[part]?.at(-1) !== print)
			prints[part] = [...(prints[part] ?? []).filter((known) => known !== print), print];
	writeFileSync(PRINTS, `${JSON.stringify(prints, null, '\t')}\n`);
}
check(
	'every part of the starter is known, so a project made from it can take the next one',
	Object.entries(newest)
		.filter(([part, print]) => prints[part]?.at(-1) !== print)
		.map(([part]) => `${part} changed: run check:pack-project --update`),
);
check('it is a pack game', made.config?.family === 'pack' ? [] : [`family ${made.config?.family}`]);
check(
	'it ships the starter flow',
	JSON.stringify(made.flowV2?.graph) === JSON.stringify(freshDrivenSeedDoc('pack').graph)
		? []
		: ['the flow in the bundle is another one'],
);
check(
	'its screens keep the boxes they are laid out in',
	JSON.stringify(made.doc.mainSizesMap) === JSON.stringify(packReferenceLayout().mainSizesMap)
		? []
		: [JSON.stringify(made.doc.mainSizesMap)],
);
const screens = made.doc.scenes.flatMap((scene) => scene.nodes);
check(
	'every component its screens place or its flow spawns ships',
	[...new Set([...placed(screens), ...PACK_STARTER_COMPONENTS.map((def) => def.id)])]
		.filter((id) => !made.componentDefs[id])
		.map((id) => `${id} has no definition`),
);
const shipped = new Set((made.cinematics ?? []).map((doc) => doc.id));
check(
	'every state of those plays a timeline that ships',
	Object.values(made.componentDefs).flatMap((def) =>
		(def.stateMachine?.layers ?? [])
			.flatMap((layer) => layer.states)
			.filter((state) => state.timeline && !shipped.has(state.timeline))
			.map((state) => `${def.id} "${state.id}" plays ${state.timeline}`),
	),
);
const cued = [
	...new Set(
		PACK_STARTER_TIMELINES.flatMap((doc) =>
			doc.tracks.flatMap((track) => (track.keys ?? []).map((key) => key.cue ?? '')),
		),
	),
];
const deploy = `${CLIENT}/${PROJECT}/deploy/`;
const sounds = made.sounds.catalog.sounds;
check(
	'every sound its timelines play ships with its file',
	cued
		.filter((cue) => cue.startsWith('sfx:'))
		.map((cue) => ({ cue, sound: sounds.find((entry) => `sfx:${entry.name}` === cue) }))
		.filter(({ sound }) => !sound || !R2.get(`${deploy}sounds/${sound.file}`)?.body.length)
		.map(({ cue }) => `${cue} does not ship`),
);
const effects = made.effects ?? [];
check(
	'every effect its timelines fire ships, with its pictures',
	cued
		.filter((cue) => !cue.includes(':'))
		.flatMap((cue) => {
			const doc = effects.find((effect) => effect.id === cue);
			if (!doc) return [`${cue} does not ship`];
			return doc.layers
				.filter(({ art }) => !made.editorArt.sheets.some((sheet) => sheet.key === art.assetKey))
				.map(
					(layer) => `${cue} ${layer.key} draws from ${layer.art.assetKey}, which does not ship`,
				);
		}),
);
if (process.env.PACK_PROJECT_OUT) {
	const out = resolve(process.env.PACK_PROJECT_OUT);
	for (const key of keysUnder(deploy)) {
		const file = join(out, 'deploy', key.slice(deploy.length));
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, R2.get(key)!.body);
	}
	writeFileSync(join(out, 'runtime.json'), JSON.stringify(made));
}

// ── 2. An author's change ships ────────────────────────────────────────────────────────────────
const layout = await loadDocWithEtag(CLIENT, PROJECT);
const stage = findNodeByName(
	layout.doc.scenes.flatMap((scene) => scene.nodes),
	PACK_LAYERS.stage,
)!;
stage.y -= 120;
await saveDoc(CLIENT, PROJECT, layout.doc, layout.etag);

const [first] = PACK_STARTER_TIMELINES;
const timeline = await loadCinematic(CLIENT, PROJECT, first.id);
await saveCinematic(CLIENT, PROJECT, { ...timeline.doc!, duration: 7 }, timeline.etag);

const card = (await loadComponentWithEtag(PACK_COMPONENTS.card, PROJECT))!;
await saveComponent({ ...card.def, name: 'My card' }, PROJECT, card.etag);

const changed = await ship();
const nodeOf = (bundle: Bundle) =>
	findNodeByName(
		bundle.doc.scenes.flatMap((scene) => scene.nodes),
		PACK_LAYERS.stage,
	)!;
check(
	'the moved node is where the author put it',
	nodeOf(changed).y === nodeOf(made).y - 120 ? [] : [`y ${nodeOf(changed).y}`],
);
const seconds = (bundle: Bundle, id: string) =>
	bundle.cinematics?.find((doc) => doc.id === id)?.duration;
check(
	'the re-timed timeline lasts what the author gave it, the others what they did',
	PACK_STARTER_TIMELINES.filter(
		({ id }) => seconds(changed, id) !== (id === first.id ? 7 : seconds(made, id)),
	).map(({ id }) => `${id} lasts ${seconds(changed, id)}`),
);
check(
	'the renamed component ships renamed',
	changed.componentDefs[PACK_COMPONENTS.card]?.name === 'My card'
		? []
		: [String(changed.componentDefs[PACK_COMPONENTS.card]?.name)],
);

// ── 3. An older project takes a newer starter ──────────────────────────────────────────────────
const AT = [CLIENT, PROJECT] as const;
const parts = await storedStarterPrints(...AT);
check(
	'nothing is replaced while the starter is the newest',
	(await updatePackStarter(...AT)).updated,
);
// As if every part the author did not touch came from an older starter, and the newest differed.
const older: StarterPrints = Object.fromEntries(
	Object.entries(newest).map(([part, print]) => [part, [print, 'newest']]),
);
const mine = ['screen packOpening', `component ${PACK_COMPONENTS.card}`, `timeline ${first.id}`];
const update = await updatePackStarter(...AT, older);
check(
	'what the author changed is kept, and said',
	JSON.stringify([...update.kept].sort()) === JSON.stringify([...mine].sort()) ? [] : update.kept,
);
check(
	'every other part is replaced',
	Object.keys(parts).filter((part) => !mine.includes(part) && !update.updated.includes(part)),
);
const taken = await ship();
check('the author’s changes still ship', [
	...(nodeOf(taken).y === nodeOf(changed).y ? [] : ['the moved node']),
	...(seconds(taken, first.id) === 7 ? [] : ['the re-timed timeline']),
	...(taken.componentDefs[PACK_COMPONENTS.card]?.name === 'My card' ? [] : ['the renamed card']),
]);

// A flow that presses a button the author took off a screen would not publish.
const cut = await loadDocWithEtag(...AT);
const shop = cut.doc.scenes.find(({ id }) => id === 'basegame')!;
shop.nodes = shop.nodes.filter(({ id }) => id !== 'pack-show-inside');
await saveDoc(...AT, { ...cut.doc, scenes: [...cut.doc.scenes].reverse() }, cut.etag);
const held = await updatePackStarter(...AT, older);
check('the flow is held back when a kept screen lacks what it presses', [
	...(held.flowHeld && !held.updated.includes('flow') ? [] : ['the flow was replaced']),
	...(held.kept.includes('screen basegame') ? [] : ['the shop was not kept']),
]);

if (failures) {
	console.error(`\ncheck:pack-project — ${failures} of ${checks} failed`);
	process.exit(1);
}
console.log(`check:pack-project — ${checks} passed`);
