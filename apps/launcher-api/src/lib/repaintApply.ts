import type { LayoutNode } from 'engine-layout';
import { fontOf, repaintElements, type RepaintDoc, type RepaintModel } from './repaint';
import type { AppliedCards } from './repaintCards';
import type { FontLook } from './repaintFonts';
import { pickOf, type RepaintPaint } from './repaintPaint';

/**
 * What a repaint changed on the ORIGINAL game (ADR-0016 §5), kept node by node so it can be taken
 * off again. Pure.
 *
 * A node's entry lists only the values Apply changed. The entry counts while the node still holds
 * all of them; once a person changed one, the node is theirs, and neither Undo nor the next Apply
 * touches it. Moving, resizing or rewiring a node is not such a change.
 */

export interface ArtChange {
	path: string[];
	/** Absent when there was, or is, nothing there. */
	was?: unknown;
	now?: unknown;
}

/** Node id → what was changed on it, newest last. More than one only while an Apply is writing. */
export type AppliedNodes = Record<string, ArtChange[][]>;

/** `director/repaint-applied.json` on the original game. */
export interface RepaintApplied {
	version: 1;
	by: { uid: string; name: string };
	at: string;
	/** Which picture or font each element got, to tell whether the copy has moved on since. */
	shown: [element: string, picture: string][];
	/** The pieces that were dressed. */
	refs: string[];
	/** By `ownerKey`: the screens and shared parts with changed nodes. */
	owners: Record<string, AppliedNodes>;
	/** Shared parts that became the game's own through Apply, with the version it wrote. */
	made: Record<string, string>;
	/** The pictures changed in the game's config: a pack game's wrappers and card back. */
	cards?: AppliedCards;
}

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose =>
	typeof v === 'object' && v !== null && !Array.isArray(v);
/** Equal whatever the order of their keys. */
export const same = (a: unknown, b: unknown): boolean => {
	if (isObject(a) && isObject(b)) {
		const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
		return [...keys].every((k) => same(a[k], b[k]));
	}
	if (Array.isArray(a) && Array.isArray(b)) {
		return a.length === b.length && a.every((v, i) => same(v, b[i]));
	}
	return Object.is(a, b);
};

export const isApplied = (applied: RepaintApplied | null): applied is RepaintApplied =>
	applied !== null &&
	(Object.keys(applied.owners).length > 0 || Object.keys(applied.cards ?? {}).length > 0);

/** Every element the copy shows new art for, with its picture, in a stable order. */
export function shownPictures(
	paint: RepaintPaint,
	model: RepaintModel,
	doc: RepaintDoc,
): [string, string][] {
	return [...repaintElements(model, doc.alone).values()]
		.flatMap((element): [string, string][] => {
			if (element.reason || doc.elements[element.id]?.leave) return [];
			const pick = pickOf(paint, model, element);
			return pick ? [[element.id, pick]] : [];
		})
		.sort(byElement);
}

const byElement = ([a]: [string, unknown], [b]: [string, unknown]) => (a < b ? -1 : a > b ? 1 : 0);

/** Every element of words that gets a font, with its look, in a stable order. */
export const shownFonts = (model: RepaintModel, doc: RepaintDoc): [string, FontLook][] =>
	[...repaintElements(model, doc.alone).values()]
		.flatMap((element): [string, FontLook][] => {
			const look = fontOf(element, doc);
			return look ? [[element.id, look]] : [];
		})
		.sort(byElement);

/** Everything the copy shows, as `RepaintApplied.shown` keeps it. */
export const shownAll = (
	pictures: readonly [string, string][],
	fonts: readonly [string, FontLook][],
): [string, string][] => [
	...pictures,
	...fonts.map(([id, look]): [string, string] => [id, JSON.stringify(look)]),
];

function changesOf(was: Loose, now: Loose, path: string[] = []): ArtChange[] {
	return [...new Set([...Object.keys(was), ...Object.keys(now)])].flatMap((key): ArtChange[] => {
		const [a, b] = [was[key], now[key]];
		if ((!path.length && key === 'children') || same(a, b)) return [];
		const at = [...path, key];
		if ((isObject(a) || a === undefined) && (isObject(b) || b === undefined)) {
			return changesOf(a ?? {}, b ?? {}, at);
		}
		return [
			{ path: at, ...(a === undefined ? {} : { was: a }), ...(b === undefined ? {} : { now: b }) },
		];
	});
}

const read = (node: Loose, path: string[]): unknown =>
	path.reduce<unknown>((at, key) => (isObject(at) ? at[key] : undefined), node);

function write(node: Loose, [key, ...rest]: string[], value: unknown): Loose {
	const next = { ...node };
	if (rest.length) {
		const inner = write(isObject(node[key]) ? node[key] : {}, rest, value);
		if (Object.keys(inner).length) next[key] = inner;
		else delete next[key];
	} else if (value === undefined) delete next[key];
	else next[key] = value;
	return next;
}

const holds = (node: Loose, changes: ArtChange[], side: 'was' | 'now') =>
	changes.every((c) => same(read(node, c.path), c[side]));

function mapNodes(nodes: LayoutNode[], change: (node: LayoutNode) => LayoutNode): LayoutNode[] {
	const out = nodes.map((node) => {
		const next = change(node);
		if (next.kind !== 'container') return next;
		const children = mapNodes(next.children, change);
		return children === next.children ? next : { ...next, children };
	});
	return out.some((n, i) => n !== nodes[i]) ? out : nodes;
}

/** `nodes` with the repaint taken off, and the nodes a person changed since, which stay as they are. */
export function takeOff(
	nodes: LayoutNode[],
	applied: AppliedNodes | undefined,
): { nodes: LayoutNode[]; theirs: string[] } {
	const theirs: string[] = [];
	if (!applied) return { nodes, theirs };
	const next = mapNodes(nodes, (node) => {
		const forms = applied[node.id];
		if (!forms) return node;
		const loose = node as unknown as Loose;
		const on = forms.findLast((changes) => holds(loose, changes, 'now'));
		if (on) {
			return on.reduce((at, c) => write(at, c.path, c.was), loose) as unknown as LayoutNode;
		}
		if (!forms.some((changes) => holds(loose, changes, 'was'))) theirs.push(node.id);
		return node;
	});
	return { nodes: next, theirs };
}

/** What dressing changed, node by node. */
export function appliedNodes(before: LayoutNode[], after: LayoutNode[]): AppliedNodes {
	const out: AppliedNodes = {};
	const visit = (was: LayoutNode[], now: LayoutNode[]): void => {
		for (const [i, node] of was.entries()) {
			const other = now[i];
			if (other === node) continue;
			const changes = changesOf(node as unknown as Loose, other as unknown as Loose);
			if (changes.length) out[node.id] = [changes];
			if (node.kind === 'container' && other.kind === 'container') {
				visit(node.children, other.children);
			}
		}
	};
	visit(before, after);
	return out;
}

/** `older` and `newer` together, for as long as a node may still hold either. */
export function bothForms(
	older: Record<string, AppliedNodes>,
	newer: Record<string, AppliedNodes>,
): Record<string, AppliedNodes> {
	const out = structuredClone(older);
	for (const [owner, nodes] of Object.entries(newer)) {
		for (const [id, forms] of Object.entries(nodes)) {
			const held = ((out[owner] ??= {})[id] ??= []);
			held.push(...forms.filter((form) => !held.some((h) => same(h, form))));
		}
	}
	return out;
}
