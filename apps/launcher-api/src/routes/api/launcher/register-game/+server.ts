import { json } from '@sveltejs/kit';
import { purgeGameCache, type PurgeResult } from '$lib/server/cfPurge';
import {
	createGame,
	getGame,
	isOnlineRuntimeGameUrl,
	isValidGameKey,
	isValidGameUrl,
	renameGame,
	setGameBuildInfo,
	setGameProject,
	setGameUrl,
	type GameBuildInfo,
} from '$lib/server/games';
import { requireLauncherPublisher } from '$lib/server/launcherAuth';
import { desktopBuildKey, desktopBuildName } from '$lib/server/launcherProfile';
import { canAccessProject, getOrMintReadToken } from '$lib/server/projects';
import { refuseGameKey } from '$lib/server/publishAccess';
import { pinTestServerGameToProject, type PinOutcome } from '$lib/server/testServerManifest';
import { postTestServerRefresh } from '$lib/server/testServerRefresh';
import type { RequestHandler } from './$types';

/**
 * What the pin step reports back to the desktop launcher. `skipped` means we never got as far as
 * trying (no read token); `error` is a failure that did NOT fail the registration.
 *
 * `refresh` distinguishes the two things a 202 can mean, because they are not the same news:
 * `started` is our own hydrate, `queued` is one that will run after the pass already in flight (see
 * the test server's trailing-edge coalescing). Reporting a bare boolean read `true` for both.
 */
type PinReport = {
	status: PinOutcome | 'skipped' | 'error';
	refresh?: 'started' | 'queued' | 'failed';
	error?: string;
};

/** Cap on the test-server `/refresh` poke — see its use below. */
const REFRESH_TIMEOUT_MS = 5_000;

/**
 * Re-stamp the game's manifest entry with the pointer at its project's live Game Config, and poke
 * the test server if that changed anything.
 *
 * WHY HERE. The desktop launcher writes `test_server/games.json` itself, moments before calling
 * this endpoint, with no pointer — and its write REPLACES the entry, so it also wipes any pointer a
 * previous publish set. That is not a bug we can fix in `Invisible_Launcher.py` (a separate app),
 * but it does not need to be: this endpoint already runs on every desktop publish and already
 * REQUIRES the project, so re-stamping here repairs the entry every single time. The Python side
 * needs no change at all.
 *
 * ENTIRELY NON-FATAL, exactly like the Cloudflare purge beside it. A game whose card registered but
 * whose pin failed is a game dealing the wrong board — bad, and worth reporting — but refusing the
 * registration would instead leave the publish with no card at all, which is worse and harder to
 * explain.
 *
 * THE REFRESH IS BEST-EFFORT AND MAY COALESCE. `/refresh` answers 202 and re-hydrates in the
 * background, so a refresh already in flight (the launcher fires its own just before this call) can
 * return before reading our write. The pin is durable in R2 either way, so the worst case is that it
 * takes effect on the server's NEXT hydrate rather than this one — self-healing, and the reason this
 * is reported rather than awaited for correctness.
 */
async function pinToProject(
	key: string,
	projectKey: string,
	docBase: string,
	tableCapable: boolean,
): Promise<PinReport> {
	try {
		const readToken = await getOrMintReadToken(projectKey);
		// `canAccessProject` already ran, so this is the "row vanished under us" case rather than a
		// caller error. Nothing to pin with; say so instead of writing a half-pointer the test
		// server would reject anyway.
		if (!readToken) {
			console.warn(
				`[register-game] '${key}': no read token for project '${projectKey}' — not pinned`,
			);
			return { status: 'skipped', error: 'no read token for project' };
		}
		// `tableCapable` only when the registration says so: the build prices a bet-option table, which
		// lets the test server sell its buy (`sellableGrid`). A registration without it clears the
		// stamp, so a build is never sold a table it cannot price.
		const status = await pinTestServerGameToProject(key, {
			projectKey,
			docBase,
			readToken,
			...(tableCapable ? { tableCapable: true as const } : {}),
		});
		// SAY IT SERVER-SIDE TOO. The desktop launcher does not read this response field today, and a
		// game whose entry was never found is a game about to deal the wrong board — the exact silence
		// the project pin exists to end. `already-pinned` is the boring, expected case and stays quiet.
		if (status === 'no-entry') {
			console.warn(
				`[register-game] '${key}' has no entry in test_server/games.json, so it could not be ` +
					`pinned to project '${projectKey}' — its mock will deal the shared default board. ` +
					`Was the bundle uploaded under a different key?`,
			);
		}
		// NO REFRESH WHEN NOTHING CHANGED, and that is safe rather than merely cheap: the desktop
		// launcher POSTs `/refresh` itself on every publish, so a registry that is behind R2 is
		// re-read on the very next publish regardless of what this call does. Refreshing here anyway
		// would re-hydrate every game's bundle on every publish for no new information.
		if (status !== 'pinned') return { status };
		try {
			const res = await postTestServerRefresh({
				// TIME-BOXED, unlike the otherwise-identical poke in `publishGame.ts`, because the caller
				// here is the desktop launcher's publish button rather than a browser the user is already
				// watching: an unreachable test server would otherwise hang that publish for the platform
				// default. `/refresh` answers 202 immediately by design, so this only ever trips on a
				// service that is down — exactly the case the catch below already handles.
				signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
			});
			if (!res.ok) return { status, refresh: 'failed' };
			// Both outcomes are a 202; only the body says which. `already-refreshing` means our
			// re-read is QUEUED behind the pass in flight rather than skipped — see the test server's
			// trailing-edge coalescing, without which this would have been a silent no-op.
			const body = (await res.json().catch(() => null)) as { status?: string } | null;
			return { status, refresh: body?.status === 'already-refreshing' ? 'queued' : 'started' };
		} catch {
			// The pin is durable in R2 regardless; the test server picks it up on its next hydrate,
			// which the launcher's own publish triggers anyway.
			return { status, refresh: 'failed' };
		}
	} catch (e) {
		const error = e instanceof Error ? e.message : String(e);
		console.warn(
			`[register-game] '${key}' could not be pinned to project '${projectKey}': ${error}`,
		);
		return { status: 'error', error };
	}
}

const NO_STORE = { 'cache-control': 'no-store' };

// Reads `Authorization: Bearer <token>` (a session token from POST /api/launcher/login),
// validates it like the web session cookie, checks the `gamePublish` capability, then UPSERTS a
// game row (key/name/url + required project scope) in the `games` table — the same data
// `/admin → Games` manages. The desktop launcher calls this after publishing a game
// bundle to the test server, so the game appears in the portal's Games section with no
// manual step. `project` MUST name an existing project (the publish is always project-
// specific); omitting it is a 400, not a silent global game. 401 no/invalid token,
// 403 missing the capability, 400 bad body. Never logs the body.
//
// It ALSO re-stamps that project onto the game's test-server manifest entry (`pin` in the
// response) — the desktop launcher's own manifest write has no project pointer and replaces the
// whole entry, so without this every desktop-published game deals the mock's default board instead
// of its own Game Config. See `pinToProject` below.
//
// `url` is aliased because the handler already binds that name to the GAME's url from the body;
// this one is the request's, and all we want from it is the launcher's own public origin (the
// `docBase` the test server will call back on) — the same value `publishGame.ts` takes as
// `launcherOrigin`.
export const POST: RequestHandler = async ({ request, url: launcherUrl }) => {
	const auth = await requireLauncherPublisher(request);
	if (!auth.ok) return auth.response;

	let body: {
		key?: unknown;
		name?: unknown;
		url?: unknown;
		project?: unknown;
		version?: unknown;
		builtAt?: unknown;
		debug?: unknown;
		tableCapable?: unknown;
	};
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON' }, { status: 400, headers: NO_STORE });
	}

	const key = typeof body.key === 'string' ? body.key.trim() : '';
	const name = typeof body.name === 'string' ? body.name.trim() : '';
	const url = typeof body.url === 'string' ? body.url.trim() : '';
	// REQUIRED: a desktop publish is always for one specific project, so the game must be
	// scoped to it. Omitting this used to silently land the game as "global" (projectKey
	// NULL), which made it show under every client/project selection. Fail loud instead —
	// a global game is a deliberate choice made by hand in `/admin → Games`, never here.
	const project = typeof body.project === 'string' ? body.project.trim() : '';

	// Optional build metadata stamped at publish time. Parsed defensively: missing /
	// malformed fields fall back to the column defaults ('' / null / false). A bad
	// ISO timestamp is dropped (null), never rejected — build info is informational.
	const version = typeof body.version === 'string' ? body.version.trim() : '';
	let builtAt: Date | null = null;
	if (typeof body.builtAt === 'string' && body.builtAt.trim()) {
		const parsed = new Date(body.builtAt.trim());
		if (!Number.isNaN(parsed.getTime())) builtAt = parsed;
	}
	const debug = Boolean(body.debug);
	// The build's own claim that it prices a bet-option table (an engine from book-feature Phase 3
	// on). Only a literal `true` counts; the desktop launcher sends it, and nothing else stamps it.
	const tableCapable = body.tableCapable === true;
	const build: GameBuildInfo = { version, builtAt, debug };

	if (!isValidGameKey(key)) {
		return json({ error: 'Invalid game key' }, { status: 400, headers: NO_STORE });
	}
	if (!name) {
		return json({ error: 'Missing name' }, { status: 400, headers: NO_STORE });
	}
	if (!isValidGameUrl(url)) {
		return json({ error: 'url must be a valid https:// URL' }, { status: 400, headers: NO_STORE });
	}
	if (!project) {
		return json({ error: 'Missing project' }, { status: 400, headers: NO_STORE });
	}
	// The desktop launcher only ever lists the caller's accessible projects
	// (`/api/launcher/projects`), so hold the registration to the same rule — existence alone let
	// a publisher register a card under another client's project.
	if (!(await canAccessProject(auth.user.id, auth.user.role, project))) {
		return json(
			{ error: 'Unknown project, or you do not have access to it.' },
			{ status: 403, headers: NO_STORE },
		);
	}
	const projectKey = project;

	// GUARD (mirror of `hasOwnBuiltBundle` in publishGame.ts): never let a desktop
	// publish overwrite a card that was published ENTIRELY online (the generic runtime,
	// URL carries `?runtime=1`). Stamping a desktop bundle URL over it would shadow the
	// live-fetch game with a stale compiled build under the same key. The desktop build
	// belongs under `desktopBuildKey` instead. 409 so the launcher explains it rather than
	// silently clobbering.
	const existing = await getGame(key);
	// Access to the TARGET project says nothing about the card's CURRENT one: without this a
	// publisher re-points another project's card at their own project and bundle.
	const refusal = await refuseGameKey(auth.user, key, existing);
	if (refusal) return refusal;
	if (existing && isOnlineRuntimeGameUrl(existing.url)) {
		return json(
			{
				error:
					`"${key}" is published online (Invisible Game Maker runtime), so the desktop ` +
					`launcher won't overwrite its card with a desktop build. Publish the desktop ` +
					`build under its own key (e.g. "${desktopBuildKey(key)}") in Edit → Cloud publish.`,
			},
			{ status: 409, headers: NO_STORE },
		);
	}

	// The project's own desktop build (`<project>build`) shares its display name with the
	// project's online card, so its card says which one it is.
	const cardName = key === desktopBuildKey(projectKey) ? desktopBuildName(name) : name;

	// Upsert: update an existing game's name + url (+ scope), else create it.
	if (existing) {
		await setGameUrl(key, url);
		await renameGame(key, cardName);
		await setGameProject(key, projectKey);
		await setGameBuildInfo(key, build);
	} else {
		await createGame(key, cardName, url, projectKey, build);
	}

	// Re-stamp the manifest's pointer at this project's live Game Config — see `pinToProject`. Runs
	// AFTER the row is written, because the registration is the thing being asked for and the pin is
	// a repair of someone else's write; ordering it first would let an R2 hiccup delay the card.
	const pin = await pinToProject(key, projectKey, launcherUrl.origin, tableCapable);

	// Auto-purge the Cloudflare edge cache for this game so a republish is
	// immediately visible. NON-FATAL: a purge failure must never fail the
	// registration — capture the result for the response and move on.
	let purge: PurgeResult;
	try {
		purge = await purgeGameCache(key);
	} catch (e) {
		purge = { ok: false, purged: 0, error: e instanceof Error ? e.message : String(e) };
	}

	return json({ ok: true, key, purge, pin }, { headers: NO_STORE });
};
