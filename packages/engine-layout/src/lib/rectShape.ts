/**
 * The geometry of a rect node's `shape`, in the box's own space (top-left at 0, 0),
 * shared by the game (`ShapedRect.svelte`) and the editor canvas so the two draw one shape.
 */

/** A wedge's slice count: whole and at least 1 (the disc). */
export const wedgeSlices = (slices: number | undefined): number =>
	slices !== undefined && Number.isFinite(slices) ? Math.max(1, Math.round(slices)) : 1;

/**
 * A wedge in a `width` × `height` box: the circle's centre and radius (half the shorter side), and
 * the slice's start and end angles (radians clockwise from +x), centred on straight up. Trace it as
 * centre → arc → centre, as a pie slice.
 */
export function wedgeGeometry(
	width: number,
	height: number,
	slices: number | undefined,
): { cx: number; cy: number; radius: number; start: number; end: number } {
	const half = Math.PI / wedgeSlices(slices);
	return {
		cx: width / 2,
		cy: height / 2,
		radius: Math.min(width, height) / 2,
		start: -Math.PI / 2 - half,
		end: -Math.PI / 2 + half,
	};
}

/** A down-pointing triangle in a `width` × `height` box: top-left, top-right, bottom middle. */
export const trianglePoints = (width: number, height: number): [number, number][] => [
	[0, 0],
	[width, 0],
	[width / 2, height],
];
