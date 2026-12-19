/**
 * THE AUTHORED SCREENS OF THE HOLD AND WIN BANNER — the one coded banner (`apps/lines`
 * `HoldAndWinBanner.svelte`) every Hold and Win beat announces itself with, and the operator platform
 * jackpot's celebration too. Each banner kind has screens that draw it instead; while one of them is
 * MOUNTED (for a mode screen, the active respin mode's copy) the coded banner steps aside and that
 * screen draws it, so the two never draw together. A kind lists its screens in preference order: the
 * first one mounted draws it.
 */
export const HOLD_AND_WIN_BANNER_SCREENS = {
	luckySpin: ['luckySpin'],
	jackpot: ['jackpotWin'],
	/** The platform jackpot's own screen, else the Hold and Win jackpot's, which drew it before the
	 *  platform jackpot had one. */
	platformJackpot: ['platformJackpotBanner', 'jackpotWin'],
	coinJackpot: ['coinJackpotBanner'],
	jackpotUpgrade: ['jackpotUpgradeBanner'],
	instantWin: ['instantWinBanner'],
	wheelPrize: ['wheelPrizeBanner'],
	randomMetre: ['randomMetreBanner'],
	meterFull: ['potFullBanner'],
	modifiersActive: ['modifiersActiveBanner'],
	modifiersUnlocked: ['modifiersUnlockedBanner'],
	upgrade: ['upgradeBanner'],
	rowUnlocked: ['rowUnlockedBanner'],
	enhancementsActive: ['enhancementsBanner'],
	superBonus: ['superBonusBanner'],
	featureTopUp: ['featureTopUpBanner'],
	/** The tap screen while a flow shows it, else the banner screen the game mounts itself. */
	featureIntro: ['featureIntro', 'featureIntroBanner'],
	featureTotal: ['featureTotalBanner'],
	featureOutro: ['featureOutro', 'featureOutroBanner'],
} as const satisfies Record<string, readonly string[]>;

/**
 * The cue the game fires each time a banner goes up, a banner replacing one still up included. A
 * banner screen's entrance (the template's Pop in) plays on it, as the coded banner pops on every
 * new banner.
 */
export const HOLD_AND_WIN_BANNER_CUE = 'holdAndWinBanner';

/** Which beat put the banner up. */
export type HoldAndWinBannerKind = keyof typeof HOLD_AND_WIN_BANNER_SCREENS;

/**
 * Each banner screen's visibility source: true while a banner it draws is up and no screen that
 * kind prefers over it is mounted to draw it. The feature intro and outro tap screens have none —
 * a flow holds the round on them — but their banner screens do.
 */
export const HOLD_AND_WIN_BANNER_SHOW_SOURCES = {
	luckySpin: 'luckySpinShow',
	jackpotWin: 'jackpotWinShow',
	platformJackpotBanner: 'platformJackpotBannerShow',
	coinJackpotBanner: 'coinJackpotBannerShow',
	jackpotUpgradeBanner: 'jackpotUpgradeBannerShow',
	instantWinBanner: 'instantWinBannerShow',
	wheelPrizeBanner: 'wheelPrizeBannerShow',
	randomMetreBanner: 'randomMetreBannerShow',
	potFullBanner: 'potFullBannerShow',
	modifiersActiveBanner: 'modifiersActiveBannerShow',
	modifiersUnlockedBanner: 'modifiersUnlockedBannerShow',
	upgradeBanner: 'upgradeBannerShow',
	rowUnlockedBanner: 'rowUnlockedBannerShow',
	enhancementsBanner: 'enhancementsBannerShow',
	superBonusBanner: 'superBonusBannerShow',
	featureTopUpBanner: 'featureTopUpBannerShow',
	featureIntroBanner: 'featureIntroBannerShow',
	featureTotalBanner: 'featureTotalBannerShow',
	featureOutroBanner: 'featureOutroBannerShow',
} as const satisfies Record<string, string>;

/**
 * The banner screens the game mounts ITSELF whenever the layout has them — on the coded path like
 * any author screen, and under a driven flow that never shows one (a flow that shows it owns it).
 * Each is gated on its own source, so it draws exactly while its banner is up: putting art on one is
 * the whole job, with no flow wiring. The Lucky Spin and jackpot-win screens and the intro and
 * outro tap screens are not here: they stay a flow's to show around their beat, so a project that
 * has one its flow never shows keeps the coded banner it plays today.
 */
export const SELF_MOUNTED_BANNER_SCREENS: readonly string[] = [
	'platformJackpotBanner',
	'coinJackpotBanner',
	'jackpotUpgradeBanner',
	'instantWinBanner',
	'wheelPrizeBanner',
	'randomMetreBanner',
	'potFullBanner',
	'modifiersActiveBanner',
	'modifiersUnlockedBanner',
	'upgradeBanner',
	'rowUnlockedBanner',
	'enhancementsBanner',
	'superBonusBanner',
	'featureTopUpBanner',
	'featureIntroBanner',
	'featureTotalBanner',
	'featureOutroBanner',
];

/**
 * The screen that draws a `kind` banner: the first of its screens that `mounted` says is up, else
 * `undefined` (the coded banner draws it).
 */
export const bannerScreenFor = (
	kind: HoldAndWinBannerKind,
	mounted: (screen: string) => boolean,
): string | undefined => {
	const screens: readonly string[] = HOLD_AND_WIN_BANNER_SCREENS[kind];
	return screens.find(mounted);
};

/**
 * Is `screen`'s visibility source on while a `kind` banner is up? When `screen` draws that kind and
 * no screen the kind prefers over it is mounted. It does not ask whether `screen` itself is mounted,
 * so a component elsewhere gated on the source shows with the banner.
 */
export const bannerScreenShows = (
	kind: HoldAndWinBannerKind,
	screen: string,
	mounted: (screen: string) => boolean,
): boolean => {
	const screens: readonly string[] = HOLD_AND_WIN_BANNER_SCREENS[kind];
	const at = screens.indexOf(screen);
	return at >= 0 && !screens.slice(0, at).some(mounted);
};

/**
 * Is `scene` a self-mounted banner screen, or a respin mode's copy of one? A new game's scaffold
 * carries every one (each draws the built-in banner exactly); the bulk "add screens" actions leave
 * them out, so an older game keeps the built-in banner until an author adds a popup's screen.
 */
export const isSelfMountedBannerScreen = (scene: { id: string; modeId?: string }): boolean =>
	SELF_MOUNTED_BANNER_SCREENS.some(
		(id) => scene.id === id || (scene.modeId !== undefined && scene.id === `${id}-${scene.modeId}`),
	);

/**
 * Did the author delete every screen that draws a `kind` banner (`LayoutDoc.removedScreens`)? Then
 * the built-in banner does not draw it either: the beat keeps its timing and shows nothing. `mode`
 * is the respin mode playing now, whose copy of a screen is `<screen>-<mode>`. Ask it only when no
 * screen for the kind is mounted ({@link bannerScreenFor}).
 */
export const bannerScreenRemoved = (
	kind: HoldAndWinBannerKind,
	removed: readonly string[],
	mode?: string,
): boolean => {
	if (removed.length === 0) return false;
	const screens: readonly string[] = HOLD_AND_WIN_BANNER_SCREENS[kind];
	return screens.some(
		(id) => removed.includes(id) || (mode !== undefined && removed.includes(`${id}-${mode}`)),
	);
};

/**
 * The coded Hold and Win pieces that step aside for an authored twin, by the template screen that
 * places the twin: the respin counter, the column letters, the wheel, the locked cells' plate and
 * the flights' "+N" label (mode screens), the enhancement dials and the pots (base screens), and a
 * coin board's line overlay, ×N marks, inactive cells and lines selector (its base screens).
 */
export const HOLD_AND_WIN_PIECE_SCREENS = {
	respinCounter: 'respinCounter',
	enhancementDials: 'enhancements',
	pots: 'pots',
	letters: 'letters',
	wheel: 'wheel',
	lockedRows: 'lockedRows',
	flightLabels: 'flightLabels',
	lineOverlay: 'respinBoard',
	lineMultiples: 'lineMultiples',
	inactiveCells: 'inactiveCells',
	linesSelector: 'linesSelector',
} as const;

export type HoldAndWinPiece = keyof typeof HOLD_AND_WIN_PIECE_SCREENS;

/**
 * The piece screens that only PLACE a piece the board stamps cell by cell (a Locked Row, Line
 * Multiples, Inactive Cells, Flight Labels): their placers draw nothing where they stand. The game
 * mounts them itself, like the self-mounted banner screens, so a component an author points one at
 * draws in play with no flow wiring; a flow that shows one owns it.
 */
export const STAMP_PLACER_SCREENS: readonly string[] = [
	HOLD_AND_WIN_PIECE_SCREENS.lockedRows,
	HOLD_AND_WIN_PIECE_SCREENS.flightLabels,
	HOLD_AND_WIN_PIECE_SCREENS.lineMultiples,
	HOLD_AND_WIN_PIECE_SCREENS.inactiveCells,
];

/**
 * The piece screens the game mounts itself, like the self-mounted banner screens: the stamp placers'
 * and a coin board's Lines selector, which shows on its own source. A flow that shows one owns it.
 */
export const SELF_MOUNTED_PIECE_SCREENS: readonly string[] = [
	...STAMP_PLACER_SCREENS,
	HOLD_AND_WIN_PIECE_SCREENS.linesSelector,
];

/**
 * Did the author delete the screen that carries `piece` (for a mode screen, its copy for respin
 * mode `mode` or the original)? Then the coded piece stays off as well.
 */
export const pieceScreenRemoved = (
	piece: HoldAndWinPiece,
	removed: readonly string[],
	mode?: string,
): boolean => {
	const id = HOLD_AND_WIN_PIECE_SCREENS[piece];
	return removed.includes(id) || (mode !== undefined && removed.includes(`${id}-${mode}`));
};

const isScreen = (scene: { id: string; modeId?: string }, id: string): boolean =>
	scene.id === id || (scene.modeId !== undefined && scene.id === `${id}-${scene.modeId}`);

/**
 * Does the engine draw a built-in in `scene`'s place when the layout lacks it? Deleting such a
 * screen in the Scene Editor records it in `LayoutDoc.removedScreens`, so the built-in stays off.
 */
export const screenHasBuiltIn = (scene: { id: string; modeId?: string }): boolean =>
	Object.values(HOLD_AND_WIN_BANNER_SCREENS).some((screens) =>
		(screens as readonly string[]).some((id) => isScreen(scene, id)),
	) || Object.values(HOLD_AND_WIN_PIECE_SCREENS).some((id) => isScreen(scene, id));

/**
 * The screens of the game's full set (`full`) the engine draws a built-in for because the layout
 * lacks them: each has a built-in twin, is not in `scenes`, and was not deleted by the author
 * (`removed`, whose built-in already stays off). Adding them puts every Hold and Win piece the game
 * draws in the Scene Editor, each drawing the built-in exactly.
 */
export const missingBuiltInScreens = <T extends { id: string; modeId?: string }>(
	full: readonly T[],
	scenes: readonly { id: string }[],
	removed: readonly string[],
): T[] =>
	full.filter(
		(ref) =>
			screenHasBuiltIn(ref) &&
			!removed.includes(ref.id) &&
			!scenes.some((scene) => scene.id === ref.id),
	);

/** `removed` plus `deleted` when it has a built-in twin; the list a delete writes. */
export const withRemovedScreen = (
	removed: readonly string[],
	deleted: { id: string; modeId?: string },
): string[] =>
	screenHasBuiltIn(deleted) && !removed.includes(deleted.id)
		? [...removed, deleted.id]
		: [...removed];
