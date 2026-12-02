/**
 * The geometry of a repeater's MEASURED column and SCROLL viewport (`RepeaterLayout.measure`,
 * `RepeaterNode.scroll`) — pure, so the runtime `<Repeater>`, the editor placeholder and the
 * `check:info-screens` fixture share one answer.
 */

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
