/**
 * Offline fixture for the loading bar's pace (`loadingPace.ts`). `scripts/check-all.mjs` runs it.
 *
 *  1. No minimum ⇒ the real progress, seen or not.
 *  2. Covered ⇒ empty, so the player sees it fill from the start.
 *  3. A fast load fills over the minimum, and is full exactly at its end.
 *  4. A slow load is never held back, and never shown ahead of itself.
 */
import { pacedProgress } from '../src/lib/loadingPace.ts';

const equal = (actual: number, expected: number, label: string): void => {
	if (actual !== expected) throw new Error(`FAIL ${label}: got ${actual}, expected ${expected}`);
};

equal(pacedProgress(40, undefined, 0), 40, '1. no minimum, unseen');
equal(pacedProgress(40, 5, 0), 40, '1. no minimum, seen');
equal(pacedProgress(100, undefined, 1500), 0, '2. covered');
equal(pacedProgress(100, 0, 1500), 0, '3. just seen');
equal(pacedProgress(100, 750, 1500), 50, '3. half way');
equal(pacedProgress(100, 1500, 1500), 100, '3. full at the minimum');
equal(pacedProgress(30, 5000, 1500), 30, '4. a slow load shows its own progress');

console.log('ok   loading bar pace');
