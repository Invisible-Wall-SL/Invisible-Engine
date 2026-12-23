/**
 * Invisible Poser's mannequin as data (`docs/design/invisible-poser.md`): the joints, a pose, the
 * body's proportions, the camera view and the picture settings. No three.js and no DOM, so the
 * launcher's server validates a stored pose with the same code the page poses with, and Node pins
 * it (`pnpm check:engine-3d-poser`).
 *
 * The dummy stands on y = 0, y up, facing +z; its left side is +x. The rest pose is a T-pose: arms
 * along ±x, legs along −y. A joint's rotation is Euler XYZ in degrees, in its parent's frame.
 */

export type PoseVec3 = [number, number, number];

export const POSE_JOINTS = [
	'hips',
	'spine',
	'chest',
	'neck',
	'head',
	'shoulderL',
	'upperArmL',
	'forearmL',
	'handL',
	'shoulderR',
	'upperArmR',
	'forearmR',
	'handR',
	'upperLegL',
	'lowerLegL',
	'footL',
	'upperLegR',
	'lowerLegR',
	'footR',
] as const;
export type PoseJoint = (typeof POSE_JOINTS)[number];

export interface PoseJointDef {
	parent: PoseJoint | null;
	/** Rest offset from the parent joint, in metres at body height 1. */
	offset: PoseVec3;
	label: string;
}

const ARM: Record<'shoulder' | 'upperArm' | 'forearm' | 'hand', PoseVec3> = {
	shoulder: [0.05, 0.2, 0],
	upperArm: [0.13, 0, 0],
	forearm: [0.28, 0, 0],
	hand: [0.25, 0, 0],
};
const LEG: Record<'upperLeg' | 'lowerLeg' | 'foot', PoseVec3> = {
	upperLeg: [0.1, -0.04, 0],
	lowerLeg: [0, -0.42, 0],
	foot: [0, -0.42, 0],
};
const mirrorX = (v: PoseVec3): PoseVec3 => [-v[0], v[1], v[2]];

/** The ankle's height over the floor: the foot's own thickness. */
export const POSE_ANKLE_HEIGHT = 0.08;
/** The hips' rest height, so the rest pose stands on y = 0. */
export const POSE_HIPS_HEIGHT = POSE_ANKLE_HEIGHT - LEG.foot[1] - LEG.lowerLeg[1] - LEG.upperLeg[1];

export const POSE_SKELETON: Record<PoseJoint, PoseJointDef> = {
	hips: { parent: null, offset: [0, POSE_HIPS_HEIGHT, 0], label: 'Hips' },
	spine: { parent: 'hips', offset: [0, 0.1, 0], label: 'Spine' },
	chest: { parent: 'spine', offset: [0, 0.16, 0], label: 'Chest' },
	neck: { parent: 'chest', offset: [0, 0.25, 0], label: 'Neck' },
	head: { parent: 'neck', offset: [0, 0.09, 0], label: 'Head' },
	shoulderL: { parent: 'chest', offset: ARM.shoulder, label: 'Left shoulder' },
	upperArmL: { parent: 'shoulderL', offset: ARM.upperArm, label: 'Left upper arm' },
	forearmL: { parent: 'upperArmL', offset: ARM.forearm, label: 'Left forearm' },
	handL: { parent: 'forearmL', offset: ARM.hand, label: 'Left hand' },
	shoulderR: { parent: 'chest', offset: mirrorX(ARM.shoulder), label: 'Right shoulder' },
	upperArmR: { parent: 'shoulderR', offset: mirrorX(ARM.upperArm), label: 'Right upper arm' },
	forearmR: { parent: 'upperArmR', offset: mirrorX(ARM.forearm), label: 'Right forearm' },
	handR: { parent: 'forearmR', offset: mirrorX(ARM.hand), label: 'Right hand' },
	upperLegL: { parent: 'hips', offset: LEG.upperLeg, label: 'Left thigh' },
	lowerLegL: { parent: 'upperLegL', offset: LEG.lowerLeg, label: 'Left shin' },
	footL: { parent: 'lowerLegL', offset: LEG.foot, label: 'Left foot' },
	upperLegR: { parent: 'hips', offset: mirrorX(LEG.upperLeg), label: 'Right thigh' },
	lowerLegR: { parent: 'upperLegR', offset: LEG.lowerLeg, label: 'Right shin' },
	footR: { parent: 'lowerLegR', offset: LEG.foot, label: 'Right foot' },
};

export const isPoseJoint = (value: unknown): value is PoseJoint =>
	typeof value === 'string' && (POSE_JOINTS as readonly string[]).includes(value);

/** The joint on the other side of the body, or the joint itself on the centre line. */
export function mirrorJoint(joint: PoseJoint): PoseJoint {
	const other = joint.endsWith('L')
		? `${joint.slice(0, -1)}R`
		: joint.endsWith('R')
			? `${joint.slice(0, -1)}L`
			: joint;
	return isPoseJoint(other) ? other : joint;
}

export const POSE_HANDS = ['open', 'fist'] as const;
export type PoseHand = (typeof POSE_HANDS)[number];

/** One pose: the rotations that differ from the rest pose, the hips' move and the two hands. */
export interface Pose {
	/** Euler XYZ degrees per joint. A joint left out is at rest. */
	joints: Partial<Record<PoseJoint, PoseVec3>>;
	/** The hips' move from their rest place, in metres at body height 1. */
	root: PoseVec3;
	hands: { l: PoseHand; r: PoseHand };
}

export const POSE_ANGLE_MAX = 180;
export const POSE_ROOT_MAX = 2;

export const restPose = (): Pose => ({
	joints: {},
	root: [0, 0, 0],
	hands: { l: 'open', r: 'open' },
});

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const finite = (value: unknown, fallback: number) =>
	typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const round = (value: number, digits: number) => {
	const scale = 10 ** digits;
	const rounded = Math.round(value * scale) / scale;
	return rounded === 0 ? 0 : rounded;
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/** An angle folded into −180…180, to a tenth of a degree. */
export function wrapAngle(degrees: number): number {
	const wrapped = ((((degrees + 180) % 360) + 360) % 360) - 180;
	return round(wrapped === -180 ? 180 : wrapped, 1);
}

function vec3(value: unknown, each: (n: number) => number): PoseVec3 {
	const list = Array.isArray(value) ? value : [];
	return [each(finite(list[0], 0)), each(finite(list[1], 0)), each(finite(list[2], 0))];
}

const hand = (value: unknown): PoseHand => (value === 'fist' ? 'fist' : 'open');

/**
 * A pose from anything stored or typed: unknown joints dropped, angles folded and rounded, a joint
 * at rest left out, so two equal poses are equal as JSON.
 */
export function normalizePose(value: unknown): Pose {
	const source = isRecord(value) ? value : {};
	const stored = isRecord(source.joints) ? source.joints : {};
	const joints: Partial<Record<PoseJoint, PoseVec3>> = {};
	for (const joint of POSE_JOINTS) {
		if (!Object.hasOwn(stored, joint)) continue;
		const angles = vec3(stored[joint], wrapAngle);
		if (angles.some((a) => a !== 0)) joints[joint] = angles;
	}
	const hands = isRecord(source.hands) ? source.hands : {};
	return {
		joints,
		root: vec3(source.root, (n) => round(clamp(n, -POSE_ROOT_MAX, POSE_ROOT_MAX), 3)),
		hands: { l: hand(hands.l), r: hand(hands.r) },
	};
}

/** The pose seen in a mirror: sides swapped, and each rotation's y and z turned over. */
export function mirrorPose(pose: Pose): Pose {
	const joints: Partial<Record<PoseJoint, PoseVec3>> = {};
	for (const joint of POSE_JOINTS) {
		const angles = pose.joints[joint];
		if (angles) joints[mirrorJoint(joint)] = [angles[0], -angles[1], -angles[2]];
	}
	return normalizePose({
		joints,
		root: [-pose.root[0], pose.root[1], pose.root[2]],
		hands: { l: pose.hands.r, r: pose.hands.l },
	});
}

/** The body's proportions. Every value is a scale: 1 is the standard dummy. */
export interface PoseBody {
	/** Leg length. */
	legs: number;
	/** Arm length. */
	arms: number;
	/** Torso length. */
	torso: number;
	/** Limb and torso thickness. */
	build: number;
	/** Shoulder and hip width. */
	width: number;
	/** Head size: a cartoon character's is often well over 1. */
	head: number;
}

export const POSE_BODY_KEYS = ['legs', 'arms', 'torso', 'build', 'width', 'head'] as const;
export const POSE_BODY_RANGE: Record<keyof PoseBody, { min: number; max: number; label: string }> =
	{
		legs: { min: 0.4, max: 1.4, label: 'Legs' },
		arms: { min: 0.4, max: 1.4, label: 'Arms' },
		torso: { min: 0.6, max: 1.4, label: 'Torso' },
		build: { min: 0.6, max: 2.2, label: 'Build' },
		width: { min: 0.6, max: 1.8, label: 'Width' },
		head: { min: 0.7, max: 2.6, label: 'Head' },
	};

export const standardBody = (): PoseBody => ({
	legs: 1,
	arms: 1,
	torso: 1,
	build: 1,
	width: 1,
	head: 1,
});

export function normalizeBody(value: unknown): PoseBody {
	const source = isRecord(value) ? value : {};
	const body = standardBody();
	for (const key of POSE_BODY_KEYS) {
		const { min, max } = POSE_BODY_RANGE[key];
		body[key] = round(clamp(finite(source[key], 1), min, max), 2);
	}
	return body;
}

/** The body's own presets: starting proportions for a character type. */
export const POSE_BODY_PRESETS: readonly { id: string; label: string; body: PoseBody }[] = [
	{ id: 'standard', label: 'Standard', body: standardBody() },
	{
		id: 'cartoon',
		label: 'Cartoon',
		body: { legs: 0.75, arms: 0.85, torso: 0.9, build: 1.25, width: 1.1, head: 1.7 },
	},
	{
		id: 'chibi',
		label: 'Chibi',
		body: { legs: 0.5, arms: 0.6, torso: 0.7, build: 1.5, width: 1.1, head: 2.4 },
	},
	{
		id: 'heroic',
		label: 'Heroic',
		body: { legs: 1.1, arms: 1.05, torso: 1.05, build: 1.35, width: 1.4, head: 0.9 },
	},
	{
		id: 'heavy',
		label: 'Heavy',
		body: { legs: 0.85, arms: 0.95, torso: 1.05, build: 2, width: 1.5, head: 1.1 },
	},
];

/** A joint's rest offset for a body, in metres. */
export function jointOffset(joint: PoseJoint, body: PoseBody): PoseVec3 {
	const [x, y, z] = POSE_SKELETON[joint].offset;
	switch (joint) {
		case 'hips':
			return [
				0,
				POSE_ANKLE_HEIGHT - LEG.upperLeg[1] - (LEG.lowerLeg[1] + LEG.foot[1]) * body.legs,
				0,
			];
		case 'spine':
		case 'chest':
		case 'neck':
			return [x, y * body.torso, z];
		case 'head':
			return [x, y, z];
		case 'shoulderL':
		case 'shoulderR':
			return [x * body.width, y * body.torso, z];
		case 'upperArmL':
		case 'upperArmR':
			return [x * body.width, y, z];
		case 'forearmL':
		case 'forearmR':
		case 'handL':
		case 'handR':
			return [x * body.arms, y, z];
		case 'upperLegL':
		case 'upperLegR':
			return [x * body.width, y, z];
		default:
			return [x, y * body.legs, z];
	}
}

/** Where the camera looks from. The dummy faces yaw 0; a positive yaw walks the camera to its left. */
export interface PoseView {
	/** Degrees around the dummy. */
	yaw: number;
	/** Degrees above the horizon. */
	pitch: number;
	/** 1 fits the standing dummy in the picture; above 1 moves closer. */
	zoom: number;
	/** No perspective: what a 2D side view or an isometric game draws. */
	ortho: boolean;
	/** The point looked at, as a move from the dummy's middle, in metres. */
	pan: [number, number];
}

export const POSE_PITCH_MAX = 89;
export const POSE_ZOOM_RANGE = { min: 0.3, max: 6 };

export const frontView = (): PoseView => ({ yaw: 0, pitch: 0, zoom: 1, ortho: false, pan: [0, 0] });

export function normalizeView(value: unknown): PoseView {
	const source = isRecord(value) ? value : {};
	const pan = Array.isArray(source.pan) ? source.pan : [];
	return {
		yaw: wrapAngle(finite(source.yaw, 0)),
		pitch: round(clamp(finite(source.pitch, 0), -POSE_PITCH_MAX, POSE_PITCH_MAX), 1),
		zoom: round(clamp(finite(source.zoom, 1), POSE_ZOOM_RANGE.min, POSE_ZOOM_RANGE.max), 2),
		ortho: source.ortho === true,
		pan: [round(clamp(finite(pan[0], 0), -3, 3), 3), round(clamp(finite(pan[1], 0), -3, 3), 3)],
	};
}

/** The isometric pitch a 2:1 tile game draws at. */
export const POSE_ISO_PITCH = 30;

/**
 * Camera presets. The first four are the turnaround; the `iso` ones are the facings a game draws
 * (`docs/design/character-facings-network.md`): the character faces that compass point, seen from
 * the south at the isometric pitch.
 */
export const POSE_VIEW_PRESETS: readonly { id: string; label: string; view: PoseView }[] = [
	{ id: 'front', label: 'Front', view: frontView() },
	{ id: 'threeQuarter', label: '3/4', view: { ...frontView(), yaw: -35 } },
	{ id: 'side', label: 'Side', view: { ...frontView(), yaw: -90, ortho: true } },
	{ id: 'back', label: 'Back', view: { ...frontView(), yaw: 180 } },
	...(
		[
			['s', 0],
			['se', -45],
			['e', -90],
			['ne', -135],
			['n', 180],
		] as const
	).map(([facing, yaw]) => ({
		id: `iso-${facing}`,
		label: `Iso ${facing.toUpperCase()}`,
		view: { ...frontView(), yaw, pitch: POSE_ISO_PITCH, ortho: true },
	})),
];

export const POSE_BACKGROUNDS = ['green', 'white', 'grey', 'black', 'transparent'] as const;
export type PoseBackground = (typeof POSE_BACKGROUNDS)[number];
export const POSE_STYLES = ['shaded', 'sides', 'flat'] as const;
export type PoseStyle = (typeof POSE_STYLES)[number];

/** The picture a pose is saved as. */
export interface PosePicture {
	width: number;
	height: number;
	background: PoseBackground;
	/**
	 * `shaded`: a grey dummy. `sides`: its left limbs warm and its right limbs cool, so a model can
	 * tell a crossed arm's side. `flat`: the sides' colours with no shading.
	 */
	style: PoseStyle;
}

export const POSE_PICTURE_SIZE = { min: 256, max: 2048 };
export const POSE_PICTURE_SIZES: readonly { label: string; width: number; height: number }[] = [
	{ label: 'Square 1024', width: 1024, height: 1024 },
	{ label: 'Portrait 1024 × 1536', width: 1024, height: 1536 },
	{ label: 'Landscape 1536 × 1024', width: 1536, height: 1024 },
	{ label: 'Square 640', width: 640, height: 640 },
];

export const standardPicture = (): PosePicture => ({
	width: 1024,
	height: 1024,
	background: 'white',
	style: 'sides',
});

export function normalizePicture(value: unknown): PosePicture {
	const source = isRecord(value) ? value : {};
	const side = (v: unknown) =>
		Math.round(clamp(finite(v, 1024), POSE_PICTURE_SIZE.min, POSE_PICTURE_SIZE.max) / 8) * 8;
	const background = (POSE_BACKGROUNDS as readonly unknown[]).includes(source.background)
		? (source.background as PoseBackground)
		: 'white';
	const style = (POSE_STYLES as readonly unknown[]).includes(source.style)
		? (source.style as PoseStyle)
		: 'sides';
	return { width: side(source.width), height: side(source.height), background, style };
}

/** A pose kept in a project's library, with the view it was framed in. */
export interface SavedPose {
	id: string;
	name: string;
	pose: Pose;
	view: PoseView;
}

/** A project's poses (`<client>/<project>/poser/poses.json`). */
export interface PoseLibraryDoc {
	version: 1;
	body: PoseBody;
	picture: PosePicture;
	poses: SavedPose[];
	updatedAt?: string;
}

export const POSE_LIBRARY_MAX = 200;
export const POSE_NAME_MAX = 60;
const POSE_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/;

/** A saved pose's id: one safe file-name segment, which its picture is named by. */
export const isPoseId = (v: unknown): v is string => typeof v === 'string' && POSE_ID.test(v);

export const emptyPoseLibrary = (): PoseLibraryDoc => ({
	version: 1,
	body: standardBody(),
	picture: standardPicture(),
	poses: [],
});

/** A pose id from its name: lower case, dashes, and a number when the id is taken. */
export function poseIdFor(name: string, taken: ReadonlySet<string>): string {
	const base =
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 32) || 'pose';
	if (!taken.has(base)) return base;
	for (let n = 2; ; n++) {
		const id = `${base}-${n}`;
		if (!taken.has(id)) return id;
	}
}

/**
 * A library from anything stored. Throws on what cannot be a library at all (not an object, too
 * many poses, a bad or repeated id), so a save answers 400 instead of storing half of it.
 */
export function normalizePoseLibrary(value: unknown): PoseLibraryDoc {
	if (!isRecord(value)) throw new Error('A pose library is an object.');
	const list = value.poses === undefined ? [] : value.poses;
	if (!Array.isArray(list)) throw new Error('poses is a list.');
	if (list.length > POSE_LIBRARY_MAX) {
		throw new Error(`A project keeps at most ${POSE_LIBRARY_MAX} poses.`);
	}
	const seen = new Set<string>();
	const poses = list.map((entry: unknown): SavedPose => {
		if (!isRecord(entry)) throw new Error('A saved pose is an object.');
		const id = entry.id;
		if (!isPoseId(id)) throw new Error('A saved pose has a bad id.');
		if (seen.has(id)) throw new Error(`Two saved poses share the id "${id}".`);
		seen.add(id);
		const name = typeof entry.name === 'string' ? entry.name.trim().slice(0, POSE_NAME_MAX) : '';
		return {
			id,
			name: name || id,
			pose: normalizePose(entry.pose),
			view: normalizeView(entry.view),
		};
	});
	return {
		version: 1,
		body: normalizeBody(value.body),
		picture: normalizePicture(value.picture),
		poses,
	};
}

type Mat3 = [number, number, number, number, number, number, number, number, number];

const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** The rotation matrix of Euler XYZ degrees (three.js's `XYZ` order), row-major. */
function eulerMatrix([x, y, z]: PoseVec3): Mat3 {
	const rad = Math.PI / 180;
	const [a, b] = [Math.cos(x * rad), Math.sin(x * rad)];
	const [c, d] = [Math.cos(y * rad), Math.sin(y * rad)];
	const [e, f] = [Math.cos(z * rad), Math.sin(z * rad)];
	return [
		c * e,
		-c * f,
		d,
		a * f + b * e * d,
		a * e - b * f * d,
		-b * c,
		b * f - a * e * d,
		b * e + a * f * d,
		a * c,
	];
}

const multiply = (m: Mat3, n: Mat3): Mat3 => [
	m[0] * n[0] + m[1] * n[3] + m[2] * n[6],
	m[0] * n[1] + m[1] * n[4] + m[2] * n[7],
	m[0] * n[2] + m[1] * n[5] + m[2] * n[8],
	m[3] * n[0] + m[4] * n[3] + m[5] * n[6],
	m[3] * n[1] + m[4] * n[4] + m[5] * n[7],
	m[3] * n[2] + m[4] * n[5] + m[5] * n[8],
	m[6] * n[0] + m[7] * n[3] + m[8] * n[6],
	m[6] * n[1] + m[7] * n[4] + m[8] * n[7],
	m[6] * n[2] + m[7] * n[5] + m[8] * n[8],
];

const apply = (m: Mat3, v: PoseVec3): PoseVec3 => [
	m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
	m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
	m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];

/**
 * Where every joint is, in metres: the pose worked through the skeleton. The page frames the
 * picture and stands the dummy on the floor with it; the stage's own scene graph must agree
 * (`check:engine-3d-poser` pins the numbers, the page test compares the two).
 */
export function jointPositions(pose: Pose, body: PoseBody): Record<PoseJoint, PoseVec3> {
	const world = {} as Record<PoseJoint, { at: PoseVec3; turn: Mat3 }>;
	for (const joint of POSE_JOINTS) {
		const { parent } = POSE_SKELETON[joint];
		const offset = jointOffset(joint, body);
		const local = eulerMatrix(pose.joints[joint] ?? [0, 0, 0]);
		if (!parent) {
			world[joint] = {
				at: [offset[0] + pose.root[0], offset[1] + pose.root[1], offset[2] + pose.root[2]],
				turn: multiply(IDENTITY, local),
			};
			continue;
		}
		const base = world[parent];
		const moved = apply(base.turn, offset);
		world[joint] = {
			at: [base.at[0] + moved[0], base.at[1] + moved[1], base.at[2] + moved[2]],
			turn: multiply(base.turn, local),
		};
	}
	const positions = {} as Record<PoseJoint, PoseVec3>;
	for (const joint of POSE_JOINTS) positions[joint] = world[joint].at;
	return positions;
}

/** How far to lift the pose so its lowest foot stands on the floor (negative lowers a jump). */
export function floorLift(pose: Pose, body: PoseBody): number {
	const at = jointPositions(pose, body);
	return round(POSE_ANKLE_HEIGHT - Math.min(at.footL[1], at.footR[1]), 3);
}

/** The pose moved up or down so its lowest foot stands on the floor. */
export function standOnFloor(pose: Pose, body: PoseBody): Pose {
	const lift = floorLift(pose, body);
	return normalizePose({ ...pose, root: [pose.root[0], pose.root[1] + lift, pose.root[2]] });
}

const arm = (side: 'L' | 'R', upper: PoseVec3, fore: PoseVec3 = [0, 0, 0]) => {
	const sign = side === 'L' ? 1 : -1;
	const flip = (v: PoseVec3): PoseVec3 => [v[0], v[1] * sign, v[2] * sign];
	return { [`upperArm${side}`]: flip(upper), [`forearm${side}`]: flip(fore) };
};
const leg = (side: 'L' | 'R', upper: number, lower = 0, foot = 0, spread = 0) => {
	const sign = side === 'L' ? 1 : -1;
	return {
		[`upperLeg${side}`]: [upper, 0, spread * sign],
		[`lowerLeg${side}`]: [lower, 0, 0],
		[`foot${side}`]: [foot, 0, 0],
	};
};

/**
 * The starter poses. Arms are written for the left side (`arm` mirrors them): an upper arm's z
 * lowers it (−) from the T-pose, its y swings it forward (−); a forearm's y bends the elbow
 * forward (−). A leg's x swings it forward (−); a shin's x bends the knee (+).
 */
export const POSE_PRESETS: readonly {
	id: string;
	label: string;
	pose: Pose;
	/** In the air: loading it does not stand it on the floor. */
	air?: true;
}[] = [
	{ id: 't-pose', label: 'T-pose', pose: {} },
	{
		id: 'a-pose',
		label: 'A-pose',
		pose: { joints: { ...arm('L', [0, 0, -50]), ...arm('R', [0, 0, -50]) } },
	},
	{
		id: 'idle',
		label: 'Idle',
		pose: {
			joints: {
				...arm('L', [0, -8, -74], [0, -18, 0]),
				...arm('R', [0, -8, -74], [0, -18, 0]),
				...leg('L', -4, 8, -4, 5),
				...leg('R', -4, 8, -4, 5),
				spine: [3, 0, 0],
			},
			root: [0, -0.01, 0],
		},
	},
	{
		id: 'walk',
		label: 'Walk',
		pose: {
			joints: {
				...arm('L', [0, 22, -76], [0, -15, 0]),
				...arm('R', [0, -28, -76], [0, -25, 0]),
				...leg('L', -26, 6, 14),
				...leg('R', 18, 22, 0),
				spine: [4, 0, 0],
				chest: [0, -6, 0],
			},
		},
	},
	{
		id: 'run',
		label: 'Run',
		pose: {
			joints: {
				hips: [12, 0, 0],
				spine: [6, 0, 0],
				chest: [0, -12, 0],
				head: [-12, 0, 0],
				...arm('L', [0, 45, -78], [0, -85, 0]),
				...arm('R', [0, -55, -78], [0, -95, 0]),
				...leg('L', -62, 58, 4),
				...leg('R', 22, 82, 22),
			},
			hands: { l: 'fist', r: 'fist' },
		},
	},
	{
		id: 'jump',
		label: 'Jump',
		pose: {
			joints: {
				spine: [-6, 0, 0],
				head: [-10, 0, 0],
				...arm('L', [0, -20, 48], [0, -20, 0]),
				...arm('R', [0, -20, 48], [0, -20, 0]),
				...leg('L', -55, 95, 30),
				...leg('R', -10, 70, 40),
			},
			root: [0, 0.22, 0],
		},
		air: true as const,
	},
	{
		id: 'punch',
		label: 'Punch',
		pose: {
			joints: {
				hips: [0, 28, 0],
				spine: [6, 10, 0],
				chest: [0, 14, 0],
				head: [0, -40, 0],
				...arm('L', [0, 30, -62], [0, -120, 0]),
				...arm('R', [0, -84, -4], [0, -6, 0]),
				...leg('L', -30, 28, 6, 8),
				...leg('R', 24, 26, 10, 8),
			},
			hands: { l: 'fist', r: 'fist' },
		},
	},
	{
		id: 'sword-ready',
		label: 'Sword ready',
		pose: {
			joints: {
				hips: [0, -30, 0],
				spine: [4, -10, 0],
				head: [0, 34, 0],
				...arm('L', [0, -40, -58], [0, -70, 0]),
				...arm('R', [-30, -40, 30], [0, -100, 0]),
				...leg('L', -34, 34, 4, 10),
				...leg('R', 20, 30, 12, 10),
			},
			hands: { l: 'fist', r: 'fist' },
		},
	},
	{
		id: 'hit',
		label: 'Hit',
		pose: {
			joints: {
				hips: [-10, 0, 0],
				spine: [-12, 0, 0],
				chest: [-10, 8, 0],
				head: [14, 10, 0],
				...arm('L', [0, -30, -40], [0, -50, 0]),
				...arm('R', [0, 10, -30], [0, -40, 0]),
				...leg('L', 10, 24, 0, 6),
				...leg('R', -20, 16, 10, 6),
			},
		},
	},
	{
		id: 'victory',
		label: 'Victory',
		pose: {
			joints: {
				spine: [-5, 0, 0],
				head: [-12, 0, 0],
				...arm('L', [0, 0, 58], [0, -20, 0]),
				...arm('R', [0, 0, 58], [0, -20, 0]),
				...leg('L', 0, 0, 0, 9),
				...leg('R', 0, 0, 0, 9),
			},
			hands: { l: 'fist', r: 'fist' },
		},
	},
].map((preset) => ({ ...preset, pose: normalizePose(preset.pose) }));
