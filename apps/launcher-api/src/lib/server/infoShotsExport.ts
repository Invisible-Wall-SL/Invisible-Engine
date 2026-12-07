import { gameInfoImageRefs, type InfoShotsIndex } from 'game-config';
import { mapWithConcurrency } from './concurrency';
import { DEPLOY_WRITE_CONCURRENCY, DeployMirror } from './deployMirror';
import { loadGameConfigDoc } from './gameConfigStorage';
import { infoShotContentType } from './infoShotImage';
import { loadInfoShots } from './infoShotsStorage';
import { SUB, infoShotKey } from './projectPaths';

/**
 * Export the info pages' image pictures into the game-loadable `deploy/info-shots/` subtree — the
 * rule-8 chain for the `image` picture kind (`docs/design/game-info-pages.md` §8.1). `/config`
 * draws an image straight from the project's `info-shots/` folder; a game loads it only from its
 * own assets. This copies the images the saved game info SHOWS (`gameInfoImageRefs`: not a hidden
 * rule's, nor an unused upload) into:
 *
 *   <client>/<project>/deploy/info-shots/<key>
 *   <client>/<project>/deploy/info-shots/index.json   ← `InfoShotsIndex`: { [key]: { w, h } }
 *
 * The index rides the bundle as `infoShots` (the bake and the runtime assemble embed it), the pull
 * mirrors the subtree (`GENERATED_SUBTREES`) and the game reads each picture's size off the index
 * before the file has loaded. A game with no image picture writes NOTHING — no index, no folder —
 * and its bundle carries no `infoShots`; what an earlier export left is pruned.
 */

export interface InfoShotsExport {
	/** The images that shipped, in the order the pages show them. */
	shots: InfoShotsIndex;
	/** Keys a shown rule names that did not ship: not in the project's index, or the file is gone.
	 *  The export's report, never embedded; the rule draws no picture. */
	missing: string[];
}

export const INFO_SHOTS_SUBTREE = 'info-shots';

export async function exportInfoShots(
	clientKey: string,
	projectKey: string,
): Promise<InfoShotsExport> {
	const outPrefix = `${SUB.deploy(clientKey, projectKey)}/${INFO_SHOTS_SUBTREE}/`;
	const mirror = new DeployMirror(outPrefix);

	const config = await loadGameConfigDoc(clientKey, projectKey);
	const keys = config ? gameInfoImageRefs(config) : [];
	if (!keys.length) {
		await mirror.commit();
		return { shots: {}, missing: [] };
	}

	const { doc } = await loadInfoShots(clientKey, projectKey);
	const copied = await mapWithConcurrency(keys, DEPLOY_WRITE_CONCURRENCY, async (key) => {
		// Listed first: a file the index does not know has no size to ship, so the game could not
		// lay the picture out.
		if (!doc.shots[key]) return false;
		return mirror.copy(
			infoShotKey(clientKey, projectKey, key),
			`${outPrefix}${key}`,
			infoShotContentType(key),
		);
	});

	const shots: InfoShotsIndex = {};
	const missing: string[] = [];
	keys.forEach((key, i) => {
		if (copied[i]) shots[key] = { w: doc.shots[key].w, h: doc.shots[key].h };
		else missing.push(key);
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
