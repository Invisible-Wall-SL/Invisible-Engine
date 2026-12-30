/**
 * Copy, cut, paste and duplicate for the Component Editor's nodes. Pure: every function reads or
 * mutates the plain (or proxied) tree it is given, and the workspace owns the redraw and the
 * status line. `check:node-clipboard` holds it.
 *
 * A paste has to stay true to three things a plain clone breaks:
 *  - ids: a copy gets fresh ones, and an Align Target between two copied nodes follows them. A node
 *    pasted back after a cut keeps its own, because placements store overrides by node id;
 *  - names: a timeline finds its node by name, so a copy never shares one (`Title` → `Title 2`);
 *  - params: a node bound to a param of the component it came from brings that param along.
 */
import {
	componentEvents,
	componentInputs,
	type ComponentDef,
	type ComponentParam,
	type LayoutNode,
} from 'engine-layout';
import { ancestorIds, lockedInTree } from './hierarchy';

export const PASTE_OFFSET = 24;

export interface NodeClipboard {
	/** The component the nodes were copied from. */
	componentId: string;
	nodes: LayoutNode[];
	/** The container the first node sat in; `null` at the top level. */
	parentId: string | null;
	/** The params the nodes are bound to, as the source component declares them. */
	params: ComponentParam[];
	/** Pastes so far per component id, so each one lands a step further on. */
	pasted: Map<string, number>;
}

export interface PasteResult {
	/** The pasted top-level nodes, in paste order. */
	ids: string[];
	/** Keys of the params this paste added to the component. */
	addedParams: string[];
	/** Inputs and events the nodes use that the component does not declare. */
	missing: string[];
}

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function eachNode(nodes: readonly LayoutNode[], visit: (n: LayoutNode) => void): void {
	for (const n of nodes) {
		visit(n);
		if (n.kind === 'container') eachNode(n.children, visit);
	}
}

/** The selected nodes in tree order, leaving out any under another selected one. */
export function topLevelSelected(
	nodes: readonly LayoutNode[],
	selected: Iterable<string>,
): LayoutNode[] {
	const wanted = new Set(selected);
	const out: LayoutNode[] = [];
	const walk = (list: readonly LayoutNode[]): void => {
		for (const n of list) {
			if (wanted.has(n.id)) out.push(n);
			else if (n.kind === 'container') walk(n.children);
		}
	};
	walk(nodes);
	return out;
}

/** The param keys a node reads: its bound fields and its value bindings. */
function paramKeysOf(node: LayoutNode): string[] {
	return [
		...Object.values(node.paramBindings ?? {}),
		...(node.valueBindings ?? []).flatMap((b) => (b.param ? [b.param] : [])),
	];
}

/**
 * Copy the selected nodes of `list` (the nodes being edited in `def`), or `null` when nothing is
 * selected. `projectDefaults` are this game's values for the component's params: a param carried
 * to another component keeps the value the author was looking at.
 */
export function copyNodes(
	def: ComponentDef,
	list: readonly LayoutNode[],
	selected: Iterable<string>,
	opts: { cut?: boolean; projectDefaults?: Record<string, unknown> } = {},
): NodeClipboard | null {
	const nodes = topLevelSelected(list, selected);
	if (nodes.length === 0) return null;

	const declared = new Map((def.params ?? []).map((p) => [p.key, p]));
	const params = new Map<string, ComponentParam>();
	const carry = (key: string): void => {
		const param = declared.get(key);
		if (!param || params.has(key)) return;
		const copy = plain(param);
		const own = opts.projectDefaults?.[key];
		if (own !== undefined && !copy.engineProvided) copy.default = plain(own);
		params.set(key, copy);
		if (param.spineParam) carry(param.spineParam);
	};
	eachNode(nodes, (n) => paramKeysOf(n).forEach(carry));

	return {
		componentId: def.id,
		nodes: plain(nodes),
		parentId: ancestorIds([...list], nodes[0].id)?.at(-1) ?? null,
		params: [...params.values()],
		// The original of a copy still stands where the first paste would land.
		pasted: new Map(opts.cut ? [] : [[def.id, 1]]),
	};
}

/** `name`, or the next free `name 2`, `name 3`, … (`Reel 5` → `Reel 6`). */
export function freeName(name: string, taken: ReadonlySet<string>): string {
	if (!taken.has(name)) return name;
	const [, base, n] = /^(.*?)(?: (\d+))?$/s.exec(name) ?? [name, name];
	let i = n ? Number(n) + 1 : 2;
	while (taken.has(`${base} ${i}`)) i++;
	return `${base} ${i}`;
}

/** Declare the clipboard's params on `def`, returning source key → key on `def`. A param `def`
 *  already has with the same kind and value is shared (its own always is, whatever its value now);
 *  a different one is never taken over. */
function carryParams(def: ComponentDef, clip: NodeClipboard, added: string[]): Map<string, string> {
	const keys = new Map<string, string>();
	const fresh: ComponentParam[] = [];
	const params = def.params ?? [];
	const taken = new Set(params.map((p) => p.key));
	for (const source of clip.params) {
		const own = params.find((p) => p.key === source.key);
		const same =
			own &&
			own.kind === source.kind &&
			(clip.componentId === def.id ||
				source.engineProvided ||
				JSON.stringify(own.default ?? null) === JSON.stringify(source.default ?? null));
		let key = source.key;
		if (!same) {
			for (let i = 2; taken.has(key); i++) key = `${source.key}${i}`;
			taken.add(key);
			// `author` lists it under "Your params", where it can be edited and removed.
			fresh.push({ ...plain(source), key, ...(source.engineProvided ? {} : { author: true }) });
			added.push(key);
		}
		keys.set(source.key, key);
	}
	for (const p of fresh) if (p.spineParam) p.spineParam = keys.get(p.spineParam) ?? p.spineParam;
	if (fresh.length) def.params = [...params, ...fresh];
	return keys;
}

/** The inputs and events `nodes` use that `def` does not declare. */
function missingContract(def: ComponentDef, nodes: readonly LayoutNode[]): string[] {
	const inputs = new Set(componentInputs(def).map((i) => i.id));
	const events = new Set(componentEvents(def).map((e) => e.id));
	const out = new Set<string>();
	const input = (id: string | undefined): void => {
		if (id && !inputs.has(id)) out.add(id);
	};
	eachNode(nodes, (n) => {
		for (const b of n.valueBindings ?? []) input(b.input);
		for (const { action } of n.on ?? []) {
			if (action.kind === 'raise') {
				if (action.event && !events.has(action.event)) out.add(action.event);
			} else if ('input' in action) input(action.input);
		}
	});
	return [...out];
}

interface Slot {
	siblings: LayoutNode[];
	index: number;
}

/** Right after `id` among its siblings, unless it is under a locked container. */
function slotAfter(list: LayoutNode[], id: string): Slot | null {
	const path = ancestorIds(list, id);
	if (!path) return null;
	const parentId = path.at(-1);
	const siblings = parentId === undefined ? list : openContainer(list, parentId);
	return siblings && { siblings, index: siblings.findIndex((n) => n.id === id) + 1 };
}

/** The children of container `id`, or `null` when it is gone or locked. */
function openContainer(list: LayoutNode[], id: string): LayoutNode[] | null {
	let found: LayoutNode[] | null = null;
	eachNode(list, (n) => {
		if (n.id === id && n.kind === 'container') found = n.children;
	});
	return found && !lockedInTree(list, id) ? found : null;
}

/**
 * Paste `clip` into `list`, the nodes being edited in `def`. Each copy goes right after the node
 * `beside` names for it (the last selected one for a paste, its own original for a duplicate). With
 * none, the nodes go back to the container they came from, else to the top of the list. An
 * engine-bound node always stays at the top level, where the game looks it up.
 */
export function pasteNodes(
	def: ComponentDef,
	list: LayoutNode[],
	clip: NodeClipboard,
	beside: (sourceId: string) => string | null,
	mintId: () => string = () => 'n_' + Math.random().toString(36).slice(2, 10),
): PasteResult {
	const sameComponent = clip.componentId === def.id;
	const addedParams: string[] = [];
	// In its own component a copy shares the original's params; a deleted one comes back.
	const keys = carryParams(def, clip, addedParams);

	const usedIds = new Set<string>();
	const names = new Set<string>();
	eachNode([def.root], (n) => {
		usedIds.add(n.id);
		if (n.label) names.add(n.label);
	});
	const nodes = plain(clip.nodes);
	const newIds = new Map<string, string>();
	eachNode(nodes, (n) => {
		let id = n.id;
		if (!sameComponent) id = mintId();
		while (usedIds.has(id)) id = mintId();
		usedIds.add(id);
		newIds.set(n.id, id);
	});
	eachNode(nodes, (n) => {
		n.id = newIds.get(n.id) ?? n.id;
		delete n.slotId;
		if (n.label) {
			n.label = freeName(n.label, names);
			names.add(n.label);
		}
		for (const { action } of n.on ?? []) {
			if (action.kind === 'align') action.target = newIds.get(action.target) ?? action.target;
		}
		for (const [field, key] of Object.entries(n.paramBindings ?? {})) {
			n.paramBindings![field] = keys.get(key) ?? key;
		}
		for (const b of n.valueBindings ?? []) if (b.param) b.param = keys.get(b.param) ?? b.param;
	});

	const step = clip.pasted.get(def.id) ?? 0;
	clip.pasted.set(def.id, step + 1);
	const last = new Map<string, string>();
	nodes.forEach((node, i) => {
		node.x = (node.x ?? 0) + step * PASTE_OFFSET;
		node.y = (node.y ?? 0) + step * PASTE_OFFSET;
		const anchor = beside(clip.nodes[i].id);
		const home = sameComponent && clip.parentId ? openContainer(list, clip.parentId) : null;
		const slot =
			(!node.bind &&
				(anchor
					? slotAfter(list, last.get(anchor) ?? anchor)
					: home && { siblings: home, index: home.length })) ||
			({ siblings: list, index: list.length } satisfies Slot);
		slot.siblings.splice(slot.index, 0, node);
		// Several nodes pasted beside one keep their order, unless this one went to the top level.
		if (anchor && !node.bind) last.set(anchor, node.id);
	});
	return { ids: nodes.map((n) => n.id), addedParams, missing: missingContract(def, nodes) };
}
