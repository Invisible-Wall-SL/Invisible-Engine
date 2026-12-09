import {
	INFO_IMAGE_MAX_COUNT,
	featureShotsFromIndex,
	gameInfoImageRefs,
	isInfoImageKey,
} from 'game-config';
import { loadGameConfigDoc } from './gameConfigStorage';
import {
	CAPTURE_KEY_PREFIX,
	InfoShotRefusal,
	checkInfoShot,
	infoShotContentType,
	infoShotKeyFor,
	stripImageMetadata,
} from './infoShotImage';
import { SUB, infoShotKey, infoShotsIndexKey } from './projectPaths';
import {
	ConflictError,
	deleteObject,
	getObjectBytes,
	getObjectTextWithEtag,
	listObjects,
	objectExists,
	precondition,
	putObjectBytes,
	putObjectText,
} from './r2';

/**
 * A project's INFO IMAGES — the plain image files a rule of the info pages can show as its picture
 * (`docs/design/game-info-pages.md` §8.1):
 *
 *   <client>/<project>/info-shots/<key>          one image (`isInfoImageKey`)
 *   <client>/<project>/info-shots/index.json     { version: 1, shots: { [key]: InfoShotEntry } }
 *
 * The index is what the folder holds: `/config` lists it, the export reads each shipped image's
 * size off it (`infoShotsExport.ts`), and a picture naming a key it lacks draws nothing. It is one
 * doc many requests change, so every write is a compare-and-swap on its ETag, re-read and retried
 * on a lost race ({@link updateInfoShots}); two authors uploading at once keep both images.
 */

export const INFO_SHOT_SOURCES = ['upload', 'capture'] as const;
export type InfoShotSource = (typeof INFO_SHOT_SOURCES)[number];

export interface InfoShotEntry {
	w: number;
	h: number;
	bytes: number;
	/** `upload` — an author's file; `capture` — taken by the pipeline (§8.2). */
	source: InfoShotSource;
	/** A capture's: the rule it illustrates, the script and screen it was taken on, when, and the
	 *  hash of the art it was taken against. */
	block?: string;
	scenario?: string;
	screen?: string;
	capturedAt?: string;
	basis?: string;
}

export interface InfoShotsDoc {
	version: 1;
	shots: Record<string, InfoShotEntry>;
}

/** One image as `/config` lists it. */
export type InfoShotRow = InfoShotEntry & { key: string };

const isObject = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);
const wholePositive = (v: unknown): number | undefined =>
	typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : undefined;
const CAPTURE_TEXT = ['block', 'scenario', 'screen', 'capturedAt', 'basis'] as const;

/**
 * A stored index as read: rebuilt from the fields this build knows. An entry under a malformed key
 * or without a size is dropped (nothing could draw it); an unknown `source` reads as `upload`, the
 * value that claims nothing (`docs/conventions/doc-readers.md`).
 */
export function normalizeInfoShotsDoc(raw: unknown): InfoShotsDoc {
	const shots: Record<string, InfoShotEntry> = {};
	const stored = isObject(raw) && isObject(raw.shots) ? raw.shots : {};
	for (const [key, entry] of Object.entries(stored)) {
		if (!isInfoImageKey(key) || !isObject(entry)) continue;
		const w = wholePositive(entry.w);
		const h = wholePositive(entry.h);
		if (!w || !h) continue;
		const next: InfoShotEntry = {
			w,
			h,
			bytes: wholePositive(entry.bytes) ?? 0,
			source: entry.source === 'capture' ? 'capture' : 'upload',
		};
		for (const field of CAPTURE_TEXT) {
			const value = entry[field];
			if (typeof value === 'string' && value) next[field] = value;
		}
		shots[key] = next;
	}
	return { version: 1, shots };
}

/**
 * The index with its ETag. `etag` is the stored object's even when its text does not parse: a
 * missing index is created (`If-None-Match: *`) and a corrupt one replaced (`If-Match`), which a
 * single "no doc" answer could not tell apart — the corrupt one would refuse every write for good.
 * A corrupt one reads as empty and comes back as `corrupt`, its text: the next write rebuilds the
 * index from the folder before it replaces it ({@link updateInfoShots}).
 */
export async function loadInfoShots(
	clientKey: string,
	projectKey: string,
): Promise<{ doc: InfoShotsDoc; etag: string | null; corrupt?: string }> {
	const stored = await getObjectTextWithEtag(infoShotsIndexKey(clientKey, projectKey));
	if (!stored) return { doc: normalizeInfoShotsDoc(null), etag: null };
	try {
		return { doc: normalizeInfoShotsDoc(JSON.parse(stored.text)), etag: stored.etag };
	} catch {
		console.error(
			`[info-shots] "${projectKey}": info-shots/index.json does not parse; it reads as empty ` +
				'until the next upload or capture rebuilds it from the folder',
		);
		return { doc: normalizeInfoShotsDoc(null), etag: stored.etag, corrupt: stored.text };
	}
}

/** Beside the index: the text of one that did not parse, kept when it is replaced. */
const corruptIndexKey = (clientKey: string, projectKey: string): string =>
	`${SUB.infoShots(clientKey, projectKey)}/index.corrupt.json`;

/**
 * The entries of an index that no longer parses, as far as the folder can give them back: every
 * image in it, sized from its own bytes. What only the index knew is gone — a captured picture
 * comes back as its file under an `auto-` key, with no rule, so it is listed and no longer a
 * rule's default until it is captured again.
 */
async function entriesFromFolder(
	clientKey: string,
	projectKey: string,
): Promise<Record<string, InfoShotEntry>> {
	const prefix = `${SUB.infoShots(clientKey, projectKey)}/`;
	const shots: Record<string, InfoShotEntry> = {};
	for (const objectKey of (await listObjects(prefix)).keys.sort()) {
		const key = objectKey.slice(prefix.length);
		if (!isInfoImageKey(key) || Object.keys(shots).length >= INFO_IMAGE_MAX_COUNT) continue;
		const stored = await getObjectBytes(objectKey);
		if (!stored) continue;
		try {
			const header = checkInfoShot(stored.body);
			shots[key] = {
				w: header.w,
				h: header.h,
				bytes: stored.body.length,
				source: key.startsWith(CAPTURE_KEY_PREFIX) ? 'capture' : 'upload',
			};
		} catch (e) {
			if (!(e instanceof InfoShotRefusal)) throw e;
		}
	}
	return shots;
}

export const infoShotRows = (doc: InfoShotsDoc): InfoShotRow[] =>
	Object.entries(doc.shots)
		.map(([key, entry]) => ({ key, ...entry }))
		.sort((a, b) => a.key.localeCompare(b.key));

/** The project's info images, by key. */
export async function listInfoShots(clientKey: string, projectKey: string): Promise<InfoShotRow[]> {
	return infoShotRows((await loadInfoShots(clientKey, projectKey)).doc);
}

const CAS_ATTEMPTS = 4;

/**
 * Read, change and CAS-save the index, re-reading on a lost race. `mutate` sees the CURRENT index
 * on each attempt, so a limit it checks holds against what others saved meanwhile. An index that
 * does not parse is rebuilt from the folder first, so replacing it drops no image.
 */
export async function updateInfoShots<T = void>(
	clientKey: string,
	projectKey: string,
	mutate: (shots: Record<string, InfoShotEntry>) => T,
): Promise<{ doc: InfoShotsDoc; value: T }> {
	for (let attempt = 1; ; attempt++) {
		const { doc, etag, corrupt } = await loadInfoShots(clientKey, projectKey);
		if (corrupt !== undefined) {
			// About to be replaced: keep its text, and carry over every image the folder still holds.
			await putObjectText(corruptIndexKey(clientKey, projectKey), corrupt, 'application/json');
			doc.shots = await entriesFromFolder(clientKey, projectKey);
			console.error(
				`[info-shots] "${projectKey}": index.json rebuilt from the folder with ` +
					`${Object.keys(doc.shots).length} image(s); the unreadable one is index.corrupt.json`,
			);
		}
		const value = mutate(doc.shots);
		try {
			await putObjectText(
				infoShotsIndexKey(clientKey, projectKey),
				JSON.stringify(doc, null, '\t'),
				'application/json',
				precondition(etag),
			);
			return { doc, value };
		} catch (e) {
			if (!(e instanceof ConflictError) || attempt >= CAS_ATTEMPTS) throw e;
		}
	}
}

const tooMany = () =>
	new InfoShotRefusal(
		409,
		'too_many',
		`A project holds at most ${INFO_IMAGE_MAX_COUNT} info images. Delete one first.`,
	);

/** How many keys an upload tries when the one it derived is already an object in the folder. */
const KEY_ATTEMPTS = 6;

/**
 * Store one uploaded image: drop what its camera wrote about it (`stripImageMetadata`), check its
 * bytes (`checkInfoShot`), write it create-only under a key derived from `name`
 * (`infoShotKeyFor`), then record it in the index. A recording that fails (the 25th image that
 * won another upload's race, a CAS lost every time) deletes the object again, so nothing is left
 * that the index does not list — unless the index turns out to list it after all (a write whose
 * answer was lost), or cannot be read to tell: an unlisted file costs storage, a listed key with
 * no file is a rule with an empty picture.
 */
export async function addInfoShot(input: {
	clientKey: string;
	projectKey: string;
	/** The upload's own file name: only its stem is used. */
	name: string;
	bytes: Uint8Array;
}): Promise<{ key: string; shots: InfoShotRow[] }> {
	const { clientKey, projectKey, name } = input;
	const bytes = stripImageMetadata(input.bytes);
	const header = checkInfoShot(bytes);
	const { doc: current } = await loadInfoShots(clientKey, projectKey);
	if (Object.keys(current.shots).length >= INFO_IMAGE_MAX_COUNT) throw tooMany();

	// Create-only, so two uploads of one name never share a key; a key an earlier failed delete
	// left an object under is passed over like one the index lists.
	const taken = new Set(Object.keys(current.shots));
	let key = '';
	for (let attempt = 1; ; attempt++) {
		key = infoShotKeyFor(name, header.type, taken);
		try {
			await putObjectBytes(
				infoShotKey(clientKey, projectKey, key),
				bytes,
				infoShotContentType(key),
				{ ifNoneMatch: '*' },
			);
			break;
		} catch (e) {
			if (!(e instanceof ConflictError) || attempt >= KEY_ATTEMPTS) throw e;
			taken.add(key);
		}
	}

	const entry: InfoShotEntry = {
		w: header.w,
		h: header.h,
		bytes: bytes.length,
		source: 'upload',
	};
	try {
		const { doc } = await updateInfoShots(clientKey, projectKey, (shots) => {
			if (!(key in shots) && Object.keys(shots).length >= INFO_IMAGE_MAX_COUNT) throw tooMany();
			shots[key] = entry;
		});
		return { key, shots: infoShotRows(doc) };
	} catch (e) {
		const listed = await loadInfoShots(clientKey, projectKey).then(
			({ doc }) => key in doc.shots,
			() => true,
		);
		if (!listed) await deleteObject(infoShotKey(clientKey, projectKey, key)).catch(() => undefined);
		throw e;
	}
}

/**
 * Delete one image. Refused while a rule the SAVED game info shows still pictures it
 * (`gameInfoImageRefs`): the game would ship a rule with an empty picture. A captured feature
 * shot is held the same way while a shown rule defaults to it — not once that rule has another
 * picture or none, or the game has `info.autoShots` off. A hidden rule's picture does not hold it.
 * The index entry goes first, so the list never names a file that is gone. A capture landing on
 * the same key meanwhile writes its entry back: when the delete then took that capture's file,
 * the entry it left is removed too (`applyInfoShotReport` covers the other order).
 */
export async function removeInfoShot(
	clientKey: string,
	projectKey: string,
	key: string,
): Promise<InfoShotRow[]> {
	const unknown = () => new InfoShotRefusal(404, 'unknown_image', 'No such info image.');
	if (!isInfoImageKey(key)) throw unknown();
	const config = await loadGameConfigDoc(clientKey, projectKey);
	if (config) {
		const { doc: index } = await loadInfoShots(clientKey, projectKey);
		const featureShots = featureShotsFromIndex(index.shots);
		if (gameInfoImageRefs(config).includes(key)) {
			throw new InfoShotRefusal(
				409,
				'in_use',
				`A rule of the saved game info shows "${key}". Give that rule another picture and ` +
					'save, then delete the image.',
			);
		}
		if (gameInfoImageRefs(config, { featureShots }).includes(key)) {
			throw new InfoShotRefusal(
				409,
				'in_use',
				`"${key}" is the captured picture a rule of the saved game info shows by default. ` +
					'Give that rule another picture or none, or turn "Use captured pictures" off, and ' +
					'save, then delete the image.',
			);
		}
	}
	const { doc } = await updateInfoShots(clientKey, projectKey, (shots) => {
		if (!(key in shots)) throw unknown();
		delete shots[key];
	});
	const objectKey = infoShotKey(clientKey, projectKey, key);
	await deleteObject(objectKey).catch(() => undefined);
	const after = await loadInfoShots(clientKey, projectKey);
	if (!(key in after.doc.shots) || (await objectExists(objectKey))) return infoShotRows(doc);
	const again = await updateInfoShots(clientKey, projectKey, (shots) => {
		delete shots[key];
	});
	return infoShotRows(again.doc);
}

/** One image's bytes for a thumbnail, or null when the folder has no such file. */
export async function readInfoShot(
	clientKey: string,
	projectKey: string,
	key: string,
): Promise<{ body: Uint8Array<ArrayBuffer>; contentType: string } | null> {
	if (!isInfoImageKey(key)) return null;
	const stored = await getObjectBytes(infoShotKey(clientKey, projectKey, key));
	return stored && { body: stored.body, contentType: infoShotContentType(key) };
}
