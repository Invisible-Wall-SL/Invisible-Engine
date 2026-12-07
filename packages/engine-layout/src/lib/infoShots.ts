import type { GameInfoPictureSide, GameInfoPictureSize, InfoShotsIndex } from 'game-config';

import { INFO_IMAGE_BOX_SHARE } from './infoRuleCard';

/**
 * The INFO IMAGES a game ships (`docs/design/game-info-pages.md` §8.1): plain image files a rules
 * block shows as its picture (`{ kind: 'image', key }`). The game registers the shipped index once
 * at boot ({@link registerInfoShots}, from its `bakedInfoShots()`); the coded rules page and the
 * `infoBlocks:*` items resolve a key here. The index carries each file's pixel size, so a page
 * lays its picture out before the file has loaded — `infoShotsLoad.ts` loads it when its page
 * first opens. Pure and Pixi-free; module-scoped like `registerFlipbooks`.
 */

/** One shipped info image: its file's pixel size and the `loadedAssets` key its texture is under. */
export interface InfoShot {
	key: string;
	w: number;
	h: number;
	assetKey: string;
}

/** The `loadedAssets` key of info image `key` — its path under the game's asset base. */
export const infoShotAssetKey = (key: string): string => `info-shots/${key}`;

const registry = new Map<string, InfoShot>();
let resolveUrl: ((key: string) => string) | undefined;

/**
 * Register the game's shipped info images: `index` is the bundle's `infoShots`, `urlFor` answers a
 * key's URL (read when the file loads, not here). The index IS the set — a later call replaces it,
 * and a game that ships none registers nothing.
 */
export function registerInfoShots(
	index: InfoShotsIndex | undefined,
	urlFor: (key: string) => string,
): void {
	registry.clear();
	resolveUrl = urlFor;
	for (const [key, size] of Object.entries(index ?? {})) {
		if (size.w > 0 && size.h > 0) {
			registry.set(key, { key, w: size.w, h: size.h, assetKey: infoShotAssetKey(key) });
		}
	}
}

/** Info image `key`, or `undefined` when the game ships none by that name — its picture then draws
 *  nothing and takes no room. */
export function infoShot(key: string): InfoShot | undefined {
	return registry.get(key);
}

export function registeredInfoShots(): InfoShot[] {
	return [...registry.values()];
}

/** Where info image `key` loads from. */
export function infoShotUrl(key: string): string | undefined {
	return registry.has(key) ? resolveUrl?.(key) : undefined;
}

export function clearInfoShots(): void {
	registry.clear();
	resolveUrl = undefined;
}

/** The registered info images `blocks` show as their picture, by key, once each. */
export function infoImageKeys(
	blocks: readonly { picture?: { kind: string; key?: string } }[],
): string[] {
	const keys = blocks.flatMap(({ picture }) =>
		picture?.kind === 'image' && picture.key && registry.has(picture.key) ? [picture.key] : [],
	);
	return [...new Set(keys)];
}

export interface InfoImageSize {
	w: number;
	h: number;
}

/**
 * The box an image picture is fitted in, for a rules column `contentWidth` wide in a list
 * `viewHeight` tall ({@link INFO_IMAGE_BOX_SHARE}): above its text the whole column across, beside
 * it the size's share of the column; the size's share of the list's height either way.
 */
export function infoImageBox(
	side: GameInfoPictureSide,
	size: GameInfoPictureSize,
	contentWidth: number,
	viewHeight: number,
): InfoImageSize {
	const share = INFO_IMAGE_BOX_SHARE[size];
	return {
		w: Math.max(0, side === 'above' ? contentWidth : contentWidth * share),
		h: Math.max(0, viewHeight * share),
	};
}

/** `image` fitted inside `box` at its own aspect, never larger than the file (1 file pixel to 1
 *  design pixel at most). */
export function fitInfoImage(image: InfoImageSize, box: InfoImageSize): InfoImageSize {
	const scale = Math.min(1, box.w / image.w, box.h / image.h);
	return { w: image.w * scale, h: image.h * scale };
}
