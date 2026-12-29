import { randomBytes } from 'node:crypto';
import { BOARD_LOOKS, isBoardId } from '$lib/board/boardDoc';
import {
	MAX_REPAINT_STYLES,
	emptyRepaintDoc,
	normalizeRepaintDoc,
	type RepaintDoc,
	type RepaintStyle,
} from '$lib/repaint';
import { duplicateProject } from '../duplicateProject';
import { projectClientKey, projectExists, projectKeyTaken, projectName } from '../projects';
import {
	ConflictError,
	deleteObject,
	getObjectBytes,
	getObjectTextWithEtag,
	precondition,
	putObjectBytes,
	putObjectText,
} from '../r2';
import { imageDimensions } from './mockupPixels';
import {
	MAX_MOCKUP_BYTES,
	MOCKUP_TYPES,
	directorPrefix,
	isUploadId,
	sniffImage,
	type Stamp,
} from './mockups';
import {
	claimRepaint,
	finishRepaintCopy,
	getRepaint,
	isRepaintCopy,
	releaseRepaint,
	type RepaintRow,
} from './repaintStore';
import { RunError } from './runs';

/**
 * The Repaint tab's server side (ADR-0016 §2): one full copy of a game per repaint, and the choices
 * kept on that copy. Nothing here writes to the game itself.
 *
 *   <C>/<copy>/director/repaint.json           main style, own styles, notes; CAS-saved
 *   <C>/<copy>/director/repaint/<id>.<ext>     each style picture, written create-only
 */

type User = NonNullable<App.Locals['user']>;

const CAS_ATTEMPTS = 4;
const KEY_ATTEMPTS = 5;
const MAX_KEY = 64;

export const repaintDocKey = (client: string, project: string) =>
	`${directorPrefix(client, project)}/repaint.json`;
export const repaintStyleKey = (client: string, project: string, file: string) =>
	`${directorPrefix(client, project)}/repaint/${file}`;

export interface LoadedRepaint {
	doc: RepaintDoc;
	/** Null while the copy holds no choices yet: the first save creates the doc. */
	etag: string | null;
}

const STYLE_FILE = /^[a-f0-9]{16}\.(png|jpg)$/;

const fromBoard = (board: unknown): board is NonNullable<RepaintStyle['board']> => {
	const b = board as RepaintStyle['board'];
	return !!b && isBoardId(b.image) && BOARD_LOOKS.includes(b.look) && typeof b.section === 'string';
};

function storedStyles(raw: unknown): RepaintStyle[] {
	const styles = (raw as { styles?: unknown } | null)?.styles;
	if (!Array.isArray(styles)) return [];
	return (styles as RepaintStyle[])
		.filter((s) => s && isUploadId(String(s.id)) && STYLE_FILE.test(String(s.file)))
		.map(({ board, ...style }) => (fromBoard(board) ? { ...style, board } : style));
}

export async function loadRepaintDoc(client: string, project: string): Promise<LoadedRepaint> {
	const found = await getObjectTextWithEtag(repaintDocKey(client, project));
	if (!found) return { doc: emptyRepaintDoc(), etag: null };
	const raw: unknown = JSON.parse(found.text);
	return { doc: normalizeRepaintDoc(raw, storedStyles(raw)), etag: found.etag };
}

export const writeRepaintDoc = (
	client: string,
	project: string,
	doc: RepaintDoc,
	etag: string | null,
) =>
	putObjectText(
		repaintDocKey(client, project),
		JSON.stringify(doc, null, '\t'),
		'application/json',
		precondition(etag),
	);

/** Save the page's choices over the version it loaded. The style list is the stored one: a page
 *  names styles, only {@link addRepaintStyle} adds them. A lost race throws `ConflictError`. */
export async function saveRepaintDoc(
	client: string,
	project: string,
	raw: unknown,
	baseEtag: string | null,
): Promise<LoadedRepaint> {
	const stored = await loadRepaintDoc(client, project);
	if (stored.etag !== baseEtag) throw new ConflictError(repaintDocKey(client, project));
	const doc = normalizeRepaintDoc(raw, stored.doc.styles);
	return { doc, etag: await writeRepaintDoc(client, project, doc, baseEtag) };
}

/** Store a style picture and list it on the doc. `owned` is the person's word that it is ours or the
 *  client's (ADR-0016 §7); without it nothing is stored. */
export async function addRepaintStyle(input: {
	client: string;
	project: string;
	bytes: Uint8Array;
	owned: boolean;
	by: Stamp;
	/** The concept board picture it is, when it comes from there. */
	board?: RepaintStyle['board'];
}): Promise<LoadedRepaint & { id: string; previousEtag: string | null }> {
	// `id` is empty when a board picture was already held and nothing was added.
	const { client, project, bytes, by } = input;
	if (!input.owned) {
		throw new RunError(
			400,
			'ownership_required',
			'Confirm that this picture belongs to us or to the client first.',
		);
	}
	if (!bytes.length) throw new RunError(400, 'empty_file', 'The file is empty.');
	if (bytes.length > MAX_MOCKUP_BYTES) {
		throw new RunError(413, 'too_large', 'A style picture is at most 20 MB.');
	}
	const ext = sniffImage(bytes);
	if (!ext) throw new RunError(400, 'not_an_image', 'Only PNG and JPG pictures are accepted.');
	const { w, h } = await imageDimensions(bytes);
	const id = randomBytes(8).toString('hex');
	const style: RepaintStyle = {
		id,
		file: `${id}.${ext}`,
		mediaType: MOCKUP_TYPES[ext],
		w,
		h,
		confirmedBy: by,
		at: new Date().toISOString(),
		...(input.board ? { board: input.board } : {}),
	};
	const key = repaintStyleKey(client, project, style.file);
	await putObjectBytes(key, bytes, style.mediaType, { ifNoneMatch: '*' });
	try {
		for (let attempt = 1; ; attempt++) {
			const { doc, etag } = await loadRepaintDoc(client, project);
			if (doc.styles.length >= MAX_REPAINT_STYLES) {
				throw new RunError(
					409,
					'too_many',
					`A repaint holds at most ${MAX_REPAINT_STYLES} style pictures.`,
				);
			}
			// Two people bringing the board in at once must not double a picture.
			if (style.board && doc.styles.some((s) => s.board?.image === style.board?.image)) {
				await deleteObject(key).catch(() => undefined);
				return { id: '', doc, previousEtag: etag, etag };
			}
			doc.styles.push(style);
			try {
				return {
					id,
					doc,
					previousEtag: etag,
					etag: await writeRepaintDoc(client, project, doc, etag),
				};
			} catch (e) {
				if (!(e instanceof ConflictError) || attempt >= CAS_ATTEMPTS) throw e;
			}
		}
	} catch (e) {
		await deleteObject(key).catch(() => undefined);
		throw e;
	}
}

/** Take a style picture off the doc and delete it. What named it follows the main style again, or has
 *  none; what was painted with it stays. */
export async function removeRepaintStyle(
	client: string,
	project: string,
	id: string,
): Promise<LoadedRepaint> {
	for (let attempt = 1; ; attempt++) {
		const { doc, etag } = await loadRepaintDoc(client, project);
		const style = doc.styles.find((s) => s.id === id);
		if (!style) return { doc, etag };
		const next = normalizeRepaintDoc(
			doc,
			doc.styles.filter((s) => s.id !== id),
		);
		try {
			const saved = { doc: next, etag: await writeRepaintDoc(client, project, next, etag) };
			await deleteObject(repaintStyleKey(client, project, style.file)).catch(() => undefined);
			return saved;
		} catch (e) {
			if (!(e instanceof ConflictError) || attempt >= CAS_ATTEMPTS) throw e;
		}
	}
}

/** One style picture's bytes, or null when the doc does not list it. */
export async function readRepaintStyle(
	client: string,
	project: string,
	id: string,
): Promise<{ bytes: Uint8Array; mediaType: string } | null> {
	const { doc } = await loadRepaintDoc(client, project);
	const style = doc.styles.find((s) => s.id === id);
	const found = style ? await getObjectBytes(repaintStyleKey(client, project, style.file)) : null;
	return style && found ? { bytes: found.body, mediaType: style.mediaType } : null;
}

/** The repaint of `source`, or null; one whose copy was deleted since is forgotten. */
export async function currentRepaint(source: string): Promise<RepaintRow | null> {
	const row = await getRepaint(source);
	if (!row?.ready || (await projectExists(row.copyKey))) return row;
	await releaseRepaint(source, row.copyKey);
	return null;
}

/** The key the copy of `source` tries on its `attempt`-th go. */
export function repaintCopyKey(source: string, attempt: number): string {
	const tail = attempt <= 1 ? '-repaint' : `-repaint-${attempt}`;
	return `${source.slice(0, MAX_KEY - tail.length)}${tail}`;
}

/**
 * The repaint copy of `source`, made once: a second person, or a second click, gets the same one.
 * The row is claimed BEFORE the copy, so two requests never copy the game twice, and released when
 * the copy fails, so the next try starts clean.
 */
export async function startRepaint(user: User, source: string): Promise<{ copyKey: string }> {
	if (await isRepaintCopy(source)) {
		throw new RunError(
			409,
			'is_copy',
			'This is already a repaint copy. Open the game it came from.',
		);
	}
	for (let attempt = 1; attempt <= KEY_ATTEMPTS; attempt++) {
		const copyKey = repaintCopyKey(source, attempt);
		const existing = await currentRepaint(source);
		if (existing?.ready) return { copyKey: existing.copyKey };
		if (await projectKeyTaken(copyKey)) continue;
		if (!(await claimRepaint({ source, copyKey, ownerUserId: user.id }))) {
			throw new RunError(409, 'copying', 'A copy of this game is being made. Try again shortly.');
		}
		let made: Awaited<ReturnType<typeof duplicateProject>>;
		try {
			made = await duplicateProject(user, {
				source,
				key: copyKey,
				name: `${await projectName(source)} · repaint`,
				clientKey: await projectClientKey(source),
				scope: 'full',
			});
		} catch (e) {
			await releaseRepaint(source, copyKey);
			throw e;
		}
		if (made.ok) {
			await finishRepaintCopy(source, copyKey);
			return { copyKey };
		}
		await releaseRepaint(source, copyKey);
		if (made.status !== 409) throw new RunError(made.status, 'copy_failed', made.error);
	}
	throw new RunError(409, 'copy_failed', 'No free project key for the copy. Rename an old copy.');
}
