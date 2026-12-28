import {
	boundComponentTileImage,
	type ComponentDef,
	type LayoutNode,
	type Scene,
} from 'engine-layout';
import { ownerKey, type RepaintModel, type RepaintPiece } from './repaint';

/**
 * Putting repainted art on a game's nodes (ADR-0016 §4). Pure: the server writes the repaint copy
 * with it, and the original game on Apply.
 *
 * Only a node's ART changes. Its id, name, place, box, opacity, listeners, bindings and timeline
 * keys are the ones it has, so a dressed button presses, moves and lights up as before. A piece
 * whose new art was taken away goes back to what the original game draws there.
 */

/** A piece's new picture, as `<asset key>::<region>`. */
export type RepaintTiles = ReadonlyMap<string, string>;

export interface DressInput {
	/** The pieces of the ORIGINAL game, which name what is dressed. */
	model: RepaintModel;
	tiles: RepaintTiles;
	/** Pieces dressed earlier: one with no tile any more is put back. */
	dressed: readonly string[];
	/** The original's storage folder and the dressed project's, each with its trailing slash. */
	from: string;
	to: string;
	/** `<owner>/<node id>` of nodes that keep the art they have. */
	skip?: ReadonlySet<string>;
}

/** What draws a rect or a sprite. Everything else on the node belongs to its author. */
const ART_KEYS = [
	'kind',
	'assetKey',
	'region',
	'slice',
	'keepAspect',
	'boxFit',
	'tint',
	'color',
	'borderRadius',
	'borderWidth',
	'borderColor',
	'fillAlpha',
] as const;

type Loose = Record<string, unknown>;
type Placed = LayoutNode & { params?: Loose };

const WHITE = 0xffffff;
const isCentre = (v: unknown) => {
	const p = v as { x?: number; y?: number } | undefined;
	return p?.x === 0.5 && p?.y === 0.5;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** `target` with `keys` as `source` has them; a key `source` lacks is removed. */
function take(target: Loose, source: Loose, keys: readonly string[]): Loose {
	const next = { ...target };
	for (const key of keys) {
		if (source[key] === undefined) delete next[key];
		else next[key] = source[key];
	}
	return next;
}

function moveRoot<T>(value: T, from: string, to: string): T {
	if (typeof value === 'string') {
		return (value.startsWith(from) ? to + value.slice(from.length) : value) as T;
	}
	if (Array.isArray(value)) return value.map((v) => moveRoot(v, from, to)) as T;
	if (value && typeof value === 'object') {
		return Object.fromEntries(
			Object.entries(value).map(([k, v]) => [k, moveRoot(v, from, to)]),
		) as T;
	}
	return value;
}

/** The node drawing `tile` where the original drew its shape or picture. */
function dressNode(node: LayoutNode, original: LayoutNode, tile: string): LayoutNode {
	const [assetKey, region] = tile.split('::');
	const before = original as unknown as Loose;
	const next = take(node as unknown as Loose, before, ART_KEYS);
	for (const key of ['color', 'borderRadius', 'borderWidth', 'borderColor', 'fillAlpha']) {
		delete next[key];
	}
	// The new art carries its own colours, and is painted whole at the node's proportions.
	delete next.tint;
	delete next.slice;
	Object.assign(next, { kind: 'sprite', assetKey, region });
	// A shape hangs from its centre when nothing says so, a picture from its corner.
	if (original.kind === 'rect') next.anchor ??= { x: 0.5, y: 0.5 };
	return next as unknown as LayoutNode;
}

function undressNode(node: LayoutNode, original: LayoutNode): LayoutNode {
	const next = take(node as unknown as Loose, original as unknown as Loose, ART_KEYS);
	if (!original.anchor && isCentre(next.anchor)) delete next.anchor;
	return next as unknown as LayoutNode;
}

/** The params a coded part needs beside its picture: its own box, and no colour over it. */
function codedParams(piece: RepaintPiece): Loose {
	const { coded } = piece.param ?? {};
	if (!coded) return {};
	const tile = boundComponentTileImage(coded);
	if (!tile) return { tint: WHITE };
	return {
		...(tile.widthParam ? { [tile.widthParam]: piece.width } : {}),
		...(tile.heightParam ? { [tile.heightParam]: piece.height } : {}),
		...(tile.tintParam ? { [tile.tintParam]: WHITE } : {}),
	};
}

function withParams(node: Placed, params: Loose): LayoutNode {
	const next = { ...node, params } as Placed;
	if (!Object.keys(params).length) delete next.params;
	return next;
}

function dressPlacement(node: Placed, original: Placed, piece: RepaintPiece, tile?: string) {
	const { key } = piece.param!;
	const extra = codedParams(piece);
	const base = take(node.params ?? {}, original.params ?? {}, [key, ...Object.keys(extra)]);
	const params = tile ? { ...base, [key]: tile, ...extra } : base;
	const next = withParams(node, params);
	// A screen shape with a picture of its own would keep showing the old art.
	const overrides = Object.entries(original.overrides ?? {}).filter(
		([, o]) => o?.params?.[key] !== undefined,
	);
	if (!overrides.length) return next;
	const patched: Loose = { ...next.overrides };
	for (const [layout, was] of overrides) {
		const now = (patched[layout] ?? {}) as { params?: Loose };
		patched[layout] = { ...now, params: { ...now.params, [key]: tile ?? was!.params![key] } };
	}
	return { ...next, overrides: patched } as LayoutNode;
}

function indexNodes(nodes: readonly LayoutNode[], out = new Map<string, LayoutNode>()) {
	for (const node of nodes) {
		out.set(node.id, node);
		if (node.kind === 'container') indexNodes(node.children, out);
	}
	return out;
}

/** `nodes` of the screen or component `owner`, dressed; the same array when nothing changed. */
function dressOwner(
	owner: string,
	nodes: LayoutNode[],
	originals: readonly LayoutNode[],
	input: DressInput,
): LayoutNode[] {
	const { model, tiles, from, to } = input;
	const refs = new Set([...tiles.keys(), ...input.dressed]);
	const byNode = new Map<string, RepaintPiece[]>();
	for (const ref of refs) {
		const piece = model.pieces.get(ref);
		if (!piece) continue;
		const at = piece.param?.placement ?? `${ownerKey(piece.owner)}/${piece.nodeId}`;
		if (!at.startsWith(`${owner}/`) || input.skip?.has(at)) continue;
		const id = at.slice(owner.length + 1);
		byNode.set(id, [...(byNode.get(id) ?? []), piece]);
	}
	if (!byNode.size) return nodes;
	const before = indexNodes(originals);

	const visit = (node: LayoutNode): LayoutNode => {
		let next = node;
		const original = before.get(node.id);
		for (const piece of (original && byNode.get(node.id)) ?? []) {
			const was = moveRoot(original!, from, to);
			const tile = tiles.get(piece.ref);
			if (piece.param) next = dressPlacement(next as Placed, was as Placed, piece, tile);
			else if (was.kind !== 'rect' && was.kind !== 'sprite') continue;
			// Someone made something else of it on the copy: theirs.
			else if (next.kind !== 'rect' && next.kind !== 'sprite') continue;
			else next = tile ? dressNode(next, was, tile) : undressNode(next, was);
		}
		if (next.kind === 'container') {
			const children = visitAll(next.children);
			if (children !== next.children) next = { ...next, children };
		}
		return same(next, node) ? node : next;
	};
	const visitAll = (list: LayoutNode[]): LayoutNode[] => {
		const out = list.map(visit);
		return out.some((n, i) => n !== list[i]) ? out : list;
	};
	return visitAll(nodes);
}

/** The screens as they are now, with their pieces dressed; the same array when nothing changed. */
export function dressScenes(
	scenes: Scene[],
	originals: readonly Scene[],
	input: DressInput,
): Scene[] {
	const out = scenes.map((scene) => {
		const original = originals.find((s) => s.id === scene.id);
		if (!original) return scene;
		const nodes = dressOwner(
			ownerKey({ kind: 'screen', id: scene.id }),
			scene.nodes,
			original.nodes,
			input,
		);
		return nodes === scene.nodes ? scene : { ...scene, nodes };
	});
	return out.some((s, i) => s !== scenes[i]) ? out : scenes;
}

/** `def` with its pieces dressed; the same object when nothing changed. */
export function dressComponent(
	def: ComponentDef,
	original: ComponentDef,
	input: DressInput,
): ComponentDef {
	const { children } = def.root;
	const next = dressOwner(
		ownerKey({ kind: 'component', id: def.id }),
		children,
		original.root.children,
		input,
	);
	return next === children ? def : { ...def, root: { ...def.root, children: next } };
}

/** The components whose defs `refs` touch. */
export function dressedComponents(model: RepaintModel, refs: Iterable<string>): string[] {
	const ids = new Set<string>();
	for (const ref of refs) {
		const piece = model.pieces.get(ref);
		if (!piece) continue;
		const at = piece.param?.placement ?? ownerKey(piece.owner) + '/';
		const [, id] = /^component:([^/]+)\//.exec(at) ?? [];
		if (id) ids.add(id);
	}
	return [...ids];
}
