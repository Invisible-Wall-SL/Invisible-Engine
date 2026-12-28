/** The room several packs share, in the units of the pack's own size. */
export type SpreadRoom = { width: number; height: number };

/** The space between two packs, against a pack's width: room for them to swell as they tear. */
const GAP = 0.16;
/**
 * Where `count` packs stand side by side in `room`, centred on 0, and how large: the number of lines
 * that lets them stand largest, never above full size, as evenly filled as they can be.
 * The last line may hold fewer, centred.
 */
export function packPlaces(
	count: number,
	pack: { width: number; height: number },
	room: SpreadRoom,
): { x: number; y: number; scale: number }[] {
	const gap = pack.width * GAP;
	const across = pack.width + gap;
	const down = pack.height + gap;
	const scaleOf = (columns: number) =>
		Math.min(
			1,
			room.width / (columns * across - gap),
			room.height / (Math.ceil(count / columns) * down - gap),
		);
	let lines = 1;
	const columnsIn = (n: number) => Math.ceil(count / n);
	for (let more = 2; more <= count; more++)
		if (scaleOf(columnsIn(more)) > scaleOf(columnsIn(lines))) lines = more;
	const columns = columnsIn(lines);
	const scale = scaleOf(columns);
	lines = Math.ceil(count / columns);
	return Array.from({ length: count }, (_unused, i) => {
		const line = Math.floor(i / columns);
		const inLine = Math.min(columns, count - line * columns);
		return {
			x: ((i % columns) - (inLine - 1) / 2) * across * scale,
			y: (line - (lines - 1) / 2) * down * scale,
			scale,
		};
	});
}
