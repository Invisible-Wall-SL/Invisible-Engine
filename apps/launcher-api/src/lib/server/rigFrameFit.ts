/**
 * Frame to rig, the fit and the frame's pose (docs/design/frame-to-rig.md §4.6, phase F2b).
 *
 * A cut (F1) keeps the joints it was made from (`track.json`, 🎥 Motion's frame with any joint the
 * author dragged). From them, as `tools/frame-to-rig/proof.py fit()` does:
 *
 * - **The scale**: the template's shoulder width over the frame's, so 1 rig unit is the same share
 *   of the character in both; the rig's origin sits at the hips' middle.
 * - **The fit** (`RigFit`): each chain bone keeps the template's direction and takes the frame's
 *   length (the chest's height, the neck to the head, the upper arms and forearms), and the frame's
 *   pose is the clip `frame`: every chain bone turned so its child lands on its joint. The chest
 *   follows the shoulder line, the neck the drawn neck up to the jaw's middle (where the head
 *   turns), the head the eyes' line, each hand its middle finger's knuckle.
 * - **The fingers** sit where the frame's hand has them, so the hand is one mesh weighted to them
 *   (`bends`, a branch per digit): a curl folds the drawn finger, not a bone beside it.
 * - **Where each part's image sits** in that pose (`framePlacements`): the attachment's world
 *   matrix, read off engine-rig posing the fitted rig, as a game poses it. atlas-tool cuts each
 *   part's canvas through its inverse (`rig_frame_parts.py`), so the rig posed as the frame draws
 *   the frame again.
 * - **Each taken prop hangs from a bone of its own** at its pivot (the middle of its pixels, the top
 *   of one that swings), a child of the bone its host is drawn on (`head_image` for glasses, so they
 *   stay on the drawn eyes; the finger it sits on for a ring).
 */
import * as rig from 'engine-rig';
import { tracksFace } from '../rigFrameScore';
import { faceNote, frameFace } from './rigFrameFace';
import { templateRig, type RigTemplate, type TemplateRegion } from './rigTemplates';
import {
	boneWorld,
	type RigFit,
	type RigFitBend,
	type RigFitProp,
	type RigSkin,
	type RigSkinJoint,
	type RigSkinSpot,
} from './rigTemplateFit';

type Side = 'l' | 'r';
type P = [number, number];
const SIDES: Side[] = ['l', 'r'];
/** The template's `_l` is the PICTURE's left: the performer's right side (pose 12 / 14 / 16). */
const POSE: Record<Side, { shoulder: number; elbow: number; wrist: number; hip: number }> = {
	l: { shoulder: 12, elbow: 14, wrist: 16, hip: 24 },
	r: { shoulder: 11, elbow: 13, wrist: 15, hip: 23 },
};
/** Each eye's corners in the face mesh, by the picture's side. */
const EYE: Record<Side, [number, number]> = { l: [33, 133], r: [263, 362] };
/** The middle finger's knuckle: the hand turns to it. */
const KNUCKLE = 9;
/** The bones the fit places, and the chain bones whose lengths it takes from the frame. */
const NEEDS = [
	'spine',
	'chest',
	'neck',
	'head',
	'face',
	'eye_l',
	'eye_r',
	...SIDES.flatMap((s) => [`upper_arm_${s}`, `lower_arm_${s}`, `hand_${s}`]),
];
const LENGTHS = ['chest', 'head', 'face', ...SIDES.flatMap((s) => [`lower_arm_${s}`, `hand_${s}`])];

/** The bones the fit needs that `t` has not (Full body and Bust have no face to place). */
export function frameFitMissing(t: Pick<RigTemplate, 'bones'>): string[] {
	const has = new Set(t.bones.map((b) => b.name));
	return NEEDS.filter((n) => !has.has(n));
}
/** The jaw's middle in the face mesh (its corners and the chin): the top of the drawn neck. */
const JAW = [172, 397, 152];
/** A jaw drawn less than this share of the template's face height below the face: the template's. */
const MIN_DROP = 0.25;
/** Each digit's three bones at these hand landmarks (knuckle first); its tip is the next one. */
const DIGIT_JOINTS = {
	thumb: [1, 2, 3],
	index: [5, 6, 7],
	middle: [9, 10, 11],
	ring: [13, 14, 15],
	pinky: [17, 18, 19],
} as const;
/** The hand's mesh: columns × rows over its image (the image is centred on the wrist). */
const HAND_GRID: [number, number] = [24, 56];
/** A finger's weight ramps across this share of its width at the knuckle, and at the next joints. */
const KNUCKLE_RAMP = 0.9;
const JOINT_RAMP = 0.7;
/** An arm segment drawn shorter than this share of its length (the 3D points) is foreshortened. */
export const FORESHORTENED = 0.8;

/** Each leg's pose points (MediaPipe 25–32), by the picture's side as the arms'. */
const LEG: Record<Side, { knee: number; ankle: number; heel: number; toe: number }> = {
	l: { knee: 26, ankle: 28, heel: 30, toe: 32 },
	r: { knee: 25, ankle: 27, heel: 29, toe: 31 },
};
/** A leg's joints, in the frame's pixels. */
export interface LegJoints {
	knee: P;
	ankle: P;
	heel: P;
	toe: P;
}
/**
 * A leg segment drawn shorter than its length (the tracker's 3D points) is fitted at its length and
 * drawn short by the frame's pose (its image scaled along it, the next joint brought in), stretching
 * its art at most this much: a thigh pointing at the camera (a squat) keeps its length at rest.
 */
export const LEG_STRETCH = 1.5;

/** The joints of one frame, in the frame's pixels (y down), by template side. */
export interface FrameJoints {
	shoulder: Record<Side, P>;
	elbow: Record<Side, P>;
	wrist: Record<Side, P>;
	hip: Record<Side, P>;
	hands: Partial<Record<Side, P[]>>;
	/** The face mesh; null when it is not tracked (a hand over the chin, sunglasses): such a frame
	 * gives every part but the head, which carries the face. */
	face: P[] | null;
	/** Each eye's middle, the jaw's middle and its corners' distance apart: the face mesh's, else
	 * read off the pose's head (`poseHead`). The head turns on them. */
	eyes: Record<Side, P>;
	jaw: P;
	jawWidth: number;
	/** The legs, when the frame shows them: each leg's points inside the picture. */
	legs?: Record<Side, LegJoints>;
	/** Each leg segment's drawn share of its length (≤ 1), from the tracker's 3D points. */
	legDrawn?: Record<string, number>;
}

/** A 🎥 Motion track frame, as a cut keeps it. */
export interface TrackFrame {
	pose?: { landmarks?: (number[] | null)[]; world?: (number[] | null)[] } | null;
	hands?: { landmarks?: (number[] | null)[] }[] | null;
	face?: { landmarks?: (number[] | null)[] } | null;
}

export type Fitted<T> = { ok: true; value: T } | { ok: false; problem: string };

const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1]];
const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const len = (a: P): number => Math.hypot(a[0], a[1]);
const deg = (a: P): number => (Math.atan2(a[1], a[0]) * 180) / Math.PI;
const wrap = (d: number): number => d - 360 * Math.round(d / 360);
function rot(d: number, [x, y]: P): P {
	const r = (d * Math.PI) / 180;
	return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
}
const finitePoint = (p: unknown): p is number[] =>
	Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);

/** The frame's joints in pixels, as the cut reads them (`rig_from_frame.joints_of`). */
export function frameJoints(f: TrackFrame, w: number, h: number): Fitted<FrameJoints> {
	const pose = f.pose?.landmarks ?? [];
	if (pose.length !== 33 || !pose.every(finitePoint))
		return { ok: false, problem: 'The cut has no body tracked.' };
	const at = (k: number): P => [pose[k]![0] * w, pose[k]![1] * h];
	const per = (key: keyof (typeof POSE)['l']) =>
		Object.fromEntries(SIDES.map((s) => [s, at(POSE[s][key])])) as Record<Side, P>;
	const wrist = per('wrist');
	const hands: Partial<Record<Side, P[]>> = {};
	for (const hand of f.hands ?? []) {
		const pts = hand.landmarks ?? [];
		if (pts.length !== 21 || !pts.every(finitePoint)) continue;
		const px = pts.map((p): P => [p![0] * w, p![1] * h]);
		// Each hand goes to the side of the nearer pose wrist (as rigMotionHand does).
		const side = SIDES.reduce((a, b) =>
			len(sub(px[0], wrist[b])) < len(sub(px[0], wrist[a])) ? b : a,
		);
		hands[side] ??= px;
	}
	const face = tracksFace(f) ? f.face!.landmarks!.map((p): P => [p![0] * w, p![1] * h]) : null;
	const head = face
		? {
				eyes: Object.fromEntries(
					SIDES.map((s) => [s, mid(face[EYE[s][0]], face[EYE[s][1]])]),
				) as Record<Side, P>,
				jaw: meanOf(JAW.map((k) => face[k])),
				jawWidth: len(sub(face[397], face[172])),
			}
		: poseHead(at, len(sub(at(11), at(12))));
	const inside = (k: number) =>
		pose[k]![0] >= 0 && pose[k]![0] <= 1 && pose[k]![1] >= 0 && pose[k]![1] <= 1;
	const shown = SIDES.every((s) => Object.values(LEG[s]).every(inside));
	const legOf = (s: Side): LegJoints => ({
		knee: at(LEG[s].knee),
		ankle: at(LEG[s].ankle),
		heel: at(LEG[s].heel),
		toe: at(LEG[s].toe),
	});
	const legs = shown ? { l: legOf('l'), r: legOf('r') } : undefined;
	return {
		ok: true,
		value: {
			shoulder: per('shoulder'),
			elbow: per('elbow'),
			wrist,
			hip: per('hip'),
			hands,
			face,
			...head,
			...(legs ? { legs, legDrawn: legDrawn(f, w, h) } : {}),
		},
	};
}

/**
 * The eyes and the jaw of a frame whose face the tracker lost, from the pose's head points
 * (MediaPipe 0–10) as the cut stands its face in (`rig_from_frame.stand_in_face`, whose constants
 * these are): along the face from the eyes' middle, in eye-to-mouth lengths, the chin FACE_CHIN
 * below and each jaw corner JAW_BELOW under its ear (the performer's right, pose 8, on the picture's
 * left). Eyes and mouth tracked closer than FACE_COLLAPSED of the shoulders stand upright at
 * FACE_UPRIGHT of them.
 */
const FACE_CHIN = 1.75;
const JAW_BELOW = 0.9;
const FACE_COLLAPSED = 0.05;
const FACE_UPRIGHT = 0.2;
function poseHead(
	at: (k: number) => P,
	shoulders: number,
): Pick<FrameJoints, 'eyes' | 'jaw' | 'jawWidth'> {
	const eyes = mid(at(2), at(5));
	const d = sub(mid(at(9), at(10)), eyes);
	const n = len(d);
	const [L, u]: [number, P] =
		n < FACE_COLLAPSED * shoulders ? [FACE_UPRIGHT * shoulders, [0, 1]] : [n, [d[0] / n, d[1] / n]];
	const below = (p: P, k: number): P => add(p, [u[0] * k * L, u[1] * k * L]);
	return {
		eyes: { l: at(5), r: at(2) },
		jaw: meanOf([below(at(8), JAW_BELOW), below(at(7), JAW_BELOW), below(eyes, FACE_CHIN)]),
		jawWidth: len(sub(at(7), at(8))),
	};
}

function meanOf(pts: readonly P[]): P {
	const s = pts.reduce<P>((a, p) => add(a, p), [0, 0]);
	return [s[0] / pts.length, s[1] / pts.length];
}

/** Why the head cannot be cut from the frame (`cut`'s clip frame): it has no face tracked. */
function noFace(frame: number | undefined, sheet?: string): string {
	const from = sheet
		? `the character sheet ${sheet}`
		: frame === undefined
			? 'this frame'
			: `frame ${frame}`;
	return `the head is cut from ${from}, where no face is tracked: click the head's frame chip in the Parts list, then a frame where the face shows`;
}

/**
 * Each leg segment's drawn length over its length in the tracker's 3D points, scaled by the
 * shoulders as the picker does (`thigh_l`: 0.62 drawn pointing at the camera); none without 3D points.
 */
function legDrawn(f: TrackFrame, w: number, h: number): Record<string, number> {
	const P = f.pose?.landmarks;
	const W3 = f.pose?.world;
	const used = [11, 12, 23, 24, ...SIDES.flatMap((s) => [LEG[s].knee, LEG[s].ankle])];
	if (!P || !W3 || used.some((k) => !finitePoint(P[k]) || !finitePoint(W3[k]))) return {};
	const px = (k: number): P => [P[k]![0] * w, P[k]![1] * h];
	const d3 = (a: number, b: number) =>
		Math.hypot(W3[a]![0] - W3[b]![0], W3[a]![1] - W3[b]![1], (W3[a]![2] ?? 0) - (W3[b]![2] ?? 0));
	const perM = len(sub(px(11), px(12))) / Math.max(d3(11, 12), 1e-6);
	const out: Record<string, number> = {};
	for (const s of SIDES)
		for (const [part, a, b] of [
			[`thigh_${s}`, POSE[s].hip, LEG[s].knee],
			[`shin_${s}`, LEG[s].knee, LEG[s].ankle],
		] as const)
			out[part] = Math.min(1, len(sub(px(a), px(b))) / Math.max(d3(a, b) * perM, 1e-6));
	return out;
}

/** The wrist a forearm ends at: the tracked hand's, else the body's. */
export function wristOf(j: FrameJoints, s: Side): P {
	return j.hands[s]?.[0] ?? j.wrist[s];
}

export interface FrameFit {
	/** The template's bones with the frame's lengths, and the frame's pose as the clip `frame`. */
	fit: RigFit;
	/** Rig units per frame pixel. */
	scale: number;
	/** The frame pixel at the rig's origin (the hips' middle). */
	origin: P;
	/** Where each joint the fit aims at lies, in rig units (y up). */
	joints: Record<string, P>;
}

/**
 * A fit from tracked joints: each bone in `lengths` takes the distance from its parent's joint,
 * along the template's direction; each bone in `aims` is turned so its child lands on that child's
 * joint, each in `turns` by that many degrees in the world. The bones' world turns add up from the
 * root, so every key is relative to its parent.
 */
export function fitFromJoints(
	t: RigTemplate,
	J: Record<string, P>,
	aims: Record<string, string>,
	lengths: readonly string[],
	turns: Record<string, number> = {},
): RigFit {
	const byName = new Map(t.bones.map((b) => [b.name, b]));
	const turn = new Map<string, number>();
	const fit: RigFit = { bones: {}, frame: {} };
	for (const b of t.bones) {
		const pw = b.parent ? (turn.get(b.parent) ?? 0) : 0;
		if (lengths.includes(b.name) && b.parent && J[b.name] && J[b.parent]) {
			const l = len(sub(J[b.name], J[b.parent]));
			const tl = Math.hypot(b.x, b.y);
			if (tl > 0 && Math.abs(l - tl) > 1e-6)
				fit.bones[b.name] = { x: (b.x / tl) * l, y: (b.y / tl) * l };
		}
		let r = 0;
		const aim = aims[b.name];
		const child = aim ? byName.get(aim) : undefined;
		if (turns[b.name] !== undefined) {
			r = wrap(turns[b.name] - pw);
			fit.frame![b.name] = { rotate: r };
		} else if (aim && child && J[aim] && J[b.name]) {
			r = wrap(deg(sub(J[aim], J[b.name])) - deg([child.x, child.y]) - pw);
			fit.frame![b.name] = { rotate: r };
		}
		turn.set(b.name, pw + r);
	}
	return fit;
}

/**
 * The bones `names` and the bones above them that the template turns or scales at setup: a fit's
 * `frame` turns add up from the root (`fitFromJoints`), so it cannot aim through them.
 */
export function turnedAtSetup(t: RigTemplate, names: Iterable<string>): string[] {
	const byName = new Map(t.bones.map((b) => [b.name, b]));
	const chain = new Set<string>();
	for (const n of names)
		for (let b = byName.get(n); b; b = b.parent ? byName.get(b.parent) : undefined)
			chain.add(b.name);
	return [...chain].filter((n) => {
		const b = byName.get(n)!;
		return (b.rotation ?? 0) !== 0 || (b.scaleX ?? 1) !== 1 || (b.scaleY ?? 1) !== 1;
	});
}

/**
 * Whether `t` stands on legs: a thigh, a shin and a foot each side, the thighs on `hip`, the hip
 * straight up from the root (the ground).
 */
export function hasLegs(t: Pick<RigTemplate, 'bones'>): boolean {
	const parent = new Map(t.bones.map((b) => [b.name, b.parent]));
	const hip = t.bones.find((b) => b.name === 'hip');
	return (
		!!hip &&
		hip.parent === 'root' &&
		hip.x === 0 &&
		hip.y > 0 &&
		SIDES.every(
			(s) =>
				parent.get(`thigh_${s}`) === 'hip' &&
				parent.get(`shin_${s}`) === `thigh_${s}` &&
				parent.get(`foot_${s}`) === `shin_${s}`,
		)
	);
}

/** A foot whose heel-to-toe is drawn shorter than this share of its shin points at the camera. */
const FOOT_SEEN = 0.25;

/**
 * The legs fitted to a frame (frame-to-rig §12 F2k), on top of `fitFromJoints`:
 *
 * - **The hip** turns to the hips' line and sits so both thighs' roots land on the frame's hips, each
 *   thigh's offset keeping its direction; at rest it stands as high as the fitted legs are long (the
 *   foot at the template's ankle height), and the frame's pose moves it to where the frame has it
 *   (down, in a squat), so the root stays on the ground in both.
 * - **Each segment at its length**: its drawn length over its drawn share of its 3D length (the
 *   tracker's points), the share no less than 1 / LEG_STRETCH. The frame draws it short: its image
 *   scaled along it and the next joint brought in, as the template's shortening does — so a thigh
 *   pointing at the camera stands at its length at rest, and a 3D clip turning it toward the camera
 *   draws it short once, not twice.
 * - **Each foot** turned level at rest: the frame turns it along its drawn heel → toe (outward), or
 *   keeps it level when the foot points at the camera.
 */
function legsOnFrame(
	t: RigTemplate,
	w0: (n: string) => P,
	R: (p: P) => P,
	j: FrameJoints,
	legs: Record<Side, LegJoints>,
): { turn: number; joints: Record<string, P>; apply: (fit: RigFit) => void } | null {
	const byName = new Map(t.bones.map((b) => [b.name, b]));
	const dir = (n: string): P => {
		const b = byName.get(n)!;
		const l = Math.hypot(b.x, b.y);
		return [b.x / l, b.y / l];
	};
	const scaled = (d: P, l: number) => ({ x: d[0] * l, y: d[1] * l });
	const [hl, hr] = [R(j.hip.l), R(j.hip.r)];
	const turn = deg(sub(hr, hl)) - deg(sub(w0('thigh_r'), w0('thigh_l')));
	// Both thighs' roots on the hips: dr·Lr − dl·Ll is the hips' line turned back to rest.
	const [dl, dr] = [dir('thigh_l'), dir('thigh_r')];
	const D = rot(-turn, sub(hr, hl));
	const det = dl[0] * dr[1] - dr[0] * dl[1];
	if (Math.abs(det) < 1e-9) return null;
	const Lr = (dl[0] * D[1] - dl[1] * D[0]) / det;
	const Ll = (dr[0] * D[1] - dr[1] * D[0]) / det;
	if (!(Lr > 1e-3 && Ll > 1e-3)) return null;
	const H = sub(hr, rot(turn, [dr[0] * Lr, dr[1] * Lr]));
	const joints: Record<string, P> = {
		hip: H,
		spine: add(H, rot(turn, sub(w0('spine'), w0('hip')))),
	};
	const seg = (part: string, a: P, b: P) => {
		const share = Math.max(1 / LEG_STRETCH, j.legDrawn?.[part] ?? 1);
		return { length: len(sub(R(b), R(a))) / share, share };
	};
	const per = Object.fromEntries(
		SIDES.map((s) => {
			const g = legs[s];
			joints[`thigh_${s}`] = R(j.hip[s]);
			joints[`shin_${s}`] = R(g.knee);
			joints[`foot_${s}`] = R(g.ankle);
			return [
				s,
				{
					thigh: seg(`thigh_${s}`, j.hip[s], g.knee),
					shin: seg(`shin_${s}`, g.knee, g.ankle),
					root: s === 'l' ? Ll : Lr,
					toe: sub(R(g.toe), R(g.heel)),
				},
			];
		}),
	) as Record<Side, { thigh: Seg; shin: Seg; root: number; toe: P }>;
	return {
		turn,
		joints,
		apply(fit) {
			const frame = (fit.frame ??= {});
			let feet = 0;
			for (const s of SIDES) {
				const g = per[s];
				fit.bones[`shin_${s}`] = scaled(dir(`shin_${s}`), g.thigh.length);
				fit.bones[`foot_${s}`] = scaled(dir(`foot_${s}`), g.shin.length);
				// How far below the hip this leg's ankle stands, straight.
				feet +=
					(dir(`thigh_${s}`)[1] * g.root +
						dir(`shin_${s}`)[1] * g.thigh.length +
						dir(`foot_${s}`)[1] * g.shin.length) /
					SIDES.length;
				for (const [bone, next, part] of [
					[`thigh_${s}`, `shin_${s}`, g.thigh],
					[`shin_${s}`, `foot_${s}`, g.shin],
				] as const) {
					if (part.share >= 1 - 1e-9) continue;
					const off = fit.bones[next];
					const move = { x: off.x * (part.share - 1), y: off.y * (part.share - 1) };
					frame[next] = { ...(frame[next] ?? { rotate: 0 }), ...move };
					if (byName.has(`${bone}_image`))
						frame[`${bone}_image`] = { rotate: 0, scaleY: part.share };
				}
				// The foot's world turn: along its drawn heel → toe from its side's outward, level when it
				// points at the camera.
				const seen = len(g.toe) >= FOOT_SEEN * g.shin.length * g.shin.share;
				const out = s === 'l' ? 180 : 0;
				let above = 0;
				for (let b = byName.get(`shin_${s}`); b; b = b.parent ? byName.get(b.parent) : undefined)
					above += frame[b.name]?.rotate ?? 0;
				frame[`foot_${s}`] = {
					...(frame[`foot_${s}`] ?? {}),
					rotate: wrap((seen ? deg(g.toe) - out : 0) - above),
				};
			}
			// Standing, the hip is as high over the root as its legs reach below it, to the ankle's height.
			const stand = scaled(dir('hip'), (w0('foot_l')[1] - feet) / dir('hip')[1]);
			fit.bones.hip = stand;
			frame.hip = { ...(frame.hip ?? { rotate: 0 }), x: H[0] - stand.x, y: H[1] - stand.y };
		},
	};
}
type Seg = { length: number; share: number };

/**
 * The template fitted to one frame's joints (§4.6): its scale, origin, the fit and the joints it
 * aims at. Refused, with the reason, for a template the fit cannot place (a bone it needs missing or
 * turned at setup) or joints that do not span the shoulders.
 */
export function frameFit(t: RigTemplate, j: FrameJoints): Fitted<FrameFit> {
	const byName = new Map(t.bones.map((b) => [b.name, b]));
	const missing = NEEDS.filter((n) => !byName.has(n));
	if (missing.length)
		return { ok: false, problem: `the template has no ${missing.join(', ')} bone to fit` };
	const turned = turnedAtSetup(t, NEEDS);
	if (turned.length)
		return {
			ok: false,
			problem: `the template's ${turned.join(', ')} are turned or scaled at setup`,
		};
	const W0 = boneWorld(t.bones);
	const w0 = (n: string): P => W0.get(n)!;
	const shoulders = sub(w0('upper_arm_r'), w0('upper_arm_l'));
	const framed = sub(j.shoulder.r, j.shoulder.l);
	if (len(shoulders) < 1e-6 || len(framed) < 1)
		return { ok: false, problem: 'the shoulders are on top of each other' };
	const k = len(shoulders) / len(framed);
	// The hips' middle lands on the origin (Half body's waist-up frame). A template with legs stands
	// on its root: with the legs drawn the root is the ground under the lower ankle, at the template's
	// height of the ankle; without, the hips land on its thighs' roots.
	const legged = hasLegs(t);
	const legs = legged ? j.legs : undefined;
	const hips = mid(j.hip.l, j.hip.r);
	const roots = legged ? mid(w0('thigh_l'), w0('thigh_r')) : null;
	const origin: P = legs
		? [hips[0], Math.max(legs.l.ankle[1], legs.r.ankle[1]) + w0('foot_l')[1] / k]
		: roots
			? [hips[0] - roots[0] / k, hips[1] + roots[1] / k]
			: hips;
	const R = (p: P): P => [k * (p[0] - origin[0]), -k * (p[1] - origin[1])];
	const eye = (s: Side): P => R(j.eyes[s]);

	const S = { l: R(j.shoulder.l), r: R(j.shoulder.r) };
	const tc = deg(sub(S.r, S.l)) - deg(shoulders);
	const C = sub(
		mid(S.l, S.r),
		rot(tc, sub(mid(w0('upper_arm_l'), w0('upper_arm_r')), w0('chest'))),
	);
	const N = add(C, rot(tc, sub(w0('neck'), w0('chest'))));
	const tau = deg(sub(eye('r'), eye('l'))) - deg(sub(w0('eye_r'), w0('eye_l')));
	const Fc = sub(mid(eye('l'), eye('r')), rot(tau, sub(mid(w0('eye_l'), w0('eye_r')), w0('face'))));
	// The head turns on the drawn neck's top: the jaw's middle, taken along the face's own up so the
	// head still turns to the eyes' line. Placed from the eyes alone it sat beside the neck, and the
	// neck was keyed turned to reach it.
	const up = rot(tau, [0, 1]);
	const jaw = R(j.jaw);
	const drop = (Fc[0] - jaw[0]) * up[0] + (Fc[1] - jaw[1]) * up[1];
	const rest = len(sub(w0('face'), w0('head')));
	const Hd = sub(Fc, rot(tau, [0, drop >= MIN_DROP * rest ? drop : rest]));
	const J: Record<string, P> = {
		spine: w0('spine'),
		chest: C,
		neck: N,
		head: Hd,
		face: Fc,
	};
	const aims: Record<string, string> = {
		spine: 'chest',
		chest: 'neck',
		neck: 'head',
		head: 'face',
	};
	// The neck's upper half (a link: a template from before it has none) halfway up the drawn neck,
	// the neck straight in the frame.
	const lengths = [...LENGTHS];
	if (byName.get('neck_upper')?.parent === 'neck' && byName.get('head')?.parent === 'neck_upper') {
		J.neck_upper = mid(N, Hd);
		aims.neck = 'neck_upper';
		aims.neck_upper = 'head';
		lengths.push('neck_upper');
	}
	for (const s of SIDES) {
		J[`upper_arm_${s}`] = S[s];
		J[`lower_arm_${s}`] = R(j.elbow[s]);
		J[`hand_${s}`] = R(wristOf(j, s));
		aims[`upper_arm_${s}`] = `lower_arm_${s}`;
		aims[`lower_arm_${s}`] = `hand_${s}`;
		const hand = j.hands[s];
		if (hand && byName.has(`middle_1_${s}`)) {
			J[`middle_1_${s}`] = R(hand[KNUCKLE]);
			aims[`hand_${s}`] = `middle_1_${s}`;
		}
	}
	const placedLegs = legs ? legsOnFrame(t, w0, R, j, legs) : null;
	const turns: Record<string, number> = {};
	if (placedLegs) {
		Object.assign(J, placedLegs.joints);
		turns.hip = placedLegs.turn;
		for (const s of SIDES) {
			aims[`thigh_${s}`] = `shin_${s}`;
			aims[`shin_${s}`] = `foot_${s}`;
			lengths.push(`thigh_${s}`);
		}
	}
	const short = lengths.filter((n) => len(sub(J[n], J[byName.get(n)!.parent!])) < 1e-3);
	if (short.length)
		return { ok: false, problem: `the joints of ${short.join(', ')} are on top of each other` };
	const fit = fitFromJoints(t, J, aims, lengths, turns);
	placedLegs?.apply(fit);
	const fingers: NonNullable<RigFit['fingers']> = {};
	const bends: NonNullable<RigFit['bends']> = {};
	for (const s of SIDES) {
		const hand = j.hands[s]?.map(R);
		const digits = Object.entries(DIGIT_JOINTS);
		const names = digits.flatMap(([d]) => [1, 2, 3].map((n) => `${d}_${n}_${s}`));
		if (!hand || !t.parts.some((p) => p.name === `hand_${s}`) || names.some((n) => !byName.has(n)))
			continue;
		// The hand's turn in the frame: a finger's place in it is the frame's, turned back to rest.
		let turn = 0;
		for (let b = byName.get(`hand_${s}`); b; b = b.parent ? byName.get(b.parent) : undefined)
			turn += fit.frame?.[b.name]?.rotate ?? 0;
		const placed: Record<string, { x: number; y: number }> = {};
		const anchors: RigFitBend['bones'] = [{ bone: `hand_${s}` }];
		const chains: NonNullable<RigFitBend['chains']> = [];
		const width = [5, 9, 13].reduce((sum, k) => sum + len(sub(hand[k + 4], hand[k])), 0) / 3;
		for (const [d, ks] of digits) {
			const chain = [0];
			ks.forEach((k, n) => {
				const [x, y] = rot(-turn, sub(hand[k], n === 0 ? hand[0] : hand[ks[n - 1]]));
				placed[`${d}_${n + 1}_${s}`] = { x, y };
				chain.push(anchors.length);
				anchors.push({ bone: `${d}_${n + 1}_${s}` });
			});
			chains.push({
				bones: chain,
				ramp: [KNUCKLE_RAMP * width, JOINT_RAMP * width, JOINT_RAMP * width],
			});
		}
		if (!(width > 1e-3) || Object.values(placed).some((p) => len([p.x, p.y]) < 1e-3)) continue;
		Object.assign(fingers, placed);
		bends[`hand_${s}`] = { bones: anchors, chains, grid: HAND_GRID };
	}
	if (Object.keys(fingers).length) Object.assign(fit, { fingers, bends });
	return { ok: true, value: { fit, scale: k, origin, joints: J } };
}

/**
 * The arm segments the frame draws shorter than FORESHORTENED of their length (the tracker's 3D
 * points, scaled by the shoulders as the picker does): cut from this frame, such a part is short at
 * rest and the rig never stretches it to its length (the report says so; another frame shows it).
 * A leg segment is listed when it is short at rest even stretched (`legsOnFrame`), at the share of
 * its length it keeps.
 */
export function foreshortened(
	f: TrackFrame,
	w: number,
	h: number,
): { part: string; ratio: number }[] {
	const P = f.pose?.landmarks;
	const W3 = f.pose?.world;
	const used = [11, 12, 13, 14, 15, 16];
	if (!P || !W3 || used.some((k) => !finitePoint(P[k]) || !finitePoint(W3[k]))) return [];
	const px = (k: number): P => [P[k]![0] * w, P[k]![1] * h];
	const d3 = (a: number, b: number) =>
		Math.hypot(W3[a]![0] - W3[b]![0], W3[a]![1] - W3[b]![1], (W3[a]![2] ?? 0) - (W3[b]![2] ?? 0));
	const perM = len(sub(px(11), px(12))) / Math.max(d3(11, 12), 1e-6);
	const out: { part: string; ratio: number }[] = [];
	for (const s of SIDES)
		for (const [part, a, b] of [
			[`upper_arm_${s}`, POSE[s].shoulder, POSE[s].elbow],
			[`lower_arm_${s}`, POSE[s].elbow, POSE[s].wrist],
		] as const) {
			const ratio = len(sub(px(a), px(b))) / Math.max(d3(a, b) * perM, 1e-6);
			if (ratio < FORESHORTENED) out.push({ part, ratio: Math.round(ratio * 100) / 100 });
		}
	// A leg is fitted at its length, its art stretched up to LEG_STRETCH: short at rest only past that.
	for (const [part, share] of Object.entries(legDrawn(f, w, h)))
		if (share * LEG_STRETCH < 1)
			out.push({ part, ratio: Math.round(share * LEG_STRETCH * 100) / 100 });
	return out;
}

const stubTexture = {
	getImage: () => ({ width: 1, height: 1 }),
	setFilters() {},
	setWraps() {},
	dispose() {},
};
/** The placeholder size each part is posed at: a region's place does not depend on its size. */
const PLACEHOLDER = 64;

/**
 * The fitted rig with placeholder images of `parts`, posed by its `frame` clip as a game poses it.
 * Bends are left out: each image is a region on its slot's bone, as it is before it bends.
 */
export function framePose(
	t: RigTemplate,
	fit: RigFit,
	parts: readonly string[],
): Fitted<{ skel: rig.Skeleton; slotIndex: Map<string, number> }> {
	const regions: TemplateRegion[] = parts.map((name) => ({
		name,
		w: PLACEHOLDER,
		h: PLACEHOLDER,
	}));
	let made: ReturnType<typeof templateRig>;
	try {
		made = templateRig(t, regions, { ...fit, bends: {} });
	} catch (e) {
		return { ok: false, problem: e instanceof Error ? e.message : String(e) };
	}
	const lines = [
		'page.png',
		`size:${PLACEHOLDER * Math.max(1, parts.length)},${PLACEHOLDER}`,
		'filter:Linear,Linear',
	];
	parts.forEach((name, i) =>
		lines.push(name, `bounds:${i * PLACEHOLDER},0,${PLACEHOLDER},${PLACEHOLDER}`),
	);
	const atlas = new rig.TextureAtlas(lines.join('\n') + '\n');
	for (const page of atlas.pages) page.setTexture(stubTexture as never);
	const data = new rig.SkeletonJson(new rig.AtlasAttachmentLoader(atlas)).readSkeletonData(
		JSON.parse(JSON.stringify(made.skeleton)),
	);
	const skel = new rig.Skeleton(data);
	skel.setToSetupPose();
	data
		.findAnimation('frame')
		?.apply(skel, 0, 0, false, [], 1, rig.MixBlend.setup, rig.MixDirection.mixIn);
	skel.updateWorldTransform(rig.Physics.update);
	return {
		ok: true,
		value: { skel, slotIndex: new Map(data.slots.map((s) => [s.name, s.index])) },
	};
}

/**
 * Each part's attachment in the fitted rig posed as the frame: `[a, b, c, d, x, y]`, taking a point
 * of the image (rig units from its centre, y up) to the rig's world. And the draw order, back to
 * front, of the parts given.
 */
export function framePlacements(
	t: RigTemplate,
	fit: RigFit,
	parts: readonly string[],
): Fitted<{ matrices: Record<string, number[]>; order: string[] }> {
	const posed = framePose(t, fit, parts);
	if (!posed.ok) return posed;
	const { skel, slotIndex } = posed.value;
	const partSlot = new Map(fitPartsSlots(t, fit).map((p) => [p.name, p.slot]));
	const matrices: Record<string, number[]> = {};
	const v = new Float32Array(8);
	for (const name of parts) {
		const slotName = partSlot.get(name);
		const slot = slotName === undefined ? undefined : skel.findSlot(slotName);
		const att = slot ? skel.getAttachmentByName(slot.data.name, name) : null;
		if (!slot || !(att instanceof rig.RegionAttachment))
			return { ok: false, problem: `the template draws no image ${name}` };
		att.computeWorldVertices(slot, v, 0, 2);
		// Corners: bottom-left, top-left, top-right, bottom-right.
		const u: P = [(v[6] - v[0]) / PLACEHOLDER, (v[7] - v[1]) / PLACEHOLDER];
		const up: P = [(v[2] - v[0]) / PLACEHOLDER, (v[3] - v[1]) / PLACEHOLDER];
		const c: P = [(v[2] + v[6]) / 2, (v[3] + v[7]) / 2];
		const m = [u[0], up[0], u[1], up[1], c[0], c[1]];
		if (!m.every(Number.isFinite)) return { ok: false, problem: `the image ${name} does not pose` };
		matrices[name] = m;
	}
	const order = [...parts].sort(
		(a, b) => (slotIndex.get(partSlot.get(a)!) ?? 0) - (slotIndex.get(partSlot.get(b)!) ?? 0),
	);
	return { ok: true, value: { matrices, order } };
}

/** The template's parts and the fit's props, each with the slot it is drawn in. */
function fitPartsSlots(t: RigTemplate, fit: RigFit): { name: string; slot: string }[] {
	return [
		...t.parts.map((p) => ({ name: p.name, slot: p.slot })),
		...(fit.props ?? []).map((p) => ({ name: p.name, slot: p.name })),
	];
}

/** A prop of a cut, as `cut.json` keeps it. `boneSet`: the author chose `bone`, so it is kept. */
export interface CutProp extends RigFitProp {
	host: string;
	take?: boolean;
	motion?: string;
	boneSet?: boolean;
}

/** Another frame's kept cut a part is taken from (per-part frames): its job, cut and joints. */
export interface PartSource {
	job: string;
	/** A character sheet's cut (§12 F2m) names the sheet, and no clip. */
	cut: {
		names: string[];
		size: [number, number];
		clip?: { frame: number } | null;
		characterSheet?: string;
	};
	track: TrackFrame;
}

/** The neck's width: these shares of the jaw's corners apart, or of the shoulders' (as F2c's cut). */
const NECK_WIDTH = 0.42;
const NECK_SHOULDERS = 0.2;
/** A limb's width at a joint, as a share of the segment's length (a drawn arm's, about). */
const LIMB_WIDTH = { shoulder: 0.38, elbow: 0.34, wrist: 0.28, hip: 0.5, knee: 0.5, ankle: 0.24 };
/** The pelvis is the body below the waist, this share of the way from the shoulders to the hips. */
const WAIST = 0.72;
/** A leg joint reaches at most this share of the way to the joint beside it, as the frame draws it. */
const JOINT_REACH = 0.4;
/**
 * The joints where a part drawn apart (`skinBends` `apart`) still bends: the torso's waist and its
 * shoulder lines; the neck along its length and at its seams, its foot (under the collar) riding the
 * torso and its top (under the chin) the head, so a bent neck stays in its collar and under the jaw.
 */
const OWN_JOINTS: Record<string, readonly string[]> = {
	torso: ['spine', 'clavicle_l', 'clavicle_r'],
	neck: ['neck_upper', 'torso_image', 'head_image'],
};
/** Each skinned part's mesh: columns × rows over its (untrimmed) image. */
const SKIN_GRID: Record<string, [number, number]> = {
	torso: [32, 32],
	neck: [12, 16],
	head: [16, 20],
	/** A head with its face's regions, whose own lines come on top. */
	face: [12, 16],
	upper_arm: [14, 32],
	lower_arm: [14, 32],
	pelvis: [24, 16],
	thigh: [16, 32],
	shin: [14, 32],
	foot: [20, 12],
};

/**
 * Every part skinned across its joints with the parts beside it (§12 F2f), from the rig posed as
 * the frame (`skel`): the torso over the spine (its waist), the neck (its collar), each clavicle (the
 * shoulder line) and each upper arm (the armpit); the neck over the torso and the head; the head
 * over the neck; each upper arm over its clavicle and forearm; each forearm over its upper arm and
 * hand; each hand (its fingers' mesh) over its forearm. Each joint lies across the bisector of the two
 * segments meeting there, and both parts take the same joint (each from its side), so a pixel they
 * share moves as one in every pose. The head then gives its face's regions (`face`, §12 F2i) what
 * the neck leaves, and the neck hands its top to the head split as those regions split it.
 *
 * `chin`: the drawn chin and the face's up there (`frameFace`). The head then meets its neck under
 * its chin, across the head's own axis: the neck takes none of the face above it, however far the
 * drawn neck leans off the head. Without it the seam crosses the head's turning point (the jaw's
 * middle) along the bisector, which on a neck leaning 57° off its head runs through the cheek and
 * the mouth, so every pose that turns the head on its neck (the setup among them) bends the face.
 *
 * `apart`: the parts are drawn apart (a sheet mapped to the template, `rigSheetFit.ts`), each a
 * drawing of its own that meets the next where the artist overlapped them. Each then bends only
 * inside itself (the torso at its waist and its shoulder lines, the head over its face) and is rigid
 * on its bone across every joint to another drawing, so it keeps its drawn proportions in any pose.
 */
export function skinBends(
	t: RigTemplate,
	skel: rig.Skeleton,
	given: Record<string, RigFitBend>,
	parts: readonly string[],
	neckWidth: number,
	face: readonly RigSkinSpot[] = [],
	apart = false,
	chin?: { at: P; up: P },
): Record<string, RigFitBend> {
	const out: Record<string, RigFitBend> = structuredClone(given);
	const at = (n: string): P | null => {
		const b = skel.findBone(n);
		return b ? [b.worldX, b.worldY] : null;
	};
	const unit = (v: P): P => {
		const l = len(v);
		return l > 1e-9 ? [v[0] / l, v[1] / l] : [0, 0];
	};
	/** Across the joint from the segment coming in to the one going out: their bisector's normal. */
	const across = (into: P, on: P): P => {
		const n = add(unit(into), unit(on));
		return len(n) > 1e-6 ? unit(n) : unit(into);
	};
	const slotBone = (part: string) => {
		const slot = t.parts.find((p) => p.name === part)?.slot;
		return t.slots.find((s) => s.name === slot)?.bone;
	};
	const joint = (
		part: string,
		bone: string,
		J: P,
		dir: P,
		width: number,
		reach: number,
		then?: RigSkin[],
	) => {
		const home = slotBone(part);
		if (apart && !OWN_JOINTS[part]?.includes(bone)) return;
		if (!parts.includes(part) || !home || !at(bone) || !(width > 1e-3)) return;
		const b = (out[part] ??= {
			bones: [{ bone: home }],
			grid: SKIN_GRID[part.replace(/_[lr]$/, '')],
		});
		for (const n of [bone, ...skinBones(then ?? [])])
			if (!b.bones.some((x) => x.bone === n)) b.bones.push({ bone: n });
		(b.skin ??= []).push({ bone, at: J, dir, width, reach, ...(then?.length ? { then } : {}) });
	};
	const both = (
		a: [string, string],
		b: [string, string],
		J: P,
		dir: P,
		width: number,
		reach: number,
	) => {
		joint(a[0], b[1], J, dir, width, reach);
		joint(b[0], a[1], J, [-dir[0], -dir[1]], width, reach);
	};

	const [C, Sp, N, Hd, Fc] = ['chest', 'spine', 'neck', 'head', 'face'].map(at);
	const S = { l: at('upper_arm_l'), r: at('upper_arm_r') };
	if (!C || !Sp || !N || !Hd || !Fc || !S.l || !S.r) return out;
	const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
	const line = mid(S.l, S.r);
	const shoulders = len(sub(S.r, S.l));
	// The armpits first, then the shoulder lines. An upper arm hands its shoulder to the torso split
	// as the torso splits it there (part to the clavicle), so the two weigh a shared pixel alike.
	const lines: Partial<Record<Side, RigSkinJoint>> = {};
	for (const s of SIDES) {
		const Cl = at(`clavicle_${s}`);
		if (!Cl) continue;
		const run = len(sub(S[s]!, Cl));
		if (run > 1e-3)
			lines[s] = {
				bone: `clavicle_${s}`,
				at: mid(Cl, S[s]!),
				dir: sub(S[s]!, Cl),
				width: run,
				reach: 0.6 * run,
			};
	}
	for (const s of SIDES) {
		const [Ss, E] = [S[s]!, at(`lower_arm_${s}`)];
		if (!E) continue;
		const width = LIMB_WIDTH.shoulder * len(sub(E, Ss));
		const dir = across(sub(Ss, line), sub(E, Ss));
		const clav = lines[s] ? [lines[s]] : [];
		joint('torso', `upper_arm_${s}_image`, Ss, dir, width, width);
		joint(`upper_arm_${s}`, 'torso_image', Ss, [-dir[0], -dir[1]], width, width, clav);
	}
	for (const s of SIDES) {
		const c = lines[s];
		if (c) joint('torso', c.bone, c.at, c.dir, c.width, c.reach);
	}
	const collar = across(sub(N, C), sub(Hd, N));
	both(['torso', 'torso_image'], ['neck', 'neck'], N, collar, 0.6 * neckWidth, neckWidth);
	// The head's seam: its band whole on the head down to the chin's line, else across the head's
	// turning point.
	const band = 0.6 * neckWidth;
	const up = chin && !apart ? unit(chin.up) : null;
	const [seam, jaw]: [P, P] =
		chin && up
			? [sub(chin.at, [(up[0] * band) / 2, (up[1] * band) / 2]), up]
			: [Hd, across(sub(Hd, N), sub(Fc, Hd))];
	const faced = face.filter((j) => skel.findBone(j.bone));
	const Nu = at('neck_upper');
	// Under the chin the face's regions claim first on both sides of the seam (the jaw keeps the skin
	// under the chin it reaches, so its room is as `frameFace` measured it), then the seam splits what
	// they leave; across the turning point the neck hands its top to the head split as they split it.
	const neck = out.neck;
	if (up && neck && faced.length) {
		for (const n of skinBones(faced))
			if (!neck.bones.some((x) => x.bone === n)) neck.bones.push({ bone: n });
		neck.skin = [...(neck.skin ?? []), ...faced];
	}
	joint('neck', 'head_image', seam, jaw, band, neckWidth, up ? undefined : faced);
	joint('head', Nu ? 'neck_upper' : 'neck', seam, [-jaw[0], -jaw[1]], band, neckWidth);
	// The neck bends along its length across its upper half (each takes half a turn of it): last, so
	// the collar and the jaw keep their blends whole.
	if (Nu) joint('neck', 'neck_upper', Nu, sub(Hd, N), len(sub(Hd, N)), len(sub(Hd, N)) + neckWidth);
	const headBone = slotBone('head');
	if (apart && faced.length && parts.includes('head') && headBone)
		out.head ??= { bones: [{ bone: headBone }], grid: SKIN_GRID.face };
	const head = out.head;
	if (head && faced.length) {
		for (const n of skinBones(faced))
			if (!head.bones.some((x) => x.bone === n)) head.bones.push({ bone: n });
		head.skin = up ? [...faced, ...(head.skin ?? [])] : [...(head.skin ?? []), ...faced];
		head.grid = SKIN_GRID.face;
	}
	// The waist, before the spine takes the torso below the chest: the torso's hem rides the pelvis's
	// image and the pelvis's top the spine, so a lean bends the body there without a gap.
	const T = { l: at('thigh_l'), r: at('thigh_r') };
	let waist: P | null = null;
	if (T.l && T.r && parts.includes('pelvis')) {
		const down = sub(mid(T.l, T.r), line);
		waist = add(line, [down[0] * WAIST, down[1] * WAIST]);
		const band = 0.6 * (1 - WAIST) * len(down);
		both(['torso', 'spine'], ['pelvis', 'pelvis_image'], waist, unit(down), band, shoulders);
	}
	joint('torso', 'spine', C, unit(sub(Sp, C)), 0.6 * len(sub(C, Sp)), shoulders);
	for (const s of SIDES) {
		const [Ss, E, W] = [S[s]!, at(`lower_arm_${s}`), at(`hand_${s}`)];
		if (!E || !W) continue;
		const [upper, fore] = [len(sub(E, Ss)), len(sub(W, E))];
		const elbow = LIMB_WIDTH.elbow * Math.min(upper, fore);
		both(
			[`upper_arm_${s}`, `upper_arm_${s}_image`],
			[`lower_arm_${s}`, `lower_arm_${s}_image`],
			E,
			across(sub(E, Ss), sub(W, E)),
			elbow,
			elbow,
		);
		const K = at(`middle_1_${s}`) ?? add(W, sub(W, E));
		const wrist = LIMB_WIDTH.wrist * fore;
		both(
			[`lower_arm_${s}`, `lower_arm_${s}_image`],
			[`hand_${s}`, `hand_${s}`],
			W,
			across(sub(W, E), sub(K, W)),
			wrist,
			wrist,
		);
	}
	// Each leg: its thigh over the pelvis at the hip, the knee, the ankle — as the arm's joints.
	for (const s of SIDES) {
		const [Hs, K, A, F] = [
			T.l && T.r ? T[s] : null,
			at(`shin_${s}`),
			at(`foot_${s}`),
			skel.findBone(`foot_${s}`),
		];
		if (!Hs || !K || !A || !F) continue;
		// A leg's bands are shares of its length at rest: a thigh pointing at the camera draws short
		// and fat, and a band shorter than the leg is wide folds even across half a squat's bend.
		const restLength = (n: string) => {
			const d = skel.findBone(n)!.data;
			return Math.hypot(d.x, d.y);
		};
		const [thigh, shin] = [restLength(`shin_${s}`), restLength(`foot_${s}`)];
		const hip = LIMB_WIDTH.hip * thigh;
		const knee = LIMB_WIDTH.knee * Math.min(thigh, shin);
		const pelvisSide: [string, string] = ['pelvis', 'pelvis_image'];
		const [thighSide, shinSide]: [string, string][] = [
			[`thigh_${s}`, `thigh_${s}_image`],
			[`shin_${s}`, `shin_${s}_image`],
		];
		const hipAcross = across(sub(Hs, mid(T.l!, T.r!)), sub(K, Hs));
		const kneeAcross = across(sub(K, Hs), sub(A, K));
		// Each joint's reach stops short of the next joint as the frame draws it: a squat's thigh is
		// drawn short, folded onto its shin and pointing up at the belly.
		const [drawnThigh, drawnShin] = [len(sub(K, Hs)), len(sub(A, K))];
		const near = (...d: number[]) => JOINT_REACH * Math.min(...d);
		const hipReach = Math.min(hip, near(drawnThigh, ...(waist ? [len(sub(waist, Hs))] : [])));
		both(pelvisSide, thighSide, Hs, hipAcross, hip, hipReach);
		both(thighSide, shinSide, K, kneeAcross, knee, Math.min(knee, near(drawnThigh, drawnShin)));
		// Outward along the foot: its bone's x is its drawn heel → toe, toward the picture's side.
		const toe: P = s === 'l' ? [-F.a, -F.c] : [F.a, F.c];
		const ankle = LIMB_WIDTH.ankle * shin;
		both(
			[`shin_${s}`, `shin_${s}_image`],
			[`foot_${s}`, `foot_${s}`],
			A,
			across(sub(A, K), toe),
			ankle,
			ankle,
		);
	}
	return out;
}

/** Every bone a skin's joints and regions hand to, those their shares are split across too. */
const skinBones = (list: readonly RigSkin[]): string[] =>
	list.flatMap((j) => [
		...('split' in j && j.split ? j.split : [j.bone]),
		...skinBones(j.then ?? []),
	]);

/** The bone whose offset is a part's length (an arm segment's next joint). */
const LENGTH_OF: Record<string, string> = Object.fromEntries(
	SIDES.flatMap((s) => [
		[`upper_arm_${s}`, `lower_arm_${s}`],
		[`lower_arm_${s}`, `hand_${s}`],
		[`thigh_${s}`, `shin_${s}`],
		[`shin_${s}`, `foot_${s}`],
	]),
);

/**
 * The bone a taken prop hangs from: the bone its host part is drawn on, when the cut named that
 * bone or the one it hangs from (the glasses on `head` ride `head_image`, which carries the drawn
 * eyes and every 3D turn of the drawing; `face`, a cut's name before, too); a ring on the hand's
 * finger nearest its pivot, when the fingers are placed; else the bone the cut named, or the one
 * the author chose.
 */
export function propParent(
	t: RigTemplate,
	p: CutProp,
	fingerAt?: (pivot: P) => string | null,
	pivot?: P,
): string {
	const host = t.slots.find((s) => s.name === p.host)?.bone;
	if (!host || p.boneSet) return p.bone;
	const above = t.bones.find((b) => b.name === host)?.parent;
	const drawn = p.bone === host || p.bone === above || (p.host === 'head' && p.bone === 'face');
	if (!drawn) return p.bone;
	if (/^hand_[lr]$/.test(p.host) && fingerAt && pivot) return fingerAt(pivot) ?? host;
	return host;
}

/**
 * Each taken prop's pivot in the frame's pixels, from the cut's label map (8-bit, each pixel the
 * index of its part or prop in `names`): the middle of its pixels' box, the top middle of one that
 * swings (it hangs from there).
 */
export function propPivots(
	labels: Uint8Array,
	width: number,
	cut: { names: string[]; props?: CutProp[] },
): Record<string, P> {
	const index = new Map((cut.props ?? []).map((p) => [cut.names.indexOf(p.name), p]));
	const box = new Map<number, [number, number, number, number]>();
	for (let i = 0; i < labels.length; i++) {
		if (!index.has(labels[i])) continue;
		const x = i % width;
		const y = (i - x) / width;
		const b = box.get(labels[i]);
		if (!b) box.set(labels[i], [x, y, x, y]);
		else {
			b[0] = Math.min(b[0], x);
			b[1] = Math.min(b[1], y);
			b[2] = Math.max(b[2], x);
			b[3] = Math.max(b[3], y);
		}
	}
	const out: Record<string, P> = {};
	for (const [k, [x0, y0, x1, y1]] of box) {
		const p = index.get(k)!;
		out[p.name] = [(x0 + x1 + 1) / 2, p.motion === 'swings' ? y0 : (y0 + y1 + 1) / 2];
	}
	return out;
}

/** What `rig_frame_parts.py` is asked for (less the job and the sheet), and the fit it serves. */
export interface PartsRequest {
	fit: RigFit;
	scale: number;
	origin: P;
	parts: {
		name: string;
		matrix: number[];
		/** A part taken from another frame: its cut, and that frame's scale and origin. */
		source?: { job: string; scale: number; origin: P };
	}[];
	order: string[];
	joints: Record<string, P>;
	/** Arm segments the frame draws foreshortened (`foreshortened`), for the report. */
	foreshortened: { part: string; ratio: number }[];
	/** What of the drawn face the face's bones move (`faceNote`), for the report. */
	face: string;
	/** Parts of the cut the template draws no image for, each drawn into the part it names. */
	merge?: Record<string, string>;
}

/**
 * The parts request for a cut: the template fitted to the cut's joints with its taken props, each
 * on a bone of its own at its pivot (`pivots`, frame pixels; at its parent's joint without one), and
 * every part and taken prop placed in the frame's pose. A prop left ✗ is drawn into its host, so it
 * is neither a slot nor an image.
 *
 * A part in `sources` is cut from another frame: placed by that frame's own fit (so its canvas is
 * read off that frame), and an arm segment's length is that frame's, the frame clip bringing its
 * next joint in to where this frame draws it (the image squeezed along it, as the template's
 * shortening does), so the rig still poses as this frame and every other part comes back.
 *
 * A part the template draws no image for (a module left out, docs/design/rig-modules.md §5) is drawn
 * into the part `into` names (`drawnInto`: a hand into its forearm), and so are the props it hosts.
 *
 * The head carries the face: its frame (this one, or the one it is taken from) must have the face
 * tracked. Any other part comes from a frame without (a hand over the chin, sunglasses), and this
 * frame's head then turns by its pose's head points (`poseHead`).
 */
export function framePartsRequest(
	t: RigTemplate,
	cut: {
		names: string[];
		size: [number, number];
		props?: CutProp[];
		clip?: { frame: number } | null;
	},
	track: TrackFrame,
	pivots: Record<string, P> = {},
	sources: Record<string, PartSource> = {},
	into: Record<string, string> = {},
): Fitted<PartsRequest> {
	const j = frameJoints(track, cut.size[0], cut.size[1]);
	if (!j.ok) return j;
	const ff = frameFit(t, j.value);
	if (!ff.ok) return ff;
	const { scale: k, origin } = ff.value;
	const props = (cut.props ?? []).filter((p) => p.take !== false);
	const propNames = new Set((cut.props ?? []).map((p) => p.name));
	const cutParts = cut.names.filter((n) => !propNames.has(n));
	const merge = Object.fromEntries(cutParts.filter((n) => into[n]).map((n) => [n, into[n]]));
	const own = [...new Set(cutParts.map((n) => merge[n] ?? n))];
	const slotIn = (s?: string) => (s === undefined ? s : (into[s] ?? s));
	const byName = new Map(t.bones.map((b) => [b.name, b]));
	const base = ff.value.fit;
	const lengthened: RigFit = { ...base, bones: { ...base.bones }, frame: { ...base.frame } };
	const fromSource: Record<
		string,
		NonNullable<PartsRequest['parts'][number]['source']> & { matrix: number[] }
	> = {};
	let headFace: P[] | null = null;
	for (const [part, src] of Object.entries(sources)) {
		if (merge[part]) continue;
		if (!own.includes(part)) return { ok: false, problem: `the cut has no part ${part}` };
		if (!src.cut.names.includes(part))
			return { ok: false, problem: `the frame ${part} is taken from has no ${part}` };
		const j2 = frameJoints(src.track, src.cut.size[0], src.cut.size[1]);
		if (!j2.ok) return { ok: false, problem: `${part}'s frame: ${j2.problem}` };
		const f2 = frameFit(t, j2.value);
		if (!f2.ok) return { ok: false, problem: `${part}'s frame: ${f2.problem}` };
		const lb = LENGTH_OF[part];
		const tb = lb ? byName.get(lb) : undefined;
		if (lb && tb) {
			const L = f2.value.fit.bones[lb] ?? { x: tb.x, y: tb.y };
			const d = base.bones[lb] ?? { x: tb.x, y: tb.y };
			// Where this frame draws the next joint: a leg's own shortening brings it in already.
			const moved = base.frame?.[lb];
			const here: P = [d.x + (moved?.x ?? 0), d.y + (moved?.y ?? 0)];
			const f = len(here) / len([L.x, L.y]);
			const img = `${part}_image`;
			lengthened.bones[lb] = L;
			const at = { rotate: lengthened.frame![lb]?.rotate ?? 0 };
			const pic = lengthened.frame![img];
			if (Math.abs(f - 1) > 1e-9) {
				lengthened.frame![lb] = { ...at, x: L.x * (f - 1), y: L.y * (f - 1) };
				if (byName.has(img)) lengthened.frame![img] = { rotate: pic?.rotate ?? 0, scaleY: f };
			} else if (moved) {
				lengthened.frame![lb] = at;
				if (pic) lengthened.frame![img] = { rotate: pic.rotate };
			}
		}
		const there = framePlacements(t, f2.value.fit, [part]);
		if (!there.ok) return there;
		fromSource[part] = {
			job: src.job,
			matrix: there.value.matrices[part],
			scale: f2.value.scale,
			origin: f2.value.origin,
		};
		if (part === 'head') {
			const theirs = j2.value.face;
			if (!theirs && src.cut.characterSheet)
				return { ok: false, problem: noFace(undefined, src.cut.characterSheet) };
			if (!theirs) return { ok: false, problem: noFace(src.cut.clip?.frame) };
			// The face drawn on that frame's head, carried into this frame's world as its image is.
			const here = framePlacements(t, lengthened, ['head']);
			if (!here.ok) return here;
			const [m, n] = [there.value.matrices.head, here.value.matrices.head];
			const [k2, o2] = [f2.value.scale, f2.value.origin];
			headFace = theirs.map((p): P => {
				const w: P = [k2 * (p[0] - o2[0]), -k2 * (p[1] - o2[1])];
				const [u, v] = unplace(m, w);
				return [n[0] * u + n[1] * v + n[4], n[2] * u + n[3] * v + n[5]];
			});
		}
	}
	const bare = framePose(t, lengthened, own);
	if (!bare.ok) return bare;
	const skel = bare.value.skel;
	const fingerAt = (s: string) => (q: P) => {
		let best: string | null = null;
		let bestD = Infinity;
		const at = (n: string): P | null => {
			const b = skel.findBone(n);
			return b ? [b.worldX, b.worldY] : null;
		};
		for (const d of Object.keys(DIGIT_JOINTS)) {
			const pts = [1, 2, 3].map((n) => at(`${d}_${n}_${s}`));
			if (pts.some((x) => !x)) return null;
			const [p1, p2, p3] = pts as P[];
			const segs: [string, P, P][] = [
				[`${d}_1_${s}`, p1, p2],
				[`${d}_2_${s}`, p2, p3],
				[`${d}_3_${s}`, p3, add(p3, sub(p3, p2))],
			];
			for (const [bone, a, b] of segs) {
				const ab = sub(b, a);
				const tt = Math.min(
					1,
					Math.max(
						0,
						((q[0] - a[0]) * ab[0] + (q[1] - a[1]) * ab[1]) / (ab[0] ** 2 + ab[1] ** 2 || 1),
					),
				);
				const dd = len(sub(q, add(a, [ab[0] * tt, ab[1] * tt])));
				if (dd < bestD) [bestD, best] = [dd, bone];
			}
		}
		return best;
	};
	const R = (p: P): P => [k * (p[0] - origin[0]), -k * (p[1] - origin[1])];
	const fitProps: RigFitProp[] = [];
	for (const p of props) {
		const pivot = pivots[p.name] ? R(pivots[p.name]) : undefined;
		const placedFingers = !!ff.value.fit.fingers?.[`index_1_${p.host.slice(-1)}`];
		const parent = propParent(t, p, placedFingers ? fingerAt(p.host.slice(-1)) : undefined, pivot);
		const bone = skel.findBone(parent);
		if (!bone)
			return { ok: false, problem: `the prop ${p.name} rides a bone ${parent} the rig has not` };
		const local = pivot ? bone.worldToLocal(new rig.Vector2(pivot[0], pivot[1])) : { x: 0, y: 0 };
		fitProps.push({
			name: p.name,
			bone: parent,
			...(p.before !== undefined ? { before: slotIn(p.before) } : { after: slotIn(p.after) }),
			at: [Math.round(local.x * 1e4) / 1e4, Math.round(local.y * 1e4) / 1e4],
		});
	}
	const sh = j.value.shoulder;
	const neckWidth =
		2 * k * Math.max(NECK_WIDTH * j.value.jawWidth, NECK_SHOULDERS * len(sub(sh.r, sh.l)));
	const headDrawn = headFace ?? j.value.face?.map(R) ?? null;
	if (own.includes('head') && !headDrawn) return { ok: false, problem: noFace(cut.clip?.frame) };
	const drawn = headDrawn && own.includes('head') ? frameFace(t, lengthened, headDrawn) : null;
	const bends = skinBends(
		t,
		skel,
		lengthened.bends ?? {},
		own,
		neckWidth,
		drawn?.spots,
		false,
		drawn?.chin,
	);
	const fit: RigFit = {
		...lengthened,
		...(drawn ? { features: drawn.features } : {}),
		...(fitProps.length ? { props: fitProps } : {}),
		...(Object.keys(bends).length ? { bends } : {}),
	};
	const parts = [...own, ...props.map((p) => p.name)];
	const placed = framePlacements(t, fit, parts);
	if (!placed.ok) return placed;
	return {
		ok: true,
		value: {
			fit,
			scale: k,
			origin,
			parts: parts.map((name) => {
				const from = fromSource[name];
				return from
					? {
							name,
							matrix: from.matrix,
							source: { job: from.job, scale: from.scale, origin: from.origin },
						}
					: { name, matrix: placed.value.matrices[name] };
			}),
			order: placed.value.order,
			joints: ff.value.joints,
			foreshortened: foreshortened(track, cut.size[0], cut.size[1]).filter((f) => !sources[f.part]),
			face: faceNote(drawn?.moves ?? []),
			...(Object.keys(merge).length ? { merge } : {}),
		},
	};
}

/** A point of the rig's world in the image a placement matrix `[a, b, c, d, x, y]` puts there. */
function unplace(m: readonly number[], [x, y]: P): P {
	const det = m[0] * m[3] - m[1] * m[2];
	const [dx, dy] = [x - m[4], y - m[5]];
	return [(m[3] * dx - m[1] * dy) / det, (m[0] * dy - m[2] * dx) / det];
}
