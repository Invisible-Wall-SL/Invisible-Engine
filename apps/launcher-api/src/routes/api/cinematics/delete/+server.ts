import { error, json } from '@sveltejs/kit';
import { assertReach, cinematicGate } from '$lib/server/cinematicAccess';
import { deleteCinematic, loadCinematic } from '$lib/server/cinematicStorage';
import { conflictJson, conflictResponse } from '$lib/server/conflict';
import { jsonObjectOrNull } from '$lib/server/http';
import { scopeMismatch } from '$lib/server/scopeGuard';
import { writeBaseEtagJson } from '$lib/server/writeGuard';
import type { RequestHandler } from './$types';

const CONFLICT =
	'Someone saved this cinematic after you opened it. Reload to see their version, or delete anyway.';

/**
 * Delete one cinematic from the active project, its last version kept under
 * `cinematic-backups/<id>/`. The client confirms first.
 *
 * Body: `{ id, projectKey, baseEtag: string }` — the version the tab opened; when someone saved
 * since, this answers **409** `{ ok: false, error: 'conflict', message }` and deletes nothing — or
 * `{ id, projectKey, force: true }` to delete whatever is stored now. `baseEtag: null` is a 400:
 * there is no version to delete. `projectKey` is required and must be the session's project;
 * `force` does not bypass that.
 *
 * Scene Editor-only callers may delete a screen or component timeline and nothing else, so the
 * stored doc is read first and the delete is pinned to the version that check read, `force`
 * included: a Rigger cinematic written under the id after the check is not deleted.
 */
export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	const { clientKey, projectKey, access } = await cinematicGate(locals, cookies);
	const body = await jsonObjectOrNull(request);
	const id = body && typeof body.id === 'string' ? body.id : '';
	if (!id) throw error(400, 'missing id');
	const mismatch = scopeMismatch(body?.projectKey, projectKey, { required: true });
	if (mismatch) return mismatch;

	let baseEtag = writeBaseEtagJson(body);
	if (baseEtag === null) {
		throw error(400, 'This delete did not name the version it opened — reload and try again.');
	}
	if (access !== 'full') {
		const stored = await loadCinematic(clientKey, projectKey, id);
		if (stored.etag === null) return json({ ok: true, id });
		assertReach(access, stored.doc);
		if (baseEtag !== undefined && baseEtag !== stored.etag) return conflictJson(CONFLICT);
		baseEtag = stored.etag;
	}

	try {
		await deleteCinematic(clientKey, projectKey, id, baseEtag);
		return json({ ok: true, id });
	} catch (e) {
		const conflict = conflictResponse(e, CONFLICT);
		if (conflict) return conflict;
		throw e;
	}
};
