import { error, json } from '@sveltejs/kit';
import { conflictResponse } from '$lib/server/conflict';
import { jsonObjectOrNull } from '$lib/server/http';
import { scopeMismatch } from '$lib/server/scopeGuard';
import { shaderWriteScope } from '$lib/server/shaderScope';
import { deleteShader } from '$lib/server/shaderStorage';
import { writeBaseEtagJson } from '$lib/server/writeGuard';
import type { RequestHandler } from './$types';

/**
 * Delete one of the active project's shader graphs. The studio-shared library is never touched,
 * so a shared graph the project overrode plays again in its place. An entry still naming the
 * effect keeps its place and plays nothing until a graph of that id exists again.
 *
 * Body: `{ id: <graph id>, baseEtag: string, projectKey? }` — the version the author saw; when
 * someone saved since, this answers **409** `{ ok: false, error: 'conflict', message }` and deletes
 * nothing — or `{ id, force: true, projectKey? }` to delete whatever is stored now. As in
 * `api/fx/delete`, an absent `baseEtag` is a 400 and so is `null`: there is no version to delete.
 */
export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	const { clientKey, projectKey } = await shaderWriteScope(locals, cookies);
	const body = await jsonObjectOrNull(request);
	const rawId = body && typeof body.id === 'string' ? body.id.trim() : '';
	if (!rawId) throw error(400, 'missing id');
	const mismatch = scopeMismatch(body?.projectKey, projectKey);
	if (mismatch) return mismatch;
	const baseEtag = writeBaseEtagJson(body);
	if (baseEtag === null) {
		throw error(400, 'This delete did not name the version it opened — reload and try again.');
	}
	try {
		const { id } = await deleteShader(clientKey, projectKey, rawId, baseEtag);
		return json({ ok: true, id });
	} catch (e) {
		const conflict = conflictResponse(
			e,
			'Someone saved this effect after you last saw it. Reload to see their version, or delete anyway.',
		);
		if (conflict) return conflict;
		throw e;
	}
};
