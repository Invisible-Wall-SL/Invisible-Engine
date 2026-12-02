// The head's and the neck's turn after a 3D capture, read as the graph editor reads it (the owner,
// 2026-12-02: "something is still wrong with the neck and head rotation in the tracking, I had switch
// around the curve for rotation 3d and twist, and it worked better"), headless on the SHIPPED code: a
// synthetic performer whose head turns about its neck (Face Landmarker's matrix and its points agree),
// imported in 3D as the page does (`owner-sheet.mjs`) into the owner's 🗺 From my sheet rig and into
// Half body, each bone's `orient` keys read by the page's own `boneAlong`, `GRAPH_CHANS` labels and
// `anglesAlong` as its curves `rotation 3D`, `tilt` and `twist`. 📍 Follow positions (the page's
// default) used to bend the neck after the face sliding across the picture as the head turned (by its
// depth, which the rig's face does not share) and counter-roll the head as far: a 30° turn read as 21°
// of the neck's rotation 3D and −21° of the head's. Asserted, with Follow positions and Angles only:
//  - turn: a head turned 30° either way keys the head's twist 30° and nothing else: no rotation 3D or
//    tilt on the head, the neck straight;
//  - roll: a head rolled 15° keys rotation 3D alone (no twist or tilt anywhere), the neck never bent
//    against the roll, the head's roll in the world the face's;
//  - nod: a nod of 15° keys the head's tilt alone;
//  - measured: the slide a turn gives the face is the performer's own, measured over the capture: a
//    shallow face and a deep one both leave the neck straight while turned, and a slide later in the
//    same capture bends it as far as a slide alone does;
//  - every guard is mutation-checked: a planted mutant of the shipped code turns its check red.
//   node tools/rigger-spike/motion-head-axes.mjs [--only <guard>] [--no-mutants]
import * as P from './performer3d.mjs';
import { FPS, RIG, imported, ownerRig, runGate } from './owner-sheet.mjs';

const r1 = (v) => Math.round(v * 10) / 10;

// ---- a performer whose head turns about its neck ----------------------------------------------------
/** The top of the performer's neck (C1), rig frame, metres from the hips' middle. */
const C1 = [0, 0.62, -0.02];
/** Face Landmarker's eye and mouth corners about C1 (metres), the face `depth` in front of it. */
const facePoints = (depth) => [
	[33, [-0.045, 0.07, depth - 0.005]],
	[133, [-0.015, 0.07, depth + 0.005]],
	[362, [0.015, 0.07, depth + 0.005]],
	[263, [0.045, 0.07, depth - 0.005]],
	[61, [-0.025, 0, depth]],
	[291, [0.025, 0, depth]],
];
const headTurn = ({ yaw = 0, roll = 0, nod = 0 }) => P.mm(P.rz(roll), P.mm(P.ry(yaw), P.rx(nod)));
/**
 * A track of `n` frames, the body still and the head at `at(i)`: `yaw` toward the picture's right,
 * `roll` counter-clockwise in the picture, `nod` its chin down (degrees), `slide` moved across
 * (metres); Face Landmarker's matrix that turn, its points where the head puts them.
 */
function track(at, n, depth = 0.085) {
	const pts = facePoints(depth);
	const t = P.track(n, FPS, (i) => ({ pose: {}, opts: { hands: true, face: headTurn(at(i)) } }));
	t.frames.forEach((f, i) => {
		const R = headTurn(at(i));
		const top = P.add(C1, [at(i).slide ?? 0, 0, 0]);
		const lm = f.face.landmarks.map((p) => p.slice());
		for (const [k, v] of pts) {
			const w = P.add(top, P.ap(R, v));
			lm[k] = [0.5 + w[0] * 0.5, 0.45 - w[1] * 0.5];
		}
		f.face.landmarks = lm;
	});
	return t;
}
/** 0 → 1 over the eight frames from `from`, then held (the first second is the import's neutral). */
const ramp = (i, from = 24) => Math.min(1, Math.max(0, (i - from) / 8));
const N = 40;
/** A time the motion is held at its full extent and the trackers' smoothing has settled. */
const HELD = (N - 2) / FPS;

// ---- the rigs, the import, the curves -------------------------------------------------------------
/** An irig's skeleton without its drawings, posed at its setup (the reference overlay's line-up). */
function skeletonData(irig) {
	return new RIG.SkeletonJson(
		new RIG.AtlasAttachmentLoader(new RIG.TextureAtlas('')),
	).readSkeletonData({ skeleton: irig.skeleton, bones: irig.bones });
}
/** The picture's shoulders on the rig's (as the reference overlay lines them up by default). */
function lineUp(irig) {
	const s = new RIG.Skeleton(skeletonData(irig));
	s.setToSetupPose();
	s.updateWorldTransform(RIG.Physics.update);
	const [l, r] = ['l', 'r'].map((x) => s.findBone(`upper_arm_${x}`));
	const k = Math.hypot(r.worldX - l.worldX, r.worldY - l.worldY) / 180;
	return { k, x0: (l.worldX + r.worldX) / 2 - k * 500, y0: (l.worldY + r.worldY) / 2 + k * 200 };
}
const RIGS = {
	"the owner's sheet rig": (M) => ownerRig(M),
	'Half body': (M) => {
		const tpl = M.HALF_BODY;
		const regions = tpl.parts.map((p) => ({ name: p.name, w: p.size[0], h: p.size[1] }));
		const irig = M.templateRig(tpl, regions).skeleton;
		return { M, tpl, irig, setup: irig.slots.map((s) => s.name) };
	},
};
/** The page's reading of the curves: its graph's labels for the orient fields, and `boneAlong`. */
function graphOf(M, irig) {
	const fields = Object.fromEntries(
		[...M.pageText.matchAll(/\{ ch: "orient", field: "(\w+)", vi: 0, label: "([^"]+)"/g)].map(
			(m) => [m[2], m[1]],
		),
	);
	const boneAlong = new Function('skeletonData', `${M.pageSource('boneAlong')}\nreturn boneAlong;`)(
		skeletonData(irig),
	);
	return { fields, boneAlong };
}
/**
 * `capture` imported into `rig` in 3D (following positions unless `angles`): each bone's curve by
 * label at `t`, as the graph editor draws it (0 where the bone has no 3D turn).
 */
function run(rig, capture, { angles = false } = {}) {
	const M = rig.M;
	const opts = angles
		? {}
		: { follow: { lineUp: lineUp(rig.irig), depths: { ...rig.tpl.rig3d.depths } } };
	const out = imported(rig, capture, opts);
	const orient = M.I.authoringOf(out.irig, out.doc, 'imp').orient;
	const g = graphOf(M, out.irig);
	return (bone, label, t = HELD) => {
		const keys = orient[bone] ?? [];
		const field = g.fields[label];
		if (!field) throw new Error(`the graph has no curve "${label}"`);
		if (!keys.length) return 0;
		const along = g.boneAlong(bone);
		// Each key read nearest the one before (`orientCurve`), the curve between them from the last.
		let ref;
		const read = keys.map((k) => (ref = M.B.anglesAlong(k.value, along, ref)));
		const at = keys.reduce((j, k, n) => ((k.time ?? 0) <= t + 1e-9 ? n : j), 0);
		return M.B.anglesAlong(M.B.boneKeysAt({ orient: keys }, t).orient, along, read[at])[field];
	};
}
const NECK = ['neck', 'neck_upper'];
const MODES = [
	['Follow positions', {}],
	['Angles only', { angles: true }],
];
const neckBend = (c) => NECK.reduce((s, b) => s + c(b, 'rotation 3D'), 0);

const GUARDS = {
	/** A head turned 30° either way keys the head's twist alone; the neck stays straight. */
	turn(M, ok, log) {
		let good = true;
		for (const [rigName, make] of Object.entries(RIGS)) {
			const rig = make(M);
			for (const yaw of [30, -30]) {
				const capture = track((i) => ({ yaw: yaw * ramp(i) }), N);
				for (const [mode, opts] of MODES) {
					const c = run(rig, capture, opts);
					const head = ['rotation 3D', 'tilt', 'twist'].map((l) => c('head', l));
					const neck = NECK.flatMap((b) => ['rotation 3D', 'tilt', 'twist'].map((l) => c(b, l)));
					const what = `${rigName}, ${mode}, turned ${yaw}°`;
					log(`${what}: head ${head.map(r1).join(' / ')}, neck ${neck.map(r1).join(' / ')}`);
					good =
						ok(
							`turn (${what}): the head's twist is the turn`,
							Math.abs(head[2] - yaw) <= 1.5,
							r1(head[2]),
						) &&
						ok(
							`turn (${what}): no rotation 3D or tilt on the head`,
							Math.abs(head[0]) <= 2 && Math.abs(head[1]) <= 2,
							`${r1(head[0])} ${r1(head[1])}`,
						) &&
						ok(
							`turn (${what}): the neck stays straight`,
							neck.every((v) => Math.abs(v) <= 1.5),
							neck.map(r1).join(' '),
						) &&
						good;
				}
			}
		}
		return good;
	},

	/** A head rolled 15° keys rotation 3D alone; the neck never bends against it. */
	roll(M, ok, log) {
		let good = true;
		for (const [rigName, make] of Object.entries(RIGS)) {
			const rig = make(M);
			const capture = track((i) => ({ roll: 15 * ramp(i) }), N);
			for (const [mode, opts] of MODES) {
				const c = run(rig, capture, opts);
				const bend = neckBend(c);
				const off = ['head', ...NECK].flatMap((b) => [c(b, 'tilt'), c(b, 'twist')]);
				const what = `${rigName}, ${mode}`;
				log(
					`${what}: neck ${r1(bend)}°, head ${r1(c('head', 'rotation 3D'))}°, tilt/twist ${off.map(r1).join(' ')}`,
				);
				good =
					ok(
						`roll (${what}): no twist or tilt anywhere`,
						off.every((v) => Math.abs(v) <= 1),
						off.map(r1).join(' '),
					) &&
					ok(`roll (${what}): the neck never bends against the roll`, bend >= -0.5, r1(bend)) &&
					ok(
						`roll (${what}): the head rolls in the world as the face does`,
						Math.abs(bend + c('head', 'rotation 3D') - 15) <= 1.5,
						r1(bend + c('head', 'rotation 3D')),
					) &&
					good;
			}
		}
		return good;
	},

	/** A nod keys the head's tilt alone. */
	nod(M, ok, log) {
		let good = true;
		for (const [rigName, make] of Object.entries(RIGS)) {
			const rig = make(M);
			const c = run(
				rig,
				track((i) => ({ nod: 15 * ramp(i) }), N),
			);
			const head = ['rotation 3D', 'tilt', 'twist'].map((l) => c('head', l));
			const bend = neckBend(c);
			log(`${rigName}: head ${head.map(r1).join(' / ')}, neck ${r1(bend)}°`);
			good =
				ok(
					`nod (${rigName}): the head's tilt is the nod`,
					Math.abs(head[1] - 15) <= 1.5,
					r1(head[1]),
				) &&
				ok(
					`nod (${rigName}): no rotation 3D or twist on the head, the neck straight`,
					Math.abs(head[0]) <= 1 && Math.abs(head[2]) <= 1 && Math.abs(bend) <= 1,
					`${r1(head[0])} ${r1(head[2])} ${r1(bend)}`,
				) &&
				good;
		}
		return good;
	},

	/** The turn's slide is measured: shallow and deep faces stay straight, a later slide still bends. */
	measured(M, ok, log) {
		let good = true;
		const rig = RIGS['Half body'](M);
		// Turned 30° and back, then slid 1 cm across: one capture, so the turn is measured beside it.
		const n = 76;
		const TURNED = 42 / FPS;
		const SLID = (n - 2) / FPS;
		const turnThenSlide = (i) => ({ yaw: 30 * (ramp(i) - ramp(i, 44)), slide: 0.01 * ramp(i, 60) });
		const alone = neckBend((b, l) =>
			run(
				rig,
				track((i) => ({ slide: turnThenSlide(i).slide }), n),
			)(b, l, SLID),
		);
		for (const depth of [0.065, 0.11]) {
			const c = run(rig, track(turnThenSlide, n, depth));
			const [turned, slid] = [
				neckBend((b, l) => c(b, l, TURNED)),
				neckBend((b, l) => c(b, l, SLID)),
			];
			log(
				`a face ${depth * 100} cm deep: the neck ${r1(turned)}° turned, ${r1(slid)}° slid (a slide alone ${r1(alone)}°)`,
			);
			good =
				ok(
					`measured (${depth * 100} cm deep): the neck stays straight while the head is turned`,
					Math.abs(turned) <= 1.5,
					r1(turned),
				) &&
				ok(
					`measured (${depth * 100} cm deep): a slide later bends it as a slide alone does`,
					Math.abs(alone) >= 3 && Math.abs(slid - alone) <= 1,
					`${r1(slid)} vs ${r1(alone)}`,
				) &&
				good;
		}
		// Slid 1 cm, then turned 30° either way while slid: the turn leaves the neck as the slide bent it.
		for (const yaw of [30, -30]) {
			const c = run(
				rig,
				track((i) => ({ slide: 0.01 * ramp(i), yaw: yaw * ramp(i, 44) }), n),
			);
			const bend = neckBend((b, l) => c(b, l, SLID));
			log(`slid, then turned ${yaw}°: the neck ${r1(bend)}° (a slide alone ${r1(alone)}°)`);
			good =
				ok(
					`measured (slid, then turned ${yaw}°): the neck bent as the slide alone bends it`,
					Math.abs(bend - alone) <= 1,
					`${r1(bend)} vs ${r1(alone)}`,
				) && good;
		}
		return good;
	},
};

const GRAPH = (field, label) => `{ ch: "orient", field: "${field}", vi: 0, label: "${label}"`;
await runGate('motion-head-axes', GUARDS, [
	[
		'turn',
		'the face read where the turn slides it (its depth not taken off)',
		[
			[
				'rigMotion3d.ts',
				'return [p[0] - d * (R[2] - normal0[2]), p[1] + d * (R[5] - normal0[5])];',
				'return p;',
			],
		],
	],
	[
		'measured',
		"the rig's marks placed at their depths (the rig's face slides as it turns)",
		[
			[
				'rigMotion3d.ts',
				'const o = apply3(worldOf(b.parent), [b.x, b.y, 0]);',
				'const o = apply3(worldOf(b.parent), offsetOf(b));',
			],
		],
	],
	[
		'turn',
		"the graph's rotation 3D and twist curves swapped",
		[
			['view.html', GRAPH('rotate', 'rotation 3D'), GRAPH('twist', 'rotation 3D')],
			['view.html', GRAPH('twist', 'twist'), GRAPH('rotate', 'twist')],
		],
	],
	[
		'turn',
		"a bone's tilt and twist read about its x, not its length",
		[
			[
				'view.html',
				'return child ? Math.atan2(child.y, child.x) * 180 / Math.PI : 0;',
				'return 0;',
			],
		],
	],
	[
		'turn',
		'anglesOf reads the twist from the view axis',
		[
			[
				'rig2p5d.ts',
				'const twist = Math.atan2(m[7], m[8]) * DEG;',
				'const twist = Math.atan2(m[3], m[0]) * DEG;',
			],
		],
	],
	[
		'roll',
		'the bend that lands the turned marks, unbounded',
		[
			[
				'rigMotion3d.ts',
				'const d1 = Math.min(Math.max(turned, Math.min(0, still)), Math.max(0, still));',
				'const d1 = turned;',
			],
		],
	],
	[
		'measured',
		'a fixed depth for every face (the prior, not the capture)',
		[['rigMotion3d.ts', 'return det > 1e-12 && Number.isFinite(d) ? d : prior;', 'return prior;']],
	],
]);
