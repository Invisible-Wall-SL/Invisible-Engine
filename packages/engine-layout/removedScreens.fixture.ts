/**
 * Offline fixture for `LayoutDoc.removedScreens` (a deleted banner screen keeps its built-in off):
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs \
 *     packages/engine-layout/removedScreens.fixture.ts
 *
 * Pins: only a screen with a built-in twin is recorded, once; a removed screen turns off its kind's
 * built-in and no other kind's; a respin mode's copy counts for that mode only; nothing removed is
 * the old behaviour; the respin counter's and the dials' screens work the same way; a layout lists
 * the built-ins it still draws (no screen, not deleted). And the
 * template's banner screens are the coded banner (`apps/lines` `HoldAndWinBanner.svelte`) drawn
 * exactly, which a new game keeps, its plate fading its fill only.
 */

import { engineOwnedOnly } from './src/lib/engineOwnedOnly.ts';
import {
	bannerScreenRemoved,
	HOLD_AND_WIN_BANNER_CUE,
	missingBuiltInScreens,
	pieceScreenRemoved,
	screenHasBuiltIn,
	withRemovedScreen,
} from './src/lib/holdAndWinBanners.ts';
import { holdAndWinReferenceLayout } from './src/lib/referenceLayouts/holdAndWin.ts';
import type { LayoutNode, Scene } from './src/lib/types.ts';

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

check(
	'the respin counter screen and its mode copy have a built-in',
	[
		screenHasBuiltIn({ id: 'respinCounter', modeId: 'holdAndWin' }),
		screenHasBuiltIn({ id: 'respinCounter-gold', modeId: 'gold' }),
		screenHasBuiltIn({ id: 'enhancements' }),
	],
	[true, true, true],
);
check(
	'deleting the counter screen turns the coded counter off, and only it',
	[
		pieceScreenRemoved('respinCounter', ['respinCounter']),
		pieceScreenRemoved('enhancementDials', ['respinCounter']),
		pieceScreenRemoved('respinCounter', []),
	],
	[true, false, false],
);
check(
	'a counter mode copy removed is off in that mode only',
	[
		pieceScreenRemoved('respinCounter', ['respinCounter-gold'], 'gold'),
		pieceScreenRemoved('respinCounter', ['respinCounter-gold'], 'silver'),
	],
	[true, false],
);
check(
	'deleting the Enhancements screen turns the coded dials off',
	pieceScreenRemoved('enhancementDials', ['enhancements']),
	true,
);

const fullSet = [
	{ id: 'basegame' },
	{ id: 'respinCounter', modeId: 'holdAndWin' },
	{ id: 'respinCounter-gold', modeId: 'gold' },
	{ id: 'featureTotalBanner', modeId: 'holdAndWin' },
	{ id: 'pots' },
];
check(
	'a layout without the Hold and Win screens: every built-in it draws is listed, no other screen',
	missingBuiltInScreens(fullSet, [{ id: 'basegame' }], []).map((scene) => scene.id),
	['respinCounter', 'respinCounter-gold', 'featureTotalBanner', 'pots'],
);
check(
	'a screen in the layout or deleted by the author is not listed',
	missingBuiltInScreens(fullSet, [{ id: 'respinCounter' }], ['pots']).map((scene) => scene.id),
	['respinCounter-gold', 'featureTotalBanner'],
);

const nodesOf = (scene: Scene | undefined): LayoutNode[] => {
	const out: LayoutNode[] = [];
	const walk = (node: LayoutNode) => {
		out.push(node);
		if (node.kind === 'container') node.children.forEach(walk);
	};
	scene?.nodes.forEach(walk);
	return out;
};
const reference = holdAndWinReferenceLayout();
const total = reference.scenes.find((scene) => scene.id === 'featureTotalBanner');
const byLabel = (label: string) => nodesOf(total).find((node) => node.label === label);
const banner = byLabel('Banner');
check(
	'the banner pops as the coded one: from 60%, opaque, backOut, on every banner',
	banner?.elementFx,
	[
		{
			id: 'efx1',
			kind: 'popIn',
			trigger: 'cue',
			cue: HOLD_AND_WIN_BANNER_CUE,
			params: { from: 0.6, fade: false, overshoot: 0.1 },
		},
	],
);
const title = byLabel('Title');
check(
	'the title is the coded one: Arial bold, gold, black outline 5, at 0.28 of the cell',
	title?.kind === 'componentInstance'
		? {
				fontFamily: title.params?.fontFamily,
				fontWeight: title.params?.fontWeight,
				fill: title.params?.fill,
				strokeColor: title.params?.strokeColor,
				strokeWidth: title.params?.strokeWidth,
				fontSize: title.params?.fontSize,
				source: title.params?.source,
			}
		: undefined,
	{
		fontFamily: 'Arial',
		fontWeight: 'bold',
		fill: 0xffd24a,
		strokeColor: 0,
		strokeWidth: 5,
		fontSize: 120 * 0.28,
		source: 'holdAndWinBanner',
	},
);
const coinJackpot = reference.scenes.find((scene) => scene.id === 'coinJackpotBanner');
const detail = nodesOf(coinJackpot).find((node) => node.label === 'Detail');
check(
	'the detail is the coded one: white, black outline 5',
	detail?.kind === 'componentInstance'
		? [detail.params?.fill, detail.params?.strokeWidth, detail.params?.fontWeight]
		: undefined,
	[0xffffff, 5, 'bold'],
);
const plate = nodesOf(total).find((node) => node.label === 'Plate');
check(
	'the plate fades its fill only, as the coded one: the gold border stays solid',
	plate?.kind === 'rect' ? [plate.fillAlpha, plate.alpha, plate.borderColor] : undefined,
	[0.72, undefined, 0xffd24a],
);
const art: LayoutNode = { id: 'art', kind: 'sprite', x: 0, y: 0, assetKey: 'gold' };
const scaffold = engineOwnedOnly({
	...reference,
	scenes: reference.scenes.map((scene) =>
		scene.id === 'featureTotalBanner' ? { ...scene, nodes: [...scene.nodes, art] } : scene,
	),
});
const kept = scaffold.scenes.find((scene) => scene.id === 'featureTotalBanner');
check(
	'a new game keeps the banner screen: plate, title, pop; an author art drops',
	nodesOf(kept).map((node) => node.label ?? node.id),
	['Banner', 'Plate', 'Title'],
);

// A throw exits non-zero without Node's types, which this package does not carry.
if (failures) throw new Error(`${failures} removed-screens check(s) failed`);
console.log('\nremovedScreens: all checks passed');
