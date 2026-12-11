// Browser gate for frame to rig F3's 🎨 Redraw hidden areas (GPU) (docs/design/frame-to-rig.md §12
// F3), on the SHIPPED view.html in a real Chromium against a fake launcher API. The fake answers as
// the routes do: the clip's kept cut is atlas-tool's committed fixture cut, `/api/rigger/from-frame/fill`
// keeps the redraws (a POST queues one; each GET moves the running ones on a step, as atlas-tool's job
// would: queued → submitted → done, the upper arm's first pass failing), the sheet answers the shipped
// fit with the committed sheet and says which redraws it took, `/api/rigger/from-frame/fill/check` answers
// the parts as the kept cut stands (each one's canvas print, the redraw version, its CPU picture) as
// atlas-tool does, and `/api/rigger/new` makes the rig with `templateRig`. The job itself is
// `test_rig_frame_fill.py`; the routes, `check:rig-from-frame`; a redraw that no longer fits the cut,
// `frame-rig-stale-browser.mjs`.
// Checked:
//  - with no cut open the section says to cut first and 🎨 is off; on the kept cut, each part that
//    hides enough shows its CPU fill as the cut stands; 🎨 queues a redraw of every part on the cut's
//    ETag (the module set with it) on RunPod serverless unless Runs on says otherwise, and the rows
//    show each part queued; a Runs on pick goes with the next redraw and is remembered;
//  - the page reads the redraw again by itself while it runs, and stops once it is done;
//  - every part starts on its CPU fill, a redrawn one with both shown and GPU offered; a part whose
//    pass failed keeps its CPU fill, its GPU button off, and says so;
//  - the thumbnails open the two side by side over the stage; Esc closes that, not the dialog;
//  - ↻ redraws one part again with a new seed, and its new redraw can be picked once done;
//  - CPU / GPU per part is the author's; 🦴 Create rig sends the picks (`gpu`), the rig is made and the
//    report names the parts redrawn on the GPU;
//  - a ↻ that fails leaves the earlier redraw shown, pickable and picked;
//  - ✂ Edit cut: 🔄 Update rig before the redraws are read sends `gpu: null` (the launcher keeps the
//    rig's own); the redraws are read with the rig, a part its sheet is drawn with a redraw from is
//    picked, one with no redraw of its own is not; 🔄 Update rig sends the rig and the picks;
//  - a part with nothing to redraw as the cut stands, its redraws made on an earlier cut (the owner's
//    stuck rows): current on its CPU fill, no "earlier cut", no ↻ and not in ↻ N; a ↻ of it is not
//    sent, or (the page unable to tell) atlas-tool queues nothing and says why, never an error; named
//    with a part that hides enough, that part alone is redrawn; the report never sends it to ↻;
//  - the page threw nothing.
//   node tools/rigger-spike/frame-rig-redraw-browser.mjs [--png <dir>] [--mutants]
//   F2R_HTML=<file> serves that page instead of view.html; --mutants runs each page mutant that way.
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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
const SELF = fileURLToPath(import.meta.url);

/** Page mutants: each must turn this gate red. */
const PAGE_MUTANTS = [
	['🎨 sent without where it runs', 'if (kind !== "patch") body.runOn = f2rFill.runOn;', ''],
	[
		'the Runs on pick not remembered',
		'try { localStorage.setItem(F2R_FILL_RUN_ON_KEY, v); }',
		'try { }',
	],
	[
		"🎨 sent without the cut's ETag",
		'const body = { job: cut.job, etag: cut.etag };',
		'const body = { job: cut.job };',
	],
	[
		'the picks not sent by 🦴 Create rig',
		'modules: f2r.modules || {}, gpu: f2rFillPicks() }',
		'modules: f2r.modules || {} }',
	],
	[
		'the picks not sent by 🔄 Update rig',
		'etag: cut.etag, gpu: f2rFillPicks(), rig: { dir: e.dir, stem: e.stem } }',
		'etag: cut.etag, rig: { dir: e.dir, stem: e.stem } }',
	],
	[
		"a failed part's GPU redraw offered",
		'b.disabled = f2r.busy || ((!x || x.rec.status !== "done" || fit === "cut") && !earlier);',
		'b.disabled = f2r.busy || ((!x || fit === "cut") && !earlier);',
	],
	[
		'a running redraw never read again',
		'f2rFill.timer = setTimeout(() => { if (job === f2rFill.job) f2rFillLoad(); }, f2rFill.wait);',
		'void job;',
	],
	[
		'a redraw read again once it is done',
		'if (f2rFill.fills.some((d) => d.status !== "done")){',
		'if (f2rFill.fills.length){',
	],
	[
		"the rig's own redraw not picked",
		'if (cur && f2rFillOf(cur)) f2rFill.picks[part] = cur;',
		'void cur;',
	],
	[
		'a finished redraw taken before the author compared it',
		'if (cur && f2rFillOf(cur)) f2rFill.picks[part] = cur;',
		'if (cur && f2rFillOf(cur)) f2rFill.picks[part] = cur; else { const l = f2rFillLatest()[part]; if (l.rec.status === "done") f2rFill.picks[part] = l.doc.fill; }',
	],
	[
		'the comparison never opened',
		'pics.onclick = () => f2rComparePart(f2rFill.peek === part ? null : part);',
		'pics.onclick = () => {};',
	],
	[
		'a failed ↻ hiding the earlier redraw',
		'else if (out[part].rec.status !== "done" && rec.status === "done") out[part] = Object.assign(row, { newer: out[part].rec });',
		'void row;',
	],
	[
		'an update sent before the redraws are read dropping the rig’s own',
		'if (f2r.edit && !f2rFill.loaded) return null;',
		'void 0;',
	],
	[
		'Esc shutting the dialog over the comparison',
		'    if (f2rFill.peek){ f2rComparePart(null); return; }\n',
		'',
	],
	[
		'a part with nothing to redraw kept on its redraw of an earlier cut (stuck on "⚠ earlier cut")',
		'const keep = (x) => (x && !(idle && f2rFillFit(x.doc, part) === "cut") ? x : null);',
		'const keep = (x) => x || null;',
	],
	[
		'↻ offered on a part with nothing to redraw',
		'    if (!idle){\n      const redo = icon(',
		'    if (true){\n      const redo = icon(',
	],
	[
		'a part with nothing to redraw sent to be redrawn',
		'    parts = parts.filter((p) => !f2rFillIdle(p));\n',
		'',
	],
	['nothing to redraw shown as an error', '    if (!j.fill){', '    if (false){'],
	[
		'the parts not made again once atlas-tool finds nothing to redraw',
		'      f2rFill.nowKey = "";\n',
		'',
	],
	[
		'the report sending a part with nothing to redraw to ↻ as out of date',
		' && !f2rFillPicked(n) && !f2rFillIdle(n);',
		' && !f2rFillPicked(n);',
	],
	['a part with a row listed again below as CPU fill only', '.filter(([p]) => !rows[p]);', ';'],
];
if (process.argv.includes('--mutants')) {
	const tmp = mkdtempSync(join(tmpdir(), 'frame-rig-redraw-'));
	const src = readFileSync(VIEW, 'utf8');
	let bad = 0;
	for (const [what, from, to] of PAGE_MUTANTS) {
		if (!src.includes(from)) {
			console.log(`  ✗ mutant not planted: ${what}`);
			bad++;
			continue;
		}
		const file = join(tmp, 'view.html');
		writeFileSync(file, src.replace(from, to));
		const run = spawnSync(process.execPath, [SELF], {
			env: { ...process.env, F2R_HTML: file },
			encoding: 'utf8',
		});
		const red = run.status !== 0;
		if (!red) bad++;
		console.log(`  ${red ? 'red  ' : 'GREEN'} ${what}`);
	}
	console.log(
		`\n${bad === 0 ? '✅ PASS' : '✗ FAIL'} — ${PAGE_MUTANTS.length - bad}/${PAGE_MUTANTS.length} page mutants caught`,
	);
	process.exit(bad === 0 ? 0 : 1);
}
const html = readFileSync(process.env.F2R_HTML || VIEW, 'utf8');

const esbuild = await import(ESBUILD);
const out = join(mkdtempSync(join(tmpdir(), 'frame-rig-redraw-')), 'server.mjs');
await esbuild.build({
	stdin: {
		contents: [
			"export * from './rigTemplates.ts';",
			"export * from './rigTemplateFit.ts';",
			"export * from './rigFrameFit.ts';",
		].join('\n'),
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
const SHEET = read('parts/sheet.json');
const SHEET_PNG = readFileSync(join(FIX, 'parts/sheet.png'));
const CLIP = {
	id: 'nelly',
	name: 'NellyAnimTest',
	assetKey: 'c/p/manifests/atlas_manifest_Nelly.json',
	frames: ['f0', 'f1', 'f2'],
};
const KEPT = 1;
const ETAG = '"e1"';
const MANIFEST = 'c/p/manifests/atlas_manifest_Painted_parts.json';
const PAGE = 'Painted_parts.png';
const RIG = 'Painted';
/** The parts a redraw of every part makes, as atlas-tool would pick them off the fixture. */
const REDRAWN = ['torso', 'upper_arm_l'];
/** The parts it leaves on their CPU fill, and why (atlas-tool's `skipped`). */
const IDLE = { hand_l: 'hides 12 px: the CPU fill paints a seam that thin' };
/** A part's canvas print, as atlas-tool's check and each redraw of the kept cut record it. */
const printOf = (part) => Buffer.from(part).toString('hex').padEnd(16, '0').slice(0, 16);
/** atlas-tool's redraw version (`rig_frame_fill.REDRAW_VERSION`). */
const REDRAW = 1;
/** The CPU picture the page shows: the check's, the cut as it stands (its URL's pathname). */
const NOW_PIC = 'image/png;base64,';
const CPU_NOW = `data:image/png;base64,${readFileSync(join(FIX, 'parts/labels.png')).toString('base64')}`;
const URLS = {
	frame: '/fx/frame.png',
	labels: '/fx/labels.png',
	overlay: '/fx/frame.png',
	track: '/fx/track.json',
};

const atlasOf = (regions) =>
	[
		PAGE,
		`size:${SHEET.width},${SHEET.height}`,
		'filter:Linear,Linear',
		...regions.flatMap((r) => [r.name, `bounds:${r.x},${r.y},${r.w},${r.h}`]),
	].join('\n') + '\n';
const seen = { posts: [], gets: [], sheets: [], creates: [], updates: 0, checks: 0 };
/** The redraws, newest first, each with the step its job has reached. */
const fills = [];
/** What the rig's sheet is drawn with (its stamp), answered with `&stem=`. */
let current = {};
let made = null;
/** While held, a GET reads the redraws without moving their jobs on (the gate looks at "queued" first). */
let hold = false;
/** How long a GET of the redraws takes to answer, ms (an update sent before the page has them). */
let fillDelay = 0;

/** One GET's worth of atlas-tool's job: queued → submitted → done; the upper arm's first pass fails. */
function advance(doc) {
	if (doc.status === 'done') return;
	doc.step++;
	for (const [part, rec] of Object.entries(doc.parts)) {
		if (doc.step === 1) rec.status = 'submitted';
		if (doc.step >= 2) {
			// The upper arm's first pass fails, and so does the torso's ↻ (the third redraw).
			const fails = (part === 'upper_arm_l' && doc.n === 1) || (part === 'torso' && doc.n === 3);
			Object.assign(
				rec,
				fails
					? { status: 'failed', error: 'timed out after 30 min: the CPU fill stays' }
					: { status: 'done', seconds: 41.5 },
			);
		}
	}
	if (doc.step >= 2) doc.status = 'done';
	else doc.status = 'running';
}
function withUrls(doc) {
	const { step, n, ...rest } = doc;
	void step;
	void n;
	const urls = {};
	for (const [part, rec] of Object.entries(doc.parts))
		urls[part] = {
			before: `/fx/before.png?f=${doc.fill}&p=${part}`,
			input: `/fx/before.png?in=${doc.fill}&p=${part}`,
			...(rec.status === 'done' ? { after: `/fx/after.png?f=${doc.fill}&p=${part}` } : {}),
		};
	return { ...rest, urls };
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
	const send = (code, type, body) => {
		res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
		res.end(body);
	};
	const json = (v, code = 200) => send(code, MIME['.json'], JSON.stringify(v));
	try {
		if (p === '/') return send(200, MIME['.html'], html);
		if (p === '/fx/frame.png' || p === '/fx/before.png')
			return send(200, 'image/png', readFileSync(join(FIX, 'frame.png')));
		if (p === '/fx/labels.png' || p === '/fx/after.png')
			return send(200, 'image/png', readFileSync(join(FIX, 'parts/labels.png')));
		if (p === '/fx/track.json') return json(TRACK);
		if (p === '/api/rigger/templates') return json({ templates: S.rigTemplateList() });
		if (p === '/api/editor/flipbooks') return json({ clips: [CLIP] });
		if (p === '/api/rigger/from-frame' && req.method === 'GET')
			return json({
				cuts: [
					{
						...CUT,
						root: `c/p/rig-from-frame/${CUT.job}`,
						clipId: CLIP.id,
						frame: KEPT,
						etag: ETAG,
						saved: Date.parse('2026-11-22T09:09:43Z'),
						urls: URLS,
					},
				],
			});
		if (p === '/api/rigger/from-frame/fill' && req.method === 'POST') {
			const body = await readBody(req);
			seen.posts.push(body);
			if (body.job !== CUT.job || body.etag !== ETAG)
				return json(
					{ message: 'The cut changed since it was opened (re-cut or saved elsewhere).' },
					409,
				);
			const asked = body.parts ?? REDRAWN;
			const parts = asked.filter((n) => !IDLE[n]);
			// Nothing it names hides enough: no job, and why (as the route answers atlas-tool's).
			if (!parts.length)
				return json({ fill: null, skipped: Object.fromEntries(asked.map((n) => [n, IDLE[n]])) });
			const doc = {
				fill: `fill-${String(seen.posts.length).padStart(12, '0')}`,
				job: body.job,
				status: 'queued',
				cutEtag: body.etag,
				redraw: REDRAW,
				parts: Object.fromEntries(
					parts.map((n) => [n, { status: 'queued', made_px: 4000, canvas: printOf(n) }]),
				),
				skipped: body.parts
					? Object.fromEntries(asked.filter((n) => IDLE[n]).map((n) => [n, IDLE[n]]))
					: IDLE,
				step: 0,
				n: seen.posts.length,
			};
			fills.unshift(doc);
			return json({ fill: withUrls(doc) });
		}
		if (p === '/api/rigger/from-frame/fill/check') {
			const body = await readBody(req);
			seen.checks++;
			if (body.job !== CUT.job || body.etag !== ETAG)
				return json({ message: 'The cut changed since it was opened.' }, 409);
			return json({
				job: body.job,
				etag: body.etag,
				redraw: REDRAW,
				parts: {
					...Object.fromEntries(
						REDRAWN.map((n) => [n, { canvas: printOf(n), made_px: 4000, cpu: CPU_NOW }]),
					),
					hand_l: { canvas: printOf('hand_l'), made_px: 12, skipped: IDLE.hand_l, cpu: CPU_NOW },
				},
			});
		}
		if (p === '/api/rigger/from-frame/fill') {
			seen.gets.push(url.search);
			if (fillDelay) await new Promise((r) => setTimeout(r, fillDelay));
			if (url.searchParams.get('job') !== CUT.job) return json({ message: 'Bad job id.' }, 400);
			if (!hold) for (const d of fills) advance(d);
			return json({
				fills: fills.map(withUrls),
				current: url.searchParams.get('stem') ? current : {},
			});
		}
		if (p === '/api/rigger/from-frame/sheet') {
			const body = await readBody(req);
			seen.sheets.push(body);
			if (body.etag !== ETAG) return json({ message: 'The cut changed since it was opened.' }, 409);
			const got = S.framePartsRequest(
				S.HALF_BODY,
				CUT,
				TRACK,
				S.propPivots(new Uint8Array(0), 0, { ...CUT, props: [] }),
				{},
			);
			if (!got.ok) return json({ message: got.problem }, 422);
			const gpu = body.gpu ?? {};
			const parts = structuredClone(SHEET.parts);
			for (const [part, fill] of Object.entries(gpu))
				parts[part] = { ...parts[part], filled: 'gpu', redraw: { fill, taken: true } };
			return json({
				manifestKey: MANIFEST,
				templateId: 'half-body',
				fit: got.value.fit,
				fill: 'cpu',
				gpu,
				parts,
				foreshortened: got.value.foreshortened,
				frames: {},
			});
		}
		if (p === '/api/rigger/from-frame/update') {
			seen.updates++;
			return json({ message: 'not in this gate' }, 500);
		}
		if (p === '/api/rigger/new') {
			const body = await readBody(req);
			seen.creates.push(body);
			const parsed = S.parseRigFit(body.fit);
			if ('problem' in parsed) return json({ message: `bad fit: ${parsed.problem}` }, 400);
			const regions = SHEET.regions.filter(
				(r) => body.fit.props?.some((q) => q.name === r.name) || !r.name.startsWith('prop_'),
			);
			made = {
				name: body.name,
				rig: S.templateRig(S.HALF_BODY, regions, parsed.fit),
				atlas: atlasOf(regions),
				fit: parsed.fit,
			};
			return json({
				ok: true,
				dir: Buffer.from(body.name).toString('base64url'),
				stem: body.name,
				atlas_file: `${body.name}.atlas`,
				regions: regions.length,
				template: S.templateReport(made.rig),
			});
		}
		if (p === '/rig-viewer/skeletons')
			return json({
				client: 'c',
				project: 'p',
				root: 'c/p/spines',
				skeletons: made
					? [
							{
								id: 0,
								name: made.name,
								folder: made.name,
								dir_b64: Buffer.from(made.name).toString('base64url'),
								skeleton_file: `${made.name}.irig`,
								atlas_file: `${made.name}.atlas`,
								format: 'json',
								runtime: '4.2',
								version: '4.2',
								pma: false,
							},
						]
					: [],
			});
		if (p === '/rig-viewer/file' && made) {
			const name = url.searchParams.get('name');
			if (name === `${made.name}.irig`) return json(made.rig.skeleton);
			if (name === `${made.name}.atlas`) return send(200, 'text/plain', made.atlas);
			if (name === PAGE) return send(200, 'image/png', SHEET_PNG);
			return send(404, 'text/plain', 'no such file');
		}
		if (p === '/api/rigger/template')
			return json({
				template: S.rigTemplateFromSidecar(
					JSON.stringify({ id: 'half-body', version: S.HALF_BODY.version, fit: made?.fit }),
				),
			});
		if (p === '/api/rigger/save' && req.method === 'GET')
			return json({ ok: true, projectKey: 'p', etag: null });
		if (p === '/api/rigger/text' && req.method === 'GET') return send(404, 'text/plain', 'none');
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
	name: 'frame-rig-redraw',
	url: `http://127.0.0.1:${PORT}/`,
	args: ['--window-size=1600,1000'],
});
const { evaluate, waitFor, send, pageLog } = browser;
const PNG = process.argv.includes('--png') ? process.argv[process.argv.indexOf('--png') + 1] : null;
async function shot(name) {
	if (!PNG) return;
	const { data } = await send('Page.captureScreenshot', { format: 'png' });
	writeFileSync(join(PNG, name), Buffer.from(data, 'base64'));
}

let pass = 0;
let fail = 0;
const ok = (name, cond, detail) => {
	if (cond) pass++;
	else fail++;
	console.log(
		`  ${cond ? '✓' : '✗'} ${name}${!cond && detail !== undefined ? ` — ${detail}` : ''}`,
	);
	return cond;
};
const q = JSON.stringify;
/** Each part's row: its state, which of CPU / GPU is on, whether GPU can be taken, its pictures. */
const ROWS = `Object.fromEntries([...document.querySelectorAll("#f2rRedrawBody .f2rFill")].map((r) => {
	const [cpu, gpu] = r.querySelectorAll(".seg button");
	return [r.dataset.part, { state: r.querySelector(".f2rFillState").textContent, on: cpu.classList.contains("on") ? "cpu" : gpu && gpu.classList.contains("on") ? "gpu" : "",
		gpuOff: gpu ? gpu.disabled : true, pics: [...r.querySelectorAll(".f2rFillPics img")].map((i) => new URL(i.src).pathname) }];
}))`;
const click = (sel) =>
	evaluate(
		`(() => { const b = document.querySelector(${q(sel)}); if (!b) return false; b.click(); return true; })()`,
	);

try {
	await waitFor('typeof rawDoc !== "undefined" && document.getElementById("newRigBtn")', 30000);
	await evaluate(`(() => {
		window.__alerts = []; window.__confirms = [];
		window.alert = (m) => window.__alerts.push(String(m));
		window.confirm = (m) => { window.__confirms.push(String(m)); return true; };
		ensureRiggerMotion = async () => false;
		// The page reads a running redraw again after 5 s, then 1.5× as long up to a minute: faster here.
		F2R_FILL_WAIT[0] = 40; F2R_FILL_WAIT[1] = 120;
		document.getElementById("newRigBtn").click();
		return true;
	})()`);
	await waitFor(
		'!!document.querySelector(\'#newRigApply option[value="template:half-body"]\')',
		15000,
	);
	await evaluate(`(() => {
		document.getElementById("newRigApply").value = "template:half-body";
		document.getElementById("newRigName").value = ${q(RIG)};
		document.getElementById("newRigFromFrame").click();
		return true;
	})()`);
	await waitFor(
		'document.getElementById("f2rModal").classList.contains("open") && !!document.querySelector(\'#f2rClip option[value="nelly"]\')',
		15000,
	);
	await evaluate(
		`(() => { const s = document.getElementById("f2rClip"); s.value = "nelly"; s.dispatchEvent(new Event("change")); return true; })()`,
	);
	await waitFor(
		'f2r.kept.length === 1 && document.getElementById("f2rReuse").style.display !== "none"',
		15000,
	);
	const before = await evaluate(`({
		text: document.querySelector("#f2rRedrawBody").textContent,
		off: document.querySelector('#f2rRedrawBody button[aria-label^="Redraw what every part"]').disabled,
	})`);
	ok(
		'with no cut open the section says to cut first, and 🎨 is off',
		/Cut first/.test(before.text) && before.off,
		q(before),
	);
	await evaluate('document.getElementById("f2rReuse").click(); true');
	await waitFor(
		'!!f2r.cut && !f2r.busy && f2rFill.job === f2r.cut.job && !!f2rFillNowCur() && !f2rFill.nowWait',
		15000,
	);
	const open = await evaluate(`({
		text: document.querySelector("#f2rRedrawBody").textContent,
		off: document.querySelector('#f2rRedrawBody button[aria-label^="Redraw what every part"]').disabled,
	})`);
	const unredrawn = await evaluate(ROWS);
	ok(
		'on the kept cut 🎨 is on, nothing redrawn yet: each part that hides enough shows its CPU fill as the cut stands, CPU only',
		!open.off &&
			/CPU fill only: hand_l/.test(open.text) &&
			REDRAWN.every(
				(n) =>
					unredrawn[n] &&
					/CPU fill/.test(unredrawn[n].state) &&
					unredrawn[n].on === 'cpu' &&
					unredrawn[n].pics.length === 1,
			),
		q({ open, unredrawn }),
	);

	hold = true;
	await click('#f2rRedrawBody button[aria-label^="Redraw what every part"]');
	await waitFor(
		`f2rFill.fills.length === 1 && document.querySelectorAll("#f2rRedrawBody .f2rFill").length === ${REDRAWN.length}`,
		15000,
	);
	const queued = await evaluate(ROWS);
	const post = seen.posts[0] ?? {};
	ok(
		"🎨 queues a redraw of every part on the cut's ETag, with the module set, on RunPod serverless",
		seen.posts.length === 1 &&
			post.job === CUT.job &&
			post.etag === ETAG &&
			post.parts === undefined &&
			post.seed === undefined &&
			post.runOn === 'serverless' &&
			typeof post.modules === 'object',
		q(post),
	);
	ok(
		'… and each part shows queued (or already redrawing), its CPU fill shown, CPU on',
		REDRAWN.every(
			(n) =>
				queued[n] &&
				/queued|redrawing/.test(queued[n].state) &&
				queued[n].on === 'cpu' &&
				queued[n].pics.length === 1,
		),
		q(queued),
	);
	hold = false;
	await waitFor('f2rFill.fills.length && f2rFill.fills.every((d) => d.status === "done")', 15000);
	const settledGets = seen.gets.length;
	await new Promise((r) => setTimeout(r, 700));
	const done = await evaluate(ROWS);
	ok(
		'the page reads the redraw again by itself while it runs, and stops once it is done',
		settledGets >= 2 && seen.gets.length === settledGets,
		q({ settledGets, now: seen.gets.length }),
	);
	ok(
		'a redrawn part starts on its CPU fill, its CPU fill and GPU redraw both shown, GPU offered',
		done.torso &&
			done.torso.on === 'cpu' &&
			!done.torso.gpuOff &&
			/redrawn/.test(done.torso.state) &&
			done.torso.pics.length === 2 &&
			done.torso.pics[0].startsWith(NOW_PIC) &&
			done.torso.pics[1] === '/fx/after.png',
		q(done.torso),
	);
	ok(
		'a part whose pass failed keeps its CPU fill, GPU off, and says so',
		done.upper_arm_l &&
			done.upper_arm_l.on === 'cpu' &&
			done.upper_arm_l.gpuOff &&
			/failed/.test(done.upper_arm_l.state),
		q(done.upper_arm_l),
	);
	ok(
		'the parts the GPU leaves alone are named',
		/CPU fill only: hand_l/.test(
			await evaluate('document.querySelector("#f2rRedrawBody").textContent'),
		),
	);
	await shot('frame-rig-redraw.png');

	await click('#f2rRedrawBody .f2rFill[data-part="torso"] .f2rFillPics');
	const peek = await evaluate(`({
		open: document.getElementById("f2rCompare").classList.contains("open"),
		pics: [...document.querySelectorAll("#f2rCompare img")].map((i) => new URL(i.src).pathname),
	})`);
	await evaluate('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true');
	const shut = await evaluate(`({
		compare: document.getElementById("f2rCompare").classList.contains("open"),
		dialog: document.getElementById("f2rModal").classList.contains("open"),
	})`);
	ok(
		'the thumbnails open the CPU fill and the GPU redraw side by side over the stage',
		peek.open &&
			peek.pics.length === 2 &&
			peek.pics[0].startsWith(NOW_PIC) &&
			peek.pics[1] === '/fx/after.png',
		q(peek),
	);
	ok('Esc closes the comparison, not the dialog', !shut.compare && shut.dialog, q(shut));

	await click('#f2rRedrawBody .f2rRunOn button:nth-child(2)');
	await click(
		'#f2rRedrawBody .f2rFill[data-part="upper_arm_l"] button[aria-label^="Redraw upper_arm_l again"]',
	);
	await waitFor(
		'f2rFill.fills.length === 2 && f2rFill.fills.every((d) => d.status === "done")',
		15000,
	);
	const again = seen.posts[1] ?? {};
	const re = await evaluate(ROWS);
	ok(
		'↻ redraws one part again with a new seed',
		q(again.parts) === q(['upper_arm_l']) && Number.isInteger(again.seed),
		q(again),
	);
	const remembered = await evaluate('localStorage.getItem("iw.rigger.f2rFillRunOn")');
	ok(
		'… where Runs on was switched to (an R&D pod), and the pick is remembered',
		again.runOn === 'rndPod' && remembered === 'rndPod',
		q({ runOn: again.runOn, remembered }),
	);
	ok(
		'… and its new redraw can be picked once done (still on the CPU fill until it is)',
		re.upper_arm_l && re.upper_arm_l.on === 'cpu' && !re.upper_arm_l.gpuOff,
		q(re.upper_arm_l),
	);

	const none = await evaluate('f2rFillPicks()');
	const seg = (part, i) =>
		`#f2rRedrawBody .f2rFill[data-part="${part}"] .seg button:nth-child(${i})`;
	await click(seg('torso', 2));
	await click(seg('upper_arm_l', 2));
	const both = await evaluate('f2rFillPicks()');
	await click(seg('torso', 1));
	const cpu = await evaluate('f2rFillPicks()');
	await click(seg('torso', 2));
	const [f1, f2] = [1, 2].map((n) => fills.find((d) => d.n === n).fill);
	ok(
		'CPU / GPU per part is the author’s: nothing taken until picked',
		q(none) === '{}' &&
			q(both) === q({ torso: f1, upper_arm_l: f2 }) &&
			q(cpu) === q({ upper_arm_l: f2 }) &&
			q(await evaluate('f2rFillPicks()')) === q(both),
		q({ none, both, cpu }),
	);

	// A ↻ of the torso that fails: the torso keeps its earlier redraw, shown, pickable and picked.
	await click(
		'#f2rRedrawBody .f2rFill[data-part="torso"] button[aria-label^="Redraw torso again"]',
	);
	await waitFor(
		'f2rFill.fills.length === 3 && f2rFill.fills.every((d) => d.status === "done")',
		15000,
	);
	const kept = (await evaluate(ROWS)).torso;
	ok(
		'a ↻ that fails leaves the earlier redraw shown, pickable and picked, and says it failed',
		kept &&
			kept.on === 'gpu' &&
			!kept.gpuOff &&
			/↻ failed/.test(kept.state) &&
			kept.pics.length === 2 &&
			kept.pics[0].startsWith(NOW_PIC) &&
			kept.pics[1] === '/fx/after.png' &&
			q(await evaluate('f2rFillPicks()')) === q(both),
		q(kept),
	);

	await click('#f2rCreate');
	await waitFor(
		'!document.getElementById("f2rModal").classList.contains("open") && !!rawDoc',
		20000,
	);
	await waitFor(
		'/Rig made from a frame/.test(document.getElementById("alertTitle")?.textContent || "") || /Redrawn on the GPU/.test(document.getElementById("alertMsg").textContent)',
		15000,
	);
	const report = await evaluate('document.getElementById("alertMsg").textContent');
	const sheetBody = seen.sheets[0] ?? {};
	ok(
		'🦴 Create rig sends the picks',
		q(sheetBody.gpu) === q({ torso: f1, upper_arm_l: f2 }),
		q(sheetBody),
	);
	ok(
		'the rig is made, and the report names the parts redrawn on the GPU',
		seen.creates.length === 1 && /Redrawn on the GPU \(🎨\): torso, upper_arm_l/.test(report),
		report.slice(0, 300),
	);
	await evaluate('closeAlert(); true');

	// ✂ Edit cut on the rig just made: its sheet is drawn with the torso's redraw (its stamp). First 🔄
	// Update rig clicked before the redraws are read: it tells the launcher to keep the rig's own.
	current = { torso: f1 };
	fillDelay = 1500;
	await evaluate(`(() => {
		f2r.edit = { dir: selected.dir_b64 || "", stem: irigStem(selected), job: f2r.cut.job, sources: {} };
		f2rModeUi();
		document.getElementById("f2rModal").classList.add("open");
		f2rRenderCut();
		document.getElementById("f2rCreate").click();
		return true;
	})()`);
	await waitFor(
		'!f2r.busy && /Couldn.t update/.test(document.getElementById("alertMsg").textContent)',
		15000,
	);
	const early = seen.sheets[1] ?? {};
	ok(
		'🔄 Update rig before the redraws are read sends none to take, so the launcher keeps the rig’s own',
		'gpu' in early && early.gpu === null,
		q(early.gpu),
	);
	fillDelay = 0;
	await evaluate('closeAlert(); f2rFillReset(null); true');
	const getsBefore = seen.gets.length;
	await evaluate(`(() => {
		f2r.edit = { dir: selected.dir_b64 || "", stem: irigStem(selected), job: f2r.cut.job, sources: {} };
		f2rModeUi();
		document.getElementById("f2rModal").classList.add("open");
		f2rRenderCut();
		return true;
	})()`);
	await waitFor(
		`f2rFill.loaded && f2rFill.fills.length === 3 && document.querySelectorAll("#f2rRedrawBody .f2rFill").length === ${REDRAWN.length}`,
		15000,
	);
	const edit = await evaluate(ROWS);
	const editGet = seen.gets.slice(getsBefore).at(-1) ?? '';
	ok(
		'✂ Edit cut reads the redraws with the rig',
		/stem=Painted/.test(editGet) && /dir=/.test(editGet),
		editGet,
	);
	ok(
		"the part the rig's sheet draws with a redraw is picked; one with none of its own is not",
		edit.torso?.on === 'gpu' && edit.upper_arm_l?.on === 'cpu',
		q(edit),
	);
	await click('#f2rCreate');
	await waitFor(
		'!f2r.busy && /Couldn.t update/.test(document.getElementById("alertMsg").textContent)',
		15000,
	);
	const upd = seen.sheets[2] ?? {};
	ok(
		'🔄 Update rig sends the rig and the picks',
		upd.rig?.stem === RIG && q(upd.gpu) === q({ torso: f1 }) && seen.updates === 2,
		q({ rig: upd.rig, gpu: upd.gpu, updates: seen.updates }),
	);

	// The owner's NellyRigtest frame 80 (2026-12-11): parts that hid nothing since a re-cut stuck on
	// "⚠ earlier cut", GPU off, and ↻ an error every time. hand_l here: a GPU redraw and a patch fill of
	// it made on an earlier cut, the rig drawn with the GPU one, and nothing of it to redraw now.
	const OLD = { status: 'done', cutEtag: '"e0"', redraw: REDRAW, skipped: {}, step: 2, n: 0 };
	const oldPart = { hand_l: { status: 'done', made_px: 900, canvas: 'deadbeefdeadbeef' } };
	fills.push(
		{ ...OLD, fill: 'fill-0000000000aa', job: CUT.job, parts: structuredClone(oldPart) },
		{
			...OLD,
			fill: 'fill-0000000000ab',
			job: CUT.job,
			quality: 'patch',
			parts: structuredClone(oldPart),
		},
	);
	current = { torso: f1, hand_l: 'fill-0000000000aa' };
	await evaluate('closeAlert(); f2rFillReset(null); true');
	await evaluate(`(() => {
		f2r.edit = { dir: selected.dir_b64 || "", stem: irigStem(selected), job: f2r.cut.job, sources: {} };
		f2rModeUi();
		document.getElementById("f2rModal").classList.add("open");
		f2rRenderCut();
		return true;
	})()`);
	const HAND = '#f2rRedrawBody .f2rFill[data-part="hand_l"]';
	await waitFor(
		`f2rFill.loaded && f2rFill.fills.length === 5 && !!f2rFillNowCur() && !f2rFill.nowWait && !!document.querySelector(${q(HAND)})`,
		15000,
	);
	const handRow = `(() => {
		const r = document.querySelector(${q(HAND)}), st = r.querySelector(".f2rFillState");
		return { state: st.textContent, title: st.title, warn: st.classList.contains("warn"),
			buttons: [...r.querySelectorAll(".seg button")].map((b) => b.textContent + (b.classList.contains("on") ? "*" : "")),
			redo: !!r.querySelector(".f2rIcon"),
			pics: [...r.querySelectorAll(".f2rFillPics img")].map((i) => new URL(i.src).pathname) };
	})()`;
	const idle = await evaluate(handRow);
	ok(
		'a part with nothing to redraw as the cut stands shows as current on its CPU fill: no "earlier cut", no redraw of an earlier cut to take, its picture the cut as it stands, why in its tooltip',
		idle.state === 'CPU fill · nothing to redraw' &&
			!idle.warn &&
			q(idle.buttons) === q(['CPU*']) &&
			idle.pics.length === 1 &&
			idle.pics[0].startsWith(NOW_PIC) &&
			idle.title.includes(IDLE.hand_l),
		q(idle),
	);
	const below = await evaluate(`({
		stale: !!document.getElementById("f2rRedrawStale"),
		text: document.querySelector("#f2rRedrawBody").textContent,
	})`);
	ok(
		'… with no ↻ of its own, none in ↻ N, and not listed again below as CPU fill only',
		!idle.redo && !below.stale && !/CPU fill only/.test(below.text),
		q({ redo: idle.redo, ...below }),
	);
	await shot('frame-rig-redraw-idle.png');
	const postsBefore = seen.posts.length;
	await evaluate('f2rNote(""); f2rFillStart(["hand_l"]); true');
	const asked = await evaluate(
		'({ note: document.getElementById("f2rNote").textContent, error: f2rFill.error })',
	);
	ok(
		'a ↻ of it (as ↻ N sent one) is not sent, and says there is nothing to redraw: no error',
		seen.posts.length === postsBefore &&
			asked.error === '' &&
			asked.note.includes('nothing to redraw') &&
			asked.note.includes(`hand_l ${IDLE.hand_l}`),
		q({ posts: seen.posts.length - postsBefore, ...asked }),
	);
	// The parts not made again yet (the page cannot tell): its ↻ goes to atlas-tool, which queues nothing.
	const checksBefore = seen.checks;
	await evaluate('f2rFill.now = null; f2rFillRender(); f2rNote(""); true');
	await click(`${HAND} .f2rIcon`);
	await waitFor(
		`/nothing to redraw/.test(document.getElementById("f2rNote").textContent) && !f2rFill.busy`,
		15000,
	);
	await waitFor('!!f2rFillNowCur() && !f2rFill.nowWait', 5000);
	const answered = await evaluate(
		`({ error: f2rFill.error, fills: f2rFill.fills.length, row: ${handRow} })`,
	);
	ok(
		'… and when the page cannot tell, atlas-tool queues nothing and says why: no error, no redraw listed, the parts made again and the part current on its CPU fill',
		q(seen.posts.at(-1)?.parts) === q(['hand_l']) &&
			answered.error === '' &&
			answered.fills === 5 &&
			seen.checks > checksBefore &&
			answered.row.state === 'CPU fill · nothing to redraw' &&
			!answered.row.redo,
		q({ post: seen.posts.at(-1), checks: seen.checks - checksBefore, ...answered }),
	);
	await evaluate('f2rFillStart(["hand_l", "upper_arm_l"]); true');
	await waitFor(
		'f2rFill.fills.length === 6 && f2rFill.fills.every((d) => d.status === "done")',
		15000,
	);
	ok(
		'a redraw that names it with a part that hides enough redraws that part alone',
		q(seen.posts.at(-1)?.parts) === q(['upper_arm_l']) && !(await evaluate('f2rFill.error')),
		q(seen.posts.at(-1)),
	);
	const told = await evaluate('f2rFillReport({ parts: { hand_l: {}, torso: {} } })');
	ok("the rig's report never sends it to ↻ as out of date", !/out of date/.test(told), told);

	const thrown = pageLog.filter((l) => l.startsWith('[uncaught]'));
	ok('the page threw nothing', thrown.length === 0, thrown.join(' | '));
	ok(
		'no native alert',
		(await evaluate('window.__alerts.length')) === 0,
		await evaluate('window.__alerts.join(" | ")'),
	);
} catch (e) {
	fail++;
	console.log(`  ✗ the harness threw — ${e.message}`);
	console.log(
		await evaluate(
			'JSON.stringify({ note: document.getElementById("f2rNote").textContent, cut: !!f2r.cut, busy: f2r.busy, fill: f2rFill, alert: document.getElementById("alertMsg").textContent })',
		).catch((x) => String(x)),
	);
} finally {
	if (fail) console.log('\npage console:\n  ' + pageLog.slice(0, 40).join('\n  '));
	server.close();
	await browser.close();
}
console.log(
	`\n${fail === 0 ? '✅ PASS' : '✗ FAIL'} — frame to rig, 🎨 Redraw hidden areas ${pass}/${pass + fail}`,
);
process.exit(fail === 0 ? 0 : 1);
