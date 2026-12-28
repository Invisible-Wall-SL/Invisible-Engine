import {
	BOARD_REF_FOLDER,
	boardRefFileName,
	emptyBoard,
	normalizeBoard,
	type BoardDoc,
	type BoardImage,
	type BoardImageExt,
} from '$lib/board/boardDoc';
import { putDocWithBackup } from './docBackups';
import { boardBackupTarget, boardDocKey, SUB } from './projectPaths';
import { getObjectTextWithEtag } from './r2';
import { stampSavedBy, type SavedByStamp } from './savedBy';

/**
 * Invisible Concept Board's storage (`docs/design/invisible-concept-board.md`): one `board.json`
 * per project, the pictures on it under `board/images/`, and a small preview of each under
 * `board/thumbs/`.
 *
 * Reference material only. A game ships the art made from these pictures, never the pictures, so
 * nothing here is exported, baked or pulled.
 */

/**
 * The board with its ETag, the read half of the conditional write. A missing object and an
 * unreadable one both read as empty, but the unreadable one keeps its ETag, so a save can replace
 * it on purpose instead of failing its `If-None-Match` for ever.
 */
export async function loadBoardWithEtag(
	clientKey: string,
	projectKey: string,
): Promise<{ doc: BoardDoc; etag: string | null }> {
	const obj = await getObjectTextWithEtag(boardDocKey(clientKey, projectKey));
	if (!obj) return { doc: emptyBoard(), etag: null };
	try {
		const stored = JSON.parse(obj.text) as { updatedAt?: unknown };
		const doc = normalizeBoard(stored);
		if (typeof stored.updatedAt === 'string') doc.updatedAt = stored.updatedAt;
		return { doc, etag: obj.etag };
	} catch {
		return { doc: emptyBoard(), etag: obj.etag };
	}
}

/**
 * Validate and store the board (`normalizeBoard` throws `BoardDocError` on a bad one). `baseEtag`
 * is the precondition: a string is `If-Match`, `null` is `If-None-Match: *`, `undefined`
 * overwrites. A lost race throws `ConflictError`. The doc it replaces is kept as a backup.
 */
export async function saveBoard(
	clientKey: string,
	projectKey: string,
	doc: unknown,
	baseEtag?: string | null,
	savedBy?: SavedByStamp,
): Promise<{ doc: BoardDoc; etag: string | null }> {
	const next = normalizeBoard(doc);
	next.updatedAt = new Date().toISOString();
	const etag = await putDocWithBackup(
		boardBackupTarget(clientKey, projectKey),
		JSON.stringify(stampSavedBy(next, savedBy), null, 2),
		baseEtag,
		'auto',
	);
	return { doc: next, etag };
}

/** A picture's original file. `id` and `ext` are validated by the caller (`parseBoardFile`). */
export function boardImageKey(
	clientKey: string,
	projectKey: string,
	id: string,
	ext: BoardImageExt,
): string {
	return `${SUB.board(clientKey, projectKey)}/images/${id}.${ext}`;
}

/** A picture's preview, the file the canvas draws. Always WebP. */
export function boardThumbKey(clientKey: string, projectKey: string, id: string): string {
	return `${SUB.board(clientKey, projectKey)}/thumbs/${id}.webp`;
}

/**
 * Where a picture sent to the Atlas Maker lands: INSIDE its `input/` mirror, so a region's
 * `style_ref` or `shape_ref` (`refs/board/<name>`) resolves there with no second mapping, the way
 * Invisible Poser's pose pictures do.
 */
export function boardRefPath(image: Pick<BoardImage, 'id' | 'name' | 'file'>): string {
	return `${BOARD_REF_FOLDER}/${boardRefFileName(image)}`;
}

export function boardRefKey(clientKey: string, projectKey: string, ref: string): string {
	return `${SUB.input(clientKey, projectKey)}/${ref}`;
}
