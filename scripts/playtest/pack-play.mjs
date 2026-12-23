// Plays a small pack game (`docs/design/pack-template.md` S2) on the `pack` runtime, in the headless
// shell: a shelf screen and an opening screen made of the built-in components, and a Flow graph that
// buys nothing itself. It taps the first pack of the shelf, and the graph opens it, shows its five
// cards one after another and then all together. The game has no code of its own, so a pass means the
// family feeds screens, spawned components and Flow. Screenshots and `result.json` go to --out.
//
//   pnpm --filter 'lines^...' build && PUBLIC_IE_FAMILIES=pack pnpm --filter lines build
//   node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
//     scripts/playtest/pack-play.mjs --runtime apps/lines/build --out <dir> [--chrome <exe>]
//
// Exit 1 when a verdict fails.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { BUILTIN_COMPONENTS } from '../../packages/engine-layout/src/lib/builtinComponents.ts';
import { resolveComponentClosure } from '../../packages/engine-layout/src/lib/collectComponentIds.ts';
import { cardReferenceLayout } from '../../packages/engine-layout/src/lib/referenceLayouts/index.ts';
import { normalizeGameConfigDoc } from '../../packages/game-config/index.ts';
import { openPage } from '../current-games/lib/browser.mjs';
import { playScenario } from '../current-games/lib/play.mjs';
import { serveSnapshot, startTestServer, testServerTree } from '../current-games/lib/serve.mjs';
import { headlessShell } from './headless-shell.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const { values: opt } = parseArgs({
	options: {
		runtime: { type: 'string', default: join(ROOT, 'apps/lines/build') },
		out: { type: 'string', default: join(ROOT, '.cache/pack-play') },
		seed: { type: 'string', default: '7' },
		'pack-seed': { type: 'string', default: 'sample' },
		chrome: { type: 'string' },
	},
});
const out = resolve(opt.out);
mkdirSync(out, { recursive: true });
const KEY = 'pack-sample';
const CARDS = 5;
/** The runtime boots no game without this screen (`runtimeBundle.ts`). */
const SHELF = 'basegame';

const config = normalizeGameConfigDoc({
	family: 'pack',
	pack: {
		// Nearly always the third reward, which spreads one pack over several rarities.
		demoWeights: [0.01, 0.01, 10, 0.01, 0.01, 0.01],
		tiers: [
			{ id: 'core', name: 'Core', price: 5, color: '#69d7cc', tagline: 'Starter', cards: CARDS },
			{ id: 'epic', name: 'Epic', price: 20, color: '#b49aff', tagline: 'Big swings', cards: 3 },
		],
	},
});

/** A card and a pack as an author builds them: the values the game feeds, passed to the foil part in
 *  it. A component only takes the values it declares as fed by the engine. */
const wrapper = (id, part, fed, children = []) => ({
	id,
	name: id,
	version: 1,
	scope: 'project',
	category: 'overlay',
	params: fed.map(([key, kind]) => ({ key, kind, engineProvided: true })),
	root: {
		id: `${id}-root`,
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: `${id}-part`,
				label: 'part',
				kind: 'componentInstance',
				componentId: part,
				x: 0,
				y: 0,
				paramBindings: Object.fromEntries(
					fed.filter(([key]) => !TEXTS.includes(key)).map(([key]) => [`params.${key}`, key]),
				),
			},
			...children,
		],
	},
});
const TEXTS = ['title', 'price', 'rarityLabel'];
const text = (param, y) => ({
	id: `text-${param}`,
	kind: 'text',
	x: 0,
	y,
	anchor: { x: 0.5, y: 0.5 },
	text: '',
	style: { fontSize: 34, fill: 0xffffff },
	paramBindings: { text: param },
});
const CARD_DEF = wrapper(
	'packCard',
	'foilCard',
	[
		['frontImage', 'image'],
		['foilStyle', 'string'],
		['tintColor', 'color'],
		['glowColor', 'color'],
		['rarityLabel', 'string'],
		['price', 'string'],
	],
	[text('rarityLabel', 290), text('price', 335)],
);
const PACK_DEF = wrapper(
	'packWrapper',
	'foilPack',
	[
		['packImage', 'image'],
		['lightColor', 'color'],
		['title', 'string'],
	],
	[text('title', 330)],
);

const spawnLayer = (id, x, y, extra) => ({
	id,
	label: id,
	kind: 'spawnLayer',
	x,
	y,
	spawnable: [PACK_DEF.id, CARD_DEF.id],
	cap: 12,
	placement: 'free',
	...extra,
});
const readout = (id, label, source, x) => ({
	id,
	label: id,
	kind: 'componentInstance',
	componentId: 'hudReadout',
	x,
	y: 70,
	params: { label, valueSource: source, source },
});
const doc = {
	version: 1,
	scenes: [
		// The stock loading screen, which hands over to the game.
		cardReferenceLayout().scenes.find((scene) => scene.id === 'loading'),
		{
			id: SHELF,
			name: 'shelf',
			space: 'canvas',
			nodes: [
				readout('balance', 'BALANCE', 'balance', 300),
				{
					id: 'kept',
					label: 'kept',
					kind: 'text',
					x: 900,
					y: 70,
					text: '0',
					source: 'packs.collectionCount',
					style: { fontSize: 40, fill: 0xffffff },
				},
				{
					id: 'packs',
					label: 'packs',
					kind: 'repeater',
					x: 960,
					y: 560,
					anchor: { x: 0.5, y: 0.5 },
					source: 'packShelf',
					componentId: 'featureCard',
					layout: { direction: 'row', gap: 40 },
				},
			],
		},
		{
			id: 'opening',
			name: 'opening',
			space: 'canvas',
			nodes: [
				spawnLayer('stage', 960, 540),
				spawnLayer('gathered', 300, 540, {
					placement: 'grid',
					grid: { cols: CARDS, rows: 1, pitch: 330 },
				}),
			],
		},
	],
};

const pos = { x: 0, y: 0 };
const literal = (t, value) => ({ kind: 'literal', type: { t }, value });
const read = (path) => ({ kind: 'accessor', path });
const zero = literal('float', 0);
const wire = (from, pin, to) => ({ from: { node: from, pin }, to: { node: to, pin: 'exec' } });
const handle = (from, to) => ({
	from: { node: from, pin: 'instance' },
	to: { node: to, pin: 'instance' },
});
const wait = (id, ms) => ({ id, kind: 'delay', inputs: { ms: literal('ms', ms) }, pos });
const cards = read({ on: 'engine', key: 'cards' });
const index = read({ on: 'item', member: 'index' });
const flowV2 = {
	version: 2,
	templateId: 'pack',
	containers: [
		{ id: SHELF, sceneId: SHELF, z: 1 },
		{ id: 'opening', sceneId: 'opening', z: 2 },
		{ id: 'loading', sceneId: 'loading', z: 100 },
	],
	graph: {
		nodes: [
			{ id: 'signals', kind: 'gameSignals', pos },
			{ id: 'showLoading', kind: 'showContainer', ref: 'loading', pos },
			{ id: 'loadingDone', kind: 'event', ref: 'complete:loading', pos },
			{ id: 'hideLoading', kind: 'hideContainer', ref: 'loading', pos },
			{ id: 'showShelf', kind: 'showContainer', ref: SHELF, pos },
			{ id: 'hideShelf', kind: 'hideContainer', ref: SHELF, pos },
			{ id: 'showOpening', kind: 'showContainer', ref: 'opening', pos },
			{
				id: 'pack',
				kind: 'spawn',
				layer: 'stage',
				componentId: PACK_DEF.id,
				inputs: { x: zero, y: zero },
				pos,
			},
			{ id: 'dressPack', kind: 'action', ref: 'showPack', pos },
			wait('sealed', 1500),
			{ id: 'open', kind: 'action', ref: 'openPack', pos },
			{ id: 'packGone', kind: 'despawn', pos },
			{ id: 'each', kind: 'forEach', mode: 'sequence', inputs: { in: cards }, pos },
			{
				id: 'card',
				kind: 'spawn',
				layer: 'stage',
				componentId: CARD_DEF.id,
				inputs: { x: zero, y: zero },
				pos,
			},
			{ id: 'dressCard', kind: 'action', ref: 'showCard', inputs: { card: index }, pos },
			wait('alone', 1000),
			{ id: 'cardGone', kind: 'despawn', pos },
			{ id: 'all', kind: 'forEach', mode: 'parallel', inputs: { in: cards }, pos },
			{
				id: 'back',
				kind: 'spawn',
				layer: 'gathered',
				componentId: CARD_DEF.id,
				at: 'cell',
				inputs: { col: index, row: literal('int', 0) },
				pos,
			},
			{ id: 'dressBack', kind: 'action', ref: 'showCard', inputs: { card: index }, pos },
			{ id: 'keep', kind: 'action', ref: 'keepCards', pos },
		],
		exec: [
			wire('signals', 'load', 'showLoading'),
			wire('loadingDone', 'exec', 'hideLoading'),
			wire('signals', 'tapToStart', 'hideLoading'),
			wire('hideLoading', 'exec', 'showShelf'),
			wire('signals', 'packBought', 'hideShelf'),
			wire('hideShelf', 'exec', 'showOpening'),
			wire('showOpening', 'exec', 'pack'),
			wire('pack', 'exec', 'dressPack'),
			wire('dressPack', 'exec', 'sealed'),
			wire('sealed', 'exec', 'open'),
			wire('open', 'exec', 'packGone'),
			wire('packGone', 'exec', 'each'),
			wire('each', 'body', 'card'),
			wire('card', 'exec', 'dressCard'),
			wire('dressCard', 'exec', 'alone'),
			wire('alone', 'exec', 'cardGone'),
			wire('each', 'done', 'all'),
			wire('all', 'body', 'back'),
			wire('back', 'exec', 'dressBack'),
			wire('all', 'done', 'keep'),
		],
		data: [
			handle('pack', 'dressPack'),
			handle('pack', 'packGone'),
			handle('card', 'dressCard'),
			handle('card', 'cardGone'),
			handle('back', 'dressBack'),
		],
	},
};

const result = { shots: [], verdicts: [] };
const verdict = (name, ok, detail) =>
	result.verdicts.push({ name, ok, ...(detail !== undefined ? { detail } : {}) });

const library = Object.fromEntries(
	[...BUILTIN_COMPONENTS, CARD_DEF, PACK_DEF].map((d) => [d.id, d]),
);
const componentDefs = await resolveComponentClosure(
	doc.scenes.flatMap((scene) => scene.nodes),
	(id) => library[id],
);
for (const id of [CARD_DEF.id, PACK_DEF.id])
	verdict(`the bake ships ${id}, which only the flow places`, id in componentDefs);

const work = mkdtempSync(join(tmpdir(), 'pack-play-'));
const snapshot = join(work, 'snapshot');
mkdirSync(join(snapshot, 'deploy'), { recursive: true });
writeFileSync(
	join(snapshot, 'runtime.json'),
	JSON.stringify({ doc, componentDefs, componentDefaults: {}, config, flowV2 }),
);

// Every page error, console line and request, recorded before the app's own code runs.
const HOOK = `(() => {
	const errors = (window.__PK_ERRORS__ = []);
	const lines = (window.__PK_LOG__ = []);
	const wire = (window.__PK_WIRE__ = []);
	addEventListener('error', (e) => errors.push(String(e.message)));
	addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
	for (const level of ['log', 'info', 'warn', 'error']) {
		const real = console[level].bind(console);
		console[level] = (...args) => {
			lines.push(level + ' ' + args.map(String).join(' '));
			real(...args);
		};
	}
	const fetch = window.fetch.bind(window);
	window.fetch = (input, init) => {
		wire.push(typeof input === 'string' ? input : (input.url ?? String(input)));
		return fetch(input, init);
	};
})();`;

const tree = testServerTree(join(work, 'tree'), resolve(opt.runtime), KEY, {
	protocol: 'lines',
	name: 'Pack sample',
	projectKey: KEY,
});
const server = await startTestServer(tree, { SEED: opt.seed });
const snap = await serveSnapshot({
	dir: snapshot,
	name: 'Pack sample',
	snapshotId: 'sample',
	assetBase: `${server.origin}/${KEY}/`,
});
const params = new URLSearchParams({
	runtime: '1',
	project: KEY,
	k: 'pack-play',
	editorDocBase: snap.origin,
	rgs_url: `${server.origin}/api/${KEY}/authoring`.replace(/^http:\/\//, ''),
	sessionID: `pack-${opt.seed}`,
	lang: 'en',
	currency: 'USD',
	device: 'desktop',
	ie_determinism: opt.seed,
	pkseed: opt['pack-seed'],
	flowlog: '1',
});

let page;
try {
	page = await openPage(headlessShell(opt.chrome), join(work, 'profile'));
	await page.page('Emulation.setDeviceMetricsOverride', {
		width: 1920,
		height: 1080,
		deviceScaleFactor: 1,
		mobile: false,
	});
	await page.page('Page.addScriptToEvaluateOnNewDocument', { source: HOOK });
	await page.navigate(`${server.origin}/${KEY}/?${params}`);
	for (let i = 0; i < 300; i++) {
		if (await page.evaluate('!!window.__IE_DETERMINISM__').catch(() => false)) break;
		await new Promise((r) => setTimeout(r, 100));
	}
	const api = (call) => page.evaluate(`window.__IE_DETERMINISM__.${call}`);
	const play = (steps) => playScenario({ steps }, { page, draw: 'last' });
	const step = (frames) => play([{ op: 'step', frames }]);
	let shots = 0;
	const shot = async (label) => {
		await api(`step(1, { draw: 'last' })`);
		const file = `${String(++shots).padStart(2, '0')}-${label}.png`;
		writeFileSync(join(out, file), await page.screenshot());
		result.shots.push(file);
	};
	const log = () => page.evaluate('window.__PK_LOG__');
	const count = async (what) => (await log()).filter((line) => line.includes(what)).length;

	await play([
		{ op: 'waitFor', until: { loaded: true }, maxFrames: 7200 },
		{ op: 'tapToStart' },
		{ op: 'step', frames: 30 },
	]);
	for (let i = 0; i < 20 && !(await api('state()')).screens.includes(SHELF); i++)
		await play([{ op: 'space' }, { op: 'step', frames: 30 }]);
	await step(60);
	await shot('shelf');
	verdict('the shelf is on screen', (await api('state()')).screens.includes(SHELF));

	// The first pack's button: the row is centred on the design, so its card is left of the middle.
	const tap = async (x, y) => {
		for (const type of ['mousePressed', 'mouseReleased'])
			await page.page('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
		await step(30);
	};
	for (const y of [560, 640, 700, 760]) {
		if ((await api('state()')).screens.includes('opening')) break;
		await tap(780, y);
	}
	verdict(
		'tapping a pack of the shelf buys it and shows the opening',
		(await api('state()')).screens.includes('opening'),
	);
	await new Promise((r) => setTimeout(r, 500));
	await step(10);
	await shot('sealed');
	for (let i = 0; i < 40 && (await count('showCard')) < 1; i++) await step(15);
	await new Promise((r) => setTimeout(r, 500));
	await step(10);
	await shot('first-card');
	for (let i = 0; i < 80 && (await count('keepCards')) < 1; i++) await step(15);
	await new Promise((r) => setTimeout(r, 500));
	await step(10);
	await shot('all-together');
	const shown = await count('showCard');
	verdict('each card was shown alone, then all together', shown === CARDS * 2, shown);
	// Each gathered card's label and price, white under it: only what `showCard` fed that one component.
	const labels = [];
	for (let i = 0; i < CARDS; i++) {
		const clip = { x: 300 + 330 * i - 150, y: 540 + 270, width: 300, height: 90, scale: 1 };
		const { data } = (await page.page('Page.captureScreenshot', { format: 'png', clip })).result;
		labels.push(
			await page.evaluate(`(async () => {
				const image = await createImageBitmap(await (await fetch('data:image/png;base64,${data}')).blob());
				const paint = new OffscreenCanvas(image.width, image.height).getContext('2d');
				paint.drawImage(image, 0, 0);
				const { data } = paint.getImageData(0, 0, image.width, image.height);
				let white = 0;
				for (let at = 0; at < data.length; at += 4)
					if (Math.min(data[at], data[at + 1], data[at + 2]) > 245) white++;
				return white;
			})()`),
		);
	}
	verdict(
		'each one shows its own card',
		labels.every((white) => white > 200),
		labels,
	);
	const wire = (await page.evaluate('window.__PK_WIRE__')).filter(
		(url) => /\/api\//.test(url) && !/\/api\/editor\/runtime/.test(url),
	);
	verdict('the demo sends the slot server nothing', wire.length === 0, wire);
	const errors = await page.evaluate('window.__PK_ERRORS__');
	verdict('no page error', errors.length === 0, errors);
} finally {
	// Kept on a failure too: the flow's trace says how far it got.
	result.log = await page?.evaluate('window.__PK_LOG__').catch(() => []);
	result.errors = await page?.evaluate('window.__PK_ERRORS__').catch(() => []);
	await page?.close();
	server.stop();
	writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, '\t'));
	await snap.close?.();
	rmSync(work, { recursive: true, force: true });
}

for (const v of result.verdicts) console.log(`  ${v.ok ? 'PASS' : 'FAIL'}  ${v.name}`);
const failed = result.verdicts.filter((v) => !v.ok).length;
console.log(failed ? `\npack play: ${failed} FAILED` : `\npack play: OK → ${out}`);
// The headless shell's socket can hold the loop open: leave explicitly.
process.exit(failed ? 1 : 0);
