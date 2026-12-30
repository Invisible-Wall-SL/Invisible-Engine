import type { LayoutNode, LayoutType, NodeOverride, Scene, TextStyle } from './types';

/**
 * A project's MAIN layout is the one whose values are a node's own fields: the Scene Editor saves
 * there what every layout shares, and each other layout saves only what it does differently, under
 * `overrides[layout]`. It is the layout profile's `fallbackBucketId`.
 *
 * A node that carries `overrides[main]` was laid out against another main layout: the game still
 * plays that override, so an edit made on the main layout (written to the node's own fields) shows
 * nowhere. {@link adoptMainLayout} moves such a node onto `main`.
 */
export interface MainLayoutAdoption {
	/** Nodes whose `overrides[main]` moved into their own fields. */
	nodes: number;
	/** Values another layout showed that could not be kept there: it shows the main layout's now. */
	unkept: number;
}

export interface MainLayoutOptions {
	/**
	 * Move only the values every other layout can keep exactly. One that cannot be kept (the node's
	 * own field was unset and has no neutral value: a size, a pivot, a text style key, a param with
	 * no default) stays in `overrides[main]`. Absent ⇒ the main layout's value moves and wins.
	 */
	exact?: boolean;
	/** What a component instance's `key` param is when the node sets none: the def's default. */
	paramDefault?: (node: LayoutNode, key: string) => unknown;
}

const POINT_ONE = { x: 1, y: 1 };
const POINT_ZERO = { x: 0, y: 0 };

/** What an unset field of a node means, for the fields where that is one fixed value. */
const NEUTRAL: Partial<Record<keyof NodeOverride, unknown>> = {
	scale: POINT_ONE,
	rotation: 0,
	alpha: 1,
	zIndex: 0,
	tint: 0xffffff,
	blendMode: 'normal',
	screenAnchor: POINT_ZERO,
	coverScale: 1,
	fit: 'cover',
};

const FIELDS: (keyof NodeOverride)[] = [
	'x',
	'y',
	'width',
	'height',
	'anchor',
	'scale',
	'rotation',
	'alpha',
	'zIndex',
	'tint',
	'blendMode',
	'screenAnchor',
	'fit',
	'coverScale',
];

const SIZED = new Set(['sprite', 'spine', 'container', 'rect', 'text', 'flipbook']);
const TINTED = new Set(['sprite', 'flipbook']);

/** Does a node of `kind` read `field` from its own fields (`resolveTransform`)? */
const ownsField = (kind: string, field: keyof NodeOverride): boolean => {
	if (field === 'width' || field === 'height') return SIZED.has(kind);
	if (field === 'tint') return TINTED.has(kind);
	return true;
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const copy = <T>(value: T): T =>
	value && typeof value === 'object' ? (JSON.parse(JSON.stringify(value)) as T) : value;

type Fields = Record<string, unknown>;

/**
 * Move the keys of `patch` (the main layout's override of one map: the node's fields, its text
 * style or its params) into `own`, and give each layout of `others` that sets no value of its own
 * the value it showed before; one that now sets what `own` says drops it. Returns how many values
 * could not be kept; with `exact`, those stay in `patch`.
 */
function moveKeys(
	own: Fields,
	patch: Fields,
	keys: string[],
	others: Fields[],
	unset: (key: string) => unknown,
	exact: boolean,
): number {
	let unkept = 0;
	for (const key of keys) {
		const next = patch[key];
		if (next === undefined) continue;
		const before = own[key] ?? unset(key);
		const followers = others.filter((other) => other[key] === undefined);
		if (!same(before, next) && followers.length) {
			if (before === undefined) {
				if (exact) continue;
				unkept += followers.length;
			} else {
				for (const other of followers) other[key] = copy(before);
			}
		}
		own[key] = next;
		delete patch[key];
		for (const other of others) if (same(other[key], next)) delete other[key];
	}
	return unkept;
}

/** A layout's override of `node`, created when absent: the place a kept value is written. */
function overrideOf(node: LayoutNode, layout: LayoutType): NodeOverride {
	node.overrides ??= {};
	return (node.overrides[layout] ??= {});
}

function dropEmpty(node: LayoutNode): void {
	if (!node.overrides) return;
	for (const [layout, override] of Object.entries(node.overrides)) {
		if (!override) continue;
		if (override.style && !Object.keys(override.style).length) delete override.style;
		if (override.params && !Object.keys(override.params).length) delete override.params;
		if (!Object.keys(override).length) delete node.overrides[layout];
	}
	if (!Object.keys(node.overrides).length) delete node.overrides;
}

/**
 * Move one node onto main layout `main` (in place): what `overrides[main]` sets becomes the node's
 * own fields, and every layout of `layouts` (and any other the node overrides) keeps the look it
 * had, through an override of what it now does differently. A node without `overrides[main]` is
 * left as it is. Children are not walked ({@link adoptMainLayout} does).
 */
export function adoptMainLayoutNode(
	node: LayoutNode,
	main: LayoutType,
	layouts: LayoutType[],
	options: MainLayoutOptions = {},
): MainLayoutAdoption {
	const patch = node.overrides?.[main];
	if (!patch || !Object.keys(patch).length) return { nodes: 0, unkept: 0 };
	const exact = options.exact === true;
	const otherIds = [...new Set([...layouts, ...Object.keys(node.overrides ?? {})])].filter(
		(id) => id !== main,
	);
	const others = otherIds.map((id) => overrideOf(node, id));
	let unkept = 0;

	unkept += moveKeys(
		node as unknown as Fields,
		patch as Fields,
		FIELDS.filter((field) => ownsField(node.kind, field)),
		others as Fields[],
		(key) => NEUTRAL[key as keyof NodeOverride],
		exact,
	);

	if (patch.visible !== undefined) {
		const shown = !node.visibleFor || node.visibleFor.includes(main);
		if (patch.visible !== shown) {
			node.visibleFor = patch.visible
				? [...(node.visibleFor ?? []), main]
				: (node.visibleFor ?? [main, ...otherIds]).filter((id) => id !== main);
		}
		delete patch.visible;
	}

	if (patch.style && node.kind === 'text') {
		const style = patch.style as Fields;
		unkept += moveKeys(
			(node.style ??= {} as TextStyle) as unknown as Fields,
			style,
			Object.keys(style),
			others.map((other) => (other.style ??= {}) as Fields),
			() => undefined,
			exact,
		);
	}

	if (patch.params && node.kind === 'componentInstance') {
		const own = (node.params ??= {});
		unkept += moveKeys(
			own,
			patch.params,
			Object.keys(patch.params),
			others.map((other) => (other.params ??= {})),
			(key) => options.paramDefault?.(node, key),
			exact,
		);
		if (!Object.keys(own).length) delete node.params;
	}

	dropEmpty(node);
	return { nodes: 1, unkept };
}

/**
 * Move every node of `scenes` onto main layout `main`, in place ({@link adoptMainLayoutNode}).
 * `layouts` are the layouts whose look must not change: the profile's, plus the former main layout
 * when the author has just removed it. Run again, it finds nothing to move.
 */
export function adoptMainLayout(
	scenes: Scene[],
	main: LayoutType,
	layouts: LayoutType[],
	options: MainLayoutOptions = {},
): MainLayoutAdoption {
	const total: MainLayoutAdoption = { nodes: 0, unkept: 0 };
	const walk = (nodes: LayoutNode[]): void => {
		for (const node of nodes) {
			const done = adoptMainLayoutNode(node, main, layouts, options);
			total.nodes += done.nodes;
			total.unkept += done.unkept;
			if ('children' in node && Array.isArray(node.children)) walk(node.children);
		}
	};
	for (const scene of scenes) walk(scene.nodes);
	return total;
}
