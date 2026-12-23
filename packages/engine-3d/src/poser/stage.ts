/**
 * Invisible Poser's stage (`docs/design/invisible-poser.md`): the dummy of `../pure/poser` drawn by
 * three.js, posed by clicking a joint and turning it, and saved as a picture.
 *
 * The pose, the body, the view and the picture settings are the page's data; the stage draws what
 * it is given and reports what the pointer changed. It draws on demand, not every frame.
 */
import {
	AmbientLight,
	BoxGeometry,
	CapsuleGeometry,
	Color,
	ConeGeometry,
	DirectionalLight,
	GridHelper,
	Group,
	HemisphereLight,
	MathUtils,
	Mesh,
	MeshBasicMaterial,
	MeshStandardMaterial,
	OrthographicCamera,
	PerspectiveCamera,
	Quaternion,
	Raycaster,
	Scene,
	SphereGeometry,
	Vector2,
	Vector3,
	WebGLRenderer,
	type BufferGeometry,
	type Material,
	type Object3D,
} from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import {
	POSE_ANKLE_HEIGHT,
	POSE_JOINTS,
	POSE_SKELETON,
	jointOffset,
	jointPositions,
	normalizePose,
	normalizeView,
	type Pose,
	type PoseBackground,
	type PoseBody,
	type PoseJoint,
	type PosePicture,
	type PoseStyle,
	type PoseVec3,
	type PoseView,
} from '../pure/poser';

export type PoserMode = 'rotate' | 'translate';

export interface PoserOptions {
	canvas: HTMLCanvasElement;
	/** The pointer turned a joint or moved the hips. */
	onPose?: (pose: Pose, done: boolean) => void;
	/** The pointer picked a joint, or clicked the empty stage. */
	onSelect?: (joint: PoseJoint | null) => void;
	/** The pointer orbited, panned or zoomed. */
	onView?: (view: PoseView) => void;
}

export interface Poser {
	setPose(pose: Pose): void;
	setBody(body: PoseBody): void;
	setView(view: PoseView): void;
	setLook(look: { background: PoseBackground; style: PoseStyle }): void;
	select(joint: PoseJoint | null): void;
	setMode(mode: PoserMode): void;
	/** Fit the drawing buffer to the canvas's CSS box. */
	resize(): void;
	/** The picture, with no handles, gizmo or floor grid. */
	snapshot(picture: PosePicture): Promise<Blob>;
	/** Every joint's place in the scene, for the page test. */
	jointPositions(): Record<PoseJoint, PoseVec3>;
	destroy(): void;
}

const FOV = 30;
const BACKGROUNDS: Record<Exclude<PoseBackground, 'transparent'>, number> = {
	green: 0x00b140,
	white: 0xffffff,
	grey: 0x808080,
	black: 0x000000,
};
const GREY = 0xb9bec8;
const WARM = 0xe2855b;
const COOL = 0x4f8fd9;
const FACE = 0x5b6170;
const HANDLE = 0x1f2430;
const HANDLE_PICKED = 0xffc53d;

type Side = 'centre' | 'left' | 'right';
const sideOf = (joint: PoseJoint): Side =>
	joint.endsWith('L') ? 'left' : joint.endsWith('R') ? 'right' : 'centre';

const UP = new Vector3(0, 1, 0);

export function mountPoser({ canvas, onPose, onSelect, onView }: PoserOptions): Poser {
	const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
	const scene = new Scene();
	scene.add(new HemisphereLight(0xffffff, 0x8a8f99, 1.6));
	scene.add(new AmbientLight(0xffffff, 0.35));
	const sun = new DirectionalLight(0xffffff, 1.5);
	scene.add(sun);

	const perspective = new PerspectiveCamera(FOV, 1, 0.05, 100);
	const orthographic = new OrthographicCamera(-1, 1, 1, -1, 0.05, 100);
	let camera: PerspectiveCamera | OrthographicCamera = perspective;

	const grid = new GridHelper(6, 12, 0x7a8090, 0xa4a9b5);
	scene.add(grid);

	const joints = {} as Record<PoseJoint, Group>;
	const handles = {} as Record<PoseJoint, Mesh<SphereGeometry, MeshBasicMaterial>>;
	const figure = new Group();
	scene.add(figure);
	for (const joint of POSE_JOINTS) {
		const group = new Group();
		group.rotation.order = 'XYZ';
		joints[joint] = group;
		const { parent } = POSE_SKELETON[joint];
		(parent ? joints[parent] : figure).add(group);
	}

	const handleGeometry = new SphereGeometry(1, 16, 12);
	const handleLayer = new Group();
	scene.add(handleLayer);
	for (const joint of POSE_JOINTS) {
		const handle = new Mesh(
			handleGeometry,
			new MeshBasicMaterial({
				color: HANDLE,
				transparent: true,
				opacity: 0.85,
				depthTest: false,
			}),
		);
		handle.renderOrder = 10;
		handle.userData.joint = joint;
		handles[joint] = handle;
		handleLayer.add(handle);
	}

	const gizmo = new TransformControls(perspective, canvas);
	gizmo.setMode('rotate');
	gizmo.setSpace('local');
	gizmo.setSize(0.75);
	const gizmoHelper = gizmo.getHelper();
	scene.add(gizmoHelper);

	let pose = normalizePose({});
	let body: PoseBody = { legs: 1, arms: 1, torso: 1, build: 1, width: 1, head: 1 };
	let view = normalizeView({});
	let look: { background: PoseBackground; style: PoseStyle } = {
		background: 'white',
		style: 'sides',
	};
	let picked: PoseJoint | null = null;
	let mode: PoserMode = 'rotate';
	let frame = 0;
	let destroyed = false;

	const parts: Mesh[] = [];
	const owned = new Set<BufferGeometry | Material>();
	const own = <T extends BufferGeometry | Material>(thing: T): T => {
		owned.add(thing);
		return thing;
	};

	function material(side: Side | 'face'): Material {
		const color =
			side === 'face'
				? FACE
				: look.style === 'shaded' || side === 'centre'
					? GREY
					: side === 'left'
						? WARM
						: COOL;
		return own(
			look.style === 'flat'
				? new MeshBasicMaterial({ color })
				: new MeshStandardMaterial({ color, roughness: 0.75, metalness: 0 }),
		);
	}

	function part(joint: PoseJoint, geometry: BufferGeometry, side: Side | 'face' = sideOf(joint)) {
		const mesh = new Mesh(own(geometry), material(side));
		mesh.userData.joint = joint;
		joints[joint].add(mesh);
		parts.push(mesh);
		return mesh;
	}

	/** A capsule from the joint to `to` (in the joint's frame). */
	function limb(joint: PoseJoint, to: PoseVec3, radius: number) {
		const end = new Vector3(...to);
		const length = end.length();
		const mesh = part(joint, new CapsuleGeometry(radius, Math.max(0.001, length), 6, 16));
		mesh.position.copy(end).multiplyScalar(0.5);
		mesh.quaternion.copy(new Quaternion().setFromUnitVectors(UP, end.clone().normalize()));
		return mesh;
	}

	function ball(joint: PoseJoint, radius: number, scale: PoseVec3 = [1, 1, 1], at?: PoseVec3) {
		const mesh = part(joint, new SphereGeometry(radius, 24, 16));
		mesh.scale.set(...scale);
		if (at) mesh.position.set(...at);
		return mesh;
	}

	function build() {
		for (const mesh of parts) mesh.removeFromParent();
		parts.length = 0;
		for (const thing of owned) thing.dispose();
		owned.clear();

		for (const joint of POSE_JOINTS) joints[joint].position.set(...jointOffset(joint, body));
		const b = body.build;
		const w = body.width;
		const offset = (joint: PoseJoint) => jointOffset(joint, body);

		ball('hips', 0.13, [1.05 * w, 0.8, 0.8 * Math.sqrt(b)], [0, 0.01, 0]);
		limb('spine', offset('chest'), 0.1 * Math.sqrt(b)).scale.set(1.15 * w, 1, 1);
		const neckAt = offset('neck');
		ball(
			'chest',
			0.16,
			[1.05 * w, (neckAt[1] / 0.25) * 0.95, 0.72 * Math.sqrt(b)],
			[0, neckAt[1] * 0.45, 0],
		);
		limb('neck', offset('head'), 0.042 * Math.sqrt(b));
		const head = 0.11 * body.head;
		ball('head', head, [0.9, 1.1, 1], [0, head * 0.95, 0]);
		const nose = part('head', new ConeGeometry(head * 0.22, head * 0.5, 12), 'face');
		nose.rotation.x = Math.PI / 2;
		nose.position.set(0, head * 0.85, head * 1.05);
		const brow = part('head', new BoxGeometry(head * 1.1, head * 0.12, head * 0.2), 'face');
		brow.position.set(0, head * 1.15, head * 0.88);

		for (const side of ['L', 'R'] as const) {
			const sign = side === 'L' ? 1 : -1;
			limb(`shoulder${side}`, offset(`upperArm${side}`), 0.05 * b);
			ball(`upperArm${side}`, 0.062 * b);
			limb(`upperArm${side}`, offset(`forearm${side}`), 0.047 * b);
			ball(`forearm${side}`, 0.045 * b);
			limb(`forearm${side}`, offset(`hand${side}`), 0.039 * b);
			const palm = 0.085 * Math.sqrt(b);
			if (pose.hands[side === 'L' ? 'l' : 'r'] === 'fist') {
				ball(`hand${side}`, palm * 0.62, [1, 1, 1], [sign * palm * 0.5, 0, 0]);
			} else {
				const flat = part(`hand${side}`, new BoxGeometry(palm * 1.5, palm * 0.3, palm * 0.9));
				flat.position.set(sign * palm * 0.75, 0, 0);
				const thumb = part(`hand${side}`, new BoxGeometry(palm * 0.3, palm * 0.28, palm * 0.6));
				thumb.position.set(sign * palm * 0.4, 0, palm * 0.7);
			}
			ball(`upperLeg${side}`, 0.085 * b);
			limb(`upperLeg${side}`, offset(`lowerLeg${side}`), 0.072 * b);
			ball(`lowerLeg${side}`, 0.06 * b);
			limb(`lowerLeg${side}`, offset(`foot${side}`), 0.05 * b);
			const foot = part(
				`foot${side}`,
				new BoxGeometry(0.09 * Math.sqrt(b), POSE_ANKLE_HEIGHT * 0.85, 0.25),
			);
			foot.position.set(0, -POSE_ANKLE_HEIGHT * 0.5, 0.07);
		}
		applyPose();
	}

	function applyPose() {
		for (const joint of POSE_JOINTS) {
			const [x, y, z] = pose.joints[joint] ?? [0, 0, 0];
			joints[joint].rotation.set(
				MathUtils.degToRad(x),
				MathUtils.degToRad(y),
				MathUtils.degToRad(z),
				'XYZ',
			);
		}
		const hips = jointOffset('hips', body);
		joints.hips.position.set(
			hips[0] + pose.root[0],
			hips[1] + pose.root[1],
			hips[2] + pose.root[2],
		);
		draw();
	}

	/** The radius the standing dummy fits in, and its middle. */
	function bounds() {
		const at = jointPositions(normalizePose({}), body);
		const top = at.head[1] + 0.23 * body.head;
		const span = Math.abs(at.handL[0]) + 0.13;
		return { middle: top / 2, radius: Math.max(top / 2, span) * 1.08 };
	}

	function placeCamera(aspect: number) {
		const { middle, radius } = bounds();
		const yaw = MathUtils.degToRad(view.yaw);
		const pitch = MathUtils.degToRad(view.pitch);
		const direction = new Vector3(
			Math.sin(yaw) * Math.cos(pitch),
			Math.sin(pitch),
			Math.cos(yaw) * Math.cos(pitch),
		);
		const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
		const up = new Vector3().crossVectors(direction, right).normalize();
		const target = new Vector3(0, middle, 0)
			.addScaledVector(right, view.pan[0])
			.addScaledVector(up, view.pan[1]);
		const fit = radius / view.zoom / Math.min(1, aspect);
		if (view.ortho) {
			camera = orthographic;
			orthographic.top = fit;
			orthographic.bottom = -fit;
			orthographic.left = -fit * aspect;
			orthographic.right = fit * aspect;
			orthographic.position.copy(target).addScaledVector(direction, 20);
		} else {
			camera = perspective;
			perspective.aspect = aspect;
			const distance = fit / Math.sin(MathUtils.degToRad(FOV / 2));
			perspective.position.copy(target).addScaledVector(direction, distance);
		}
		camera.up.copy(UP);
		camera.lookAt(target);
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();
		gizmo.camera = camera;
		sun.position.copy(camera.position).addScaledVector(up, 3).addScaledVector(right, -2);
	}

	function placeHandles() {
		figure.updateMatrixWorld(true);
		const at = new Vector3();
		for (const joint of POSE_JOINTS) {
			joints[joint].getWorldPosition(at);
			const handle = handles[joint];
			handle.position.copy(at);
			const size = view.ortho
				? (orthographic.top - orthographic.bottom) * 0.008
				: at.distanceTo(camera.position) * 0.0045;
			handle.scale.setScalar(joint === picked ? size * 1.5 : size);
			handle.material.color.setHex(joint === picked ? HANDLE_PICKED : HANDLE);
		}
	}

	function render() {
		frame = 0;
		if (destroyed) return;
		const width = canvas.width || 1;
		const height = canvas.height || 1;
		placeCamera(width / height);
		placeHandles();
		if (look.background === 'transparent') renderer.setClearColor(0x000000, 0);
		else renderer.setClearColor(new Color(BACKGROUNDS[look.background]), 1);
		renderer.render(scene, camera);
	}

	function draw() {
		if (!frame && !destroyed) frame = requestAnimationFrame(render);
	}

	function resize() {
		const ratio = Math.min(window.devicePixelRatio || 1, 2);
		const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
		const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
		if (canvas.width !== width || canvas.height !== height) renderer.setSize(width, height, false);
		draw();
	}

	function attachGizmo() {
		if (!picked) {
			gizmo.detach();
			return;
		}
		const moving = mode === 'translate' && picked === 'hips';
		gizmo.setMode(moving ? 'translate' : 'rotate');
		gizmo.setSpace(moving ? 'world' : 'local');
		gizmo.attach(joints[picked]);
	}

	function select(joint: PoseJoint | null) {
		picked = joint;
		attachGizmo();
		draw();
	}

	function readPose(): Pose {
		const next: Record<string, PoseVec3> = {};
		for (const joint of POSE_JOINTS) {
			const { x, y, z } = joints[joint].rotation;
			next[joint] = [MathUtils.radToDeg(x), MathUtils.radToDeg(y), MathUtils.radToDeg(z)];
		}
		const hips = jointOffset('hips', body);
		const at = joints.hips.position;
		return normalizePose({
			joints: next,
			root: [at.x - hips[0], at.y - hips[1], at.z - hips[2]],
			hands: pose.hands,
		});
	}

	let turning = false;
	gizmo.addEventListener('dragging-changed', (event) => {
		turning = event.value === true;
		if (!turning) {
			pose = readPose();
			onPose?.(pose, true);
		}
	});
	gizmo.addEventListener('objectChange', () => {
		pose = readPose();
		onPose?.(pose, false);
		draw();
	});
	gizmo.addEventListener('change', draw);

	const raycaster = new Raycaster();
	const pointer = new Vector2();
	function jointUnder(event: PointerEvent): PoseJoint | null {
		const box = canvas.getBoundingClientRect();
		pointer.set(
			((event.clientX - box.left) / box.width) * 2 - 1,
			-((event.clientY - box.top) / box.height) * 2 + 1,
		);
		raycaster.setFromCamera(pointer, camera);
		const near = raycaster.intersectObjects(Object.values(handles), false)[0];
		const hit = near ?? raycaster.intersectObjects(parts, false)[0];
		const joint = hit?.object.userData.joint as PoseJoint | undefined;
		return joint ?? null;
	}

	let drag: { x: number; y: number; moved: number; pan: boolean; hit: PoseJoint | null } | null =
		null;
	function onPointerDown(event: PointerEvent) {
		if (turning || gizmo.axis) return;
		drag = {
			x: event.clientX,
			y: event.clientY,
			moved: 0,
			pan: event.button !== 0 || event.shiftKey,
			hit: event.button === 0 ? jointUnder(event) : null,
		};
		canvas.setPointerCapture(event.pointerId);
	}
	function onPointerMove(event: PointerEvent) {
		if (!drag || turning) return;
		const dx = event.clientX - drag.x;
		const dy = event.clientY - drag.y;
		drag.x = event.clientX;
		drag.y = event.clientY;
		drag.moved += Math.abs(dx) + Math.abs(dy);
		if (drag.moved < 4) return;
		if (drag.pan) {
			const { radius } = bounds();
			const perPixel = (2 * radius) / view.zoom / Math.max(1, canvas.clientHeight);
			view = normalizeView({
				...view,
				pan: [view.pan[0] - dx * perPixel, view.pan[1] + dy * perPixel],
			});
		} else {
			view = normalizeView({ ...view, yaw: view.yaw - dx * 0.5, pitch: view.pitch + dy * 0.5 });
		}
		onView?.(view);
		draw();
	}
	function onPointerUp(event: PointerEvent) {
		if (!drag) return;
		const click = drag.moved < 4 && !drag.pan;
		const hit = drag.hit;
		drag = null;
		if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
		if (!click || turning) return;
		select(hit);
		onSelect?.(hit);
	}
	function onWheel(event: WheelEvent) {
		event.preventDefault();
		view = normalizeView({ ...view, zoom: view.zoom * Math.exp(-event.deltaY * 0.0015) });
		onView?.(view);
		draw();
	}
	const onContextMenu = (event: Event) => event.preventDefault();
	canvas.addEventListener('pointerdown', onPointerDown);
	canvas.addEventListener('pointermove', onPointerMove);
	canvas.addEventListener('pointerup', onPointerUp);
	canvas.addEventListener('pointercancel', onPointerUp);
	canvas.addEventListener('wheel', onWheel, { passive: false });
	canvas.addEventListener('contextmenu', onContextMenu);

	build();
	resize();

	const helpers: Object3D[] = [grid, handleLayer, gizmoHelper];

	return {
		setPose(next) {
			const hands = pose.hands;
			pose = normalizePose(next);
			if (pose.hands.l !== hands.l || pose.hands.r !== hands.r) build();
			else applyPose();
		},
		setBody(next) {
			body = { ...next };
			build();
		},
		setView(next) {
			view = normalizeView(next);
			draw();
		},
		setLook(next) {
			const restyle = next.style !== look.style;
			look = { ...next };
			if (restyle) build();
			else draw();
		},
		select,
		setMode(next) {
			mode = next;
			attachGizmo();
			draw();
		},
		resize,
		async snapshot(picture) {
			const size = { width: canvas.width, height: canvas.height };
			const shown = { background: look.background, style: look.style };
			const visible = helpers.map((helper) => helper.visible);
			for (const helper of helpers) helper.visible = false;
			look = { background: picture.background, style: look.style };
			renderer.setSize(picture.width, picture.height, false);
			cancelAnimationFrame(frame);
			render();
			const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
			helpers.forEach((helper, i) => (helper.visible = visible[i] ?? true));
			look = shown;
			renderer.setSize(size.width, size.height, false);
			render();
			if (!blob) throw new Error('The browser could not save the picture.');
			return blob;
		},
		jointPositions() {
			figure.updateMatrixWorld(true);
			const at = new Vector3();
			const positions = {} as Record<PoseJoint, PoseVec3>;
			for (const joint of POSE_JOINTS) {
				joints[joint].getWorldPosition(at);
				positions[joint] = [at.x, at.y, at.z];
			}
			return positions;
		},
		destroy() {
			destroyed = true;
			cancelAnimationFrame(frame);
			canvas.removeEventListener('pointerdown', onPointerDown);
			canvas.removeEventListener('pointermove', onPointerMove);
			canvas.removeEventListener('pointerup', onPointerUp);
			canvas.removeEventListener('pointercancel', onPointerUp);
			canvas.removeEventListener('wheel', onWheel);
			canvas.removeEventListener('contextmenu', onContextMenu);
			gizmo.detach();
			gizmo.dispose();
			for (const thing of owned) thing.dispose();
			handleGeometry.dispose();
			for (const handle of Object.values(handles)) handle.material.dispose();
			grid.geometry.dispose();
			(grid.material as Material).dispose();
			renderer.dispose();
		},
	};
}
