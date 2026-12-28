// Plays the pack starter (`docs/design/pack-template.md` S3) on the `pack` runtime, in the headless
// shell: the screens, components, timelines and Flow graph a new pack project owns. It buys a pack,
// turns its shop, slices the pack open, watches its five cards come out one at a time and then all together, keeps them and
// opens the collection. The game has no code of its own, so a pass means the starter alone plays it.
// Screenshots and `result.json` go to --out.
//
//   pnpm --filter 'lines^...' build && PUBLIC_IE_FAMILIES=pack pnpm --filter lines build
//   node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
//     scripts/playtest/pack-play.mjs --runtime apps/lines/build --out <dir> [--chrome <exe>]
//
// `--project <dir>` plays what a project ships instead (`runtime.json` and `deploy/`, which
// `check:pack-project` writes for a project Game Maker just made), so its sounds, particles and art
// are there too; the pack config is still this play's own, so its cards are known.
//
// `--reward <1-6>` picks what the pack is worth: the third, unless told, spreads it over several
// rarities, and the sixth holds the best card there is.
//
// `--portrait` plays it on a phone-shaped screen.
//
// Exit 1 when a verdict fails.

import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { BUILTIN_COMPONENTS } from '../../packages/engine-layout/src/lib/builtinComponents.ts';
import { resolveComponentClosure } from '../../packages/engine-layout/src/lib/collectComponentIds.ts';
import {
	PACK_COMPONENTS,
	PACK_LAYERS,
	PACK_STARTER_COMPONENTS,
	PACK_STARTER_TIMELINES,
	packReferenceLayout,
} from '../../packages/engine-layout/src/lib/referenceLayouts/packParts.ts';
import {
	PACK_SCREENS,
	PACK_SEED_DOC,
} from '../../packages/engine-flow-v2/src/reference/packSeed.ts';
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
		project: { type: 'string' },
		reward: { type: 'string', default: '3' },
		portrait: { type: 'boolean', default: false },
		chrome: { type: 'string' },
	},
});
const out = resolve(opt.out);
mkdirSync(out, { recursive: true });
const size = opt.portrait ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
/** Where the play presses, on the screens as the starter lays them out. */
const at = opt.portrait
	? { pack: [540, 830], beside: 540, tear: [540, 590], width: 475, keep: [350, 1740] }
	: { pack: [960, 440], beside: 360, tear: [960, 292], width: 380, keep: [770, 970] };
at.collection = opt.portrait ? [870, 110] : [1660, 110];
const KEY = 'pack-sample';
const CARDS = 5;

const config = normalizeGameConfigDoc({
	family: 'pack',
	pack: {
		demoWeights: Array.from({ length: 6 }, (_, i) => (i + 1 === Number(opt.reward) ? 10 : 0.01)),
		tiers: [
			{ id: 'core', name: 'Core', price: 5, color: '#69d7cc', tagline: 'Starter', cards: CARDS },
			{ id: 'epic', name: 'Epic', price: 20, color: '#b49aff', tagline: 'Big swings', cards: 3 },
			{ id: 'apex', name: 'Apex', price: 100, color: '#ffd382', tagline: 'Top shelf', cards: 6 },
		],
	},
});

const result = { shots: [], verdicts: [] };
const verdict = (name, ok, detail) =>
	result.verdicts.push({ name, ok, ...(detail !== undefined ? { detail } : {}) });

/** The starter as Publish would bake it, without a project. */
const starterBundle = async () => {
	const doc = packReferenceLayout();
	const library = Object.fromEntries(
		[...BUILTIN_COMPONENTS, ...PACK_STARTER_COMPONENTS].map((d) => [d.id, d]),
	);
	return {
		doc,
		componentDefs: await resolveComponentClosure(
			doc.scenes.flatMap((scene) => scene.nodes),
			(id) => library[id],
		),
		componentDefaults: {},
		flowV2: PACK_SEED_DOC,
		cinematics: PACK_STARTER_TIMELINES,
	};
};
const project = opt.project && resolve(opt.project);
const bundle = project
	? JSON.parse(readFileSync(join(project, 'runtime.json'), 'utf8'))
	: await starterBundle();
for (const id of [PACK_COMPONENTS.card, PACK_COMPONENTS.wrapper])
	verdict(`the bake ships ${id}, which only the flow places`, id in bundle.componentDefs);

const work = mkdtempSync(join(tmpdir(), 'pack-play-'));
const snapshot = join(work, 'snapshot');
mkdirSync(join(snapshot, 'deploy'), { recursive: true });
if (project) cpSync(join(project, 'deploy'), join(snapshot, 'deploy'), { recursive: true });
writeFileSync(join(snapshot, 'runtime.json'), JSON.stringify({ ...bundle, config }));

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
	const heard = (window.__PK_HEARD__ = []);
	const start = AudioBufferSourceNode.prototype.start;
	AudioBufferSourceNode.prototype.start = function (...args) {
		heard.push(this.buffer?.duration ?? 0);
		return start.apply(this, args);
	};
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
	// The starter alone ships no file of its own.
	...(project ? {} : { assetBase: `${server.origin}/${KEY}/` }),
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
		width: size.width,
		height: size.height,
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
	for (let i = 0; i < 20 && !(await api('state()')).screens.includes(PACK_SCREENS.shop); i++)
		await play([{ op: 'space' }, { op: 'step', frames: 30 }]);
	await step(60);
	await shot('shop');
	verdict('the shop is on screen', (await api('state()')).screens.includes(PACK_SCREENS.shop));

	const onScreen = async (id) => (await api('state()')).screens.includes(id);
	/** Step the game until `done`, for at most `seconds` of its time. The meshes load in real time. */
	const until = async (done, seconds) => {
		for (let i = 0; i < seconds * 6 && !(await done()); i++) {
			await step(10);
			await new Promise((r) => setTimeout(r, 30));
		}
		return done();
	};
	const mouse = (type, x, y) =>
		page.page('Input.dispatchMouseEvent', {
			type,
			x,
			y,
			button: 'left',
			buttons: type === 'mouseReleased' ? 0 : 1,
			clickCount: 1,
		});
	const tap = async (x, y) => {
		await mouse('mousePressed', x, y);
		await step(6);
		await mouse('mouseReleased', x, y);
		await step(6);
	};

	const drag = async ([x, y], across, { release = true } = {}) => {
		await mouse('mousePressed', x, y);
		for (let i = 1; i <= 8; i++) {
			await mouse('mouseMoved', x + (across * i) / 8, y);
			await step(1);
		}
		if (release) await mouse('mouseReleased', x + across, y);
		await step(2);
	};

	// The shop's carousel: a drag turns it and buys nothing, a tap beside the middle brings that pack in.
	const [packX, packY] = at.pack;
	await drag(at.pack, -at.beside * 0.5, { release: false });
	await shot('shop-turning');
	await mouse('mouseReleased', packX - at.beside * 0.5, packY);
	await step(60);
	await shot('shop-second');
	await tap(packX - at.beside * 0.8, packY);
	await step(60);
	await shot('shop-first-again');
	verdict('turning the shop buys nothing', !(await onScreen(PACK_SCREENS.opening)));

	// The first of the shelf's packs, back in the middle.
	await tap(...at.pack);
	verdict(
		'tapping a pack of the shop buys it and shows the opening',
		await until(() => onScreen(PACK_SCREENS.opening), 3),
	);
	await step(90);
	await shot('sealed');
	const waiting = await count(`${PACK_LAYERS.stage} + ${PACK_COMPONENTS.card}`);
	verdict('the pack waits for the player', waiting === 0, waiting);

	// A slice along the tear line: let go too soon it closes, nearly all the way it tears.
	const sliceFrom = [at.tear[0] - at.width * 0.45, at.tear[1]];
	await drag(sliceFrom, at.width * 0.3, { release: false });
	await shot('slicing');
	await mouse('mouseReleased', sliceFrom[0] + at.width * 0.3, sliceFrom[1]);
	await step(40);
	await shot('closed-again');
	verdict('a slice let go too soon opens nothing', (await count('openPack')) === 0);
	await drag(sliceFrom, at.width * 0.85, { release: false });
	await step(12);
	await shot('tearing');
	await mouse('mouseReleased', sliceFrom[0] + at.width * 0.85, sliceFrom[1]);
	await step(20);
	await shot('torn');

	const alone = () => count(`${PACK_LAYERS.stage} + ${PACK_COMPONENTS.card}`);
	const gathered = () => count(`${PACK_LAYERS.gathered} + ${PACK_COMPONENTS.card}`);
	const fired = (trigger) => count(`▸ ${trigger}`);
	for (let i = 1; i <= CARDS; i++) {
		if (!(await until(async () => (await fired('reveal')) >= i, 12))) break;
		await step(24);
		await shot(`turning-${i}`);
		await step(26);
		await shot(`burst-${i}`);
		await step(40);
		await shot(`card-${i}`);
	}
	verdict('the slice opens it, and its cards come out one at a time', (await alone()) === CARDS);
	const teases = await fired('tease');
	verdict('each card is teased once per rarity it climbs', teases >= CARDS, teases);
	verdict(
		'then they all come back together',
		(await until(() => onScreen(PACK_SCREENS.result), 12)) && (await gathered()) === CARDS,
	);
	await step(60);
	await shot('all-together');

	await tap(...at.keep);
	verdict(
		'keeping them brings the shop back',
		await until(
			async () => (await onScreen(PACK_SCREENS.shop)) && !(await onScreen(PACK_SCREENS.opening)),
			6,
		),
	);
	await step(60);
	await shot('shop-again');
	await tap(...at.collection);
	verdict(
		'the kept cards are in the collection',
		await until(() => onScreen(PACK_SCREENS.collection), 3),
	);
	await step(60);
	await shot('collection');
	const heard = await page.evaluate('window.__PK_HEARD__');
	if (project) verdict('the opening is heard', heard.length >= CARDS * 3, heard);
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
