/**
 * Guard how the Scene / Component Editor splits a screen into DEPTH SEGMENTS, offline.
 *
 * Run: `pnpm --filter launcher-api run check:depth-segments`
 *
 * WHY. The editor draws each kind on its own surface (2D → rig → text → FX), so inside one stack a
 * rig always draws over every sprite, text over every rig, and an FX over all three. The game draws
 * one scene graph in outline order. `depthSegments` walks the tree in draw order and starts a new
 * stack at the first art whose surface is LOWER than art already in the current stack (a sprite
 * after a rig, text or FX; a rig after text or FX; text after FX), which puts that art back above
 * it. A wrong split is invisible in a build: too few segments and a rig, text or FX covers art the
 * game draws over it, too many and a screen spends surfaces it does not need.
 *
 * Load-bearing rules:
 *
 *  1. **A screen whose art already runs bottom-to-top (2D, then rigs, then text, then FX) is ONE
 *     segment keyed by the scene id**, so its surfaces and report keys are exactly what they were
 *     before segments existed.
 *  2. **Only art on a LOWER surface splits.** Art on the same or a higher surface shares the
 *     segment: consecutive FX, sprite then rig, rig then text, and an FX that ends the outline adds
 *     none. The surface comes from the art the renderers resolve: a coded text anchor is text, a
 *     bound anchor or part whose stand-in is a rig is a rig (at the top of the screen, or inside an
 *     instance whose def declares a rig param), a reel board with rig symbols spans 2D and rig.
 *  3. **The split reaches inside groups and nested components.** An FX under a piece's art INSIDE
 *     a placed component (the reported case) splits that component across two segments, and every
 *     node's segment is recorded by its id path, so the renderers draw each piece on its own.
 *  4. **A group or resolvable component draws only its children**, so on its own it never splits;
 *     a bound anchor (preview or part skin) and a missing component's placeholder are art.
 *  5. **The id-path key tells placements apart, and the canvas unions what they report.** The live
 *     FX overlay keys each placed copy of a component by it (a top-level node's key is its own id),
 *     and the placements of one part can land in different segments, each its own overlay, so the
 *     canvas folds their spread reports into one box per node id.
 *  6. **HUD screens split like game screens.** The canvas draws every shown screen as its own
 *     group through this split (`drawnScreenLayers`): the game screens, then the HUD screens above
 *     them, each in layer-list order. A HUD sprite listed after a HUD rig or text draws over it, as
 *     the game draws it; a separate HUD path once put every HUD rig and text over every HUD sprite.
 */
import type { ComponentDef, LayoutNode, Scene } from 'engine-layout';

import {
	depthKey,
	depthSegmentOf,
	depthSegments,
	drawnScreenLayers,
	inDepthSlice,
	type DepthArt,
	mergeSpreadBoxes,
} from '../src/routes/(app)/editor/editorCanvas.helpers';

let fails = 0;
const check = (name: string, ok: boolean): void => {
	if (!ok) {
		fails++;
		console.error('FAIL:', name);
	}
};

const sprite = (id: string): LayoutNode => ({ kind: 'sprite', id, x: 0, y: 0, assetKey: id });
const fx = (id: string): LayoutNode => ({ kind: 'effect', id, x: 0, y: 0, effectId: id });
const rig = (id: string): LayoutNode => ({ kind: 'spine', id, x: 0, y: 0, assetKey: id });
const text = (id: string): LayoutNode => ({ kind: 'text', id, x: 0, y: 0, text: id });
const group = (id: string, children: LayoutNode[]): LayoutNode => ({
	kind: 'container',
	id,
	x: 0,
	y: 0,
	children,
});
const instance = (id: string, componentId: string): LayoutNode => ({
	kind: 'componentInstance',
	id,
	x: 0,
	y: 0,
	componentId,
});
const def = (id: string, children: LayoutNode[]): ComponentDef => ({
	id,
	name: id,
	version: 1,
	scope: 'project',
	category: 'scenery',
	root: { kind: 'container', id: `${id}_root`, x: 0, y: 0, children },
});

const scene = (nodes: LayoutNode[]): Scene => ({ id: 's', name: 's', nodes });
const defs = new Map<string, ComponentDef>([
	['glowOnly', def('glowOnly', [fx('g1'), fx('g2')])],
	['badge', def('badge', [sprite('b1'), fx('b2')])],
	// The reported shape: a pot piece whose glow sits UNDER its art.
	['piece', def('piece', [fx('glow'), sprite('art')])],
	['loop', def('loop', [fx('lf'), instance('again', 'loop')])],
	['rigOnly', def('rigOnly', [rig('r')])],
	['spriteOnly', def('spriteOnly', [sprite('s')])],
	['rigThenArt', def('rigThenArt', [rig('r'), sprite('over')])],
	['outer', def('outer', [sprite('under'), instance('inner', 'rigThenArt')])],
	[
		'visual',
		{
			...def('visual', [{ ...group('show', []), bind: { component: 'rigVisual' } }, sprite('cap')]),
			params: [{ key: 'rig', kind: 'spine', label: 'Rig', default: 'authored' }],
		},
	],
	[
		'plainVisual',
		def('plainVisual', [{ ...group('show', []), bind: { component: 'rigVisual' } }, sprite('cap')]),
	],
	['card', def('card', [sprite('cardArt'), text('title')])],
	['plainCard', def('plainCard', [sprite('cardArt')])],
	['rigCard', def('rigCard', [rig('cardRig')])],
	[
		'reveal',
		def('reveal', [
			{ ...group('ride', []), bind: { component: 'FreeSpinIntroSymbolReveal' } },
			sprite('cap'),
		]),
	],
]);
const repeater = (id: string, componentId: string, counted = false): LayoutNode => ({
	kind: 'repeater',
	id,
	x: 0,
	y: 0,
	source: counted ? '' : 'items',
	componentId,
	layout: { direction: 'row', gap: 0 },
	...(counted ? { count: { preview: 3 } } : {}),
});
/** Each segment's top-level node ids, `|` between segments. */
const split = (nodes: LayoutNode[]): string =>
	depthSegments(scene(nodes), defs)
		.map((seg) => seg.nodes.map((n) => n.id).join(','))
		.join('|');

// 1. One segment, keyed by the scene id, whenever nothing is drawn after an FX.
const plain = depthSegments(scene([sprite('bg'), text('t'), fx('glow')]), defs);
check('FX last ⇒ one segment', plain.length === 1);
check('the one segment is keyed by the scene id', plain[0].key === 's');
check('the one segment is whole', plain[0].whole);
check('no FX ⇒ one segment', split([sprite('a'), text('b')]) === 'a,b');
check('sprite then rig ⇒ one segment', split([sprite('a'), rig('b')]) === 'a,b');
check('rig then text ⇒ one segment', split([rig('a'), text('b')]) === 'a,b');
check(
	'every surface in order ⇒ one segment',
	split([sprite('a'), rig('b'), text('c'), fx('d')]) === 'a,b,c,d',
);
check('an empty screen is one empty segment', split([]) === '');

// 2. Other art after an FX starts a new segment; FX runs and a trailing FX do not.
check(
	'art after an FX splits',
	split([sprite('bg'), fx('glow'), sprite('frame')]) === 'bg,glow|frame',
);
check(
	'consecutive FX share a segment',
	split([sprite('bg'), fx('f1'), fx('f2'), text('t')]) === 'bg,f1,f2|t',
);
check(
	'each FX followed by art splits again',
	split([fx('f1'), sprite('a'), fx('f2'), sprite('b'), fx('f3')]) === 'f1|a,f2|b,f3',
);
const two = depthSegments(scene([sprite('bg'), fx('glow'), sprite('frame')]), defs);
check('later segments are keyed <sceneId>#seg<i>', two[1]?.key === 's#seg1');
check(
	'a split screen has no whole segment',
	two.every((seg) => !seg.whole),
);
check(
	'every segment names its scene',
	two.every((seg) => seg.sceneId === 's'),
);
check(
	'segments are indexed in order',
	two.every((seg, i) => seg.index === i),
);

// 2b. A rig or text ahead of art on a lower surface splits too, as an FX does.
check('a sprite after a rig splits', split([rig('r'), sprite('s')]) === 'r|s');
check('a sprite after text splits', split([text('t'), sprite('s')]) === 't|s');
check('a rig after text splits', split([text('t'), rig('r')]) === 't|r');
check('text after an FX splits', split([fx('f'), text('t')]) === 'f|t');
check(
	'a component after a rig splits at its art',
	split([instance('c1', 'spriteOnly'), rig('r'), instance('c2', 'spriteOnly'), sprite('top')]) ===
		'c1,r,c2|c2,top',
);
check(
	'a sprite after a component holding a rig splits',
	split([instance('c', 'rigOnly'), sprite('over')]) === 'c|over',
);
check(
	'a rig under art inside a component splits the component',
	split([instance('c', 'rigThenArt')]) === 'c|c',
);
const nested = depthSegments(scene([instance('o', 'outer')]), defs);
check(
	'a rig under art inside a NESTED component splits it at that art',
	nested.length === 2 &&
		depthSegmentOf(nested[0].segmentOf, ['o', 'under']) === 0 &&
		depthSegmentOf(nested[0].segmentOf, ['o', 'inner', 'r']) === 0 &&
		depthSegmentOf(nested[0].segmentOf, ['o', 'inner', 'over']) === 1,
);
check(
	'a coded text anchor splits like text',
	split([
		{ ...group('hud', []), bind: { component: 'balance' }, preview: { style: 'text' } },
		sprite('s'),
	]) === 'hud|s',
);
const rigArt: DepthArt = {
	params: {},
	instanceParams: (n, d) => ({
		...Object.fromEntries((d.params ?? []).map((p) => [p.key, p.default])),
		...n.params,
	}),
	// A rig-skinned anchor resolves to a rig only where the renderers try it: at the top of the screen
	// (no bundle) or under an instance with an authored rig bundle — never inside a plain group.
	anchorIsRig: (n, rigBundle) =>
		n.bind?.component === 'rigVisual' && (rigBundle === undefined || rigBundle === 'authored'),
	reelRigs: false,
	cardParams: (d) => Object.fromEntries((d.params ?? []).map((p) => [p.key, p.default])),
};
const splitArt = (nodes: LayoutNode[]): string =>
	depthSegments(scene(nodes), defs, undefined, rigArt)
		.map((seg) => seg.nodes.map((n) => n.id).join(','))
		.join('|');
check(
	'a bound anchor whose stand-in is a rig splits the sprite after it',
	splitArt([{ ...group('show', []), bind: { component: 'rigVisual' } }, sprite('s')]) === 'show|s',
);
check(
	'…but without the resolved art it draws on the 2D canvas',
	split([{ ...group('show', []), bind: { component: 'rigVisual' } }, sprite('s')]) === 'show,s',
);
check(
	'a rig-skinned part inside an instance with a rig param splits its art after it',
	splitArt([instance('v', 'visual')]) === 'v|v',
);
check(
	'…and an instance with no rig param draws that part on the 2D canvas',
	splitArt([instance('v', 'plainVisual')]) === 'v',
);
check(
	'a bound rig anchor inside a plain group at screen level draws on the 2D canvas',
	splitArt([
		group('g', [{ ...group('show', []), bind: { component: 'rigVisual' } }]),
		sprite('s'),
	]) === 'g,s',
);
check(
	'a bone rider inside an instance ranks as a rig',
	splitArt([instance('r', 'reveal')]) === 'r|r',
);
check(
	'…and without the resolved art it draws on the 2D canvas',
	split([instance('r', 'reveal')]) === 'r',
);
const board: LayoutNode = {
	kind: 'reelGrid',
	id: 'board',
	x: 0,
	y: 0,
	reels: 5,
	rows: 3,
	cellSize: 100,
};
const reels = depthSegments(scene([board, sprite('frame')]), defs, undefined, {
	...rigArt,
	reelRigs: true,
});
check(
	'a reel board with rig symbols spans 2D and rig, so the frame after it splits off',
	reels.map((seg) => seg.nodes.map((n) => n.id).join(',')).join('|') === 'board|frame' &&
		depthSegmentOf(reels[0].segmentOf, ['frame']) === 1,
);
check(
	'…and a reel board with no rig symbols keeps the frame in its segment',
	splitArt([board, sprite('frame')]) === 'board,frame',
);

// 2c. A repeater's cards draw their text on the text layer, and a count repeater's rigs on the rig
// layer, so art after the repeater draws over them only in a new segment.
check(
	'a sprite after a repeater with text cards splits',
	split([repeater('shop', 'card'), sprite('s')]) === 'shop|s',
);
check(
	'…and a repeater whose cards are plain art does not',
	split([repeater('shop', 'plainCard'), sprite('s')]) === 'shop,s',
);
check(
	'a sprite after a count repeater of rig cards splits',
	split([repeater('pips', 'rigCard', true), sprite('s')]) === 'pips|s',
);
check(
	"…but a source repeater draws its cards' rigs on the 2D canvas",
	split([repeater('list', 'rigCard'), sprite('s')]) === 'list,s',
);
check(
	'text after a repeater with text cards shares the segment',
	split([repeater('shop', 'card'), text('t')]) === 'shop,t',
);

// 3. The split reaches inside: an FX under art in a nested component or a group.
const pot = depthSegments(scene([sprite('bg'), instance('pot', 'piece'), sprite('frame')]), defs);
check(
	'an FX under art inside a component splits the component',
	split([sprite('bg'), instance('pot', 'piece'), sprite('frame')]) === 'bg,pot|pot,frame',
);
check(
	"the component's FX is in the first segment",
	depthSegmentOf(pot[0].segmentOf, ['pot', 'glow']) === 0,
);
check(
	"the component's art after it is in the next",
	depthSegmentOf(pot[0].segmentOf, ['pot', 'art']) === 1,
);
check('art after the component follows it', depthSegmentOf(pot[0].segmentOf, ['frame']) === 1);
check(
	'a path the split never visited draws with its nearest ancestor',
	depthSegmentOf(pot[0].segmentOf, ['pot', 'art', 'card0']) === 1,
);
check(
	'a slice keeps only its own segment',
	inDepthSlice({ segmentOf: pot[0].segmentOf, index: 1 }, ['pot', 'art']) &&
		!inDepthSlice({ segmentOf: pot[0].segmentOf, index: 1 }, ['pot', 'glow']),
);
check('no slice keeps everything', inDepthSlice(null, ['pot', 'glow']));
check(
	'an FX under art inside a group splits the group',
	split([group('g', [fx('a'), sprite('b')]), sprite('c')]) === 'g|g,c',
);
check(
	'an FX under art inside a part splits the part',
	split([{ ...group('part', [fx('a'), sprite('b')]), bind: { component: 'potMeter' } }]) ===
		'part|part',
);
check(
	'a group holding an FX makes its segment an FX one',
	split([group('g', [sprite('in'), fx('inFx')]), sprite('after')]) === 'g|after',
);

// 4. Groups and components draw only their children; anchors and missing defs are art.
check(
	'a group of FX only does not split from the FX before it',
	split([fx('f'), group('g', [fx('x'), fx('y')]), sprite('after')]) === 'f,g|after',
);
check(
	'a component of FX only does not split from the FX before it',
	split([fx('f'), instance('i', 'glowOnly'), sprite('after')]) === 'f,i|after',
);
check(
	'a component with art after an FX splits at its art',
	split([fx('f'), instance('i', 'badge'), sprite('after')]) === 'f,i|i|after',
);
check(
	'a bound anchor draws its own preview, so it splits like art',
	split([fx('f'), { ...group('hud', []), bind: { component: 'balance' } }]) === 'f|hud',
);
check(
	'an empty group after an FX draws nothing, so it does not split',
	split([fx('f'), group('g', []), sprite('after')]) === 'f,g|after',
);
check(
	'a missing component def splits like art',
	split([fx('f'), instance('i', 'missing')]) === 'f|i',
);
check(
	'a component that contains itself stops, and its placeholder splits like art',
	split([instance('l', 'loop')]) === 'l|l',
);

// 5. The id-path key tells placements apart, and the canvas unions what they report.
check("a top-level node's id-path key is its own id", depthKey(['f']) === 'f');
const pots = ['p1', 'p2', 'p3'];
const potSplit = depthSegments(scene(pots.map((id) => instance(id, 'piece'))), defs)[0].segmentOf;
check(
	'three placements of one part get three keys, each in its own segment',
	pots.map((id) => potSplit.get(depthKey([id, 'glow']))).join(',') === '0,1,2',
);
const merged = mergeSpreadBoxes([
	new Map([['glow', { x: -10, y: -20, w: 20, h: 20 }]]),
	new Map([
		['glow', { x: -30, y: -5, w: 20, h: 40 }],
		['other', { x: 0, y: 0, w: 1, h: 1 }],
	]),
	new Map([['glow', { x: 0, y: -10, w: 25, h: 10 }]]),
]);
check(
	"…so the canvas folds each segment's report for that part into one box enclosing all three",
	JSON.stringify(merged.get('glow')) === JSON.stringify({ x: -30, y: -20, w: 55, h: 55 }) &&
		JSON.stringify(merged.get('other')) === JSON.stringify({ x: 0, y: 0, w: 1, h: 1 }),
);

// 6. HUD screens split like game screens, and the canvas draws them through the split.
const hudScreen: Scene = {
	id: 'hudBar',
	name: 'HUD bar',
	nodes: [sprite('plaque'), instance('spin', 'rigOnly'), text('readout'), sprite('crowd')],
};
const hudSegs = depthSegments(hudScreen, defs);
check(
	'a HUD sprite after a rig and text splits into a segment above them',
	hudSegs.map((seg) => seg.nodes.map((n) => n.id).join(',')).join('|') ===
		'plaque,spin,readout|crowd',
);
check(
	'HUD segments are keyed like any screen',
	hudSegs.map((seg) => seg.key).join(',') === 'hudBar,hudBar#seg1',
);
check(
	'the rig inside the HUD component stays in the first segment, under the later sprite',
	depthSegmentOf(hudSegs[0].segmentOf, ['spin', 'r']) === 0 &&
		depthSegmentOf(hudSegs[0].segmentOf, ['crowd']) === 1,
);
const screenList: Scene[] = [
	{ id: 'background', name: 'bg', nodes: [] },
	hudScreen,
	{ id: 'baseGame', name: 'base', nodes: [] },
	{ id: 'hud_extra', name: 'extra', nodes: [rig('r'), sprite('top')] },
	{ id: 'hudCorners', name: 'corners', nodes: [] },
	{ id: 'hud_off', name: 'off', nodes: [] },
	{ id: 'bonus', name: 'bonus', nodes: [] },
];
const layers = drawnScreenLayers(screenList, new Set(['hud_off', 'bonus']));
check(
	'the canvas draws the game screens, then the HUD screens above them, each in list order',
	[...layers.game, ...layers.hud].map((s) => s.id).join(',') ===
		'background,baseGame,hudBar,hud_extra,hudCorners',
);
check(
	'every drawn HUD screen goes through the split',
	layers.hud.map((s) => depthSegments(s, defs).length).join(',') === '2,2,1',
);

if (fails > 0) {
	console.error(`\ncheck:depth-segments — ${fails} failure(s)`);
	process.exit(1);
}
console.log('check:depth-segments — OK');
