import {
	boundComponentTileImage,
	type ComponentDef,
	type LayoutNode,
	type Scene,
	type TextStyle,
} from 'engine-layout';
import { ownerKey, type RepaintModel, type RepaintPiece } from './repaint';
import {
	DEFAULT_TEXT_SIZE,
	LOOK_KEYS,
	fittedSize,
	strokeWidth,
	styledWith,
	type FontLook,
} from './repaintFonts';

/**
 * Putting repainted art on a game's nodes (ADR-0016 §4). Pure: the server writes the repaint copy
 * with it, and the original game on Apply.
 *
 * Only a node's ART changes, or how its words are drawn. Its id, name, place, box, opacity, listeners, bindings and timeline
 * keys are the ones it has, so a dressed button presses, moves and lights up as before. A piece
 * whose new art was taken away goes back to what the original game draws there.
 */

/** A piece's new picture, as `<asset key>::<region>`. */
export type RepaintTiles = ReadonlyMap<string, string>;

export interface DressInput {
	/** The pieces of the ORIGINAL game, which name what is dressed. */
	model: RepaintModel;
	tiles: RepaintTiles;
	/** How a piece's words are drawn. */
	fonts: ReadonlyMap<string, FontLook>;
	/** Pieces dressed earlier: one with no tile or font any more is put back. */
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

/** The bindings that colour a shape and a picture. */
const COLOUR_BINDINGS = ['color', 'tint'] as const;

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

/** `node`'s bindings with its colour bound as `colour` says; the rest are its author's. */
function bindColour(node: Loose, colour: Loose): Loose {
	const bindings = take((node.paramBindings ?? {}) as Loose, colour, COLOUR_BINDINGS);
	const next: Loose = { ...node, paramBindings: bindings };
	if (!Object.keys(bindings).length) delete next.paramBindings;
	return next;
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
	const { color } = (before.paramBindings ?? {}) as Loose;
	// The colour the game gives a shape goes over its picture.
	return (color ? bindColour(next, { tint: color }) : next) as unknown as LayoutNode;
}

function undressNode(node: LayoutNode, original: LayoutNode): LayoutNode {
	const before = original as unknown as Loose;
	const next = take(node as unknown as Loose, before, ART_KEYS);
	if (!original.anchor && isCentre(next.anchor)) delete next.anchor;
	const bindings = (before.paramBindings ?? {}) as Loose;
	return (bindings.color ? bindColour(next, bindings) : next) as unknown as LayoutNode;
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
	return patchOverrides(next, original, tile ? { [key]: tile } : {}, [key]);
}

type TextLayoutNode = LayoutNode & { kind: 'text' };

/** `node`'s words drawn with `look`, or as the original has them. */
function dressText(node: TextLayoutNode, original: TextLayoutNode, look?: FontLook): LayoutNode {
	const bound = (original as { paramBindings?: Record<string, string> }).paramBindings ?? {};
	// A glow in a colour the game picks says something, a rarity for one: it stays.
	const keys = LOOK_KEYS.filter((k) => k !== 'dropShadow' || !bound['style.dropShadow.color']);
	const base = original.style ?? {};
	const restyle = (
		now: TextStyle | undefined,
		was: TextStyle,
		full: TextStyle,
		only: readonly string[],
	) => {
		const to = look ? styledWith(full, look) : was;
		return take((now ?? {}) as Loose, to as Loose, only) as TextStyle;
	};
	const next = { ...node, style: restyle(node.style, base, base, keys) };
	if (!original.style && !Object.keys(next.style).length) delete (next as Loose).style;
	// What a screen shape sets by itself would otherwise keep the old look there.
	for (const [layout, was] of Object.entries(original.overrides ?? {})) {
		const own = was?.style as TextStyle | undefined;
		const set = keys.filter((k) => own?.[k] !== undefined);
		if (!own || !set.length) continue;
		const overrides = (next.overrides ?? {}) as Record<string, { style?: TextStyle }>;
		const style = restyle(overrides[layout]?.style, own, { ...base, ...own }, set);
		next.overrides = {
			...overrides,
			[layout]: { ...overrides[layout], style },
		} as typeof next.overrides;
	}
	return next;
}

/** The same for words that a placement's params style. */
function dressTextParams(node: Placed, original: Placed, piece: RepaintPiece, look?: FontLook) {
	const { key, text = {} } = piece.param!;
	const size = piece.art?.kind === 'text' ? piece.art.style.fontSize! : DEFAULT_TEXT_SIZE;
	const before = original.params ?? {};
	const params = take(node.params ?? {}, before, [key, ...Object.values(text)]);
	const set: Loose = {};
	if (look) {
		set[key] = look.font;
		// The coded parts know these two weights only.
		if (text.weight && (look.weight === 'normal' || look.weight === 'bold')) {
			set[text.weight] = look.weight;
		}
		const fitted = fittedSize(size, look);
		if (text.size && fitted !== size) set[text.size] = fitted;
		if (look.colours) {
			if (text.fill) set[text.fill] = look.fill;
			if (text.strokeWidth && (look.stroke || before[text.strokeWidth])) {
				set[text.strokeWidth] = strokeWidth(size, look);
				if (text.strokeColor && look.stroke) set[text.strokeColor] = look.stroke.color;
			}
		}
	}
	const next = withParams(node, { ...params, ...set });
	return patchOverrides(next, original, set, [key, ...Object.values(text)]);
}

/** Params a screen shape sets by itself, following `set`, or back to the original's. */
function patchOverrides(node: LayoutNode, original: Placed, set: Loose, keys: readonly string[]) {
	const patched: Loose = { ...node.overrides };
	let changed = false;
	for (const [layout, was] of Object.entries(original.overrides ?? {})) {
		const own = was?.params as Loose | undefined;
		const held = keys.filter((k) => own?.[k] !== undefined);
		if (!own || !held.length) continue;
		const now = (patched[layout] ?? {}) as { params?: Loose };
		const values = Object.fromEntries(held.map((k) => [k, set[k] ?? own[k]]));
		patched[layout] = { ...now, params: { ...now.params, ...values } };
		changed = true;
	}
	return changed ? ({ ...node, overrides: patched } as LayoutNode) : node;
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
	const { model, tiles, fonts, from, to } = input;
	const refs = new Set([...tiles.keys(), ...fonts.keys(), ...input.dressed]);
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
			const look = fonts.get(piece.ref);
			if (piece.param?.text) {
				next = dressTextParams(next as Placed, was as Placed, piece, look);
			} else if (piece.param) next = dressPlacement(next as Placed, was as Placed, piece, tile);
			else if (piece.art?.kind === 'text') {
				if (was.kind === 'text' && next.kind === 'text') next = dressText(next, was, look);
			} else if (was.kind !== 'rect' && was.kind !== 'sprite') continue;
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
