import {
	bannerScreenFor,
	bannerScreenRemoved,
	bannerScreenShows,
	pieceScreenRemoved,
	type HoldAndWinPiece,
} from 'engine-layout';
import { isComponentMounted, sceneMountKey } from 'engine-layout/svelte';

import { stateHoldAndWinBanner } from './holdAndWinBanner.svelte';
import { activeRespinMode } from './activeRespinMode.svelte';
import { activeModeScreen, removedScreens } from './respinScreens.svelte';

/** Is banner screen `screen` mounted — for a mode screen, the active respin mode's copy? */
const mounted = (screen: string): boolean =>
	isComponentMounted(sceneMountKey(activeModeScreen(screen)));

/**
 * WHICH AUTHORED SCREEN DRAWS THE BANNER UP NOW (reactive), by its reference id; `undefined` when
 * none is mounted, or no banner is up, and the coded banner draws it. The coded banner steps aside
 * on it.
 */
export const bannerScreen = (): string | undefined => {
	const current = stateHoldAndWinBanner.current;
	return current ? bannerScreenFor(current.kind, mounted) : undefined;
};

/** A banner screen's visibility source (`HOLD_AND_WIN_BANNER_SHOW_SOURCES`, reactive). */
export const bannerShows = (screen: string): boolean => {
	const current = stateHoldAndWinBanner.current;
	return current ? bannerScreenShows(current.kind, screen, mounted) : false;
};

/**
 * Did the author delete the screen that draws the banner up now (reactive)? Then nothing draws it:
 * the built-in banner stays off and the beat keeps its timing.
 */
export const bannerRemoved = (): boolean => {
	const current = stateHoldAndWinBanner.current;
	return current
		? bannerScreenRemoved(current.kind, removedScreens(), activeRespinMode()?.mode)
		: false;
};

/**
 * Did the author delete the screen that carries `piece` — the respin counter, the enhancement
 * dials, the pots, the column letters, the wheel or the locked cells' plate (reactive)? Then the
 * coded piece stays off too.
 */
export const pieceRemoved = (piece: HoldAndWinPiece): boolean =>
	pieceScreenRemoved(piece, removedScreens(), activeRespinMode()?.mode);
