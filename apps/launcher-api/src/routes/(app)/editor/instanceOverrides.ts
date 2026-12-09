import {
	withStateAnimOption,
	type ButtonStateAnimations,
	type ComponentInstanceNode,
	type RigRestOverride,
	type StateAnimOption,
} from 'engine-layout';

/**
 * The per-placement rig edits of Properties' "Rig (this placement)" and flipbook rows: a rig
 * node's resting animation / loop / skin, its button-state animations, and the signal that drives
 * its cue, written onto the selected `componentInstance`. The Screens view and the Components view
 * (a nested placement) both call these, so the two cannot drift apart. An emptied entry is
 * dropped, and an emptied map leaves the field `undefined` (an untouched placement saves as
 * before). `scripts/check-editor-panel-wiring.ts` tests them.
 */

export function setInstanceStateAnim(
	node: ComponentInstanceNode,
	nodeId: string,
	state: keyof ButtonStateAnimations,
	animation: string,
): void {
	const all = { ...(node.stateAnimationOverrides ?? {}) };
	const map = { ...(all[nodeId] ?? {}) };
	const trimmed = animation.trim();
	if (trimmed) map[state] = { ...map[state], animation: trimmed };
	else delete map[state];
	if (Object.keys(map).length) all[nodeId] = map;
	else delete all[nodeId];
	node.stateAnimationOverrides = Object.keys(all).length ? all : undefined;
}

/** False (nothing written) until the state has an override animation. */
export function setInstanceStateAnimOption(
	node: ComponentInstanceNode,
	nodeId: string,
	state: keyof ButtonStateAnimations,
	option: StateAnimOption,
	on: boolean,
): boolean {
	const cur = node.stateAnimationOverrides?.[nodeId]?.[state];
	if (!cur) return false;
	const all = { ...(node.stateAnimationOverrides ?? {}) };
	all[nodeId] = { ...all[nodeId], [state]: withStateAnimOption(cur, option, on) };
	node.stateAnimationOverrides = all;
	return true;
}

/** Only the fields present in `patch` change; one set to `undefined` / `''` clears it. */
export function setInstanceRigRest(
	node: ComponentInstanceNode,
	nodeId: string,
	patch: Partial<RigRestOverride>,
): void {
	const all = { ...(node.spineRestOverrides ?? {}) };
	const cur: RigRestOverride = { ...(all[nodeId] ?? {}) };
	if ('defaultAnimation' in patch) {
		if (patch.defaultAnimation) cur.defaultAnimation = patch.defaultAnimation;
		else delete cur.defaultAnimation;
	}
	if ('loop' in patch) {
		if (patch.loop === undefined) delete cur.loop;
		else cur.loop = patch.loop;
	}
	if ('skin' in patch) {
		if (patch.skin) cur.skin = patch.skin;
		else delete cur.skin;
	}
	if (Object.keys(cur).length) all[nodeId] = cur;
	else delete all[nodeId];
	node.spineRestOverrides = Object.keys(all).length ? all : undefined;
}

/** `signal` empty ⇒ the cue's own `origSignal` drives it again. */
export function setInstanceCueSignal(
	node: ComponentInstanceNode,
	nodeId: string,
	origSignal: string,
	signal: string,
): void {
	const all = { ...(node.cueSignalOverrides ?? {}) };
	const map = { ...(all[nodeId] ?? {}) };
	const trimmed = signal.trim();
	if (trimmed) map[origSignal] = trimmed;
	else delete map[origSignal];
	if (Object.keys(map).length) all[nodeId] = map;
	else delete all[nodeId];
	node.cueSignalOverrides = Object.keys(all).length ? all : undefined;
}
