import { screenHasBuiltIn } from './holdAndWinBanners';
import { isHudScene } from './referenceLayouts/hud';
import type { ContainerNode, LayoutDoc, LayoutNode, Scene } from './types';

/**
 * Project a filled, slot-tagged reference layout down to its engine-owned
 * scaffold (see `docs/design/invisible-editor.md` §19.3 / §19.4): the correct
 * screens + the engine-owned pieces (reel grid, HUD, overlay/loading/free-spin
 * anchors), with ALL plain artist art removed. This is the `scaffold`
 * projection — "create a game from a kind" gets the right screens + wired
 * engine pieces + no art — computed from the single reference-layout source so
 * nothing can drift (it is THE scaffold source, replacing the old parallel
 * empty-`GameTemplate` seeding).
 *
 * A pack set is the exception: it names no art at all, its captions and backdrop are the starter an
 * author restyles, so it is scaffolded whole.
 *
 * Pure: never mutates the input. Returns a fresh `LayoutDoc` preserving the
 * doc-level header verbatim; every input scene is still emitted (the screen
 * exists even when it ends up unfurnished).
 */
export function engineOwnedOnly(doc: LayoutDoc): LayoutDoc {
	if (doc.gameType === 'pack') return structuredClone(doc);
	return {
		...doc,
		scenes: doc.scenes.map(filterScene),
		mainSizesMap: { ...doc.mainSizesMap },
	};
}

function filterScene(scene: Scene): Scene {
	// The HUD layer is engine-owned wholesale — keep all of its nodes verbatim.
	if (isHudScene(scene)) {
		return { ...scene, nodes: scene.nodes.map(cloneNode) };
	}
	// A Hold and Win screen with a built-in twin (a banner's, say) draws it exactly, so its plates
	// (rects) stay with its text boxes; any art an author put on it drops like art anywhere else.
	return { ...scene, nodes: filterNodes(scene.nodes, screenHasBuiltIn(scene)) };
}

function filterNodes(nodes: LayoutNode[], keepRects = false): LayoutNode[] {
	const kept: LayoutNode[] = [];
	for (const node of nodes) {
		const filtered = filterNode(node, keepRects);
		if (filtered) kept.push(filtered);
	}
	return kept;
}

/**
 * §19.4 classifier. KEEP a node iff it carries a `bind` (any kind — `bind`
 * lives on `BaseNode`, so it is the discriminator regardless of node kind), is
 * a `reelGrid`, or is a `componentInstance` (the engine-bound parametric HUD
 * readouts/buttons + freeSpinCounter) or a `repeater` (a list of them — the
 * buy-feature cards, whose `onSelect` the starter flow wires; without it the
 * scaffolded flow's buy chain has no endpoint), or a `spawnLayer` (the field a starter flow's
 * Spawn nodes name; it carries no art), or a `path` (game data a character's brain names; no art).
 * A `slotId` ALONE does not keep a node —
 * an artist board frame sprite has a `slotId` but no `bind`, so it drops.
 *
 * Otherwise: a plain `container` recurses (kept only if it still has surviving
 * children); a plain `sprite`/`spine`/`text` is artist art and is dropped.
 */
function filterNode(node: LayoutNode, keepRects: boolean): LayoutNode | undefined {
	if (node.bind) return cloneNode(node);
	if (keepRects && node.kind === 'rect') return cloneNode(node);
	if (
		node.kind === 'reelGrid' ||
		node.kind === 'componentInstance' ||
		node.kind === 'repeater' ||
		node.kind === 'spawnLayer' ||
		node.kind === 'path'
	) {
		return cloneNode(node);
	}

	if (node.kind === 'container') {
		const children = filterNodes(node.children, keepRects);
		if (children.length === 0) return undefined;
		const cloned = cloneNode(node) as ContainerNode;
		cloned.children = children;
		return cloned;
	}

	return undefined;
}

function cloneNode<T extends LayoutNode>(node: T): T {
	return structuredClone(node);
}
