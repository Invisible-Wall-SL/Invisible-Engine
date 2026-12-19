import { error, json } from '@sveltejs/kit';
import { conflictResponse } from '$lib/server/conflict';
import { deleteClip } from '$lib/server/flipbookStorage';
import { jsonObjectOrNull } from '$lib/server/http';
import { scopeMismatch } from '$lib/server/scopeGuard';
import { gate } from '$lib/server/toolScope';
import { writeBaseEtagJson } from '$lib/server/writeGuard';
import type { RequestHandler } from './$types';

/**
 * Delete an Invisible Flipbook clip from R2 — the sibling of `/api/flipbook/save`, mirroring
 * `/api/fx/delete`. Same auth + scope: the shared `gate` resolves the SESSION-bound
 * `(client, project)` and 403s unless the user is entitled to the `flipbook` tool.
 * `deleteClip` removes `<id>.clip.json`, slugging the id exactly as the save path does, and keeps
 * the deleted version under `clip-backups/<id>/`.
 *
 * Body: `{ id, projectKey, baseEtag: string }` — the version the tab opened; when someone saved
 * since, this answers **409** `{ ok: false, error: 'conflict', message }` and deletes nothing — or
 * `{ id, projectKey, force: true }` to delete whatever is stored now. `baseEtag` is required like
 * a save's (an absent one is a 400), but `null` ("it did not exist") is a 400 too: there is no
 * version to delete. `projectKey` is required and must be the session's project; `force` does not
 * bypass that.
 */
export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	const { clientKey, projectKey } = await gate(locals, cookies, {
		tool: 'flipbook',
		forbiddenMessage: 'Your role does not have access to Invisible Flipbook.',
	});

	const body = await jsonObjectOrNull(request);
	const rawId = body && typeof body.id === 'string' ? body.id.trim() : '';
	if (!rawId) throw error(400, 'missing id');

	const mismatch = scopeMismatch(body?.projectKey, projectKey, { required: true });
	if (mismatch) return mismatch;

	const baseEtag = writeBaseEtagJson(body);
	if (baseEtag === null) {
		throw error(400, 'This delete did not name the version it opened — reload and try again.');
	}

	try {
		const { id } = await deleteClip(clientKey, projectKey, rawId, baseEtag);
		return json({ ok: true, id });
	} catch (e) {
		const conflict = conflictResponse(
			e,
			'Someone saved this clip after you opened it. Reload to see their version, or delete anyway.',
		);
		if (conflict) return conflict;
		throw e;
	}
};
