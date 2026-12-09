/**
 * Guard that every per-placement control in Properties is connected in BOTH views that mount it:
 *   pnpm check:all --only check-editor-panel-wiring
 *
 * WHY. Properties' "Rig (this placement)" and flipbook rows (resting animation, loop, skin, button
 * state animations, driven-by-signal) call optional `onSetInstance*` props. The Screens view passed
 * them; the Components view did not, so on a nested placement every one of those picks did
 * nothing, silently (an optional prop called with `?.`).
 *
 *  1. every `onSetInstance*` prop `EditorProperties.svelte` declares is passed by the one
 *     `<EditorProperties` mount of `+page.svelte` (Screens) and of `ComponentWorkspace.svelte`
 *     (Components), source-scanned;
 *  2. both views write through the shared `instanceOverrides.ts` helpers (scanned), and those
 *     helpers set and clear each override the way the Screens view always has: an emptied entry
 *     dropped, an emptied map left `undefined`.
 *
 * What it cannot prove: the rows in a browser.
 */
import { readFileSync } from 'node:fs';

import type { ComponentInstanceNode } from 'engine-layout';

import {
	setInstanceCueSignal,
	setInstanceRigRest,
	setInstanceStateAnim,
	setInstanceStateAnimOption,
} from '../src/routes/(app)/editor/instanceOverrides';

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown): void {
	if (ok) return;
	failures += 1;
	console.error(`FAIL ${label}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const editorDir = new URL('../src/routes/(app)/editor/', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, editorDir), 'utf8');

// 1. The declared per-placement props, and each mount passing them.
const panel = read('EditorProperties.svelte');
const declared = [
	...new Set([...panel.matchAll(/^\s*(onSetInstance\w+)\??\s*:/gm)].map((m) => m[1])),
];
for (const expected of [
	'onSetInstanceParam',
	'onSetInstanceStateAnim',
	'onSetInstanceStateAnimOption',
	'onSetInstanceRigRest',
	'onSetInstanceCueSignal',
]) {
	check(
		`EditorProperties declares ${expected} (the scan reads the props)`,
		declared.includes(expected),
	);
}

/** The attribute text of the file's one `<EditorProperties` mount: up to the line that closes the
 * tag (`/>` or `>` alone on its line). */
function mountOf(file: string): string | null {
	const src = read(file);
	const starts = [...src.matchAll(/<EditorProperties\b/g)];
	check(`${file} mounts EditorProperties once`, starts.length === 1, starts.length);
	if (starts.length !== 1) return null;
	const from = starts[0].index ?? 0;
	const close = /\n\s*\/?>\s*\n/g;
	close.lastIndex = from;
	const end = close.exec(src);
	return end ? src.slice(from, end.index) : null;
}

for (const file of ['+page.svelte', 'ComponentWorkspace.svelte']) {
	const mount = mountOf(file);
	check(`${file}: the mount's closing line is found`, mount !== null);
	if (mount === null) continue;
	for (const prop of declared) {
		const passed = new RegExp(`(^|\\s)(${prop}\\s*=|\\{${prop}\\})`).test(mount);
		check(`${file} passes ${prop} to EditorProperties`, passed);
	}
	const src = read(file);
	check(`${file} imports the shared override helpers`, src.includes("from './instanceOverrides'"));
	for (const fn of [
		'setInstanceStateAnim(',
		'setInstanceStateAnimOption(',
		'setInstanceRigRest(',
		'setInstanceCueSignal(',
	]) {
		check(`${file} calls ${fn.slice(0, -1)}`, mount.includes(fn));
	}
}

// 2. The helpers.
const placement = (): ComponentInstanceNode => ({
	id: 'p',
	kind: 'componentInstance',
	componentId: 'button',
});

{
	const n = placement();
	setInstanceRigRest(n, 'rig', { skin: 'gold' });
	check('rest: skin set', same(n.spineRestOverrides, { rig: { skin: 'gold' } }), n);
	setInstanceRigRest(n, 'rig', { defaultAnimation: 'idle' });
	check(
		'rest: a patch keeps the other fields',
		same(n.spineRestOverrides, { rig: { skin: 'gold', defaultAnimation: 'idle' } }),
		n,
	);
	setInstanceRigRest(n, 'rig', { loop: false });
	check('rest: loop false is kept', n.spineRestOverrides?.rig.loop === false, n);
	setInstanceRigRest(n, 'rig', { loop: undefined });
	check('rest: loop cleared', !('loop' in (n.spineRestOverrides?.rig ?? {})), n);
	setInstanceRigRest(n, 'rig', { skin: '' });
	check('rest: skin cleared', same(n.spineRestOverrides, { rig: { defaultAnimation: 'idle' } }), n);
	setInstanceRigRest(n, 'rig', { defaultAnimation: undefined });
	check('rest: the emptied map leaves the field undefined', n.spineRestOverrides === undefined, n);
	check('rest: the key itself is still own (as before)', 'spineRestOverrides' in n);
}

{
	const n = placement();
	setInstanceStateAnim(n, 'rig', 'hover', '  glow  ');
	check(
		'state anim: trimmed and set',
		same(n.stateAnimationOverrides, { rig: { hover: { animation: 'glow' } } }),
		n,
	);
	check(
		'state anim option: refused before the state has an override',
		!setInstanceStateAnimOption(n, 'rig', 'pressed', 'loop', true) &&
			n.stateAnimationOverrides?.rig.pressed === undefined,
		n,
	);
	check('state anim option: loop on', setInstanceStateAnimOption(n, 'rig', 'hover', 'loop', true));
	check('state anim option: loop written', n.stateAnimationOverrides?.rig.hover?.loop === true, n);
	setInstanceStateAnimOption(n, 'rig', 'hover', 'playToEnd', true);
	check(
		'state anim option: play-to-end clears loop',
		same(n.stateAnimationOverrides, { rig: { hover: { animation: 'glow', playToEnd: true } } }),
		n,
	);
	setInstanceStateAnim(n, 'rig', 'hover', 'shine');
	check(
		'state anim: a new animation keeps the ticks',
		n.stateAnimationOverrides?.rig.hover?.playToEnd === true,
		n,
	);
	setInstanceStateAnim(n, 'rig', 'hover', '   ');
	check('state anim: blank clears, map left undefined', n.stateAnimationOverrides === undefined, n);
}

{
	const n = placement();
	setInstanceCueSignal(n, 'rig', 'win', ' bigWin ');
	setInstanceCueSignal(n, 'rig2', 'enter', 'spinStart');
	check(
		'cue signal: set per node',
		same(n.cueSignalOverrides, { rig: { win: 'bigWin' }, rig2: { enter: 'spinStart' } }),
		n,
	);
	setInstanceCueSignal(n, 'rig', 'win', '');
	check(
		'cue signal: cleared entry dropped',
		same(n.cueSignalOverrides, { rig2: { enter: 'spinStart' } }),
		n,
	);
	setInstanceCueSignal(n, 'rig2', 'enter', '');
	check('cue signal: emptied map left undefined', n.cueSignalOverrides === undefined, n);
}

{
	const n = placement();
	const before = { rig: { skin: 'a' } };
	n.spineRestOverrides = before;
	setInstanceRigRest(n, 'rig', { skin: 'b' });
	check(
		'rest: the previous map is not mutated (a fresh object is assigned)',
		before.rig.skin === 'a',
	);
}

if (failures) {
	console.error(`\ncheck-editor-panel-wiring: ${failures} failure(s)`);
	process.exit(1);
}
console.log(
	`check-editor-panel-wiring: ok (${declared.length} per-placement props wired in both views; helpers hold)`,
);
