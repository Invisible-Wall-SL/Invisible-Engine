import {
	normalizeFlipbookClip,
	normalizeFlipbookDoc,
	type FlipbookClip,
	type FlipbookDoc,
} from 'engine-flipbook';
import { createSingleFlight, mapWithConcurrency } from './concurrency';

/** Width for the per-clip reads/writes. A clip doc is small JSON — no page buffers — so this is a
 *  pure latency knob, not the memory trade the art export's fan-out makes. */
export const CLIP_IO_CONCURRENCY = 8;
import { deleteDocWithBackup } from './docBackups';
import {
	CLIP_DOC_SUFFIX,
	clipDocBackupTarget,
	clipDocKey,
	clipsPrefix,
	r2Slug,
} from './projectPaths';
import { createAtlasRefResolver, needsAtlasRefRepair } from './manifestBasename';
import {
	deleteObject,
	getObjectText,
	getObjectTextWithEtag,
	listObjects,
	precondition,
	putObjectText,
} from './r2';
import { stampSavedBy, type SavedByStamp } from './savedBy';

/**
 * R2 load/save for Invisible Flipbook clips (design doc `invisible-flipbook.md`), mirroring
 * `fxStorage.ts`: MULTI-DOC, one clip per `<client>/<project>/clips/<id>.clip.json`.
 *
 * Per-clip files rather than one project doc so each clip carries its own compare-and-swap
 * guard — two authors editing DIFFERENT clips must never collide (Phase 1 of
 * `docs/design/multi-user-concurrency.md`). `FlipbookDoc` is the ASSEMBLED collection the bake
 * emits and `registerFlipbooks` consumes; it is not the storage unit.
 *
 * There is no editor-only sidecar here (unlike FX's `.fx.meta.json`): a clip has no camera or
 * selection state worth persisting — the frame list IS the document.
 */

/** A lightweight row for the clip picker — no frame list. */
export interface FlipbookClipRow {
	id: string;
	name: string;
	/** Frame count, so the picker can show "12 frames" without loading every doc's array. */
	frames: number;
	/**
	 * The clip's PRIMARY sheet manifest key. Carried on the row because a consumer that binds a
	 * clip still has to record an `assetKey` — the Symbols State Machine's `symbolCellSchema`
	 * requires one on every cell kind, so a flipbook cell stores this.
	 */
	assetKey: string;
	/**
	 * First frame of the ordered run (a bare region name, or an `<assetKey>::<region>` scoped ref
	 * for a multi-sheet clip). Lets a picker show a STILL thumbnail without loading the whole doc.
	 */
	firstFrame: string;
	/**
	 * The clip's OWN playback values, so a consumer that lets an author override them per binding
	 * can name what it is inheriting ("Clip's own: reverse") instead of offering a blank default
	 * that silently means something. The doc is already parsed to count the frames, so carrying
	 * these costs four property reads and no extra fetch.
	 *
	 * Absent means the clip did not declare one, NOT that it is off — the render defaults
	 * (`forward`, 24fps, unmirrored) live with the renderer, not here.
	 */
	fps?: number;
	direction?: 'forward' | 'reverse' | 'pingpong';
	flipX?: boolean;
	flipY?: boolean;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

/** The `<id>` of `<id>.clip.json` extracted from a full R2 key, or '' if not one. */
function clipIdFromKey(key: string): string {
	const slash = key.lastIndexOf('/');
	const base = slash === -1 ? key : key.slice(slash + 1);
	if (!base.endsWith(CLIP_DOC_SUFFIX)) return '';
	return base.slice(0, -CLIP_DOC_SUFFIX.length);
}

/** A project's clip ids, from the key listing alone (one LIST, no clip read): what a clip prefix
 *  is matched against (`clipReachability`). */
export async function listClipIds(clientKey: string, projectKey: string): Promise<string[]> {
	const listed = await listObjects(`${clipsPrefix(clientKey, projectKey)}/`, 1000);
	return listed.keys.map(clipIdFromKey).filter((id) => id !== '');
}

/** List a project's clips (the `*.clip.json` files under `clips/`), sorted by label. */
export async function listClips(clientKey: string, projectKey: string): Promise<FlipbookClipRow[]> {
	const prefix = `${clipsPrefix(clientKey, projectKey)}/`;
	const listed = await listObjects(prefix, 1000);
	const keys = listed.keys.filter((k) => k.endsWith(CLIP_DOC_SUFFIX));
	const read = await mapWithConcurrency(keys, CLIP_IO_CONCURRENCY, async (key) => {
		const id = clipIdFromKey(key);
		if (!id) return null;
		let name = id;
		let frames = 0;
		let assetKey = '';
		let firstFrame = '';
		let playback: Pick<FlipbookClipRow, 'fps' | 'direction' | 'flipX' | 'flipY'> = {};
		const raw = await getObjectText(key);
		if (raw) {
			try {
				const parsed = JSON.parse(raw) as unknown;
				if (isObject(parsed)) {
					if (typeof parsed.name === 'string' && parsed.name) name = parsed.name;
					if (typeof parsed.assetKey === 'string') assetKey = parsed.assetKey;
					if (Array.isArray(parsed.frames)) {
						frames = parsed.frames.length;
						const first = parsed.frames[0];
						if (typeof first === 'string') firstFrame = first;
					}
					// Read defensively rather than trusting the doc: this is raw R2 JSON, not a
					// Zod-parsed doc, and a row is used to LABEL an inherited value — a bad one
					// would mislabel it rather than fail loudly.
					if (typeof parsed.fps === 'number' && parsed.fps > 0) playback.fps = parsed.fps;
					if (
						parsed.direction === 'forward' ||
						parsed.direction === 'reverse' ||
						parsed.direction === 'pingpong'
					) {
						playback.direction = parsed.direction;
					}
					if (typeof parsed.flipX === 'boolean') playback.flipX = parsed.flipX;
					if (typeof parsed.flipY === 'boolean') playback.flipY = parsed.flipY;
				}
			} catch {
				// keep the id as the label — a corrupt doc still lists so it can be opened + fixed
			}
		}
		const row: FlipbookClipRow = { id, name, frames, assetKey, firstFrame, ...playback };
		return row;
	});
	const rows = read.filter((r): r is FlipbookClipRow => r !== null);
	rows.sort((a, b) => a.name.localeCompare(b.name));
	return rows;
}

/**
 * Load one clip. A missing or unusable doc returns `clip: null` (NOT an empty clip): unlike an
 * effect, a clip with no `assetKey` cannot be meaningfully authored from nothing, so the page
 * shows "not found" rather than silently presenting a blank doc under a real id.
 *
 * `etag` is the ETag of the stored doc for the save's compare-and-swap. `null` means the clip
 * does not exist yet (a create), which the save asserts with `ifNoneMatch`.
 */
export async function loadClip(
	clientKey: string,
	projectKey: string,
	id: string,
): Promise<{ clip: FlipbookClip | null; etag: string | null }> {
	const obj = await getObjectTextWithEtag(clipDocKey(clientKey, projectKey, id));
	if (!obj) return { clip: null, etag: null };
	let clip: FlipbookClip | null = null;
	try {
		clip = normalizeFlipbookClip(JSON.parse(obj.text)) ?? null;
	} catch {
		clip = null;
	}
	return { clip, etag: obj.etag ?? null };
}

/**
 * Persist one clip to `<id>.clip.json`. `normalizeFlipbookClip` is the gatekeeper — editor-only
 * state can never reach R2, and an unusable clip is rejected loudly rather than written.
 *
 * `baseEtag: null` asserts the clip does not exist yet, which stops the CREATE clobber: a new
 * clip's id is slugged from its NAME, so without the guard "Save" on a clip sharing a
 * colleague's name would silently replace theirs (the exact bug `saveEffect` documents).
 *
 * `savedBy` stamps the stored doc's `saved_by` (`savedBy.ts`); the clip returned omits it.
 */
export async function saveClip(
	clientKey: string,
	projectKey: string,
	rawClip: unknown,
	baseEtag?: string | null,
	savedBy?: SavedByStamp,
): Promise<{ id: string; clip: FlipbookClip; etag: string | null }> {
	const requestedId = isObject(rawClip) && typeof rawClip.id === 'string' ? rawClip.id : 'clip';
	const id = r2Slug(requestedId);
	const clip = normalizeFlipbookClip({ ...(isObject(rawClip) ? rawClip : {}), id });
	if (!clip) {
		// Only reachable when the clip has no usable assetKey — id is forced above.
		throw new Error('A clip needs a source sheet (assetKey) before it can be saved.');
	}
	const etag = await putObjectText(
		clipDocKey(clientKey, projectKey, id),
		JSON.stringify(stampSavedBy(clip, savedBy), null, 2),
		'application/json',
		precondition(baseEtag),
	);
	return { id, clip, etag };
}

/**
 * Delete one clip, its last version kept under `clip-backups/<id>/` (`deleteDocWithBackup`). A clip
 * that is already gone is not an error, so this is idempotent.
 *
 * `baseEtag` is the version the author opened: when someone saved since, this throws
 * `ConflictError` and deletes nothing. `undefined` deletes whatever is stored now.
 */
export async function deleteClip(
	clientKey: string,
	projectKey: string,
	rawId: string,
	baseEtag?: string,
): Promise<{ id: string }> {
	const id = r2Slug(rawId);
	await deleteDocWithBackup(clipDocBackupTarget(clientKey, projectKey, id), baseEtag, deleteObject);
	return { id };
}

/** Rewrite a clip's `assetKey` and any scoped frame prefixes from a bare manifest basename OR a
 *  Sheet-Maker output prefix to the full `.json` R2 key. Bare (unscoped) frames are left alone —
 *  they scope against `assetKey` at resolve time, so repairing `assetKey` restores their scope too. */
async function canonicalizeClipAtlasKeys(
	clip: FlipbookClip,
	resolve: (ref: string) => Promise<string>,
): Promise<FlipbookClip> {
	const assetKey = await resolve(clip.assetKey);
	const frames: string[] = [];
	for (const frame of clip.frames) {
		const i = frame.indexOf('::');
		if (i <= 0) {
			frames.push(frame); // bare frame — scoped by `assetKey`, not a per-frame atlas ref
			continue;
		}
		const prefix = frame.slice(0, i);
		const full = await resolve(prefix);
		frames.push(full === prefix ? frame : `${full}::${frame.slice(i + 2)}`);
	}
	return { ...clip, assetKey, frames };
}

/** True when any clip carries an atlas ref the runtime cannot scope by — gates the R2 lookups so a
 *  correctly-authored project pays nothing. */
function anyRepairableAtlasRef(clips: FlipbookClip[]): boolean {
	return clips.some(
		(c) =>
			needsAtlasRefRepair(c.assetKey) ||
			c.frames.some((f) => {
				const i = f.indexOf('::');
				return i > 0 && needsAtlasRefRepair(f.slice(0, i));
			}),
	);
}

/**
 * Assemble every clip in the project into one `FlipbookDoc` — what the bake embeds and
 * `registerFlipbooks` consumes at boot. Runs the collection normalizer so duplicate ids
 * collapse (last wins) exactly as the runtime registry would resolve them.
 *
 * Atlas refs the runtime cannot scope by — a bare manifest basename, or a Sheet-Maker output
 * prefix — are repaired to full manifest keys (see `needsAtlasRefRepair`) so the runtime's
 * atlas-scoped frame lookup engages. Without this two single-page clips reusing a frame name on
 * distinct sheets collide in the flat texture cache and one symbol plays the other's animation.
 * Both ship-path readers (`exportClips` and the editor-art clip walk) go through here, so the
 * editor-art export then ships each repaired sheet SCOPED under the same full key the runtime
 * looks up.
 */
/**
 * Concurrent callers within one assemble share a single run. Both ship-path readers noted above
 * (`exportClips` and the editor-art clip walk) run side by side inside `Promise.all`, and this
 * listed + parsed every clip doc twice for them — 5.5s each on `test6`. They ask with identical
 * arguments and want an identical answer, so joining them is free. Dropped as soon as it settles:
 * this dedupes overlap, it does not cache across assembles.
 */
const joinFlipbookDoc = createSingleFlight();

export async function loadFlipbookDoc(clientKey: string, projectKey: string): Promise<FlipbookDoc> {
	return joinFlipbookDoc(`${clientKey}/${projectKey}`, () =>
		loadFlipbookDocUncached(clientKey, projectKey),
	);
}

async function loadFlipbookDocUncached(
	clientKey: string,
	projectKey: string,
): Promise<FlipbookDoc> {
	const prefix = `${clipsPrefix(clientKey, projectKey)}/`;
	const listed = await listObjects(prefix, 1000);
	// One GET per clip doc, and there are 36 of them on `bookofborutremake` — 9.0s of the assemble
	// spent waiting on small reads one at a time (`flipbooks:doc`). Read in INPUT (listing) order so
	// the resulting doc is identical to the sequential version's, corrupt-clip gaps included.
	const keys = listed.keys.filter((k) => k.endsWith(CLIP_DOC_SUFFIX));
	const raws = await mapWithConcurrency(keys, CLIP_IO_CONCURRENCY, (key) => getObjectText(key));
	const clips: unknown[] = [];
	for (const raw of raws) {
		if (!raw) continue;
		try {
			clips.push(JSON.parse(raw));
		} catch {
			// A corrupt clip is skipped, not fatal — the bake's dangling-frame guard is the
			// ship-time gate, and one bad file must not block every other clip from shipping.
		}
	}
	const doc = normalizeFlipbookDoc({ clips });
	if (!anyRepairableAtlasRef(doc.clips)) return doc;
	const resolve = createAtlasRefResolver(clientKey, projectKey);
	// Same again for the repair pass, which resolves each clip's atlas refs independently.
	const repaired = await mapWithConcurrency(doc.clips, CLIP_IO_CONCURRENCY, (clip) =>
		canonicalizeClipAtlasKeys(clip, resolve),
	);
	return { ...doc, clips: repaired };
}
