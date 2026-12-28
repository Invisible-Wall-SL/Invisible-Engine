/**
 * The geometry of a repeater's MEASURED column and SCROLL viewport (`RepeaterLayout.measure`,
 * `RepeaterNode.scroll`) — pure, so the runtime `<Repeater>`, the editor placeholder and the
 * `check:info-screens` fixture share one answer.
 */

import type { LayoutType, RepeaterNode } from './types';

/**
 * Each item's top in a column stacked by its own height: `heights[i]` when measured, else
 * `fallback` (the component's design height), `gap` between neighbours. `total` is the column's
 * height (no trailing gap).
 */
export function columnStackOffsets(
	heights: readonly (number | undefined)[],
	fallback: number,
	gap: number,
): { offsets: number[]; total: number } {
	const offsets: number[] = [];
	let y = 0;
	for (const height of heights) {
		offsets.push(y);
		y += (height !== undefined && Number.isFinite(height) && height > 0 ? height : fallback) + gap;
	}
	return { offsets, total: Math.max(0, y - (heights.length ? gap : 0)) };
}

/**
 * A scroll viewport's size on layout `layoutType`: the authored `scroll`, its width and height
 * replaced by that layout's override (`overrides[layoutType].width` / `.height`) when it has one —
 * so one list can be taller in portrait than on desktop. `undefined` ⇒ the node has no viewport.
 */
export function repeaterViewportSize(
	node: Pick<RepeaterNode, 'scroll' | 'count' | 'overrides'> &
		Partial<Pick<RepeaterNode, 'layout'>>,
	layoutType: LayoutType | undefined,
): { width?: number; height: number } | undefined {
	if (!node.scroll || node.count || node.layout?.direction === 'carousel') return undefined;
	const override = layoutType === undefined ? undefined : node.overrides?.[layoutType];
	return {
		width: override?.width ?? node.scroll.width,
		height: override?.height ?? node.scroll.height,
	};
}

/**
 * A `height`-tall viewport that may not reach below a floor `room` px under its top (the info
 * page's foot, `viewFloorContext.ts`): it ends at the floor, so what scrolls in it stays above the
 * floor and its last item is still reached. `room` undefined ⇒ no floor.
 */
export function clampRepeaterView(height: number, room: number | undefined): number {
	return room === undefined ? height : Math.max(0, Math.min(height, room));
}

/** How far a `content`-tall column scrolls in a `view`-tall viewport (0 when it fits). */
export function repeaterScrollMax(content: number, view: number): number {
	return Math.max(0, content - view);
}

/** `y` kept inside `0 … max`. */
export function clampRepeaterScroll(y: number, max: number): number {
	return Math.min(Math.max(0, y), Math.max(0, max));
}

/**
 * The scroll thumb in a `view`-tall track: proportional to the visible share of the column, never
 * shorter than 8% of the track; `null` when the column fits (no bar is drawn).
 */
export function repeaterScrollThumb(
	scroll: number,
	content: number,
	view: number,
): { y: number; height: number } | null {
	const max = repeaterScrollMax(content, view);
	if (max <= 0 || view <= 0) return null;
	const height = Math.max(view * (view / content), view * 0.08);
	return { y: (clampRepeaterScroll(scroll, max) / max) * (view - height), height };
}
