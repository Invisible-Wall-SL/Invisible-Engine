import sharp from 'sharp';
import { boardLooks, parseBoardFile } from '$lib/board/boardDoc';
import { MAX_REPAINT_STYLES } from '$lib/repaint';
import { boardOffer, followBoard, heldBoardPictures } from '$lib/repaintBoard';
import { boardImageKey, loadBoardWithEtag } from '../boardStorage';
import { ConflictError, getObjectBytes } from '../r2';
import { MAX_INPUT_PIXELS } from './mockupPixels';
import { MAX_MOCKUP_BYTES, sniffImage } from './mockups';
import { addRepaintStyle, loadRepaintDoc, writeRepaintDoc, type LoadedRepaint } from './repaint';
import type { RepaintScope } from './repaintPaint';
import { RunError } from './runs';

/**
 * The game's concept board as a repaint's guide (`$lib/repaintBoard.ts`). The board is the GAME's;
 * the pictures are copied onto its repaint copy, so a picture later taken off the board stays what
 * the art was painted from.
 */

const CAS_ATTEMPTS = 4;

/** The marked sections of the game's board, as the Repaint tab lists them. */
export async function readBoardOffer(clientKey: string, projectKey: string) {
	const { doc } = await loadBoardWithEtag(clientKey, projectKey);
	return boardOffer(boardLooks(doc));
}

/** A board picture as a style picture may be stored: PNG or JPG. A WebP or a GIF becomes a PNG. */
async function styleBytes(bytes: Uint8Array): Promise<Uint8Array> {
	if (sniffImage(bytes)) return bytes;
	return new Uint8Array(
		await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS }).png().toBuffer(),
	);
}

/**
 * Bring in every picture of the board's marked sections that the repaint does not hold yet, then
 * let the main, UI and card styles follow the board. `owned` is the person's word that these pictures are
 * ours or the client's (ADR-0016 §7), given once for all of them.
 *
 * `left` counts the pictures that stayed out: gone, unreadable, too big, or past the repaint's
 * limit.
 */
export async function useBoard(
	scope: RepaintScope,
	owned: boolean,
): Promise<LoadedRepaint & { added: number; left: number }> {
	if (!owned) {
		throw new RunError(
			400,
			'ownership_required',
			'Confirm that these pictures belong to us or to the client first.',
		);
	}
	const { user, source, copy } = scope;
	const groups = await readBoardOffer(source.clientKey, source.projectKey);
	let added = 0;
	let left = 0;
	for (const group of groups) {
		for (const picture of group.pictures) {
			const { doc } = await loadRepaintDoc(copy.clientKey, copy.projectKey);
			if (heldBoardPictures(doc.styles).has(picture.id)) continue;
			const file = parseBoardFile(picture.file);
			try {
				const found =
					file && doc.styles.length < MAX_REPAINT_STYLES
						? await getObjectBytes(
								boardImageKey(source.clientKey, source.projectKey, file.id, file.ext),
							)
						: null;
				if (!file || !found) throw new RunError(404, 'no_picture', 'The picture is gone.');
				const bytes = await styleBytes(found.body);
				if (bytes.length > MAX_MOCKUP_BYTES) {
					throw new RunError(413, 'too_large', 'A style picture is at most 20 MB.');
				}
				const { id } = await addRepaintStyle({
					client: copy.clientKey,
					project: copy.projectKey,
					bytes,
					owned,
					by: { uid: user.id, name: user.name ?? user.email },
					board: { image: picture.id, look: group.look, section: group.section },
				});
				if (id) added += 1;
			} catch (e) {
				if (e instanceof ConflictError) throw e;
				console.warn(`[repaint] board picture ${picture.id} was left out: ${String(e)}`);
				left += 1;
			}
		}
	}
	for (let attempt = 1; ; attempt++) {
		const { doc, etag } = await loadRepaintDoc(copy.clientKey, copy.projectKey);
		const next = followBoard(doc, groups);
		// `led` moves only with its style, so nothing else can have changed.
		if (next.main === doc.main && next.ui === doc.ui && next.card === doc.card) {
			return { doc, etag, added, left };
		}
		try {
			const saved = await writeRepaintDoc(copy.clientKey, copy.projectKey, next, etag);
			return { doc: next, etag: saved, added, left };
		} catch (e) {
			if (!(e instanceof ConflictError) || attempt >= CAS_ATTEMPTS) throw e;
		}
	}
}
