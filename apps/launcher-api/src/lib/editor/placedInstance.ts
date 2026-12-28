import {
	resolveTransform,
	TEXT_BOX_DEF,
	type LayoutNode,
	type LayoutType,
	type Scene,
} from 'engine-layout';

/**
 * Whether a node added to a screen of this space starts PLACED (`coverFit: false`) rather than
 * filling the window. Text is put somewhere, never stretched over the window, so a new Text Box
 * does; every other component fills a `background` screen until its author says otherwise.
 */
export function spawnsPlaced(node: LayoutNode, space: Scene['space']): boolean {
	return (
		space === 'background' &&
		node.kind === 'componentInstance' &&
		node.componentId === TEXT_BOX_DEF.id
	);
}

/**
 * Take a component off the window fill. A cover ignores x / y, so the stored spot may be anywhere:
 * one outside the frame of the layout being edited moves to its centre, written where a drag on
 * that layout would write it. Everything else the author set is kept.
 */
export function placeOnScreen(
	node: LayoutNode,
	frame: { width: number; height: number },
	layoutType: LayoutType,
	baseLayoutType: LayoutType,
): void {
	node.coverFit = false;
	const { x, y } = resolveTransform(node, layoutType);
	if (x >= 0 && x <= frame.width && y >= 0 && y <= frame.height) return;
	const centre = { x: Math.round(frame.width / 2), y: Math.round(frame.height / 2) };
	if (layoutType === baseLayoutType) {
		Object.assign(node, centre);
		return;
	}
	node.overrides ??= {};
	node.overrides[layoutType] = { ...node.overrides[layoutType], ...centre };
}
