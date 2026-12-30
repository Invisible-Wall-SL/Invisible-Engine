/**
 * Offline fixture for where the win lines layer (`src/lib/winLineLayer.ts`):
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs \
 *     packages/engine-layout/winLineLayer.fixture.ts
 */

import { LAYER_BAND_TAKEOVER, sceneLayerZIndex } from './src/lib/layerOrder.ts';
import type { Scene } from './src/lib/types.ts';
import {
	moveSceneAroundWinLines,
	removeSceneAroundWinLines,
	winLineSlot,
	winLineZIndex,
	withWinLineSlot,
} from './src/lib/winLineLayer.ts';

let failures = 0;
const check = (label: string, ok: boolean, detail = ''): void => {
	console.log(`${ok ? '  ok ' : 'FAIL '} ${label}${ok ? '' : ` ${detail}`}`);
	if (!ok) failures += 1;
};
const scene = (id: string, extra: Partial<Scene> = {}): Scene => ({
	id,
	name: id,
	nodes: [],
	...extra,
});
/** The list as the editor shows it, the win lines as `*`. */
const show = (scenes: Scene[]): string => {
	const ids = scenes.map((s) => s.id);
	ids.splice(winLineSlot(scenes), 0, '*');
	return ids.join(' ');
};
const is = (label: string, scenes: Scene[], want: string): void =>
	check(label, show(scenes) === want, `${show(scenes)} ≠ ${want}`);

const list = [scene('loading'), scene('fore'), scene('basegame'), scene('hud'), scene('buy')];
const over = (scenes: Scene[], id: string): boolean =>
	winLineZIndex(scenes) > sceneLayerZIndex(scenes, id)!;

console.log('1. the default: over the base game, under what follows it');
is('right after the base game', list, 'loading fore basegame * hud buy');
check('over the board and its layers (z 0)', winLineZIndex(list) > 0);
check('over a foreground listed before it', over(list, 'fore') && over(list, 'basegame'));
check('under the HUD and a popup', !over(list, 'hud') && !over(list, 'buy'));
is('found by role', [scene('a'), scene('main', { role: 'basegame' }), scene('b')], 'a main * b');
const none = [scene('a'), scene('b')];
check('no base game screen: over the board, under every screen', winLineZIndex(none) === 99.5);
check('no screens at all: over the board', winLineZIndex([]) > 0);

console.log('2. dragged');
for (let slot = 0; slot <= list.length; slot += 1) {
	const moved = withWinLineSlot(list, slot);
	check(`slot ${slot} round-trips`, winLineSlot(moved) === slot, String(winLineSlot(moved)));
	check(`…on at most one screen`, moved.filter((s) => s.winLines).length === (slot === 3 ? 0 : 1));
}
const top = withWinLineSlot(list, 5);
check(
	'last: over every list screen',
	list.every((s) => over(top, s.id)),
);
check('…still under an Always on top screen', winLineZIndex(top) < LAYER_BAND_TAKEOVER);
is('dragged home stores nothing', withWinLineSlot(top, 3), 'loading fore basegame * hud buy');
check('the input is not changed', !list.some((s) => s.winLines));

console.log('3. a screen dragged past them');
is('a popup under them', moveSceneAroundWinLines(top, 4, 0), 'buy loading fore basegame hud *');
is('over them', moveSceneAroundWinLines(top, 1, 5, true), 'loading basegame hud buy * fore');
is('at their slot, under', moveSceneAroundWinLines(top, 1, 5), 'loading basegame hud buy fore *');
is(
	'default: HUD under them',
	moveSceneAroundWinLines(list, 3, 3),
	'loading fore basegame hud * buy',
);
is(
	'default: before the base game',
	moveSceneAroundWinLines(list, 3, 0),
	'hud loading fore basegame * buy',
);
is(
	'the foreground over them',
	moveSceneAroundWinLines(list, 1, 3, true),
	'loading basegame * fore hud buy',
);
is(
	'the base game takes its default along',
	moveSceneAroundWinLines(list, 2, 0),
	'basegame * loading fore hud buy',
);

console.log('4. a screen deleted');
const afterHud = withWinLineSlot(list, 4);
is(
	'the one they were stored on',
	removeSceneAroundWinLines(afterHud, 3),
	'loading fore basegame * buy',
);
is('another', removeSceneAroundWinLines(afterHud, 0), 'fore basegame hud * buy');

// A throw exits non-zero without Node's types, which this package does not carry.
if (failures) throw new Error(`${failures} win line layer check(s) failed`);
console.log('\nwinLineLayer.fixture: all ok');
