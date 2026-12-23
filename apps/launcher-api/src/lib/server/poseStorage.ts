import {
	emptyPoseLibrary,
	isPoseId,
	normalizePoseLibrary,
	type PoseLibraryDoc,
} from 'engine-3d/poser-pure';
import { putDocWithBackup } from './docBackups';
import { poseLibraryBackupTarget, poseLibraryKey, SUB } from './projectPaths';
import { getObjectTextWithEtag, listAllKeys } from './r2';
import { stampSavedBy, type SavedByStamp } from './savedBy';

/**
 * Invisible Poser's project library (`docs/design/invisible-poser.md`): the saved poses, the
 * body they are posed on and the picture settings, in one `poser/poses.json`.
 *
 * Authoring input only. A game ships the art an image model made from a pose picture, never the
 * pose, so nothing here is exported, baked or pulled.
 */

/** A library that cannot be one (`normalizePoseLibrary` threw): the route answers 400 with it. */
export class PoseLibraryError extends Error {}

/**
 * The library with its ETag, the read half of the conditional write. A missing object and an
 * unreadable one both read as empty, but the unreadable one keeps its ETag, so a save can replace
 * it on purpose instead of failing its `If-None-Match` for ever.
 */
export async function loadPoseLibraryWithEtag(
	clientKey: string,
	projectKey: string,
): Promise<{ doc: PoseLibraryDoc; etag: string | null }> {
	const obj = await getObjectTextWithEtag(poseLibraryKey(clientKey, projectKey));
	if (!obj) return { doc: emptyPoseLibrary(), etag: null };
	try {
		const stored = JSON.parse(obj.text) as { updatedAt?: unknown };
		const doc = normalizePoseLibrary(stored);
		if (typeof stored.updatedAt === 'string') doc.updatedAt = stored.updatedAt;
		return { doc, etag: obj.etag };
	} catch {
		return { doc: emptyPoseLibrary(), etag: obj.etag };
	}
}

/**
 * Validate and store the library. `baseEtag` is the precondition: a string is `If-Match`, `null`
 * is `If-None-Match: *`, `undefined` overwrites. A lost race throws `ConflictError`, which the
 * route answers as a 409. The doc it replaces is kept as a backup.
 */
export async function savePoseLibrary(
	clientKey: string,
	projectKey: string,
	doc: unknown,
	baseEtag?: string | null,
	savedBy?: SavedByStamp,
): Promise<{ doc: PoseLibraryDoc; etag: string | null }> {
	let next: PoseLibraryDoc;
	try {
		next = normalizePoseLibrary(doc);
	} catch (e) {
		throw new PoseLibraryError(e instanceof Error ? e.message : 'Invalid pose library.');
	}
	next.updatedAt = new Date().toISOString();
	const etag = await putDocWithBackup(
		poseLibraryBackupTarget(clientKey, projectKey),
		JSON.stringify(stampSavedBy(next, savedBy), null, 2),
		baseEtag,
		'auto',
	);
	return { doc: next, etag };
}

/**
 * Where a pose's picture lands, INSIDE the Atlas Maker's `input/` mirror, so a region's
 * `pose_ref` (`refs/poses/<id>.png`) resolves there with no second mapping. The atlas-tool's
 * `batch_atlas.POSE_REF_FOLDER` is the same folder; `test_character_pose_blueprint.py` holds the
 * two together.
 */
export const POSE_PICTURE_FOLDER = 'refs/poses';

export function posePictureKey(clientKey: string, projectKey: string, id: string): string {
	return `${SUB.input(clientKey, projectKey)}/${POSE_PICTURE_FOLDER}/${id}.png`;
}

/** The ids of the poses that have a picture in the project. */
export async function listPosePictureIds(clientKey: string, projectKey: string): Promise<string[]> {
	const prefix = `${SUB.input(clientKey, projectKey)}/${POSE_PICTURE_FOLDER}/`;
	return (await listAllKeys(prefix))
		.map((key) => key.slice(prefix.length))
		.filter((name) => name.endsWith('.png') && isPoseId(name.slice(0, -4)))
		.map((name) => name.slice(0, -4));
}
