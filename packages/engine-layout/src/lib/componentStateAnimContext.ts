import { setContext, getContext } from 'svelte';

/**
 * Button-state-anim context for `componentInstance` expansion — the INTERACTION
 * sibling of `componentSignalContext`. `<ComponentInstance>` resolves the current
 * button state (hover / press / selected / disabled / spinning) for every rig node
 * carrying a `stateAnimations` map and writes the cascaded `{ animation, loop }` into
 * a reactive `nodeId → …` map provided here; the rig node inside `def.root` reads
 * its own entry via {@link getComponentStateAnims} and prefers it over both the
 * signal-cue override and its static `defaultAnimation`. No provider (a scene-level
 * rig, or a non-interactive component) ⇒ `undefined`, so that rig is
 * byte-identical to today — it just uses the signal cue / `defaultAnimation` (parity).
 */
const NS = '@@engine_layout_component_state_anims';

/** A rig's state playback. `replay` + `oncomplete` are set only while a "play to end" clip is
 * held: the token restarts it on a repeat press, the callback releases the hold at its end. */
export interface ComponentStateAnim {
	animation: string;
	loop?: boolean;
	replay?: number;
	oncomplete?: () => void;
}

export function setComponentStateAnims(map: Record<string, ComponentStateAnim>): void {
	setContext(NS, map);
}

export function getComponentStateAnims(): Record<string, ComponentStateAnim> | undefined {
	return getContext(NS);
}
