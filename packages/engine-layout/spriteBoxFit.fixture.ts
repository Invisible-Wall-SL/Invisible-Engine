/**
 * Offline fixture for a sprite's `boxFit` (which axes of its box the art fills):
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs \
 *     packages/engine-layout/spriteBoxFit.fixture.ts
 *
 * Pins: absent ⇒ no change (the box stretches, parity); `'none'` ⇒ the art's size × scale;
 * `'width'` / `'height'` ⇒ that axis fills and the other keeps the art's ratio, flips kept; an
 * unsized fill axis falls back to the art; unloaded art ⇒ no change; the two Properties switches
 * round-trip through `spriteBoxFitOf` / `spriteBoxFitAxes`.
 */

import {
	spriteBoxFitAxes,
	spriteBoxFitOf,
	spriteBoxFitSize,
	type SpriteBoxFit,
} from './src/lib/spriteBoxFit.ts';

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown) => {
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) console.log(`  ok    ${label}`);
	else {
		failures += 1;
		console.error(`  FAIL  ${label}\n        got      ${a}\n        expected ${e}`);
	}
};

const art = { w: 200, h: 100 };
const box = { width: 400, height: 400 };
const one = { x: 1, y: 1 };

check('absent: no change', spriteBoxFitSize(undefined, box, one, art), undefined);
check('none: the art size', spriteBoxFitSize('none', box, one, art), { width: 200, height: 100 });
check('none: × scale', spriteBoxFitSize('none', box, { x: 2, y: -1 }, art), {
	width: 400,
	height: -100,
});
check('width: fills X, ratio on Y', spriteBoxFitSize('width', box, one, art), {
	width: 400,
	height: 200,
});
check('height: fills Y, ratio on X', spriteBoxFitSize('height', box, one, art), {
	width: 800,
	height: 400,
});
check('width: scale folded, Y flip kept', spriteBoxFitSize('width', box, { x: 0.5, y: -1 }, art), {
	width: 200,
	height: -100,
});
check('height: X flip kept', spriteBoxFitSize('height', box, { x: -1, y: 1 }, art), {
	width: -800,
	height: 400,
});
check('width: unsized width ⇒ the art', spriteBoxFitSize('width', { height: 50 }, one, art), {
	width: 200,
	height: 100,
});
check('unloaded art: no change', spriteBoxFitSize('none', box, one, undefined), undefined);
check('zero-size art: no change', spriteBoxFitSize('none', box, one, { w: 0, h: 10 }), undefined);

const fits: (SpriteBoxFit | undefined)[] = [undefined, 'none', 'width', 'height'];
for (const fit of fits) {
	const axes = spriteBoxFitAxes(fit);
	check(`switches round-trip ${fit ?? 'absent'}`, spriteBoxFitOf(axes.x, axes.y), fit);
}
check('both switches on ⇒ absent', spriteBoxFitOf(true, true), undefined);
check('both switches off ⇒ none', spriteBoxFitOf(false, false), 'none');

// A throw exits non-zero without Node's types, which this package does not carry.
if (failures) throw new Error(`${failures} sprite box-fit check(s) failed`);
console.log('\nspriteBoxFit: all checks passed');
