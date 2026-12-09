/**
 * Guard that the Scene Editor draws a placed component, and the rigs inside it, the way the game
 * does, offline.
 *
 * Run: `pnpm --filter launcher-api check:editor-instance-parity`
 *
 * WHY. The owner's Jackpots bar (`commonoverlayproject`, 2026-10-22): four placements of one jackpot
 * frame rig (`R_Widget`, a tier animation each: Mini, Minor, Major, Grand) under the jackpot tiles'
 * texts. In the editor every frame looked alike and sat round its value; in the game each frame had
 * its tier's colours and parts, and sat about 15 px lower, under the value. Two causes:
 *  - the screen's placement pinned the component at v1 (rigs at y 19.5), while it had since been
 *    saved at v3 (rigs moved up to y 4 after the rig's origin was centred): the game drew v1 and
 *    the editor v3. Since 2026-12-03 every placement draws the latest def, in both (§8.9), and a
 *    legacy `componentVersion` changes nothing;
 *  - the rig layer held a rig that was not playing on its SETUP pose. The game never shows that
 *    pose for a rig with a resting animation: it plays it, and the tier animations key the frame's
 *    colours and which parts show. The rig layer also ignored a placement's `spineRestOverrides`
 *    and a param-bound `defaultAnimation`, which pick that animation in the game.
 *
 * Load-bearing rules:
 *
 *  1. **A placement resolves the latest def** (`instanceDef`), a legacy `componentVersion` or not.
 *  2. **The selection box and the depth split measure the latest def** (`nodeBox`,
 *     `depthSegments`): the reported Jackpots frame at v3's rig, whatever it pinned.
 *  3. **Every renderer resolves a placement through `instanceDef`** (source-scanned): every
 *     `componentMap.get(<node>.componentId)` left in the editor's renderers is a repeater's.
 *  4. **The page keeps no older version and writes no pin** (source-scanned): a placement is
 *     made with no `componentVersion`, and a loaded doc's legacy ones are dropped
 *     (`withoutComponentVersions`, run here), so the next save leaves them out.
 *  5. **A rig rests on the game's animation** (`restingRigPose`): the placement's rest wins, then
 *     a param-bound one, then the node's; an empty or wrongly typed bound value falls through.
 *  6. **A still rig draws its resting pose** (`applyRestingPose`, over the real `engine-rig`): a
 *     loop at its first frame, a one-shot at its last; an unknown or absent animation leaves the
 *     setup pose; the undo returns the setup pose.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { resolveTransform, type ComponentDef, type LayoutNode } from 'engine-layout';
import { AtlasAttachmentLoader, Skeleton, SkeletonJson, TextureAtlas } from 'engine-rig';

import { rigOriginAnchor, type RigBox } from 'constants-shared/rig';

import { withoutComponentVersions } from '../src/routes/(app)/editor/layoutTree.client';
import {
	applyRestingPose,
	depthSegments,
	instanceDef,
	nodeBox,
	nodeCornersWorld,
	restingRigPose,
	type NaturalSize,
} from '../src/routes/(app)/editor/editorCanvas.helpers';

let fails = 0;
let passes = 0;
const check = (name: string, ok: boolean): void => {
	if (ok) passes++;
	else {
		fails++;
		console.error('FAIL:', name);
	}
};
const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
/** World px through a chain of float transforms. */
const nearPx = (a: number, b: number): boolean => Math.abs(a - b) < 1e-3;

// ── The reported Jackpots bar, cut to one tier ─────────────────────────────────────────────────

type SpineNode = Extract<LayoutNode, { kind: 'spine' }>;
const frameRig = (y: number, extra: Partial<SpineNode> = {}): SpineNode => ({
	id: 'n_8ig0d18g',
	label: 'R_Widget',
	kind: 'spine',
	assetKey: 'invisible_wall/commonoverlayproject/spines/R_Widget/',
	x: -384,
	y,
	scale: { x: 0.2527039347315686, y: 0.2527039347315686 },
	defaultAnimation: 'Mini',
	loop: true,
	...extra,
});
const def = (id: string, version: number, children: LayoutNode[]): ComponentDef => ({
	id,
	name: id,
	version,
	scope: 'project',
	category: 'ui',
	root: { id: `${id}-root`, kind: 'container', x: 0, y: 0, children },
});
const V3 = def('c_crg7s0zv', 3, [frameRig(3.9697142527484175)]);
const placement = (
	componentVersion?: number,
): Extract<LayoutNode, { kind: 'componentInstance' }> => ({
	id: 'n_h18wrtww',
	kind: 'componentInstance',
	label: 'Jackpots',
	componentId: 'c_crg7s0zv',
	...(componentVersion !== undefined ? { componentVersion } : {}),
	x: 960,
	y: 556.1752710587708,
	scale: { x: 0.7714226919794315, y: 0.7714226919794315 },
});

/** The map the page builds: the latest under the bare id. */
const map = new Map<string, ComponentDef>([[V3.id, V3]]);

// 1 ─ resolution
check('a legacy v1 pin resolves the latest', instanceDef(map, placement(1)) === V3);
check('a placement with no version resolves the latest', instanceDef(map, placement()) === V3);
check(
	'an unknown component resolves nothing',
	instanceDef(map, { componentId: 'nope' }) === undefined,
);
check('no map resolves nothing', instanceDef(undefined, placement(1)) === undefined);

// 2 ─ the box and the depth split measure the latest def
/** R_Widget's authored box, centred on its origin. */
const WIDGET_BOX: RigBox = { x: -487.46, y: -255.8, width: 974.92, height: 511.61 };
const naturalSize = (node: LayoutNode): NaturalSize | null =>
	node.kind === 'spine'
		? { w: WIDGET_BOX.width, h: WIDGET_BOX.height, ...rigOriginAnchor(WIDGET_BOX) }
		: node.kind === 'sprite'
			? { w: 10, h: 10 }
			: null;
/** The placement's box top in world px. */
const boxTop = (node: LayoutNode, map: Map<string, ComponentDef>): number => {
	const t = resolveTransform(node, 'desktop');
	const box = nodeBox(node, t, naturalSize, map, 'desktop', undefined, undefined, {}, {});
	return Math.min(...nodeCornersWorld(t, box).map((p) => p.y));
};
const rigTop = (rigY: number): number =>
	556.1752710587708 + 0.7714226919794315 * (rigY - 0.2527039347315686 * (WIDGET_BOX.height / 2));
check(
	`a legacy v1 placement selects at v3's rig (top ${boxTop(placement(1), map).toFixed(2)}, want ${rigTop(3.9697142527484175).toFixed(2)})`,
	nearPx(boxTop(placement(1), map), rigTop(3.9697142527484175)) &&
		nearPx(boxTop(placement(), map), boxTop(placement(1), map)),
);
// v1 drew an effect under its art, which splits the screen's depth; v2, the latest, dropped it.
const art: LayoutNode = { id: 'art', kind: 'sprite', assetKey: 'ui', x: 0, y: 0 };
const splitMap = new Map<string, ComponentDef>([['glow', def('glow', 2, [art])]]);
const segments = (componentVersion: number): number =>
	depthSegments(
		{
			id: 'jackpotBar',
			name: 'Jackpot bar',
			nodes: [
				{ id: 'g', kind: 'componentInstance', componentId: 'glow', componentVersion, x: 0, y: 0 },
			],
		},
		splitMap,
	).length;
check(
	`the depth split walks the latest def (legacy v1 ${segments(1)} segment, v2 ${segments(2)})`,
	segments(1) === 1 && segments(2) === 1,
);

// 3 ─ no renderer resolves a placement by its bare id
const EDITOR = fileURLToPath(new URL('../src/routes/(app)/editor/', import.meta.url));
const RENDERERS = [
	'EditorCanvas.svelte',
	'EditorRigLayer.svelte',
	'EditorTextLayer.svelte',
	'EditorEffectLayer.svelte',
	'editorCanvas.helpers.ts',
];
for (const file of RENDERERS) {
	const lines = readFileSync(EDITOR + file, 'utf8').split('\n');
	lines.forEach((line, i) => {
		if (!/componentMap\??\.get\(\s*(n|node)\.componentId\s*\)/.test(line)) return;
		const context = lines.slice(Math.max(0, i - 12), i + 1).join('\n');
		// `instanceDef` itself reads the latest by the bare id.
		if (/export function instanceDef\(/.test(context)) return;
		check(
			`${file}:${i + 1} resolves a repeater, not a placement, by its bare id`,
			/repeater/i.test(context),
		);
	});
	check(
		`${file} resolves placements through instanceDef`,
		file === 'editorCanvas.helpers.ts' ||
			/instanceDef\(componentMap, (n|node)\)/.test(lines.join('\n')),
	);
}

// 4 ─ the page keeps no older version and writes no pin
const page = readFileSync(EDITOR + '+page.svelte', 'utf8');
check(
	'the page places a component with no componentVersion, and keeps only the latest in its map',
	!/componentVersion:/.test(page) && !/pinnedDefKey|collectComponentPins/.test(page),
);
check(
	'the page drops a loaded doc’s legacy componentVersions',
	(page.match(/withoutComponentVersions\(structuredClone\(/g) ?? []).length === 2,
);
const legacy = [
	{
		id: 's',
		nodes: [
			placement(1),
			{ id: 'box', kind: 'container', x: 0, y: 0, children: [placement(3)] } as LayoutNode,
		],
	},
];
const cleaned = JSON.stringify(withoutComponentVersions(legacy));
check(
	'withoutComponentVersions drops every placement’s componentVersion, nested ones too',
	!cleaned.includes('componentVersion') && cleaned.includes('"componentId":"c_crg7s0zv"'),
);

// 5 ─ the resting animation
const tile = frameRig(0, {
	defaultAnimation: 'Idle',
	loop: true,
	skin: 'gold',
	paramBindings: { defaultAnimation: 'tierAnim', loop: 'tierLoop' },
});
const same = (
	got: ReturnType<typeof restingRigPose>,
	want: ReturnType<typeof restingRigPose>,
): boolean => got.animation === want.animation && got.loop === want.loop && got.skin === want.skin;
check(
	'the node rests on its own animation',
	same(restingRigPose(tile, undefined, undefined), { animation: 'Idle', loop: true, skin: 'gold' }),
);
check(
	'a param-bound animation and loop win over the node',
	same(restingRigPose(tile, undefined, { tierAnim: 'Grand', tierLoop: false }), {
		animation: 'Grand',
		loop: false,
		skin: 'gold',
	}),
);
check(
	'the placement’s rest wins over the bound param',
	same(
		restingRigPose(
			tile,
			{ defaultAnimation: 'Red', loop: true, skin: 'blue' },
			{ tierAnim: 'Grand', tierLoop: false },
		),
		{ animation: 'Red', loop: true, skin: 'blue' },
	),
);
check(
	'an empty or wrongly typed bound value falls through to the node',
	same(restingRigPose(tile, undefined, { tierAnim: '', tierLoop: 'yes' }), {
		animation: 'Idle',
		loop: true,
		skin: 'gold',
	}),
);

// 6 ─ the still pose, over the real runtime
const RIG = {
	skeleton: { spine: '4.2', x: -50, y: -50, width: 100, height: 100 },
	bones: [{ name: 'root' }, { name: 'frame', parent: 'root' }],
	slots: [{ name: 'border', bone: 'frame' }],
	skins: [{ name: 'default', attachments: {} }],
	animations: {
		Mini: {
			slots: {
				border: {
					rgba: [
						{ time: 0, color: 'ff000000' },
						{ time: 1, color: 'ff0000ff' },
					],
				},
			},
			bones: { frame: { translate: [{ time: 0, x: 0, y: -40 }] } },
		},
		Intro: {
			slots: {
				border: {
					rgba: [
						{ time: 0, color: '00ff0000' },
						{ time: 2, color: '00ff00ff' },
					],
				},
			},
		},
	},
};
const skeleton = new Skeleton(
	new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(''))).readSkeletonData(
		JSON.stringify(RIG),
	),
);
const border = () => skeleton.findSlot('border')!.color;
const frameBone = () => skeleton.findBone('frame')!;
skeleton.setToSetupPose();
check('the setup pose shows the border, white', border().a === 1 && border().g === 1);

let undo = applyRestingPose(skeleton, 'Mini', true);
check(
	'a looping rest holds its first frame: the tier hides the border and lowers the frame',
	border().a === 0 && border().r === 1 && border().g === 0 && frameBone().y === -40,
);
undo.forEach((u) => u());
check('the undo returns the setup pose', border().a === 1 && frameBone().y === 0);

undo = applyRestingPose(skeleton, 'Intro', false);
check(
	'a one-shot rest holds its last frame, where the game leaves it',
	near(border().a, 1) && border().r === 0 && border().g === 1,
);
undo.forEach((u) => u());

check(
	'no resting animation leaves the setup pose and undoes nothing',
	applyRestingPose(skeleton, undefined, true).length === 0 && border().a === 1,
);
check(
	'an animation the rig lacks leaves the setup pose and undoes nothing',
	applyRestingPose(skeleton, 'Grand', true).length === 0 && border().a === 1,
);

console.log(`check:editor-instance-parity — ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
