/**
 * The Component Editor's prop edits and prop view (`docs/design/arcade-prop-components.md` §7 P7):
 *   pnpm --filter launcher-api check:component-prop-editor
 *
 *  1. Make a prop: a bridge with today's collider (it compiles to `{ from, zoneKind }`), the zone
 *     params, the zone scope and the reserved inputs, what the def had kept; and back;
 *  2. the locked inputs: `occupied` / `stepOn` / `stepOff` on a prop only;
 *  3. the card's numbers and param toggles: snap (clamped), the ramps and the height (a number, or
 *     a param — a ramp's own, the height the zone's), round trips;
 *  4. the collider handles: a ramp dragged to whole cells, the snap across the row, solids drawn,
 *     moved, resized and removed; the overlay's boxes;
 *  5. the side exit: on writes `sideExit: true` and the compile and the save keep it, off drops it;
 *  6. the depth fold: a node's band its own, else its parent's, else `sorted`; a z offset dropped
 *     where the band reads none; a cell only on a root component instance;
 *  7. the stand-in: its height and `occupied` are the room's, cell for cell — the preview game is
 *     `salmonsGeometry`'s bridge for the same shape on a real level, read by `bridgeOccupancy`,
 *     today's and an edited collider; its moves fire `stepOn` / `stepOff`;
 *  8. the prop view draws the seed's pieces in the game's order, the stand-in on the deck over
 *     its cell and under it on the ground behind.
 *
 * What it cannot prove: the canvas drawing and the drags in a browser — the owner's check.
 */
import { BRIDGE_PROP_DEF, TREE_PROP_DEF, type ComponentDef, type LayoutNode } from 'engine-layout';
import { compilePropShape, propShapeErrors } from 'engine-mechanics/src/propShape.js';
import { salmonsGeometry } from 'engine-mechanics/src/salmons.js';
import { salmonsMapRiver } from 'engine-mechanics/src/salmonsMap.js';
import { bridgeDeckAt, bridgeDecks, bridgeOccupancy } from 'engine-mechanics/src/salmonsRules.js';

import { PROP_MAX_SOLIDS } from 'engine-mechanics/src/propShape.js';

import { normalizeProp, normalizePropDepths } from '../src/lib/server/componentProp';
import {
	PROP_CELL,
	addPropFootprint,
	addPropSolid,
	canAddPropFootprint,
	characterList,
	canAddPropSolid,
	dragColliderHandle,
	isLockedPropInput,
	makeProp,
	propBandOf,
	propCellApplies,
	propColliderOverlay,
	propLengthIsParam,
	propLengthValue,
	propPieceNodes,
	removePropFootprint,
	removePropSolid,
	setNodePropCell,
	setNodePropRamp,
	setNodePropDepth,
	setNodePropZOffset,
	setPropCharacters,
	setPropFootprint,
	setPropFootprintBox,
	setPropPreview,
	setPropForestClear,
	setPropSideExit,
	setPropSnap,
	setPropSolidBox,
	setPropZoneKind,
	standInOn,
	standInSteps,
	togglePropLengthParam,
	unmakeProp,
} from '../src/lib/editor/propEdit';
import { propStageItems } from '../src/lib/editor/propStage';
import { BUILTIN_LIBRARY_COMPONENTS, BUILTIN_LIBRARY_TIMELINES, propPieces } from 'engine-layout';

let passed = 0;
let failed = 0;
const eq = (label: string, actual: unknown, expected: unknown): void => {
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) passed++;
	else {
		failed++;
		console.error(`FAIL  ${label}\n        expected ${e}\n        got      ${a}`);
	}
};
const CELL = PROP_CELL;
const blank = (): ComponentDef => ({
	id: 'myBridge',
	name: 'My bridge',
	version: 3,
	scope: 'project',
	category: 'scenery',
	root: {
		id: 'root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'grp',
				kind: 'container',
				x: 0,
				y: 0,
				propDepth: 'behind',
				children: [{ id: 'inner', kind: 'rect', x: 0, y: 0, width: 1, height: 1 }],
			},
			{ id: 'piece', kind: 'componentInstance', x: 0, y: 0, componentId: 'p' },
		],
	},
	params: [{ key: 'height', kind: 'number', default: 4, engineProvided: true }],
	inputs: [{ id: 'hover', kind: 'bool' }],
});

// ---- 1. Make a prop ----------------------------------------------------------------------------
{
	const def = blank();
	eq('Make a prop makes it a prop', makeProp(def), true);
	eq('…a second time changes nothing', makeProp(def), false);
	eq(
		'…it compiles to today’s bridge, at the height its own height param says',
		compilePropShape(def),
		{
			from: { component: 'myBridge', version: 3 },
			zoneKind: 'bridge',
			height: 4,
		},
	);
	eq(
		'…its zone params added, the def’s own kept',
		def.params?.map((p) => [p.key, p.default, p.engineProvided ?? false]),
		[
			['height', 4, true],
			['length', 6, true],
			['zone', '', true],
		],
	);
	eq('…scoped by its zone', def.signalScope, 'zone');
	eq(
		'…the reserved inputs after its own',
		def.inputs?.map((i) => [i.id, i.kind]),
		[
			['hover', 'bool'],
			['occupied', 'number'],
			['stepOn', 'trigger'],
			['stepOff', 'trigger'],
		],
	);
	eq('…the save keeps the block whole', normalizeProp(def.prop), def.prop);
	eq(
		'Stop being a prop drops the block only',
		[unmakeProp(def), !!def.prop, def.inputs?.length],
		[true, false, 4],
	);
}

// ---- 2. the locked inputs ----------------------------------------------------------------------
{
	const def = blank();
	makeProp(def);
	eq(
		'occupied / stepOn / stepOff are locked on a prop, nothing else',
		['occupied', 'stepOn', 'stepOff', 'hover'].map((id) => isLockedPropInput(def, id)),
		[true, true, true, false],
	);
	eq('…and none off a prop', isLockedPropInput(blank(), 'occupied'), false);
}

// ---- 3. the card's numbers and toggles ---------------------------------------------------------
{
	const def = blank();
	makeProp(def);
	eq(
		'the snap clamps to at most a cell',
		[setPropSnap(def, 3), def.prop?.collider.snap],
		[true, 1],
	);
	setPropSnap(def, 0.5);
	eq('…the same value changes nothing', setPropSnap(def, 0.5), false);
	eq('the height follows the zone’s height param', propLengthIsParam(def, 'height'), true);
	eq('…read at the preview height default', propLengthValue(def, 'height'), 4);
	togglePropLengthParam(def, 'height');
	eq('…toggled off it is the number it read as', def.prop?.collider.deck.height, 4);
	togglePropLengthParam(def, 'height');
	eq('…and back on, the zone’s', def.prop?.collider.deck.height, { param: 'height' });
	togglePropLengthParam(def, 'near');
	eq(
		'a ramp toggled to a param gets its own, at its value',
		[def.prop?.collider.ramps.near, def.params?.find((p) => p.key === 'nearRamp')?.default],
		[{ length: { param: 'nearRamp' } }, 2],
	);
	dragColliderHandle(def, 'near', { x: CELL / 2 - 3.4 * CELL, y: CELL / 2 });
	eq(
		'…a drag of its handle sets the param, in whole cells',
		[def.params?.find((p) => p.key === 'nearRamp')?.default, propLengthValue(def, 'near')],
		[3, 3],
	);
	eq('…which compiles to an asymmetric ramp', compilePropShape(def).ramp, { near: 3, far: 2 });
	togglePropLengthParam(def, 'near');
	eq(
		'…toggled back it is a number and the param it made is gone',
		[def.prop?.collider.ramps.near, def.params?.some((p) => p.key === 'nearRamp')],
		[{ length: 3 }, false],
	);
	eq(
		'the preview length is whole cells, at least 1',
		[setPropPreview(def, 'length', 0.2), def.prop?.preview?.length],
		[true, 1],
	);
}

// ---- 4. the handles and the overlay ------------------------------------------------------------
{
	const def = blank();
	makeProp(def);
	const zoneW = 6 * CELL;
	dragColliderHandle(def, 'far', { x: zoneW - CELL / 2 + 0.6 * CELL, y: 0 });
	eq('a far ramp dragged short stops at one cell', def.prop?.collider.ramps.far, { length: 1 });
	dragColliderHandle(def, 'snap', { x: 0, y: CELL / 2 - 0.3 * CELL });
	eq('the snap handle sets the snap from the row, either side', def.prop?.collider.snap, 0.3);
	const overlay = propColliderOverlay(def)!;
	eq(
		'the overlay’s ramps and snap band follow',
		[overlay.ramps.near.w, overlay.ramps.far.w, overlay.snap.h, overlay.handles.far.x],
		[2 * CELL, CELL, 0.6 * CELL, zoneW - CELL / 2 + CELL],
	);
	eq('the hole is the deck and its ramps, padded by the body', overlay.hole, {
		x: -2 * CELL,
		y: -44,
		w: zoneW + 3 * CELL,
		h: CELL + 88,
	});
	const i = addPropSolid(def, { x: 1, y: -0.2, w: 4, h: 0.2 });
	eq('a drawn solid is added, solid from every side', def.prop?.collider.solids, [
		{ x: 1, y: -0.2, w: 4, h: 0.2, collide: 'solid' },
	]);
	eq('…and compiles', propShapeErrors(def), []);
	setPropSolidBox(def, i, { x: 1.04, y: -0.2, w: -0.01, h: 0.2 });
	eq('…resized past nothing keeps a tenth of a cell', def.prop?.collider.solids?.[0], {
		x: 1,
		y: -0.2,
		w: 0.1,
		h: 0.2,
		collide: 'solid',
	});
	eq('…drawn on the overlay in world px', propColliderOverlay(def)?.solids, [
		{ x: CELL, y: -0.2 * CELL, w: 0.1 * CELL, h: 0.2 * CELL },
	]);
	removePropSolid(def, i);
	eq('…removed, the list goes', 'solids' in (def.prop?.collider ?? {}), false);
	for (let k = 0; k < PROP_MAX_SOLIDS; k++) addPropSolid(def, { x: k, y: 0, w: 0.5, h: 0.5 });
	eq(
		'＋ Solid stops at the cap: no more is added, the collider still compiles',
		[canAddPropSolid(def), addPropSolid(def, { x: 9, y: 0, w: 1, h: 1 }), propShapeErrors(def)],
		[false, -1, []],
	);
	const over = structuredClone(def.prop!);
	over.collider.solids!.push({ x: 9, y: 0, w: 1, h: 1, collide: 'solid' });
	eq('…and a saved prop past it is refused', normalizeProp(over), undefined);
}

// ---- 5. the side exit --------------------------------------------------------------------------
{
	const def = blank();
	makeProp(def);
	eq('the side exit is off by default', 'sideExit' in (def.prop?.collider ?? {}), false);
	setPropSideExit(def, true);
	eq(
		'on: the collider, the compile and the save keep it',
		[
			def.prop?.collider.sideExit,
			compilePropShape(def).sideExit,
			normalizeProp(def.prop)?.collider.sideExit,
		],
		[true, true, true],
	);
	setPropSideExit(def, false);
	eq(
		'off: no field, and the shape is today’s again',
		['sideExit' in (def.prop?.collider ?? {}), compilePropShape(def)],
		[false, { from: { component: 'myBridge', version: 3 }, zoneKind: 'bridge', height: 4 }],
	);
}

// ---- 6. the depth fold -------------------------------------------------------------------------
{
	const def = blank();
	makeProp(def);
	const [grp, piece] = def.root.children as [
		Extract<LayoutNode, { kind: 'container' }>,
		LayoutNode,
	];
	const inner = grp.children[0];
	eq(
		'a node’s band is its own, else its parent’s, else sorted',
		['grp', 'inner', 'piece'].map((id) => propBandOf(def.root, id)),
		['behind', 'behind', 'sorted'],
	);
	setNodePropDepth(inner, 'over');
	eq('…its own wins', propBandOf(def.root, 'inner'), 'over');
	setNodePropZOffset(grp, 400);
	setNodePropDepth(grp, 'water');
	eq('a band that reads no z offset drops it', 'propZOffset' in grp, false);
	setNodePropDepth(grp, undefined);
	eq('cleared, it is its parent’s again', propBandOf(def.root, 'grp'), 'sorted');
	eq(
		'a cell is for a component instance at the root only',
		[propCellApplies(def, piece), propCellApplies(def, grp), propCellApplies(def, inner)],
		[true, false, false],
	);
	setNodePropCell(piece, { param: 'length', plus: 1 });
	eq('…set and kept by the save', normalizeProp(def.prop) && piece.propCell, {
		param: 'length',
		plus: 1,
	});
}

// ---- 7. the stand-in is the room's --------------------------------------------------------------
{
	const river = salmonsMapRiver(1);
	const bridge = river.bridges![0];
	const cells = Math.round(bridge.w / CELL);
	const shapes: [string, (def: ComponentDef) => void][] = [
		['today’s collider', () => undefined],
		[
			'an edited one (near 3, snap 0.3, side exit)',
			(def) => {
				dragColliderHandle(def, 'near', { x: CELL / 2 - 3 * CELL, y: 0 });
				setPropSnap(def, 0.3);
				setPropSideExit(def, true);
			},
		],
	];
	for (const [label, edit] of shapes) {
		const def = blank();
		makeProp(def);
		setPropPreview(def, 'length', cells);
		setPropPreview(def, 'height', bridge.height ?? 6);
		def.params!.find((p) => p.key === 'height')!.default = bridge.height ?? 6;
		edit(def);
		const shape = compilePropShape(def);
		const geometry = salmonsGeometry(river, { 'bridge#': shape });
		const game = {
			zones: geometry.zones,
			online: { rules: { zones: geometry.zoneRules } },
		} as unknown as Parameters<typeof bridgeDecks>[0];
		const decks = bridgeDecks(game).filter((d) => d.id === 'bridge0');
		let mismatches = 0;
		let onDeck = 0;
		for (let gx = -5; gx <= cells + 5; gx += 0.25) {
			for (const dy of [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6]) {
				const at = { x: gx * CELL, y: CELL / 2 + dy * CELL, character: 'fisherman' };
				const mine = standInOn(def, at);
				const world = { x: at.x + bridge.x, y: at.y + bridge.y };
				const on = bridgeDeckAt(decks, world, () => true);
				const z = on ? on.lift * CELL : 0;
				const y = on && !on.deck.sideExit ? on.deck.y + CELL / 2 : world.y;
				const occupied =
					bridgeOccupancy(game, [{ ...world, y, z, character: 'fisherman' }]).get('bridge0') ?? 0;
				if (Math.abs(mine.z - z) > 1e-9 || mine.occupied !== occupied) mismatches++;
				if (mine.occupied) onDeck++;
			}
		}
		eq(`stand-in, ${label}: its height and occupied are the room’s everywhere`, mismatches, 0);
		eq(`…and it stood on the prop somewhere`, onDeck > 0, true);
		eq(
			`…a bear is carried by nothing`,
			standInOn(def, { x: CELL, y: CELL / 2, character: 'bear' }).occupied,
			0,
		);
	}
	eq(
		'stepping on fires stepOn, off fires stepOff, a move on none',
		[standInSteps(0, 1), standInSteps(1, 0), standInSteps(1, 1)],
		[['stepOn'], ['stepOff'], []],
	);
}

// ---- 8. the prop view ---------------------------------------------------------------------------
{
	const defs = new Map(BUILTIN_LIBRARY_COMPONENTS.map((d) => [d.id, d]));
	const docs = (id: string) =>
		BUILTIN_LIBRARY_TIMELINES.filter(
			(t) =>
				t.host?.kind === 'component' &&
				(t.host.componentId === id || t.playOnComponents?.includes(id)),
		);
	const items = propStageItems(BRIDGE_PROP_DEF, (id) => defs.get(id), docs);
	const bands = items.map((i) => ('kind' in i ? 'standIn' : i.band));
	const order = bands.map((b) => ['water', 'behind', 'sorted'].indexOf(b));
	eq(
		'the seed draws in the game’s order: water, behind, among',
		[...order].sort((a, b) => a - b),
		order,
	);
	eq(
		'…its six cells: 6 reflections and 3 pillar reflections, 3 pillars and 2 slopes, 6 deck cells',
		['water', 'behind', 'sorted'].map((b) => bands.filter((x) => x === b).length),
		[9, 5, 6],
	);
	const deckZ = 2.5 * CELL;
	const onDeck = propStageItems(BRIDGE_PROP_DEF, (id) => defs.get(id), docs, {
		x: deckZ,
		y: CELL / 2,
		character: 'fisherman',
		z: 6 * CELL,
	});
	const at = onDeck.findIndex((i) => 'kind' in i);
	eq('a stand-in on the deck draws after every deck cell', at, onDeck.length - 1);
	const under = propStageItems(BRIDGE_PROP_DEF, (id) => defs.get(id), docs, {
		x: deckZ,
		y: -CELL,
		character: 'fisherman',
		z: 0,
	});
	eq(
		'…on the ground behind it, before the cells in front of him',
		under
			.slice(under.findIndex((i) => 'kind' in i) + 1)
			.some((i) => !('kind' in i) && i.band === 'sorted'),
		true,
	);
}

// ---- 10. a ramp piece follows the collider -------------------------------------------------------
{
	const def = blank();
	makeProp(def);
	const piece = def.root.children.find((n) => n.id === 'piece')!;
	eq(
		'a root instance stands at a ramp’s foot',
		[setNodePropRamp(piece, 'near'), piece.propRamp],
		[true, 'near'],
	);
	dragColliderHandle(def, 'near', { x: CELL / 2 - 4 * CELL, y: CELL / 2 });
	const zone = { id: 'z', x: 0, y: 0, w: 6 * CELL, h: CELL, height: 4 };
	const stands = propPieces(def, zone, CELL).find((p) => p.id.startsWith('z:piece:'));
	eq(
		'…a near ramp dragged to 4: its cell −4 and its run 4',
		[stands?.cell, stands?.params.run],
		[-4, 4],
	);
	eq(
		'…kept by the save, a bad one dropped',
		[
			normalizePropDepths({ ...def.root }).children.find((n) => n.id === 'piece')?.propRamp,
			'propRamp' in
				(normalizePropDepths({
					...def.root,
					children: [{ ...piece, propRamp: 'middle' as never }],
				}).children[0] ?? {}),
		],
		['near', false],
	);
	eq(
		'…and back to its cell',
		[setNodePropRamp(piece, undefined), 'propRamp' in piece],
		[true, false],
	);
}

// ---- 9. painted pieces in the prop view -----------------------------------------------------------
{
	const SHEET = 'invisible_wall/salmons/manifests/atlas_manifest_S_Bridge.json';
	const defs = new Map(BUILTIN_LIBRARY_COMPONENTS.map((d) => [d.id, structuredClone(d)]));
	const water = structuredClone(defs.get('bridgePropWater')!);
	water.id = 'myWater';
	water.params = [
		...(water.params ?? []),
		{ key: 'tile', kind: 'image', default: `${SHEET}::wet` },
	];
	water.root.children = [
		{
			id: 'paint',
			label: 'Reflection',
			kind: 'sprite',
			x: 3,
			y: 12,
			assetKey: SHEET,
			region: 'plank',
			anchor: { x: 0.5, y: 0.5 },
			width: 96,
			tint: 0x88aaff,
			paramBindings: { region: 'tile' },
		},
		{
			id: 'grp',
			label: 'Group',
			kind: 'container',
			x: 10,
			y: 0,
			children: [{ id: 'clip', kind: 'flipbook', x: 1, y: 2, clipId: 'ripple' }],
		},
	];
	defs.set('myWater', water);
	const bridge = structuredClone(BRIDGE_PROP_DEF);
	bridge.root.children = bridge.root.children.map((c) =>
		c.label === 'Water' ? { ...c, componentId: 'myWater' } : c,
	);
	const items = propStageItems(
		bridge,
		(id) => defs.get(id),
		() => [],
	);
	const pictures = items.filter((i) => !('kind' in i) && i.picture);
	eq(
		'a painted water piece draws its sprite (its bound image) and its clip, per cell',
		[
			pictures.filter((i) => !('kind' in i) && i.picture?.kind === 'sprite').length,
			pictures.filter((i) => !('kind' in i) && i.picture?.kind === 'flipbook').length,
		],
		[6, 6],
	);
	const first = pictures[0] as Exclude<(typeof items)[number], { kind: 'standIn' }>;
	eq(
		'…the bound region, its anchor, size and tint',
		[first.picture?.ref, first.picture?.anchor, first.picture?.width, first.picture?.tint],
		[`${SHEET}::wet`, { x: 0.5, y: 0.5 }, 96, 0x88aaff],
	);
	const clip = pictures[1] as typeof first;
	eq(
		'…a clip inside a container at the container’s place plus its own',
		[clip.x - first.x, clip.y - first.y],
		[10 + 1 - 3, 2 - 12],
	);
}

// 9. who it stops and its footprints (design §10): the tree's card
{
	const tree = structuredClone(TREE_PROP_DEF);
	eq(
		'9. the seed tree is no bridge: no deck to edit, no overlay',
		[setPropSnap(tree, 0.25), propColliderOverlay(tree), propLengthValue(tree, 'near')],
		[false, undefined, 0],
	);
	eq(
		'9. its pieces',
		propPieceNodes(tree).map((n) => n.id),
		['treeProp-tree'],
	);
	eq('9. a character typed in a list, each once', characterList(' bear, salmon ,,bear'), [
		'bear',
		'salmon',
	]);
	setPropCharacters(tree, ['bear', 'fisherman', 'salmon']);
	eq('…the collider stops it too', compilePropShape(tree).characters, [
		'bear',
		'fisherman',
		'salmon',
	]);
	setPropCharacters(tree, []);
	eq('…none: the tree kind’s own', 'characters' in tree.prop!.collider, false);
	const i = addPropFootprint(tree);
	eq(
		'9. a second footprint, half a cell on the piece’s foot',
		[i, tree.prop!.collider.footprints![1]],
		[1, { node: 'treeProp-tree', x: -0.25, y: -0.25, w: 0.5, h: 0.5 }],
	);
	setPropFootprintBox(tree, 1, { x: -1, y: 0.5, w: 2, h: 0.33 });
	setPropFootprint(tree, 1, { characters: ['bear'] });
	eq('…moved, sized to tenths, its own characters', compilePropShape(tree).footprints![1], {
		x: -1,
		y: 0.5,
		w: 2,
		h: 0.3,
		at: { cell: 0 },
		characters: ['bear'],
	});
	addPropFootprint(tree);
	addPropFootprint(tree);
	eq('…at most four', [canAddPropFootprint(tree), addPropFootprint(tree)], [false, -1]);
	removePropFootprint(tree, 3);
	removePropFootprint(tree, 2);
	removePropFootprint(tree, 1);
	removePropFootprint(tree, 0);
	eq('…all removed: the field goes, and it compiles to its stamp', compilePropShape(tree), {
		from: { component: 'treeProp', version: 1 },
		zoneKind: 'tree',
	});
	eq(
		'9. the save keeps a tree’s collider as authored',
		normalizeProp(TREE_PROP_DEF.prop),
		TREE_PROP_DEF.prop,
	);
	eq(
		'…and refuses a bridge with no deck',
		normalizeProp({ ...TREE_PROP_DEF.prop, zoneKind: 'bridge' }),
		undefined,
	);
	const made = structuredClone(TREE_PROP_DEF);
	setPropZoneKind(made, 'bridge');
	eq(
		'9. a tree made a bridge gets today’s deck, and compiles (its footprint kept)',
		[propShapeErrors(made), compilePropShape(made).footprints?.length],
		[[], 1],
	);
	const pillars = structuredClone(BRIDGE_PROP_DEF);
	addPropFootprint(pillars, 'bridgeProp-pillars');
	eq(
		'9. a footprint on the bridge’s repeated pillars stands on every cell',
		compilePropShape(pillars).footprints?.[0].at,
		'each',
	);
	const edge = structuredClone(TREE_PROP_DEF);
	eq(
		'10. a tree’s forest clear edge: the default is unset',
		edge.prop?.collider.forestClear,
		undefined,
	);
	setPropForestClear(edge, 2);
	eq(
		'10. set to 2, saved and compiled as 2',
		[normalizeProp(edge.prop)?.collider.forestClear, compilePropShape(edge).forestClear],
		[2, 2],
	);
	setPropForestClear(edge, 9);
	eq('10. held to 4', edge.prop?.collider.forestClear, 4);
	setPropForestClear(edge, 1);
	eq(
		'10. back to 1 drops the field: the default compiles to nothing',
		[edge.prop?.collider.forestClear, compilePropShape(edge).forestClear],
		[undefined, undefined],
	);
	const bridgeEdge = structuredClone(BRIDGE_PROP_DEF);
	eq('10. a bridge takes no clear edge', setPropForestClear(bridgeEdge, 2), false);
}

console.log(`\n${failed ? '❌' : '✅'} component prop editor: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
