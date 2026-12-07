import {
	featureShotsFromIndex,
	gameInfoImageRefs,
	type FeatureShotEntry,
	type GameConfigDoc,
	type InfoShotsIndex,
} from 'game-config';
import { mapWithConcurrency } from './concurrency';
import { DEPLOY_WRITE_CONCURRENCY, DeployMirror } from './deployMirror';
import { loadGameConfigDoc } from './gameConfigStorage';
import { InfoShotRefusal, checkInfoShot, infoShotContentType } from './infoShotImage';
import { loadInfoShots } from './infoShotsStorage';
import { SUB, infoShotKey } from './projectPaths';
import { getObjectBytes, listAllObjects } from './r2';

/**
 * Export the info pages' image pictures into the game-loadable `deploy/info-shots/` subtree — the
 * rule-8 chain for the `image` picture kind (`docs/design/game-info-pages.md` §8.1). `/config`
 * draws an image straight from the project's `info-shots/` folder; a game loads it only from its
 * own assets. This copies the images the saved game info SHOWS (`gameInfoImageRefs`: not a hidden
 * rule's, nor an unused upload) — the ones a rule names and the captured feature shots shown
 * rules default to (§8.2 "Applying") — into:
 *
 *   <client>/<project>/deploy/info-shots/<key>
 *   <client>/<project>/deploy/info-shots/index.json   ← `InfoShotsIndex`: { [key]: { w, h, block? } }
 *
 * The index rides the bundle as `infoShots` (the bake and the runtime assemble embed it), the pull
 * mirrors the subtree (`GENERATED_SUBTREES`) and the game reads each picture's size off the index
 * before the file has loaded. `block` is how the game learns its feature shots: a shipped capture
 * carries the rule it pictures, and the game reads the shipped index with the same
 * `featureShotsFromIndex` this reads the project's with — so its map is this one, cut to the
 * images that shipped. A game with no image picture writes NOTHING — no index, no folder — and its
 * bundle carries no `infoShots`; what an earlier export left is pruned.
 */

export interface InfoShotsExport {
	/** The images that shipped, in the order the pages show them. */
	shots: InfoShotsIndex;
	/** Keys a shown rule names that did not ship: not in the project's index, the file is gone, or
	 *  it was replaced while it was being copied. The export's report, never embedded; the rule
	 *  draws no picture. */
	missing: string[];
}

export const INFO_SHOTS_SUBTREE = 'info-shots';

/**
 * The images a game of `config` shows, given the project's index (`shots`): the keys in page
 * order, and for each captured feature shot among them the rule it pictures. The one selection
 * the export and the re-stage of a published snapshot (`infoShotsRestage.ts`) both ship by.
 */
export function shownInfoShots(
	config: GameConfigDoc,
	shots: Readonly<Record<string, FeatureShotEntry>>,
): { keys: string[]; blockOf: Map<string, string> } {
	const featureShots = featureShotsFromIndex(shots);
	return {
		keys: gameInfoImageRefs(config, { featureShots }),
		blockOf: new Map(Object.entries(featureShots).map(([block, key]) => [key, block])),
	};
}

export async function exportInfoShots(
	clientKey: string,
	projectKey: string,
): Promise<InfoShotsExport> {
	const outPrefix = `${SUB.deploy(clientKey, projectKey)}/${INFO_SHOTS_SUBTREE}/`;
	const mirror = new DeployMirror(outPrefix);

	const nothing = async (): Promise<InfoShotsExport> => {
		await mirror.commit();
		return { shots: {}, missing: [] };
	};
	const config = await loadGameConfigDoc(clientKey, projectKey);
	if (!config) return nothing();
	// The project's index is read before the keys are known: its captures are the rules' defaults.
	const { doc } = await loadInfoShots(clientKey, projectKey);
	const { keys, blockOf } = shownInfoShots(config, doc.shots);
	if (!keys.length) return nothing();

	const held = new Map(
		(await listAllObjects(`${SUB.infoShots(clientKey, projectKey)}/`)).map((o) => [o.key, o]),
	);
	const copied = await mapWithConcurrency(keys, DEPLOY_WRITE_CONCURRENCY, async (key) => {
		// Listed first: a file the index does not know has no size to ship, so the game could not
		// lay the picture out.
		const entry = doc.shots[key];
		const source = infoShotKey(clientKey, projectKey, key);
		const object = held.get(source);
		if (!entry || !object) return null;
		let size = { w: entry.w, h: entry.h };
		let etag = object.etag ? `"${object.etag}"` : undefined;
		if (object.size !== entry.bytes) {
			// The file is not the one the index describes: a capture is replacing it, and has not
			// written its entry yet. The file's own header says how large it draws.
			const file = await getObjectBytes(source);
			if (!file) return null;
			try {
				const header = checkInfoShot(file.body);
				size = { w: header.w, h: header.h };
				etag = file.etag ?? undefined;
			} catch (e) {
				if (!(e instanceof InfoShotRefusal)) throw e;
				return null;
			}
		}
		// Pinned to the bytes that were sized, so a picture replaced meanwhile is not shipped
		// under another one's width and height.
		const shipped = await mirror.copy(source, `${outPrefix}${key}`, infoShotContentType(key), etag);
		return shipped ? size : null;
	});

	const shots: InfoShotsIndex = {};
	const missing: string[] = [];
	keys.forEach((key, i) => {
		const size = copied[i];
		if (!size) {
			missing.push(key);
			return;
		}
		const block = blockOf.get(key);
		shots[key] = { ...size, ...(block ? { block } : {}) };
	});
	if (missing.length) {
		console.warn(
			`[info-shots] "${projectKey}": ${missing.length} image(s) a rule shows are not in the ` +
				`project and draw nothing: [${missing.join(', ')}]`,
		);
	}
	if (Object.keys(shots).length) {
		await mirror.put(`${outPrefix}index.json`, JSON.stringify(shots, null, '\t'));
	}
	await mirror.commit();
	return { shots, missing };
}
