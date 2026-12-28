import type { GridDimensions } from 'engine-layout';
import { resolveGrid, type GameConfigDoc } from 'game-config';

/**
 * The board grid COUNT the editor draws and validates against, from the project's authored Game
 * Config — `{ reels, rows }` as before, plus the per-column shape when the grid is STEPPED
 * (docs/design/stepped-grid.md).
 *
 * `rowsPerReel`/`rowOffsets` come from `resolveGrid`, the SAME resolver the game runs, rather than
 * from a second reading of `numRows` here. The alignment rule (where a short column sits in the
 * bounding box) then has one implementation, so the editor cannot preview a board the game will not
 * draw. Omitted entirely for a uniform grid, so the preview takes its existing rectangular path.
 */
export function gridDimensionsOf(
	doc: Pick<GameConfigDoc, 'numReels' | 'numRows' | 'gridAlign'> | null | undefined,
): GridDimensions | undefined {
	if (!doc) return undefined;
	const grid = resolveGrid(doc);
	if (!grid.stepped) return { reels: grid.reels, rows: grid.maxRows };
	return {
		reels: grid.reels,
		rows: grid.maxRows,
		rowsPerReel: grid.rows,
		rowOffsets: grid.rows.map((_r, i) => grid.rowOffsetForReel(i)),
	};
}
