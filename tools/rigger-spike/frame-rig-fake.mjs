// The frame to rig dialog's browser gates' harness (frame-rig-keep-, -undo-, -copy-, -erase-browser):
// the SHIPPED view.html (or a mutant of it) in a real Chromium, against a fake launcher API that stores
// a cut as R2 does — each object with its ETag, served `private, max-age=0, must-revalidate` like
// /api/editor/asset, a re-cut written into the folder it is sent (as atlas-tool does), /edits refusing
// a stale ETag — and a fake tracker that takes a while. The page keeps every picture it loads (as it
// may, until they are collected), so a picture read again through its image cache is the one from
// before. A library: no gate of its own.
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
export const VIEW = join(STATIC, 'rigger/view.html');

const read = (p) => JSON.parse(readFileSync(join(FIX, p), 'utf8'));
export const CUT = read('parts/cut.json');
export const TRACK = read('track.json');
export const CLIP = {
	id: 'nelly',
	name: 'NellyRigtest',
	assetKey: 'c/p/manifests/atlas_manifest_Nelly.json',
	frames: ['f0', 'f1'],
};
/** The frame the clip's kept cut is of, and the best. */
export const KEPT = 1;
/** How long a cut, a save and the clip's track take here. */
export const SLOW = 200;
export const TRACK_MS = 400;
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

/** The shipped page and each mutant of it (a mutant: [what, [[from, to], …]]); those not planted. */
export function plantMutants(mutants) {
	const shipped = readFileSync(VIEW, 'utf8');
	const pages = [shipped];
	const unplanted = [];
	for (const [what, swaps] of mutants) {
		let src = shipped;
		for (const [from, to] of swaps) {
			if (!src.includes(from)) unplanted.push(what);
			src = src.replace(from, to);
		}
		pages.push(src);
	}
	return { pages, unplanted };
}

/** A label map's fingerprint in the page: a rolling hash and how many pixels each label has. */
export const PRINT = `((L) => { let h = 0; const n = {}; for (let i = 0; i < L.length; i++){ h = (h * 31 + L[i]) | 0; n[L[i]] = (n[L[i]] || 0) + 1; } return { h, n }; })`;
export const MEMORY = `${PRINT}(f2r.labels)`;
/** What R2 holds for a job's label map (the open cut's by default), read past every cache. */
export const STORED = (job = 'f2r.cut.job') => `(async () => {
	const r = await fetch("/api/editor/asset?key=" + encodeURIComponent("c/p/rig-from-frame/" + ${job} + "/labels.png"), { cache: "no-store" });
	const im = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none" });
	return ${PRINT}(f2rLabelsOf(im));
})()`;
/**
 * A brush stroke across the middle of part `over` (`again`: where the last stroke went), painted as
 * `as`, `dy` frame pixels lower, Shift held if `shift`, through the stage's own mouse handlers; the
 * label map's fingerprint after it.
 */
export const stroke = ({
	as = 'torso',
	over = 'head',
	dy = 0,
	shift = false,
	again = false,
} = {}) => `(() => {
	document.getElementById("f2rBrush").checked = true;
	const cut = f2r.cut, to = cut.names.indexOf(${JSON.stringify(as)}), part = cut.names.indexOf(${JSON.stringify(over)}), [w] = cut.size;
	document.getElementById("f2rPaint").value = String(to);
	let sx = 0, sy = 0, n = 0;
	f2r.labels.forEach((v, i) => { if (v === part){ sx += i % w; sy += (i / w) | 0; n++; } });
	const cv = document.getElementById("f2rStage"), r = cv.getBoundingClientRect(), b = f2rBox();
	const at = (x, y) => ({ clientX: r.left + (b.x + x * b.k) * r.width / cv.width, clientY: r.top + (b.y + y * b.k) * r.height / cv.height, bubbles: true, shiftKey: ${shift} });
	const [cx, cy] = ${again} ? [window.__strokeAt[0], window.__strokeAt[1] + ${dy}] : [sx / n, sy / n + ${dy}];
	window.__strokeAt = [cx, cy];
	cv.dispatchEvent(new MouseEvent("mousedown", at(cx - 20, cy)));
	for (let k = 0; k <= 20; k++) window.dispatchEvent(new MouseEvent("mousemove", at(cx - 20 + k * 2, cy + (k % 5))));
	window.dispatchEvent(new MouseEvent("mouseup", at(cx + 20, cy)));
	document.getElementById("f2rBrush").checked = false;
	return ${MEMORY};
})()`;
export const KEEP = 'document.getElementById("f2rSave").click(), true';
export const KEPT_NOW =
	'!f2r.busy && !f2rDirty() && !document.getElementById("f2rSave").classList.contains("waiting")';
export const MOVE_KNOB = `(() => { const el = document.getElementById("f2rTol"); el.value = String(Number(el.value) === 0.8 ? 0.9 : 0.8); el.dispatchEvent(new Event("change")); return true; })()`;
export const SEEN = 'fetch("/__seen").then((r) => r.json())';
export const settle = (ms) => new Promise((r) => setTimeout(r, ms));
export const same = (a, b) => !!a && !!b && a.h === b.h;
/** Ctrl+(Shift+)key pressed on the page, the label map after it. */
export const ctrl = (key, shift = false) =>
	`(document.body.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, ctrlKey: true, shiftKey: ${shift}, bubbles: true, cancelable: true })), ${MEMORY})`;
/** A button clicked, the label map after it. */
export const click = (id) => `(document.getElementById(${JSON.stringify(id)}).click(), ${MEMORY})`;
export const SAVE_ON = '!document.getElementById("f2rSave").disabled';
export const STEPS = 'f2rHist.at';
/** What IndexedDB holds for the open cut, read in the page once the writes in flight are done. */
export const DRAFT = `f2rDraft.writing.then(() => f2rDraftDo("readonly", (st) => st.get(f2rDraftKey(f2r.cut.job)))).then((d) => d && { at: d.at, labels: ${MEMORY.replace('f2r.labels', 'd.labels')} })`;
/** 💾, its answer waited for. */
export async function keep(h) {
	await h.evaluate(KEEP);
	await settle(30);
	await h.waitFor(KEPT_NOW, 15000);
}
/** Whether the fake R2 refused a keep (a stale ETag). */
export const refusedBy = async (h) => (await h.evaluate(SEEN)).edits.some((e) => e.refused);
/** The right elbow dragged on the stage (both the brush and the lasso off); where it went. */
export const DRAG = `(() => {
	document.getElementById("f2rBrush").checked = document.getElementById("f2rLasso").checked = false;
	const cv = document.getElementById("f2rStage"), b = f2rBox(), rect = cv.getBoundingClientRect();
	const to = (x, y) => ({ bubbles: true, clientX: rect.left + x * rect.width / cv.width, clientY: rect.top + y * rect.height / cv.height });
	const h = f2rHandles().find((x) => x.kind === "pose" && x.k === 13), x = b.x + h.at[0] * b.w, y = b.y + h.at[1] * b.h;
	cv.dispatchEvent(new MouseEvent("mousedown", to(x, y)));
	window.dispatchEvent(new MouseEvent("mousemove", to(x + 20, y + 8)));
	window.dispatchEvent(new MouseEvent("mouseup", to(x + 20, y + 8)));
	return [...f2r.frame.pose.landmarks[13]];
})()`;

/** The fake launcher, a Chromium on it, and the dialog's moves; `pages[m]` is served at `/?m=m`. */
export async function frameRigHarness({ name, pages }) {
	const esbuild = await import(ESBUILD);
	const out = join(mkdtempSync(join(tmpdir(), `${name}-`)), 'server.mjs');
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

	/** The fake R2: key → { body, type, etag }; `matted`: whether the cuts took a background off. */
	const store = new Map();
	let etagN = 0;
	let matted = false;
	const seen = { cuts: [], edits: [], uploads: [] };
	const put = (key, body, type) => {
		const etag = `"e${++etagN}"`;
		store.set(key, { body: Buffer.isBuffer(body) ? body : Buffer.from(body), type, etag });
		return etag;
	};
	const rootOf = (job) => `c/p/rig-from-frame/${job}`;
	/**
	 * A character sheet's picture, and its cut's one folder per template; the picture's version is its
	 * ETag, bare, which the cut records it was cut from (`picture.json`).
	 */
	const SHEETS = 'c/p/rig-character-sheets/';
	const sheetJob = (name, template) => `cs-${name.replace(/\.png$/, '')}-${template}`;
	const bare = (etag) => String(etag ?? '').replace(/"/g, '');
	const versionOf = (name) => bare(store.get(SHEETS + name)?.etag);
	const writeCut = (job, frame, track, sheet = null, template = CUT.template) => {
		const root = rootOf(job);
		put(`${root}/frame.png`, readFileSync(join(FIX, 'frame.png')), 'image/png');
		if (matted) put(`${root}/source.png`, readFileSync(join(FIX, 'frame.png')), 'image/png');
		put(`${root}/labels.png`, readFileSync(join(FIX, 'parts/labels.png')), 'image/png');
		put(`${root}/track.json`, JSON.stringify(track), 'application/json');
		const clip = sheet ? { id: `character-sheet:${sheet}`, frame: 0 } : { id: CLIP.id, frame };
		const cut = { ...CUT, job, clip, template, ...(matted ? { matte: MATTE } : {}) };
		put(`${root}/cut.json`, JSON.stringify(cut), 'application/json');
		if (sheet)
			put(`${root}/picture.json`, JSON.stringify({ etag: versionOf(sheet) }), 'application/json');
	};
	/** A cut as the launcher answers it: cut.json, its ETag, when R2 last wrote it, its URLs; a sheet's
	 * `stale` once its picture is replaced. */
	const answerOf = (job) => {
		const root = rootOf(job);
		const c = store.get(`${root}/cut.json`);
		const cut = JSON.parse(c.body.toString());
		const v = Date.now().toString(36);
		const u = (n) => `/api/editor/asset?key=${encodeURIComponent(`${root}/${n}`)}&v=${v}`;
		const sheet = cut.clip.id.startsWith('character-sheet:') ? cut.clip.id.slice(16) : null;
		const cutFrom =
			sheet && JSON.parse(store.get(`${root}/picture.json`)?.body.toString() ?? '{}').etag;
		const stale = !!sheet && store.has(SHEETS + sheet) && cutFrom !== versionOf(sheet);
		return {
			...cut,
			root,
			...(sheet
				? { clipId: null, frame: null, characterSheet: sheet, ...(stale ? { stale } : {}) }
				: { clipId: CLIP.id, frame: cut.clip.frame }),
			etag: c.etag,
			saved: c.at,
			urls: {
				frame: u('frame.png'),
				labels: u('labels.png'),
				overlay: u('overlay.png'),
				track: u('track.json'),
				source: u('source.png'),
			},
		};
	};
	const stamp = (key) => {
		store.get(key).at = Date.now();
	};
	const reset = (m) => {
		store.clear();
		matted = m;
		seen.cuts.length = 0;
		seen.edits.length = 0;
		seen.uploads.length = 0;
		writeCut(CUT.job, KEPT, TRACK);
		stamp(`${rootOf(CUT.job)}/cut.json`);
	};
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
				const sheet = body.characterSheet ?? null;
				if (sheet && !store.has(SHEETS + sheet)) return json({ message: 'gone' }, 404);
				// A sheet is cut into its one folder, whatever job the page sends, only when the page holds
				// the cut there and the picture as they are.
				const job = sheet
					? sheetJob(sheet, body.templateId)
					: (body.job ?? `f2r-new-${String(++jobN).padStart(4, '0')}`);
				if (sheet && bare(body.expect) !== bare(store.get(`${rootOf(job)}/cut.json`)?.etag)) {
					seen.refusedCuts = (seen.refusedCuts ?? 0) + 1;
					return json(
						{ message: 'The character sheet was cut elsewhere since this page read it.' },
						409,
					);
				}
				if (sheet && body.picture !== versionOf(sheet))
					return json({ message: "The character sheet's picture was replaced since." }, 409);
				seen.cuts.push({
					sent: body.job ?? null,
					job,
					frame: body.frame,
					clipId: body.clipId,
					sheet,
				});
				writeCut(job, body.frame, body.track, sheet, sheet ? body.templateId : CUT.template);
				stamp(`${rootOf(job)}/cut.json`);
				return json(answerOf(job));
			}
			if (p === '/api/rigger/from-frame' && req.method === 'GET') {
				const one = url.searchParams.get('job');
				if (one) return json({ cut: store.has(`${rootOf(one)}/cut.json`) ? answerOf(one) : null });
				// Each frame's newest cut, newest first, as the route lists them.
				const seenFrames = new Set();
				const cuts = [...store.keys()]
					.filter((k) => k.endsWith('/cut.json'))
					.map((k) => answerOf(k.split('/')[3]))
					.filter((c) => !c.characterSheet)
					.sort((a, b) => b.saved - a.saved)
					.filter((c) => !seenFrames.has(c.frame) && seenFrames.add(c.frame));
				return json({ cuts });
			}
			if (p === '/api/rigger/from-frame/edits') {
				const body = await readBody(req);
				await slow();
				const root = rootOf(body.job);
				const c = store.get(`${root}/cut.json`);
				if (!c) return json({ error: 'That cut is gone.' }, 404);
				if (body.etag !== c.etag) {
					seen.edits.push({ job: body.job, refused: true });
					return json(
						{ error: 'The cut changed since it was opened (re-cut or saved elsewhere).' },
						409,
					);
				}
				const cut = JSON.parse(c.body.toString());
				if (body.names) cut.names = body.names;
				if (Array.isArray(body.props))
					cut.props = body.props.map((x) => ({
						...(cut.props.find((q) => q.name === x.name) ?? { bone: '', px: 0, from: {} }),
						...x,
					}));
				if (typeof body.labels === 'string')
					put(`${root}/labels.png`, Buffer.from(body.labels.split(',')[1], 'base64'), 'image/png');
				cut.edited = new Date().toISOString();
				const etag = put(`${root}/cut.json`, JSON.stringify(cut), 'application/json');
				stamp(`${root}/cut.json`);
				seen.edits.push({
					job: body.job,
					labels: typeof body.labels === 'string',
					sources: body.sources ?? null,
				});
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
			if (p === '/api/rigger/from-frame/character-sheets') {
				if (req.method === 'POST') {
					const { name, replace } = await readBody(req);
					if (store.has(SHEETS + name) && replace !== true)
						return json({ message: `A character sheet ${name} is in the project already.` }, 409);
					return json({ name, url: `/__r2/${SHEETS}${name}` });
				}
				if (req.method === 'DELETE') {
					store.delete(SHEETS + url.searchParams.get('name'));
					return json({ ok: true });
				}
				const asset = (k) => `/api/editor/asset?key=${encodeURIComponent(k)}`;
				const sheets = [...store.keys()]
					.filter((k) => k.startsWith(SHEETS))
					.map((k) => {
						const name = k.slice(SHEETS.length);
						const job = sheetJob(name, url.searchParams.get('templateId'));
						const cut = store.has(`${rootOf(job)}/cut.json`) ? answerOf(job) : null;
						const version = versionOf(name);
						return {
							name,
							url: `${asset(k)}&v=${version}`,
							saved: store.get(k).at ?? 0,
							version,
							cut,
						};
					});
				return json({ sheets });
			}
			// A presigned PUT, straight to the fake R2.
			if (p.startsWith('/__r2/') && req.method === 'PUT') {
				const parts = [];
				for await (const c of req) parts.push(c);
				const key = decodeURIComponent(p.slice('/__r2/'.length));
				put(key, Buffer.concat(parts), req.headers['content-type'] ?? '');
				stamp(key);
				seen.uploads.push({ key, type: req.headers['content-type'] ?? '' });
				return send(200, 'text/plain', '');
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
		name,
		url: 'about:blank',
		args: ['--window-size=1600,1000'],
	});
	const { evaluate, waitFor, send } = browser;

	/**
	 * The page `m` opened (`query`: &matted=1, &keep=1), its new-rig dialog on the clip; `answer`: what
	 * every confirm answers; `noIdb`: a browser without IndexedDB; `holdTrack`: the clip's track lands
	 * only when the gate lets it (`window.__releaseTrack()`).
	 */
	const openDialog = async (
		m,
		query = '',
		{ answer = true, noIdb = false, holdTrack = false } = {},
	) => {
		await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?m=${m}${query}` });
		await waitFor(
			'typeof rawDoc !== "undefined" && document.getElementById("newRigBtn") && typeof f2rWait === "function"',
			30000,
		);
		// A fresh R2 is a fresh browser too: no copy of touch-ups from a run before.
		if (!query.includes('keep'))
			await evaluate(
				'new Promise((r) => { const q = indexedDB.deleteDatabase("iw.rigger.frameToRig"); q.onsuccess = q.onerror = q.onblocked = () => r(true); })',
			);
		await evaluate(`(() => {
			if (${noIdb}) Object.defineProperty(window, "indexedDB", { get(){ throw new Error("no IndexedDB here"); } });
			window.__confirms = [];
			window.__answer = ${answer};
			window.confirm = (x) => (window.__confirms.push(String(x)), window.__answer);
			window.alert = () => {};
			window.__alerts = [];
			showAlert = (x) => window.__alerts.push(String(x));
			// The page keeps every picture it loads, as it may until they are collected.
			window.__held = [];
			const load = f2rLoadImage;
			f2rLoadImage = (u) => load(u).then((im) => (window.__held.push(im), im));
			const TRACK = ${JSON.stringify(TRACK)};
			ensureRiggerMotion = async () => {
				window.RiggerMotion = {
					clipFrames: async () => ({ count: 2, width: 512, height: 512, close(){}, draw(){ const c = document.createElement("canvas"); c.width = c.height = 512; return c; } }),
					// Held (holdTrack) until window.__releaseTrack(), so what lands after it is certain.
					track: () => new Promise((r) => {
						window.__releaseTrack = () => r({ width: 512, height: 512, frames: [TRACK, TRACK] });
						if (!${holdTrack}) setTimeout(window.__releaseTrack, ${TRACK_MS});
					}),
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
	};
	/** ↺ Reuse: the kept cut opened. */
	const reuse = async () => {
		await waitFor(
			'document.getElementById("f2rReuse").style.display !== "none" && !f2r.busy',
			15000,
		);
		await evaluate('document.getElementById("f2rReuse").click(), true');
		await waitFor('!!f2r.cut && !f2r.busy', 15000);
	};
	/** The open cut's copy of unkept touch-ups written (or dropped), whatever was pending. */
	const drafted = async () => {
		await waitFor('!f2rDraft.timer', 15000);
		await evaluate('f2rDraft.writing.then(() => true)');
	};
	/** The clip's track landed. */
	const tracked = () => waitFor('!!f2r.scores && !f2r.tracking', 15000);
	return {
		...browser,
		seen,
		openDialog,
		reuse,
		drafted,
		tracked,
		close: async () => {
			await browser.close();
			server.close();
		},
	};
}

/**
 * A gate: each section `[name, (h, m, ok) => …]` in turn on the shipped page, each opening the page
 * it needs; then each mutant `[what, swaps, sections]` on only the sections named, which must turn a
 * check red (its run stops at the first), so a runner's few cores keep the gate in its time. Prints
 * each check and exits 0 only when all hold.
 */
export async function runGate({ name, mutants, sections }) {
	const { pages, unplanted } = plantMutants(mutants);
	const known = new Set(sections.map(([s]) => s));
	const orphans = mutants.filter(([, , on]) => !on || !on.length || on.some((s) => !known.has(s)));
	const h = await frameRigHarness({ name, pages });
	class Red extends Error {}
	const run = async (m, only) => {
		const checks = [];
		const ok = (what, cond, detail) => {
			checks.push({ name: what, ok: !!cond, detail });
			if (process.env.DEBUG)
				console.log(`    [${m}] ${cond ? 'ok' : 'NO'} ${what}${cond ? '' : ` — ${detail}`}`);
			if (only && !cond) throw new Red(what);
		};
		for (const [s, section] of sections) if (!only || only.includes(s)) await section(h, m, ok);
		return checks;
	};
	let fail = 0;
	try {
		for (const what of unplanted) {
			console.log(`  ✗ mutant not planted: ${what}`);
			fail++;
		}
		for (const [what] of orphans) {
			console.log(`  ✗ mutant names no section it runs in: ${what}`);
			fail++;
		}
		const before = h.pageLog.length;
		for (const c of await run(0, null)) {
			if (!c.ok) fail++;
			console.log(`  ${c.ok ? '✓' : '✗'} ${c.name}${c.ok ? '' : ` — ${c.detail}`}`);
		}
		const thrown = h.pageLog.slice(before).filter((l) => l.startsWith('[uncaught]'));
		if (thrown.length) fail++;
		console.log(
			`  ${thrown.length ? '✗' : '✓'} the page threw nothing${thrown.length ? ` — ${thrown.slice(0, 3).join(' | ')}` : ''}`,
		);
		for (let i = 0; i < mutants.length; i++) {
			if (unplanted.includes(mutants[i][0]) || orphans.includes(mutants[i])) continue;
			let red = false;
			try {
				red = (await run(i + 1, mutants[i][2])).some((c) => !c.ok);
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
		await h.close();
	}
	console.log(`\n${fail === 0 ? '✅ PASS' : `✗ FAIL (${fail})`}`);
	process.exit(fail === 0 ? 0 : 1);
}
