import { error, json } from '@sveltejs/kit';
import { requireEditorAccess } from '$lib/server/editorAccess';
import { conflictResponse } from '$lib/server/conflict';
import { readJson } from '$lib/server/http';
import { requireSharedLibraryWrite } from '$lib/server/sharedLibraryAccess';
import { type CustomKind, kindEtag, loadKind, saveKind } from '$lib/server/kindStorage';
import type { RequestHandler } from './$types';

/*
 * Like templates: reads are gated on the `editor` tool, and a save also needs the
 * `componentPublish` capability (`requireSharedLibraryWrite`). Custom kinds are GLOBAL under
 * `_shared/editor-kinds/` (§21.2), with NO project scope.
 */

/** Resolve one custom kind's `{ id, name, doc }` (§21.3). 404 when it doesn't exist. */
export const GET: RequestHandler = async ({ url, locals }) => {
	await requireEditorAccess(locals);
	const id = url.searchParams.get('id');
	if (!id) throw error(400, 'missing id');
	const kind = await loadKind(id);
	if (!kind) throw error(404, 'not found');
	return json(kind);
};

/**
 * Persist an authored custom kind to its shared R2 key (§21.3).
 *
 * Kinds are GLOBAL and their id comes from the author's chosen name, so an id that is
 * already taken answers **409** with the stored kind's `etag` instead of replacing another
 * author's kind. Sending that `etag` back as `baseEtag` is the author confirming, and replaces
 * that version only: a kind saved again in between is a 409 with the newer `etag`.
 *
 * Body: `{ id, name, doc, baseEtag? }` — without `baseEtag` (or with `null`) the save is a create.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	const user = await requireEditorAccess(locals);
	await requireSharedLibraryWrite(user, 'the shared game kinds');
	const body = await readJson(request, 'Invalid JSON body.');
	const baseEtag = isRecord(body) && typeof body.baseEtag === 'string' ? body.baseEtag : null;
	try {
		const saved = await saveKind(body as CustomKind, baseEtag);
		return json({ ok: true, id: saved.id, name: saved.name });
	} catch (e) {
		// The conflict branch MUST come before the generic 400, else a taken id reads as
		// "invalid kind" and the author has no idea another kind is being protected.
		const id = isRecord(body) && typeof body.id === 'string' ? body.id.trim() : '';
		const conflict = conflictResponse(
			e,
			baseEtag === null
				? `A game kind "${id}" already exists. Pick a different name, or confirm overwrite.`
				: `The game kind "${id}" was saved again while you were confirming. Confirm again to replace that version.`,
			{ extra: { etag: await kindEtag(id) } },
		);
		if (conflict) return conflict;
		throw error(400, e instanceof Error ? e.message : 'Invalid kind.');
	}
};

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}
