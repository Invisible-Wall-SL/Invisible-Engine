/**
 * Offline fixture for the scan that decides which of the loader's draw-once warm-ups a game runs
 * beyond its Element FX and camera effects (`authoredGpuUses.ts`, read by `gpuWarmup.ts`). Run:
 *   pnpm check:all --only authoredGpuUses
 *
 * SIX claims:
 *  1. BLEND MODES. A backdrop-reading mode under any blend key (a layout node's `blendMode`, a
 *     particle config's, a list of them, in any case) is a use, in the renderer's own order; a
 *     GPU-native mode, or one the renderer does not draw through a filter, is not; a `blend` key
 *     that is not a render blend (a cinematic track's `replace`) is not.
 *  2. PARTICLE MATERIALS. An emitter layer's `material` naming a custom effect is a use, distinct by
 *     kind, params and the layer's blend (normal not kept); a `material` naming anything else is
 *     not.
 *  3. TINT. An online room whose rules run a module (its marks are drawn gold) is a use; rules
 *     without a module are not.
 *  4. FADE. A view's turn that cross-fades (`blend` over 0) is a use; a turn without one is not.
 *  6. TRANSITIONS. A layout's `transitionCue` row or a Flow's `screenTransition` action is a use;
 *     a doc with neither is not.
 *  5. ONLY WHAT IS USED, SAFE ON ANY DATA. A doc that names none of them warms none; nothing, a cycle
 *     or a scalar gives none and does not throw.
 */

import { authoredGpuUses } from './authoredGpuUses.ts';

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown): void => {
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) console.log(`ok   ${label}`);
	else {
		failures++;
		console.error(`FAIL ${label}\n     got      ${a}\n     expected ${e}`);
	}
};

const ADVANCED = ['overlay', 'lighten'] as const;
const NONE = {
	blendModes: [],
	particleMaterials: [],
	tint: false,
	fade: false,
	transitions: false,
};

const bundle = {
	doc: {
		scenes: [
			{
				id: 'bigWin',
				nodes: [
					{ id: 'rays', kind: 'sprite', blendMode: 'add' },
					{ id: 'flare', kind: 'sprite', blendMode: 'Lighten' },
				],
			},
		],
	},
	symbols: { layers: { WILD: [{ kind: 'sprite', blendMode: 'multiply' }] } },
	effects: [
		{
			id: 'coins',
			layers: [
				{
					key: 'sparks',
					config: { blendMode: 'overlay' },
					material: { kind: 'custom:sparkle', time: 'life' },
				},
				{ key: 'glints', material: { kind: 'custom:sparkle', time: 'loop' } },
				{ key: 'hot', material: { kind: 'custom:sparkle', params: { heat: 2 } } },
				{ key: 'plain', material: { kind: 'wobble' } },
			],
		},
	],
	cinematics: [{ tracks: [{ blend: 'replace', blendIn: 200 }] }],
};

const uses = authoredGpuUses(bundle, ADVANCED);
check('1. advanced modes under any blend key, in the renderer order', uses.blendModes, [
	'overlay',
	'lighten',
]);
check(
	'1. a list under a blend key counts',
	authoredGpuUses({ blendModes: ['normal', 'overlay'] }, ADVANCED).blendModes,
	['overlay'],
);
check(
	'1. native modes, unregistered modes and other blend keys are not uses',
	authoredGpuUses(
		{ a: { blendMode: 'screen' }, b: { blendMode: 'hue' }, c: { blend: 'overlay' } },
		ADVANCED,
	).blendModes,
	[],
);
check('2. custom materials, distinct by kind, params and blend', uses.particleMaterials, [
	{ kind: 'custom:sparkle', blendMode: 'overlay' },
	{ kind: 'custom:sparkle' },
	{ kind: 'custom:sparkle', params: { heat: 2 } },
]);
check(
	'2. a normal blend is not kept',
	authoredGpuUses(
		{ layers: [{ config: { blendMode: 'Normal' }, material: { kind: 'custom:a' } }] },
		ADVANCED,
	).particleMaterials,
	[{ kind: 'custom:a' }],
);
check(
	'6. a transition cue row is a use',
	authoredGpuUses({ settings: { transitionCue: { kind: 'custom:ripple' } } }, ADVANCED).transitions,
	true,
);
check(
	'6. a Flow screenTransition action is a use',
	authoredGpuUses({ nodes: [{ action: 'screenTransition', inputs: [] }] }, ADVANCED).transitions,
	true,
);
check('6. no transition, no use', uses.transitions, false);
check(
	'3. rules running a module tint',
	authoredGpuUses({ arcade: { online: { rules: { module: 'stains', zones: [] } } } }, ADVANCED)
		.tint,
	true,
);
check(
	'3. rules without a module do not',
	authoredGpuUses({ arcade: { online: { rules: { zones: [] } } } }, ADVANCED).tint,
	false,
);
check(
	'4. a turn that cross-fades fades',
	authoredGpuUses({ sheet: { views: [{ kind: 'iso', turn: { blend: 120 } }] } }, ADVANCED).fade,
	true,
);
check(
	'4. a turn without one does not',
	authoredGpuUses({ sheet: { views: [{ kind: 'iso', turn: { speed: 90, blend: 0 } }] } }, ADVANCED)
		.fade,
	false,
);
check(
	'5. a doc naming none warms none',
	authoredGpuUses({ doc: { scenes: [{ nodes: [{ kind: 'sprite' }] }] } }, ADVANCED),
	NONE,
);
const cycle: Record<string, unknown> = { blendMode: 'overlay' };
cycle.self = cycle;
check('5. a cycle is walked once', authoredGpuUses(cycle, ADVANCED).blendModes, ['overlay']);
for (const empty of [undefined, null, 7, 'overlay', []])
	check(`5. no uses in ${JSON.stringify(empty)}`, authoredGpuUses(empty, ADVANCED), NONE);

if (failures > 0) throw new Error(`authored GPU use fixture failed: ${failures} check(s)`);
console.log('\nall authored-GPU-use checks passed');
