/** The room several packs share, in the units of the pack's own size. */
export type SpreadRoom = { width: number; height: number };

/** Where one pack of a fan stands: its middle, its size against full size and its turn in radians. */
export type PackPlace = { x: number; y: number; scale: number; turn: number };

/** The widest a fan opens, and the most one pack turns from the one in front of it, in radians. */
const WIDEST = (40 * Math.PI) / 180;
const STEP = (9 * Math.PI) / 180;
/** How much smaller each pack is than the one in front of it. */
const FURTHER = 0.985;
/** What the fan turns about, from the front pack's middle, in pack widths and heights: just below the
 *  middle of its bottom edge, so the packs behind step out to the left and their bottoms stay behind it. */
const PIVOT = { x: 0.12, y: 0.62 };

/**
 * Where `count` packs stand fanned out in `room`, centred on 0: the first one upright in front, each
 * of the others behind the one before it, turned a step further to the left about one point below
 * them and a little smaller, so every pack's top left corner shows and they can be counted. Never
 * above full size.
 */
export function packPlaces(
	count: number,
	pack: { width: number; height: number },
	room: SpreadRoom,
): PackPlace[] {
	const step = count > 1 ? Math.min(STEP, WIDEST / (count - 1)) : 0;
	const pivot = { x: pack.width * PIVOT.x, y: pack.height * PIVOT.y };
	const fan = Array.from({ length: count }, (_unused, i) => {
		const turn = -i * step;
		const scale = FURTHER ** i;
		const cos = Math.cos(turn) * scale;
		const sin = Math.sin(turn) * scale;
		return {
			x: pivot.x - (cos * pivot.x - sin * pivot.y),
			y: pivot.y - (sin * pivot.x + cos * pivot.y),
			scale,
			turn,
		};
	});
	const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
	for (const { x, y, scale, turn } of fan)
		for (const [cx, cy] of [
			[-1, -1],
			[1, -1],
			[1, 1],
			[-1, 1],
		]) {
			const px = (cx * pack.width * scale) / 2;
			const py = (cy * pack.height * scale) / 2;
			const at = {
				x: x + px * Math.cos(turn) - py * Math.sin(turn),
				y: y + px * Math.sin(turn) + py * Math.cos(turn),
			};
			box.left = Math.min(box.left, at.x);
			box.right = Math.max(box.right, at.x);
			box.top = Math.min(box.top, at.y);
			box.bottom = Math.max(box.bottom, at.y);
		}
	const fit = Math.min(
		1,
		room.width / (box.right - box.left),
		room.height / (box.bottom - box.top),
	);
	const middle = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
	return fan.map(({ x, y, scale, turn }) => ({
		x: (x - middle.x) * fit,
		y: (y - middle.y) * fit,
		scale: scale * fit,
		turn,
	}));
}
