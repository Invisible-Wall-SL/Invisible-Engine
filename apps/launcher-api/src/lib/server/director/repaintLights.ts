import { builtinSheetFromKey } from 'engine-layout';
import { buildRepaintModel, type RepaintSource } from '$lib/repaint';
import { loadRegionSet } from '../editorRegions';
import { getObjectBytes } from '../r2';
import { isSoftLight } from './repaintPixels';

/**
 * Which of a game's pictures are a soft light or shadow (ADR-0016 §4), for {@link RepaintSource}'s
 * `lights`: a glow painted as an object becomes a plate, and a dark edge a hole in the screen. A
 * picture that can't be read is not called one; painting it says why.
 */
export async function readLights(source: RepaintSource): Promise<Set<string>> {
	/** Only the game's own files and the shared sheets are read. */
	const readable = (key: string) =>
		key.startsWith('_shared/sheets/') || (source.root !== undefined && key.startsWith(source.root));
	const regions = new Map<string, Set<string>>();
	for (const { art } of buildRepaintModel(source).pieces.values()) {
		if (art?.kind !== 'picture' || builtinSheetFromKey(art.assetKey)) continue;
		if (!readable(art.assetKey)) continue;
		regions.set(art.assetKey, (regions.get(art.assetKey) ?? new Set()).add(art.region));
	}
	const found = await Promise.all(
		[...regions].map(async ([assetKey, names]) => {
			try {
				const set = await loadRegionSet(assetKey);
				const page = readable(set.pageKey) ? (await getObjectBytes(set.pageKey))?.body : undefined;
				if (!page) return [];
				const used = set.regions.filter((r) => names.has(r.name));
				const soft = await Promise.all(used.map((r) => isSoftLight(page, r).catch(() => false)));
				return used.filter((_, i) => soft[i]).map((r) => `${assetKey}::${r.name}`);
			} catch {
				return [];
			}
		}),
	);
	return new Set(found.flat());
}
