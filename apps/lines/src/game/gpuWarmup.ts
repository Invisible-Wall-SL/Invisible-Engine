import { customElementFx } from 'constants-shared/elementFx';
import {
	CORRECTED_ADVANCED_BLEND_MODES,
	lookFilterWarmups,
	prewarmCameraEffects,
	warmBlendMode,
	type GpuWarmup,
} from 'pixi-svelte';
import { prewarmElementFx } from 'pixi-svelte/elementFx';
import { prewarmParticleMaterial } from 'pixi-svelte/particleMaterial';
import { prewarmScreenTransition } from 'pixi-svelte/screenFx';

import { bakedBundleData } from '../editor-scenes';
import { authoredFxUses } from './authoredFxUses';
import { authoredGpuUses } from './authoredGpuUses';

/**
 * The game's half of the loader's GPU warm-up (`pixi-svelte` `gpuWarmup.ts`): build, and draw once
 * into a tiny target, every program its docs can draw with beyond the textures, one program a step,
 * so none stalls the frame it first plays on. Only what the docs use: every Element FX and camera
 * effect (`authoredFxUses.ts`), the screen shell of each custom kind that plays over the stage when
 * the docs play screen transitions, every backdrop-reading blend mode, particle material, and tint or fade look
 * (`authoredGpuUses.ts`). Read when the load ends, after the runtime bundle and the custom effects
 * are in.
 */
export const gameFxWarmup: GpuWarmup = (renderer) => {
	const data = bakedBundleData();
	const uses = authoredFxUses(data);
	const gpu = authoredGpuUses(data, CORRECTED_ADVANCED_BLEND_MODES);
	const shells = gpu.transitions
		? [
				...new Set(
					uses.elementFx.map((use) => use.kind).filter((kind) => kind.startsWith('custom:')),
				),
			]
		: [];
	return [
		...uses.elementFx.map((use) => () => prewarmElementFx(renderer, use)),
		() => prewarmCameraEffects(renderer, uses.camera),
		...shells.map((kind) => () => prewarmScreenTransition(renderer, kind)),
		...gpu.blendModes.map((mode) => () => warmBlendMode(renderer, mode)),
		...gpu.particleMaterials.map((use) => () => {
			const effect = customElementFx(use.kind);
			if (effect) prewarmParticleMaterial(renderer, effect, use.params, use.blendMode);
		}),
		...lookFilterWarmups(renderer, gpu),
	];
};
