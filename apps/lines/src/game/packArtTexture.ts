import { parseScopedFrameRef } from 'engine-layout';

import { stateApp } from './stateApp';

type Drawing = typeof import('pixi-svelte/packReveal');
type Texture = Awaited<ReturnType<Drawing['loadTexture']>>;

const isUrl = (ref: string) => /^(https?:|data:|blob:|\/)/.test(ref);

/** A picture a foil mesh draws: a loaded asset or atlas frame by its reference, or a URL fetched now.
 *  `undefined` when there is none, and then a stand-in is drawn. */
export async function packArtTexture(
	art: Drawing,
	ref: string | undefined,
): Promise<Texture | undefined> {
	if (!ref) return undefined;
	if (isUrl(ref)) {
		try {
			return await art.loadTexture(ref);
		} catch (error) {
			console.warn(`[pack art] the image "${ref}" did not load; a stand-in is drawn`, error);
			return undefined;
		}
	}
	const assets = stateApp.loadedAssets as Record<string, unknown> | undefined;
	const found = assets?.[ref] ?? assets?.[parseScopedFrameRef(ref).region];
	return art.isTexture(found) ? found : undefined;
}
