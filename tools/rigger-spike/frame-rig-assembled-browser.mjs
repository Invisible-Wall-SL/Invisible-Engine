// Browser gate for frame to rig's ◧ Assembled stage on a whole body (docs/design/frame-to-rig.md §12
// F2h, F2k): the SHIPPED view.html in a real Chromium against a fake launcher API whose clip has kept
// cuts of Full body with face, made from atlas-tool's squatting fixture
// (services/atlas-tool/fixtures/rig_from_frame_squat/, drawn for the gates, cut as it was drawn).
// Frame 10 is the fixture; frame 44 draws it turned 12° about the picture's middle at 0.85 its size,
// its colours inverted, so a part drawn from there can be told from this frame's and must be turned,
// scaled and moved back onto this frame's joints. Checked, the cut open on frame 10:
//  - legs from frame 44 (the owner's NellyRigtest cut: thigh_r and shin_r from another frame): drawn
//    where this frame draws them, outlined in frame 44's colour, nothing hatched under them, tagged at
//    their middles; the parts this frame keeps are its own pixels;
//  - the pelvis (turned with the hips' line) and a foot (along ankle → toe) from frame 44 likewise;
//  - frame 45 has the right hip and knee untracked: its thigh is still drawn, unturned, its middle on
//    this frame's thigh's;
//  - frame 46's neck is a 7 px sliver (the head over it): the stage shows this frame's neck, with no
//    stray patch and nothing hatched;
//  - frame 47 draws the right thigh 1.3 times as long: the shin and the foot move down the leg by what
//    it gains (the arms' chain, F2h);
//  - the strip names each frame by number beside its score: frame 44's number on its colour (the
//    thigh's chip's), the picked frame's on the accent, ★ / ✂ in the picture's corner, every frame as
//    wide as its picture; the tooltips say which frame is picked and which lends; the thigh's chip
//    scrolls the strip to frame 44 and flashes it;
//  - the page threw nothing; each page mutant turns a check red.
//   node tools/rigger-spike/frame-rig-assembled-browser.mjs [--png <dir>] [--no-mutants]
//   F2R_HTML=<file> serves that page instead of view.html (no mutants): with --png, the stage it shows.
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
const VIEW = join(STATIC, 'rigger/view.html');
const FIX = fileURLToPath(new URL('services/atlas-tool/fixtures/rig_from_frame_squat/', ROOT));
const PNG = process.argv.includes('--png') ? process.argv[process.argv.indexOf('--png') + 1] : null;
const sharp = createRequire(join(APP, 'package.json'))('sharp');

/** Page mutants: [what, [[from, to], …], the sections they run in]. */
const MUTANTS = [
	[
		'the legs left out of the limbs (placed by their middles, unturned)',
		[
			[
				'  { parts: ["thigh_", "shin_", "foot_"], l: [24, 26, 28, 32], r: [23, 25, 27, 31] },\n',
				'',
			],
		],
		['legs'],
	],
	[
		'the foot left out of its leg',
		[
			[
				'{ parts: ["thigh_", "shin_", "foot_"], l: [24, 26, 28, 32], r: [23, 25, 27, 31] }',
				'{ parts: ["thigh_", "shin_"], l: [24, 26, 28], r: [23, 25, 27] }',
			],
		],
		['pelvis-foot'],
	],
	[
		"the pelvis not turned with the hips' line",
		[['pelvis: [hips, at(P, 23)], ', '']],
		['pelvis-foot'],
	],
	[
		'a part with no joints kept at its pixels in that frame',
		[
			[
				'o.map = a && b ? { a: [a[0] + d[0], a[1] + d[1]], b, c: 1, s: 0, k } : { a: d, b: [0, 0], c: 1, s: 0, k: 1 };',
				'o.map = { a: [0, 0], b: [0, 0], c: 1, s: 0, k: 1 };',
			],
		],
		['unjointed'],
	],
	[
		'a sliver drawn from its frame',
		[['(theirs ? theirs[2] : 0) * scaleOf(src) ** 2 < F2R_SLIVER * mine[p.name][2]', 'false']],
		['sliver'],
	],
	[
		'a leg not chained (the shin stays where this frame draws it)',
		[['if (end && n < limb.parts.length - 1) d = end;', 'void end;']],
		['chain'],
	],
	['the frame numbers left out of the strip', [['num.textContent = String(i);', '']], ['strip']],
	[
		"a lending frame's number not on its colour",
		[['if (parts.length) num.style.background = colour;', 'void colour;']],
		['strip'],
	],
	[
		"the picked frame's number not on the accent",
		[
			[
				'num.className = "f2rNum" + (i === f2r.sel ? " sel" : parts.length ? " lent" : "");',
				'num.className = "f2rNum" + (parts.length ? " lent" : "");',
			],
		],
		['strip'],
	],
	[
		"the picked frame's tooltip not saying so",
		[['if (i === f2r.sel) tip.push("▣ the picked frame: the cut is made from it");', '']],
		['strip'],
	],
	['a kept cut not marked ✂', [['if (kept) marks.append("✂");', '']], ['strip']],
	[
		"a part's chip not going to its frame",
		[['if (f2r.pickFor) f2rGotoFrame(f2rFrameOf(part));', '']],
		['strip'],
	],
	[
		"a part's chip flashing its frame without scrolling to it",
		[['d.scrollIntoView({ block: "nearest", inline: "center" });', '']],
		['strip'],
	],
];

// ---- the fixture's cuts ----------------------------------------------------------------------------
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
const FRAME = await sharp(join(FIX, 'frame.png')).ensureAlpha().raw().toBuffer();

const TURN = 12;
const SIZE = 0.85;
const [cs, sn] = [Math.cos((TURN * Math.PI) / 180), Math.sin((TURN * Math.PI) / 180)];
/** Frame 44's picture of frame 10's point (pixels). */
const there = ([x, y]) => {
	const [dx, dy] = [x - W / 2, y - H / 2];
	return [W / 2 + SIZE * (cs * dx - sn * dy), H / 2 + SIZE * (sn * dx + cs * dy)];
};
/** Frame 44's picture: each pixel the frame's under it (`map`: its value then), `fill` off it. */
function warp(src, channels, fill, map = (v) => v) {
	const out = Buffer.alloc(W * H * channels, fill);
	for (let y = 0; y < H; y++)
		for (let x = 0; x < W; x++) {
			const [dx, dy] = [x + 0.5 - W / 2, y + 0.5 - H / 2];
			const sx = Math.floor(W / 2 + (cs * dx + sn * dy) / SIZE);
			const sy = Math.floor(H / 2 + (-sn * dx + cs * dy) / SIZE);
			if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
			for (let k = 0; k < channels; k++)
				out[(y * W + x) * channels + k] = map(src[(sy * W + sx) * channels + k], k);
		}
	return out;
}
/** Frame 10's track as frame 44 draws it; the right knee `reach` times as far from the hip first. */
function trackThere(reach = 1) {
	const out = structuredClone(TRACK);
	const P = out.pose.landmarks;
	const by = [0, 1].map((n) => (P[25][n] - P[23][n]) * (reach - 1));
	for (const j of [25, 27, 29, 31]) P[j] = [P[j][0] + by[0], P[j][1] + by[1], ...P[j].slice(2)];
	const turn = ([x, y, ...z]) => {
		const [u, v] = there([x * W, y * H]);
		return [u / W, v / H, ...z];
	};
	out.pose.landmarks = P.map(turn);
	out.face = { ...out.face, landmarks: out.face.landmarks.map(turn) };
	out.hands = out.hands.map((h) => ({ ...h, landmarks: h.landmarks.map(turn) }));
	return out;
}
const png = (raw, channels) =>
	sharp(raw, { raw: { width: W, height: H, channels } })
		.png()
		.toBuffer();
const LABELS44 = warp(LABELS, 1, 255);
// Frame 46: the head over the neck but for a 7 px sliver at its foot.
const NECK = ORDER.indexOf('neck');
const neck46 = [...LABELS44.keys()].filter((i) => LABELS44[i] === NECK);
const keep46 = new Set(neck46.sort((a, b) => b - a).slice(0, 7));
const LABELS46 = Buffer.from(
	LABELS44.map((v, i) => (v === NECK && !keep46.has(i) ? ORDER.indexOf('head') : v)),
);
const FRAME44 = await png(
	warp(FRAME, 4, 0, (v, k) => (k < 3 ? 255 - v : v)),
	4,
);
const unjointed = trackThere();
unjointed.pose.landmarks[23] = null;
unjointed.pose.landmarks[25] = null;
const job = (f) => `f2r-squat-${String(f).padStart(4, '0')}`;
const pxOf = (labels) =>
	ORDER.map((name, k) => ({ name, px: labels.reduce((s, v) => s + (v === k ? 1 : 0), 0) }));
/** Each kept cut: its frame's picture, label map and track; frame 10's takes the legs from 44. */
const KEPT = [
	{
		frame: 10,
		img: await png(FRAME, 4),
		labels: LABELS,
		track: TRACK,
		sources: { thigh_r: job(44), shin_r: job(44) },
	},
	{ frame: 44, img: FRAME44, labels: LABELS44, track: trackThere() },
	{ frame: 45, img: FRAME44, labels: LABELS44, track: unjointed },
	{ frame: 46, img: FRAME44, labels: LABELS46, track: trackThere() },
	{ frame: 47, img: FRAME44, labels: LABELS44, track: trackThere(1.3) },
];
const FILES = new Map();
const RECORDS = [];
for (const [n, c] of KEPT.entries()) {
	const j = job(c.frame);
	FILES.set(`/fx/${j}/frame.png`, ['image/png', c.img]);
	FILES.set(`/fx/${j}/labels.png`, ['image/png', await png(Buffer.from(c.labels), 1)]);
	FILES.set(`/fx/${j}/track.json`, ['application/json', JSON.stringify(c.track)]);
	RECORDS.push({
		version: 1,
		job: j,
		template: 'full-body-face',
		size: [W, H],
		names: ORDER,
		background: 255,
		neck: true,
		parts: pxOf(c.labels),
		props: [],
		...(c.sources ? { sources: c.sources } : {}),
		root: `c/p/rig-from-frame/${j}`,
		clipId: 'squat',
		frame: c.frame,
		etag: `"k${n}"`,
		// Frame 10's the newest: ↺ Reuse offers it.
		saved: Date.parse('2026-12-02T10:00:00Z') - n * 60_000,
		urls: {
			frame: `/fx/${j}/frame.png`,
			labels: `/fx/${j}/labels.png`,
			overlay: `/fx/${j}/frame.png`,
			track: `/fx/${j}/track.json`,
		},
	});
}
const CLIP = {
	id: 'squat',
	name: 'SquatRigtest',
	assetKey: 'c/p/manifests/atlas_manifest_Squat.json',
	frames: Array.from({ length: 48 }, (_, i) => `f${i}`),
};

// ---- the fake launcher ------------------------------------------------------------------------------
const esbuild = await import(ESBUILD);
const out = join(mkdtempSync(join(tmpdir(), 'frame-rig-assembled-')), 'server.mjs');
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

const base = readFileSync(process.env.F2R_HTML || VIEW, 'utf8');
const mutants = process.env.F2R_HTML || process.argv.includes('--no-mutants') ? [] : MUTANTS;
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
const server = createServer((req, res) => {
	const url = new URL(req.url, 'http://x');
	const p = url.pathname;
	const send = (code, type, body) => {
		res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
		res.end(body);
	};
	const json = (v, code = 200) => send(code, MIME['.json'], JSON.stringify(v));
	try {
		if (p === '/') return send(200, MIME['.html'], pages[Number(url.searchParams.get('m') || 0)]);
		if (FILES.has(p)) return send(200, ...FILES.get(p));
		if (p === '/api/rigger/templates') return json({ templates: S.rigTemplateList() });
		if (p === '/api/editor/flipbooks') return json({ clips: [CLIP] });
		if (p === '/api/rigger/from-frame' && req.method === 'GET')
			return json({ cuts: url.searchParams.get('clipId') === CLIP.id ? RECORDS : [] });
		if (p === '/api/rigger/from-frame/fill') return json({ fills: [], current: {} });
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
	name: 'frame-rig-assembled',
	url: 'about:blank',
	args: ['--window-size=1600,1000', '--mute-audio'],
});
const { evaluate, waitFor, send, pageLog } = browser;

/** Page `m` opened, ＋ New rig → Frame to rig on Full body with face, the clip picked, ↺ Reuse. */
async function open(m) {
	await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?m=${m}` });
	await waitFor(
		'typeof rawDoc !== "undefined" && document.getElementById("newRigBtn") && typeof f2rWait === "function"',
		30000,
	);
	await evaluate(`(() => {
		window.alert = () => {}; window.confirm = () => true; showAlert = () => {};
		// No tracker here: a kept cut opens without it.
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
		`f2r.kept.length === ${RECORDS.length} && document.getElementById("f2rReuse").style.display !== "none"`,
		15000,
	);
	await evaluate('document.getElementById("f2rReuse").click(), true');
	await waitFor('!!f2r.cut && !!f2r.labels && !f2r.busy', 15000);
}
/** The open cut's parts from these frames (the rest from its own), the assembled stage drawn. */
async function lend(frames) {
	await evaluate(`(() => {
		const want = ${JSON.stringify(Object.fromEntries(Object.entries(frames).map(([p, f]) => [p, job(f)])))};
		for (const p of f2r.cut.parts.map((x) => x.name)){
			const now = (f2r.cut.sources || {})[p] || null, to = want[p] || null;
			if (now !== to) f2rSetSource(p, to);
		}
		return true;
	})()`);
	await waitFor('!!f2rComposite()', 15000);
	await evaluate('f2rDraw(), true');
}
/**
 * A part on the assembled stage: of its interior pixels in this frame (3 px in, opaque) moved by `d`,
 * how many show `frame`'s inverted pixel, this frame's own and the hatching; of its rim, how many are
 * outlined in `frame`'s colour; how far its tag is from this frame's part's middle; how many stage
 * pixels anywhere are `frame`'s colour.
 */
const probe = (part, frame, d = [0, 0]) =>
	evaluate(`(() => {
	const c = f2rComposite(), [w, h] = f2r.cut.size, out = c.getContext("2d").getImageData(0, 0, w, h).data;
	const main = f2rPixels(f2r.frameImg, w, h), L = f2r.labels, v = f2r.cut.names.indexOf(${JSON.stringify(part)});
	const inside = (i, r) => {
		const x = i % w, y = (i / w) | 0;
		for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++){
			const xx = x + dx, yy = y + dy;
			if (xx < 0 || yy < 0 || xx >= w || yy >= h || L[yy * w + xx] !== v) return false;
		}
		return true;
	};
	const col = ${frame === null ? 'null' : `f2rColourOf(f2rLends(), ${frame})`};
	const rgb = col && [1, 3, 5].map((k) => parseInt(col.slice(k, k + 2), 16));
	const is = (j, q) => [0, 1, 2].every((k) => out[j * 4 + k] === q[k]);
	const off = (j, i, inv) => Math.max(...[0, 1, 2].map((k) => Math.abs(out[j * 4 + k] - (inv ? 255 - main[i * 4 + k] : main[i * 4 + k]))));
	const [dx, dy] = ${JSON.stringify(d)}.map(Math.round);
	const n = { n: 0, inv: 0, own: 0, hatch: 0, rim: 0, rimLent: 0, lentPx: 0 };
	for (let i = 0; i < L.length; i++){
		if (L[i] !== v) continue;
		const x = (i % w) + dx, y = ((i / w) | 0) + dy;
		if (x < 0 || y < 0 || x >= w || y >= h) continue;
		const j = y * w + x;
		if ([i - 1, i + 1, i - w, i + w].some((q) => L[q] !== v)){ n.rim++; if (rgb && is(j, rgb)) n.rimLent++; }
		if (main[i * 4 + 3] !== 255 || !inside(i, 3)) continue;
		n.n++;
		if (off(j, i, true) <= 48) n.inv++;
		if (off(j, i, false) <= 2) n.own++;
		const g = ((x + y) & 7) < 4 ? 150 : 95;
		if (is(j, [g, g, g])) n.hatch++;
	}
	if (rgb) for (let j = 0; j < w * h; j++) if (is(j, rgb)) n.lentPx++;
	const tag = c.centres[${JSON.stringify(part)}], mid = f2r.centres[${JSON.stringify(part)}];
	return { ...n, tagOff: tag && mid ? Math.hypot(tag[0] - mid[0], tag[1] - mid[1]) : null };
})()`);
const share = (a, b) => (b ? a / b : 0);
/** A part drawn from `frame` back where this frame draws it. */
const drawnBack = (r) =>
	r.n > 100 &&
	share(r.inv, r.n) >= 0.9 &&
	share(r.hatch, r.n) <= 0.01 &&
	share(r.rimLent, r.rim) >= 0.85 &&
	r.tagOff !== null &&
	r.tagOff <= 3;
const q = JSON.stringify;
async function shot(name, sel = '#f2rModal .modal-box', scale = 1) {
	if (!PNG) return;
	mkdirSync(PNG, { recursive: true });
	const r = await evaluate(
		`(() => { const b = document.querySelector(${q(sel)}).getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })()`,
	);
	const { data } = await send('Page.captureScreenshot', {
		format: 'png',
		clip: { x: r.x, y: r.y, width: r.w, height: r.h, scale },
	});
	writeFileSync(join(PNG, name), Buffer.from(data, 'base64'));
}

const SECTIONS = [
	[
		'legs',
		async (m, ok) => {
			await open(m);
			await waitFor('!!f2rComposite()', 15000);
			await evaluate('f2rDraw(), true');
			const view = await evaluate(
				'({ assembled: f2rAssembled(), active: document.querySelector("#f2rView button.active").dataset.view, lends: [...f2rLends()].map(([f, p]) => [f, p.slice()]) })',
			);
			ok(
				'the kept cut opens assembled, the right thigh and shin from frame 44',
				view.assembled &&
					view.active === 'assembled' &&
					q(view.lends) === q([[44, ['shin_r', 'thigh_r']]]),
				q(view),
			);
			const legs = { thigh_r: await probe('thigh_r', 44), shin_r: await probe('shin_r', 44) };
			ok(
				'the legs from frame 44 drawn where this frame draws them, outlined in its colour, tagged, nothing hatched under them',
				drawnBack(legs.thigh_r) && drawnBack(legs.shin_r),
				q(legs),
			);
			const own = { torso: await probe('torso', null), thigh_l: await probe('thigh_l', null) };
			ok(
				'the parts this frame keeps are its own pixels',
				Object.values(own).every((r) => r.n > 100 && share(r.own, r.n) >= 0.99),
				q(own),
			);
			await shot(`assembled-legs${m ? `-m${m}` : ''}.png`);
		},
	],
	[
		'pelvis-foot',
		async (m, ok) => {
			await open(m);
			await lend({ pelvis: 44, foot_r: 44 });
			const got = { pelvis: await probe('pelvis', 44), foot_r: await probe('foot_r', 44) };
			ok(
				"the pelvis (turned with the hips' line) and the foot (along ankle → toe) from frame 44 drawn back where this frame draws them",
				drawnBack(got.pelvis) && drawnBack(got.foot_r),
				q(got),
			);
		},
	],
	[
		'unjointed',
		async (m, ok) => {
			await open(m);
			await lend({ thigh_r: 45 });
			const got = await probe('thigh_r', 45);
			ok(
				"a thigh from a frame with its hip and knee untracked is still drawn, its middle on this frame's thigh's",
				got.n > 100 && got.lentPx > 50 && got.tagOff !== null && got.tagOff <= 3,
				q(got),
			);
		},
	],
	[
		'sliver',
		async (m, ok) => {
			await open(m);
			await lend({ neck: 46 });
			const got = await probe('neck', 46);
			ok(
				"a 7 px sliver of a neck from frame 46 shows this frame's neck: no stray patch, nothing hatched",
				got.n > 20 && got.own === got.n && got.hatch === 0 && got.lentPx === 0,
				q(got),
			);
		},
	],
	[
		'chain',
		async (m, ok) => {
			await open(m);
			await lend({ thigh_r: 47 });
			const asm = await evaluate(`(() => {
				const a = f2rAssembly(), [w, h] = f2r.cut.size, t = f2rSegments(f2r.frame, w, h).seg.thigh_r;
				return { thigh: a.thigh_r.d, shin: a.shin_r.d, foot: a.foot_r.d, want: t ? [0.3 * (t[1][0] - t[0][0]), 0.3 * (t[1][1] - t[0][1])] : null };
			})()`);
			const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
			ok(
				'frame 47 drawing the right thigh 1.3 times as long moves the shin and the foot down the leg by what it gains',
				!!asm.want &&
					far(asm.thigh, [0, 0]) < 1e-9 &&
					far(asm.shin, asm.want) <= 1.5 &&
					far(asm.foot, asm.shin) < 1e-9 &&
					Math.hypot(...asm.want) > 10,
				q(asm),
			);
			const shin = await probe('shin_r', null, asm.shin);
			ok(
				"…and the stage draws this frame's shin there",
				shin.n > 100 && share(shin.own, shin.n) >= 0.9,
				q(shin),
			);
		},
	],
	[
		'strip',
		async (m, ok) => {
			await open(m);
			// No tracker here: the strip's scores and pictures as a track gives them (frame 3 no body;
			// 44 on is frame 10 inverted, as the kept cuts draw it).
			await evaluate(`(() => {
				const n = ${CLIP.frames.length}, im = f2r.frameImg, k = 64 / Math.max(im.width, im.height);
				f2r.scores = { best: 10, rows: Array.from({ length: n }, (_, i) => ({ i, score: i === 3 ? null : i === 10 ? 1 : 0.5 + (i % 10) / 20, reasons: ["right forearm at 0.4 of its length"] })) };
				f2r.thumbs = Array.from({ length: n }, (_, i) => {
					const c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
					const g = c.getContext("2d"); if (i >= 44) g.filter = "invert(1)"; g.drawImage(im, 0, 0, c.width, c.height);
					return c;
				});
				f2rRenderStrip(); f2rRenderCut();
				return true;
			})()`);
			const strip = await evaluate(`(() => {
				const css = (c) => { const s = document.createElement("i").style; s.background = c; return s.backgroundColor; };
				const thumbs = [...document.querySelectorAll("#f2rStrip .f2rThumb")];
				const at = (i) => thumbs[i];
				const num = (i) => at(i).querySelector(".f2rNum");
				const chip = document.querySelector('#f2rParts [data-part="thigh_r"] button.f2rSrc');
				const torso = document.querySelector('#f2rParts [data-part="torso"] button.f2rSrc');
				return {
					chips: { thigh: chip.title, torso: torso.title },
					labels: thumbs.map((d) => d.querySelector("b").textContent),
					want: f2r.scores.rows.map((r, i) => i + " · " + (r.score === null ? "—" : r.score.toFixed(2))),
					colour: css(f2rColourOf(f2rLends(), 44)),
					lent: { cls: num(44).className, bg: num(44).style.backgroundColor, border: at(44).style.borderColor, chip: chip.style.borderColor },
					plain: thumbs.filter((d, i) => i !== 10 && i !== 44).every((d) => d.querySelector(".f2rNum").className === "f2rNum" && !d.querySelector(".f2rNum").style.backgroundColor),
					picked: { cls: num(10).className, bg: getComputedStyle(num(10)).backgroundColor, accent: css(getComputedStyle(document.body).getPropertyValue("--accent").trim()) },
					tips: { 10: at(10).title, 44: at(44).title, 3: at(3).title },
					marks: thumbs.map((d) => (d.querySelector(".f2rMarks") || { textContent: "" }).textContent),
					size: thumbs.map((d) => [Math.round(d.getBoundingClientRect().width), Math.round(d.querySelector("b").getBoundingClientRect().height)]),
				};
			})()`);
			ok(
				"each frame in the strip shows its number beside its score (frame 3's no body: —)",
				q(strip.labels) === q(strip.want) && strip.want[3] === '3 · —' && strip.want[44] === '44 · 0.70',
				q({ labels: strip.labels.slice(0, 5), want: strip.want.slice(0, 5) }),
			);
			ok(
				"frame 44, which the legs are cut from, has its number on its colour: the colour round it and on the thigh's chip",
				/\blent\b/.test(strip.lent.cls) &&
					strip.lent.bg === strip.colour &&
					strip.lent.border === strip.colour &&
					strip.lent.chip === strip.colour &&
					strip.plain,
				q({ lent: strip.lent, colour: strip.colour, plain: strip.plain }),
			);
			ok(
				"the picked frame 10's number is on the accent",
				/\bsel\b/.test(strip.picked.cls) && strip.picked.bg === strip.picked.accent,
				q(strip.picked),
			);
			ok(
				'the tooltips name the picked frame, the frame the legs are cut from and a kept cut',
				/^frame 10: 1\.00\n/.test(strip.tips[10]) &&
					/▣ the picked frame/.test(strip.tips[10]) &&
					/★ the clip's best frame/.test(strip.tips[10]) &&
					/✂ a kept cut/.test(strip.tips[10]) &&
					/◧ the cut takes shin_r, thigh_r from this frame/.test(strip.tips[44]) &&
					!/▣/.test(strip.tips[44]) &&
					strip.tips[3] === 'frame 3: no body',
				q(strip.tips),
			);
			ok(
				"★ and ✂ sit in the picture's corner: the best frame 10 both, the kept 44–47 ✂, no other",
				strip.marks.every((t, i) => t === (i === 10 ? '★✂' : i >= 44 ? '✂' : '')),
				q(strip.marks.map((t, i) => (t ? `${i}:${t}` : '')).filter(Boolean)),
			);
			ok(
				'the strip stays as compact: every frame 70 px wide (its 64 px picture), its label one line',
				strip.size.every(([w, h]) => w === 70 && h <= 14),
				q([...new Set(strip.size.map((s) => s.join('×')))]),
			);
			await shot(`strip${m ? `-m${m}` : ''}.png`);
			await shot(`strip-close${m ? `-m${m}` : ''}.png`, '#f2rStrip', 2);
			// The thigh's chip: the strip goes to frame 44 and flashes it in its colour.
			const seen = (i) =>
				`(() => { const s = document.getElementById("f2rStrip").getBoundingClientRect(), t = document.querySelectorAll("#f2rStrip .f2rThumb")[${i}].getBoundingClientRect(); return t.top >= s.top - 1 && t.bottom <= s.bottom + 1; })()`;
			const before = await evaluate(
				`(() => { document.getElementById("f2rStrip").scrollTop = 0; return ${seen(44)}; })()`,
			);
			await evaluate(
				'document.querySelector(\'#f2rParts [data-part="thigh_r"] button.f2rSrc\').click(), true',
			);
			const went = await evaluate(`(() => {
				const d = document.querySelectorAll("#f2rStrip .f2rThumb")[44];
				return { pick: f2r.pickFor, seen: ${seen(44)}, goto: d.classList.contains("goto"), colour: d.style.getPropertyValue("--f2rGoto"), want: f2rColourOf(f2rLends(), 44) };
			})()`);
			ok(
				"clicking the thigh's chip (frame 44, out of view) scrolls the strip to frame 44 and flashes it in its colour",
				!before &&
					went.pick === 'thigh_r' &&
					went.seen &&
					went.goto &&
					went.colour === went.want,
				q({ before, ...went }),
			);
			await shot(`strip-goto${m ? `-m${m}` : ''}.png`, '#f2rStrip', 2);
			await evaluate(
				'window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })), document.querySelector(\'#f2rParts [data-part="torso"] button.f2rSrc\').click(), true',
			);
			const own = await evaluate(`(() => {
				const d = document.querySelectorAll("#f2rStrip .f2rThumb")[10];
				return { pick: f2r.pickFor, seen: ${seen(10)}, goto: d.classList.contains("goto"), colour: d.style.getPropertyValue("--f2rGoto") };
			})()`);
			ok(
				'a part cut from the picked frame goes to frame 10, flashed on the accent',
				own.pick === 'torso' && own.seen && own.goto && own.colour === '',
				q(own),
			);
			ok(
				"the chips' tooltips say which frame they lead to and how it shows in the strip",
				/^Cut from frame 44, its number on this colour in the strip\. Click: the strip goes to it/.test(
					strip.chips.thigh,
				) && /^Cut from frame 10, the picked frame\. /.test(strip.chips.torso),
				q(strip.chips),
			);
			await evaluate('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })), true');
		},
	],
];

const ALL = SECTIONS.map(([s]) => s);
class Red extends Error {}
async function run(m, only) {
	const checks = [];
	const ok = (what, cond, detail) => {
		checks.push({ what, ok: !!cond, detail });
		if (only && !cond) throw new Red(what);
	};
	for (const [s, section] of SECTIONS) if (!only || only.includes(s)) await section(m, ok);
	return checks;
}
let fail = 0;
try {
	for (const what of unplanted) {
		console.log(`  ✗ mutant not planted: ${what}`);
		fail++;
	}
	for (const [what, , on] of mutants)
		if (!on.every((s) => ALL.includes(s))) {
			console.log(`  ✗ mutant names no section it runs in: ${what}`);
			fail++;
		}
	for (const c of await run(0, null)) {
		if (!c.ok) fail++;
		console.log(
			`  ${c.ok ? '✓' : '✗'} ${c.what}${!c.ok || process.env.DEBUG ? ` — ${c.detail}` : ''}`,
		);
	}
	const thrown = pageLog.filter((l) => l.startsWith('[uncaught]'));
	if (thrown.length) fail++;
	console.log(
		`  ${thrown.length ? '✗' : '✓'} the page threw nothing${thrown.length ? ` — ${thrown.slice(0, 3).join(' | ')}` : ''}`,
	);
	for (const [i, [what, , on]] of mutants.entries()) {
		if (unplanted.includes(what)) continue;
		let red;
		try {
			red = (await run(i + 1, on)).some((c) => !c.ok);
		} catch {
			red = true;
		}
		if (!red) fail++;
		console.log(`  ${red ? '✓' : '✗'} mutant: ${what} turns a check red`);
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
