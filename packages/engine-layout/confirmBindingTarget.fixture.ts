/**
 * Offline fixture for which instance in a confirm scene receives the `<ConfirmDialog>` mount's
 * Yes/No actions and text (`confirmBindingTarget.ts`):
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs \
 *     packages/engine-layout/confirmBindingTarget.fixture.ts
 *
 * Pins: the built-in default scene binds `confirmDialog`; a Scene Editor copy of the built-in (a
 * fresh id that keeps the `confirm` + `cancel` signals) or a project-made dialog with those signals
 * gets the binding when no `confirmDialog` is placed; the built-in still wins over a copy; a
 * component declaring neither or only one of the two signals is skipped; nested and non-instance
 * nodes are ignored.
 */

import { CONFIRM_DIALOG_DEF } from './src/lib/builtinComponents.ts';
import { confirmBindingTarget } from './src/lib/confirmBindingTarget.ts';
import { defaultConfirmScene, CONFIRM_DIALOG_COMPONENT_ID } from './src/lib/confirmScene.ts';
import type { ComponentDef, LayoutNode, Scene } from './src/lib/types.ts';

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

const signal = (key: string) => ({ key });
const def = (id: string, signals?: string[]): ComponentDef => ({
	...CONFIRM_DIALOG_DEF,
	id,
	name: id,
	signals: signals?.map(signal),
});

// A Scene Editor duplicate keeps the built-in's tree and signals under a fresh id.
const COPY_ID = 'confirmDialog-copy-1';
const defs = new Map<string, ComponentDef>([
	[CONFIRM_DIALOG_COMPONENT_ID, CONFIRM_DIALOG_DEF],
	[COPY_ID, { ...CONFIRM_DIALOG_DEF, id: COPY_ID, name: 'Confirm Dialog copy' }],
	['myAreYouSure', def('myAreYouSure', ['confirm', 'cancel', 'enter'])],
	['badge', def('badge')],
	['halfDialog', def('halfDialog', ['confirm'])],
]);
const lookup = (id: string) => defs.get(id);

const instance = (id: string, componentId: string): LayoutNode => ({
	id,
	kind: 'componentInstance',
	x: 0,
	y: 0,
	componentId,
});
const scene = (nodes: LayoutNode[]): Scene => ({ id: 'buyConfirm', name: 'Confirm', nodes });
const backdrop: LayoutNode = {
	id: 'dim',
	kind: 'rect',
	x: 0,
	y: 0,
	width: 10,
	height: 10,
	color: 0,
};

check(
	"the built-in's default scene binds confirmDialog",
	confirmBindingTarget(defaultConfirmScene(), lookup),
	CONFIRM_DIALOG_COMPONENT_ID,
);
check(
	'a scene holding only a copy binds the copy',
	confirmBindingTarget(scene([backdrop, instance('dlg', COPY_ID)]), lookup),
	COPY_ID,
);
check(
	'a project-made dialog with confirm + cancel signals is bound',
	confirmBindingTarget(scene([backdrop, instance('dlg', 'myAreYouSure')]), lookup),
	'myAreYouSure',
);
check(
	'the built-in wins over a copy placed before it',
	confirmBindingTarget(
		scene([instance('copy', COPY_ID), instance('builtin', CONFIRM_DIALOG_COMPONENT_ID)]),
		lookup,
	),
	CONFIRM_DIALOG_COMPONENT_ID,
);
check(
	'a decorative component first is skipped for the dialog',
	confirmBindingTarget(scene([instance('b', 'badge'), instance('dlg', COPY_ID)]), lookup),
	COPY_ID,
);
check(
	'a component declaring only confirm is no target',
	confirmBindingTarget(scene([instance('h', 'halfDialog')]), lookup),
	undefined,
);
check(
	'an unregistered component is no target',
	confirmBindingTarget(scene([instance('x', 'missing')]), lookup),
	undefined,
);
check(
	'a dialog nested in a container is ignored',
	confirmBindingTarget(
		scene([
			{
				id: 'group',
				kind: 'container',
				x: 0,
				y: 0,
				children: [instance('dlg', COPY_ID), instance('builtin', CONFIRM_DIALOG_COMPONENT_ID)],
			},
		]),
		lookup,
	),
	undefined,
);
check(
	'a non-instance node carrying a componentId is ignored',
	confirmBindingTarget(
		scene([{ ...backdrop, componentId: CONFIRM_DIALOG_COMPONENT_ID } as LayoutNode]),
		lookup,
	),
	undefined,
);
check('no scene binds nothing', confirmBindingTarget(undefined, lookup), undefined);

// A throw exits non-zero without Node's types, which this package does not carry.
if (failures) throw new Error(`${failures} confirm binding target check(s) failed`);
console.log('\nconfirmBindingTarget: all checks passed');
