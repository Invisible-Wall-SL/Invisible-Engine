// The crop of an info shot: the board's rectangle on the page plus a margin, kept inside the
// viewport. Pure, so a fixture runs it without a browser.

export const VIEWPORT = { width: 1280, height: 720 };
/** The margin around the board: the frame art that hugs it, as a share of the board's long edge,
 *  never less than MIN_MARGIN px. */
const MARGIN_SHARE = 0.05;
const MIN_MARGIN = 20;

/**
 * `board` is the probe's `boardRect` ({ x, y, w, h }, CSS px). Returns a `Page.captureScreenshot`
 * clip ({ x, y, width, height, scale: 1 }, whole pixels, inside `viewport`), or `null` when the board
 * is missing or has no area on screen. `margin` replaces the default margin (a rule whose subject
 * hangs just outside the board, like a pot meter above it, asks for more).
 */
export function boardClip(board, viewport = VIEWPORT, margin) {
	if (!board || ![board.x, board.y, board.w, board.h].every(Number.isFinite)) return null;
	if (board.w < 8 || board.h < 8) return null;
	margin ??= Math.max(MIN_MARGIN, Math.round(Math.max(board.w, board.h) * MARGIN_SHARE));
	const x = Math.max(0, Math.floor(board.x - margin));
	const y = Math.max(0, Math.floor(board.y - margin));
	const right = Math.min(viewport.width, Math.ceil(board.x + board.w + margin));
	const bottom = Math.min(viewport.height, Math.ceil(board.y + board.h + margin));
	if (right - x < 8 || bottom - y < 8) return null;
	return { x, y, width: right - x, height: bottom - y, scale: 1 };
}
