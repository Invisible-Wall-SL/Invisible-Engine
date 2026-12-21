import { error, json } from '@sveltejs/kit';
import { jsonObjectOrNull } from '$lib/server/http';
import { r2Slug, sharedAnimationKey } from '$lib/server/projectPaths';
import { deleteObject } from '$lib/server/r2';
import { deleteAnimation } from '$lib/server/riggerLibrary';
import { requireSharedLibraryWrite } from '$lib/server/sharedLibraryAccess';
import { gate } from '$lib/server/toolScope';
import type { RequestHandler } from './$types';

/**
 * Remove one animation-library entry: drop its Postgres catalog row and delete
 * `_shared/animations/<id>.json`. Gated by `rigger` plus the `componentPublish` capability
 * (`requireSharedLibraryWrite`); id path-guarded via `r2Slug`.
 * Body: `{ id }`.
 */
export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	await gate(locals, cookies, {
		tool: 'rigger',
		forbiddenMessage: 'Your role does not have access to the Invisible Rigger.',
	});
	await requireSharedLibraryWrite(locals.user!, 'the shared animation library');

	const body = await jsonObjectOrNull(request);
	if (!body) throw error(400, 'bad body');
	const id = r2Slug(typeof body.id === 'string' ? body.id : '');
	if (!id || id.includes('..') || id.includes('/')) throw error(400, 'bad id');

	// Row BEFORE blob — see the ordering note in `riggerLibrary.ts`.
	await deleteAnimation(id);
	await deleteObject(sharedAnimationKey(id));

	return json({ ok: true });
};
