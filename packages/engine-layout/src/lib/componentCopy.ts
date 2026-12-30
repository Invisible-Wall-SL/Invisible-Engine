import { BUILTIN_COMPONENTS, mergeCodedParams } from './builtinComponents';
import type { ComponentCopyLink, ComponentDef, LayoutNode } from './types';

/**
 * A component copied from a built-in ({@link ComponentDef.copiedFrom}): how ⧉ Duplicate records
 * the link, and how a copy made before the link existed gets one (the Component Editor's **Copy
 * of**). `mergeBuiltinCodedParams` reads the link; nothing here changes what a def with no link
 * resolves to.
 */

const nodesOf = (root: LayoutNode): LayoutNode[] => [
	root,
	...(root.kind === 'container' ? root.children.flatMap(nodesOf) : []),
];

/**
 * The link a ⧉ Duplicate of `source` carries. `copyIdBySourceId` is each source node's id → the
 * copy's fresh one. A source under a built-in's id (the built-in, or a snapshot saved over it)
 * links to that built-in; a source that is itself a copy hands its link on, its node map composed;
 * an authored component with no link gives none.
 */
export function copyLinkForDuplicate(
	source: ComponentDef,
	copyIdBySourceId: ReadonlyMap<string, string>,
	builtins: readonly ComponentDef[] = BUILTIN_COMPONENTS,
): ComponentCopyLink | undefined {
	const builtin = builtins.find((b) => b.id === source.id);
	const inherited = builtin ? undefined : source.copiedFrom;
	const id = builtin?.id ?? inherited?.id;
	if (!id) return undefined;
	const builtinNodeIds = new Set(builtin ? nodesOf(builtin.root).map((n) => n.id) : []);
	const inheritedNodes = inherited?.nodes ?? {};
	const twinIdOf = (sourceId: string): string | undefined =>
		builtin
			? builtinNodeIds.has(sourceId)
				? sourceId
				: undefined
			: Object.hasOwn(inheritedNodes, sourceId)
				? inheritedNodes[sourceId]
				: undefined;
	const nodes: Record<string, string> = {};
	for (const [sourceId, copyId] of copyIdBySourceId) {
		const twinId = twinIdOf(sourceId);
		if (twinId) nodes[copyId] = twinId;
	}
	return Object.keys(nodes).length ? { id, nodes } : { id };
}

/**
 * Which node of `builtin` each node of the copy `def` was copied from, for a copy whose ids are
 * fresh and unrecorded: the roots; then the nodes binding a coded part only one node binds on each
 * side; then, among the rest, the nodes of one kind and label that only one node has on each side.
 * A node the author added, or one that cannot be told from another, is left out.
 */
export function pairCopyNodes(def: ComponentDef, builtin: ComponentDef): Record<string, string> {
	const pairs: Record<string, string> = { [def.root.id]: builtin.root.id };
	let mine = nodesOf(def.root).slice(1);
	let theirs = nodesOf(builtin.root).slice(1);
	const pairBy = (keyOf: (node: LayoutNode) => string | undefined): void => {
		const group = (nodes: LayoutNode[]): Map<string, LayoutNode[]> => {
			const out = new Map<string, LayoutNode[]>();
			for (const node of nodes) {
				const key = keyOf(node);
				if (key !== undefined) out.set(key, [...(out.get(key) ?? []), node]);
			}
			return out;
		};
		const theirsByKey = group(theirs);
		for (const [key, own] of group(mine)) {
			const twins = theirsByKey.get(key);
			if (own.length !== 1 || twins?.length !== 1) continue;
			pairs[own[0].id] = twins[0].id;
			mine = mine.filter((n) => n !== own[0]);
			theirs = theirs.filter((n) => n !== twins[0]);
		}
	};
	pairBy((node) => node.bind?.component);
	pairBy((node) => (node.label ? `${node.kind}\n${node.label}` : undefined));
	return pairs;
}

/** The link that makes `def` a copy of `builtin`, its nodes paired by {@link pairCopyNodes}. */
export function copyLinkTo(def: ComponentDef, builtin: ComponentDef): ComponentCopyLink {
	return { id: builtin.id, nodes: pairCopyNodes(def, builtin) };
}

/** `def` linked to `builtin` and carrying what that built-in has gained since the copy. */
export function followBuiltin(def: ComponentDef, builtin: ComponentDef): ComponentDef {
	return mergeCodedParams({ ...def, copiedFrom: copyLinkTo(def, builtin) }, builtin);
}

/** The keys of the params `def` would gain by following `builtin`. */
export function copyNewParamKeys(def: ComponentDef, builtin: ComponentDef): string[] {
	const have = new Set((def.params ?? []).map((p) => p.key));
	return (builtin.params ?? []).filter((p) => !have.has(p.key)).map((p) => p.key);
}

/**
 * The built-in a component with no link was most likely copied from, or `undefined` when that
 * cannot be told: the def binds at least one coded part, every coded part it binds is one the
 * built-in binds, and one built-in alone shares the most declared param keys with it. Never a
 * guess for a def under a built-in's id (it already follows that built-in) or one already linked.
 */
export function guessCopiedFrom(
	def: ComponentDef,
	builtins: readonly ComponentDef[] = BUILTIN_COMPONENTS,
): ComponentDef | undefined {
	if (def.copiedFrom || builtins.some((b) => b.id === def.id)) return undefined;
	const partsOf = (root: LayoutNode): Set<string> =>
		new Set(nodesOf(root).flatMap((n) => (n.bind ? [n.bind.component] : [])));
	const parts = partsOf(def.root);
	if (!parts.size) return undefined;
	const keys = new Set((def.params ?? []).map((p) => p.key));
	let best: ComponentDef | undefined;
	let bestShared = -1;
	let tied = false;
	for (const builtin of builtins) {
		const theirs = partsOf(builtin.root);
		if (![...parts].every((part) => theirs.has(part))) continue;
		const shared = (builtin.params ?? []).filter((p) => keys.has(p.key)).length;
		if (shared > bestShared) {
			best = builtin;
			bestShared = shared;
			tied = false;
		} else if (shared === bestShared) tied = true;
	}
	return tied ? undefined : best;
}
