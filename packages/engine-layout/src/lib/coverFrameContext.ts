import { getContext, setContext } from 'svelte';

/**
 * Set by a start-up screen's `<LayoutScene>` (`startup`): its full-window art covers the layout's
 * `anchorFrame` (the portrait column on a wide window) instead of the window, so a title picture
 * stays whole. Absent ⇒ art covers the window.
 */
const COVER_FRAME_KEY = Symbol('engine-layout:coverFrame');

export function setCoversAnchorFrame(): void {
	setContext(COVER_FRAME_KEY, true);
}

export function getCoversAnchorFrame(): boolean {
	return getContext<boolean | undefined>(COVER_FRAME_KEY) === true;
}
