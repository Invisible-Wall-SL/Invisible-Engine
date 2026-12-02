// Browser gate for frame to rig's kept touch-ups (docs/design/frame-to-rig.md): what 💾 Keep touch-ups
// keeps survives everything that lands after it, in the page and in R2. On the SHIPPED view.html in a
// real Chromium against a fake launcher API that stores a cut as R2 does (each object with its ETag,
// served `private, max-age=0, must-revalidate` like /api/editor/asset; a re-cut writes the folder it
// is sent, as atlas-tool does) and a fake tracker that takes a while. The page keeps every picture it
// loaded (as it may, until it is collected), so a picture read again through the page's image cache
// is the one from before. Checked:
//  - a kept cut reused while the clip tracks, brushed, kept: R2 holds the brush; the track landing
//    after leaves it; its frame clicked again in the strip opens it as kept, and so does the page
//    opened again;
//  - on a cut whose background was taken off, brushed and kept: a 🧽 Background change cuts nothing
//    again (it says ✂ Re-cut applies it); ✂ Re-cut asks first, saying the touch-ups are kept, and
//    cuts into a folder of its own, the kept cut's label map still the brushed one;
//  - a prop's ✓ untouched by a 🧽 change made while it is not kept;
//  - the cut a rig was made from, read after a frame was cut and brushed here, does not take its
//    place;
//  - brushed and not kept: the open frame clicked again in the strip, or another clip picked, asks
//    first, and answered No leaves the brush;
//  - each page mutant (the live re-cut minding only the brush's unkept strokes, a reopened cut read
//    through the page's image cache, a kept cut re-cut into its own folder, 💾 not marking the cut
//    as kept, ✂ Re-cut asking only for the brush's unkept strokes, a late ✂ Edit cut read taking the
//    open cut's place, the open frame or another clip dropping unkept touch-ups unasked) turns a
//    check red, in the same browser;
//  - the page threw nothing.
//   node tools/rigger-spike/frame-rig-keep-browser.mjs
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchChrome } from './chrome.mjs';
import { ESBUILD } from './esbuild.mjs';

const ROOT = new URL('../../', import.meta.url);
const APP = fileURLToPath(new URL('apps/launcher-api/', ROOT));
const STATIC = join(APP, 'static/');
const FIX = fileURLToPath(new URL('services/atlas-tool/fixtures/rig_from_frame/', ROOT));
const VIEW = join(STATIC, 'rigger/view.html');

/** Page mutants: each must turn a check red. A mutant is one or more [from, to] replacements. */
const PAGE_MUTANTS = [
	[
		"the live re-cut minding only the brush's unkept strokes (as it shipped)",
		[
			[
				'if (auto === true && f2rTouched()) return;',
				'if (auto === true && f2r.brushDirty) return;',
			],
			['if (f2rTouched()){ f2rNote("🧽 changed', 'if (f2r.brushDirty){ f2rNote("🧽 changed'],
		],
	],
	[
		"a reopened cut read through the page's image cache",
		[['f2rLoadFresh(c.urls.labels, true)', 'f2rLoadImage(c.urls.labels)']],
	],
	[
		'a cut with touch-ups kept re-cut into its own folder',
		[
			[
				'const into = f2r.cut && !f2r.cut.edited ? f2r.cut.job : undefined;',
				'const into = f2r.cut ? f2r.cut.job : undefined;',
			],
		],
	],
	['💾 not marking the cut as kept', [['edited: new Date().toISOString(), ', '']]],
	[
		"✂ Re-cut asking only for the brush's unkept strokes",
		[
			[
				'if (auto !== true && f2rTouched() && !confirm(',
				'if (auto !== true && f2r.brushDirty && !confirm(',
			],
		],
	],
	[
		"a late ✂ Edit cut read taking the open cut's place",
		[
			[
				'if (f2r.cut){ f2rNote("the cut this rig was made from is frame',
				'if (false){ f2rNote("the cut this rig was made from is frame',
			],
		],
	],
	[
		'the open frame clicked again dropping unkept touch-ups unasked (as it shipped)',
		[
			[
				'if (f2rDirty() && !confirm(i === f2r.sel ? ',
				'if (i !== f2r.sel && f2rDirty() && !confirm(i === f2r.sel ? ',
			],
		],
	],
	[
		'another clip dropping unkept touch-ups unasked (as it shipped)',
		[
			[
				'if ((f2rDirty() || f2r.moved || f2rByHand()) && !confirm("Another clip',
				'if (false && !confirm("Another clip',
			],
		],
	],
];
const shipped = readFileSync(VIEW, 'utf8');
const pages = [shipped];
const unplanted = [];
for (const [what, swaps] of PAGE_MUTANTS) {
	let src = shipped;
	for (const [from, to] of swaps) {
		if (!src.includes(from)) unplanted.push(what);
		src = src.replace(from, to);
	}
	pages.push(src);
}

const esbuild = await import(ESBUILD);
const out = join(mkdtempSync(join(tmpdir(), 'frame-rig-keep-')), 'server.mjs');
await esbuild.build({
	stdin: {
		contents: "export * from './rigTemplates.ts';",
		resolveDir: join(APP, 'src/lib/server'),
		loader: 'ts',
	},
	bundle: true,
	format: 'esm',
	platform: 'node',
	outfile: out,
	nodePaths: [join(APP, 'node_modules')],
	logLevel: 'error',
	plugins: [
		{
			name: 'env',
			setup(b) {
				b.onResolve({ filter: /^\$env\/dynamic\/private$/ }, () => ({
					path: 'env',
					namespace: 's',
				}));
				b.onLoad({ filter: /.*/, namespace: 's' }, () => ({
					contents: 'export const env = {};',
					loader: 'js',
				}));
			},
		},
	],
});
const S = await import(pathToFileURL(out).href);

const read = (p) => JSON.parse(readFileSync(join(FIX, p), 'utf8'));
const CUT = read('parts/cut.json');
const TRACK = read('track.json');
const CLIP = {
	id: 'nelly',
	name: 'NellyRigtest',
	assetKey: 'c/p/manifests/atlas_manifest_Nelly.json',
	frames: ['f0', 'f1'],
};
const KEPT = 1;
/** How long a cut, a save and the clip's track take here. */
const SLOW = 300;
const TRACK_MS = 1500;
/** The 🧽 settings a cut whose background was taken off keeps (rig_frame_matte.settings_of). */
const MATTE = {
	by: 'cpu',
	key: [2, 5],
	settings: {
		remover: 'key',
		tolerance: 1,
		threshold: 0,
		refine: true,
		grow: 0,
		feather: 0,
		add: [],
		remove: [],
	},
	clicks: [],
};

const MIME = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript',
	'.mjs': 'text/javascript',
	'.css': 'text/css',
	'.png': 'image/png',
	'.json': 'application/json',
	'.svg': 'image/svg+xml',
};

/** The fake R2: key → { body, type, etag }; `matted`: whether the cuts took a background off. */
const store = new Map();
let etagN = 0;
let matted = false;
const seen = { cuts: [], edits: [] };
const put = (key, body, type) => {
	const etag = `"e${++etagN}"`;
	store.set(key, { body: Buffer.isBuffer(body) ? body : Buffer.from(body), type, etag });
	return etag;
};
const rootOf = (job) => `c/p/rig-from-frame/${job}`;
function writeCut(job, frame, track) {
	const root = rootOf(job);
	put(`${root}/frame.png`, readFileSync(join(FIX, 'frame.png')), 'image/png');
	if (matted) put(`${root}/source.png`, readFileSync(join(FIX, 'frame.png')), 'image/png');
	put(`${root}/labels.png`, readFileSync(join(FIX, 'parts/labels.png')), 'image/png');
	put(`${root}/track.json`, JSON.stringify(track), 'application/json');
	const cut = { ...CUT, job, clip: { id: CLIP.id, frame }, ...(matted ? { matte: MATTE } : {}) };
	put(`${root}/cut.json`, JSON.stringify(cut), 'application/json');
}
/** A cut as the launcher answers it: cut.json, its ETag and the URLs the page draws it from. */
function answerOf(job) {
	const root = rootOf(job);
	const c = store.get(`${root}/cut.json`);
	const cut = JSON.parse(c.body.toString());
	const v = Date.now().toString(36);
	const u = (n) => `/api/editor/asset?key=${encodeURIComponent(`${root}/${n}`)}&v=${v}`;
	return {
		...cut,
		root,
		clipId: CLIP.id,
		frame: cut.clip.frame,
		etag: c.etag,
		saved: Date.now(),
		urls: {
			frame: u('frame.png'),
			labels: u('labels.png'),
			overlay: u('overlay.png'),
			track: u('track.json'),
			source: u('source.png'),
		},
	};
}
function reset(m) {
	store.clear();
	matted = m;
	seen.cuts.length = 0;
	seen.edits.length = 0;
	writeCut(CUT.job, KEPT, TRACK);
}

const readBody = (req) =>
	new Promise((r) => {
		const parts = [];
		req.on('data', (c) => parts.push(c));
		req.on('end', () => r(JSON.parse(Buffer.concat(parts).toString() || '{}')));
	});
const slow = () => new Promise((r) => setTimeout(r, SLOW));
let jobN = 0;
const server = createServer(async (req, res) => {
	const url = new URL(req.url, 'http://x');
	const p = url.pathname;
	const send = (code, type, body, headers = {}) => {
		res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...headers });
		res.end(body);
	};
	const json = (v, code = 200) => send(code, MIME['.json'], JSON.stringify(v));
	try {
		if (p === '/') {
			// `keep`: the page opened again on the same R2.
			if (!url.searchParams.has('keep')) reset(url.searchParams.get('matted') === '1');
			return send(200, MIME['.html'], pages[Number(url.searchParams.get('m') || 0)]);
		}
		if (p === '/api/editor/asset') {
			const o = store.get(url.searchParams.get('key'));
			if (!o) return send(404, 'text/plain', 'gone');
			const h = { 'cache-control': 'private, max-age=0, must-revalidate', etag: o.etag };
			if (req.headers['if-none-match'] === o.etag) {
				res.writeHead(304, h);
				return res.end();
			}
			return send(200, o.type, o.body, h);
		}
		if (p === '/api/rigger/templates') return json({ templates: S.rigTemplateList() });
		if (p === '/api/editor/flipbooks') return json({ clips: [CLIP] });
		if (p === '/api/rigger/from-frame' && req.method === 'POST') {
			const body = await readBody(req);
			await slow();
			const job = body.job ?? `f2r-new-${String(++jobN).padStart(4, '0')}`;
			seen.cuts.push({ sent: body.job ?? null, job, frame: body.frame });
			writeCut(job, body.frame, body.track);
			return json(answerOf(job));
		}
		if (p === '/api/rigger/from-frame' && req.method === 'GET') {
			const one = url.searchParams.get('job');
			if (one) return json({ cut: store.has(`${rootOf(one)}/cut.json`) ? answerOf(one) : null });
			const jobs = [...store.keys()]
				.filter((k) => k.endsWith('/cut.json'))
				.map((k) => k.split('/')[3]);
			return json({ cuts: jobs.map(answerOf) });
		}
		if (p === '/api/rigger/from-frame/edits') {
			const body = await readBody(req);
			await slow();
			const root = rootOf(body.job);
			const c = store.get(`${root}/cut.json`);
			if (!c) return json({ error: 'That cut is gone.' }, 404);
			if (body.etag !== c.etag)
				return json(
					{ error: 'The cut changed since it was opened (re-cut or saved elsewhere).' },
					409,
				);
			const cut = JSON.parse(c.body.toString());
			if (body.names) cut.names = body.names;
			if (Array.isArray(body.props))
				cut.props = cut.props.map((q) => ({
					...q,
					...(body.props.find((x) => x.name === q.name) ?? {}),
				}));
			if (typeof body.labels === 'string')
				put(`${root}/labels.png`, Buffer.from(body.labels.split(',')[1], 'base64'), 'image/png');
			cut.edited = new Date().toISOString();
			const etag = put(`${root}/cut.json`, JSON.stringify(cut), 'application/json');
			seen.edits.push({ job: body.job, labels: typeof body.labels === 'string' });
			return json({
				ok: true,
				etag,
				names: cut.names,
				parts: cut.parts,
				props: cut.props,
				sources: body.sources ?? {},
			});
		}
		if (p === '/api/rigger/from-frame/fill') return json({ fills: [], current: {} });
		if (p === '/api/rigger/save' && req.method === 'GET')
			return json({ ok: true, projectKey: 'p', etag: null });
		if (p === '/api/rigger/text' && req.method === 'GET') return send(404, 'text/plain', 'none');
		if (p === '/rig-viewer/skeletons')
			return json({ client: 'c', project: 'p', root: 'c/p/spines', skeletons: [] });
		if (p === '/__seen') return json(seen);
		if (p.startsWith('/api/'))
			return json({ effects: [], atlases: [], rigs: [], animations: [], clips: [], backups: [] });
		const file = join(STATIC, p.replace(/^\//, ''));
		if (file.startsWith(STATIC) && existsSync(file))
			return send(200, MIME[extname(file)] ?? 'application/octet-stream', readFileSync(file));
		return send(404, 'text/plain', 'not found');
	} catch (e) {
		send(500, 'text/plain', String(e && e.stack));
	}
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;

const browser = await launchChrome({
	name: 'frame-rig-keep',
	url: 'about:blank',
	args: ['--window-size=1600,1000'],
});
const { evaluate, waitFor, send, pageLog } = browser;

/** A label map's fingerprint: a rolling hash and how many pixels each label has. */
const PRINT = `((L) => { let h = 0; const n = {}; for (let i = 0; i < L.length; i++){ h = (h * 31 + L[i]) | 0; n[L[i]] = (n[L[i]] || 0) + 1; } return { h, n }; })`;
const MEMORY = `${PRINT}(f2r.labels)`;
/** What R2 holds for a job's label map (the open cut's by default), read past every cache. */
const STORED = (job = 'f2r.cut.job') => `(async () => {
	const r = await fetch("/api/editor/asset?key=" + encodeURIComponent("c/p/rig-from-frame/" + ${job} + "/labels.png"), { cache: "no-store" });
	const im = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none" });
	return ${PRINT}(f2rLabelsOf(im));
})()`;
/** A brush stroke over the head, painted onto the torso, through the stage's own mouse handlers. */
const STROKE = `(() => {
	document.getElementById("f2rBrush").checked = true;
	const cut = f2r.cut, to = cut.names.indexOf("torso"), head = cut.names.indexOf("head"), [w] = cut.size;
	document.getElementById("f2rPaint").value = String(to);
	let sx = 0, sy = 0, n = 0;
	f2r.labels.forEach((v, i) => { if (v === head){ sx += i % w; sy += (i / w) | 0; n++; } });
	const cv = document.getElementById("f2rStage"), r = cv.getBoundingClientRect(), b = f2rBox();
	const at = (x, y) => ({ clientX: r.left + (b.x + x * b.k) * r.width / cv.width, clientY: r.top + (b.y + y * b.k) * r.height / cv.height, bubbles: true });
	const cx = sx / n, cy = sy / n;
	cv.dispatchEvent(new MouseEvent("mousedown", at(cx - 20, cy)));
	for (let k = 0; k <= 20; k++) window.dispatchEvent(new MouseEvent("mousemove", at(cx - 20 + k * 2, cy + (k % 5))));
	window.dispatchEvent(new MouseEvent("mouseup", at(cx + 20, cy)));
	document.getElementById("f2rBrush").checked = false;
	return ${MEMORY};
})()`;
const KEEP = 'document.getElementById("f2rSave").click(), true';
const KEPT_NOW =
	'!f2r.busy && !f2rDirty() && !document.getElementById("f2rSave").classList.contains("waiting")';
const MOVE_KNOB = `(() => { const el = document.getElementById("f2rTol"); el.value = String(Number(el.value) === 0.8 ? 0.9 : 0.8); el.dispatchEvent(new Event("change")); return true; })()`;
const SEEN = 'fetch("/__seen").then((r) => r.json())';
const settle = (ms) => new Promise((r) => setTimeout(r, ms));

/** The page `m` opened (`query`: matted, keep), its new-rig dialog on the clip, the tracker slow. */
async function openDialog(m, query = '') {
	await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?m=${m}${query}` });
	await waitFor(
		'typeof rawDoc !== "undefined" && document.getElementById("newRigBtn") && typeof f2rWait === "function"',
		30000,
	);
	await evaluate(`(() => {
		window.__confirms = [];
		window.confirm = (x) => (window.__confirms.push(String(x)), true);
		window.alert = () => {};
		showAlert = () => {};
		// The page keeps every picture it loads, as it may until they are collected.
		window.__held = [];
		const load = f2rLoadImage;
		f2rLoadImage = (u) => load(u).then((im) => (window.__held.push(im), im));
		const TRACK = ${JSON.stringify(TRACK)};
		ensureRiggerMotion = async () => {
			window.RiggerMotion = {
				clipFrames: async () => ({ count: 2, width: 512, height: 512, close(){}, draw(){ const c = document.createElement("canvas"); c.width = c.height = 512; return c; } }),
				track: () => new Promise((r) => setTimeout(() => r({ width: 512, height: 512, frames: [TRACK, TRACK] }), ${TRACK_MS})),
				scoreFrames: () => ({ best: ${KEPT}, rows: [{ score: 0.8, reasons: [] }, { score: 0.9, reasons: [] }] }),
			};
			return true;
		};
		document.getElementById("newRigBtn").click();
		return true;
	})()`);
	await waitFor(
		'!!document.querySelector(\'#newRigApply option[value="template:half-body"]\')',
		15000,
	);
	await evaluate(`(() => {
		document.getElementById("newRigApply").value = "template:half-body";
		document.getElementById("newRigFromFrame").click();
		return true;
	})()`);
	await waitFor(
		'document.getElementById("f2rModal").classList.contains("open") && !!document.querySelector(\'#f2rClip option[value="nelly"]\')',
		15000,
	);
	await evaluate(
		'(() => { const s = document.getElementById("f2rClip"); s.value = "nelly"; s.dispatchEvent(new Event("change")); return true; })()',
	);
}
/** ↺ Reuse: the kept cut opened. */
async function reuse() {
	await waitFor('document.getElementById("f2rReuse").style.display !== "none" && !f2r.busy', 15000);
	await evaluate('document.getElementById("f2rReuse").click(), true');
	await waitFor('!!f2r.cut && !f2r.busy', 15000);
}

/** The whole run on page `m` (0 the shipped one): each check's name and whether it held. */
async function scenario(m) {
	const checks = [];
	const ok = (name, cond, detail) => {
		checks.push({ name, ok: !!cond, detail });
		if (process.env.DEBUG)
			console.log(`    [${m}] ${cond ? 'ok' : 'NO'} ${name}${cond ? '' : ` — ${detail}`}`);
	};
	const q = JSON.stringify;
	const same = (a, b) => !!a && !!b && a.h === b.h;

	// 1. Reused while the clip tracks, brushed, kept; the track lands after; opened again.
	await openDialog(m);
	await reuse();
	const tracking = await evaluate('!!f2r.tracking');
	const before = await evaluate(MEMORY);
	const brushed = await evaluate(STROKE);
	await evaluate(KEEP);
	await waitFor(KEPT_NOW, 15000);
	const stored = await evaluate(STORED());
	ok(
		'a kept cut reused while the clip tracks, brushed and kept: R2 holds the brush',
		tracking && !same(before, brushed) && same(stored, brushed),
		q({ tracking, before: before.h, brushed: brushed.h, stored: stored.h }),
	);
	await waitFor('!!f2r.scores && !f2r.tracking', 15000);
	await settle(SLOW);
	const landed = await evaluate(MEMORY);
	ok('…the track landing after leaves the brush in the page', same(landed, brushed), q(landed.h));
	await evaluate('document.querySelectorAll("#f2rStrip .f2rThumb")[f2r.sel].click(), true');
	await settle(50);
	await waitFor('!!f2r.cut && !f2r.busy', 15000);
	const reopened = await evaluate(MEMORY);
	ok(
		'…its frame clicked again in the strip opens it as kept',
		same(reopened, brushed),
		q({ reopened: reopened.h, before: before.h, brushed: brushed.h }),
	);
	await openDialog(m, '&keep=1');
	await reuse();
	const again = await evaluate(MEMORY);
	ok('…and so does the page opened again (↺ Reuse)', same(again, brushed), q(again.h));

	// 2. A cut whose background was taken off, brushed and kept, then a 🧽 setting changed.
	await openDialog(m, '&matted=1');
	await reuse();
	const mBrushed = await evaluate(STROKE);
	await evaluate(KEEP);
	await waitFor(KEPT_NOW, 15000);
	// The track's own note first, so the note read after is the 🧽 change's.
	await waitFor('!!f2r.scores && !f2r.tracking', 15000);
	await evaluate(MOVE_KNOB);
	await settle(600 + SLOW * 3);
	await waitFor('!f2r.busy', 15000);
	const knob = await evaluate(
		`(async () => ({ memory: ${MEMORY}, stored: await ${STORED()}, seen: await ${SEEN}, note: document.getElementById("f2rNote").textContent }))()`,
	);
	ok(
		'on a matted cut brushed and kept, a 🧽 change cuts nothing again; the note says ✂ Re-cut applies it',
		knob.seen.cuts.length === 0 &&
			same(knob.memory, mBrushed) &&
			same(knob.stored, mBrushed) &&
			/Re-cut applies it/.test(knob.note),
		q({
			cuts: knob.seen.cuts,
			memory: knob.memory.h,
			stored: knob.stored.h,
			brushed: mBrushed.h,
			note: knob.note,
		}),
	);
	const kept = await evaluate('f2r.cut.job');
	await evaluate('window.__confirms.length = 0, document.getElementById("f2rCut").click(), true');
	await settle(50);
	await waitFor('!f2r.busy', 15000);
	const recut = await evaluate(
		`(async () => ({ confirms: window.__confirms.slice(), seen: await ${SEEN}, job: f2r.cut.job, kept: await ${STORED(q(kept))} }))()`,
	);
	ok(
		'…✂ Re-cut asks first, saying the touch-ups are kept, and cuts into a folder of its own: the kept cut is still the brushed one',
		recut.confirms.some((c) => /kept/.test(c)) &&
			recut.seen.cuts.length === 1 &&
			recut.seen.cuts[0].sent === null &&
			recut.job !== kept &&
			same(recut.kept, mBrushed),
		q({
			confirms: recut.confirms,
			cuts: recut.seen.cuts,
			job: recut.job,
			kept: recut.kept.h,
			brushed: mBrushed.h,
		}),
	);

	// 3. A prop's ✓ untouched (not kept), then a 🧽 change.
	await openDialog(m, '&matted=1');
	await reuse();
	await evaluate(
		`(() => { const t = document.querySelector('#f2rProps .f2rRow[data-prop="prop_chain"] input[type="checkbox"]'); t.checked = false; t.dispatchEvent(new Event("change")); return true; })()`,
	);
	await evaluate(MOVE_KNOB);
	await settle(600 + SLOW * 3);
	await waitFor('!f2r.busy', 15000);
	const prop = await evaluate(
		`(async () => ({ seen: await ${SEEN}, take: f2r.cut.props.find((p) => p.name === "prop_chain").take, dirty: f2r.propsDirty }))()`,
	);
	ok(
		"a prop's ✓ untouched and not kept: a 🧽 change cuts nothing again and the ✗ stays",
		prop.seen.cuts.length === 0 && prop.take === false && prop.dirty,
		q(prop),
	);

	// 4. A frame cut and brushed here; then the cut a rig was made from is read (✂ Edit cut, late).
	await openDialog(m);
	await waitFor('!!f2r.scores && !f2r.tracking && f2r.sel >= 0 && !f2r.busy', 15000);
	await evaluate('document.getElementById("f2rCut").click(), true');
	await settle(50);
	await waitFor('!!f2r.cut && !f2r.busy', 15000);
	const mine = await evaluate('f2r.cut.job');
	const eBrushed = await evaluate(STROKE);
	const late = await evaluate(`(async () => {
		f2r.edit = { dir: "", stem: "rig", job: ${q(CUT.job)}, sources: {} };
		try { await f2rLoadEditCuts(f2r.clip, f2r.gen); } finally { f2r.edit = null; }
		return { job: f2r.cut && f2r.cut.job, memory: f2r.labels && ${MEMORY}, dirty: f2r.brushDirty };
	})()`);
	ok(
		'the cut a rig was made from, read after a frame was cut and brushed here, does not take its place',
		late.job === mine && same(late.memory, eBrushed) && late.dirty,
		q({ late: { ...late, memory: late.memory && late.memory.h }, mine, brushed: eBrushed.h }),
	);

	// 5. Still brushed and not kept: the open frame clicked again, then another clip; No each time.
	const asked = await evaluate(`(async () => {
		window.__confirms = [];
		window.confirm = (x) => (window.__confirms.push(String(x)), false);
		document.querySelectorAll("#f2rStrip .f2rThumb")[f2r.sel].click();
		await new Promise((r) => setTimeout(r, ${SLOW * 2}));
		const frame = { asked: window.__confirms.length, job: f2r.cut && f2r.cut.job, memory: f2r.labels && ${MEMORY} };
		const s = document.getElementById("f2rClip"); s.value = ""; s.dispatchEvent(new Event("change"));
		await new Promise((r) => setTimeout(r, ${SLOW}));
		const clip = { asked: window.__confirms.length - frame.asked, value: s.value, job: f2r.cut && f2r.cut.job, memory: f2r.labels && ${MEMORY} };
		window.confirm = (x) => (window.__confirms.push(String(x)), true);
		return { frame, clip };
	})()`);
	ok(
		'brushed, not kept: the open frame clicked again in the strip asks first, and No leaves the brush',
		asked.frame.asked === 1 && asked.frame.job === mine && same(asked.frame.memory, eBrushed),
		q({ ...asked.frame, memory: asked.frame.memory && asked.frame.memory.h }),
	);
	ok(
		'…and so does another clip picked: asked first, No keeps the clip and the brush',
		asked.clip.asked === 1 &&
			asked.clip.value === CLIP.id &&
			asked.clip.job === mine &&
			same(asked.clip.memory, eBrushed),
		q({ ...asked.clip, memory: asked.clip.memory && asked.clip.memory.h }),
	);
	return checks;
}

let fail = 0;
try {
	for (const what of unplanted) {
		console.log(`  ✗ mutant not planted: ${what}`);
		fail++;
	}
	const before = pageLog.length;
	const main = await scenario(0);
	for (const c of main) {
		if (!c.ok) fail++;
		console.log(`  ${c.ok ? '✓' : '✗'} ${c.name}${c.ok ? '' : ` — ${c.detail}`}`);
	}
	const thrown = pageLog.slice(before).filter((l) => l.startsWith('[uncaught]'));
	if (thrown.length) fail++;
	console.log(
		`  ${thrown.length ? '✗' : '✓'} the page threw nothing${thrown.length ? ` — ${thrown.slice(0, 3).join(' | ')}` : ''}`,
	);
	for (let i = 0; i < PAGE_MUTANTS.length; i++) {
		if (unplanted.includes(PAGE_MUTANTS[i][0])) continue;
		let red;
		try {
			red = (await scenario(i + 1)).some((c) => !c.ok);
		} catch {
			red = true;
		}
		if (!red) fail++;
		console.log(`  ${red ? '✓' : '✗'} mutant: ${PAGE_MUTANTS[i][0]} turns a check red`);
	}
} catch (e) {
	fail++;
	console.log(`  ✗ ${e && e.stack ? e.stack : e}`);
} finally {
	await browser.close();
	server.close();
}
console.log(`\n${fail === 0 ? '✅ PASS' : `✗ FAIL (${fail})`}`);
process.exit(fail === 0 ? 0 : 1);
