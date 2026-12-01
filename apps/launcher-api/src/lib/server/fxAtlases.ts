import { mapWithConcurrency } from './concurrency';
import { loadRegionSet } from './editorRegions';
import { SUB } from './projectPaths';
import { listObjects } from './r2';

export interface FxAtlas {
	/** Manifest R2 key — the value a layer keeps as `art.assetKey`. */
	manifestKey: string;
	label: string;
	regions: string[];
}

const basename = (k: string): string => {
	const i = k.lastIndexOf('/');
	return i === -1 ? k : k.slice(i + 1);
};

/** Each manifest costs several sequential R2 round-trips; overlapping them is the whole speed-up. */
const LOAD_CONCURRENCY = 8;

/**
 * The atlases an effect layer or a new rig may draw from: every manifest under the project's
 * `manifests/` that resolves with regions and a packed page. `/fx`'s picker, the Director FX adapter
 * and the Rigger's New rig panel list the same set, so what an agent may bind is what a person may
 * pick.
 */
export async function listFxAtlases(clientKey: string, projectKey: string): Promise<FxAtlas[]> {
	const manifestsPrefix = `${SUB.manifests(clientKey, projectKey)}/`;
	const listed = await listObjects(manifestsPrefix, 500);
	const manifestKeys = listed.keys.filter((k) => k.toLowerCase().endsWith('.json'));

	const loaded = await mapWithConcurrency(manifestKeys, LOAD_CONCURRENCY, async (manifestKey) => {
		const rs = await loadRegionSet(manifestKey);
		if (!rs.regions.length || !rs.pageKey) return null; // unusable (no regions or no page)
		return {
			manifestKey,
			label: basename(manifestKey)
				.replace(/^atlas_manifest_/, '')
				.replace(/\.json$/i, ''),
			regions: rs.regions.map((r) => r.name),
		};
	});
	const atlases = loaded.filter((a): a is FxAtlas => a !== null);
	atlases.sort((a, b) => a.label.localeCompare(b.label));
	return atlases;
}
