import { json } from '@sveltejs/kit';
import { OWNER_ROLE } from '$lib/launcherGates';
import { GAME_PUBLISH_CAPABILITY } from '$lib/roles';
import { liveRunOnProject } from '$lib/server/director/store';
import { SESSION_COOKIE, setActiveProjectKey } from '$lib/server/auth';
import { userHasCapability } from '$lib/server/launcherAuth';
import { DEFAULT_PROJECT_KEY, canAccessProject } from '$lib/server/projects';
import { PublishBlockedError, publishGame } from '$lib/server/publishGame';
import type { RequestHandler } from './$types';

const NO_STORE = { 'cache-control': 'no-store' };

/**
 * Server-side Publish for the Invisible Game Maker page. Cookie-authed (the page is in
 * the authed `(app)` area) and gated on the `gamePublish` capability — the SAME gate as
 * the deploy token and the desktop publish chain, so one grant in /admin → Roles covers
 * a publisher end to end. It used to check `adminPanel` ("Phase 1 keeps publish an admin
 * operation"), which made the only way to let a developer publish be handing them the
 * whole admin panel. Body: `{ project: string }`. On success returns the playable game URL.
 *
 *   POST /api/game-maker/publish
 *     { "project": "<key>", "confirmRepairRun"?: true, "allowInvalidFlow"?: true,
 *       "allowPaytableDrift"?: true, "allowClipMissing"?: true }
 *   → 200 { ok, key, url, playUrl, sounds, draftSounds, flow, featurePictures } — `draftSounds`
 *     names the shipped sounds still marked draft, a warning and never a refusal (owner,
 *     2026-11-13); `featurePictures` says whether a capture of the game's feature pictures was
 *     queued (`InfoShotPublishCapture`), which the page then follows on `./feature-pictures`
 *   → 409 { error, reason: 'repair-run-live', details: { runId, bugNumber }, canOverride: true } — a
 *     Director game repair run is changing the project (ADR-0012): publishing would ship its
 *     half-done edits. Any publisher may confirm with `confirmRepairRun: true`; it only warns.
 *   → 409 { error, reason, details, canOverride }   — blocked; `invalid-flow`, `paytable-drift` and
 *     `clip-missing` are overridable by the owner role only (`canOverride` says which applies here)
 */
export const POST: RequestHandler = async ({ request, locals, url, cookies }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
	if (!(await userHasCapability(locals.user, GAME_PUBLISH_CAPABILITY))) {
		return json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
	}

	let body: {
		project?: unknown;
		allowInvalidFlow?: unknown;
		allowPaytableDrift?: unknown;
		allowClipMissing?: unknown;
		confirmRepairRun?: unknown;
	};
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON' }, { status: 400, headers: NO_STORE });
	}
	const project = typeof body.project === 'string' ? body.project.trim() : '';
	if (!project) return json({ error: 'Missing project' }, { status: 400, headers: NO_STORE });
	// The SAME rule as the Game Maker list and `publish-all`: a publisher may ship only the projects
	// they can reach. Existence alone let a crafted body publish another client's project and then
	// pin this session to it below, handing every session-scoped tool that project.
	if (!(await canAccessProject(locals.user.id, locals.user.role, project))) {
		return json(
			{ error: 'Unknown project, or you do not have access to it.' },
			{ status: 403, headers: NO_STORE },
		);
	}

	// A live repair run is rewriting this project's content: warn, and publish only once confirmed.
	const repairing = await liveRunOnProject(project);
	if (repairing?.kind === 'repair' && body.confirmRepairRun !== true) {
		return json(
			{
				error: `A Director repair run is changing this project (BUG-${repairing.bugNumber}). Publishing now ships its changes as they stand.`,
				reason: 'repair-run-live',
				details: { runId: repairing.id, bugNumber: repairing.bugNumber },
				canOverride: true,
			},
			{ status: 409, headers: NO_STORE },
		);
	}

	// Shipping a flow the validator rejects can hang a round for every player, so pushing past it
	// is kept to the owner role, not every holder of the publish capability.
	const isOwner = locals.user.role === OWNER_ROLE;
	if (body.allowInvalidFlow === true && !isOwner) {
		return json(
			{ error: 'Only an admin can publish a game whose flow has validation errors.' },
			{ status: 403, headers: NO_STORE },
		);
	}
	const allowInvalidFlow = body.allowInvalidFlow === true;
	// Shipping a paytable that disagrees with the partner's captured one quotes players prices the
	// server will not pay — the same owner-only override as the flow.
	if (body.allowPaytableDrift === true && !isOwner) {
		return json(
			{ error: "Only an admin can publish a game whose paytable disagrees with the partner's." },
			{ status: 403, headers: NO_STORE },
		);
	}
	const allowPaytableDrift = body.allowPaytableDrift === true;
	// A flipbook clip short of frames plays a wrong animation that looks right: the same owner-only
	// override.
	if (body.allowClipMissing === true && !isOwner) {
		return json(
			{ error: 'Only an admin can publish a game whose flipbook clips are missing frames.' },
			{ status: 403, headers: NO_STORE },
		);
	}
	const allowClipMissing = body.allowClipMissing === true;

	try {
		// The runtime fetches its authoring data back from THIS launcher's origin.
		const result = await publishGame(project, url.origin, {
			allowInvalidFlow,
			allowPaytableDrift,
			allowClipMissing,
			by: locals.user.email,
			userId: locals.user.id,
		});
		// Pin the session's active project to the one just published — publishing is an
		// EXPLICIT action on a specific project, so the whole UI (top bar + home selector)
		// should now agree on it. Without this the active scope keeps whatever it drifted
		// to while browsing Game Maker's cross-client project list, so rebuilding project Y
		// left the selection sitting on a DIFFERENT client. Mirror the selector's storage
		// rule: the default project is stored as null so an unset session resolves to it.
		await setActiveProjectKey(
			cookies.get(SESSION_COOKIE),
			project === DEFAULT_PROJECT_KEY ? null : project,
		);
		return json({ ok: true, ...result }, { headers: NO_STORE });
	} catch (e) {
		// A blocked publish (e.g. a game with its own desktop build) is a 409 with the
		// explanation, so the UI tells the user WHY instead of a generic failure.
		if (e instanceof PublishBlockedError) {
			// `reason` + `details` so the UI can tell an overridable refusal (a flow error, for the owner)
			// from a final one (a game with its own desktop build, which overwriting would destroy) — and
			// can list the errors instead of saying "something".
			const canOverride =
				(e.reason === 'invalid-flow' ||
					e.reason === 'paytable-drift' ||
					e.reason === 'clip-missing') &&
				isOwner;
			return json(
				{ error: e.message, reason: e.reason, details: e.details, canOverride },
				{ status: 409, headers: NO_STORE },
			);
		}
		console.error('publishGame failed:', e);
		// Surface the underlying reason to the UI. The route body is `{ error }` (the
		// Game Maker page reads `out.error`), whereas SvelteKit's `error()` helper emits
		// `{ message }` — so throwing it would leave the UI showing only "Publish failed
		// (502)" with the real cause stranded in the server logs. Publishing is admin-only,
		// so exposing the detail here is safe.
		const detail = e instanceof Error ? e.message : String(e);
		return json({ error: `Publish failed: ${detail}` }, { status: 502, headers: NO_STORE });
	}
};
