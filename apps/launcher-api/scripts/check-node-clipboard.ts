/**
 * Copy, cut, paste and duplicate in the Component Editor (`$lib/editor/nodeClipboard.ts`).
 *
 * Run: `pnpm --filter launcher-api run check:node-clipboard`
 *
 *  - a copy has fresh ids and names, its Align Targets follow it, and the original is untouched;
 *  - cut and pasted back, a node keeps its id, name and position;
 *  - where copies land: beside the selection, back in their container, never in a locked one;
 *  - in another component the params come along, and neither side's own params are taken over;
 *  - the workspace wires the four keys and the Outline menu, off in Animate and in a read-only one.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { ComponentDef, ComponentParam, LayoutNode } from 'engine-layout';
import {
	copyNodes,
	freeName,
	PASTE_OFFSET,
	pasteNodes,
	topLevelSelected,
	type NodeClipboard,
} from '../src/lib/editor/nodeClipboard';
import { removeNode } from '../src/routes/(app)/editor/layoutTree.client';

const rect = (id: string, extra: object = {}): LayoutNode =>
	({ id, kind: 'rect', x: 10, y: 20, width: 5, height: 5, color: 0, ...extra }) as LayoutNode;
const box = (id: string, children: LayoutNode[], extra: object = {}): LayoutNode =>
	({ id, kind: 'container', x: 0, y: 0, children, ...extra }) as LayoutNode;
const comp = (id: string, children: LayoutNode[], extra: Partial<ComponentDef> = {}) =>
	({
		id,
		name: id,
		version: 1,
		scope: 'project',
		category: 'ui',
		root: { id: `${id}_root`, kind: 'container', x: 0, y: 0, children },
		...extra,
	}) as ComponentDef & { root: { children: LayoutNode[] } };

let n = 0;
const mint = (): string => `new${++n}`;
const copy = (def: ComponentDef, ids: string[], opts = {}): NodeClipboard => {
	const clip = copyNodes(def, kids(def), ids, opts);
	assert.ok(clip);
	return clip;
};
const kids = (def: ComponentDef): LayoutNode[] => (def.root as { children: LayoutNode[] }).children;
const paste = (def: ComponentDef, clip: NodeClipboard, beside: string | null = null) =>
	pasteNodes(def, kids(def), clip, () => beside, mint);
const at = (def: ComponentDef, id: string): LayoutNode => {
	const walk = (list: LayoutNode[]): LayoutNode | undefined => {
		for (const node of list) {
			if (node.id === id) return node;
			const hit = node.kind === 'container' ? walk(node.children) : undefined;
			if (hit) return hit;
		}
	};
	const hit = walk(kids(def));
	assert.ok(hit, `no node ${id}`);
	return hit;
};

test('a selected child of a selected container is copied once', () => {
	const list = [box('b', [rect('a')]), rect('c')];
	assert.deepEqual(
		topLevelSelected(list, ['a', 'c', 'b']).map((x) => x.id),
		['b', 'c'],
	);
	assert.equal(copyNodes(comp('A', list), list, []), null);
});

test('a copy has its own ids and names, and the original is untouched', () => {
	const align = { id: 'l1', event: 'drag', action: { kind: 'align', target: 'knob' } };
	const def = comp('A', [
		box('slider', [rect('knob', { label: 'Knob' }), rect('hit', { on: [align] })], {
			label: 'Slider',
		}),
	]);
	const before = JSON.stringify(kids(def)[0]);
	const { ids } = paste(def, copy(def, ['slider']), 'slider');
	assert.equal(JSON.stringify(kids(def)[0]), before);
	const pasted = at(def, ids[0]) as LayoutNode & { children: LayoutNode[] };
	assert.equal(pasted.label, 'Slider 2');
	assert.equal(pasted.children[0].label, 'Knob 2');
	assert.notEqual(pasted.children[0].id, 'knob');
	const action = pasted.children[1].on?.[0].action;
	assert.equal(action?.kind === 'align' && action.target, pasted.children[0].id);
	assert.deepEqual([pasted.x, pasted.y], [PASTE_OFFSET, PASTE_OFFSET]);
	assert.deepEqual([pasted.children[0].x, pasted.children[0].y], [10, 20]);
});

test('names count up', () => {
	assert.equal(freeName('Title', new Set()), 'Title');
	assert.equal(freeName('Title', new Set(['Title', 'Title 2'])), 'Title 3');
	assert.equal(freeName('Reel 5', new Set(['Reel 5'])), 'Reel 6');
});

test('cut and pasted back, a node keeps its id, name, position and container', () => {
	const def = comp('A', [box('b', [rect('a', { label: 'Title' }), rect('z')])]);
	const clip = copy(def, ['a'], { cut: true });
	removeNode(kids(def), 'a');
	assert.deepEqual(paste(def, clip).ids, ['a']);
	const b = at(def, 'b') as LayoutNode & { children: LayoutNode[] };
	assert.deepEqual(
		b.children.map((x) => x.id),
		['z', 'a'],
	);
	assert.deepEqual([at(def, 'a').x, at(def, 'a').label], [10, 'Title']);
	const again = at(def, paste(def, clip).ids[0]);
	assert.deepEqual([again.x, again.label], [10 + PASTE_OFFSET, 'Title 2']);
});

test('each paste lands a step further', () => {
	const def = comp('A', [rect('a')]);
	const clip = copy(def, ['a']);
	const xs = [1, 2, 3].map(() => at(def, paste(def, clip).ids[0]).x);
	assert.deepEqual(
		xs,
		[1, 2, 3].map((i) => 10 + i * PASTE_OFFSET),
	);
});

test('copies go beside the selection in order; a duplicate beside its own original', () => {
	const def = comp('A', [rect('a'), rect('b'), box('g', [rect('c'), rect('d')])]);
	const { ids } = paste(def, copy(def, ['a', 'b']), 'c');
	const g = at(def, 'g') as LayoutNode & { children: LayoutNode[] };
	assert.deepEqual(
		g.children.map((x) => x.id),
		['c', ...ids, 'd'],
	);
	const dup = pasteNodes(def, kids(def), copy(def, ['a', 'd']), (id) => id, mint).ids;
	assert.equal(kids(def)[1].id, dup[0]);
	assert.equal(g.children.at(-1)?.id, dup[1]);
});

test('nothing lands in a locked container, and an engine-bound node stays at the top', () => {
	const def = comp('A', [
		box('locked', [rect('a')], { locked: true }),
		box('g', [rect('c')]),
		box('pot', [], { bind: { component: 'Pot' }, slotId: 's' }),
	]);
	const inLocked = paste(def, copy(def, ['a']), 'a').ids[0];
	assert.equal(kids(def).at(-1)?.id, inLocked);
	const home = paste(def, copy(def, ['a'])).ids[0];
	assert.equal(kids(def).at(-1)?.id, home);
	const pot = paste(def, copy(def, ['pot']), 'c').ids[0];
	assert.equal(kids(def).at(-1)?.id, pot);
	assert.equal('slotId' in at(def, pot), false);
});

const text = (key: string): LayoutNode =>
	rect('t', { paramBindings: { text: key }, valueBindings: [{ target: 'alpha', param: 'shade' }] });
const params: ComponentParam[] = [
	{ key: 'title', kind: 'string', default: 'Hi', author: true },
	{ key: 'shade', kind: 'number', default: 1 },
	{ key: 'unused', kind: 'number' },
];

test('a duplicate shares its original params, whatever this game sets them to', () => {
	const def = comp('A', [text('title')], { params: structuredClone(params) });
	const clip = copy(def, ['t'], { projectDefaults: { title: 'Ciao' } });
	const out = paste(def, clip);
	assert.deepEqual(out.addedParams, []);
	assert.equal(at(def, out.ids[0]).paramBindings?.text, 'title');
	assert.deepEqual(def.params, params);
});

test('in another component the params come along, once', () => {
	const from = comp('A', [text('title')], { params });
	const clip = copy(from, ['t'], { projectDefaults: { title: 'Ciao' } });
	const to = comp('B', []);
	const out = paste(to, clip);
	assert.deepEqual(out.addedParams, ['title', 'shade']);
	assert.deepEqual(to.params?.[0], { ...params[0], default: 'Ciao' });
	assert.equal(to.params?.[1].author, true);
	assert.notEqual(out.ids[0], 't');
	assert.equal(at(to, out.ids[0]).x, 10);
	assert.deepEqual(paste(to, clip).addedParams, []);
	assert.equal(to.params?.length, 2);
});

test('a different param of the same name is not taken over', () => {
	const from = comp('A', [text('title')], { params });
	const own: ComponentParam = { key: 'title', kind: 'string', default: 'Mine' };
	const to = comp('B', [], { params: [own] });
	const out = paste(to, copy(from, ['t']));
	assert.deepEqual(out.addedParams, ['title2', 'shade']);
	assert.deepEqual(to.params?.[0], own);
	assert.equal(at(to, out.ids[0]).paramBindings?.text, 'title2');
});

test('a carried rig param brings its bundle param, and keeps pointing at it', () => {
	const from = comp('A', [rect('t', { paramBindings: { defaultAnimation: 'clip' } })], {
		params: [
			{ key: 'clip', kind: 'spineAnimation', spineParam: 'rig' },
			{ key: 'rig', kind: 'spine', default: 'a' },
		],
	});
	const to = comp('B', [], { params: [{ key: 'rig', kind: 'spine', default: 'b' }] });
	assert.deepEqual(paste(to, copy(from, ['t'])).addedParams, ['clip', 'rig2']);
	assert.equal(to.params?.find((p) => p.key === 'clip')?.spineParam, 'rig2');
});

test('missing inputs and events are named', () => {
	const on = [
		{ id: 'l1', event: 'click', action: { kind: 'fire', input: 'go' } },
		{ id: 'l2', event: 'click', action: { kind: 'raise', event: 'done' } },
	];
	const from = comp('A', [rect('t', { on })]);
	assert.deepEqual(paste(comp('B', []), copy(from, ['t'])).missing, ['go', 'done']);
	const has = comp('C', [], { inputs: [{ id: 'go', kind: 'trigger' }], events: [{ id: 'done' }] });
	assert.deepEqual(paste(has, copy(from, ['t'])).missing, []);
});

test('the workspace wires it', () => {
	const src = readFileSync(
		new URL('../src/routes/(app)/editor/ComponentWorkspace.svelte', import.meta.url),
		'utf8',
	);
	const keys = src.slice(src.indexOf('function onClipboardKeyDown'));
	assert.match(keys, /isTypingTarget\(e\.target\) \|\| dialogQueue\.current/);
	assert.match(src, /clipboardWritable = \$derived\(treeEditable && !lease\.readOnly\)/);
	assert.match(src, /onClipboardKeyDown\(e\);\s*\}\}/);
	assert.match(src, /onPaste=\{clipboardWritable \?/);
	assert.match(src, /placeableComponents\(components, componentDraft\.id\)/);
});
