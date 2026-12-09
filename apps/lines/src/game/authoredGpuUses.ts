/** One authored particle material: the custom effect a layer draws its particles through. */
export interface ParticleMaterialUse {
	kind: string;
	params?: Readonly<Record<string, unknown>>;
	/** The layer's blend (its config's `blendMode`) when not normal: another pipeline on Metal. */
	blendMode?: string;
}

/**
 * What the game's docs draw beyond their Element FX and camera effects (`authoredFxUses.ts`), each
 * with programs of its own that the loader builds ahead of play (`gpuWarmup.ts`):
 * - `blendModes`: the backdrop-reading blends (`overlay`, `lighten`) stored under a blend key (a
 *   layout node's or a symbol layer's `blendMode`, a particle config's), as `needsBackdropBlend`
 *   reads them, among `advanced` (the modes the renderer draws through a filter);
 * - `particleMaterials`: every emitter layer's `material` naming a custom effect (`custom:<id>`),
 *   by kind, params and the layer's blend, as the layer draws it;
 * - `tint`: an online room whose rules run a module, which marks players (drawn gold through a
 *   colour matrix);
 * - `fade`: a character view whose smooth turn cross-fades (`turn.blend` over 0 ms), which flattens
 *   a rig drawn by its sheet through an alpha filter while it fades.
 *
 * - `transitions`: the docs play a screen transition at all (a layout's `transitionCue` row, or a
 *   Flow's `screenTransition` action). A transition's kind is an Element FX kind, so
 *   `authoredFxUses` finds it; the game warms the screen shells of its custom kinds only when this
 *   is set, so a game without transitions builds none.
 */
export interface AuthoredGpuUses {
	blendModes: string[];
	particleMaterials: ParticleMaterialUse[];
	tint: boolean;
	fade: boolean;
	transitions: boolean;
}

/** The Flow's screen transition action (`engine-flow-v2` `SCREEN_TRANSITION_ACTION`). */
const SCREEN_TRANSITION_ACTION = 'screenTransition';

const BLEND_MODE_KEY = /^blend[-_]?modes?$/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	!!value && typeof value === 'object' && !Array.isArray(value);

/** One walk of the raw docs (any shape, cycles walked once). */
export function authoredGpuUses(data: unknown, advanced: readonly string[]): AuthoredGpuUses {
	const modes = new Set<string>();
	const materials = new Map<string, ParticleMaterialUse>();
	let tint = false;
	let fade = false;
	let transitions = false;
	const seen = new Set<object>();
	const blendValue = (value: unknown): void => {
		if (typeof value === 'string') {
			const mode = value.trim().toLowerCase();
			if (advanced.includes(mode)) modes.add(mode);
		} else if (Array.isArray(value)) value.forEach(blendValue);
	};
	const walk = (value: unknown): void => {
		if (!value || typeof value !== 'object' || seen.has(value)) return;
		seen.add(value);
		if (Array.isArray(value)) {
			for (const item of value) walk(item);
			return;
		}
		for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
			if (BLEND_MODE_KEY.test(key)) blendValue(item);
			else if (key === 'material' && isRecord(item) && typeof item.kind === 'string') {
				if (item.kind.startsWith('custom:')) {
					const params = isRecord(item.params) ? item.params : undefined;
					const config = (value as Record<string, unknown>).config;
					const raw = isRecord(config) ? config.blendMode : undefined;
					const blend = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
					const blendMode = blend && blend !== 'normal' ? blend : undefined;
					const id = `${item.kind} ${JSON.stringify(params ?? null)} ${blendMode ?? ''}`;
					if (!materials.has(id))
						materials.set(id, {
							kind: item.kind,
							...(params ? { params } : {}),
							...(blendMode ? { blendMode } : {}),
						});
				}
			} else if (key === 'rules' && isRecord(item)) {
				if (typeof item.module === 'string' && item.module.trim()) tint = true;
			} else if (key === 'turn' && isRecord(item)) {
				if (typeof item.blend === 'number' && item.blend > 0) fade = true;
			} else if (key === 'transitionCue' && isRecord(item)) transitions = true;
			if (item === SCREEN_TRANSITION_ACTION) transitions = true;
			walk(item);
		}
	};
	walk(data);
	return {
		blendModes: advanced.filter((mode) => modes.has(mode)),
		particleMaterials: [...materials.values()],
		tint,
		fade,
		transitions,
	};
}
