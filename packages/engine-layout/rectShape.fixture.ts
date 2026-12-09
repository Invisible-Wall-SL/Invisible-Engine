/**
 * Offline fixture for a rect node's `shape` geometry (`rectShape.ts`), which the game
 * (`ShapedRect.svelte`) and the editor canvas both draw from:
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs \
 *     packages/engine-layout/rectShape.fixture.ts
 *
 * Pins: a wedge is centred on straight up, one of `slices` equal slices of the circle in its box
 * (radius half the shorter side); `slices` absent, below 1 or not finite ⇒ the whole disc, and is
 * rounded; a triangle points down from the box's top edge; the shapes are a runtime list.
 */

import { trianglePoints, wedgeGeometry, wedgeSlices } from './src/lib/rectShape.ts';
import { RECT_SHAPES } from './src/lib/types.ts';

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
const round = (value: number) => Math.round(value * 1e6) / 1e6;

const eighth = wedgeGeometry(440, 440, 8);
check(
	'a wedge sits on the box centre, radius half the box',
	[eighth.cx, eighth.cy, eighth.radius],
	[220, 220, 220],
);
check(
	'an eighth spans 45° centred on straight up',
	[round(eighth.start), round(eighth.end)],
	[round(-Math.PI / 2 - Math.PI / 8), round(-Math.PI / 2 + Math.PI / 8)],
);
check('the radius is half the shorter side', wedgeGeometry(400, 100, 4).radius, 50);
check(
	'no slices ⇒ the whole disc',
	round(wedgeGeometry(10, 10, undefined).end - wedgeGeometry(10, 10, undefined).start),
	round(2 * Math.PI),
);
check(
	'slices below 1, or not finite, ⇒ 1',
	[wedgeSlices(0), wedgeSlices(-3), wedgeSlices(Number.NaN)],
	[1, 1, 1],
);
check('slices round to a whole count', wedgeSlices(7.6), 8);
check('a triangle points down from the top edge', trianglePoints(40, 30), [
	[0, 0],
	[40, 0],
	[20, 30],
]);
check('the shapes are wedge and triangle', RECT_SHAPES, ['wedge', 'triangle']);

// A throw exits non-zero without Node's types, which this package does not carry.
if (failures) throw new Error(`${failures} rect shape check(s) failed`);
console.log('\nrectShape: all checks passed');
