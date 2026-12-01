/**
 * The `paylineGrid` component's geometry: one payline (`pattern`, the row per reel as `1,0,0,0,1`)
 * on a `rows` × reels mini board fitted inside a `width` × `height` box, a label column on its left
 * a fifth of the box wide. Pure — the coded part draws it and `check:info-screens` pins it.
 */
export interface PaylineGridGeometry {
	/** The row lit in each reel (reels = its length). */
	line: number[];
	rows: number;
	/** The cell pitch. */
	cell: number;
	/** The label column's width; the board starts after it. */
	labelWidth: number;
	/** The board's top-left, centred in the box right of the label column. */
	left: number;
	top: number;
}

/** A `pattern` param as rows per reel; anything unreadable ⇒ no reels. */
export function parsePaylinePattern(pattern: string): number[] {
	if (!pattern.trim()) return [];
	const line = pattern.split(',').map((part) => Number(part.trim()));
	return line.every((row) => Number.isInteger(row) && row >= 0) ? line : [];
}

export function paylineGridGeometry(
	pattern: string,
	rows: number,
	width: number,
	height: number,
): PaylineGridGeometry {
	const line = parsePaylinePattern(pattern);
	const rowCount = Math.max(1, Math.round(rows) || 1, ...line.map((row) => row + 1));
	const labelWidth = width * 0.2;
	const reels = Math.max(1, line.length);
	const cell = Math.max(0, Math.min((width - labelWidth) / reels, height / rowCount));
	return {
		line,
		rows: rowCount,
		cell,
		labelWidth,
		left: labelWidth + (width - labelWidth - cell * reels) / 2,
		top: (height - cell * rowCount) / 2,
	};
}
