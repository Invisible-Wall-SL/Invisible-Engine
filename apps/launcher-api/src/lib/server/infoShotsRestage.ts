import type { InfoShotsIndex } from 'game-config';
import type { InfoShotRestage } from '$lib/infoShotCapture';
import { INFO_SHOTS_SUBTREE, shownInfoShots } from './infoShotsExport';
import type { InfoShotScope } from './infoShotPlay';
import { loadInfoShots } from './infoShotsStorage';
import { SUB, infoShotKey } from './projectPaths';
import {
	commitSnapshotOver,
	currentPointer,
	discardSnapshot,
	listSnapshotDeploy,
	readSnapshotBundle,
	stageSnapshotFrom,
} from './publishedRuntime';
import { listAllObjects } from './r2';
import type { RuntimeBundle } from './runtimeBundle';

/**
 * GIVE A PUBLISHED GAME ITS CAPTURED FEATURE PICTURES (`docs/design/game-info-pages.md` §8.3).
 * Publish stages its snapshot without waiting for the capture it queues, so that snapshot ships
 * the pictures the project had then. When the capture lands, this makes the snapshot's successor:
 *
 *   <new id>/deploy/**                    the snapshot's own objects, copied server-side, except
 *   <new id>/deploy/info-shots/<key>      each captured picture its config shows, from the project
 *   <new id>/deploy/info-shots/index.json the shipped index, as the export writes it
 *   <new id>/runtime.json                 the snapshot's bundle with `infoShots` = that index
 *
 * and points players at it — only while they are still on the snapshot it was made from.
 *
 * WHY A NEW SNAPSHOT rather than new files in the old one: a snapshot is served as immutable. Its
 * bundle answers under an ETag that is its id, so a returning player would be told 304 and keep
 * the bundle without the pictures; its files are cached `immutable` for a year by their URL, so a
 * recaptured picture written over the old one would never replace it. A new id is new URLs.
 *
 * WHAT IT DOES NOT TOUCH: nothing is assembled or exported, the config in the bundle is the one
 * that was published (not the project's of now), an image an author uploaded stays the file that
 * was published, and the test-server manifest, the game's row and its URL are not written. The
 * snapshot it was made from stays in the version list, so a rollback returns to it.
 *
 * It starts no capture and is safe to repeat: once players are on the successor, or on any other
 * version, a second call finds the snapshot superseded and does nothing.
 */

const SUBTREE = `${INFO_SHOTS_SUBTREE}/`;
const INDEX_REL = `${SUBTREE}index.json`;

export async function restageInfoShots(
	scope: InfoShotScope,
	snapshotId: string,
): Promise<InfoShotRestage> {
	const { clientKey, projectKey } = scope;
	const pointer = await currentPointer(clientKey, projectKey);
	const from = pointer?.snapshots.find((snapshot) => snapshot.id === snapshotId);
	if (!pointer || pointer.current !== snapshotId || !from) return 'superseded';
	const bundle = await readSnapshotBundle(clientKey, projectKey, snapshotId);
	if (!bundle) return 'superseded';
	// No stored config: the game runs its compiled template, whose pages show no image.
	if (!bundle.config) return 'unchanged';

	const [{ doc }, frozen, held] = await Promise.all([
		loadInfoShots(clientKey, projectKey),
		listSnapshotDeploy(clientKey, projectKey, snapshotId),
		listAllObjects(`${SUB.infoShots(clientKey, projectKey)}/`),
	]);
	const etagOf = new Map(held.map((o) => [o.key, o.etag ?? '']));
	const shipped = new Map(
		frozen.filter((f) => f.rel.startsWith(SUBTREE)).map((f) => [f.rel.slice(SUBTREE.length), f]),
	);
	const { keys, blockOf } = shownInfoShots(bundle.config, doc.shots);

	const index: InfoShotsIndex = {};
	const files = frozen
		.filter((f) => !f.rel.startsWith(SUBTREE))
		.map((f) => ({ rel: f.rel, from: f.key, size: f.size }));
	let changed = false;
	// Page order first, then whatever else that snapshot shipped: nothing it had is dropped.
	for (const key of new Set([...keys, ...Object.keys(bundle.infoShots ?? {})])) {
		const entry = doc.shots[key];
		const block = blockOf.get(key);
		const source = infoShotKey(clientKey, projectKey, key);
		const had = shipped.get(key);
		if (entry?.source === 'capture' && block && keys.includes(key) && etagOf.has(source)) {
			index[key] = { w: entry.w, h: entry.h, block };
			files.push({ rel: `${SUBTREE}${key}`, from: source, size: entry.bytes });
			const etag = etagOf.get(source);
			changed ||=
				!had || !etag || had.etag !== etag || !sameEntry(bundle.infoShots?.[key], index[key]);
		} else if (had && bundle.infoShots?.[key]) {
			index[key] = bundle.infoShots[key];
			files.push({ rel: `${SUBTREE}${key}`, from: had.key, size: had.size });
		}
	}
	if (!changed) return 'unchanged';

	const next: RuntimeBundle = { ...bundle, infoShots: index };
	const staged = await stageSnapshotFrom(
		clientKey,
		projectKey,
		next,
		files,
		[{ rel: INDEX_REL, text: JSON.stringify(index, null, '\t') }],
		{
			createdAt: from.createdAt,
			by: from.by,
			flow: from.flow,
			runtime: from.runtime,
			...(from.engine === undefined ? {} : { engine: from.engine }),
			infoShotsOf: snapshotId,
		},
	);
	if (await commitSnapshotOver(clientKey, projectKey, staged, snapshotId)) {
		console.info(
			`[publish] ${projectKey}: snapshot ${staged.id} is live — ${snapshotId} with ` +
				`${Object.keys(index).length} info image(s) after its capture`,
		);
		return 'live';
	}
	await discardSnapshot(clientKey, projectKey, staged.id).catch(() => undefined);
	return 'superseded';
}

const sameEntry = (a: InfoShotsIndex[string] | undefined, b: InfoShotsIndex[string]): boolean =>
	a !== undefined && a.w === b.w && a.h === b.h && a.block === b.block;
