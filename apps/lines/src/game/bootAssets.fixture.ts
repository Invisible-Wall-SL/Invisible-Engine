/**
 * Offline fixture for the boot asset read: the keys the loader fetches first, so the game's own
 * loading screen is up while the rest of the game loads. `scripts/check-all.mjs` runs it with tsx.
 *
 * FIVE claims:
 *
 *  1. EVERY FORM. A rig or sheet named as a key, an editor-art `<key>::<region>` frame, a font by its
 *     family and a stock frame name each find their registered key.
 *  2. DEFS AND PARTS. A placed component's def (its param defaults too) is read, and a coded part
 *     brings the stock names it falls back to: a bare loading bar finds the stock bar frames.
 *  3. ONLY REGISTERED KEYS. A name nothing registers is not a key.
 *  4. SAFE ON ANY DATA. No scenes, or a cycle, gives no keys and does not throw.
 *  5. EXPORTED SHEETS. A sheet registered under its deployed file is found by the manifest a
 *     frame, a node or a project's param default names, and no other sheet is.
 */

import type { ComponentDef, Scene } from 'engine-layout';

import { bootAssetKeys } from './bootAssets.ts';

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown): void => {
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) {
		console.log(`ok   ${label}`);
	} else {
		failures++;
		console.error(`FAIL ${label}\n     got      ${a}\n     expected ${e}`);
	}
};

const assets = {
	'acme/game/editor-art/loading.json': {},
	'acme/game/editor-art/basegame.json': {},
	logoRig: {},
	'bakedFont/title': { family: 'Title Font' },
	progressBar: {},
	pressToContinueText: {},
	symbolsStatic: {},
};

const scene = (nodes: unknown[]): Scene =>
	({ id: 's', name: 'loading', nodes }) as unknown as Scene;

const sorted = (keys: string[]): string[] => [...keys].sort();

check(
	'1. a key, a scoped frame, a font family and a stock name',
	sorted(
		bootAssetKeys(
			[
				scene([
					{ kind: 'spine', assetKey: 'logoRig' },
					{ kind: 'sprite', frame: 'acme/game/editor-art/loading.json::T_Background' },
					{ kind: 'text', style: { fontFamily: 'Title Font' } },
					{ kind: 'sprite', assetKey: 'progressBarFrame.png' },
				]),
			],
			assets,
			() => undefined,
		),
	),
	['acme/game/editor-art/loading.json', 'bakedFont/title', 'logoRig', 'progressBar'],
);

const loadingBarDef = {
	id: 'loadingBar',
	root: { kind: 'container', children: [{ kind: 'container', bind: { component: 'LoadingBar' } }] },
	params: [{ key: 'imageFrame', default: 'progressBarFrame.png' }],
} as unknown as ComponentDef;
const tapDef = {
	id: 'tap',
	root: { kind: 'container', bind: { component: 'TapToContinue' } },
} as unknown as ComponentDef;
check(
	'2. a placed def and the stock its coded parts fall back to',
	sorted(
		bootAssetKeys(
			[
				scene([
					{ kind: 'componentInstance', componentId: 'loadingBar' },
					{ kind: 'componentInstance', componentId: 'tap' },
				]),
			],
			assets,
			(id) => ({ loadingBar: loadingBarDef, tap: tapDef })[id],
		),
	),
	['pressToContinueText', 'progressBar'],
);

check(
	'3. a name nothing registers is not a key',
	bootAssetKeys(
		[scene([{ kind: 'sprite', assetKey: 'acme/game/editor-art/missing.json' }])],
		assets,
		() => undefined,
	),
	[],
);

const loop: Record<string, unknown> = { kind: 'container', assetKey: 'logoRig' };
loop.children = [loop];
check(
	'4a. no scenes, no keys',
	bootAssetKeys([], assets, () => undefined),
	[],
);
check(
	'4b. a cycle ends',
	bootAssetKeys([scene([loop])], assets, () => undefined),
	['logoRig'],
);

const sheets = {
	'editorArt/editor-art/S_UI/S_UI.json': { namespace: 'acme/game/manifests/S_UI.json::' },
	'editorArt/editor-art/S_Bg/S_Bg.json': { namespace: 'acme/game/manifests/S_Bg.json::' },
	'editorArt/editor-art/S_Win/S_Win.json': { namespace: 'acme/game/manifests/S_Win.json::' },
};
check(
	'5a. exported sheets, by a scoped frame param and a node with its region apart',
	bootAssetKeys(
		[
			scene([
				{
					kind: 'componentInstance',
					componentId: 'loadingBar',
					params: { imageBackground: 'acme/game/manifests/S_UI.json::Bar' },
				},
				{ kind: 'sprite', assetKey: 'acme/game/manifests/S_Bg.json', region: 'Backdrop' },
			]),
		],
		sheets,
		() => undefined,
	),
	['editorArt/editor-art/S_UI/S_UI.json', 'editorArt/editor-art/S_Bg/S_Bg.json'],
);
check(
	"5b. a sheet only the project's param defaults name",
	bootAssetKeys(
		[scene([{ kind: 'componentInstance', componentId: 'loadingBar' }])],
		sheets,
		() => undefined,
		() => ({ imageFrame: 'acme/game/manifests/S_UI.json::Bar' }),
	),
	['editorArt/editor-art/S_UI/S_UI.json'],
);

if (failures) throw new Error(`bootAssets.fixture: ${failures} check(s) failed`);
console.log('\nall boot asset checks pass');
