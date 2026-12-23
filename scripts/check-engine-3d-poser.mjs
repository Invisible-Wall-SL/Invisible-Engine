// Invisible Poser's dummy as data (`packages/engine-3d/src/pure/poser.ts`,
// `docs/design/invisible-poser.md`): the skeleton stands on the floor, a pose normalises to one
// spelling, the mirror swaps sides, the joints land where the rotations say, a starter pose stands
// on the floor, and a stored library is refused when it cannot be one. No three.js and no DOM:
// what the launcher's server validates and the stage draws.
//
// Run: pnpm check:engine-3d-poser

import {
	POSE_ANKLE_HEIGHT,
	POSE_BODY_PRESETS,
	POSE_JOINTS,
	POSE_LIBRARY_MAX,
	POSE_PRESETS,
	POSE_SKELETON,
	POSE_VIEW_PRESETS,
	emptyPoseLibrary,
	floorLift,
	jointPositions,
	mirrorJoint,
	mirrorPose,
	normalizeBody,
	normalizePicture,
	normalizePose,
	normalizePoseLibrary,
	normalizeView,
	poseIdFor,
	restPose,
	standOnFloor,
	standardBody,
	wrapAngle,
} from '../packages/engine-3d/src/pure/poser.ts';

let passed = 0;
const failures = [];
const check = (name, ok, detail = '') => {
	if (ok) passed += 1;
	else failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const throws = (run) => {
	try {
		run();
		return false;
	} catch {
		return true;
	}
};

// --- The skeleton.
const body = standardBody();
const rest = jointPositions(restPose(), body);
check(
	'every joint has a parent that comes before it',
	POSE_JOINTS.every((joint, i) => {
		const { parent } = POSE_SKELETON[joint];
		return parent === null ? i === 0 : POSE_JOINTS.indexOf(parent) < i;
	}),
);
check(
	'the rest pose stands on the floor',
	near(rest.footL[1], POSE_ANKLE_HEIGHT) && near(rest.footR[1], POSE_ANKLE_HEIGHT),
);
check(
	'the rest pose is a T-pose',
	near(rest.handL[1], rest.upperArmL[1]) &&
		rest.handL[0] > 0.7 &&
		near(rest.handL[0], -rest.handR[0]),
);
check('the left side is +x', rest.footL[0] > 0 && rest.footR[0] < 0);
check(
	'a side joint mirrors to the other side',
	mirrorJoint('forearmL') === 'forearmR' && mirrorJoint('footR') === 'footL',
);
check('a centre joint mirrors to itself', mirrorJoint('chest') === 'chest');

// --- One spelling per pose.
check(
	'angles fold into -180…180',
	wrapAngle(190) === -170 && wrapAngle(-180) === 180 && wrapAngle(360) === 0,
);
const loose = normalizePose({
	joints: { upperArmL: [0, 0, 370.04], spine: [0, 0, 0], tail: [1, 2, 3], head: ['x', null, 12] },
	root: [9, 'a', -0.12345],
	hands: { l: 'fist', r: 'claw' },
});
check(
	'a pose drops what it does not know and rounds the rest',
	same(loose, {
		joints: { head: [0, 0, 12], upperArmL: [0, 0, 10] },
		root: [2, 0, -0.123],
		hands: { l: 'fist', r: 'open' },
	}),
	JSON.stringify(loose),
);
check('normalising twice changes nothing', same(normalizePose(loose), loose));
check('nothing normalises to the rest pose', same(normalizePose(undefined), restPose()));

// --- Kinematics, against hand-worked cases.
const armDown = jointPositions(normalizePose({ joints: { upperArmL: [0, 0, -90] } }), body);
check(
	'z = -90 on the left upper arm hangs it down',
	near(armDown.handL[0], armDown.upperArmL[0]) &&
		near(armDown.handL[1], armDown.upperArmL[1] - 0.53),
);
const elbow = jointPositions(normalizePose({ joints: { forearmL: [0, -90, 0] } }), body);
check(
	'y = -90 on the left forearm points it forward',
	near(elbow.handL[2], 0.25) && near(elbow.handL[0], elbow.forearmL[0]),
);
const kick = jointPositions(normalizePose({ joints: { upperLegL: [-90, 0, 0] } }), body);
check(
	'x = -90 on the left thigh points it forward',
	near(kick.footL[2], 0.84) && near(kick.footL[1], kick.upperLegL[1]),
);
const knee = jointPositions(normalizePose({ joints: { lowerLegL: [90, 0, 0] } }), body);
check(
	'x = +90 on the left shin folds it back',
	near(knee.footL[2], -0.42) && near(knee.footL[1], knee.lowerLegL[1]),
);
const turned = jointPositions(normalizePose({ joints: { hips: [0, 90, 0] } }), body);
check(
	'a hips turn carries the whole body',
	near(turned.handL[2], -rest.handL[0]) && near(turned.handL[0], 0),
);

// --- The mirror.
const oneSided = normalizePose({
	joints: { upperArmL: [10, 20, -60], hips: [5, 15, 3] },
	root: [0.2, 0.1, 0],
	hands: { l: 'fist', r: 'open' },
});
const mirrored = mirrorPose(oneSided);
check(
	'the mirror swaps the sides and turns y and z over',
	same(mirrored.joints.upperArmR, [10, -20, 60]) &&
		same(mirrored.joints.hips, [5, -15, -3]) &&
		mirrored.joints.upperArmL === undefined,
);
check(
	'the mirror swaps the hands and the sideways move',
	mirrored.hands.r === 'fist' && mirrored.root[0] === -0.2,
);
check('mirroring twice is the pose', same(mirrorPose(mirrored), oneSided));
const a = jointPositions(oneSided, body);
const b = jointPositions(mirrored, body);
check(
	'a mirrored pose is the mirror image',
	POSE_JOINTS.every((joint) => {
		const other = mirrorJoint(joint);
		return (
			near(a[joint][0], -b[other][0], 1e-3) &&
			near(a[joint][1], b[other][1], 1e-3) &&
			near(a[joint][2], b[other][2], 1e-3)
		);
	}),
);

// --- Starter poses and bodies.
check(
	'starter pose ids are unique',
	new Set(POSE_PRESETS.map((p) => p.id)).size === POSE_PRESETS.length,
);
for (const preset of POSE_PRESETS) {
	check(`${preset.id}: already normalised`, same(normalizePose(preset.pose), preset.pose));
	for (const shape of POSE_BODY_PRESETS) {
		const stood = standOnFloor(preset.pose, shape.body);
		check(
			`${preset.id} on a ${shape.id} body stands on the floor`,
			floorLift(stood, shape.body) === 0,
		);
		const at = jointPositions(stood, shape.body);
		check(
			`${preset.id} on a ${shape.id} body is finite`,
			POSE_JOINTS.every((joint) => at[joint].every(Number.isFinite)),
		);
	}
}
for (const shape of POSE_BODY_PRESETS) {
	check(`${shape.id} body is within its ranges`, same(normalizeBody(shape.body), shape.body));
	const at = jointPositions(restPose(), shape.body);
	check(`${shape.id} body stands on the floor at rest`, near(at.footL[1], POSE_ANKLE_HEIGHT));
}
check(
	'a body clamps to its ranges',
	normalizeBody({ head: 99, legs: -1 }).head === 2.6 && normalizeBody({ legs: -1 }).legs === 0.4,
);

// --- Views and pictures.
check(
	'view preset ids are unique',
	new Set(POSE_VIEW_PRESETS.map((v) => v.id)).size === POSE_VIEW_PRESETS.length,
);
check(
	'every view preset is already normalised',
	POSE_VIEW_PRESETS.every((v) => same(normalizeView(v.view), v.view)),
);
check(
	'a view clamps pitch and zoom',
	normalizeView({ pitch: 120, zoom: 0 }).pitch === 89 && normalizeView({ zoom: 0 }).zoom === 0.3,
);
const picture = normalizePicture({ width: 1001, height: 99999, background: 'pink', style: 'flat' });
check(
	'a picture snaps to 8 px, clamps, and falls back to white',
	same(picture, { width: 1000, height: 2048, background: 'white', style: 'flat' }),
);

// --- The library.
check(
	'the empty library is a library',
	same(normalizePoseLibrary(emptyPoseLibrary()), emptyPoseLibrary()),
);
const library = normalizePoseLibrary({
	version: 7,
	extra: true,
	poses: [
		{
			id: 'run',
			name: '  Run cycle  ',
			pose: { joints: { hips: [12, 0, 0] } },
			view: { yaw: -90 },
		},
	],
});
check(
	'a library keeps what it knows',
	library.version === 1 &&
		!('extra' in library) &&
		library.poses[0].name === 'Run cycle' &&
		library.poses[0].view.yaw === -90,
);
check(
	'a repeated id is refused',
	throws(() => normalizePoseLibrary({ poses: [{ id: 'a' }, { id: 'a' }] })),
);
check(
	'a bad id is refused',
	throws(() => normalizePoseLibrary({ poses: [{ id: '../x' }] })),
);
check(
	'too many poses are refused',
	throws(() =>
		normalizePoseLibrary({
			poses: Array.from({ length: POSE_LIBRARY_MAX + 1 }, (_, i) => ({ id: `p${i}` })),
		}),
	),
);
check(
	'a non-object is refused',
	throws(() => normalizePoseLibrary([])),
);
check('an id comes from the name', poseIdFor('Sword Swing!', new Set()) === 'sword-swing');
check('a taken id gets a number', poseIdFor('Run', new Set(['run', 'run-2'])) === 'run-3');
check('an empty name still gets an id', poseIdFor('  ', new Set()) === 'pose');

if (failures.length) {
	console.error(`check:engine-3d-poser — ${failures.length} failed:\n  ${failures.join('\n  ')}`);
	process.exit(1);
}
console.log(`check:engine-3d-poser — ${passed} checks passed`);
