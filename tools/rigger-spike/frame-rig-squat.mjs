// Frame to rig on a whole, squatting body (docs/design/frame-to-rig.md §12 F2k): Full body with face
// fitted to a frame of a character squatting, headless, on the SHIPPED code — the fit and the parts
// request (`rigFrameFit.ts`, as `/api/rigger/from-frame/sheet` runs it), `templateRig` with the fit,
// the module pass, the 3D setup, the 🎥 Motion solve and import, the leg IK and 👣 Plant feet
// (`rig3dImport.ts`, `rig3dIk.ts`), and engine-rig posing the rig as a game does. The frame is
// atlas-tool's squatting fixture (services/atlas-tool/fixtures/rig_from_frame_squat/: drawn for the
// gate, so no licence question), cut as it was drawn (`drawn.png`); each part's image is its own
// extent placed as the parts job places it. Asserted:
//  - joints: the rig posed by its `frame` clip puts the shoulders, elbows, wrists, hips, knees and
//    ankles and the eyes' middle within 0.5 px of the frame's;
//  - rest: at setup the character stands, its legs straight down at their 3D lengths (a thigh pointing
//    at the camera keeps its length, its art stretched at most 1.5×), its feet on the root's ground
//    under the hips, level; in the frame the hips drop into the squat and the lower ankle stays on
//    the same ground;
//  - skin: every part a mesh skinned across its joints, the legs' over the hip, knee and ankle and the
//    torso and pelvis over the waist, bound in the frame's pose (drawn as cut); from the squat's
//    knees folded 137° to straight legs, folded further, a step, a lean and a twist, every vertex
//    finite, no knee or ankle collapsing (its triangles keep their area), the parts at each leg
//    joint and the waist drawing their shared pixels together;
//  - face: the face's bones on the drawn features and the head's pixels weighted to them, as on Half
//    body: Blink, Mouth open and Gaze move their own pixels and nothing below the chin;
//  - modules: hands with fingers (the default), simple and none each make the rig, which poses the
//    frame as above; with none, each hand is drawn into its forearm;
//  - capture: the 🎥 Motion 3D import of the squatting clip (the frame with a sway) onto the rig, as the
//    page imports it, draws the squat: knees and ankles within reach of the frame's, the knees bent
//    toward the camera (their poles in front);
//  - IK: the leg IK made 3D with its knee poles in front of the knees; 👣 Plant feet on that import
//    finds each foot planted through the clip and holds it where it landed while the body sways;
//  - lent: legs and the pelvis taken from another frame (per-part frames) are read off that frame by
//    their place there and sent with its cut, a lent leg keeps that frame's length, and the rig still
//    poses as this frame, every other part where this frame's cut puts it;
//  - every guard is mutation-checked: a planted mutant of the shipped code turns its check red.
//   node tools/rigger-spike/frame-rig-squat.mjs [--only <guard>] [--no-mutants]
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ESBUILD } from './esbuild.mjs';
import { RIG_CORE } from './rig.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const APP = join(ROOT, 'apps/launcher-api');
const LIB = join(APP, 'src/lib');
const FIX = join(ROOT, 'services/atlas-tool/fixtures/rig_from_frame_squat');
const esbuild = await import(ESBUILD);
const RIG = await import(RIG_CORE);
const sharp = createRequire(join(APP, 'package.json'))('sharp');

const dir = mkdtempSync(join(tmpdir(), 'frame-rig-squat-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
let bundles = 0;
/** The shipped modules, with `mutant` ({ file, find, replace }, found exactly once) planted first. */
async function load(mutant) {
	const out = join(dir, `m${bundles++}.mjs`);
	const at = (f) => JSON.stringify(join(LIB, f).replace(/\\/g, '/'));
	await esbuild.build({
		stdin: {
			contents: [
				`export * from ${at('server/rigFrameFit.ts')};`,
				`export * from ${at('server/rigTemplates.ts')};`,
				`export { fitTemplate } from ${at('server/rigTemplateFit.ts')};`,
				`export { templateWithModules, drawnInto } from ${at('server/rigTemplateModules.ts')};`,
				`export { irigDocProblem } from ${at('server/riggerIrig.ts')};`,
				`export { authoringOf, importClip3d, rebakeClip3d } from ${at('rig3dImport.ts')};`,
				`export { plantFeet3d, footContacts3d } from ${at('rig3dIk.ts')};`,
				`export { make3dFromTemplate } from ${at('rig3dViews.ts')};`,
				`export { solveMotion } from ${at('rigMotion.ts')};`,
			].join('\n'),
			resolveDir: LIB,
			loader: 'ts',
			sourcefile: 'squat-entry.ts',
		},
		bundle: true,
		format: 'esm',
		platform: 'node',
		outfile: out,
		nodePaths: [join(APP, 'node_modules')],
		logLevel: 'silent',
		plugins: [
			{
				name: 'stubs-and-mutant',
				setup(build) {
					build.onResolve({ filter: /^\$env\/dynamic\/private$/ }, () => ({
						path: 'env',
						namespace: 'stub',
					}));
					build.onLoad({ filter: /^env$/, namespace: 'stub' }, () => ({
						contents: 'export const env = {};',
						loader: 'js',
					}));
					if (!mutant) return;
					const file = join(LIB, mutant.file).replace(/\\/g, '/').toLowerCase();
					build.onLoad({ filter: /\.ts$/ }, (args) => {
						if (args.path.replace(/\\/g, '/').toLowerCase() !== file) return undefined;
						const src = readFileSync(args.path, 'utf8').replace(/\r\n/g, '\n');
						const n = src.split(mutant.find).length - 1;
						if (n !== 1) throw new Error(`mutant "${mutant.name}": found ${n}× in ${mutant.file}`);
						return { contents: src.replace(mutant.find, mutant.replace), loader: 'ts' };
					});
				},
			},
		],
	});
	return import(pathToFileURL(out).href);
}

let checks = 0;
let fails = 0;
let quiet = false;
const ok = (label, cond, detail = '') => {
	checks++;
	if (cond) return true;
	fails++;
	if (!quiet) console.error(`FAIL  ${label}${detail ? `\n        ${detail}` : ''}`);
	return false;
};
const SIDES = ['l', 'r'];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));

// ---- the fixture: the squatting frame, its track and its cut ------------------------------------------
const TRACK = read(join(FIX, 'track.json'));
const NAMES = read(join(FIX, 'drawn.json')).names;
const DRAWN = await sharp(join(FIX, 'drawn.png'))
	.extractChannel(0)
	.raw()
	.toBuffer({ resolveWithObject: true });
const [W, H] = [DRAWN.info.width, DRAWN.info.height];
const LABELS = new Uint8Array(DRAWN.data);
const CUT = { names: NAMES, size: [W, H], props: [] };
const POSE = TRACK.pose.landmarks.map((p) => [p[0] * W, p[1] * H]);
/** The frame's joints (MediaPipe's points, `l` the picture's left: its even points). */
const JOINT = {
	shoulder: { l: 12, r: 11 },
	elbow: { l: 14, r: 13 },
	hip: { l: 24, r: 23 },
	knee: { l: 26, r: 25 },
	ankle: { l: 28, r: 27 },
};
const HEEL = { l: 30, r: 29 };
const TOE = { l: 32, r: 31 };

/**
 * The parts request for the cut on template `t` (`whole`: the template before its modules; `sources`:
 * the parts taken from other frames).
 */
const requestOf = (
	M,
	t = M.FULL_BODY_FACE,
	track = TRACK,
	whole = M.FULL_BODY_FACE,
	sources = {},
) => M.framePartsRequest(t, CUT, track, {}, sources, M.drawnInto(whole, t));

/**
 * The squat as another frame of the clip draws it: turned `deg`° about the picture's middle at `k` its
 * size, the right leg's knee `reach` times as far from its hip (the shin and foot carried along), its
 * 3D points as they are.
 */
function otherTrack(deg, k, reach = 1) {
	const out = structuredClone(TRACK);
	const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
	const turn = ([x, y, ...z]) => {
		const [dx, dy] = [x * W - W / 2, y * H - H / 2];
		return [(W / 2 + k * (c * dx - s * dy)) / W, (H / 2 + k * (s * dx + c * dy)) / H, ...z];
	};
	const P = out.pose.landmarks;
	const hip = P[JOINT.hip.r];
	const by = [0, 1].map((n) => (P[JOINT.knee.r][n] - hip[n]) * (reach - 1));
	for (const j of [JOINT.knee.r, JOINT.ankle.r, HEEL.r, TOE.r])
		P[j] = [P[j][0] + by[0], P[j][1] + by[1], ...P[j].slice(2)];
	out.pose.landmarks = P.map(turn);
	out.face = { ...out.face, landmarks: out.face.landmarks.map(turn) };
	out.hands = out.hands.map((h) => ({ ...h, landmarks: h.landmarks.map(turn) }));
	return out;
}

/** Each part's image as the parts job sizes its canvas: its pixels' farthest reach from its place. */
function regionsOf(r) {
	const out = [];
	for (const p of r.parts) {
		const into = Object.keys(r.merge ?? {}).filter((m) => r.merge[m] === p.name);
		const ids = new Set([p.name, ...into].map((n) => NAMES.indexOf(n)));
		const [a, b, c, d, tx, ty] = p.matrix;
		const det = a * d - b * c;
		let [mu, mv] = [0, 0];
		for (let i = 0; i < LABELS.length; i++) {
			if (!ids.has(LABELS[i])) continue;
			const [x, y] = [(i % W) + 0.5, Math.floor(i / W) + 0.5];
			const wx = r.scale * (x - r.origin[0]) - tx;
			const wy = -r.scale * (y - r.origin[1]) - ty;
			mu = Math.max(mu, Math.abs((d * wx - b * wy) / det));
			mv = Math.max(mv, Math.abs((-c * wx + a * wy) / det));
		}
		out.push({ name: p.name, w: 2 * Math.ceil(mu + 2), h: 2 * Math.ceil(mv + 2) });
	}
	return out;
}

const stub = {
	getImage: () => ({ width: 1, height: 1 }),
	setFilters() {},
	setWraps() {},
	dispose() {},
};
function atlasOf(regions) {
	const lines = [
		'page.png',
		`size:${Math.max(
			1,
			regions.reduce((s, r) => s + r.w, 0),
		)},4096`,
		'filter:Linear,Linear',
	];
	let x = 0;
	for (const r of regions) {
		lines.push(r.name, `bounds:${x},0,${r.w},${r.h}`);
		x += r.w;
	}
	return `${lines.join('\n')}\n`;
}
function dataOf(atlasText, irig) {
	const atlas = new RIG.TextureAtlas(atlasText);
	for (const p of atlas.pages) p.setTexture(stub);
	return new RIG.SkeletonJson(new RIG.AtlasAttachmentLoader(atlas)).readSkeletonData(
		JSON.parse(JSON.stringify(irig)),
	);
}
/** The rig ＋ New rig makes from the request, and a poser of its clips as the game plays them. */
function made(M, r, t = M.FULL_BODY_FACE) {
	const regions = regionsOf(r);
	const rigged = M.templateRig(t, regions, r.fit);
	const atlasText = atlasOf(regions);
	const data = dataOf(atlasText, rigged.skeleton);
	const pose = (clip = 'frame', time = 0, chans = {}, tpl = null, d = data, tweak = null) => {
		const skel = new RIG.Skeleton(d);
		skel.setToSetupPose();
		if (clip)
			d.findAnimation(clip).apply(
				skel,
				time,
				time,
				false,
				[],
				1,
				RIG.MixBlend.setup,
				RIG.MixDirection.mixIn,
			);
		for (const [id, v] of Object.entries(chans)) applyChannel(skel, tpl, id, v);
		tweak?.(skel);
		skel.updateWorldTransform(RIG.Physics.update);
		return skel;
	};
	return { rigged, regions, atlasText, data, pose, skel: pose() };
}
/** Channel `id` of template `t` at `v` on `skel`: each drive from its bone's pose, sets passed on. */
function applyChannel(skel, t, id, v) {
	const ch = t.channels.find((c) => c.id === id);
	if (!ch) throw new Error(`no channel ${id}`);
	for (const d of ch.drives ?? []) {
		const b = skel.findBone(d.bone);
		if (d.prop === 'rotate') b.rotation += v * d.per;
		else if (d.prop === 'x' || d.prop === 'y') b[d.prop] += v * d.per;
		else b[d.prop] *= 1 + v * d.per;
	}
	for (const st of ch.sets ?? []) applyChannel(skel, t, st.channel, v * st.per);
}
const toFrame = (r, x, y) => [x / r.scale + r.origin[0], -y / r.scale + r.origin[1]];
const boneAt = (skel, n) => {
	const b = skel.findBone(n);
	return [b.worldX, b.worldY];
};

/** A slot's image in the world: its vertices and triangles, or null. */
function corners(skel, slotName) {
	const slot = skel.findSlot(slotName);
	const att = slot?.getAttachment();
	if (att instanceof RIG.MeshAttachment) {
		const v = new Float32Array(att.worldVerticesLength);
		att.computeWorldVertices(slot, 0, v.length, v, 0, 2);
		return { v, tris: att.triangles, uvs: att.uvs, att };
	}
	if (att instanceof RIG.RegionAttachment) {
		const v = new Float32Array(8);
		att.computeWorldVertices(slot, v, 0, 2);
		return { v, tris: [0, 1, 2, 2, 3, 0], uvs: att.uvs, att };
	}
	return null;
}
const area = (v, i, j, l) =>
	(v[j * 2] - v[i * 2]) * (v[l * 2 + 1] - v[i * 2 + 1]) -
	(v[l * 2] - v[i * 2]) * (v[j * 2 + 1] - v[i * 2 + 1]);
/** Point `p` on an image: the triangle it lies in (or nearest inside) and its barycentric shares. */
function carriedOn({ v, tris }, p) {
	let best = null;
	for (let k = 0; k < tris.length; k += 3) {
		const [i, j, l] = [tris[k], tris[k + 1], tris[k + 2]];
		const [ax, ay, bx, by, cx, cy] = [
			v[i * 2],
			v[i * 2 + 1],
			v[j * 2],
			v[j * 2 + 1],
			v[l * 2],
			v[l * 2 + 1],
		];
		const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
		if (Math.abs(det) < 1e-12) continue;
		const b1 = ((p[0] - ax) * (cy - ay) - (cx - ax) * (p[1] - ay)) / det;
		const b2 = ((bx - ax) * (p[1] - ay) - (p[0] - ax) * (by - ay)) / det;
		const worst = Math.min(1 - b1 - b2, b1, b2);
		if (!best || worst > best.worst) best = { worst, i, j, l, b1, b2 };
	}
	return best;
}
const placedOn = ({ v }, { i, j, l, b1, b2 }) =>
	[0, 1].map((c) => (1 - b1 - b2) * v[i * 2 + c] + b1 * v[j * 2 + c] + b2 * v[l * 2 + c]);
/** Whether frame pixel `p` (in rig units, the frame's pose) is drawn as part `name` in the cut. */
const drawnAs = (r, name, p) => {
	const [x, y] = toFrame(r, p[0], p[1]).map(Math.floor);
	return x >= 0 && y >= 0 && x < W && y < H && LABELS[y * W + x] === NAMES.indexOf(name);
};

// ---- the page's own import (view.html): the line-up, the face's 2D keys, what a 3D import replaces ----
const HTML = readFileSync(join(APP, 'static/rigger/view.html'), 'utf8');
const SRC = [...HTML.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
	.map((m) => m[1])
	.join('\n');
function grabFn(name) {
	const at = SRC.indexOf(`\nfunction ${name}(`);
	if (at === -1) throw new Error(`view.html has no function ${name}`);
	let depth = 0;
	let j = SRC.indexOf('{', at);
	for (; j < SRC.length; j++) {
		if (SRC[j] === '{') depth++;
		else if (SRC[j] === '}' && --depth === 0) break;
	}
	return SRC.slice(at, j + 1);
}
function grabConst(name) {
	const m = SRC.match(new RegExp(`\\nconst ${name} = [^\\n]*`));
	if (!m) throw new Error(`view.html has no const ${name}`);
	return m[0];
}
const PAGE = new Function(
	[
		...['roundN', 'FACE_TIMELINE', 'FACE_FIELD', 'faceClamp'].map(grabConst),
		...[
			'bezierValue',
			'sampleChannel',
			'upsertKey',
			'upsertBoneKey',
			'faceSwapPart',
			'faceOrderStep',
			'faceOrderAt',
			'faceOrderOffsets',
			'drawOrderOfOffsets',
			'faceOrderOfKey',
			'faceOrderValue',
			'faceOrderKeyAt',
			'faceOrderValues',
			'faceKeyOrder',
			'faceAttachmentAt',
			'faceKeyAttachment',
			'faceChannelValue',
			'faceKeyChannel',
			'faceShapePart',
			'faceShapeControls',
			'faceDrawnMouth',
			'faceKeyShape',
			'faceKeyMotion',
			'face3dReplaced',
			'motionLineUp',
		].map(grabFn),
		'return { faceKeyMotion, face3dReplaced, motionLineUp };',
	].join('\n'),
)();
const refFit = new Function(
	'ctx',
	[
		grabConst('REF_FACE_POINTS'),
		grabFn('motionRefTrack'),
		grabFn('motionRefFit'),
		'const rigTemplate = ctx.tpl, RIG = ctx.RIG; const skeleton = ctx.skel;',
		'const updateWorld = () => skeleton.updateWorldTransform(ctx.RIG.Physics.update);',
		'return motionRefFit({ width: ctx.track.width, height: ctx.track.height, track: motionRefTrack(ctx.track) });',
	].join('\n'),
);

/**
 * The 🎥 Motion 3D import of `track` onto a new clip `imp` of the made rig, as the page imports it,
 * following positions (📍) as the owner's import did: the line-up on the rig's setup, the solve, the
 * face's 2D keys and the bake.
 */
function import3d(M, rig, r, track) {
	const tpl = M.fitTemplate(M.FULL_BODY_FACE, r.fit);
	const irig = structuredClone(rig.rigged.skeleton);
	const setupSkel = new RIG.Skeleton(rig.data);
	setupSkel.setToSetupPose();
	setupSkel.updateWorldTransform(RIG.Physics.update);
	const lineUp = PAGE.motionLineUp(refFit({ tpl, RIG, skel: setupSkel, track }), track);
	const solved = M.solveMotion(
		{ bones: tpl.bones, channels: tpl.channels, motion: tpl.motion },
		track,
		{ three: true, follow: { lineUp, depths: tpl.rig3d.depths } },
	);
	irig.animations = { ...irig.animations, imp: {} };
	const { animation, orient } = M.authoringOf(irig, null, 'imp');
	const names = new Set(rig.regions.map((g) => g.name));
	const has = (slot, part) => names.has(part) && !!irig.skins[0].attachments[slot]?.[part];
	PAGE.faceKeyMotion(
		animation,
		solved.keys,
		0,
		tpl.channels,
		has,
		irig.slots.map((sl) => sl.name),
	);
	const out = M.importClip3d({
		irig,
		doc: null,
		stem: 'squat',
		template: tpl.rig3d,
		clip: 'imp',
		animation,
		orient,
		keys: solved.bones3d,
		at: 0,
		length: solved.length,
		replaced: PAGE.face3dReplaced(tpl),
		keys2d: solved.keys2d,
	});
	const toRig = (p) => [
		lineUp.x0 + lineUp.k * p[0] * track.width,
		lineUp.y0 - lineUp.k * p[1] * track.height,
	];
	return { tpl, solved, out, lineUp, toRig };
}
/** A clip of a baked rig played as the game plays it, at time `t`. */
function player(atlasText, irig, clip) {
	const data = dataOf(atlasText, irig);
	return (t) => {
		const skel = new RIG.Skeleton(data);
		const state = new RIG.AnimationState(new RIG.AnimationStateData(data));
		state.setAnimation(0, clip, false);
		state.update(t);
		state.apply(skel);
		skel.updateWorldTransform(RIG.Physics.update);
		return skel;
	};
}

// ---- the squatting clip: the frame swaying, its feet still -------------------------------------------
const FPS = 24;
const CLIP_S = 2;
/** The fixture's track over `CLIP_S` s: the body above the hips swaying, the hips sinking a little and
 *  coming back, the feet still (a squat held, talking). Its 3D points move as its picture does. */
function squatTrack() {
	const frames = [];
	const n = CLIP_S * FPS;
	const feet = new Set([27, 28, 29, 30, 31, 32]);
	const legs = new Set([25, 26]);
	for (let i = 0; i <= n; i++) {
		const t = i / FPS;
		const sway = 0.018 * Math.sin((2 * Math.PI * t) / CLIP_S);
		const sink = 0.008 * (1 - Math.cos((2 * Math.PI * t) / CLIP_S));
		const move = (k, p, world) => {
			if (feet.has(k)) return [...p];
			const by = legs.has(k) ? 0.5 : 1;
			return world
				? [p[0] + sway * by * 0.7, p[1] + sink * by * 0.7, ...p.slice(2)]
				: [p[0] + sway * by, p[1] + sink * by, ...p.slice(2)];
		};
		const f = structuredClone(TRACK);
		f.t = t;
		f.pose.landmarks = TRACK.pose.landmarks.map((p, k) => move(k, p, false));
		f.pose.world = TRACK.pose.world.map((p, k) => move(k, p, true));
		f.hands = TRACK.hands.map((h) => ({
			...h,
			landmarks: h.landmarks.map((p) => [p[0] + sway, p[1] + sink]),
		}));
		f.face = {
			...TRACK.face,
			landmarks: TRACK.face.landmarks.map((p) => [p[0] + sway, p[1] + sink]),
		};
		frames.push(f);
	}
	return { width: W, height: H, fps: FPS, frames };
}

/** The triangles the setup's straight legs turn over (68 measured): a ratchet, never a target. */
const STRAIGHT_FOLDS = 80;

// ---- the guards --------------------------------------------------------------------------------------
const GUARDS = {
	/** The frame's pose: every joint where the frame has it. */
	joints(M, log) {
		const got = requestOf(M);
		if (!ok('the parts request fits Full body with face to the squat', got.ok, got.problem))
			return false;
		const r = got.value;
		const rig = made(M, r);
		const err = {};
		const of = (bone) => toFrame(r, ...boneAt(rig.skel, bone));
		for (const s of SIDES) {
			err[`shoulder_${s}`] = dist(of(`upper_arm_${s}`), POSE[JOINT.shoulder[s]]);
			err[`elbow_${s}`] = dist(of(`lower_arm_${s}`), POSE[JOINT.elbow[s]]);
			err[`hip_${s}`] = dist(of(`thigh_${s}`), POSE[JOINT.hip[s]]);
			err[`knee_${s}`] = dist(of(`shin_${s}`), POSE[JOINT.knee[s]]);
			err[`ankle_${s}`] = dist(of(`foot_${s}`), POSE[JOINT.ankle[s]]);
		}
		const worst = Object.entries(err).sort((a, b) => b[1] - a[1])[0];
		log(
			`the frame clip poses ${Object.keys(err).length} joints, worst ${worst[0]} ${worst[1].toFixed(4)} px`,
		);
		return (
			ok(
				'the rig is a valid .irig',
				M.irigDocProblem(rig.rigged.skeleton) === null,
				M.irigDocProblem(rig.rigged.skeleton),
			) &
			ok(
				"the frame clip puts every arm and leg joint within 0.5 px of the frame's",
				worst[1] <= 0.5,
				`${worst[0]} ${worst[1]} px`,
			)
		);
	},

	/** The rest pose: standing, straight legs at their lengths, the feet on the root's ground. */
	rest(M, log) {
		const got = requestOf(M);
		if (!got.ok) return ok('the parts request fits', false, got.problem);
		const r = got.value;
		const rig = made(M, r);
		const setup = rig.pose(null);
		const t = M.FULL_BODY_FACE;
		const ankleH = (() => {
			const W0 = new Map();
			for (const b of t.bones) {
				const p = b.parent ? W0.get(b.parent) : [0, 0];
				W0.set(b.name, [p[0] + b.x, p[1] + b.y]);
			}
			return W0.get('foot_l')[1];
		})();
		let straight = 0;
		let lengthOff = 0;
		let ground = 0;
		const shares = {};
		for (const s of SIDES) {
			const [hp, kn, an] = [`thigh_${s}`, `shin_${s}`, `foot_${s}`].map((n) => boneAt(setup, n));
			straight = Math.max(straight, Math.abs(kn[0] - hp[0]), Math.abs(an[0] - kn[0]));
			ground = Math.max(ground, Math.abs(an[1] - ankleH));
			// The thigh's length is its 3D one: drawn at its share, so drawn / share.
			const world = TRACK.pose.world;
			const d3 = (a, b) => Math.hypot(...[0, 1, 2].map((c) => world[a][c] - world[b][c]));
			const perM = dist(POSE[11], POSE[12]) / d3(11, 12);
			for (const [part, a, b, top, bot] of [
				['thigh', JOINT.hip[s], JOINT.knee[s], hp, kn],
				['shin', JOINT.knee[s], JOINT.ankle[s], kn, an],
			]) {
				const share = Math.max(
					1 / M.LEG_STRETCH,
					Math.min(1, dist(POSE[a], POSE[b]) / (d3(a, b) * perM)),
				);
				const want = (dist(POSE[a], POSE[b]) / share) * r.scale;
				lengthOff = Math.max(lengthOff, Math.abs(dist(top, bot) - want) / want);
				shares[`${part}_${s}`] = Math.min(1, dist(POSE[a], POSE[b]) / (d3(a, b) * perM));
			}
		}
		const lows = SIDES.map((s) => boneAt(rig.skel, `foot_${s}`)[1]);
		const hipDrop = boneAt(setup, 'hip')[1] - boneAt(rig.skel, 'hip')[1];
		// The drawn foot carried from the frame onto the rest pose: its heel → toe level, toes outward.
		const toeTurn = SIDES.map((s) => {
			const [f, b] = [rig.skel.findBone(`foot_${s}`), setup.findBone(`foot_${s}`)];
			const rest = (k) => {
				const [x, y] = [
					r.scale * (POSE[k][0] - r.origin[0]),
					-r.scale * (POSE[k][1] - r.origin[1]),
				];
				const l = f.worldToLocal(new RIG.Vector2(x, y));
				const w = b.localToWorld(new RIG.Vector2(l.x, l.y));
				return [w.x, w.y];
			};
			const v = sub(rest(TOE[s]), rest(HEEL[s]));
			const out = s === 'l' ? [-v[0], v[1]] : v;
			return Math.abs((Math.atan2(out[1], out[0]) * 180) / Math.PI);
		});
		const feetLevel = toeTurn.every((d) => d < 1);
		log(
			`at setup the legs ${straight.toFixed(4)} units off straight, each segment ${(100 * lengthOff).toFixed(2)}% off its 3D length (the thighs drawn at ${shares.thigh_l.toFixed(2)} / ${shares.thigh_r.toFixed(2)} of it), the ankles ${ground.toFixed(4)} off the ground, each drawn foot ${toeTurn.map((d) => d.toFixed(2)).join(' / ')}° off level; in the frame the hips ${hipDrop.toFixed(0)} units lower, the lower ankle at ${Math.min(...lows).toFixed(2)} (the ground at ${ankleH})`,
		);
		return (
			ok(
				'at setup each leg hangs straight down from its hip (the rest is not the squat)',
				straight < 1e-3,
				`${straight}`,
			) &
			ok(
				'each leg segment stands at its 3D length, its art stretched at most 1.5× (a thigh toward the camera is not short at rest)',
				lengthOff < 0.01 && shares.thigh_l < 0.8,
				`${lengthOff}, ${JSON.stringify(shares)}`,
			) &
			ok(
				"the ankles stand on the root's ground, each drawn foot level and toes outward at rest",
				ground < 1e-3 && feetLevel,
				`${ground}; toes ${toeTurn.map((d) => d.toFixed(1))}°`,
			) &
			ok(
				'in the frame the hips drop into the squat and the lower ankle stays on that ground',
				hipDrop > 100 && Math.abs(Math.min(...lows) - ankleH) < 1e-3,
				`${hipDrop}, ${lows}`,
			)
		);
	},

	/** The skin: bound in the frame, bending across the hip, knee, ankle and waist from the squat. */
	skin(M, log) {
		const got = requestOf(M);
		if (!got.ok) return ok('the parts request fits', false, got.problem);
		const r = got.value;
		const rig = made(M, r);
		const t = M.fitTemplate(M.FULL_BODY_FACE, r.fit);
		const names = rig.skel.data.bones.map((b) => b.name);
		const parts = r.parts.map((p) => p.name);
		// 1. Each part a mesh, each vertex weighted to its own bone and its joints', summing to 1; the
		//    legs' joints the ones a leg bends at.
		const JOINTS = {
			pelvis: ['spine', 'thigh_l_image', 'thigh_r_image'],
			torso: ['pelvis_image'],
			...Object.fromEntries(
				SIDES.flatMap((s) => [
					[`thigh_${s}`, ['pelvis_image', `shin_${s}_image`]],
					[`shin_${s}`, [`thigh_${s}_image`, `foot_${s}`]],
					[`foot_${s}`, [`shin_${s}_image`]],
				]),
			),
		};
		let badIndex = '';
		const unmeshed = [];
		const unjointed = [];
		for (const p of parts) {
			const img = corners(rig.skel, p);
			if (!(img?.att instanceof RIG.MeshAttachment) || !img.att.bones) {
				unmeshed.push(p);
				continue;
			}
			const skin = new Set((r.fit.bends?.[p]?.skin ?? []).map((j) => j.bone));
			for (const b of JOINTS[p] ?? []) if (!skin.has(b)) unjointed.push(`${p}→${b}`);
			const own = new Set(r.fit.bends[p].bones.map((b) => b.bone));
			const att = img.att;
			for (let i = 0, v = 0; i < att.bones.length; v++) {
				const n = att.bones[i];
				let sum = 0;
				for (let k = 1; k <= n; k++) {
					if (!own.has(names[att.bones[i + k]]))
						badIndex ||= `${p} vertex ${v} on ${names[att.bones[i + k]]}`;
					sum += att.vertices[(i - v + k - 1) * 3 + 2];
				}
				if (Math.abs(sum - 1) > 1e-3) badIndex ||= `${p} vertex ${v} weighs ${sum}`;
				i += n + 1;
			}
		}
		// 2. In the frame's pose every vertex lies where the cut image does.
		const sizes = new Map(rig.regions.map((g) => [g.name, [g.w, g.h]]));
		let asCut = 0;
		for (const p of r.parts) {
			const img = corners(rig.skel, p.name);
			if (!img || !(img.att instanceof RIG.MeshAttachment)) continue;
			const [w, h] = sizes.get(p.name);
			const reg = img.att.region;
			const m = p.matrix;
			for (let i = 0; i < img.v.length; i += 2) {
				const [u, v] = [
					(img.uvs[i] - reg.u) / (reg.u2 - reg.u),
					(img.uvs[i + 1] - reg.v) / (reg.v2 - reg.v),
				];
				const [x, y] = [(u - 0.5) * w, (0.5 - v) * h];
				asCut = Math.max(
					asCut,
					dist([m[0] * x + m[1] * y + m[4], m[2] * x + m[3] * y + m[5]], [img.v[i], img.v[i + 1]]) /
						r.scale,
				);
			}
		}
		// 3. The poses. Near the squat (the bind): each knee folded 20° further and opened 40°, a step, a
		//    lean and a twist — the skin bends there without squeezing and every shared pixel holds. And
		//    straightened: the setup, every hip and knee unbent 110–140° from the squat.
		const knee = Object.fromEntries(
			SIDES.map((s) => [s, Math.sign(r.fit.frame[`shin_${s}`].rotate)]),
		);
		const turned = (deg) => (skel) => {
			for (const s of SIDES) skel.findBone(`shin_${s}`).rotation += knee[s] * deg;
		};
		const NEAR = [
			['each knee folded 20° further', () => rig.pose('frame', 0, {}, t, rig.data, turned(20))],
			['each knee opened 40°', () => rig.pose('frame', 0, {}, t, rig.data, turned(-40))],
			['a step', () => rig.pose('frame', 0, { step_l: 1, step_r: -1 }, t)],
			['a lean', () => rig.pose('frame', 0, { lean: 20 }, t)],
			['a lean the other way and a twist', () => rig.pose('frame', 0, { lean: -20, twist: 12 }, t)],
		];
		const STRAIGHT = ['the legs straight (the setup)', () => rig.pose(null)];
		// The pixels two parts both draw near a joint, carried on each part's mesh from the frame's pose;
		// `line`: those on the joint's own line across the limb (within a tenth of its band of it).
		const SEAMS = [
			['torso', 'pelvis', 'pelvis_image'],
			...SIDES.flatMap((s) => [
				['pelvis', `thigh_${s}`, `thigh_${s}_image`],
				[`thigh_${s}`, `shin_${s}`, `shin_${s}_image`],
				[`shin_${s}`, `foot_${s}`, `foot_${s}`],
			]),
		];
		const seams = [];
		for (const [a, b, bone] of SEAMS) {
			const j = r.fit.bends?.[a]?.skin?.find((x) => x.bone === bone);
			const [ia, ib] = [corners(rig.skel, a), corners(rig.skel, b)];
			if (!j || !ia || !ib) {
				seams.push({ a, b, pts: [], line: [] });
				continue;
			}
			const pts = [];
			const line = [];
			const u = Math.hypot(...j.dir);
			const step = Math.max(1, j.reach / 14);
			for (let dx = -j.reach; dx <= j.reach; dx += step)
				for (let dy = -j.reach; dy <= j.reach; dy += step) {
					const p = [j.at[0] + dx, j.at[1] + dy];
					// Within the joint's band (half its width either side of its line) and its reach.
					const along = Math.abs((dx * j.dir[0] + dy * j.dir[1]) / u);
					if (Math.hypot(dx, dy) > j.reach || along > j.width / 2) continue;
					if (!(drawnAs(r, a, p) || drawnAs(r, b, p))) continue;
					const [ca, cb] = [carriedOn(ia, p), carriedOn(ib, p)];
					if (!(ca && cb && ca.worst >= 0 && cb.worst >= 0)) continue;
					pts.push([ca, cb]);
					if (along <= 0.1 * j.width) line.push([ca, cb]);
				}
			seams.push({ a, b, pts, line });
		}
		// The legs' triangles over drawn pixels, as bound: none may turn over, none squeeze near the squat.
		const LEGS = [...SIDES.flatMap((s) => [`thigh_${s}`, `shin_${s}`, `foot_${s}`]), 'pelvis'];
		const drawnTris = Object.fromEntries(
			LEGS.map((p) => {
				const img = corners(rig.skel, p);
				const out = [];
				for (let k = 0; k < img.tris.length; k += 3) {
					const [i, j, l] = [img.tris[k], img.tris[k + 1], img.tris[k + 2]];
					const c = [0, 1].map((q) => (img.v[i * 2 + q] + img.v[j * 2 + q] + img.v[l * 2 + q]) / 3);
					if (drawnAs(r, p, c)) out.push([i, j, l, area(img.v, i, j, l)]);
				}
				return [p, out];
			}),
		);
		const measure = (what, skel, key) => {
			const out = {
				finite: true,
				crack: { d: 0, where: '' },
				folds: 0,
				foldAt: '',
				squeeze: { k: Infinity, where: '' },
			};
			for (const sl of skel.slots) {
				const img = corners(skel, sl.data.name);
				if (img && !img.v.every(Number.isFinite)) out.finite = false;
			}
			for (const sm of seams) {
				const [ia, ib] = [corners(skel, sm.a), corners(skel, sm.b)];
				for (const [ca, cb] of sm[key]) {
					const d = dist(placedOn(ia, ca), placedOn(ib, cb)) / r.scale;
					if (d > out.crack.d) out.crack = { d, where: `${sm.a} / ${sm.b}, ${what}` };
				}
			}
			for (const [p, tris] of Object.entries(drawnTris)) {
				const img = corners(skel, p);
				for (const [i, j, l, A] of tris) {
					if (Math.abs(A) < 1e-9) continue;
					const k = area(img.v, i, j, l) / A;
					if (!(k > 0)) {
						out.folds++;
						out.foldAt ||= `${p}, ${what}`;
					}
					if (k < out.squeeze.k) out.squeeze = { k, where: `${p}, ${what}` };
				}
			}
			return out;
		};
		const near = NEAR.map(([what, poseOf]) => measure(what, poseOf(), 'pts'));
		const worst = (key, f) => near.reduce((a, b) => (f(b[key]) > f(a[key]) ? b : a));
		const nearCrack = worst('crack', (c) => c.d).crack;
		const nearSqueeze = worst('squeeze', (q) => -q.k).squeeze;
		const nearFolds = near.reduce((n, m) => n + m.folds, 0);
		const straight = measure(STRAIGHT[0], STRAIGHT[1](), 'line');
		const counted = seams
			.map((sm) => `${sm.a}/${sm.b} ${sm.pts.length} (${sm.line.length} on its line)`)
			.join(', ');
		log(
			`${parts.length - unmeshed.length} of ${parts.length} parts skinned; in the frame's pose every vertex ${asCut.toFixed(4)} px from the cut image; near the squat (${NEAR.length} poses) the legs' drawn triangles keep at least ${(100 * nearSqueeze.k).toFixed(0)}% of their area (${nearSqueeze.where}), ${nearFolds} turned over, shared pixels at most ${nearCrack.d.toFixed(2)} px apart (${nearCrack.where}); straightened, ${straight.folds} turned over (${straight.foldAt}), each joint's line at most ${straight.crack.d.toFixed(2)} px apart (${straight.crack.where}); seams: ${counted}`,
		);
		return (
			ok(
				'every cut part is a weighted mesh, the legs and pelvis skinned across their joints',
				!unmeshed.length && !unjointed.length,
				`${unmeshed.join(', ')} ${unjointed.join(', ')}`,
			) &
			ok(
				"each vertex's weights name its own bone and its joints' by index, summing to 1",
				!badIndex,
				badIndex,
			) &
			ok(
				"in the frame's pose every vertex is where the cut image is (≤ 0.01 px)",
				asCut <= 0.01,
				`${asCut} px`,
			) &
			ok('every pose draws every vertex finite', near.every((m) => m.finite) && straight.finite) &
			ok(
				'near the squat the legs bend without squeezing (≥ 20% of each drawn triangle, none turned over)',
				nearFolds === 0 && nearSqueeze.k >= 0.2,
				`${nearFolds} folds; ${nearSqueeze.k} at ${nearSqueeze.where}`,
			) &
			ok(
				'near the squat the parts at each leg joint and the waist draw their shared pixels together (≤ 2 px apart)',
				seams.every((sm) => sm.pts.length > 0) && nearCrack.d <= 2,
				`${nearCrack.d.toFixed(2)} px at ${nearCrack.where}; ${counted}`,
			) &
			// Straightened, a drawn squat is unbent 110–140° from where its skin is bound: one linear blend
			// across a joint cannot hold that (half-turn bones held it, but pulled the shared pixels 10 px
			// apart near the squat, where the rig works). The knees' outsides turn over: held to what it is.
			ok(
				`straightened from the squat, at most ${STRAIGHT_FOLDS} triangles turn over (the knees' outsides)`,
				straight.folds <= STRAIGHT_FOLDS,
				`${straight.folds} at ${straight.foldAt}`,
			) &
			ok(
				'straightened, each hip, knee, ankle and the waist stays closed (its line ≤ 8 px apart)',
				seams.every((sm) => sm.line.length > 0) && straight.crack.d <= 8,
				`${straight.crack.d.toFixed(2)} px at ${straight.crack.where}`,
			)
		);
	},

	/** The face, as on Half body: its bones on the drawn features, the head's pixels weighted to them. */
	face(M, log) {
		const got = requestOf(M);
		if (!got.ok) return ok('the parts request fits', false, got.problem);
		const r = got.value;
		const rig = made(M, r);
		const t = M.fitTemplate(M.FULL_BODY_FACE, r.fit);
		const head = r.fit.bends?.head;
		const onFace = new Set((head?.skin ?? []).map((j) => j.bone));
		const chin = POSE[0][1] + (TRACK.face.landmarks[152][1] * H - POSE[0][1]);
		const moves = {};
		let away = 0;
		const frameAt = Object.fromEntries(
			rig.skel.slots.map((sl) => [sl.data.name, corners(rig.skel, sl.data.name)]),
		);
		for (const [ch, v] of [
			['blink_l', 1],
			['jaw', 1],
			['gaze_x', 1],
			['smile_l', 1],
		]) {
			const skel = rig.pose('frame', 0, { [ch]: v }, t);
			let most = 0;
			for (const sl of skel.slots) {
				const [a, b] = [frameAt[sl.data.name], corners(skel, sl.data.name)];
				if (!a || !b) continue;
				for (let i = 0; i < a.v.length; i += 2) {
					const d = dist([a.v[i], a.v[i + 1]], [b.v[i], b.v[i + 1]]) / r.scale;
					const [, y] = toFrame(r, a.v[i], a.v[i + 1]);
					if (sl.data.name === 'head') most = Math.max(most, d);
					else if (
						y > chin + 12 &&
						!/^(eye|pupil|lid|brow|cheek|nose|mouth|lip|teeth|tongue)/.test(sl.data.name)
					)
						away = Math.max(away, d);
				}
			}
			moves[ch] = most;
		}
		log(
			`the head skinned to ${onFace.size} bones (${[...onFace].filter((b) => /^(lid|pupil|brow|jaw|mouth|lip|nose)/.test(b)).length} of the face's); the head's pixels move ${Object.entries(
				moves,
			)
				.map(([c, d]) => `${c} ${d.toFixed(1)}`)
				.join(', ')} px; below the chin at most ${away.toFixed(3)} px`,
		);
		return (
			ok(
				"the face's bones sit on the drawn features (the fit places them)",
				!!r.fit.features && Object.keys(r.fit.features.at ?? {}).length > 5,
				JSON.stringify(r.fit.features?.at ?? null).slice(0, 120),
			) &
			ok(
				"the head's pixels are weighted to the face's bones",
				['lid_upper_l', 'lid_upper_r', 'pupil_l', 'jaw', 'mouth_corner_l'].every((b) =>
					onFace.has(b),
				),
				[...onFace].join(', '),
			) &
			ok(
				'Blink, Mouth open, Gaze and Smile each move the drawn head (≥ 0.5 px)',
				Object.values(moves).every((d) => d >= 0.5),
				JSON.stringify(moves),
			) &
			ok('and nothing below the chin', away < 0.01, `${away}`)
		);
	},

	/** The hands' module: with fingers, simple and none, each makes the rig, which poses the frame. */
	modules(M, log) {
		const out = [];
		let good = true;
		for (const opt of ['fingers', 'simple', 'none']) {
			const t = M.templateWithModules(M.FULL_BODY_FACE, opt === 'fingers' ? {} : { hands: opt });
			const got = requestOf(M, t);
			if (!ok(`hands ${opt}: the parts request fits`, got.ok, got.problem)) {
				good = false;
				continue;
			}
			const r = got.value;
			const rig = made(M, r, t);
			const of = (bone) => toFrame(r, ...boneAt(rig.skel, bone));
			let worst = 0;
			for (const s of SIDES)
				for (const [bone, k] of [
					[`upper_arm_${s}`, JOINT.shoulder[s]],
					[`thigh_${s}`, JOINT.hip[s]],
					[`shin_${s}`, JOINT.knee[s]],
					[`foot_${s}`, JOINT.ankle[s]],
				])
					worst = Math.max(worst, dist(of(bone), POSE[k]));
			const fingers = Object.keys(r.fit.fingers ?? {}).length;
			const merged = Object.entries(r.merge ?? {}).map(([a, b]) => `${a}→${b}`);
			out.push(
				`${opt}: ${rig.rigged.skeleton.bones.length} bones, ${fingers} fingers placed${merged.length ? `, ${merged.join(', ')}` : ''}, joints ${worst.toFixed(4)} px`,
			);
			good =
				ok(
					`hands ${opt}: a valid .irig`,
					M.irigDocProblem(rig.rigged.skeleton) === null,
					M.irigDocProblem(rig.rigged.skeleton),
				) &
					ok(
						`hands ${opt}: the frame clip poses the arms and legs (≤ 0.5 px)`,
						worst <= 0.5,
						`${worst}`,
					) &
					ok(
						`hands ${opt}: ${opt === 'fingers' ? 'each finger bone placed on the tracked hand' : opt === 'none' ? 'each hand drawn into its forearm' : 'one bone per hand, no fingers'}`,
						opt === 'fingers'
							? fingers === 30
							: opt === 'none'
								? merged.length === 2 && merged.every((m) => /^hand_[lr]→lower_arm_[lr]$/.test(m))
								: fingers === 0 && !merged.length,
						`${fingers} fingers, ${merged}`,
					) && good;
		}
		log(out.join('; '));
		return good;
	},

	/** 🎥 Motion from the squatting clip drives the rig; the leg IK made 3D; 👣 Plant feet holds the feet. */
	capture(M, log) {
		const got = requestOf(M);
		if (!got.ok) return ok('the parts request fits', false, got.problem);
		const r = got.value;
		const rig = made(M, r);
		const track = squatTrack();
		const imp = import3d(M, rig, r, track);
		const play = player(rig.atlasText, imp.out.irig, 'imp');
		// The import draws the squat: each frame's hips, knees and ankles where the track has them, the
		// knees bent as the frame's are.
		let off = { d: 0, where: '' };
		let bent = Infinity;
		for (let i = 0; i < track.frames.length; i += 4) {
			const t = i / FPS;
			const skel = play(t);
			const P = track.frames[i].pose.landmarks;
			for (const s of SIDES)
				for (const [bone, k] of [
					[`thigh_${s}`, JOINT.hip[s]],
					[`shin_${s}`, JOINT.knee[s]],
					[`foot_${s}`, JOINT.ankle[s]],
				]) {
					const d = dist(boneAt(skel, bone), imp.toRig(P[k])) / imp.lineUp.k;
					if (d > off.d) off = { d, where: `${bone} at ${t.toFixed(2)} s` };
				}
			for (const s of SIDES) {
				const [h, k, a] = [`thigh_${s}`, `shin_${s}`, `foot_${s}`].map((n) => boneAt(skel, n));
				const [u, v] = [sub(h, k), sub(a, k)];
				const cos = (u[0] * v[0] + u[1] * v[1]) / Math.hypot(...u) / Math.hypot(...v);
				bent = Math.min(bent, 180 - (Math.acos(cos) * 180) / Math.PI);
			}
		}
		// The leg IK made 3D, its knee poles in front of the knees; then 👣 Plant feet on the import.
		const tpl = imp.tpl;
		const limbs = SIDES.map((s) => tpl.controls.limbs[`leg_${s}`]);
		const ik = imp.out.doc.ik ?? [];
		const poles = SIDES.map((s) => imp.out.doc.bones?.[`knee_pole_${s}`]?.depth ?? NaN);
		const planted = M.plantFeet3d({ irig: imp.out.irig, doc: imp.out.doc, clip: 'imp', limbs });
		let held = { d: Infinity, where: '' };
		let contacts = [];
		let swayed = 0;
		if (!planted.error) {
			contacts = SIDES.map((s) => planted.contacts[`leg_ik_${s}`] ?? []);
			const baked = M.rebakeClip3d({ irig: imp.out.irig, doc: planted.doc, clip: 'imp' });
			const after = player(rig.atlasText, baked.irig, 'imp');
			held = { d: 0, where: '' };
			SIDES.forEach((s, i) => {
				for (const c of contacts[i]) {
					const at0 = boneAt(after(c.from), `foot_${s}`);
					for (let t = c.from; t <= c.to + 1e-9; t += 1 / FPS) {
						const d = dist(boneAt(after(t), `foot_${s}`), at0);
						if (d > held.d) held = { d, where: `foot_${s} at ${t.toFixed(2)} s` };
						swayed = Math.max(swayed, dist(boneAt(after(t), 'hip'), boneAt(after(c.from), 'hip')));
					}
				}
			});
		}
		const covers = contacts.every(
			(cs) => cs.length >= 1 && cs[0].from <= 2 / FPS && cs[cs.length - 1].to >= CLIP_S - 2 / FPS,
		);
		const spans = contacts.map((cs) =>
			cs.map((c) => `${c.from.toFixed(2)}–${c.to.toFixed(2)} s`).join(' '),
		);
		log(
			`the import (${track.frames.length} frames, following positions) puts the hips, knees and ankles at most ${off.d.toFixed(2)} px off the track (${off.where}), the knees bent at least ${bent.toFixed(0)}°; ${ik.length} 3D IKs, knee poles ${poles.join(' / ')} deep; 👣 Plant feet: ${planted.error ?? spans.join(' | ')}, each foot held within ${held.d.toFixed(3)} units (${held.where}) while the hips sway ${swayed.toFixed(1)}`,
		);
		return (
			// The import reaches the tracked ankles with the rig's fitted lengths (a thigh at most 1.5× its
			// drawn length), so a knee sits a few px off the tracker's.
			ok(
				'the 🎥 Motion 3D import of the squatting clip draws its hips, knees and ankles (≤ 10 px off)',
				off.d <= 10,
				`${off.d} at ${off.where}`,
			) &
			ok('…the knees deeply bent all through (≥ 100° in the picture)', bent >= 100, `${bent}`) &
			ok(
				"the rig made 3D has both legs' IK, their knee poles in front of the knees",
				SIDES.every((s) =>
					ik.some((k) => k.name === `leg_ik_${s}` && k.pole === `knee_pole_${s}`),
				) && poles.every((z) => z > 0),
				`${JSON.stringify(ik.map((k) => k.name))} ${poles}`,
			) &
			ok(
				'👣 Plant feet finds each foot planted all through the squat',
				!planted.error && covers,
				planted.error ?? JSON.stringify(spans),
			) &
			ok(
				'…and holds it where it landed while the hips sway (≤ 0.5 units)',
				held.d <= 0.5 && swayed > 2,
				`${held.d} at ${held.where}; hips ${swayed}`,
			)
		);
	},
	/**
	 * Legs and the pelvis taken from another frame (per-part frames, the ◧ chips): frame 44 draws the
	 * squat turned 12° at 0.85 its size, its right knee 1.3 times as far from the hip. Each part is read
	 * off that frame by its place there and sent with that cut, a lent leg keeps that frame's length,
	 * and the rig still poses as this frame with every other part where this frame's cut puts it.
	 */
	lent(M, log) {
		const LENT = ['pelvis', 'thigh_r', 'shin_r', 'foot_r'];
		const other = otherTrack(12, 0.85, 1.3);
		const from = {
			job: 'f2r-squat-0044',
			cut: { ...CUT, clip: { id: 'squat', frame: 44 } },
			track: other,
		};
		const alone = requestOf(M);
		const there = requestOf(M, M.FULL_BODY_FACE, other);
		const got = requestOf(
			M,
			M.FULL_BODY_FACE,
			TRACK,
			M.FULL_BODY_FACE,
			Object.fromEntries(LENT.map((p) => [p, from])),
		);
		if (!ok('the parts request fits with legs from another frame', got.ok, got.problem))
			return false;
		const r = got.value;
		const matrixOf = (req, n) => req.parts.find((p) => p.name === n).matrix;
		const near = (a, b, e) => a.every((v, i) => Math.abs(v - b[i]) < e);
		const read = LENT.filter((n) => {
			const p = r.parts.find((x) => x.name === n);
			return (
				p.source?.job === from.job &&
				Math.abs(p.source.scale - there.value.scale) < 1e-9 &&
				near(p.matrix, matrixOf(there.value, n), 1e-6) &&
				!near(p.matrix, matrixOf(alone.value, n), 1)
			);
		});
		const rest = r.parts
			.filter((p) => !LENT.includes(p.name))
			.filter((p) => p.source || !near(p.matrix, matrixOf(alone.value, p.name), 1e-6))
			.map((p) => p.name);
		const length = (req, b) => Math.hypot(req.fit.bones[b].x, req.fit.bones[b].y);
		const rig = made(M, r);
		const of = (bone) => toFrame(r, ...boneAt(rig.skel, bone));
		const err = {};
		for (const s of SIDES) {
			err[`shoulder_${s}`] = dist(of(`upper_arm_${s}`), POSE[JOINT.shoulder[s]]);
			err[`elbow_${s}`] = dist(of(`lower_arm_${s}`), POSE[JOINT.elbow[s]]);
			err[`hip_${s}`] = dist(of(`thigh_${s}`), POSE[JOINT.hip[s]]);
			err[`knee_${s}`] = dist(of(`shin_${s}`), POSE[JOINT.knee[s]]);
			err[`ankle_${s}`] = dist(of(`foot_${s}`), POSE[JOINT.ankle[s]]);
		}
		const worst = Object.entries(err).sort((a, b) => b[1] - a[1])[0];
		const [mine, theirs, lent] = [alone.value, there.value, r].map((q) => length(q, 'shin_r'));
		log(
			`${LENT.join(', ')} from frame 44: ${read.length}/${LENT.length} read off it; the right thigh ${lent.toFixed(2)} long (this frame ${mine.toFixed(2)}, frame 44 ${theirs.toFixed(2)}); worst joint ${worst[0]} ${worst[1].toFixed(4)} px`,
		);
		return (
			ok(
				'each lent part is read off frame 44 by its place there, and sent with that cut',
				read.length === LENT.length,
				`read: ${read.join(', ')}`,
			) &
			ok(
				"a lent thigh keeps frame 44's length, not this frame's",
				Math.abs(lent - theirs) < 1e-6 && Math.abs(theirs - mine) > 1,
				`${lent} vs ${theirs} (this frame ${mine})`,
			) &
			ok(
				'the rig still poses as this frame: every arm and leg joint within 0.5 px',
				worst[1] <= 0.5,
				`${worst[0]} ${worst[1]} px`,
			) &
			ok(
				"every other part comes back where this frame's own cut puts it",
				rest.length === 0,
				rest.join(', '),
			)
		);
	},
};

/** A planted mutant of the shipped code per guard: each must turn its guard red. */
const MUTANTS = [
	[
		'joints',
		"the legs fitted but their lengths, shortening and the hip's move not applied",
		'server/rigFrameFit.ts',
		'placedLegs?.apply(fit);',
		'',
	],
	[
		'rest',
		'the root at the hips, not on the ground under the feet',
		'server/rigFrameFit.ts',
		"? [hips[0], Math.max(legs.l.ankle[1], legs.r.ankle[1]) + w0('foot_l')[1] / k]",
		'? hips',
	],
	[
		'rest',
		'a leg at its drawn length (a thigh toward the camera short at rest)',
		'server/rigFrameFit.ts',
		'const share = Math.max(1 / LEG_STRETCH, j.legDrawn?.[part] ?? 1);',
		'const share = 1;',
	],
	[
		'rest',
		'the foot not turned along its drawn heel → toe',
		'server/rigFrameFit.ts',
		'rotate: wrap((seen ? deg(g.toe) - out : 0) - above),',
		'rotate: 0,',
	],
	[
		'skin',
		'the thigh not skinned over the pelvis at the hip',
		'server/rigFrameFit.ts',
		'both(pelvisSide, thighSide, Hs, hipAcross, hip, hipReach);',
		'',
	],
	[
		'skin',
		'no waist: the torso and the pelvis rigid on their bones',
		'server/rigFrameFit.ts',
		"both(['torso', 'spine'], ['pelvis', 'pelvis_image'], waist, unit(down), band, shoulders);",
		'',
	],
	[
		'skin',
		"the knee's reach past the hip on a folded leg",
		'server/rigFrameFit.ts',
		'both(thighSide, shinSide, K, kneeAcross, knee, Math.min(knee, near(drawnThigh, drawnShin)));',
		'both(thighSide, shinSide, K, kneeAcross, knee, knee);',
	],
	[
		'skin',
		"the hip's reach into the waist's band",
		'server/rigFrameFit.ts',
		'const hipReach = Math.min(hip, near(drawnThigh, ...(waist ? [len(sub(waist, Hs))] : [])));',
		'const hipReach = hip;',
	],
	[
		'skin',
		'the leg bands sized by the drawn (foreshortened) length',
		'server/rigFrameFit.ts',
		'const [thigh, shin] = [restLength(`shin_${s}`), restLength(`foot_${s}`)];',
		'const [thigh, shin] = [0.6 * len(sub(K, Hs)), 0.6 * len(sub(A, K))];',
	],
	[
		'face',
		"the face's bones not placed on the drawn features",
		'server/rigFrameFit.ts',
		"const drawn = headDrawn && own.includes('head') ? frameFace(t, lengthened, headDrawn) : null;",
		'const drawn = null;',
	],
	[
		'modules',
		'a left-out hand not drawn into its forearm',
		'server/rigFrameFit.ts',
		'const merge = Object.fromEntries(cutParts.filter((n) => into[n]).map((n) => [n, into[n]]));',
		'const merge: Record<string, string> = {};',
	],
	[
		'capture',
		'the legs not following positions (the import never reaches the ankles)',
		'server/rigTemplates.ts',
		'limbs: sides((s) => [HALF_ARMS.follow(s), FACE_LEGS.follow(s)]),',
		'limbs: sides((s) => [HALF_ARMS.follow(s)]),',
	],
	[
		'capture',
		'no leg IK',
		'server/rigTemplates.ts',
		'const FULL_FACE_IK = builtinIk(true);',
		'const FULL_FACE_IK = builtinIk(false);',
	],
	[
		'lent',
		"a lent part placed by this frame's fit",
		'server/rigFrameFit.ts',
		'const there = framePlacements(t, f2.value.fit, [part]);',
		'const there = framePlacements(t, base, [part]);',
	],
	[
		'lent',
		"a lent leg keeping this frame's length",
		'server/rigFrameFit.ts',
		'\t\t[`thigh_${s}`, `shin_${s}`],\n\t\t[`shin_${s}`, `foot_${s}`],\n',
		'',
	],
	[
		'lent',
		"the frame clip not bringing a lent leg's knee in to where this frame draws it",
		'server/rigFrameFit.ts',
		'lengthened.frame![lb] = { ...at, x: L.x * (f - 1), y: L.y * (f - 1) };',
		'',
	],
];

const only = process.argv.includes('--only')
	? process.argv[process.argv.indexOf('--only') + 1]
	: null;
const M0 = await load();
const t0 = Date.now();
for (const [name, guard] of Object.entries(GUARDS)) {
	if (only && name !== only) continue;
	console.log(`${name}`);
	guard(M0, (line) => console.log(`    ${line}`));
}
if (!process.argv.includes('--no-mutants')) {
	let caught = 0;
	const run = MUTANTS.filter(([g]) => !only || g === only);
	for (const [guard, name, file, find, replace] of run) {
		const M = await load({ name, file, find, replace });
		const [c, f] = [checks, fails];
		quiet = true;
		let red;
		try {
			red = !GUARDS[guard](M, () => {});
		} catch {
			red = true;
		}
		quiet = false;
		[checks, fails] = [c, f];
		if (ok(`mutant (${guard}): ${name}`, red)) caught++;
	}
	console.log(`  ${caught}/${run.length} mutants caught`);
}
console.log(
	`\nframe-rig-squat: ${checks - fails}/${checks} checks (${((Date.now() - t0) / 1000).toFixed(1)} s)`,
);
process.exit(fails ? 1 : 0);
