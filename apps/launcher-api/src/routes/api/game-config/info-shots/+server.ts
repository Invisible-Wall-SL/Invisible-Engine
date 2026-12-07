import { error, json } from '@sveltejs/kit';
import { INFO_IMAGE_MAX_BYTES, INFO_IMAGE_MAX_COUNT, INFO_IMAGE_MAX_EDGE } from 'game-config';
import { conflictResponse } from '$lib/server/conflict';
import { requireGameConfigAccess } from '$lib/server/gameConfigAccess';
import { InfoShotRefusal } from '$lib/server/infoShotImage';
import { addInfoShot, listInfoShots, removeInfoShot } from '$lib/server/infoShotsStorage';
import { invalidateRuntimeBundle } from '$lib/server/runtimeBundleCache';
import { requireProjectScope } from '$lib/server/toolScope';
import type { RequestHandler } from './$types';

/**
 * A project's INFO IMAGES — the image files a rule of the info pages can show as its picture
 * (`/config` → Game info → a rule's picture → Images; `docs/design/game-info-pages.md` §8.1):
 *
 *   GET    /api/game-config/info-shots?project=<key>               the images and the limits
 *   POST   /api/game-config/info-shots?project=<key>  (multipart)  file=<png|webp|jpg>, one per request
 *   DELETE /api/game-config/info-shots?project=<key>&key=<image>   refused while a shown rule uses it
 *
 * Session-gated on the `/config` entitlement, then on the project the request names: the tool
 * grant is not a project grant. Every limit and the stored key are decided in `infoShotImage.ts` /
 * `infoShotsStorage.ts` from the file's own bytes — the client's name gives a key its stem and
 * nothing else — and a refusal is answered as `{ error, message }` for the picker to show.
 */

const NO_STORE = { 'cache-control': 'no-store' };
const LIMITS = {
	maxCount: INFO_IMAGE_MAX_COUNT,
	maxBytes: INFO_IMAGE_MAX_BYTES,
	maxEdge: INFO_IMAGE_MAX_EDGE,
};

/** A refusal as its JSON answer, a lost index race as a 409; anything else is rethrown. */
function refusal(e: unknown): Response {
	if (e instanceof InfoShotRefusal) {
		return json({ error: e.code, message: e.message }, { status: e.status, headers: NO_STORE });
	}
	const conflict = conflictResponse(
		e,
		'The image list changed while this was being saved. Try again.',
		{ okFlag: false, headers: NO_STORE },
	);
	if (conflict) return conflict;
	throw e;
}

export const GET: RequestHandler = async ({ url, locals }) => {
	const user = await requireGameConfigAccess(locals);
	const { clientKey, projectKey } = await requireProjectScope(
		user,
		url.searchParams.get('project'),
	);
	try {
		const shots = await listInfoShots(clientKey, projectKey);
		return json({ shots, limits: LIMITS }, { headers: NO_STORE });
	} catch {
		throw error(502, 'Failed to list the info images.');
	}
};

export const POST: RequestHandler = async ({ request, url, locals }) => {
	const user = await requireGameConfigAccess(locals);
	const { clientKey, projectKey } = await requireProjectScope(
		user,
		url.searchParams.get('project'),
	);
	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		throw error(400, 'Expected a multipart form.');
	}
	const files = form.getAll('file').filter((f): f is File => f instanceof File);
	if (files.length !== 1) throw error(400, 'Send exactly one file per request.');
	try {
		const { key, shots } = await addInfoShot({
			clientKey,
			projectKey,
			name: files[0].name,
			bytes: new Uint8Array(await files[0].arrayBuffer()),
		});
		// A rule may already name this key (its file was missing until now): the next boot ships it.
		invalidateRuntimeBundle(projectKey);
		return json({ key, shots, limits: LIMITS }, { headers: NO_STORE });
	} catch (e) {
		return refusal(e);
	}
};

export const DELETE: RequestHandler = async ({ url, locals }) => {
	const user = await requireGameConfigAccess(locals);
	const { clientKey, projectKey } = await requireProjectScope(
		user,
		url.searchParams.get('project'),
	);
	try {
		const shots = await removeInfoShot(clientKey, projectKey, url.searchParams.get('key') ?? '');
		invalidateRuntimeBundle(projectKey);
		return json({ shots, limits: LIMITS }, { headers: NO_STORE });
	} catch (e) {
		return refusal(e);
	}
};
