import { resolveAnchor } from 'pixi-svelte';

import { FLIGHT_BOARD_ANCHOR } from './flights.svelte';
import { boardDimensions } from './gameConfig';
import { getSymbolSeat, stateGameDerived } from './stateGame.svelte';
import { stateApp } from './stateApp';

/** The board on the page, CSS px: the box the determinism probe reports as `boardRect`. */
export type BoardPageRect = { x: number; y: number; w: number; h: number };

/**
 * The visible cells of the board as one rectangle on the page, or `undefined` while no board is on
 * stage. Read-only and only called by the determinism probe (`registerDeterminismProbe`), which
 * the info-shot capture (`scripts/info-shots`) crops to; no player build reaches it.
 */
export function boardRectOnPage(): BoardPageRect | undefined {
	const board = resolveAnchor(FLIGHT_BOARD_ANCHOR);
	const app = stateApp.pixiApplication;
	if (!board || !app) return undefined;
	const { x: reels, y: rows } = boardDimensions();
	const geometry = stateGameDerived.boardGeometry();
	let left = Infinity;
	let top = Infinity;
	let right = -Infinity;
	let bottom = -Infinity;
	for (let reelIndex = 0; reelIndex < reels; reelIndex++) {
		for (let row = 0; row < rows; row++) {
			const seat = getSymbolSeat(reelIndex, row);
			const halfW = (geometry.cellWidthLocal * seat.scale) / 2;
			const halfH = (geometry.cellHeightLocal * seat.scale) / 2;
			for (const [dx, dy] of [
				[-halfW, -halfH],
				[halfW, halfH],
			]) {
				const point = board.toGlobal({ x: seat.x + dx, y: seat.y + dy });
				left = Math.min(left, point.x);
				right = Math.max(right, point.x);
				top = Math.min(top, point.y);
				bottom = Math.max(bottom, point.y);
			}
		}
	}
	if (!Number.isFinite(left) || !Number.isFinite(top)) return undefined;
	const rect = app.canvas.getBoundingClientRect();
	const kx = rect.width / app.renderer.screen.width;
	const ky = rect.height / app.renderer.screen.height;
	return {
		x: rect.left + left * kx,
		y: rect.top + top * ky,
		w: (right - left) * kx,
		h: (bottom - top) * ky,
	};
}
