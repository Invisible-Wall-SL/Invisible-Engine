import { LAYER_BAND_BASE } from './layerOrder';
import { basegameSceneId } from './sceneRole';
import type { Scene } from './types';

/**
 * Where the WIN LINES (the line and the amount it stamps) sit in the screens' layer order.
 *
 * They hold a SLOT in the Screens list: slot `n` is between `scenes[n - 1]` and `scenes[n]`, above
 * every screen before it and under every screen after it. By default they sit right after the base
 * game's screen: over the reels and all of its layers (a reel foreground included), under the HUD, the
 * popups and the celebrations that follow. The author moves them by dragging their row, stored on the
 * neighbouring screen (`Scene.winLines`), so it is saved, undone and copied with the screens.
 *
 * Only list positions count: an "Always on top" screen covers the lines, and a "Behind the reels" one
 * never does, wherever their rows are.
 */

const defaultSlot = (scenes: readonly Scene[]): number => {
	const id = basegameSceneId(scenes);
	return scenes.findIndex((scene) => scene.id === id) + 1;
};

const hasAuthoredSlot = (scenes: readonly Scene[]): boolean =>
	scenes.some((scene) => scene.winLines);

/** The win lines' slot: `0` is under every screen, `scenes.length` over every one. */
export const winLineSlot = (scenes: readonly Scene[]): number => {
	const index = scenes.findIndex((scene) => scene.winLines);
	if (index < 0) return defaultSlot(scenes);
	return scenes[index].winLines === 'below' ? index : index + 1;
};

/** The zIndex the win lines mount at, between the two list screens they sit between. */
export const winLineZIndex = (scenes: readonly Scene[]): number =>
	LAYER_BAND_BASE + winLineSlot(scenes) - 0.5;

/** The screens with the win lines moved to `slot`. The default slot stores nothing. */
export const withWinLineSlot = (scenes: readonly Scene[], slot: number): Scene[] => {
	const next = scenes.map((scene): Scene => {
		if (!scene.winLines) return scene;
		const rest = { ...scene };
		delete rest.winLines;
		return rest;
	});
	if (next.length === 0 || slot === defaultSlot(next)) return next;
	const index = Math.min(Math.max(slot - 1, 0), next.length - 1);
	next[index] = { ...next[index], winLines: slot <= 0 ? 'below' : 'above' };
	return next;
};

/**
 * Move screen `from` to `to` (an insert-before index in the CURRENT list), leaving the win lines
 * between the same screens. Dropped right at the lines' slot, the screen lands under them, or over
 * them with `overLines`.
 */
export const moveSceneAroundWinLines = (
	scenes: readonly Scene[],
	from: number,
	to: number,
	overLines = false,
): Scene[] => {
	const next = scenes.slice();
	const [moved] = next.splice(from, 1);
	const target = from < to ? to - 1 : to;
	next.splice(target, 0, moved);
	// The default slot follows the base game's own row.
	if (!hasAuthoredSlot(scenes) && moved.id === basegameSceneId(scenes)) return next;
	const slot = winLineSlot(scenes);
	const without = from < slot ? slot - 1 : slot;
	const under = target < without || (target === without && !overLines);
	return withWinLineSlot(next, under ? without + 1 : without);
};

/** Remove screen `index`, leaving the win lines between the same screens. */
export const removeSceneAroundWinLines = (scenes: readonly Scene[], index: number): Scene[] => {
	const next = scenes.filter((_, i) => i !== index);
	if (!hasAuthoredSlot(scenes)) return next;
	const slot = winLineSlot(scenes);
	return withWinLineSlot(next, index < slot ? slot - 1 : slot);
};
