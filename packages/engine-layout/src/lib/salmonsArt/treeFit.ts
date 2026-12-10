import { ISO_PROJECTOR } from '../projection';
import { CELL, TREE_W } from './scale';

/**
 * FIT TO PICTURE (`docs/design/arcade-prop-components.md` §10): a tree prop's trunk footprint sized
 * from the tree's own picture. The collider stays a ground box at the trunk's foot, never the
 * picture's outline (a character behind the crown must not bump into leaves in mid-air); only its
 * size is read off the picture: how wide the opaque pixels are just above their lowest row.
 *
 * The picture is drawn as `river.ts` draws a tree: {@link TREE_W} × the Trees row's scale wide, its
 * proportions kept, its bottom-centre on the tree's foot. A square footprint of side `s` cells is a
 * diamond `s` × the projected cell's width across, its widest line through the foot; so the trunk's
 * drawn width over that cell width is the side whose diamond spans the trunk on screen.
 *
 * Pure (an `ImageData`-like RGBA buffer in, numbers out), for the editor and the Node gates.
 */

/** An RGBA picture, as a canvas's `getImageData` returns it. */
export type AlphaPicture = { width: number; height: number; data: ArrayLike<number> };

/** Opaque from this alpha (of 255): a soft shadow or an antialiased rim under it is not the trunk. */
export const TREE_FIT_ALPHA = 153;
/** Measured this far above the lowest opaque row, drawn px (a sixth of a cell): past a tapering
 *  tip and a shadow's rim, below where a crown spreads. A picture standing on its own patch of
 *  ground (the built-in trees' grass tuft) measures the patch: 0.52 cells on those, near the
 *  seed's half cell (`check:component-prop-editor`). */
export const TREE_FIT_LIFT = CELL / 6;
/** Rows either side of the measured one, drawn px; the median width of the band is taken. */
export const TREE_FIT_BAND = CELL / 16;
/** Gaps up to this wide, drawn px, still join one run (bark texture, a speck of transparency). */
export const TREE_FIT_GAP = 1;
/** The side's bounds, cells (even hundredths, so the box stays centred): thinner is a trunk nothing
 *  could hit, wider covers the next cells. */
export const TREE_FIT_SIDE = Object.freeze({ min: 0.16, max: 2 });
/** The side's step, cells: an even hundredth, so the box centred on the foot is in hundredths. */
const SIDE_STEP = 0.02;
/** A run this share of the picture's width is not a trunk but the picture's whole base (a bush). */
const WIDE_SHARE = 0.9;

/** One projected cell's width on screen, px (the diamond a square cell is drawn as). */
export const treeFitCellWidth = (): number =>
	Math.abs(ISO_PROJECTOR.project(CELL, 0).x - ISO_PROJECTOR.project(0, CELL).x);

export type TreeFootprintBox = { x: number; y: number; w: number; h: number };

export type TreeFit = {
	/** The footprint, cells from the foot, centred on it. */
	box: TreeFootprintBox;
	/** Its side before the bounds, cells. */
	measured: number;
	/** Held to {@link TREE_FIT_SIDE}: `min` or `max`; absent when it fits. */
	clamped?: 'min' | 'max';
	/** The run spans the picture's whole base (a bush): the box is the picture's width. */
	wide: boolean;
	/** The trunk's middle right of the picture's (the foot), cells; the box stays on the foot. */
	offset: number;
};

/** Why a picture gave no fit. */
export type TreeFitMiss = { empty: true };

const opaqueAt = (p: AlphaPicture, x: number, y: number) =>
	p.data[(y * p.width + x) * 4 + 3] >= TREE_FIT_ALPHA;

/** The longest run of opaque pixels on row `y`, joining gaps up to `gap` px. */
function longestRun(p: AlphaPicture, y: number, gap: number): { x0: number; x1: number } | null {
	let best: { x0: number; x1: number } | null = null;
	let start = -1;
	let last = -1;
	const close = () => {
		if (start >= 0 && (!best || last - start > best.x1 - best.x0)) best = { x0: start, x1: last };
	};
	for (let x = 0; x < p.width; x++) {
		if (!opaqueAt(p, x, y)) continue;
		if (start < 0 || x - last - 1 > gap) {
			close();
			start = x;
		}
		last = x;
	}
	close();
	return best;
}

const median = (values: readonly number[]): number => {
	const sorted = [...values].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const stepped = (side: number) => Math.round(side / SIDE_STEP) * SIDE_STEP;
const hundredth = (v: number) => Math.round(v * 100) / 100;

/** The footprint of side `side` cells, centred on the foot. */
export function treeFootprintBox(side: number): TreeFootprintBox {
	const w = hundredth(side);
	return { x: hundredth(-w / 2), y: hundredth(-w / 2), w, h: w };
}

/** The side, cells, of a trunk `px` drawn px wide, stepped and held to {@link TREE_FIT_SIDE}. */
function sideOf(px: number): { side: number; clamped?: 'min' | 'max' } {
	const side = stepped(px / treeFitCellWidth());
	if (side < TREE_FIT_SIDE.min) return { side: TREE_FIT_SIDE.min, clamped: 'min' };
	if (side > TREE_FIT_SIDE.max) return { side: TREE_FIT_SIDE.max, clamped: 'max' };
	return { side };
}

/**
 * The trunk footprint of a tree drawn with `picture` at `scale` (the Trees row's, 1 when unset):
 * the median width of the opaque runs {@link TREE_FIT_LIFT} above the picture's lowest opaque row,
 * in drawn px, over the projected cell's width. A picture with no opaque pixel has no fit.
 */
export function fitTreeFootprint(picture: AlphaPicture, scale = 1): TreeFit | TreeFitMiss {
	const { width, height } = picture;
	let bottom = -1;
	let top = -1;
	for (let y = height - 1; y >= 0 && bottom < 0; y--)
		for (let x = 0; x < width; x++)
			if (opaqueAt(picture, x, y)) {
				bottom = y;
				break;
			}
	if (bottom < 0) return { empty: true };
	for (let y = 0; y <= bottom && top < 0; y++)
		for (let x = 0; x < width; x++)
			if (opaqueAt(picture, x, y)) {
				top = y;
				break;
			}
	const drawn = (TREE_W * scale) / width;
	const toTexture = (px: number) => Math.max(1, Math.round(px / drawn));
	const at = Math.max(top, bottom - toTexture(TREE_FIT_LIFT));
	const band = toTexture(TREE_FIT_BAND);
	const gap = toTexture(TREE_FIT_GAP);
	const runs: { x0: number; x1: number }[] = [];
	for (let y = Math.max(top, at - band); y <= Math.min(bottom, at + band); y++) {
		const run = longestRun(picture, y, gap);
		if (run) runs.push(run);
	}
	if (!runs.length) runs.push(longestRun(picture, bottom, gap)!);
	const widthOf = (r: { x0: number; x1: number }) => r.x1 - r.x0 + 1;
	const across = median(runs.map(widthOf));
	const run = runs.reduce((a, b) =>
		Math.abs(widthOf(b) - across) < Math.abs(widthOf(a) - across) ? b : a,
	);
	const wide = across >= width * WIDE_SHARE;
	const px = (wide ? width : across) * drawn;
	const { side, clamped } = sideOf(px);
	const middle = ((run.x0 + run.x1 + 1) / 2 - width / 2) * drawn;
	const fit: TreeFit = {
		box: treeFootprintBox(side),
		measured: hundredth(px / treeFitCellWidth()),
		wide,
		offset: hundredth(middle / treeFitCellWidth()),
	};
	if (clamped) fit.clamped = clamped;
	return fit;
}

/** Several pictures' fits (a Trees row's source and variants): the median side; none fitted ⇒
 *  `undefined`. */
export function medianTreeFootprint(
	fits: readonly (TreeFit | TreeFitMiss)[],
): TreeFootprintBox | undefined {
	const sides = fits.flatMap((f) => ('box' in f ? [f.box.w] : []));
	return sides.length ? treeFootprintBox(stepped(median(sides))) : undefined;
}
