import type { ComponentDef } from './types';

/**
 * Component-def registry — the render-time lookup that resolves a
 * {@link ComponentDef} for a `componentInstance` node. The real runtime flow
 * fetches defs from R2 (see `docs/design/invisible-editor.md` §8.3); for the
 * engine render path the game/storybook supplies the resolved defs once at boot,
 * exactly as `registerBoundComponents` supplies coded components by name.
 *
 * Module-scoped — i.e. private to whichever copy of this package the importing
 * game pulls in. In a pnpm workspace each game gets its own bundled copy, so
 * there is no cross-game leakage even though we use a top-level `Map`. Games
 * should call `registerComponents` once at boot.
 */

/** Per-id record: the def an instance draws and whether it came from a built-in registration. */
interface RegistryEntry {
	def: ComponentDef;
	/**
	 * `true` when `def` came from a BUILT-IN registration — the lowest-precedence layer
	 * (built-in ◁ shared/project). A baked/project def (non-builtin) always wins, and a built-in
	 * registration replaces `def` ONLY when the current `def` is itself a built-in — so a built-in
	 * registered LATER in boot (e.g. the shared `registerBuyFeature` `featureCard`, which runs after
	 * `registerBakedComponents`) can never clobber the project's edited def (§8 "project shadows
	 * shared").
	 */
	fromBuiltin: boolean;
}

/** Options for {@link registerComponents}. */
export interface RegisterComponentsOptions {
	/**
	 * Mark this batch as ENGINE BUILT-IN defs (`BUILTIN_COMPONENTS`) — the lowest
	 * precedence. A built-in SEEDS an id that has no def yet, but never overrides a def
	 * already registered from a higher-precedence source (a baked/project def), whatever
	 * the boot order. Omit (default `false`) for baked/project/story registrations, which
	 * always take precedence — so `registerBakedComponents(...)`'s project `featureCard`
	 * survives the shared `registerBuyFeature()` built-in registration that runs later.
	 */
	builtin?: boolean;
}

const registry = new Map<string, RegistryEntry>();

/**
 * Max `componentInstance` nesting depth a renderer expands (root scene = depth 0).
 * Beyond this, expansion stops (§8.9 "Nesting"). Four levels: a component can hold a built-in
 * that itself repeats or nests one (screen → widget → counter → segment), and one more for a reel
 * frame holding a row of dials, each with a Dial Roll in its art. Lives here —
 * a Svelte-free module re-exported from `index.ts` — so both renderers (the engine
 * `ComponentInstance` and the editor's own canvas) share ONE source of truth.
 */
export const MAX_COMPONENT_DEPTH = 4;

/**
 * Register component defs. Each call sets the id's def, so a placed instance always draws the
 * latest registered def (§8.9: placements follow the latest saved def, owner decision 2026-12-03)
 * — the game's boot `registerComponents(BUILTIN…, { builtin: true })` runs first, then
 * `registerBakedComponents()` replaces them with the project's edited defs.
 *
 * PRECEDENCE (`options.builtin`, §8 "project shadows shared"): a batch flagged
 * `builtin` is the lowest layer — it seeds an id but never overrides a def already
 * registered from a higher-precedence (baked/project) source, so boot order can't let a
 * built-in clobber the project's edit. A non-builtin batch always wins.
 */
export function registerComponents(
	map: Record<string, ComponentDef>,
	options: RegisterComponentsOptions = {},
): void {
	const builtin = options.builtin === true;
	for (const [id, def] of Object.entries(map)) {
		const entry = registry.get(id);
		if (!entry || !builtin || entry.fromBuiltin) registry.set(id, { def, fromBuiltin: builtin });
	}
}

/** The registered {@link ComponentDef} for `id` — the latest one, the def every placement draws. */
export function getComponent(id: string): ComponentDef | undefined {
	return registry.get(id)?.def;
}

export function clearComponents(): void {
	registry.clear();
}
