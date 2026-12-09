import { Assets, Rectangle, Texture } from 'pixi.js';

import { infoShot, infoShotUrl, registeredInfoShots, type InfoShot } from './infoShots';

/**
 * Loading the info images (`infoShots.ts`). They are NOT in the boot load: a file is fetched the
 * first time an info page that shows it opens ({@link loadInfoShots}). Until it arrives its
 * `loadedAssets` entry is an empty texture of the FILE's size ({@link seatInfoShots}), so a
 * `<Sprite contain>` — the coded rules page's, the `infoRuleBlock` card's — fits and measures the
 * picture at its final size from the first frame, and the page does not move when the file lands.
 */

/** The game's `stateApp.loadedAssets`, read each time: the app reassigns it while it loads. */
type LoadedAssetsOf = () => Record<string, unknown>;

/** Each image's texture by key: its placeholder, then its file. */
const textures = new Map<string, Texture>();
const requested = new Set<string>();

/** Nothing to draw, at the file's size. */
const placeholder = ({ w, h }: InfoShot): Texture =>
	new Texture({ source: Texture.EMPTY.source, orig: new Rectangle(0, 0, w, h) });

/**
 * Give every registered info image its `loadedAssets` entry — the file once loaded, else its
 * placeholder. No request is made. A game that ships no info image adds nothing.
 */
export function seatInfoShots(loadedAssets: LoadedAssetsOf): void {
	for (const shot of registeredInfoShots()) {
		const assets = loadedAssets();
		if (assets[shot.assetKey]) continue;
		const texture = textures.get(shot.key) ?? placeholder(shot);
		textures.set(shot.key, texture);
		assets[shot.assetKey] = texture;
	}
}

/**
 * Load the info images `keys` that are registered and not yet requested (an info page showing them
 * has opened). A file that does not load leaves its picture empty, and says so once.
 */
export function loadInfoShots(keys: Iterable<string>, loadedAssets: LoadedAssetsOf): void {
	seatInfoShots(loadedAssets);
	for (const key of keys) {
		const shot = infoShot(key);
		const url = infoShotUrl(key);
		if (!shot || !url || requested.has(key)) continue;
		requested.add(key);
		Assets.load<Texture>({ src: url, data: { autoGenerateMipmaps: true } }).then(
			(texture) => {
				textures.set(key, texture);
				loadedAssets()[shot.assetKey] = texture;
			},
			(error: unknown) => {
				console.warn(`[info] the image "${key}" did not load, so its picture stays empty`, error);
			},
		);
	}
}
