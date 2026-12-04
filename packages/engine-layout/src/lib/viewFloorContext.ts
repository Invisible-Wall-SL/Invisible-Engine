import { getContext, setContext } from 'svelte';

/**
 * A FLOOR the content mounted under it may not reach below, as a live reader of its window y — the
 * line where the info page stops (`infoPages.ts` `infoPageFootY`), set by `<InfoScreens>` around an
 * authored info screen. A scroll viewport (`<Repeater>`) that would cross it ends there instead, so
 * nothing scrolls under the HUD band and the list's last item is still reached. Absent ⇒ no floor.
 */
const VIEW_FLOOR_KEY = Symbol('engine-layout:viewFloor');

export function setViewFloorContext(floor: () => number): void {
	setContext(VIEW_FLOOR_KEY, floor);
}

export function getViewFloorContext(): (() => number) | undefined {
	return getContext<(() => number) | undefined>(VIEW_FLOOR_KEY);
}
