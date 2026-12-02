import type { BoneKeys3d, Quat, QuatKey } from './rig2p5d';
import {
	IDENTITY3,
	across,
	aimFrame,
	apply3,
	cross,
	localTurn,
	matOf,
	mul3,
	quatOf,
	qdot,
	rotZ,
	slerp,
	transpose3,
	turnBetween,
	unit,
	type M3,
	type V3,
} from './rig3dMath';
import { twoBoneIk } from './rig3dLimb';
import {
	ROTATE_TOLERANCE,
	neutralFrames,
	oneEuro,
	type LandmarkRef,
	type MotionFilter,
	type MotionTrack,
} from './rigMotion';
import { POSE_WRIST, handSides } from './rigMotionHand';

/**
 * Motion from video into a 2.5D rig's 3D keys (docs/design/rig-2p5d.md §8): each mapped bone's 3D
 * orientation, solved from the tracked points and Face Landmarker's transformation matrix and written
 * as `orient` quaternion keys (a turn from the setup). The bake (`rig2p5d.ts`) then turns them into
 * the 2D keys games play, so foreshortening, a hand passing behind the body, the head's parallax and
 * the body's turn are one projection, not four tricks. Pure: no DOM, no MediaPipe.
 *
 * A point is read in the picture and in depth: its x and y are the picture's (where the tracker put
 * it on the frame, so a bone points where the video's limb does), its depth the tracker's 3D estimate
 * (its world points, at the frame's pixels per metre). MediaPipe's world points alone do not project
 * onto its picture points: read that way, the arms on real footage pointed 2–5° off the video's.
 */

/** Points that turn a bone: its direction `from → to`, and a line across it for its turn. */
export interface Bone3dPoints {
	from: LandmarkRef;
	to: LandmarkRef;
	/** A line lying across the bone's card (it is `acrossRest` in the setup). */
	across?: [LandmarkRef, LandmarkRef];
	/**
	 * The same line on Hand Landmarker's points of the side's hand, `from` the point the pose's `from`
	 * is (the wrist): where that hand is found on it ({@link HAND_ON_WRIST}), the bone's direction in
	 * the picture is the hand's and its depth stays the pose's. The pose's own hand points are coarse:
	 * on footage of a performer gesturing they pointed a median 10° from the hand found on it, and
	 * over 45° on 5–16% of frames.
	 */
	hand?: { side: 'l' | 'r'; from: LandmarkRef; to: LandmarkRef };
}

/**
 * A hand found within this many shoulder widths of the pose's wrist is on it. Measured on footage
 * of a performer gesturing: the performer's own hands a median 0.07 and p90 0.13 away; a second hand
 * found on clasped hands, paired to the other wrist, 0.4–1.8.
 */
export const HAND_ON_WRIST = 0.3;

/**
 * One bone of a 2.5D template turned from the track: by Pose Landmarker's points (`pose`), by the
 * face's 3D pose (`face`), or to face the viewer (`viewer`).
 */
export interface Bone3dMotion {
	kind: 'bone3d';
	bone: string;
	/** Pose Landmarker's points. */
	pose?: Bone3dPoints;
	/** The head's turn: Face Landmarker's transformation matrix, against the performer's neutral. */
	face?: 'matrix';
	/**
	 * Square to the viewer, keeping its parent's turn in the picture: an image of something round (a
	 * head's outline) that a turning card would narrow.
	 */
	viewer?: 'square';
	/**
	 * With points and no line across: the card rolls about the bone to face the viewer as squarely as
	 * its direction allows — a limb, which looks the same from any side. Without it, it keeps its
	 * parent's card.
	 */
	roll?: 'viewer';
	/** The bone's direction in the setup; none = toward its first child. */
	rest?: [number, number];
	/** The direction `across` lies in, in the setup (needed with `across`). */
	acrossRest?: [number, number];
	/**
	 * The furthest the bone turns from its setup direction, in degrees: a reading past it (the
	 * tracker finding a body upside down across a camera cut, a spine bent double) is a gap, held
	 * from the frame before and reported. None = any turn.
	 */
	reach?: number;
}

/** A tracked point: Pose Landmarker's, or the middle of Face Landmarker's points. */
export type FollowPoint = { pose: LandmarkRef } | { face: number[] };

/** A bone placed on a tracked point. */
export interface FollowMark {
	point: FollowPoint;
	bone: string;
}

/** Two bones reaching a tracked point (an arm to the wrist, a leg to the ankle). */
export interface FollowLimb {
	upper: string;
	lower: string;
	/** The bone at the chain's end: it lands on the tracked end. */
	end: string;
	/** Pose Landmarker's points of the limb's root, middle (the bend's side) and end. */
	points: [LandmarkRef, LandmarkRef, LandmarkRef];
	/** Hand Landmarker's hand of this side: its wrist is the end where it is found on the pose's. */
	hand?: 'l' | 'r';
	/** The bend's side when the tracked limb is straight: this bone's place. */
	pole: string;
}

/**
 * Following positions (rig-templates §5.8): the root moves with the performer, limbs reach the
 * tracked ends, and the neck bends the head toward the tracked face, on top of the bones' turns.
 */
export interface RigPositions3d {
	/** The root (no parent), translated so its anchors land on their points (their mean). */
	root: { bone: string; anchors: FollowMark[] };
	limbs: FollowLimb[];
	/**
	 * The neck: its bones (base first, each hanging from the one before, none turned by the map)
	 * bent sideways as one — each by the same share, about its own z, in the plane its parent faces —
	 * so the marks' middle lies on the line from the neck's base toward their tracked points' middle,
	 * at most `limit` degrees in all. A turn or a nod of the head is its own: the slide it gives the
	 * marks by their depth (`turnDepth`, the rig's and the performer's) bends nothing, and a roll never
	 * bends the neck against it. Nothing is translated: the neck's base stays on the body and the head
	 * on the neck (turned as the face is). A bone the rig lacks is left out.
	 */
	neck?: { bones: string[]; marks: FollowMark[]; limit: number };
}

/**
 * A finger's segment in a 3D import (rig-templates §5.9), keyed in 2D: it stays a bone lying flat on
 * its parent's card (the bake does not own it), turned in that card and stretched along its length so
 * that, played through its parent, it lies where the tracked segment does in the picture and is as
 * short as it is toward the camera. A curl toward the camera then shortens it, one across the picture
 * (a hand side-on) bends it. `from` → `to` are Hand Landmarker's points of the side's hand.
 */
export interface FingerSegment {
	bone: string;
	side: 'l' | 'r';
	from: number;
	to: number;
	/** Where the segment ends in its own frame (the tip has no child); none = its first child's place. */
	rest?: [number, number];
}

/** A template's 3D motion map: what turns each bone of its 2.5D rig. */
export interface RigMotion3d extends MotionFilter {
	/** A pose point below this visibility is a gap. */
	minVisibility: number;
	/** Parents first. */
	entries: Bone3dMotion[];
	/** What places the rig on the performer when an import follows positions. */
	positions?: RigPositions3d;
	/** The fingers' segments, parents first: each on a bone turned in 3D or on the segment before it. */
	fingers?: FingerSegment[];
	/**
	 * The channels a 3D import leaves alone: their bones are turned in 3D, or what they fake (a limb's
	 * shortening, the draw order, the torso's ¾ image, the face's slide) is the bake's projection.
	 */
	replaces: string[];
	/** What a 3D import cannot take, said after it (in place of the map's 2D `cannot`). */
	cannot: string[];
}

/** What the 3D solve needs of a template. */
export interface Motion3dTemplate {
	bones: { name: string; parent?: string; x: number; y: number; rotation?: number }[];
}

/** The picture on the rig: a picture pixel (x right, y down) lands at (x0 + k·x, y0 − k·y). */
export interface LineUp {
	k: number;
	x0: number;
	y0: number;
}

/** What following positions needs besides the map. */
export interface Follow3d {
	/** Where the picture sits on the rig: the Rigger's reference overlay's line-up. */
	lineUp: LineUp;
	/** Bones' depths (z in their parent's frame): the rig's 3D data, or its template's. */
	depths: Record<string, number>;
	/** The root's scale on each frame (the import's nearer / further). */
	rootScale: number[];
}

/** A translate key (2D, rig units, added to the setup) from time 0. */
export interface FollowKey {
	time: number;
	x: number;
	y: number;
}

/** How following positions went, frame counts. */
export interface FollowReport {
	frames: number;
	lineUp: LineUp;
	/** Frames the root was placed on its anchors (the others hold the nearest). */
	placed: number;
	/** Per limb (its upper bone): frames reaching the end, and frames it was out of reach (turned as tracked). */
	limbs: Record<string, { reached: number; outOfReach: number }>;
	/** The neck's bend in degrees (median, largest, either way) and the frames held at its limit. */
	neck?: { bones: string[]; median: number; max: number; clamped: number; limit: number };
}

/** A bone's 2D keys from time 0: following positions' translates, the fingers' turns and stretches. */
export interface Keys2d {
	translate?: FollowKey[];
	rotate?: { time: number; value: number }[];
	scale?: { time: number; x: number; y: number }[];
}

export interface Solve3d {
	/** Per bone, its `orient` keys from time 0. */
	bones: Record<string, BoneKeys3d>;
	/** Per bone, 2D keys from time 0: the root's translates (the neck's held), the fingers'. */
	keys2d?: Record<string, Keys2d>;
	follow?: FollowReport;
	/** Bones never read (their points were never seen). */
	unseen: string[];
	/** Per bone with a `reach`, the share of frames read past it (held instead). */
	beyond: Record<string, number>;
	/** Per bone, its turn from the setup on every frame, before key reduction (for the gates). */
	turns?: Record<string, Quat[]>;
	/** Per bone, its world rotation on every frame as solved (for the gates). */
	worlds?: Record<string, M3[]>;
}

const DEG = 180 / Math.PI;
const round = (v: number, n: number) => Math.round(v * 10 ** n) / 10 ** n;
const median = (xs: number[]) => {
	if (!xs.length) return NaN;
	const s = [...xs].sort((a, b) => a - b);
	const m = s.length >> 1;
	return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** The rotation of a Face Landmarker transformation matrix (column-major 4 × 4), its scale taken off. */
function faceRotation(m: readonly number[]): M3 | null {
	const x = unit([m[0], m[1], m[2]]);
	const z = unit([m[8], m[9], m[10]]);
	if (!x || !z) return null;
	const y = unit(cross(z, x));
	if (!y) return null;
	const xx = cross(y, z);
	return [xx[0], y[0], z[0], xx[1], y[1], z[1], xx[2], y[2], z[2]];
}

/** The mean of orientations near one another (sign-aligned, normalised). */
function meanTurn(qs: Quat[]): Quat | null {
	if (!qs.length) return null;
	const s: Quat = [0, 0, 0, 0];
	for (const q of qs) {
		const k = qdot(q, qs[0]) < 0 ? -1 : 1;
		for (let i = 0; i < 4; i++) s[i] += k * q[i];
	}
	const n = Math.hypot(...s);
	return n > 0 ? (s.map((v) => v / n) as Quat) : null;
}

/** `q`'s turn `gain` times over, about the same axis (2 = twice as far, 0.5 = half way). */
const turnTimes = (q: Quat, gain: number): Quat => (gain === 1 ? q : slerp([1, 0, 0, 0], q, gain));

/**
 * The samples a run of slerped `orient` keys needs to stay within `tol` degrees of every sample
 * (Ramer–Douglas–Peucker on the angle between the run and the sample); indices, first and last kept.
 */
export function reduceTurns(times: number[], turns: Quat[], tol: number): number[] {
	const n = turns.length;
	if (n <= 2) return Array.from({ length: n }, (_, i) => i);
	const keep = new Uint8Array(n);
	keep[0] = keep[n - 1] = 1;
	const stack: [number, number][] = [[0, n - 1]];
	while (stack.length) {
		const [a, b] = stack.pop() as [number, number];
		let worst = -1;
		let at = -1;
		for (let i = a + 1; i < b; i++) {
			const u = (times[i] - times[a]) / (times[b] - times[a] || 1);
			const err = turnBetween(slerp(turns[a], turns[b], u), turns[i]);
			if (err > worst) {
				worst = err;
				at = i;
			}
		}
		if (at > 0 && worst > tol) {
			keep[at] = 1;
			stack.push([a, at], [at, b]);
		}
	}
	const out: number[] = [];
	for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
	return out;
}

/** A series held through its gaps (leading gaps from the first measured value); null if none. */
function held<T>(values: (T | null)[]): T[] | null {
	const first = values.find((v): v is T => v !== null);
	if (first === undefined) return null;
	let last: T = first;
	return values.map((v) => (v === null ? last : (last = v)));
}

/** A point series smoothed by the One-Euro filter, a coordinate at a time (metres). */
function smoothPoints(series: (V3 | null)[], times: number[], filter: MotionFilter): (V3 | null)[] {
	const axes = [0, 1, 2].map((k) =>
		oneEuro(
			series.map((p) => (p ? p[k] : null)),
			times,
			filter,
			1,
		),
	);
	return series.map((p, i) => (p ? [axes[0][i]!, axes[1][i]!, axes[2][i]!] : null));
}

/** A series of turns smoothed by the One-Euro filter on their (sign-aligned) components. */
function smoothTurns(turns: Quat[], times: number[], filter: MotionFilter): Quat[] {
	const aligned: Quat[] = [];
	for (const q of turns) {
		const prev = aligned[aligned.length - 1];
		aligned.push(prev && qdot(q, prev) < 0 ? (q.map((v) => -v) as Quat) : q);
	}
	const comps = [0, 1, 2, 3].map((k) =>
		oneEuro(
			aligned.map((q) => q[k]),
			times,
			filter,
			1,
		),
	);
	return aligned.map((_, i) => {
		const q = comps.map((c) => c[i]!) as Quat;
		const n = Math.hypot(...q);
		return q.map((v) => v / n) as Quat;
	});
}

/** `orient` keys played at each of `times`, as the bake samples them (slerp between keys). */
function keyedTurns(times: number[], keys: QuatKey[]): Quat[] {
	let k = 0;
	return times.map((t) => {
		while (k + 1 < keys.length && (keys[k + 1].time ?? 0) <= t + 1e-9) k++;
		const a = keys[k];
		const b = keys[k + 1];
		if (!b) return a.value;
		const t0 = a.time ?? 0;
		return slerp(a.value, b.value, (t - t0) / ((b.time ?? 0) - t0 || 1));
	});
}

/** A turn series as `orient` keys: within {@link ROTATE_TOLERANCE} of every frame, as the 2D import's turns. */
function orientKeys(times: number[], turns: Quat[]): QuatKey[] {
	const out: QuatKey[] = [];
	for (const i of reduceTurns(times, turns, ROTATE_TOLERANCE)) {
		const prev = out[out.length - 1]?.value;
		const q = prev && qdot(turns[i], prev) < 0 ? turns[i].map((v) => -v) : turns[i];
		out.push({ time: round(times[i], 4), value: q.map((v) => round(v, 6)) as Quat });
	}
	return out;
}

/** Picture points (0…1, y down) and 3D points (metres, y down, z away), as a tracker answers them. */
export type Seen = { pic: (readonly number[] | null)[]; world: (readonly number[] | null)[] };

/**
 * The frame's pixels per metre: the picture length of the lines given over their length across the
 * picture in the tracker's 3D points (a line turned in depth shortens in both alike).
 */
export function pixelsPerMetre(
	s: Seen,
	lines: [number, number][],
	w: number,
	h: number,
	minVis = 0,
) {
	const k: number[] = [];
	for (const [a, b] of lines) {
		const [pa, pb, wa, wb] = [s.pic[a], s.pic[b], s.world[a], s.world[b]];
		if (!pa || !pb || !wa || !wb) continue;
		if (minVis > 0 && !((pa[2] ?? 1) >= minVis && (pb[2] ?? 1) >= minVis)) continue;
		const m = Math.hypot(wb[0] - wa[0], wb[1] - wa[1]);
		if (m > 0.03) k.push(Math.hypot((pb[0] - pa[0]) * w, (pb[1] - pa[1]) * h) / m);
	}
	return k.length ? median(k) : null;
}
/** Lines the body's scale is read on: the shoulders, the hips and the torso's sides. */
export const BODY_LINES: [number, number][] = [
	[11, 12],
	[23, 24],
	[11, 23],
	[12, 24],
];

/** Rig units a run of translate keys may stray from a followed position (the bake's tolerance is 0.45). */
export const FOLLOW_TOLERANCE = 0.5;

/**
 * The neck bends only while its parent's card faces the viewer at least this much (the share of its
 * area the picture shows): edge-on, a bend in the card barely moves the head in the picture.
 */
const NECK_FACING = 0.25;
/** Steps of the neck's bend toward the face (each a secant step: the bend is smooth in its angle). */
const NECK_STEPS = 6;
/**
 * How far in front of the head's turning axis the neck's marks lie, in the performer's eye spacings,
 * where a capture turns too little to measure it (`turnDepth`): 1.3–1.7 on real footage.
 */
const MARKS_DEPTH = 1.5;
/**
 * `MARKS_DEPTH`'s weight per frame against the squared turn of the face's normal over `TURN_SPAN`:
 * the tracker's jitter alone comes to about 2·10⁻⁵, a turn at a person's pace to 10⁻²–10⁻¹.
 */
const MARKS_DEPTH_PULL = 1e-4;
/** Face Landmarker's eye corners: the eye spacing `MARKS_DEPTH` is counted in. */
const EYES: [FollowPoint, FollowPoint] = [{ face: [33, 133] }, { face: [362, 263] }];
/** Seconds `turnDepth` reads a change over: long enough that a turn outgrows the tracker's jitter. */
const TURN_SPAN = 0.15;

/**
 * The depth of the neck's marks in front of the head's turning axis, in rig units at the root's scale
 * 1: across the shoulders, how far the marks' middle moves over `TURN_SPAN` is fitted to how far the
 * face's normal turns (their depth: a turn of the head slides them by it) and its up (the head's
 * roll), over the capture, pulled toward `MARKS_DEPTH` eye spacings. Read as changes, a slide of the
 * head at another moment is not taken for its depth. Every argument is per frame and in rig units;
 * null where unseen.
 */
function turnDepth(
	times: number[],
	marks: ([number, number] | null)[],
	shoulders: [([number, number] | null)[], ([number, number] | null)[]],
	face: (M3 | null)[],
	scale: (i: number) => number,
	eyes: number | null,
): number {
	const read = marks.map((m, i) => {
		const [l, r, R] = [shoulders[0][i], shoulders[1][i], face[i]];
		if (!m || !l || !r || !R) return null;
		const c = Math.hypot(r[0] - l[0], r[1] - l[1]);
		if (!(c > 1e-9)) return null;
		const u = [(r[0] - l[0]) / c, (r[1] - l[1]) / c];
		const across =
			((m[0] - (l[0] + r[0]) / 2) * u[0] + (m[1] - (l[1] + r[1]) / 2) * u[1]) / scale(i);
		return { across, normal: R[2] * u[0] + R[5] * u[1], up: R[1] * u[0] + R[4] * u[1] };
	});
	let [aa, ab, bb, ay, by, n] = [0, 0, 0, 0, 0, 0];
	for (let i = 0, j = 0; i < read.length; i++) {
		while (j + 1 < i && times[j + 1] <= times[i] - TURN_SPAN) j++;
		const [now, then] = [read[i], read[j]];
		if (!now || !then || !(times[i] - times[j] >= TURN_SPAN)) continue;
		const [x1, x2, y] = [now.normal - then.normal, now.up - then.up, now.across - then.across];
		[aa, ab, bb, ay, by, n] = [
			aa + x1 * x1,
			ab + x1 * x2,
			bb + x2 * x2,
			ay + x1 * y,
			by + x2 * y,
			n + 1,
		];
	}
	const prior = eyes !== null ? MARKS_DEPTH * eyes : 0;
	const pull = MARKS_DEPTH_PULL * n;
	[aa, bb, ay] = [aa + pull, bb + pull, ay + pull * prior];
	const det = aa * bb - ab * ab;
	const d = (ay * bb - ab * by) / det;
	return det > 1e-12 && Number.isFinite(d) ? d : prior;
}

type Pic = [number, number];

/**
 * The tracked points following reads, in the picture's pixels, smoothed by the map's filter (at the
 * frame's pixels per metre, so it smooths as the bones' points are): a pose point below the map's
 * visibility is a gap, and one off the picture too when `inside` (an anchor the tracker guessed past
 * the frame's edge, as the hips of a performer cut at the waist).
 */
function followPictures(
	track: MotionTrack,
	bodies: (Seen | null)[],
	hands: ReturnType<typeof handSides>[],
	times: number[],
	filter: RigMotion3d,
	span: number,
) {
	const { frames, width: W, height: H } = track;
	const smooth = (raw: (Pic | null)[]): (Pic | null)[] => {
		const axes = [0, 1].map((k) =>
			oneEuro(
				raw.map((p) => (p ? p[k] : null)),
				times,
				filter,
				span,
			),
		);
		return raw.map((p, i) => (p ? [axes[0][i]!, axes[1][i]!] : null));
	};
	const posePic = (i: number, k: number, inside: boolean): Pic | null => {
		const p = bodies[i]?.pic[k];
		if (!p || !((p[2] ?? 1) >= filter.minVisibility)) return null;
		if (inside && !(p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1)) return null;
		return [p[0] * W, p[1] * H];
	};
	const pointPic = (i: number, pt: FollowPoint, inside: boolean): Pic | null => {
		if ('face' in pt) {
			const lm = frames[i].face?.landmarks;
			const ps = pt.face.map((k) => lm?.[k] ?? null);
			if (!ps.length || ps.some((p) => !p)) return null;
			const sum = (k: number) => ps.reduce((s, p) => s + p![k], 0) / ps.length;
			return [sum(0) * W, sum(1) * H];
		}
		const r = pt.pose;
		if (typeof r === 'number') return posePic(i, r, inside);
		const a = posePic(i, r[0], inside);
		const b = posePic(i, r[1], inside);
		return a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : null;
	};
	const cache = new Map<string, (Pic | null)[]>();
	const cached = (key: string, make: () => (Pic | null)[]) => {
		let s = cache.get(key);
		if (!s) cache.set(key, (s = make()));
		return s;
	};
	return {
		of: (pt: FollowPoint, inside: boolean) =>
			cached(JSON.stringify([pt, inside]), () =>
				smooth(frames.map((_, i) => pointPic(i, pt, inside))),
			),
		/** A point as tracked, not smoothed. */
		raw: (pt: FollowPoint) => frames.map((_, i) => pointPic(i, pt, false)),
		/** Points smoothed as every followed point is. */
		smooth,
		/** A limb's end: the wrist of the hand found on it ({@link HAND_ON_WRIST}), else the pose's. */
		end: (l: FollowLimb) =>
			cached(`end:${l.upper}`, () =>
				smooth(
					frames.map((_, i) => {
						const p = pointPic(i, { pose: l.points[2] }, false);
						const h = l.hand ? hands[i][l.hand]?.landmarks[0] : null;
						const s1 = posePic(i, 11, false);
						const s2 = posePic(i, 12, false);
						if (!p || !h || !s1 || !s2) return p;
						const hp: Pic = [h[0] * W, h[1] * H];
						const on =
							Math.hypot(hp[0] - p[0], hp[1] - p[1]) <=
							HAND_ON_WRIST * Math.hypot(s1[0] - s2[0], s1[1] - s2[1]);
						return on ? hp : p;
					}),
				),
			),
	};
}

/** Samples of the end's depth a limb's reach is chosen from, each refinement. */
const DEPTH_SAMPLES = 24;
/**
 * The share of the tracked depth a reaching end keeps at least, so a hand in front of the body (or
 * behind it) stays there.
 */
const DEPTH_KEPT = 0.5;
/** Per rig unit², what straying from the tracked depth costs against the middle joint's distance². */
const DEPTH_PULL = 0.02;

/**
 * A two-bone limb reaching `end` in the picture (its x and y), at the depth that brings its middle
 * joint nearest the tracked one (`mid`) in the picture: a limb shorter than the performer's would
 * otherwise reach straighter than theirs. The depth is kept on the tracked side and at least
 * {@link DEPTH_KEPT} of it, and pulled toward it ({@link DEPTH_PULL}); with no tracked middle, the
 * tracked depth. Null when out of reach.
 */
function reachInDepth(
	root: V3,
	end: V3,
	mid: V3 | null,
	l1: number,
	l2: number,
	poles: (V3 | null)[],
): { mid: V3; end: V3 } | null {
	if (!mid) return twoBoneIk(root, end, l1, l2, poles);
	const dz = end[2] - root[2];
	const flat = Math.hypot(end[0] - root[0], end[1] - root[1]);
	const room = Math.sqrt(Math.max(0, (l1 + l2) ** 2 - flat ** 2));
	const side = dz < 0 ? -1 : 1;
	const near = Math.min(Math.abs(dz) * DEPTH_KEPT, room);
	const cost = (z: number) => {
		const ik = twoBoneIk(root, [end[0], end[1], root[2] + side * z], l1, l2, poles);
		if (!ik) return { ik, c: Infinity };
		const c =
			(ik.mid[0] - mid[0]) ** 2 + (ik.mid[1] - mid[1]) ** 2 + DEPTH_PULL * (side * z - dz) ** 2;
		return { ik, c };
	};
	let lo = near;
	let hi = Math.max(near, room);
	let best = cost(Math.min(Math.abs(dz), hi));
	let at = Math.min(Math.abs(dz), hi);
	for (let round = 0; round < 3; round++) {
		const step = (hi - lo) / DEPTH_SAMPLES;
		for (let k = 0; k <= DEPTH_SAMPLES; k++) {
			const z = lo + k * step;
			const got = cost(z);
			if (got.c < best.c) {
				best = got;
				at = z;
			}
		}
		[lo, hi] = [Math.max(near, at - step), Math.min(Math.max(near, room), at + step)];
	}
	return best.ik;
}

/** Rig units a finger segment's end may stray from its tracked place between its keys. */
export const FINGER_TOLERANCE = 1;
/**
 * The most a finger's segment is stretched: a segment under one pointing nearly at the camera is
 * squashed with it (a parent's stretch is its children's) and stretched back by as much; past this the
 * parent is all but end-on and the child is drawn short.
 */
const FINGER_STRETCH = 10;
/**
 * The least a segment with segments after it is stretched (in its parent's frame): one pointing
 * straight at the camera would squash the next with it past any stretch, so it is drawn a little long
 * instead (as the bake floors a card seen edge-on).
 */
const FINGER_FLOOR = 0.2;

/**
 * The fingers' 2D keys (§5.9). Each segment, parents first, over the whole take: per frame, its
 * tracked direction (the hand's points in the picture and in the hand's own depth) at the segment's own
 * length, projected, and solved for the turn and the stretch that put it there through its parent as
 * the game plays it — a bone turned in 3D (the projection of its world turn), or the segment before it
 * as its keys play (so what its keys left out, the child makes up). A frame the hand is not on the
 * wrist holds the turn on the hand. Reduced to the frames a linear run needs to keep the segment's end
 * within {@link FINGER_TOLERANCE} in its parent's frame.
 */
function fingerKeys(
	tpl: Motion3dTemplate,
	segments: FingerSegment[],
	worlds: Map<string, M3[]>,
	pointsOf: (side: 'l' | 'r', k: number) => (V3 | null)[],
	times: number[],
): Record<string, Keys2d> {
	const n = times.length;
	const byName = new Map(tpl.bones.map((b) => [b.name, b]));
	const restOf = (f: FingerSegment): [number, number] | null => {
		if (f.rest) return f.rest;
		const c = tpl.bones.find((b) => b.parent === f.bone && (b.x !== 0 || b.y !== 0));
		return c ? [c.x, c.y] : null;
	};
	/** Each segment's world (2 × 2, row-major) per frame, as its keys play. */
	const played = new Map<string, (number[] | null)[]>();
	const parents = new Set(segments.map((f) => byName.get(f.bone)?.parent));
	const out: Record<string, Keys2d> = {};
	for (const f of segments) {
		const b = byName.get(f.bone);
		const rho = restOf(f);
		const parent = b?.parent;
		if (!b || !parent || !rho) continue;
		const L = Math.hypot(rho[0], rho[1]);
		// A segment lying along its bone's y is stretched along it alone (its width kept); the thumb's lie
		// at an angle to theirs, where a stretch along y could not shorten them, and stretch evenly.
		const even = Math.abs(rho[0]) > 1e-6 * Math.abs(rho[1]);
		const parentAt = (i: number): number[] | null => {
			const mine = played.get(parent);
			if (mine) return mine[i];
			const w = worlds.get(parent)?.[i];
			return w ? [w[0], w[1], w[3], w[4]] : null;
		};
		const got: ([number, number] | null)[] = [];
		let prev: [number, number] | null = null;
		for (let i = 0; i < n; i++) {
			const A = parentAt(i);
			const p = pointsOf(f.side, f.from)[i];
			const q = pointsOf(f.side, f.to)[i];
			const d = p && q ? unit([q[0] - p[0], q[1] - p[1], q[2] - p[2]]) : null;
			const det = A ? A[0] * A[3] - A[1] * A[2] : 0;
			if (!A || !d || !(Math.abs(det) > 1e-6)) {
				got.push(null);
				continue;
			}
			// The segment's end in its parent's frame, then the turn and the stretch that reach it.
			const v = [L * d[0], L * d[1]];
			const u = [(A[3] * v[0] - A[1] * v[1]) / det, (A[0] * v[1] - A[2] * v[0]) / det];
			const floor = parents.has(f.bone) ? FINGER_FLOOR : 0;
			const stretch = Math.min(FINGER_STRETCH, Math.max(floor, Math.hypot(u[0], u[1]) / L));
			let deg = (Math.atan2(u[1], u[0]) - Math.atan2(rho[1], rho[0])) * DEG;
			if (prev) deg -= 360 * Math.round((deg - prev[0]) / 360);
			got.push((prev = [deg, stretch]));
		}
		const filled = held(got);
		if (!filled) continue;
		const keep = reducePath(
			times,
			filled.map(([deg, stretch]) => [(deg / DEG) * L, stretch * L] as [number, number]),
			FINGER_TOLERANCE,
		);
		const keys = keep.map((i) => ({
			time: round(times[i], 4),
			deg: round(filled[i][0], 2),
			stretch: round(filled[i][1], 3),
		}));
		out[f.bone] = {
			rotate: keys.map((k) => ({ time: k.time, value: k.deg })),
			scale: keys.map((k) => ({ time: k.time, x: even ? k.stretch : 1, y: k.stretch })),
		};
		// As those keys play (linear between them), through the parent: what the segments after it hang from.
		const setup = (b.rotation ?? 0) / DEG;
		let k = 0;
		played.set(
			f.bone,
			times.map((t, i) => {
				const A = parentAt(i);
				if (!A) return null;
				while (k + 1 < keys.length && keys[k + 1].time <= t + 1e-9) k++;
				const a = keys[k];
				const z = keys[k + 1];
				const u =
					z && z.time > a.time ? Math.max(0, Math.min(1, (t - a.time) / (z.time - a.time))) : 0;
				const deg = z ? a.deg + u * (z.deg - a.deg) : a.deg;
				const sy = z ? a.stretch + u * (z.stretch - a.stretch) : a.stretch;
				const sx = even ? sy : 1;
				const r = setup + deg / DEG;
				const [c, s] = [Math.cos(r), Math.sin(r)];
				// A · R(setup + turn) · diag(stretch x, stretch y), as engine-rig composes a bone's local.
				return [
					A[0] * c * sx + A[1] * s * sx,
					-A[0] * s * sy + A[1] * c * sy,
					A[2] * c * sx + A[3] * s * sx,
					-A[2] * s * sy + A[3] * c * sy,
				];
			}),
		);
	}
	return out;
}

/**
 * A followed position per frame as translate keys: gaps held (leading ones from the first), reduced
 * to the frames a linear run needs to stay within {@link FOLLOW_TOLERANCE}. Null when never placed.
 */
function pathKeys(times: number[], at: (Pic | null)[]): FollowKey[] | null {
	const filled = held(at);
	if (!filled) return null;
	return reducePath(times, filled, FOLLOW_TOLERANCE).map((i) => ({
		time: round(times[i], 4),
		x: round(filled[i][0], 2),
		y: round(filled[i][1], 2),
	}));
}

/**
 * The frames a 2D path needs for linear runs between them to stay within `tol` of every frame
 * (Ramer–Douglas–Peucker in time); indices, the first and last kept.
 */
function reducePath(times: number[], filled: [number, number][], tol: number): number[] {
	const n = filled.length;
	const keep = new Uint8Array(n);
	keep[0] = keep[n - 1] = 1;
	const stack: [number, number][] = n > 2 ? [[0, n - 1]] : [];
	while (stack.length) {
		const [a, b] = stack.pop() as [number, number];
		let worst = -1;
		let worstAt = -1;
		for (let i = a + 1; i < b; i++) {
			const u = (times[i] - times[a]) / (times[b] - times[a] || 1);
			const err = Math.hypot(
				filled[a][0] + u * (filled[b][0] - filled[a][0]) - filled[i][0],
				filled[a][1] + u * (filled[b][1] - filled[a][1]) - filled[i][1],
			);
			if (err > worst) {
				worst = err;
				worstAt = i;
			}
		}
		if (worstAt > 0 && worst > tol) {
			keep[worstAt] = 1;
			stack.push([a, worstAt], [worstAt, b]);
		}
	}
	const out: number[] = [];
	for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
	return out;
}

/**
 * The 3D keys of a track (rig-2p5d §8). Entries are solved parents first, each against its parent's
 * world rotation as solved on the same frame: a limb along its two points, rolled to face the viewer;
 * a bone with a line across it (the shoulders, the hips, a palm's knuckles) turned to both; the head
 * to the face's 3D pose against the performer's neutral; an image turned square to the viewer. Points
 * are smoothed by the One-Euro filter first; a frame a bone's points are missing on holds its turn
 * from the frame before.
 */
export function solveBones3d(
	tpl: Motion3dTemplate,
	map: RigMotion3d,
	track: MotionTrack,
	times: number[],
	{
		neutral,
		trace = false,
		follow,
		headGain = 1,
	}: {
		neutral?: number;
		trace?: boolean;
		follow?: Follow3d;
		/** The import's Head gain: the face's turn against its neutral, that many times over. */
		headGain?: number;
	} = {},
): Solve3d {
	const { frames, width: W, height: H } = track;
	const n = frames.length;
	const byName = new Map(tpl.bones.map((b) => [b.name, b]));
	// Following positions (rig-templates §5.8): the neck's bones (those the rig has) are entries of
	// their own, turned by the bend toward the face; the bones under them are solved after it.
	const fm = follow && map.positions ? map.positions : null;
	const neckChain = fm?.neck ? fm.neck.bones.filter((b) => byName.has(b)) : [];
	const neckSet = new Set(neckChain);
	const inNeck = (name: string): boolean => {
		for (let b = byName.get(name); b; b = b.parent ? byName.get(b.parent) : undefined)
			if (neckSet.has(b.name)) return true;
		return false;
	};
	/** Whether `name` is `above` or hangs from it. */
	const inChain = (name: string, above: string): boolean => {
		for (let b = byName.get(name); b; b = b.parent ? byName.get(b.parent) : undefined)
			if (b.name === above) return true;
		return false;
	};
	const neckAt = map.entries.findIndex((e) => inNeck(e.bone));
	const entries: Bone3dMotion[] = neckChain.length
		? [
				...map.entries.slice(0, neckAt < 0 ? map.entries.length : neckAt),
				...neckChain.map((bone): Bone3dMotion => ({ kind: 'bone3d', bone })),
				...(neckAt < 0 ? [] : map.entries.slice(neckAt)),
			]
		: map.entries;
	const entryOf = new Map(entries.map((e) => [e.bone, e]));
	const restOf = (bone: string, given?: [number, number]): V3 | null => {
		if (given) return unit([given[0], given[1], 0]);
		const child = tpl.bones.find((b) => b.parent === bone && (b.x !== 0 || b.y !== 0));
		return child ? unit([child.x, child.y, 0]) : null;
	};

	// Every point an entry reads, in the rig's frame (x right, y up, z toward the viewer; metres): the
	// picture's x and y at the frame's pixels per metre, the tracker's depth. Smoothed.
	const bodies: (Seen | null)[] = frames.map((f) =>
		f.pose?.landmarks && f.pose.world ? { pic: f.pose.landmarks, world: f.pose.world } : null,
	);
	const perFrame = bodies.map((s) =>
		s ? pixelsPerMetre(s, BODY_LINES, W, H, map.minVisibility) : null,
	);
	const typical = median(perFrame.filter((x): x is number => x !== null));
	const ppm = perFrame.map((x) => x ?? (Number.isFinite(typical) ? typical : null));
	const pointAt = (i: number, k: number): V3 | null => {
		const p = bodies[i]?.pic[k];
		const w = bodies[i]?.world[k];
		const scale = ppm[i];
		if (!p || !w || !scale || ![p[0], p[1], w[2]].every(Number.isFinite)) return null;
		if (!((p[2] ?? 1) >= map.minVisibility)) return null;
		return [(p[0] * W) / scale, (-p[1] * H) / scale, -w[2]];
	};
	const series = new Map<number, (V3 | null)[]>();
	const pointsOf = (k: number) => {
		let s = series.get(k);
		if (!s) {
			s = smoothPoints(
				frames.map((_, i) => pointAt(i, k)),
				times,
				map,
			);
			series.set(k, s);
		}
		return s;
	};
	const midOf = (a: (V3 | null)[], b: (V3 | null)[]): (V3 | null)[] =>
		a.map((p, i) => {
			const q = b[i];
			return p && q ? [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2] : null;
		});
	const ref = (r: LandmarkRef): (V3 | null)[] =>
		typeof r === 'number' ? pointsOf(r) : midOf(pointsOf(r[0]), pointsOf(r[1]));
	// Each side's hand as Hand Landmarker finds it (picture x, y at the frame's pixels per metre).
	const hands = frames.map((f) => handSides(f, W, H));
	const handSeries = new Map<string, (V3 | null)[]>();
	const handPointsOf = (side: 'l' | 'r', k: number) => {
		const key = `${side}${k}`;
		let s = handSeries.get(key);
		if (!s) {
			s = smoothPoints(
				frames.map((_, i) => {
					const p = hands[i][side]?.landmarks[k];
					const scale = ppm[i];
					return p && scale ? [(p[0] * W) / scale, (-p[1] * H) / scale, 0] : null;
				}),
				times,
				map,
			);
			handSeries.set(key, s);
		}
		return s;
	};
	const handRef = (side: 'l' | 'r', r: LandmarkRef): (V3 | null)[] =>
		typeof r === 'number'
			? handPointsOf(side, r)
			: midOf(handPointsOf(side, r[0]), handPointsOf(side, r[1]));
	/** Whether the side's hand is found on the performer's wrist on frame i ({@link HAND_ON_WRIST}). */
	const onWrist = (side: 'l' | 'r', i: number) => {
		const px = (p: readonly number[] | null | undefined) => (p ? [p[0] * W, p[1] * H] : null);
		const [h, w, s1, s2] = [
			px(hands[i][side]?.landmarks[0]),
			px(bodies[i]?.pic[POSE_WRIST[side]]),
			px(bodies[i]?.pic[11]),
			px(bodies[i]?.pic[12]),
		];
		if (!h || !w || !s1 || !s2) return false;
		return (
			Math.hypot(h[0] - w[0], h[1] - w[1]) <=
			HAND_ON_WRIST * Math.hypot(s1[0] - s2[0], s1[1] - s2[1])
		);
	};
	/** A hand's point in the picture (at the frame's pixels per metre) and in its own depth; smoothed. */
	const handDepthOf = (side: 'l' | 'r', k: number) => {
		const key = `3${side}${k}`;
		let s = handSeries.get(key);
		if (!s) {
			s = smoothPoints(
				frames.map((_, i) => {
					const h = hands[i][side];
					const p = h?.landmarks[k];
					const w = h?.world?.[k];
					const scale = ppm[i];
					return p && w && scale && onWrist(side, i)
						? [(p[0] * W) / scale, (-p[1] * H) / scale, -w[2]]
						: null;
				}),
				times,
				map,
			);
			handSeries.set(key, s);
		}
		return s;
	};
	/** An entry's direction and line across it on frame i (either may be missing). */
	const readPoints = (pts: Bone3dPoints, i: number) => {
		const line = (a: LandmarkRef, b: LandmarkRef) => {
			const p = ref(a)[i];
			const q = ref(b)[i];
			return p && q ? ([q[0] - p[0], q[1] - p[1], q[2] - p[2]] as V3) : null;
		};
		const posed = line(pts.from, pts.to);
		const h = pts.hand;
		const hp = h && hands[i][h.side] ? handRef(h.side, h.from)[i] : null;
		const hq = h && hp ? handRef(h.side, h.to)[i] : null;
		const at = ref(pts.from)[i];
		const [s1, s2] = [pointsOf(11)[i], pointsOf(12)[i]];
		const on =
			!!(hp && at && s1 && s2) &&
			Math.hypot(hp[0] - at[0], hp[1] - at[1]) <=
				HAND_ON_WRIST * Math.hypot(s1[0] - s2[0], s1[1] - s2[1]);
		const along: V3 | null =
			posed && on && hp && hq ? [hq[0] - hp[0], hq[1] - hp[1], posed[2]] : posed;
		const side = pts.across ? line(pts.across[0], pts.across[1]) : null;
		return along || side ? { along, side } : null;
	};

	// The head: the face's rotation against its neutral (the first second it is seen, or the moment
	// the author picked), as a turn of the world, times the Head gain.
	const faceRot = frames.map((f) => (f.face?.matrix ? faceRotation(f.face.matrix) : null));
	const neutralAt = neutralFrames(
		times,
		faceRot.map((m) => m !== null),
		neutral,
	);
	const rest0 = meanTurn(neutralAt.map((i) => quatOf(faceRot[i]!)));
	const faceTurn = faceRot.map((m) =>
		m && rest0 ? turnTimes(quatOf(mul3(m, transpose3(matOf(rest0)))), headGain) : null,
	);
	const faceFilled = held(faceTurn);
	const faceSmooth = faceFilled ? smoothTurns(faceFilled, times, map) : null;

	// The bones a limb reaches with, and the neck's, are solved after every other bone of the frame,
	// so the root is placed on the solved body before an arm reaches from it or the neck bends.
	const limbOf = new Map((fm?.limbs ?? []).map((l) => [l.upper, l]));
	const underLimb = (name: string): boolean => {
		for (let b = byName.get(name); b; b = b.parent ? byName.get(b.parent) : undefined)
			if (limbOf.has(b.name)) return true;
		return false;
	};
	/** Solved once the rig is placed, in the second pass. */
	const late = (name: string) => underLimb(name) || inNeck(name);
	const order = fm
		? [
				...entries.filter((e) => !late(e.bone)),
				...entries.filter((e) => inNeck(e.bone)),
				...entries.filter((e) => underLimb(e.bone)),
			]
		: entries;
	const pic = followPictures(
		track,
		bodies,
		hands,
		times,
		map,
		Number.isFinite(typical) ? typical : 1,
	);
	const lineUp = follow?.lineUp ?? { k: 1, x0: 0, y0: 0 };
	const toRig = (p: readonly number[]): [number, number] => [
		lineUp.x0 + lineUp.k * p[0],
		lineUp.y0 - lineUp.k * p[1],
	];
	const offsetOf = (b: Motion3dTemplate['bones'][number]): V3 => [
		b.x,
		b.y,
		follow?.depths[b.name] ?? 0,
	];
	// The neck's marks without the head's own turn: a turn slides them across the picture by their depth
	// in front of its axis (`turnDepth`), as far as the face's normal has turned since its neutral.
	// Measured and taken off as tracked (the face's matrix is not smoothed), then smoothed as every
	// followed point is.
	const neckMarks = fm?.neck?.marks ?? [];
	const rigOf = (ps: (Pic | null)[]) => ps.map((p) => (p ? toRig(p) : null));
	const rawMarks = neckMarks.map((mk) => pic.raw(mk.point));
	const marksMid = times.map((_, i) => {
		const ps = rawMarks.map((r) => r[i]);
		return ps.length && ps.every((p) => p)
			? toRig([0, 1].map((k) => ps.reduce((s, p) => s + p![k], 0) / ps.length))
			: null;
	});
	const scaleAt = (i: number) => follow?.rootScale[i] ?? 1;
	const eyeSpacing = (() => {
		const [l, r] = EYES.map((e) => rigOf(pic.of(e, false)));
		const d = neutralAt.flatMap((i) => {
			const R = faceRot[i];
			const across = R ? Math.hypot(R[0], R[3]) : 0;
			if (!l[i] || !r[i] || !(across > 0.5)) return [];
			return [Math.hypot(r[i]![0] - l[i]![0], r[i]![1] - l[i]![1]) / across / scaleAt(i)];
		});
		return d.length ? median(d) : null;
	})();
	const marksDepth = neckMarks.length
		? turnDepth(
				times,
				marksMid,
				[rigOf(pic.raw({ pose: 11 })), rigOf(pic.raw({ pose: 12 }))],
				faceRot,
				scaleAt,
				eyeSpacing,
			)
		: 0;
	const normal0 = rest0 ? matOf(rest0) : null;
	const neckPics = rawMarks.map((raw) =>
		pic.smooth(
			raw.map((p, i): Pic | null => {
				const R = faceRot[i];
				if (!p || !R || !normal0) return p;
				// In the picture's pixels, y down.
				const d = (marksDepth * scaleAt(i)) / lineUp.k;
				return [p[0] - d * (R[2] - normal0[2]), p[1] + d * (R[5] - normal0[5])];
			}),
		),
	);
	const neckTracked = (k: number, i: number): [number, number] | null => {
		const p = neckPics[k][i];
		return p ? toRig(p) : null;
	};
	const rootBone = fm ? byName.get(fm.root.bone) : undefined;
	const rootAt: ([number, number] | null)[] = Array(n).fill(null);
	const bendAt: (number | null)[] = Array(n).fill(null);
	const limbStats = new Map((fm?.limbs ?? []).map((l) => [l.upper, { reached: 0, outOfReach: 0 }]));
	let neckClamped = 0;
	/** Per head bone above the neck, its own turn on the unbent neck at the face's neutral. */
	const ownAtRest = new Map<string, M3>();
	let lastRoot: [number, number] | null = null;

	// Solved frame by frame, parents first: each bone's turn from the setup and its world rotation.
	// With `fit`, the bones `played` names take those turns (the body as its keys play it) and the
	// rig is placed on the performer from them.
	const solvePass = (fit: RigPositions3d | null, played: Map<string, Quat[]> | null) => {
		const turns = new Map(entries.map((e) => [e.bone, Array<Quat | null>(n).fill(null)]));
		const worlds = new Map(entries.map((e) => [e.bone, [] as M3[]]));
		const normals = new Map<string, V3>();
		const facing = new Map<string, number>();
		const beyond = new Map<string, number>();
		const last = new Map<string, Quat>();
		for (let i = 0; i < n; i++) {
			const world = new Map<string, M3>();
			const worldOf = (name: string | undefined): M3 => {
				if (name === undefined) return IDENTITY3;
				const got = world.get(name);
				if (got) return got;
				const b = byName.get(name);
				if (!b) return IDENTITY3;
				const t = entryOf.has(name) ? last.get(name) : undefined;
				const w = mul3(mul3(worldOf(b.parent), rotZ(b.rotation ?? 0)), t ? matOf(t) : IDENTITY3);
				world.set(name, w);
				return w;
			};
			// A bone's place from the root's origin, before the root's own translate and scale.
			const posOf = (name: string): V3 => {
				const b = byName.get(name);
				if (!b || !b.parent || b === rootBone) return [0, 0, 0];
				const p = posOf(b.parent);
				const o = apply3(worldOf(b.parent), offsetOf(b));
				return [p[0] + o[0], p[1] + o[1], p[2] + o[2]];
			};
			const scale = follow?.rootScale[i] ?? 1;
			const origin: [number, number] = rootBone ? [rootBone.x, rootBone.y] : [0, 0];
			/** Where `bone` is on the rig, the root translated by `t`. */
			const placed = (bone: string, t: readonly number[]): [number, number] => {
				const q = posOf(bone);
				return [origin[0] + t[0] + scale * q[0], origin[1] + t[1] + scale * q[1]];
			};
			/** The mean of `marks`' tracked points less their bones' places (null: none seen). */
			const offBy = (marks: FollowMark[], t: readonly number[], inside: boolean) => {
				let x = 0;
				let y = 0;
				let k = 0;
				for (const m of marks) {
					const p = pic.of(m.point, inside)[i];
					if (!p) continue;
					const [rx, ry] = toRig(p);
					const [bx, by] = placed(m.bone, t);
					x += rx - bx;
					y += ry - by;
					k++;
				}
				return k ? ([x / k, y / k] as [number, number]) : null;
			};
			let root: [number, number] | null = null;
			const place = () => {
				if (!fit) return;
				const found = offBy(fit.root.anchors, [0, 0], true);
				root = found ?? lastRoot;
				if (found) rootAt[i] = lastRoot = found;
			};
			// The neck's bend (degrees, in all) that puts the marks' middle on the line from the neck's
			// base toward their tracked middle, both without the head's own turn; null on a frame with no
			// face or a neck edge-on.
			const bendFor = (): number | null => {
				const nk = fit?.neck;
				const base = byName.get(neckChain[0]);
				if (!nk || !root || !base) return null;
				const m = worldOf(base.parent);
				if (!(Math.abs(m[0] * m[4] - m[1] * m[3]) > NECK_FACING)) return null;
				const tracked = nk.marks.map((_, k) => neckTracked(k, i));
				const seen = nk.marks.filter((_, k) => tracked[k]);
				if (!seen.length) return null;
				const T = tracked
					.filter((p): p is [number, number] => !!p)
					.reduce((s, p) => [s[0] + p[0] / seen.length, s[1] + p[1] / seen.length], [0, 0]);
				const B = placed(neckChain[0], root);
				const under = tpl.bones.filter((b) => inNeck(b.name)).map((b) => b.name);
				const kept = new Map(under.map((b) => [b, last.get(b)]));
				// Above the neck the marks are placed at no depth: a turn or a nod of the head slides them
				// across the picture by their depth, which is the head turning, not moving.
				const headSide = new Set(under.filter((b) => !neckSet.has(b)));
				const flatPos = (name: string): V3 => {
					const b = byName.get(name);
					if (!b?.parent || !headSide.has(name)) return posOf(name);
					const p = flatPos(b.parent);
					const o = apply3(worldOf(b.parent), [b.x, b.y, 0]);
					return [p[0] + o[0], p[1] + o[1], p[2] + o[2]];
				};
				const bendNeck = (deg: number) => {
					for (const b of under) world.delete(b);
					for (const b of neckChain) last.set(b, quatOf(rotZ(deg / neckChain.length)));
				};
				const turnedHere = order.filter(
					(e) => e.face && inNeck(e.bone) && !neckSet.has(e.bone) && byName.has(e.bone),
				);
				// The head as the unbent neck carries it, with no turn of its own since the face's neutral.
				bendNeck(0);
				const carried = new Map(
					turnedHere.map((e) => {
						const b = byName.get(e.bone)!;
						const w = mul3(worldOf(b.parent), rotZ(b.rotation ?? 0));
						return [e.bone, mul3(w, ownAtRest.get(e.bone) ?? IDENTITY3)];
					}),
				);
				/** The marks' middle with the neck bent by `deg`, the head turned as the face is or carried. */
				const marksAt = (deg: number, turned: boolean): [number, number] => {
					bendNeck(deg);
					for (const e of turnedHere) {
						const b = byName.get(e.bone)!;
						const w = turned && faceSmooth ? matOf(faceSmooth[i]) : carried.get(e.bone)!;
						last.set(e.bone, localTurn(worldOf(b.parent), b.rotation ?? 0, w));
						world.delete(e.bone);
					}
					return seen
						.map((mk): [number, number] => {
							const q = flatPos(mk.bone);
							return [origin[0] + root![0] + scale * q[0], origin[1] + root![1] + scale * q[1]];
						})
						.reduce((s, p) => [s[0] + p[0] / seen.length, s[1] + p[1] / seen.length], [0, 0]);
				};
				// The marks' miss across the neck, square to its line unbent (rig units): a rig whose head
				// stands higher or lower on its shoulders than the performer's keeps that difference,
				// sideways it lands.
				const top = tpl.bones.find(
					(b) => b.parent === neckChain[neckChain.length - 1] && inChain(seen[0].bone, b.name),
				);
				const unbent = marksAt(0, false);
				const H = top ? placed(top.name, root) : unbent;
				const up = [H[0] - B[0], H[1] - B[1]];
				const l = Math.hypot(up[0], up[1]);
				const across = [-up[1] / l, up[0] / l];
				const solve = (turned: boolean): number => {
					const M0 = marksAt(0, turned);
					const off = (deg: number) => {
						const M = deg ? marksAt(deg, turned) : M0;
						return (T[0] - M[0]) * across[0] + (T[1] - M[1]) * across[1];
					};
					let [d0, f0] = [0, off(0)];
					let d = f0 > 0 ? 1 : -1;
					for (let k = 0; k < NECK_STEPS && Math.abs(f0) > 1e-3; k++) {
						const f1 = off(d);
						if (!Number.isFinite(f1) || Math.abs(f1) < 1e-3 || Math.abs(f1 - f0) < 1e-9) break;
						[d0, f0, d] = [d, f1, d - (f1 * (d - d0)) / (f1 - f0)];
						d = Math.max(-90, Math.min(90, d));
					}
					return Math.abs(off(0)) > 1e-3 ? d : 0;
				};
				// The bend that lands the marks as the turned head carries them, held between none and the
				// bend the head's own place asks (the marks as the unturned head carries them): a head
				// rolled on a rig whose face stands higher above its neck than the performer's would have
				// the neck bent against the roll to land the face, and is not.
				const still = l > 1e-6 ? solve(false) : 0;
				const turned = l > 1e-6 && Number.isFinite(still) ? solve(true) : 0;
				const d1 = Math.min(Math.max(turned, Math.min(0, still)), Math.max(0, still));
				for (const [b, q] of kept) {
					world.delete(b);
					if (q) last.set(b, q);
					else last.delete(b);
				}
				if (!Number.isFinite(d1)) return null;
				if (Math.abs(d1) <= nk.limit) return d1;
				neckClamped++;
				return Math.sign(d1) * nk.limit;
			};
			let bend: number | null = null;
			// Each limb's two bones aimed so its end lands on the tracked end (two-bone IK in 3D).
			const reach = new Map<string, V3>();
			const reachFor = (l: FollowLimb) => {
				const stat = limbStats.get(l.upper)!;
				const end = pic.end(l)[i];
				const lower = byName.get(l.lower);
				const tip = byName.get(l.end);
				if (!end || !root || !lower || !tip) return;
				const s = posOf(l.upper);
				const perMetre = ((ppm[i] ?? typical) * lineUp.k) / scale;
				const [a3, m3, b3] = l.points.map((r) => ref(r)[i]);
				const local = (p: Pic, dz: number): V3 => {
					const [x, y] = toRig(p);
					return [
						(x - origin[0] - root![0]) / scale,
						(y - origin[1] - root![1]) / scale,
						s[2] + dz,
					];
				};
				const target = local(end, a3 && b3 ? (b3[2] - a3[2]) * perMetre : 0);
				const midPic = pic.of({ pose: l.points[1] }, false)[i];
				const mid = midPic ? local(midPic, a3 && m3 ? (m3[2] - a3[2]) * perMetre : 0) : null;
				const pole = posOf(l.pole);
				const poles = [
					mid ? ([mid[0] - s[0], mid[1] - s[1], mid[2] - s[2]] as V3) : null,
					[pole[0] - s[0], pole[1] - s[1], pole[2] - s[2]] as V3,
				];
				const l1 = Math.hypot(...offsetOf(lower));
				const l2 = Math.hypot(...offsetOf(tip));
				const ik = reachInDepth(s, target, mid, l1, l2, poles);
				if (!ik) {
					stat.outOfReach++;
					return;
				}
				stat.reached++;
				reach.set(l.upper, [ik.mid[0] - s[0], ik.mid[1] - s[1], ik.mid[2] - s[2]]);
				reach.set(l.lower, [ik.end[0] - ik.mid[0], ik.end[1] - ik.mid[1], ik.end[2] - ik.mid[2]]);
			};
			let isPlaced = false;
			for (const e of fit ? order : entries) {
				if (fit && !isPlaced && late(e.bone)) {
					place();
					isPlaced = true;
				}
				if (fit && e.bone === neckChain[0]) bend = bendAt[i] = bendFor();
				const limb = fit && limbOf.get(e.bone);
				if (limb) reachFor(limb);
				const b = byName.get(e.bone);
				if (!b) continue;
				const keyed = played?.get(e.bone);
				if (keyed) {
					turns.get(e.bone)![i] = keyed[i];
					last.set(e.bone, keyed[i]);
					world.delete(e.bone);
					worlds.get(e.bone)!.push(worldOf(e.bone));
					continue;
				}
				const parent = worldOf(b.parent);
				const setup = b.rotation ?? 0;
				const base = mul3(parent, rotZ(setup));
				let turn: Quat | null = null;
				if (neckSet.has(e.bone)) {
					if (bend !== null) turn = quatOf(rotZ(bend / neckChain.length));
				} else if (e.face) {
					if (faceTurn[i] && faceSmooth) turn = localTurn(parent, setup, matOf(faceSmooth[i]));
				} else if (e.viewer) {
					const up = apply3(base, [0, 1, 0]);
					const prev = facing.get(e.bone);
					const psi =
						Math.hypot(up[0], up[1]) > 1e-6 ? Math.atan2(up[1], up[0]) - Math.PI / 2 : prev;
					if (psi !== undefined) {
						facing.set(e.bone, psi);
						turn = localTurn(parent, setup, rotZ(psi * DEG));
					}
				} else {
					const rest = restOf(e.bone, e.rest);
					const read = rest && e.pose ? readPoints(e.pose, i) : null;
					const reached = reach.get(e.bone);
					const got = reached ? { along: reached, side: read?.side ?? null } : read;
					if (rest && got) {
						const restSide: V3 = e.acrossRest
							? (unit([e.acrossRest[0], e.acrossRest[1], 0]) ?? cross([0, 0, 1], rest))
							: cross([0, 0, 1], rest);
						const along = got.along ?? apply3(base, rest);
						let side = got.side ?? apply3(base, restSide);
						const a = e.roll === 'viewer' && !got.side ? unit(along) : null;
						if (a) {
							// The view direction made square to the limb is its card's normal; a limb pointing
							// straight at the viewer keeps the roll it had.
							const nz = across([0, 0, 1], a) ?? normals.get(e.bone);
							if (nz) {
								normals.set(e.bone, nz);
								side = cross(nz, a);
							}
						}
						const w = aimFrame({ along: rest, side: restSide }, along, side);
						if (w) turn = localTurn(parent, setup, w);
						if (turn && e.reach !== undefined) {
							const dir = apply3(matOf(turn), rest);
							const off =
								Math.acos(
									Math.max(-1, Math.min(1, dir[0] * rest[0] + dir[1] * rest[1] + dir[2] * rest[2])),
								) * DEG;
							if (off > e.reach) {
								beyond.set(e.bone, (beyond.get(e.bone) ?? 0) + 1);
								turn = null;
							}
						}
					}
				}
				const prev = last.get(e.bone);
				if (turn && prev && qdot(turn, prev) < 0) turn = turn.map((v) => -v) as Quat;
				turns.get(e.bone)![i] = turn;
				if (turn) last.set(e.bone, turn);
				world.delete(e.bone);
				worlds.get(e.bone)!.push(worldOf(e.bone));
			}
			if (fit && !isPlaced) place();
		}
		return { turns, worlds, beyond };
	};
	const first = solvePass(null, null);
	let { turns, worlds, beyond } = first;
	// The first pass bends no neck: there a head's world against its parent's is its own turn.
	for (const e of entries) {
		const b = byName.get(e.bone);
		if (!e.face || !b?.parent || !inNeck(e.bone) || neckSet.has(e.bone)) continue;
		const [own, up] = [first.worlds.get(e.bone), first.worlds.get(b.parent)];
		const rest = meanTurn(
			neutralAt.flatMap((i) =>
				own?.[i] && up?.[i]
					? [quatOf(mul3(transpose3(mul3(up[i], rotZ(b.rotation ?? 0))), own[i]))]
					: [],
			),
		);
		if (rest) ownAtRest.set(e.bone, matOf(rest));
	}
	if (fm) {
		const played = new Map<string, Quat[]>();
		for (const e of entries) {
			const filled = late(e.bone) ? null : held(first.turns.get(e.bone)!);
			if (filled) played.set(e.bone, keyedTurns(times, orientKeys(times, filled)));
		}
		const second = solvePass(fm, played);
		// The limbs as they reached and the neck as it bent, every other bone as first solved (its keys
		// unchanged).
		const pick = <T>(a: Map<string, T>, b: Map<string, T>) => {
			const out = new Map<string, T>();
			for (const e of entries) {
				const v = (late(e.bone) ? b : a).get(e.bone);
				if (v !== undefined) out.set(e.bone, v);
			}
			return out;
		};
		turns = pick(first.turns, second.turns);
		beyond = pick(first.beyond, second.beyond);
		worlds = second.worlds;
	}

	const out: Solve3d = {
		bones: {},
		unseen: [],
		beyond: Object.fromEntries([...beyond].map(([b, k]) => [b, round(k / Math.max(1, n), 3)])),
	};
	const keys2d: Record<string, Keys2d> = {};
	if (map.fingers?.length)
		Object.assign(keys2d, fingerKeys(tpl, map.fingers, worlds, handDepthOf, times));
	if (fm && follow) {
		const rootKeys = pathKeys(times, rootAt);
		if (rootKeys) keys2d[fm.root.bone] = { translate: rootKeys };
		out.follow = {
			frames: n,
			lineUp,
			placed: rootAt.filter((p) => p !== null).length,
			limbs: Object.fromEntries(limbStats),
		};
		if (fm.neck && neckChain.length) {
			// The neck is placed by its bend alone: under the import its translate is held at its setup
			// place (an import made before kept it moved).
			const end = times[n - 1] ?? 0;
			for (const b of neckChain)
				keys2d[b] = {
					translate: [
						{ time: 0, x: 0, y: 0 },
						...(end > 0 ? [{ time: round(end, 4), x: 0, y: 0 }] : []),
					],
				};
			const sizes = bendAt.filter((d) => d !== null).map((d) => Math.abs(d));
			out.follow.neck = {
				bones: neckChain,
				median: round(sizes.length ? median(sizes) : 0, 1),
				max: round(sizes.length ? Math.max(...sizes) : 0, 1),
				clamped: neckClamped,
				limit: fm.neck.limit,
			};
		}
	}
	if (Object.keys(keys2d).length) out.keys2d = keys2d;
	if (trace) {
		out.turns = {};
		out.worlds = Object.fromEntries(worlds);
	}
	for (const e of entries) {
		const filled = held(turns.get(e.bone)!);
		// An image turned square to the viewer under parents that never turned stays at its setup.
		const still = !filled || (e.viewer && filled.every((q) => turnBetween(q, [1, 0, 0, 0]) < 1e-6));
		if (!filled || still) {
			if (!e.viewer && !neckSet.has(e.bone)) out.unseen.push(e.bone);
			continue;
		}
		out.bones[e.bone] = { orient: orientKeys(times, filled) };
		if (out.turns) out.turns[e.bone] = filled;
	}
	return out;
}
