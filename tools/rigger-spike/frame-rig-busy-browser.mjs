// Browser gate for frame to rig's waits (docs/design/frame-to-rig.md): every wait in the dialog shows
// the Rigger's round spinner (`.spin`, the one the 3D bake shows) and what it waits for in the
// dialog's bar, on the button that started it (disabled meanwhile), and is gone once it ends, on
// success and on error alike. On the SHIPPED view.html in a real Chromium against a fake launcher API
// that answers slowly (the clip's kept cut is atlas-tool's committed fixture cut). Checked:
//  - picking the clip: the strip and the Parts list wait for the frames tracked and scored (the
//    tracker loads slowly here, and fails), and stop waiting when that ends; meanwhile, with ✂ Edit
//    cut's modules picker in the clip row, the stage keeps half the window and the clip select, the
//    note and the busy text their width;
//  - ✂ Re-cut (a slow cut): the button spins and is disabled, the bar says it cuts; once the cut
//    lands, neither; a cut that fails the same, the error shown; with the GPU asked for, the bar says
//    the GPU takes the background off;
//  - 🦴 Create rig (a slow sheet, refused): the button spins until the refusal;
//  - 🎨 Redraw hidden areas: the bar while the redraw is queued, then each part's row while its pass
//    runs, and none once it is redrawn; High detail the same, the bar saying so, the row with its
//    pass (2/3) while the passes run; 🧵 Patch fill the same, the bar saying so, the row while it
//    is patched;
//  - ✂ Edit cut: its button spins and is disabled until the dialog is open on the rig's cut;
//  - each page mutant (a wait never cleared, the cut not shown as a wait, a failed cut leaving its
//    spinner, the strip not waiting, a running redraw or a part being patch-filled with no spinner,
//    the button left enabled, High detail's, the patch fill's or the GPU's wait not saying so) turns
//    a check red, in the same browser;
//  - the page threw nothing.
//   node tools/rigger-spike/frame-rig-busy-browser.mjs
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
		'a wait never cleared',
		[['if (!f2rWaits.delete(key)) return;', 'if (!f2rWaits.has(key)) return;']],
	],
	[
		'the cut not shown as a wait',
		[
			[
				'const unwait = f2rWait(background === "gpu" ? ',
				'const unwait = () => {}; ((x) => x)(background === "gpu" ? ',
			],
		],
	],
	[
		'a failed cut leaving its spinner on',
		[
			['    unwait();\n    $("#f2rCut").disabled = false;', '    $("#f2rCut").disabled = false;'],
			[
				'    const taken = await f2rApplyPlan();\n',
				'    const taken = await f2rApplyPlan();\n    unwait();\n',
			],
		],
	],
	[
		'the strip not waiting for its frames',
		[['strip.appendChild(f2rWaitRow("loading the clip\'s frames…"));', 'void 0;']],
	],
	[
		'a running redraw with no spinner',
		[['if (waiting) st.prepend(f2rSpin());', 'if (waiting) void 0;']],
	],
	[
		'the button that started a wait left enabled',
		[
			[
				'if (btn){ btn.disabled = true; btn.classList.add("waiting");',
				'if (btn){ btn.classList.add("waiting");',
			],
		],
	],
	[
		"High detail's queueing not saying so",
		[['(quality === "detail" ? "High detail " : "")', '""']],
	],
	[
		"the GPU's wait not saying so",
		[['"taking the background off on the GPU, then cutting…"', '"cutting the frame…"']],
	],
	[
		'a part being patch-filled with no spinner',
		[['waiting ||= p.rec.status === "queued";', 'waiting ||= false;']],
	],
	[
		"the patch fill's queueing not saying so",
		[['"queueing the patch fill…"', '"queueing the redraw on the GPU…"']],
	],
	[
		'the clip row as it shipped: one line, a module select at the global select width (100%)',
		[
			['#f2rTop { display:flex; flex-wrap:wrap;', '#f2rTop { display:flex; flex-wrap:nowrap;'],
			['#f2rTop .f2rModule {', '#f2rTop .f2rModuleGone {'],
			['id="f2rClip" style="flex:1;min-width:160px;"', 'id="f2rClip" style="flex:1;min-width:0;"'],
			[
				'style="flex:2;min-width:200px;white-space:normal;"',
				'style="flex:2;min-width:0;white-space:normal;"',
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
const out = join(mkdtempSync(join(tmpdir(), 'frame-rig-busy-')), 'server.mjs');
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
const URLS = {
	frame: '/fx/frame.png',
	labels: '/fx/labels.png',
	overlay: '/fx/frame.png',
	track: '/fx/track.json',
};
/** How each slow route answers: ms, and whether a cut fails. */
const SLOW = 700;
let cutFails = false;
let fill = null;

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
const slow = () => new Promise((r) => setTimeout(r, SLOW));
const server = createServer(async (req, res) => {
	const url = new URL(req.url, 'http://x');
	const p = url.pathname;
	const send = (code, type, body) => {
		res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
		res.end(body);
	};
	const json = (v, code = 200) => send(code, MIME['.json'], JSON.stringify(v));
	try {
		if (p === '/') {
			cutFails = false;
			fill = null;
			return send(200, MIME['.html'], pages[Number(url.searchParams.get('m') || 0)]);
		}
		if (p === '/__ctl') {
			cutFails = url.searchParams.get('fail') === '1';
			return json({ ok: true });
		}
		if (p === '/fx/frame.png') return send(200, 'image/png', readFileSync(join(FIX, 'frame.png')));
		if (p === '/fx/labels.png')
			return send(200, 'image/png', readFileSync(join(FIX, 'parts/labels.png')));
		if (p === '/fx/track.json') return json(TRACK);
		if (p === '/api/rigger/templates') return json({ templates: S.rigTemplateList() });
		if (p === '/api/editor/flipbooks') return json({ clips: [CLIP] });
		if (p === '/api/rigger/from-frame' && req.method === 'POST') {
			const body = await readBody(req);
			await slow();
			if (cutFails) return json({ message: 'the cut service answered 502' }, 502);
			return json({
				...CUT,
				job: body.job ?? CUT.job,
				clipId: CLIP.id,
				frame: body.frame,
				etag: '"c1"',
				urls: URLS,
			});
		}
		if (p === '/api/rigger/from-frame' && req.method === 'GET')
			return json({
				cuts: [
					{
						...CUT,
						root: `c/p/rig-from-frame/${CUT.job}`,
						clipId: CLIP.id,
						frame: KEPT,
						etag: '"c1"',
						saved: Date.parse('2026-12-01T09:00:00Z'),
						urls: URLS,
					},
				],
			});
		if (p === '/api/rigger/from-frame/sheet') {
			await readBody(req);
			await slow();
			return json(
				{ message: 'a rig named "Taken" already exists (names are case-insensitive)' },
				409,
			);
		}
		if (p === '/api/rigger/from-frame/fill' && req.method === 'POST') {
			const body = await readBody(req);
			await slow();
			// High detail: a pass per hidden area, three for the torso here. 🧵 Patch fill: no GPU pass.
			const detail = body.quality === 'detail';
			const patch = body.quality === 'patch';
			fill = {
				fill: patch ? 'fill-000000000003' : detail ? 'fill-000000000002' : 'fill-000000000001',
				job: body.job,
				status: 'queued',
				quality: patch ? 'patch' : detail ? 'detail' : 'standard',
				cutEtag: body.etag,
				parts: {
					torso: { status: 'queued', made_px: 4000, ...(detail ? { passes: 3, crop: 0 } : {}) },
				},
				skipped: {},
				step: 0,
			};
			return json({ fill: { ...fill, urls: { torso: { before: '/fx/frame.png' } } } });
		}
		if (p === '/api/rigger/from-frame/fill') {
			// Each read moves the job on: Standard is done at once; High detail runs its second pass
			// (crop 1 of 3), then is done; a patch fill is patching its part, then is done.
			if (fill) {
				fill.step++;
				const running = (fill.quality === 'detail' || fill.quality === 'patch') && fill.step === 1;
				Object.assign(fill, {
					status: running ? 'running' : 'done',
					parts: {
						torso: running
							? fill.quality === 'patch'
								? { status: 'queued', made_px: 4000 }
								: { status: 'submitted', made_px: 4000, passes: 3, crop: 1 }
							: {
									status: 'done',
									made_px: 4000,
									...(fill.quality === 'detail' ? { passes: 3, crop: 3 } : {}),
								},
					},
				});
			}
			return json({
				fills: fill
					? [{ ...fill, urls: { torso: { before: '/fx/frame.png', after: '/fx/labels.png' } } }]
					: [],
				current: {},
			});
		}
		if (p === '/api/rigger/save' && req.method === 'GET')
			return json({ ok: true, projectKey: 'p', etag: null });
		if (p === '/api/rigger/text' && req.method === 'GET') return send(404, 'text/plain', 'none');
		if (p === '/rig-viewer/skeletons')
			return json({ client: 'c', project: 'p', root: 'c/p/spines', skeletons: [] });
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
	name: 'frame-rig-busy',
	url: 'about:blank',
	args: ['--window-size=1600,1000'],
});
const { evaluate, waitFor, send, pageLog } = browser;

/** What the dialog shows of its waits, read in the same task as the click that started one. */
const WAITS = `(() => {
	const bar = document.getElementById("f2rBusy");
	const on = (id) => { const b = document.getElementById(id); return { spin: b.classList.contains("waiting"), disabled: b.disabled }; };
	return {
		bar: !!bar && getComputedStyle(bar).display !== "none" && !!bar.querySelector(".spin"),
		text: document.getElementById("f2rBusyText").textContent,
		strip: !!document.querySelector("#f2rStrip .spin"), parts: !!document.querySelector("#f2rParts .spin"),
		redraw: !!document.querySelector("#f2rRedrawBody .spin"), rows: document.querySelectorAll("#f2rRedrawBody .f2rFillState .spin").length,
		cut: on("f2rCut"), create: on("f2rCreate"), edit: on("editCutBtn"),
	};
})()`;
const idle = (w) =>
	!w.bar && !w.strip && !w.parts && !w.redraw && !w.cut.spin && !w.create.spin && !w.edit.spin;

/** The whole run on page `m` (0 the shipped one): each check's name and whether it held. */
async function scenario(m) {
	const checks = [];
	const ok = (name, cond, detail) => {
		checks.push({ name, ok: !!cond, detail });
		if (process.env.DEBUG)
			console.log(`    [${m}] ${cond ? 'ok' : 'NO'} ${name}${cond ? '' : ` — ${detail}`}`);
	};
	const q = JSON.stringify;
	await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?m=${m}` });
	await waitFor(
		'typeof rawDoc !== "undefined" && document.getElementById("newRigBtn") && typeof f2rWait === "function"',
		30000,
	);
	await evaluate(`(() => {
		window.__alerts = [];
		// Standard first (High detail is the remembered choice of the run before, in this browser).
		f2rFillQualitySet("standard");
		window.alert = (x) => window.__alerts.push(String(x));
		window.confirm = () => true;
		showAlert = (x) => window.__alerts.push(String(x));
		// The tracker takes a while to load here, then fails: the dialog is cut from the kept cut.
		ensureRiggerMotion = () => new Promise((r) => setTimeout(() => r(false), ${SLOW}));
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

	const tracking = await evaluate(`(() => {
		const s = document.getElementById("f2rClip"); s.value = "nelly"; s.dispatchEvent(new Event("change"));
		return ${WAITS};
	})()`);
	ok(
		'picking the clip: the strip and the Parts list wait for its frames, the bar says so',
		tracking.strip && tracking.parts && tracking.bar && /frames/.test(tracking.text),
		q(tracking),
	);
	const layout = await evaluate(`(() => {
		const keep = { edit: f2r.edit, tpl: f2r.tpl, modules: f2r.modules };
		const tpl = newRigTemplates.find((t) => t.modules && t.modules.length);
		Object.assign(f2r, { edit: { stem: "x" }, tpl, modules: {} });
		f2rModulesUi();
		const note = document.getElementById("f2rNote"), was = note.textContent;
		note.textContent = "the cut was touched up or re-cut since this rig was made: 🔄 Update rig makes the parts from it as it is now";
		const box = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
		const out = { win: innerHeight, modules: document.querySelectorAll("#f2rModules .f2rModule").length, clip: box("#f2rClip"),
			note: box("#f2rNote"), busy: box("#f2rBusy"), stage: box("#f2rModal .wsStage") };
		note.textContent = was;
		Object.assign(f2r, keep);
		f2rModulesUi();
		return out;
	})()`);
	ok(
		'with the modules picker shown and the clip loading: the stage keeps half the window, the clip select, the note and the busy text their width',
		layout.modules > 0 &&
			layout.stage.h >= layout.win / 2 &&
			layout.clip.w >= 100 &&
			layout.note.w >= 100 &&
			layout.note.h <= 60 &&
			layout.busy.w >= 100,
		q(layout),
	);
	await waitFor(
		'!f2r.tracking && f2r.kept.length > 0 && document.getElementById("f2rReuse").style.display !== "none"',
		15000,
	);
	const tracked = await evaluate(WAITS);
	ok(
		'…and stops waiting once the frames are read (here, the tracker failing)',
		idle(tracked),
		q(tracked),
	);

	await evaluate('document.getElementById("f2rReuse").click(), true');
	await waitFor('!!f2r.cut && !f2r.busy', 15000);
	const cutting = await evaluate(`(document.getElementById("f2rCut").click(), ${WAITS})`);
	ok(
		'✂ Re-cut, a slow cut: its button spins and is disabled, the bar says it cuts',
		cutting.cut.spin && cutting.cut.disabled && cutting.bar && /cutting/.test(cutting.text),
		q(cutting),
	);
	await waitFor('!f2r.busy', 15000);
	const cut = await evaluate(WAITS);
	ok(
		'…and once the cut lands, nothing spins and the button is enabled',
		idle(cut) && !cut.cut.disabled,
		q(cut),
	);

	await evaluate('fetch("/__ctl?fail=1").then(() => true)');
	const failing = await evaluate(`(document.getElementById("f2rCut").click(), ${WAITS})`);
	await waitFor('!f2r.busy', 15000);
	const failed = await evaluate(`({ ...${WAITS}, alerts: window.__alerts.slice() })`);
	ok(
		'a cut that fails: it spins while it runs, then the error is shown and nothing spins',
		failing.cut.spin &&
			failing.bar &&
			idle(failed) &&
			!failed.cut.disabled &&
			failed.alerts.some((a) => /Couldn't cut/.test(a)),
		q({ failing, failed }),
	);
	await evaluate('fetch("/__ctl?fail=0").then(() => true)');

	const gpu = await evaluate(
		`(f2rBackground = () => "gpu", document.getElementById("f2rCut").click(), ${WAITS})`,
	);
	await waitFor('!f2r.busy', 15000);
	ok(
		'with the GPU asked for, the bar says the GPU takes the background off while it cuts',
		gpu.cut.spin && /GPU/.test(gpu.text) && idle(await evaluate(WAITS)),
		q(gpu),
	);

	// 🦴 asks about the open rig first (`await confirmLeaveRig`, answered at once here, none being
	// open), so its spinner starts a microtask after the click: read it a task later.
	const creating = await evaluate(
		`(async () => { document.getElementById("f2rName").value = "Taken"; document.getElementById("f2rCreate").click(); await new Promise((r) => setTimeout(r)); return ${WAITS}; })()`,
	);
	await waitFor('!f2r.busy', 15000);
	const created = await evaluate(WAITS);
	ok(
		'🦴 Create rig (a slow sheet, refused): the button spins until the answer, then nothing does',
		creating.create.spin &&
			creating.create.disabled &&
			/making the rig/.test(creating.text) &&
			idle(created),
		q({ creating, created }),
	);

	const queueing = await evaluate(`(() => {
		document.getElementById("f2rRedraw").open = true;
		const b = [...document.querySelectorAll("#f2rRedrawBody button")].find((x) => x.textContent === "🎨");
		b.click();
		return ${WAITS};
	})()`);
	await waitFor('!f2rFill.busy', 15000);
	const running = await evaluate(WAITS);
	ok(
		"🎨 Redraw: the bar while it is queued, then the part's row while its pass runs",
		/queueing the redraw/.test(queueing.text) &&
			queueing.bar &&
			running.rows === 1 &&
			running.redraw,
		q({ queueing, running }),
	);
	await evaluate('(clearTimeout(f2rFill.timer), f2rFillLoad(), true)');
	await waitFor('f2rFill.fills.length > 0 && f2rFill.fills[0].status === "done"', 15000);
	const redrawn = await evaluate(WAITS);
	ok(
		'…and once the part is redrawn, its row spins no more',
		redrawn.rows === 0 && !redrawn.redraw,
		q(redrawn),
	);

	const detail = await evaluate(`(() => {
		[...document.querySelectorAll("#f2rRedrawBody .f2rQuality button")].find((x) => x.textContent === "High detail").click();
		[...document.querySelectorAll("#f2rRedrawBody button")].find((x) => x.textContent === "🎨").click();
		return ${WAITS};
	})()`);
	await waitFor('!f2rFill.busy', 15000);
	await evaluate('(clearTimeout(f2rFill.timer), f2rFillLoad(), true)');
	await waitFor('f2rFill.fills.length === 1 && f2rFill.fills[0].status === "running"', 15000);
	const passing = await evaluate(
		`({ ...${WAITS}, row: (document.querySelector("#f2rRedrawBody .f2rFillState") || {}).textContent || "" })`,
	);
	ok(
		"🎨 High detail: the bar says it queues High detail, then the part's row spins with its pass while the passes run",
		/queueing the High detail redraw/.test(detail.text) &&
			detail.bar &&
			passing.rows === 1 &&
			/2\/3/.test(passing.row),
		q({ detail, passing }),
	);
	await evaluate('(clearTimeout(f2rFill.timer), f2rFillLoad(), true)');
	await waitFor('f2rFill.fills.length === 1 && f2rFill.fills[0].status === "done"', 15000);
	const detailed = await evaluate(WAITS);
	ok(
		'…and once its last pass is done, nothing spins',
		detailed.rows === 0 && !detailed.redraw,
		q(detailed),
	);

	const patching = await evaluate(`(() => {
		[...document.querySelectorAll("#f2rRedrawBody button")].find((x) => x.textContent === "🧵").click();
		return ${WAITS};
	})()`);
	await waitFor('!f2rFill.busy', 15000);
	await evaluate('(clearTimeout(f2rFill.timer), f2rFillLoad(), true)');
	await waitFor('f2rFill.fills.length === 1 && f2rFill.fills[0].status === "running"', 15000);
	const patchRun = await evaluate(
		`({ ...${WAITS}, row: (document.querySelector("#f2rRedrawBody .f2rFillState") || {}).textContent || "" })`,
	);
	ok(
		"🧵 Patch fill: the bar says it queues the patch fill, then the part's row spins while it is patched",
		/queueing the patch fill/.test(patching.text) &&
			patching.bar &&
			patchRun.rows === 1 &&
			/patching/.test(patchRun.row),
		q({ patching, patchRun }),
	);
	await evaluate('(clearTimeout(f2rFill.timer), f2rFillLoad(), true)');
	await waitFor('f2rFill.fills.length === 1 && f2rFill.fills[0].status === "done"', 15000);
	const patched = await evaluate(WAITS);
	ok('…and once it is patched, nothing spins', patched.rows === 0 && !patched.redraw, q(patched));

	const opening = await evaluate(`(() => {
		closeFrameToRig();
		const b = document.getElementById("editCutBtn"); b.style.display = ""; b.disabled = false;
		openEditCutNow = () => new Promise((r) => setTimeout(r, ${SLOW}));
		window.__edit = openEditCut();
		return ${WAITS};
	})()`);
	await evaluate('window.__edit.then(() => true)');
	const opened = await evaluate(WAITS);
	ok(
		'✂ Edit cut: its button spins and is disabled until the dialog is open on the cut, then neither',
		opening.edit.spin && opening.edit.disabled && !opened.edit.spin && !opened.edit.disabled,
		q({ opening, opened }),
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
