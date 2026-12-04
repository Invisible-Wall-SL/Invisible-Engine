/**
 * Offline fixture for `LayoutDoc.removedScreens` (a deleted banner screen keeps its built-in off):
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs \
 *     packages/engine-layout/removedScreens.fixture.ts
 *
 * Pins: only a screen with a built-in twin is recorded, once; a removed screen turns off its kind's
 * built-in and no other kind's; a respin mode's copy counts for that mode only; nothing removed is
 * the old behaviour.
 */

import {
	bannerScreenRemoved,
	screenHasBuiltIn,
	withRemovedScreen,
} from './src/lib/holdAndWinBanners.ts';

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

check('a banner screen has a built-in', screenHasBuiltIn({ id: 'featureTotalBanner' }), true);
check(
	'a respin mode copy has a built-in',
	screenHasBuiltIn({ id: 'featureTotalBanner-gold', modeId: 'gold' }),
	true,
);
check('an ordinary screen has none', screenHasBuiltIn({ id: 'basegame' }), false);

check('deleting a banner screen records it', withRemovedScreen([], { id: 'featureTotalBanner' }), [
	'featureTotalBanner',
]);
check('recorded once', withRemovedScreen(['featureTotalBanner'], { id: 'featureTotalBanner' }), [
	'featureTotalBanner',
]);
check('deleting an ordinary screen records nothing', withRemovedScreen([], { id: 'basegame' }), []);

const removed = ['featureTotalBanner'];
check('nothing removed: built-in draws', bannerScreenRemoved('featureTotal', []), false);
check('removed kind is off', bannerScreenRemoved('featureTotal', removed), true);
check('another kind still draws', bannerScreenRemoved('jackpot', removed), false);
check(
	'a mode copy removed is off in that mode',
	bannerScreenRemoved('featureTotal', ['featureTotalBanner-gold'], 'gold'),
	true,
);
check(
	'a mode copy removed leaves the base game',
	bannerScreenRemoved('featureTotal', ['featureTotalBanner-gold']),
	false,
);

// A throw exits non-zero without Node's types, which this package does not carry.
if (failures) throw new Error(`${failures} removed-screens check(s) failed`);
console.log('\nremovedScreens: all checks passed');
