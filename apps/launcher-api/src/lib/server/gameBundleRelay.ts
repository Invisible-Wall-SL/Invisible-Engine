/**
 * Relay a DESKTOP-BUILT game bundle into R2 through the portal instead of from the machine that
 * built it: the publisher sends each built file to `api/launcher/game-upload` and Railway writes it.
 *
 * NOTHING A PLAYER IS SERVED IS WRITTEN UNTIL THE COMMIT. The test server re-reads every game's
 * folder on any `/refresh`, and any publish of any game fires one, so a bundle uploaded in place
 * was served half new for as long as its upload ran — and for good when the line dropped. So:
 *
 *   test_server/_uploads/<key>/<uploader>/**   what one publisher has sent and not yet committed
 *   test_server/<key>@<version>/**             one committed build, never written again
 *   test_server/<key>/**                       a build published in place before versions; served
 *                                              only while its `games.json` entry names no version
 *
 * The commit assembles a new version folder by R2-side copy (the files sent, plus the files of the
 * live build this one did not change), verifies it, and only then names it in the game's
 * `games.json` entry (`bundleVersion`) — one conditional object write, the same switch a runtime
 * release makes with `current.json` (`scripts/lib/runtime-releases.mjs`). An upload that never
 * commits leaves the live folder and the entry exactly as they were.
 *
 * WHY THIS EXISTS. Spanish ISPs null-route whole Cloudflare anycast ranges under the LaLiga
 * anti-piracy court orders, and `<account>.r2.cloudflarestorage.com` resolves INTO them
 * (172.64.66.1 / 172.64.190.1). On a blocked line DNS still answers but TCP 443 never connects, so
 * every desktop publish dies at its first R2 call with a bare `ConnectTimeoutError` — while the
 * portal, the test server and the rest of the zone stay reachable, because Railway is not behind
 * the block. The exe download has always worked this way round (`api/launcher/download` streams the
 * binary out of R2 server-side), so the bundle's bytes simply travel the same path upward.
 *
 * It relays the UPLOAD, not the build — the bundle is still built on the publisher's machine. A
 * server-side build farm was considered and deliberately deferred; see
 * `docs/design/invisible-game-maker.md` §"Considered and rejected: a cloud build farm".
 */
import { createHash, randomBytes } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { mapWithConcurrency } from './concurrency';
import { assertSafeRel } from './deployServe';
import { isValidGameKey } from './games';
import { ENV } from './env';
import { desktopBuildKey } from './launcherProfile';
import { copyObject, deleteObjects, listAllObjects, putObjectBytes, type ListedObject } from './r2';
import {
	loadTestServerManifest,
	upsertTestServerGame,
	type MockProtocol,
	type TestServerGameEntry,
} from './testServerManifest';

/** Mirrored in `services/test-server/server.mjs` (`validVersion`), which reads it from R2. */
const BUNDLE_VERSION_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** The version a manifest entry names, or `null` for a build served from its in-place folder. */
export function bundleVersionOf(entry: TestServerGameEntry | undefined): string | null {
	const version = entry?.bundleVersion;
	return typeof version === 'string' && BUNDLE_VERSION_RE.test(version) ? version : null;
}

/**
 * The folder one build of a game is served from. `@` cannot appear in a game key, so a version
 * folder is never inside another game's; the manifest and the shared `_runtime/*` bundles sit
 * outside both.
 */
export function bundlePrefix(key: string, version: string | null = null): string {
	return version ? `test_server/${key}@${version}/` : `test_server/${key}/`;
}

/** Every version folder of a game shares this prefix, and nothing else does. */
export function bundleVersionsPrefix(key: string): string {
	return `test_server/${key}@`;
}

/** Where one publisher's uncommitted files wait. `_uploads` is not a valid game key, and the folder
 *  is per publisher so two people publishing one game at once never assemble each other's files. */
function stagingPrefix(key: string, uploader: string): string {
	const tag = createHash('sha256').update(uploader).digest('hex').slice(0, 16);
	return `test_server/_uploads/${key}/${tag}/`;
}

/** A new version id: its mint time to the second, then random, so ids sort by age. */
export function mintBundleVersion(now = new Date()): string {
	const stamp = now
		.toISOString()
		.replace(/[-:]|\.\d+/g, '')
		.toLowerCase();
	return `${stamp}-${randomBytes(3).toString('hex')}`;
}

/** Epoch ms a version id was minted, or `null` for an id this module did not mint. */
export function bundleVersionMintedAt(version: string): number | null {
	const m = /^(\d{4})(\d{2})(\d{2})t(\d{2})(\d{2})(\d{2})z-[0-9a-f]{6}$/.exec(version);
	if (!m) return null;
	const [year, month, day, hour, minute, second] = m.slice(1).map(Number);
	return Date.UTC(year, month - 1, day, hour, minute, second);
}

/** A version folder younger than this is never pruned: it may be a commit still assembling. */
const PRUNE_MIN_AGE_MS = 60 * 60 * 1000;

/**
 * The version folders a commit may delete: every one but those in `keep` (the build it made live
 * and the one that was live before it — what a hydrate that read the manifest a moment ago is still
 * listing, and the rollback), anything minted within the hour, and any id this module did not mint.
 */
export function prunableBundleVersions(
	versions: readonly string[],
	keep: readonly (string | null)[],
	now = Date.now(),
): string[] {
	return versions.filter((version) => {
		if (keep.includes(version)) return false;
		const mintedAt = bundleVersionMintedAt(version);
		return mintedAt !== null && now - mintedAt > PRUNE_MIN_AGE_MS;
	});
}

/**
 * A single relayed file, capped well under any sane `BODY_SIZE_LIMIT`. The adapter rejects an
 * oversized body before this module runs; this is the second wall, so a raised limit can't turn one
 * request into an unbounded Railway allocation.
 */
export const MAX_RELAY_FILE_BYTES = 64 * 1024 * 1024;

/**
 * The largest file one PUT can actually carry: the smaller of the cap above and adapter-node's
 * `BODY_SIZE_LIMIT`, parsed the way adapter-node parses it (`K`/`M`/`G` are powers of 1024; unset is
 * its own 512K). Reported to the publisher so it can refuse an oversized file BEFORE uploading the
 * rest of the bundle — reporting the cap alone promised 64 MB while the adapter 413'd anything over
 * the code default of 32M (`scripts/start.mjs`).
 */
export function relayFileLimitBytes(raw = ENV.BODY_SIZE_LIMIT): number {
	if (raw.trim() === 'Infinity') return MAX_RELAY_FILE_BYTES;
	const match = /^\s*(\d+)\s*([KMG]?)\s*$/i.exec(raw);
	if (!match) return 512 * 1024;
	const unit = { '': 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3 }[match[2].toUpperCase()] ?? 1;
	return Math.min(MAX_RELAY_FILE_BYTES, Number(match[1]) * unit);
}

export interface RelayedFile {
	path: string;
	size: number;
	/** MD5 hex of the stored bytes when R2 knows it (a single-part upload, which is all the relay
	 *  writes), else ''. */
	md5: string;
}

const md5Of = (o: ListedObject): string => {
	const etag = (o.etag ?? '').toLowerCase();
	return /^[0-9a-f]{32}$/.test(etag) ? etag : '';
};

/** `rel → object` for every file under `prefix`. */
async function listFolder(prefix: string): Promise<Map<string, ListedObject>> {
	return new Map(
		(await listAllObjects(prefix))
			.filter((o) => !o.key.endsWith('/'))
			.map((o) => [o.key.slice(prefix.length), o]),
	);
}

/** The live build's files, and this publisher's uncommitted ones. */
async function liveAndStaged(key: string, uploader: string, entry?: TestServerGameEntry) {
	const liveVersion = bundleVersionOf(entry);
	const [live, staged] = await Promise.all([
		listFolder(bundlePrefix(key, liveVersion)),
		listFolder(stagingPrefix(key, uploader)),
	]);
	return { liveVersion, live, staged };
}

/**
 * What a commit by this publisher would assemble right now — the live build, overlaid with the
 * files they have sent and not committed — so a republish sends only what changed, and a dropped
 * upload resumes. Most of a bundle is art and audio that do not change between builds, and every
 * relayed byte travels twice (publisher → Railway → R2), so skipping them is most of a republish.
 * An ETag is an MD5 only for a single-part PUT; anything else (a multipart upload from the old
 * direct route) reports no digest and is resent.
 */
export async function listRelayedFiles(key: string, uploader: string): Promise<RelayedFile[]> {
	assertPublishableKey(key);
	const { live, staged } = await liveAndStaged(key, uploader, await manifestEntry(key));
	return [...new Map([...live, ...staged])].map(([path, o]) => ({
		path,
		size: o.size,
		md5: md5Of(o),
	}));
}

/**
 * Content types for the files a GAME BUNDLE is made of — `index.html`, the Vite chunks, the
 * stylesheet — which `deployContentType` deliberately doesn't cover: it types authoring ASSETS
 * (art, fonts, sounds) and has no `html`/`js`/`css`, and serving a bundle's JS as
 * `application/octet-stream` would stop the game booting. Mirrors `MIME` in
 * `scripts/publish-game-bundle.mjs` and `_GAME_MIME` in `Invisible_Launcher.py`; the three copies
 * exist because those two are a standalone script and another language.
 */
const BUNDLE_CONTENT_TYPES: Record<string, string> = {
	html: 'text/html; charset=utf-8',
	js: 'text/javascript; charset=utf-8',
	mjs: 'text/javascript; charset=utf-8',
	css: 'text/css; charset=utf-8',
	json: 'application/json; charset=utf-8',
	map: 'application/json; charset=utf-8',
	txt: 'text/plain; charset=utf-8',
	atlas: 'text/plain; charset=utf-8',
	xml: 'application/xml',
	fnt: 'application/xml',
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	webp: 'image/webp',
	gif: 'image/gif',
	svg: 'image/svg+xml',
	ico: 'image/x-icon',
	ktx2: 'image/ktx2',
	woff: 'font/woff',
	woff2: 'font/woff2',
	ttf: 'font/ttf',
	otf: 'font/otf',
	wasm: 'application/wasm',
	mp3: 'audio/mpeg',
	ogg: 'audio/ogg',
	wav: 'audio/wav',
	m4a: 'audio/mp4',
	webm: 'audio/webm',
};

export function bundleContentType(rel: string): string {
	const dot = rel.lastIndexOf('.');
	if (dot === -1) return 'application/octet-stream';
	return BUNDLE_CONTENT_TYPES[rel.slice(dot + 1).toLowerCase()] ?? 'application/octet-stream';
}

/** 400 unless `key` is a game key this endpoint may write — the same shape `games.ts` and the
 *  launcher's own `publish_game()` enforce. */
export function assertPublishableKey(key: string): void {
	if (!isValidGameKey(key)) {
		throw error(400, `Invalid game key '${key}' — lowercase letters/digits/_/- only.`);
	}
}

/**
 * 400 unless `rel` names a file inside a bundle. `assertSafeRel` rejects `..`, backslashes and
 * absolute refs; the rest keeps a relative path from resolving anywhere but inside the folder it is
 * appended to.
 */
export function assertBundlePath(rel: string): void {
	if (!rel || rel.endsWith('/') || rel.startsWith('./') || /^[a-zA-Z]:/.test(rel)) {
		throw error(400, `Invalid bundle path '${rel}'.`);
	}
	assertSafeRel(rel);
}

/** The R2 key one relayed file waits on until its publisher commits. */
export function stagedObjectKey(key: string, uploader: string, rel: string): string {
	assertPublishableKey(key);
	assertBundlePath(rel);
	return `${stagingPrefix(key, uploader)}${rel}`;
}

/** This game's manifest entry. `Object.hasOwn`, because `constructor` is a valid game key. */
async function manifestEntry(key: string): Promise<TestServerGameEntry | undefined> {
	const { games } = await loadTestServerManifest();
	return Object.hasOwn(games, key) ? games[key] : undefined;
}

/**
 * The online runtime that serves `key`, or `null` when the key is free for a desktop build. An
 * online game's manifest entry carries a `runtime` field: it boots the shared prebuilt bundle
 * against live R2 authoring data and has NO per-key bundle of its own.
 *
 * It FAILS CLOSED, deliberately. An absent or malformed manifest reads as empty (no entry, key
 * free), so anything that throws out of the read is a TRANSIENT failure — a blip, a throttled
 * credential, a 5xx — which leaves no way to prove the key is free. Answering "free" anyway would
 * let a desktop build replace a live online game, the one case the guard below exists for.
 */
export async function onlineRuntimeOf(key: string): Promise<string | null> {
	try {
		return (await manifestEntry(key))?.runtime ?? null;
	} catch (e) {
		throw error(
			503,
			`Could not read the games manifest, so this publish cannot check whether '${key}' is ` +
				`already published ONLINE by the Invisible Game Maker. Nothing was written. ` +
				`(${e instanceof Error ? e.message : String(e)})`,
		);
	}
}

/**
 * Refuse to let a desktop build take over a key the ONLINE Game Maker publishes — the mirror of
 * `publishGame.ts`'s `hasOwnBuiltBundle` guard, and a port of `_assert_not_online_runtime` in
 * `Invisible_Launcher.py`. A merge that replaced an online game's entry would swap the live online
 * game for this compiled build.
 *
 * Called before EVERY file, not once per publish: an online publish landing mid-upload then stops
 * the rest of it.
 */
export async function assertNotOnlinePublished(key: string): Promise<void> {
	const runtime = await onlineRuntimeOf(key);
	if (runtime) {
		throw error(
			409,
			`'${key}' is published ONLINE by the Invisible Game Maker (runtime '${runtime}'), ` +
				`so a desktop build must not overwrite it — that would replace the live online game ` +
				`with this compiled build. Give this build its own cloud key ` +
				`(e.g. '${desktopBuildKey(key)}') in Edit → Cloud publish.`,
		);
	}
}

/** Hold one built file for this publisher's next commit. Guarded, prefix-scoped, size-capped. */
export async function relayBundleFile(
	key: string,
	rel: string,
	bytes: Uint8Array,
	uploader: string,
): Promise<{ key: string; path: string; bytes: number }> {
	const objectKey = stagedObjectKey(key, uploader, rel);
	if (bytes.byteLength > MAX_RELAY_FILE_BYTES) {
		throw error(413, `'${rel}' is ${bytes.byteLength} bytes — over the per-file relay cap.`);
	}
	await assertNotOnlinePublished(key);
	await putObjectBytes(objectKey, bytes, bundleContentType(rel));
	return { key, path: rel, bytes: bytes.byteLength };
}

export interface CommitBundleRequest {
	key: string;
	name: string;
	protocol: MockProtocol;
	/** EVERY relative path this build produced — the whole of the version the commit assembles. */
	files: string[];
	/** `rel → MD5 hex` of the build's own files, from a publisher that sends them. Every file named
	 *  here must be those bytes or nothing is switched. */
	digests?: Record<string, string>;
	/** Whose uncommitted files this commit takes (the signed-in publisher's id). */
	uploader: string;
}

export interface CommitBundleResult {
	key: string;
	files: number;
	/** Files of the build that was live which this one no longer has. */
	pruned: number;
	/** The version folder now live; `null` when the game is still served from its in-place folder. */
	version: string | null;
	entry: TestServerGameEntry;
}

/** R2-side copies in flight while a commit assembles a version. */
const COPY_CONCURRENCY = 12;

/**
 * Finish a relayed publish: assemble the build into a NEW version folder, verify it, switch the
 * game's manifest entry to it, then clear this publisher's upload folder and prune old versions.
 *
 * Each declared file comes from this publisher's upload folder, else from the live build (a file
 * the publisher skipped because the listing said it was unchanged). One that is in neither never
 * arrived: 409, and nothing is switched. With `digests`, each file must also BE the build's bytes.
 * A copy is conditional on the ETag that was checked, so a file replaced mid-commit fails the
 * commit rather than joining it.
 *
 * THE SWITCH IS THE ONLY WRITE A PLAYER CAN SEE, and it comes last among the writes that can
 * fail the publish. Two commits of one game at once each assemble their own folder; the manifest
 * write is the usual compare-and-swap (`upsertTestServerGame`), so the later one wins whole.
 *
 * A commit that changes nothing (a re-run after the switch landed) writes no new version.
 *
 * The pin (`projectKey`/`docBase`/`readToken`) and the math snapshot are CARRIED FORWARD from the
 * existing entry, because `upsertTestServerGame` replaces the entry wholesale. Dropping the pin is
 * what once left `waysofwavesbuild` (project `test6`) dealing the mock's default 5×3 lines board
 * against a stepped `ways` client. `register-game` re-stamps it moments later, but only if the
 * publisher gets that far — carrying it here means the entry is never briefly unpinned at all.
 */
export async function commitBundlePublish(req: CommitBundleRequest): Promise<CommitBundleResult> {
	const { key, name, protocol, digests = {}, uploader } = req;
	assertPublishableKey(key);
	const files = [...new Set(req.files)];
	files.forEach(assertBundlePath);
	if (!files.includes('index.html')) {
		throw error(400, 'The declared file list has no index.html — that is not a game bundle.');
	}
	await assertNotOnlinePublished(key);

	const previous = await manifestEntry(key);
	const { liveVersion, live, staged } = await liveAndStaged(key, uploader, previous);
	const sources = files.map((rel) => ({ rel, object: staged.get(rel) ?? live.get(rel) }));

	const missing = sources.filter((s) => !s.object).map((s) => s.rel);
	if (missing.length > 0) {
		throw error(
			409,
			`${missing.length} of ${files.length} file(s) never arrived — not registering a ` +
				`half-published game. Re-run the publish (it resumes). Missing: ` +
				`${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', …' : ''}`,
		);
	}
	const present = sources as { rel: string; object: ListedObject }[];

	const wrong = present
		.filter((s) => Object.hasOwn(digests, s.rel) && md5Of(s.object) !== digests[s.rel])
		.map((s) => s.rel);
	if (wrong.length > 0) {
		throw error(
			409,
			`${wrong.length} of ${files.length} file(s) are not this build's bytes — not ` +
				`registering a mixed game. Re-run the publish. Wrong: ` +
				`${wrong.slice(0, 5).join(', ')}${wrong.length > 5 ? ', …' : ''}`,
		);
	}

	const declared = new Set(files);
	const dropped = [...live.keys()].filter((rel) => !declared.has(rel)).length;
	const unchanged = dropped === 0 && present.every((s) => !staged.has(s.rel));
	let version = liveVersion;
	if (!unchanged) {
		version = mintBundleVersion();
		await assembleBundleVersion(bundlePrefix(key, version), present);
	}

	const entry: TestServerGameEntry = {
		...previous,
		protocol,
		name,
		updatedAt: new Date().toISOString(),
	};
	// A relayed desktop build is served from its OWN files, so it must never carry the online
	// runtime pointer — and `assertNotOnlinePublished` has already refused if one was there.
	delete entry.runtime;
	if (version) entry.bundleVersion = version;
	else delete entry.bundleVersion;
	await upsertTestServerGame(key, entry);

	// The publish has landed; what is left is housekeeping, and a failure in it must not tell the
	// publisher otherwise. Leftovers are overwritten or pruned by the next publish.
	try {
		await deleteObjects([...staged.values()].map((o) => o.key));
		if (!unchanged) await pruneBundleVersions(key, [version, liveVersion]);
	} catch (e) {
		console.warn(`[game-upload] '${key}': cleanup after the publish failed:`, e);
	}

	return { key, files: files.length, pruned: dropped, version, entry };
}

/** Copy a build's files into its new version folder, and refuse unless every one landed whole. */
async function assembleBundleVersion(
	folder: string,
	sources: { rel: string; object: ListedObject }[],
): Promise<void> {
	const copied = await mapWithConcurrency(sources, COPY_CONCURRENCY, (s) =>
		copyObject(s.object.key, `${folder}${s.rel}`, undefined, s.object.etag || undefined),
	);
	const assembled = await listFolder(folder);
	const landed = (s: { rel: string; object: ListedObject }): boolean => {
		const copy = assembled.get(s.rel);
		if (!copy || copy.size !== s.object.size) return false;
		return !md5Of(s.object) || md5Of(copy) === md5Of(s.object);
	};
	const incomplete = sources.filter((s, i) => !copied[i] || !landed(s));
	if (incomplete.length > 0 || assembled.size !== sources.length) {
		throw error(
			409,
			`${incomplete.length} of ${sources.length} file(s) changed while the publish was being ` +
				`assembled — the live game was not touched. Re-run the publish.`,
		);
	}
}

/** Delete this game's version folders that {@link prunableBundleVersions} lets go. */
async function pruneBundleVersions(key: string, keep: (string | null)[]): Promise<void> {
	const prefix = bundleVersionsPrefix(key);
	const byVersion = new Map<string, string[]>();
	for (const o of await listAllObjects(prefix)) {
		const version = o.key.slice(prefix.length).split('/', 1)[0];
		byVersion.set(version, [...(byVersion.get(version) ?? []), o.key]);
	}
	const prunable = prunableBundleVersions([...byVersion.keys()], keep);
	await deleteObjects(prunable.flatMap((version) => byVersion.get(version) ?? []));
}
