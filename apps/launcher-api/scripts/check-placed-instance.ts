/**
 * A component placed on a `background` screen instead of filling it (`coverFit: false`).
 *
 *   pnpm --filter launcher-api check:placed-instance
 *
 * Runs the real save normalizer, the spawn rule and the "Fill the window" untick. Where the game
 * draws a placed component is `packages/engine-layout/scripts/test-cover-fit.mjs`.
 */
import { isPlacedInstance, type LayoutNode } from 'engine-layout';

import { placeOnScreen, spawnsPlaced } from '../src/lib/editor/placedInstance';
import { normalizeDoc } from '../src/lib/server/editorStorage';

let failures = 0;
const check = (label: string, ok: boolean, detail: unknown = ''): void => {
	console.log(
		`${ok ? '  ok ' : 'FAIL '} ${label}${ok ? '' : `\n        ${JSON.stringify(detail)}`}`,
	);
	if (!ok) failures += 1;
};

const instance = (extra: Partial<LayoutNode> = {}): LayoutNode =>
	({
		id: 'n_1',
		kind: 'componentInstance',
		componentId: 'textBox',
		x: 100,
		y: 50,
		...extra,
	}) as LayoutNode;
const PORTRAIT = { width: 1080, height: 1920 };

console.log('save');
const nodes = [
	instance({ id: 'placed', coverFit: false, overrides: { portrait: { x: 0, y: 0 } } }),
	instance({ id: 'filled' }),
	{ id: 'group', kind: 'container', x: 0, y: 0, children: [instance({ coverFit: false })] },
];
const saved = normalizeDoc(
	JSON.parse(
		JSON.stringify({ version: 1, scenes: [{ id: 'bg', name: 'BG', space: 'background', nodes }] }),
	),
);
check(
	'a save keeps every node as written, the explicit false included',
	JSON.stringify(saved.scenes[0].nodes) === JSON.stringify(nodes),
	saved.scenes[0].nodes,
);
check('an unset coverFit stays unset', !('coverFit' in saved.scenes[0].nodes[1]));
check(
	'a second save changes nothing',
	JSON.stringify(normalizeDoc(JSON.parse(JSON.stringify(saved))).scenes) ===
		JSON.stringify(saved.scenes),
);

console.log('new placements');
check('a Text Box starts placed on a background screen', spawnsPlaced(instance(), 'background'));
for (const space of [undefined, 'game', 'standard', 'canvas'] as const)
	check(`not on a ${space ?? 'default'} screen`, !spawnsPlaced(instance(), space));
check(
	'another component fills by default',
	!spawnsPlaced(instance({ componentId: 'infoBar' } as Partial<LayoutNode>), 'background'),
);

console.log('unticking "Fill the window"');
const kept = instance({ scale: { x: 2, y: 1 } });
placeOnScreen(kept, PORTRAIT, 'portrait', 'desktop');
check('it is placed', isPlacedInstance(kept));
check(
	'a spot inside the frame and the scale are kept',
	kept.x === 100 && kept.y === 50 && kept.scale?.x === 2 && !kept.overrides,
	kept,
);
const lost = instance({ x: 1700, y: 540, overrides: { portrait: { alpha: 0.5 } } });
placeOnScreen(lost, PORTRAIT, 'portrait', 'desktop');
check(
	'off the portrait frame, it moves to its centre on that layout only',
	JSON.stringify([lost.x, lost.y, lost.overrides?.portrait]) ===
		JSON.stringify([1700, 540, { alpha: 0.5, x: 540, y: 960 }]),
	lost,
);
const base = instance({ x: -300, y: 40 });
placeOnScreen(base, { width: 1920, height: 1080 }, 'desktop', 'desktop');
check('on the base layout the node itself moves', base.x === 960 && base.y === 540, base);

console.log(failures === 0 ? '\nAll placed-instance assertions passed.' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
