/**
 * BUY CONFIRM STAND-IN PINS — an offline guard that a buy confirm dialog which REPLACED the seeded
 * `confirm-dialog` node (a Scene Editor copy, or a project-made dialog declaring confirm + cancel)
 * still offers the `confirm-dialog.onConfirm` / `.onCancel` pins a Flow-run buy is wired to. The
 * game addresses that dialog as `confirm-dialog` (`confirmStandInNodeId`), so the projection
 * `/flow-v2` and the publish gate share must surface the same pins, or a flow that works in the game
 * reads as broken in the editor.
 *
 * Run: `pnpm --filter launcher-api run check:buy-confirm-stand-in-pins`
 */
import {
	CONFIRM_DIALOG_DEF,
	CONFIRM_DIALOG_NODE_ID,
	defaultConfirmScene,
	type ComponentDef,
	type LayoutNode,
	type Scene,
} from 'engine-layout';
import { instanceDefResolver, projectContainerEvents } from '../src/lib/flowV2Projection';

const fails: string[] = [];
const ok = (label: string, actual: unknown, expected: unknown): void => {
	const pass = JSON.stringify(actual) === JSON.stringify(expected);
	if (!pass) fails.push(`${label} — got ${JSON.stringify(actual)}`);
	console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}`);
};

const COPY_ID = 'c_copy';
const copyDef: ComponentDef = { ...CONFIRM_DIALOG_DEF, id: COPY_ID, name: 'Confirm Dialog copy' };
const resolve = instanceDefResolver([copyDef]);

const instance = (id: string, componentId: string): LayoutNode => ({
	id,
	kind: 'componentInstance',
	x: 0,
	y: 0,
	componentId,
});
const sceneOf = (id: string, nodes: LayoutNode[]): Scene => ({ id, name: id, nodes });

const pinIds = (scene: Scene, withResolver = true): string[] =>
	(
		projectContainerEvents(
			[{ id: 'c', sceneId: scene.id, z: 0 }],
			[scene],
			withResolver ? resolve : undefined,
		).c ?? []
	)
		.map((decl) => decl.id)
		.sort();

ok('the seeded buy confirm offers the confirm-dialog pins', pinIds(defaultConfirmScene()), [
	'confirm-dialog.onCancel',
	'confirm-dialog.onConfirm',
]);
ok(
	'a copy that replaced the seeded dialog offers the confirm-dialog pins',
	pinIds(sceneOf('buyConfirm', [instance('n_copy', COPY_ID)])),
	['confirm-dialog.onCancel', 'confirm-dialog.onConfirm'],
);
ok(
	'the built-in under a fresh node id keeps its own pins and adds the confirm-dialog ones',
	pinIds(sceneOf('buyConfirm', [instance('n_builtin', 'confirmDialog')])),
	[
		'confirm-dialog.onCancel',
		'confirm-dialog.onConfirm',
		'n_builtin.onCancel',
		'n_builtin.onConfirm',
	],
);
ok(
	'a scene that still holds the seeded dialog adds nothing for a copy beside it',
	pinIds(
		sceneOf('buyConfirm', [
			instance(CONFIRM_DIALOG_NODE_ID, 'confirmDialog'),
			instance('n_copy', COPY_ID),
		]),
	),
	['confirm-dialog.onCancel', 'confirm-dialog.onConfirm'],
);
ok(
	'a copy on another screen is not the buy confirm',
	pinIds(sceneOf('popup', [instance('n_copy', COPY_ID)])),
	[],
);
ok(
	'a copy whose def cannot be resolved offers nothing',
	pinIds(sceneOf('buyConfirm', [instance('n_copy', COPY_ID)]), false),
	[],
);

if (fails.length) {
	console.error(`\n${fails.length} check(s) failed:\n  ${fails.join('\n  ')}`);
	process.exit(1);
}
console.log('\nbuy confirm stand-in pins: all checks passed');
