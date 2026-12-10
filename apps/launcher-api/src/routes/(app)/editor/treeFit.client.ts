/**
 * FIT TO PICTURE, the browser half (`docs/design/arcade-prop-components.md` §10): the project's
 * Trees pictures (Game Config → Zone art → Scenery → Trees: the `Drawn with` picture and its
 * variants) read as pixels and fitted by `engine-layout/tree-fit`. A frame is cropped from its
 * sheet as every editor crop is (`regionCrop.ts`); a Flipbook clip by its first frame, in its
 * declared box when it has one, which is the texture `river.ts` sizes the tree by.
 */
import { parseScopedFrameRef } from 'engine-layout';
import {
	fitTreeFootprint,
	medianTreeFootprint,
	type TreeFit,
	type TreeFitMiss,
	type TreeFootprintBox,
} from 'engine-layout/tree-fit';
import { zoneArtOf, type ZoneArtSource } from 'game-config';

import { clipFrameAt, clipFrameBox, fetchClips } from './editorFlipbooks.client';
import { fetchRegions, type EditorRegion } from './editorRegions.client';
import { cropRegionToImageData } from './regionCrop';

/** The project's Trees row: its pictures and scale, or why there is none to fit. */
export type TreePictures = { sources: ZoneArtSource[]; scale: number } | { none: string };

const NO_TREES =
	'No Trees picture in this project (Game Config → Zone art → Scenery → Trees): the built-in trees already fit the half-cell trunk.';

/** Read the project's Trees row. */
export async function loadTreePictures(projectKey: string): Promise<TreePictures> {
	if (!projectKey) return { none: 'No project is open.' };
	const res = await fetch(`/api/game-config?project=${encodeURIComponent(projectKey)}`);
	if (!res.ok) return { none: `Could not read the Game Config (HTTP ${res.status}).` };
	const body = (await res.json()) as { doc: unknown };
	const trees = zoneArtOf(body.doc)?.['@trees'];
	if (!trees) return { none: NO_TREES };
	return { sources: [trees.source, ...(trees.variants ?? [])], scale: trees.scale ?? 1 };
}

/** One picture's fit, named as the Zone art card names it. */
export type TreePictureFit = { name: string; fit: TreeFit | TreeFitMiss | { error: string } };

const nameOf = (source: ZoneArtSource): string =>
	source.kind === 'sprite'
		? parseScopedFrameRef(source.region).region || source.region
		: source.kind === 'flipbook'
			? source.clip
			: source.kind;

async function pictureOf(source: ZoneArtSource): Promise<ImageData> {
	let assetKey: string | undefined;
	let name: string | undefined;
	let boxed: (r: EditorRegion) => EditorRegion = (r) => r;
	if (source.kind === 'sprite') {
		const ref = parseScopedFrameRef(source.region);
		assetKey = ref.assetKey;
		name = ref.region;
	} else if (source.kind === 'flipbook') {
		const clip = (await fetchClips()).find((c) => c.id === source.clip);
		if (!clip) throw new Error('its clip is gone');
		({ assetKey, region: name } = clipFrameAt(clip, 0));
		boxed = (r) => ({ ...r, ...clipFrameBox(clip, r) });
	} else throw new Error(`a ${source.kind} is not a picture`);
	if (!assetKey || !name) throw new Error('no frame');
	const set = await fetchRegions(assetKey);
	const region = set.regions.find((r) => r.name === name);
	if (!region) throw new Error(`its frame ${name} is not in its sheet`);
	return cropRegionToImageData(set, boxed(region));
}

/** Fit every picture, and the median footprint of those that fitted. */
export async function fitTreePictures(
	pictures: Extract<TreePictures, { sources: ZoneArtSource[] }>,
): Promise<{ box: TreeFootprintBox | undefined; fits: TreePictureFit[] }> {
	const fits = await Promise.all(
		pictures.sources.map(async (source): Promise<TreePictureFit> => {
			try {
				return {
					name: nameOf(source),
					fit: fitTreeFootprint(await pictureOf(source), pictures.scale),
				};
			} catch (e) {
				return { name: nameOf(source), fit: { error: e instanceof Error ? e.message : String(e) } };
			}
		}),
	);
	const fitted = fits.flatMap((f) => ('error' in f.fit ? [] : [f.fit]));
	return { box: medianTreeFootprint(fitted), fits };
}

/** One picture's line in the card's status: its side, or why it gave none. */
export function treeFitLine({ name, fit }: TreePictureFit): string {
	if ('error' in fit) return `${name}: not read (${fit.error})`;
	if ('empty' in fit) return `${name}: no opaque pixels`;
	const notes = [
		fit.wide ? 'as wide as the picture' : '',
		fit.clamped ? `held to the ${fit.clamped} (measured ${fit.measured})` : '',
		Math.abs(fit.offset) >= 0.1 ? `trunk ${fit.offset} cell off the foot` : '',
	].filter(Boolean);
	return `${name}: ${fit.box.w}${notes.length ? ` (${notes.join('; ')})` : ''}`;
}
