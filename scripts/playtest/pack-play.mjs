// Plays the pack starter (`docs/design/pack-template.md` S3) on the `pack` runtime, in the headless
// shell: the screens, components, timelines and Flow graph a new pack project owns. It turns the shop,
// buys a pack, slices it open, watches its five cards come out one at a time and then all together,
// looks at one closely, keeps them, opens the collection and sells one card, then all of it; looks at what a pack can hold; then buys
// three at once, whose cards are dealt face down and turned over, and sells them; skips one, and
// opens some with turbo on. The
// game has no code of its own, so a pass means the starter alone plays it.
// Screenshots and `result.json` go to --out.
//
//   pnpm --filter 'lines^...' build && PUBLIC_IE_FAMILIES=pack pnpm --filter lines build
//   node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
//     scripts/playtest/pack-play.mjs --runtime apps/lines/build --out <dir> [--chrome <exe>]
//
// `--project <dir>` plays what a project ships instead (`runtime.json` and `deploy/`, which
// `check:pack-project` writes for a project Game Maker just made), so its sounds, particles and art
// are there too, with that project's shelf and cards.
//
// `--reward <1-6>` picks what the pack is worth: the third, unless told, spreads it over several
// rarities, and the sixth holds the best card there is.
//
// `--portrait` plays it on a phone-shaped screen, and `--touch` with a finger instead of a mouse: the
// browser then takes a drag for a scroll wherever the page lets it, as a phone does.
//
// Exit 1 when a verdict fails.

import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { PNG } from 'pngjs';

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
		touch: { type: 'boolean', default: false },
		chrome: { type: 'string' },
	},
});
const out = resolve(opt.out);
mkdirSync(out, { recursive: true });
const size = opt.portrait ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
/** Where the play presses, on the screens as the starter lays them out: on a portrait screen a part
 *  stands `by` times as large round its place. */
const at = opt.portrait
	? {
			pack: [540, 690], beside: 540, tear: [540, 641], width: 594, hint: 1.8,
			tier: (i) => [540 + (i - 2) * 86 * 1.8, 1505], buy: [540, 1796], slider: [91, 1640], by: 1.55,
			inside: [806, 1640], back: [70, 90], collection: [592, 77], close: [986, 86], skip: [938, 1814],
			card: [540, 420], again: [540, 1678], keep: [287, 1826], sell: [793, 1826], collected: [300, 620],
			closeUpClose: [1000, 90], next: [1000, 760], inspectSell: [287, 1760], other: [540, 1030],
			sellMine: [860, 374], turbo: [731, 77],
			menu: [977, 77], choice: (i) => [700, 296 + i * 112],
		}
	: {
			pack: [960, 409], beside: 340, tear: [960, 359], width: 330, hint: 1,
			tier: (i) => [960 + (i - 2) * 86, 925], buy: [960, 1016], slider: [1245, 1016], by: 1,
			inside: [555, 1016], back: [64, 64], collection: [1508, 42], close: [1869, 48], skip: [1822, 1021],
			card: [613, 386], again: [1396, 648], keep: [1232, 731], sell: [1532, 731], collected: [1486, 340],
			closeUpClose: [1822, 80], next: [1500, 510], inspectSell: [805, 1000], other: [960, 579],
			sellMine: [1799, 208], turbo: [1654, 42],
			menu: [1818, 42], choice: (i) => [1685, 190 + i * 66],
		}; // prettier-ignore
const KEY = 'pack-sample';
const CARDS = 5;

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
const config = normalizeGameConfigDoc({
	...bundle.config,
	family: 'pack',
	pack: {
		...bundle.config?.pack,
		demoWeights: Array.from({ length: 6 }, (_, i) => (i + 1 === Number(opt.reward) ? 10 : 0.01)),
	},
});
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
		mobile: opt.touch,
	});
	if (opt.touch) await page.page('Emulation.setTouchEmulationEnabled', { enabled: true });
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
	const TOUCH = {
		mousePressed: 'touchStart',
		mouseMoved: 'touchMove',
		mouseReleased: 'touchEnd',
	};
	const mouse = (type, x, y) =>
		opt.touch
			? page.page('Input.dispatchTouchEvent', {
					type: TOUCH[type],
					touchPoints: type === 'mouseReleased' ? [] : [{ x, y }],
				})
			: page.page('Input.dispatchMouseEvent', {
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

	// The shop's carousel: a drag turns it and buys nothing, a tap beside the middle brings that pack in,
	// and so does its name in the row below.
	const [packX, packY] = at.pack;
	await drag(at.pack, -at.beside * 0.5, { release: false });
	await shot('shop-turning');
	await mouse('mouseReleased', packX - at.beside * 0.5, packY);
	await step(60);
	await shot('shop-second');
	await tap(packX - at.beside * 0.8, packY);
	await step(60);
	await tap(...at.tier(2));
	await step(60);
	await shot('shop-third');
	verdict('turning the shop buys nothing', !(await onScreen(PACK_SCREENS.opening)));

	const spawned = (layer, id) => count(`${layer} + ${id}`);
	const [alone, gathered] = [PACK_LAYERS.card, PACK_LAYERS.gathered].map(
		(layer) => () => spawned(layer, PACK_COMPONENTS.card),
	);
	const fired = (trigger) => count(`▸ ${trigger}`);
	const sliceFrom = [at.tear[0] - at.width * 0.45, at.tear[1]];
	const slice = async (share, options) => drag(sliceFrom, at.width * share, options);

	await tap(...at.buy);
	verdict(
		'the button buys the pack in the middle and shows the opening',
		await until(() => onScreen(PACK_SCREENS.opening), 3),
	);
	await step(90);
	await shot('sealed');
	verdict('the pack waits for the player', (await alone()) === 0);

	// A slice along the tear line: let go too soon it closes, nearly all the way it tears.
	await slice(0.3, { release: false });
	await shot('slicing');
	await mouse('mouseReleased', sliceFrom[0] + at.width * 0.3, sliceFrom[1]);
	await step(40);
	verdict('a slice let go too soon opens nothing', (await count('openPack')) === 0);
	await slice(0.85, { release: false });
	await step(12);
	await shot('tearing');
	await mouse('mouseReleased', sliceFrom[0] + at.width * 0.85, sliceFrom[1]);
	await step(20);
	await shot('torn');
	await until(async () => (await fired('climb')) >= 1, 6);
	await step(6);
	await shot('climb');
	await until(async () => (await alone()) >= 1, 6);
	await step(8);
	await shot('emerge');
	for (let i = 1; i <= CARDS; i++) {
		if (!(await until(async () => (await fired('reveal')) >= i, 12))) break;
		await step(24);
		await shot(`turning-${i}`);
		await step(36);
		await shot(`card-${i}`);
	}
	verdict('the slice opens it, and its cards come out one at a time', (await alone()) === CARDS);
	const climbs = await fired('climb');
	verdict('the pack climbs once per rarity before each card', climbs > CARDS, climbs);
	const together = () => until(() => onScreen(PACK_SCREENS.result), 60);
	verdict('then they all come back together', (await together()) && (await gathered()) === CARDS);
	await step(60);
	await shot('result');

	await tap(...at.card);
	verdict(
		'a tap on a card looks at it closely',
		await until(() => onScreen(PACK_SCREENS.closeUp), 3),
	);
	await step(30);
	await shot('close-up');
	await tap(...at.next);
	await step(30);
	await shot('close-up-next');
	await tap(...at.closeUpClose);
	await step(20);
	verdict('and its cross puts it away', !(await onScreen(PACK_SCREENS.closeUp)));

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
	await tap(...at.collected);
	verdict(
		'a collected card can be looked at',
		await until(() => onScreen(PACK_SCREENS.inspect), 3),
	);
	await step(30);
	await shot('inspect');
	await tap(...at.inspectSell);
	await step(30);
	await shot('collection-one-sold');
	verdict(
		'and sold, which leaves the others',
		!(await onScreen(PACK_SCREENS.inspect)) &&
			(await onScreen(PACK_SCREENS.collection)) &&
			(await count('sellCollected')) === 1,
	);
	await tap(...at.sellMine);
	const soldAll = await until(() => onScreen(PACK_SCREENS.sold), 3);
	await step(40);
	await shot('collection-sold');
	verdict(
		'the collection sells all of it',
		soldAll && (await until(async () => !(await onScreen(PACK_SCREENS.sold)), 6)),
	);
	await step(30);
	await shot('collection-empty');
	await tap(...at.close);
	await step(20);
	verdict('the collection closes', !(await onScreen(PACK_SCREENS.collection)));

	await tap(...at.inside);
	verdict("What's inside opens", await until(() => onScreen(PACK_SCREENS.inside), 3));
	await step(60);
	await shot('inside');
	await tap(...at.back);
	await step(20);

	// Three packs at once: one slice, every card dealt face down, then turned over.
	const stop = (n) => [at.slider[0] + (n - 1) * 30 * at.by, at.slider[1]];
	/** How bright the light beside the shop's pack is. */
	const besidePack = async () => {
		const { width, height, data } = PNG.sync.read(await page.screenshot());
		let sum = 0;
		for (let y = at.pack[1] - 60; y < at.pack[1] + 60; y += 6)
			for (let x = at.pack[0] - at.width * 0.75; x < at.pack[0] - at.width * 0.55; x += 6) {
				const i = (Math.min(height - 1, Math.round(y)) * width + Math.max(0, Math.round(x))) * 4;
				sum += data[i] + data[i + 1] + data[i + 2];
			}
		return sum;
	};
	const lit = [await besidePack()];
	// Pressed and drawn in one go, as a browser hands a pointer over just before it draws.
	for (const n of [2, 3]) {
		const [clientX, clientY] = stop(n);
		const event = JSON.stringify({
			clientX,
			clientY,
			button: 0,
			buttons: 1,
			bubbles: true,
			pointerId: 1,
			isPrimary: true,
			pointerType: 'mouse',
		});
		await page.evaluate(`(() => {
			document.querySelector('canvas').dispatchEvent(new PointerEvent('pointerdown', ${event}));
			return window.__IE_DETERMINISM__.step(1, { draw: 'last' });
		})()`);
		lit.push(await besidePack());
		await page.evaluate(
			`void document.querySelector('canvas').dispatchEvent(new PointerEvent('pointerup', ${event}))`,
		);
		await step(6);
	}
	verdict(
		'the light behind the shop’s pack stays lit while the slider moves',
		lit[0] > 0 && Math.min(...lit) > lit[0] * 0.8,
		lit,
	);
	await step(30);
	await shot('three');
	const before = await gathered();
	await tap(...at.buy);
	await until(() => onScreen(PACK_SCREENS.opening), 3);
	await step(90);
	await shot('three-sealed');
	await slice(0.85);
	await until(async () => (await gathered()) >= before + 3 * CARDS, 12);
	await step(40);
	await shot('three-dealt');
	await until(async () => (await fired('turn')) >= CARDS, 12);
	await shot('three-turning');
	verdict(
		'three packs are opened together',
		(await together()) && (await gathered()) === before + 3 * CARDS && (await alone()) === CARDS,
	);
	await step(60);
	await shot('three-result');
	await tap(...at.sell);
	await until(() => onScreen(PACK_SCREENS.sold), 3);
	await step(40);
	await shot('sold');
	verdict('selling them brings the shop back', await until(() => onScreen(PACK_SCREENS.shop), 6));

	// The demo's menu: one pack, then several, each with a mystery pack. Then as many as there can be.
	await tap(...stop(1));
	for (const [name, choice, packs] of [
		['one-with-mystery', 3, 1],
		['several-with-mystery', 4, 3],
		['ten', 2, 10],
	]) {
		await tap(...at.menu);
		await until(() => onScreen(PACK_SCREENS.menu), 3);
		await step(30);
		if (packs === 1) await shot('menu');
		await tap(...at.choice(choice));
		await step(20);
		if (packs === 10) await tap(...stop(10));
		const [seen, all] = [await alone(), await gathered()];
		await tap(...at.buy);
		await until(() => onScreen(PACK_SCREENS.opening), 3);
		await step(90);
		await shot(`${name}-sealed`);
		await slice(0.6, { release: false });
		await shot(`${name}-slicing`);
		await mouse('mouseReleased', sliceFrom[0] + at.width * 0.6, sliceFrom[1]);
		await step(26);
		await shot(`${name}-tearing`);
		const shown = await together();
		await step(60);
		await shot(name);
		verdict(
			`the demo opens what its menu says: ${name}`,
			shown &&
				(await gathered()) - all === packs * CARDS &&
				(await alone()) - seen === (packs === 1 ? CARDS : 0),
			[(await alone()) - seen, (await gathered()) - all],
		);
		await tap(...at.keep);
		await until(
			async () => (await onScreen(PACK_SCREENS.shop)) && !(await onScreen(PACK_SCREENS.opening)),
			6,
		);
		await step(30);
		if (packs === 3) await shot('shop-with-won');
	}
	await tap(...stop(1));
	await step(20);

	// With turbo on there is nothing to slice: a pack, then ten, go straight to all their cards.
	await tap(...at.turbo);
	for (const packs of [1, 10]) {
		await tap(...stop(packs));
		const [seen, all] = [await alone(), await gathered()];
		await tap(...at.buy);
		const shown = await until(() => onScreen(PACK_SCREENS.result), 3);
		await step(30);
		await shot(`turbo-${packs}`);
		verdict(
			`turbo shows all the cards of ${packs} at once, within three seconds`,
			shown && (await alone()) === seen && (await gathered()) - all === packs * CARDS,
			[(await alone()) - seen, (await gathered()) - all],
		);
		await tap(...at.keep);
		await until(
			async () => (await onScreen(PACK_SCREENS.shop)) && !(await onScreen(PACK_SCREENS.opening)),
			6,
		);
		await step(30);
	}
	await tap(...at.turbo);
	await tap(...stop(1));
	await step(20);

	// Skipped as soon as its first card is out.
	const alreadySeen = await alone();
	await tap(...at.buy);
	await until(() => onScreen(PACK_SCREENS.opening), 3);
	await step(90);
	await slice(0.85);
	await until(async () => (await alone()) > alreadySeen, 12);
	await step(20);
	await tap(...at.skip);
	verdict(
		'Skip goes straight to all of them',
		(await together()) && (await alone()) === alreadySeen + 1,
		(await alone()) - alreadySeen,
	);
	await step(60);
	await shot('skipped');
	await tap(...at.again);
	verdict(
		'Rip another buys it again',
		await until(async () => !(await onScreen(PACK_SCREENS.result)), 3),
	);
	await step(90);
	await shot('again');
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
