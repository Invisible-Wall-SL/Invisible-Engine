import { json } from '@sveltejs/kit';
import {
	commitBundlePublish,
	listRelayedFiles,
	onlineRuntimeOf,
	relayBundleFile,
	relayFileLimitBytes,
} from '$lib/server/gameBundleRelay';
import { requireLauncherPublisher } from '$lib/server/launcherAuth';
import { refuseGameKey } from '$lib/server/publishAccess';
import { isMockProtocol } from '$lib/server/testServerManifest';
import type { RequestHandler } from './$types';

// Uploads a desktop-built game bundle into R2 THROUGH the portal. Since launcher v1.0.56 this is the
// DEFAULT publish route, so a publisher needs a portal sign-in and no R2 key of its own — which is
// what lets the bucket's write key rotate without touching a desktop. It began as the fallback for a
// publisher whose line cannot reach R2 at all — see the WHY in `$lib/server/gameBundleRelay.ts`
// (Spanish ISPs null-route the Cloudflare ranges `*.r2.cloudflarestorage.com` resolves into).
//
//   PUT  ?key=<gameKey>&path=<rel>   raw file bytes      → held for the caller's commit
//   POST ?key=<gameKey>              {name, protocol, files[], digests?} → assemble a new version
//                                    folder, verify it, switch the game's games.json entry to it
//
// Nothing a player is served changes before the POST's switch; the layout is in the relay module.
// `digests` (`rel → MD5 hex`) is optional: a publisher that sends it has every file checked.
//
// Both read `Authorization: Bearer <token>` (a session token from POST /api/launcher/login) and
// require the SAME capability as `register-game` (`gamePublish`): this writes the games manifest,
// so it is exactly as privileged as registering a game. 401 no/invalid token, 403 missing the
// capability, 400 bad key/path/body, 409 the key belongs to an online game (or the bundle arrived
// incomplete), 413 too big. Never logs the body.
//
// All three also answer 403 for a key whose card belongs to a project the caller cannot access
// (`refuseGameKey`): the key alone would let any publisher replace, prune or list that game.
//
// The publisher then calls POST /api/launcher/register-game exactly as it does after a direct-to-R2
// publish — that is what upserts the portal's games row, re-stamps the project pin and purges the
// edge cache, and none of it is duplicated here.
const NO_STORE = { 'cache-control': 'no-store' };

export const PUT: RequestHandler = async ({ request, url }) => {
	const auth = await requireLauncherPublisher(request);
	if (!auth.ok) return auth.response;

	const key = url.searchParams.get('key') ?? '';
	const path = url.searchParams.get('path') ?? '';
	if (!key || !path) {
		return json({ error: 'key and path are required' }, { status: 400, headers: NO_STORE });
	}
	const refusal = await refuseGameKey(auth.user, key);
	if (refusal) return refusal;

	// Buffered, not streamed: R2's PutObject needs a known length, and the adapter has already
	// refused anything over BODY_SIZE_LIMIT. `MAX_RELAY_FILE_BYTES` is the second wall.
	const body = new Uint8Array(await request.arrayBuffer());
	if (body.byteLength === 0) {
		return json({ error: `'${path}' arrived empty` }, { status: 400, headers: NO_STORE });
	}

	const result = await relayBundleFile(key, path, body, auth.user.id);
	return json(result, { headers: NO_STORE });
};

export const POST: RequestHandler = async ({ request, url }) => {
	const auth = await requireLauncherPublisher(request);
	if (!auth.ok) return auth.response;

	const key = url.searchParams.get('key') ?? '';
	if (!key) return json({ error: 'key is required' }, { status: 400, headers: NO_STORE });
	const refusal = await refuseGameKey(auth.user, key);
	if (refusal) return refusal;

	let body: { name?: unknown; protocol?: unknown; files?: unknown; digests?: unknown };
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON' }, { status: 400, headers: NO_STORE });
	}

	const name = typeof body.name === 'string' ? body.name.trim() : '';
	if (!name) return json({ error: 'name is required' }, { status: 400, headers: NO_STORE });
	if (!isMockProtocol(body.protocol)) {
		return json(
			{ error: `Unknown protocol '${String(body.protocol)}'` },
			{ status: 400, headers: NO_STORE },
		);
	}
	const files = Array.isArray(body.files) ? body.files.filter((f) => typeof f === 'string') : [];
	if (files.length === 0) {
		return json({ error: 'files must be a non-empty list' }, { status: 400, headers: NO_STORE });
	}

	const result = await commitBundlePublish({
		key,
		name,
		protocol: body.protocol,
		files,
		digests: md5Digests(body.digests),
		uploader: auth.user.id,
	});
	return json(result, { headers: NO_STORE });
};

/** The `rel → MD5 hex` pairs of a commit's `digests`; anything else in it is dropped. */
function md5Digests(raw: unknown): Record<string, string> {
	if (!raw || typeof raw !== 'object') return {};
	return Object.fromEntries(
		Object.entries(raw)
			.filter((pair): pair is [string, string] => typeof pair[1] === 'string')
			.map(([rel, md5]) => [rel, md5.toLowerCase()])
			.filter(([, md5]) => /^[0-9a-f]{32}$/.test(md5)),
	);
}

/**
 * What a publisher may send in one PUT — the limit the adapter really enforces, not just the cap —
 * so it can refuse an oversized file before uploading anything. With `?key=`, also what the caller's
 * commit would assemble right now (`files: [{path, size, md5}]`: the live build, overlaid with what
 * they have sent and not committed), so a republish skips unchanged files and a dropped one resumes.
 * The commit's verify-before-switch makes skipping safe: a file wrongly skipped is one it finds absent.
 *
 * With `?key=`, also `onlineRuntime`: the runtime that serves the key ONLINE, or null. The launcher
 * asks this BEFORE it builds and moves an online key to its `<key>build`, rather than spending a
 * build on an upload the per-file guard would refuse.
 */
export const GET: RequestHandler = async ({ request, url }) => {
	const auth = await requireLauncherPublisher(request);
	if (!auth.ok) return auth.response;
	const key = url.searchParams.get('key') ?? '';
	const refusal = key ? await refuseGameKey(auth.user, key) : null;
	if (refusal) return refusal;
	const [files, onlineRuntime] = key
		? await Promise.all([listRelayedFiles(key, auth.user.id), onlineRuntimeOf(key)])
		: [undefined, undefined];
	return json({ maxFileBytes: relayFileLimitBytes(), files, onlineRuntime }, { headers: NO_STORE });
};
