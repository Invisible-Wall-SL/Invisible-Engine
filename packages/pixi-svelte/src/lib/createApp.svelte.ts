import * as PIXI from 'pixi.js';

import type { LoadedAssets, Assets } from './types';

export function createApp({ assets }: { assets: Assets }) {
	const reset = () => {
		stateApp.loaded = false;
		stateApp.loadingProgress = 0;
		stateApp.loadingBarShown = false;
		stateApp.loadingHeld = false;
		stateApp.loadedAssets = {};
		stateApp.pixiApplication = undefined as PIXI.Application | undefined;
	};

	const stateApp = $state({
		reset,
		assets,
		loaded: false,
		loadingProgress: 0,
		/** A game's own loading bar has drawn while the game loads: a boot cover can lift. */
		loadingBarShown: false,
		/** Everything has loaded and only the boot screens are still playing: `loaded` follows. */
		loadingHeld: false,
		/** A boot cover (the engine mark) is over the game. Set by the host, kept across `reset`. */
		bootCovered: false,
		/** The least time the loading bar takes to fill once seen, ms (`loadingPace.ts`): 0 for none.
		 *  Set by the game, kept across `reset`. */
		loadingBarMinMs: 0,
		/** What the loader fetches first so the game's loading screen is up while the rest loads:
		 *  `null` while the game is still choosing, `undefined` for a game that names none. Kept
		 *  across `reset`, which runs after the game has set it. */
		bootAssetKeys: undefined as string[] | null | undefined,
		/** Settles once the game's own web fonts are in: nothing is drawn before, because a `<Text>`
		 *  is rasterised once and would keep the fallback font. Set by the game, never rejects, kept
		 *  across `reset`. */
		fontsReady: undefined as Promise<void> | undefined,
		loadedAssets: {} as LoadedAssets,
		pixiApplication: undefined as PIXI.Application | undefined,
	});

	return {
		stateApp,
	};
}

export type App = ReturnType<typeof createApp>;
