/**
 * How the loading bar's progress is paced, so a game that loads fast still shows its bar.
 *
 * A game that sets `stateApp.loadingBarMinMs` has the bar take at least that long to fill, counted
 * from the moment the player can see it: drawn, with no boot cover over it. A load slower than that
 * is never held back.
 */

/** The longest a finished load waits for the boot cover and the bar, ms: neither may hold a game
 *  that is ready for longer (a cover that never lifts, a bar that never draws). */
export const LOADING_HOLD_LIMIT_MS = 10_000;

/**
 * The progress to show, 0–100. `seenMs` is how long the player has seen the bar, `undefined` while
 * it is still covered; `minMs` 0 is no pacing.
 */
export function pacedProgress(actual: number, seenMs: number | undefined, minMs: number): number {
	if (minMs <= 0) return actual;
	if (seenMs === undefined) return 0;
	return Math.min(actual, (seenMs / minMs) * 100);
}
