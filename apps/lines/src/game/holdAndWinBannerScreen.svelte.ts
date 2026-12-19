import { bannerScreenShows } from 'engine-layout';
import { isComponentMounted, sceneMountKey } from 'engine-layout/svelte';

import { stateHoldAndWinBanner } from './holdAndWinBanner.svelte';
import { activeModeScreen } from './respinScreens.svelte';

/** Is banner screen `screen` mounted — for a mode screen, the active respin mode's copy? */
const mounted = (screen: string): boolean =>
	isComponentMounted(sceneMountKey(activeModeScreen(screen)));

/** A banner screen's visibility source (`HOLD_AND_WIN_BANNER_SHOW_SOURCES`, reactive). */
export const bannerShows = (screen: string): boolean => {
	const current = stateHoldAndWinBanner.current;
	return current ? bannerScreenShows(current.kind, screen, mounted) : false;
};
