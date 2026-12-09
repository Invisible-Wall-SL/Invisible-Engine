import { shownSceneIds, type FlowDoc } from 'engine-flow-v2';
import {
	SELF_MOUNTED_BANNER_SCREENS,
	sceneLayerZIndex,
	STAMP_PLACER_SCREENS,
	type Scene,
} from 'engine-layout';

import { modeSceneBaseId } from './respinModes';

/** A banner screen as the game mounts it: its scene and the z it stacks at. */
export type EngineBannerScreen = { scene: Scene; z: number };

/** The screens the game mounts itself: the self-mounted banner screens and the stamp placers'. */
const ENGINE_MOUNTED_SCREENS: readonly string[] = [
	...SELF_MOUNTED_BANNER_SCREENS,
	...STAMP_PLACER_SCREENS,
];

/**
 * The banner and stamp-placer screens the game mounts itself under a driven flow.
 *
 * A driven flow owns every screen, so a banner screen it never shows would never mount and the coded
 * banner would keep drawing over the artist's art; a stamp placer's screen it never shows would never
 * name its component, and the coded piece would keep drawing. The game mounts each layout screen that:
 *  - is a self-mounted banner screen (`SELF_MOUNTED_BANNER_SCREENS`), a stamp placer's screen
 *    (`STAMP_PLACER_SCREENS`), or a respin mode's copy of one;
 *  - no `showContainer` of the flow shows (`shownSceneIds`). Declaring it does not count, since the
 *    `/flow-v2` editor declares every Scene-Editor screen; a flow that shows it anywhere owns it.
 *
 * A banner screen is gated on its own banner's source, so mounted it draws only while its banner is
 * up; a placer draws nothing where it stands. A mode screen mounts only while its mode is on screen
 * (the caller's `sceneInActiveModes`), as on the coded path's generic mount. The z is the screen's
 * own `sceneLayerZIndex`, the resolver every flow container uses. No driven flow ⇒ none: the coded
 * path mounts them with the other author screens.
 */
export const engineBannerScreens = (
	doc: FlowDoc,
	scenes: Scene[],
	{ drivesScreens }: { drivesScreens: boolean },
): EngineBannerScreen[] => {
	if (!drivesScreens) return [];
	const shown = shownSceneIds(doc);
	return scenes.flatMap((scene) => {
		if (!ENGINE_MOUNTED_SCREENS.includes(modeSceneBaseId(scene)) || shown.has(scene.id)) {
			return [];
		}
		const z = sceneLayerZIndex(scenes, scene.id);
		return z === undefined ? [] : [{ scene, z }];
	});
};
