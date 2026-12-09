// Browser gate for frame to rig's 🎨 fills against the cut as it stands (docs/design/frame-to-rig.md
// §12 F3), from the owner's NellyRigtest report (2026-12-03, frame 80, the right thigh and shin taken
// from frame 46): "the cut part does not seem to take into consideration my touch ups … I painted out
// the trousers, but I can still see it". The SHIPPED view.html in a real Chromium against a fake
// launcher API whose clip has two kept cuts of Full body with face made from atlas-tool's squatting
// fixture (frame 80, legs from 46). `/api/rigger/from-frame/fill/check` and the sheet's parts are the
// SHIPPED atlas-tool code (`frame-rig-parts.py`: `rig_frame_fill.check`, `rig_frame_parts.build` and
// `take_redraws`) run on the fake R2, placed by the shipped fit (`framePartsRequest`). Checked:
//  - the redraw section shows each part's CPU fill as the kept cut stands (the check's picture, not the
//    redraw's own): a redraw made on this cut fits, one made by an earlier redraw is marked "older", one
//    from an earlier cut with nothing to compare "earlier cut", each dimmed, with ↻ for them;
//  - a touch-up on the right foot (its hem painted onto the shin) kept with 💾: the parts are made again
//    for the kept cut, from its kept label map; the foot's picture is the new one, making more than
//    before; its redraw no longer fits (⚠ earlier cut, GPU off), the torso's still does;
//  - 🦴 Create rig sends the kept cut and never a redraw that does not fit (the foot's), an older or
//    unchecked one only as the author picked it; the parts job makes the foot from the kept map: the
//    very canvas the section shows; the rig's report says the foot's redraw was out of date;
//  - ↻ N redraws the parts out of date for the kept cut; the page threw nothing;
//  - each page mutant turns a check red.
//   node tools/rigger-spike/frame-rig-stale-browser.mjs [--png <dir>] [--no-mutants]
//   F2R_PYTHON: a Python with atlas-tool's requirements (default `py` on Windows, else `python3`).
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchChrome } from './chrome.mjs';
import { ESBUILD } from './esbuild.mjs';

const ROOT = new URL('../../', import.meta.url);
const APP = fileURLToPath(new URL('apps/launcher-api/', ROOT));
const STATIC = join(APP, 'static/');
const LIB = join(APP, 'src/lib');
const VIEW = join(STATIC, 'rigger/view.html');
const FIX = fileURLToPath(new URL('services/atlas-tool/fixtures/rig_from_frame_squat/', ROOT));
const BRIDGE = fileURLToPath(new URL('./frame-rig-parts.py', import.meta.url));
const PYTHON = (process.env.F2R_PYTHON || (process.platform === 'win32' ? 'py' : 'python3')).split(
	' ',
);
const PNG = process.argv.includes('--png') ? process.argv[process.argv.indexOf('--png') + 1] : null;
const sharp = createRequire(join(APP, 'package.json'))('sharp');
const q = JSON.stringify;

/** Page mutants: [what, [[from, to], …]]; each must turn a check red. */
const MUTANTS = [
	[
		'a redraw taken whether or not it fits the part as the cut stands',
		[
			[
				'return fit === "fresh" || (fit !== "cut" && f2rFill.chosen.has(part)) ? fill : null;',
				'return fill;',
			],
		],
	],
	[
		"each part's CPU fill shown as the redraw made it (the earlier cut's)",
		[
			[
				'before.src = np && np.cpu ? np.cpu : l ? l.urls.before : "";',
				'before.src = l ? l.urls.before : np.cpu;',
			],
		],
	],
	[
		'the parts not made again once the cut is kept',
		[['return cut ? cut.job + "|" + cut.etag + "|"', 'return cut ? cut.job + "|"']],
	],
	['an out-of-date redraw not marked', [['    else if (off.length){', '    else if (false){']]],
	['no ↻ for the parts out of date', [['  if (outOfDate.gpu.length){', '  if (false){']]],
	[
		'a redraw by an earlier redraw shown as current',
		[['return now && (d.redraw || 0) < now.redraw ? "older" : "fresh";', 'return "fresh";']],
	],
	[
		"a redraw on an earlier cut told by the cut's ETag alone",
		[
			[
				'const same = p && rec.canvas ? rec.canvas === p.canvas : d.cutEtag',
				'const same = d.cutEtag !== f2r.cut.etag ? false : p && rec.canvas ? rec.canvas === p.canvas : d.cutEtag',
			],
		],
	],
	[
		'a pick dropped as out of date left out of the report',
		[['    (late.length ? "Kept on the CPU fill, their redraw out of date', '    (false ? "']],
	],
];

// ---- the fixture's cuts: frame 80 (the right leg from 46) and 46 ------------------------------------
const NAMES = JSON.parse(readFileSync(join(FIX, 'drawn.json'), 'utf8')).names;
/** The cut's parts front to back, as a cut lists them. */
const ORDER = [
	'hand_r',
	'lower_arm_r',
	'upper_arm_r',
	'hand_l',
	'lower_arm_l',
	'upper_arm_l',
	'head',
	'neck',
	'foot_r',
	'shin_r',
	'thigh_r',
	'foot_l',
	'shin_l',
	'thigh_l',
	'torso',
	'pelvis',
];
const TRACK = JSON.parse(readFileSync(join(FIX, 'track.json'), 'utf8'));
const drawn = await sharp(join(FIX, 'drawn.png'))
	.extractChannel(0)
	.raw()
	.toBuffer({ resolveWithObject: true });
const [W, H] = [drawn.info.width, drawn.info.height];
const LABELS = Uint8Array.from(drawn.data, (v) => (v === 255 ? 255 : ORDER.indexOf(NAMES[v])));
const FRAME = await sharp(join(FIX, 'frame.png')).ensureAlpha().png().toBuffer();
const LABELS_PNG = await sharp(Buffer.from(LABELS), { raw: { width: W, height: H, channels: 1 } })
	.png()
	.toBuffer();
const DOT = await sharp({ create: { width: 4, height: 4, channels: 4, background: '#606060' } })
	.png()
	.toBuffer();
const job = (f) => `f2r-squat-${String(f).padStart(4, '0')}`;
const [J80, J46] = [job(80), job(46)];
const rootOf = (j) => `c/p/rig-from-frame/${j}`;
const pxOf = (labels) =>
	ORDER.map((name, k) => ({ name, px: labels.reduce((s, v) => s + (v === k ? 1 : 0), 0) }));
const cutDoc = (j, frame, sources) => ({
	version: 1,
	job: j,
	template: 'full-body-face',
	size: [W, H],
	names: ORDER,
	background: 255,
	neck: true,
	parts: pxOf(LABELS),
	props: [],
	clip: { id: 'squat', frame },
	...(sources ? { sources } : {}),
});
const SOURCES = { thigh_r: J46, shin_r: J46 };
const CLIP = {
	id: 'squat',
	name: 'NellyRigtest',
	assetKey: 'c/p/manifests/atlas_manifest_Squat.json',
	frames: Array.from({ length: 96 }, (_, i) => `f${i}`),
};

// ---- the launcher's placement of the cut's parts (planCutParts), from the shipped fit -----------------
const esbuild = await import(ESBUILD);
const out = join(mkdtempSync(join(tmpdir(), 'frame-rig-stale-')), 'server.mjs');
const at = (f) => JSON.stringify(join(LIB, f).replace(/\\/g, '/'));
await esbuild.build({
	stdin: {
		contents: [
			`export * from ${at('server/rigTemplates.ts')};`,
			`export { framePartsRequest } from ${at('server/rigFrameFit.ts')};`,
			`export { drawnInto } from ${at('server/rigTemplateModules.ts')};`,
		].join('\n'),
		resolveDir: LIB,
		loader: 'ts',
		sourcefile: 'stale-entry.ts',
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
const placed = S.framePartsRequest(
	S.FULL_BODY_FACE,
	cutDoc(J80, 80, SOURCES),
	TRACK,
	{},
	{
		thigh_r: { job: J46, cut: cutDoc(J46, 46), track: TRACK },
		shin_r: { job: J46, cut: cutDoc(J46, 46), track: TRACK },
	},
	S.drawnInto(S.FULL_BODY_FACE, S.FULL_BODY_FACE),
);
if (!placed.ok) throw new Error(`the fit refused the fixture: ${placed.problem}`);
const { scale, origin, parts: placedParts, order, merge } = placed.value;
const PLACE = {
	job: J80,
	scale,
	origin,
	parts: placedParts,
	order,
	...(merge && Object.keys(merge).length ? { merge } : {}),
};

// ---- the fake R2 and atlas-tool ---------------------------------------------------------------------
/** key → { body, type, etag }. */
const store = new Map();
let etagN = 0;
const put = (key, body, type) => {
	const etag = `"k${etagN++}"`;
	store.set(key, { body: Buffer.isBuffer(body) ? body : Buffer.from(body), type, etag });
	return etag;
};
const seen = { checks: [], edits: [], fills: [], sheets: [] };
function reset() {
	store.clear();
	etagN = 0;
	for (const k of Object.keys(seen)) seen[k].length = 0;
	for (const [j, frame, sources] of [
		[J46, 46, null],
		[J80, 80, SOURCES],
	]) {
		const root = rootOf(j);
		put(`${root}/frame.png`, FRAME, 'image/png');
		put(`${root}/labels.png`, LABELS_PNG, 'image/png');
		put(`${root}/labels.cut.png`, LABELS_PNG, 'image/png');
		put(`${root}/track.json`, JSON.stringify(TRACK), 'application/json');
		put(`${root}/cut.json`, JSON.stringify(cutDoc(j, frame, sources)), 'application/json');
	}
}
reset();
/** The shipped atlas-tool on the fake R2 (`frame-rig-parts.py`). */
function atlas(mode, payload) {
	const objects = {};
	for (const [k, o] of store)
		if (k.startsWith('c/p/rig-from-frame/')) objects[k] = o.body.toString('base64');
	return new Promise((resolve, reject) => {
		const p = spawn(PYTHON[0], [...PYTHON.slice(1), BRIDGE], {
			env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
		});
		const outs = [];
		const errs = [];
		p.stdout.on('data', (c) => outs.push(c));
		p.stderr.on('data', (c) => errs.push(c));
		p.on('error', reject);
		p.on('close', (code) =>
			code === 0
				? resolve(JSON.parse(Buffer.concat(outs).toString()))
				: reject(
						new Error(
							`atlas-tool (${PYTHON.join(' ')}) failed: ${Buffer.concat(errs).toString().slice(-1500)}`,
						),
					),
		);
		p.stdin.end(JSON.stringify({ mode, prefix: 'c/p', payload, objects }));
	});
}
const asset = (key) => `/api/editor/asset?key=${encodeURIComponent(key)}`;
const record = (j) => {
	const c = store.get(`${rootOf(j)}/cut.json`);
	const cut = JSON.parse(c.body.toString());
	const u = (n) => `${asset(`${rootOf(j)}/${n}`)}&v=${c.etag.replace(/"/g, '')}`;
	return {
		...cut,
		root: rootOf(j),
		clipId: CLIP.id,
		frame: cut.clip.frame,
		etag: c.etag,
		saved: j === J80 ? Date.parse('2026-12-03T10:00:00Z') : Date.parse('2026-12-03T09:00:00Z'),
		urls: {
			frame: u('frame.png'),
			labels: u('labels.png'),
			overlay: u('frame.png'),
			track: u('track.json'),
		},
	};
};

// The cut's redraws: on the cut as kept (the foot and the torso), by an earlier redraw on it (the upper
// arm), and from an earlier cut, made before redraws recorded their canvas (the head).
const FIRST = await atlas('check', { ...PLACE, cutEtag: record(J80).etag });
/** The parts job on the cut as first kept: what the foot keeps and makes before the touch-up. */
const FIRST_PARTS = await atlas('parts', { ...PLACE, gpu: {} });
const E0 = record(J80).etag;
const fillDoc = (fill, { redraw, cutEtag, parts }) => ({
	fill,
	job: J80,
	status: 'done',
	cutEtag,
	quality: 'standard',
	redraw,
	made: '2026-12-03T09:30:00Z',
	parts: Object.fromEntries(
		parts.map(([n, canvas]) => [
			n,
			{ status: 'done', made_px: FIRST.parts[n].made_px, ...(canvas ? { canvas } : {}) },
		]),
	),
	skipped: {},
	urls: Object.fromEntries(
		parts.map(([n]) => [n, { before: '/fx/dot.png', input: '/fx/dot.png', after: '/fx/dot.png' }]),
	),
});
const FA = 'fill-aaaaaa000001';
const FB = 'fill-aaaaaa000002';
const FC = 'fill-aaaaaa000003';
const FILLS = [
	fillDoc(FA, {
		redraw: FIRST.redraw,
		cutEtag: E0,
		parts: [
			['foot_r', FIRST.parts.foot_r.canvas],
			['torso', FIRST.parts.torso.canvas],
		],
	}),
	fillDoc(FB, { redraw: 0, cutEtag: E0, parts: [['upper_arm_l', FIRST.parts.upper_arm_l.canvas]] }),
	fillDoc(FC, { redraw: 0, cutEtag: '"an-earlier-cut"', parts: [['head', null]] }),
];

// ---- the fake launcher ------------------------------------------------------------------------------
const base = readFileSync(VIEW, 'utf8');
const mutants = process.argv.includes('--no-mutants') ? [] : MUTANTS;
const pages = [base];
const unplanted = [];
for (const [what, swaps] of mutants) {
	let src = base;
	for (const [from, to] of swaps) {
		if (src.split(from).length !== 2) unplanted.push(what);
		src = src.replace(from, to);
	}
	pages.push(src);
}
const MIME = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript',
	'.mjs': 'text/javascript',
	'.css': 'text/css',
	'.png': 'image/png',
	'.json': 'application/json',
	'.svg': 'image/svg+xml',
};
const readBody = (req) =>
	new Promise((r) => {
		const parts = [];
		req.on('data', (c) => parts.push(c));
		req.on('end', () => r(JSON.parse(Buffer.concat(parts).toString() || '{}')));
	});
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
			reset();
			return send(200, MIME['.html'], pages[Number(url.searchParams.get('m') || 0)]);
		}
		if (p === '/fx/dot.png') return send(200, 'image/png', DOT);
		if (p === '/api/editor/asset') {
			const o = store.get(url.searchParams.get('key'));
			return o ? send(200, o.type, o.body) : send(404, 'text/plain', 'gone');
		}
		if (p === '/api/rigger/templates') return json({ templates: S.rigTemplateList() });
		if (p === '/api/editor/flipbooks') return json({ clips: [CLIP] });
		if (p === '/api/rigger/from-frame' && req.method === 'GET')
			return json({
				cuts: url.searchParams.get('clipId') === CLIP.id ? [record(J80), record(J46)] : [],
			});
		if (p === '/api/rigger/from-frame/edits') {
			const body = await readBody(req);
			const root = rootOf(body.job);
			const c = store.get(`${root}/cut.json`);
			if (body.etag !== c.etag) return json({ error: 'The cut changed since it was opened.' }, 409);
			const cut = JSON.parse(c.body.toString());
			if (typeof body.labels === 'string')
				put(`${root}/labels.png`, Buffer.from(body.labels.split(',')[1], 'base64'), 'image/png');
			cut.edited = new Date().toISOString();
			const etag = put(`${root}/cut.json`, JSON.stringify(cut), 'application/json');
			seen.edits.push({ job: body.job, etag, labels: typeof body.labels === 'string' });
			return json({
				ok: true,
				etag,
				names: cut.names,
				parts: cut.parts,
				props: cut.props,
				sources: cut.sources ?? {},
			});
		}
		if (p === '/api/rigger/from-frame/fill/check') {
			const body = await readBody(req);
			const now = store.get(`${rootOf(body.job)}/cut.json`).etag;
			if (body.job !== J80 || body.etag !== now)
				return json({ message: 'The cut changed since it was opened.' }, 409);
			const answer = await atlas('check', { ...PLACE, cutEtag: body.etag });
			seen.checks.push({
				etag: body.etag,
				labels: store.get(`${rootOf(J80)}/labels.png`).etag,
				foot: answer.parts.foot_r,
			});
			return json({ job: body.job, etag: body.etag, ...answer });
		}
		if (p === '/api/rigger/from-frame/fill' && req.method === 'POST') {
			const body = await readBody(req);
			seen.fills.push(body);
			const parts = body.parts ?? Object.keys(FIRST.parts);
			return json({
				fill: {
					...fillDoc('fill-bbbbbb000001', {
						redraw: FIRST.redraw,
						cutEtag: body.etag,
						parts: parts.map((n) => [n, null]),
					}),
					status: 'queued',
					parts: Object.fromEntries(parts.map((n) => [n, { status: 'queued', made_px: 1 }])),
				},
			});
		}
		if (p === '/api/rigger/from-frame/fill') return json({ fills: FILLS, current: {} });
		if (p === '/api/rigger/from-frame/sheet') {
			const body = await readBody(req);
			const made = await atlas('parts', { ...PLACE, gpu: body.gpu ?? {} });
			seen.sheets.push({ body, labels: store.get(`${rootOf(J80)}/labels.png`).etag, made });
			return json({ message: 'the gate stops at the sheet' }, 422);
		}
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
	name: 'frame-rig-stale',
	url: 'about:blank',
	args: ['--window-size=1600,1000', '--mute-audio'],
});
const { evaluate, waitFor, send, pageLog } = browser;

async function shot(name, sel = '#f2rModal .modal-box') {
	if (!PNG) return;
	mkdirSync(PNG, { recursive: true });
	const r = await evaluate(
		`(() => { const b = document.querySelector(${q(sel)}).getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })()`,
	);
	const { data } = await send('Page.captureScreenshot', {
		format: 'png',
		clip: { x: r.x, y: r.y, width: r.w, height: r.h, scale: 1 },
	});
	writeFileSync(join(PNG, name), Buffer.from(data, 'base64'));
}

/** Page `m` opened, ＋ New rig → Frame to rig on Full body with face, the clip picked, ↺ Reuse. */
async function open(m) {
	await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?m=${m}` });
	await waitFor(
		'typeof rawDoc !== "undefined" && document.getElementById("newRigBtn") && typeof f2rWait === "function"',
		30000,
	);
	await evaluate(`(() => {
		window.alert = () => {}; window.confirm = () => true; window.__alerts = []; showAlert = (x) => window.__alerts.push(String(x));
		ensureRiggerMotion = async () => false;
		document.getElementById("newRigBtn").click();
		return true;
	})()`);
	await waitFor(
		'!!document.querySelector(\'#newRigApply option[value="template:full-body-face"]\')',
		15000,
	);
	await evaluate(`(() => {
		document.getElementById("newRigApply").value = "template:full-body-face";
		document.getElementById("newRigFromFrame").click();
		return true;
	})()`);
	await waitFor(
		'document.getElementById("f2rModal").classList.contains("open") && !!document.querySelector(\'#f2rClip option[value="squat"]\')',
		15000,
	);
	await evaluate(
		'(() => { const s = document.getElementById("f2rClip"); s.value = "squat"; s.dispatchEvent(new Event("change")); return true; })()',
	);
	await waitFor(
		'f2r.kept.length === 2 && document.getElementById("f2rReuse").style.display !== "none"',
		15000,
	);
	await evaluate('document.getElementById("f2rReuse").click(), true');
	await waitFor('!!f2r.cut && !!f2r.labels && !f2r.busy', 15000);
}

/** Each 🎨 row as the page shows it. */
const ROWS = `(() => Object.fromEntries([...document.querySelectorAll("#f2rRedrawBody .f2rFill")].map((r) => {
	const st = r.querySelector(".f2rFillState"), imgs = [...r.querySelectorAll(".f2rFillPics img")];
	const gpu = [...r.querySelectorAll(".seg button")].find((b) => b.textContent === "GPU");
	return [r.dataset.part, {
		says: st.textContent, warn: st.classList.contains("warn"), why: st.title,
		cpu: imgs[0] ? imgs[0].getAttribute("src") : null, cpuOld: !!imgs[0] && imgs[0].classList.contains("old"),
		redrawOld: imgs.slice(1).some((i) => i.classList.contains("old")),
		gpu: gpu ? { on: gpu.classList.contains("on"), off: gpu.disabled } : null,
		redo: r.querySelector("button.f2rIcon:last-child").classList.contains("warn"),
	}];
})))()`;
const STALE_BTN =
	'(() => { const b = document.getElementById("f2rRedrawStale"); return b ? { text: b.textContent, title: b.title } : null; })()';
const checked = (etag) =>
	`!!f2rFillNowCur() && f2rFillNowCur().etag === ${etag} && !f2rFill.nowWait && document.querySelectorAll("#f2rRedrawBody .f2rFill").length > 0`;
const pickGpu = (part) =>
	`(() => { const b = [...document.querySelectorAll('#f2rRedrawBody .f2rFill[data-part="${part}"] .seg button')].find((x) => x.textContent === "GPU"); b.click(); return true; })()`;
/** The right foot's hem — its pixels within `d` of the shin — as the page holds the label map. */
const HEM = (d) => `(() => {
	const L = f2r.labels, [w, h] = f2r.cut.size, foot = f2r.cut.names.indexOf("foot_r"), shin = f2r.cut.names.indexOf("shin_r");
	const near = new Uint8Array(L.length);
	for (let i = 0; i < L.length; i++) if (L[i] === shin){
		const x = i % w, y = (i / w) | 0;
		for (let dy = -${d}; dy <= ${d}; dy++) for (let dx = -${d}; dx <= ${d}; dx++){
			const X = x + dx, Y = y + dy;
			if (X >= 0 && Y >= 0 && X < w && Y < h) near[Y * w + X] = 1;
		}
	}
	let sx = 0, sy = 0, n = 0;
	for (let i = 0; i < L.length; i++) if (L[i] === foot && near[i]){ sx += i % w; sy += (i / w) | 0; n++; }
	return { n, at: n ? [sx / n, sy / n] : null, foot: L.filter((v) => v === foot).length };
})()`;
/** A brush stroke painting the shin over `at`, through the stage's own mouse handlers. */
const STROKE = (at) => `(() => {
	document.getElementById("f2rBrush").checked = true;
	document.getElementById("f2rPaint").value = String(f2r.cut.names.indexOf("shin_r"));
	f2rRenderView(); f2rDraw();
	const cv = document.getElementById("f2rStage"), r = cv.getBoundingClientRect(), b = f2rBox();
	const to = (x, y) => ({ clientX: r.left + (b.x + x * b.k) * r.width / cv.width, clientY: r.top + (b.y + y * b.k) * r.height / cv.height, bubbles: true });
	const [cx, cy] = ${q(at)};
	cv.dispatchEvent(new MouseEvent("mousedown", to(cx - 14, cy)));
	for (let k = 0; k <= 14; k++) window.dispatchEvent(new MouseEvent("mousemove", to(cx - 14 + k * 2, cy + (k % 3) - 1)));
	window.dispatchEvent(new MouseEvent("mouseup", to(cx + 14, cy)));
	document.getElementById("f2rBrush").checked = false;
	return true;
})()`;

async function run(m, ok) {
	await open(m);
	await waitFor(checked(q(E0)), 60000);
	await waitFor('f2rFill.loaded', 15000);
	await evaluate('f2rFillRender(), true');
	const a = await evaluate(ROWS);
	const s0 = await evaluate(STALE_BTN);
	await shot('1-opened.png');
	ok(
		"every row shows the part's CPU fill as the kept cut stands (the check's picture)",
		['foot_r', 'torso', 'upper_arm_l', 'head'].every(
			(n) => a[n] && a[n].cpu === FIRST.parts[n].cpu && !a[n].cpuOld,
		),
		q(Object.fromEntries(Object.entries(a).map(([n, r]) => [n, (r.cpu || '').slice(0, 40)]))),
	);
	ok(
		'a redraw made on the cut as kept fits: no warning, GPU on offer',
		!a.foot_r.warn && !a.torso.warn && a.foot_r.gpu && !a.foot_r.gpu.off && !a.foot_r.redrawOld,
		q({ foot: a.foot_r, torso: a.torso }),
	);
	ok(
		'one made by an earlier redraw is marked "older redraw", dimmed, ↻ marked, still pickable',
		a.upper_arm_l.warn &&
			/older redraw/.test(a.upper_arm_l.says) &&
			a.upper_arm_l.redrawOld &&
			a.upper_arm_l.redo &&
			!a.upper_arm_l.gpu.off,
		q(a.upper_arm_l),
	);
	ok(
		'one from an earlier cut with nothing to compare is marked "earlier cut", dimmed',
		a.head.warn && /earlier cut/.test(a.head.says) && a.head.redrawOld,
		q(a.head),
	);
	ok(
		'↻ N offers the parts whose redraw is out of date',
		!!s0 && s0.text === '↻ 2' && /upper_arm_l/.test(s0.title) && /head/.test(s0.title),
		q(s0),
	);
	ok(
		'nothing is taken by default: every part on its CPU fill',
		q(await evaluate('f2rFillPicks()')) === '{}',
		q(await evaluate('f2rFillPicks()')),
	);
	for (const part of ['foot_r', 'torso', 'upper_arm_l', 'head']) await evaluate(pickGpu(part));
	const picked0 = await evaluate('f2rFillPicks()');
	ok(
		'the author takes the GPU redraw of the foot, the torso, the older upper arm and the earlier head',
		q(picked0) === q({ foot_r: FA, torso: FA, upper_arm_l: FB, head: FC }),
		q(picked0),
	);

	// The owner's touch-up: the right foot's hem painted onto the shin, kept.
	await evaluate('document.querySelector(\'#f2rView button[data-view="frame"]\').click(), true');
	const hem = await evaluate(HEM(6));
	await evaluate(STROKE(hem.at));
	const painted = await evaluate(HEM(6));
	ok(
		'a brush stroke paints the hem of the right foot onto the shin',
		hem.n > 30 && painted.foot < hem.foot - 20,
		q({ before: hem, after: painted }),
	);
	await evaluate('document.getElementById("f2rSave").click(), true');
	await waitFor('!f2r.busy && !f2rDirty()', 15000);
	const kept = (await evaluate('fetch("/__seen").then((r) => r.json())')).edits.at(-1);
	await waitFor(checked(q(kept?.etag ?? '')), 60000);
	await evaluate('f2rFillRender(), true');
	const b = await evaluate(ROWS);
	const s1 = await evaluate(STALE_BTN);
	const seen1 = await evaluate('fetch("/__seen").then((r) => r.json())');
	const last = seen1.checks.at(-1);
	await shot('2-touched-up.png');
	ok(
		'💾 Keep makes the parts again for the kept cut, from its kept label map',
		!!kept && kept.labels && last.etag === kept.etag && last.labels !== seen1.checks[0].labels,
		q({ kept, checks: seen1.checks.map((c) => ({ etag: c.etag, labels: c.labels })) }),
	);
	ok(
		"the foot's picture is the kept cut's — a new canvas, making more than before (the hem made, not drawn)",
		b.foot_r.cpu !== a.foot_r.cpu &&
			last.foot.canvas !== FIRST.parts.foot_r.canvas &&
			last.foot.made_px > FIRST.parts.foot_r.made_px,
		q({ before: FIRST.parts.foot_r.made_px, after: last.foot.made_px }),
	);
	ok(
		"the foot's redraw no longer fits: ⚠ earlier cut, dimmed, its GPU off, ↻ marked",
		b.foot_r.warn &&
			/earlier cut/.test(b.foot_r.says) &&
			b.foot_r.redrawOld &&
			b.foot_r.gpu.off &&
			b.foot_r.redo,
		q(b.foot_r),
	);
	ok(
		"the torso's still fits: the touch-up did not change it",
		!b.torso.warn && !b.torso.gpu.off,
		q(b.torso),
	);
	ok('↻ N now names the foot too', !!s1 && s1.text === '↻ 3' && /foot_r/.test(s1.title), q(s1));
	const picked1 = await evaluate('f2rFillPicks()');
	ok(
		"the foot's earlier redraw is never sent; the ones that fit, and the older ones the author picked, are",
		q(picked1) === q({ torso: FA, upper_arm_l: FB, head: FC }),
		q(picked1),
	);

	// 🦴 Create rig: the sheet's parts from the kept cut.
	await evaluate(
		'document.getElementById("f2rName").value = "NellyRigtest_rig", document.getElementById("f2rCreate").click(), true',
	);
	await waitFor('!f2r.busy', 60000);
	await waitFor('fetch("/__seen").then((r) => r.json()).then((s) => s.sheets.length === 1)', 60000);
	const sheet = (await evaluate('fetch("/__seen").then((r) => r.json())')).sheets[0];
	ok(
		"🦴 Create rig sends the kept cut and the picks that fit (never the foot's)",
		sheet.body.etag === kept.etag &&
			q(sheet.body.gpu) === q({ torso: FA, upper_arm_l: FB, head: FC }),
		q(sheet.body),
	);
	ok(
		"the parts job makes the foot from the kept label map: the very canvas the section shows, the hem made (none of it kept as the foot's own)",
		sheet.labels === last.labels &&
			sheet.made.parts.foot_r.canvas === last.foot.canvas &&
			sheet.made.parts.foot_r.occluded_px > FIRST_PARTS.parts.foot_r.occluded_px &&
			sheet.made.parts.foot_r.overlap_px <= FIRST_PARTS.parts.foot_r.overlap_px &&
			sheet.made.parts.foot_r.visible_px < FIRST_PARTS.parts.foot_r.visible_px,
		q({
			before: FIRST_PARTS.parts.foot_r,
			after: sheet.made.parts.foot_r,
			shown: last.foot.canvas,
		}),
	);
	const report = await evaluate(`f2rFillReport({ parts: ${q(sheet.made.parts)} })`);
	ok(
		"the rig's report says the foot was kept on its CPU fill, its redraw out of date",
		/redraw out of date[^:]*: foot_r\./.test(report),
		q(report),
	);

	// ↻ N: the parts out of date redrawn for the kept cut.
	await evaluate('document.getElementById("f2rRedrawStale").click(), true');
	await waitFor('fetch("/__seen").then((r) => r.json()).then((s) => s.fills.length === 1)', 15000);
	const redo = (await evaluate('fetch("/__seen").then((r) => r.json())')).fills[0];
	ok(
		'↻ N queues a redraw of the parts out of date, on the kept cut',
		redo.etag === kept.etag &&
			q([...(redo.parts || [])].sort()) === q(['foot_r', 'head', 'upper_arm_l']),
		q(redo),
	);
}

let fail = 0;
try {
	for (const what of unplanted) {
		console.log(`  ✗ mutant not planted: ${what}`);
		fail++;
	}
	const checks = [];
	const before = pageLog.length;
	await run(0, (what, cond, detail) => checks.push({ what, ok: !!cond, detail }));
	for (const c of checks) {
		if (!c.ok) fail++;
		console.log(`  ${c.ok ? '✓' : '✗'} ${c.what}${c.ok ? '' : ` — ${c.detail}`}`);
	}
	const thrown = pageLog.slice(before).filter((l) => l.startsWith('[uncaught]'));
	if (thrown.length) fail++;
	console.log(
		`  ${thrown.length ? '✗' : '✓'} the page threw nothing${thrown.length ? ` — ${thrown.slice(0, 3).join(' | ')}` : ''}`,
	);
	for (let i = 0; i < mutants.length; i++) {
		if (unplanted.includes(mutants[i][0])) continue;
		let red = false;
		try {
			await run(i + 1, (what, cond) => {
				if (!cond) {
					red = true;
					throw new Error(what);
				}
			});
		} catch {
			red = true;
		}
		if (!red) fail++;
		console.log(`  ${red ? '✓' : '✗'} mutant: ${mutants[i][0]} turns a check red`);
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
