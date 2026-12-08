import { error } from '@sveltejs/kit';
import { requireGameConfigAccess } from '$lib/server/gameConfigAccess';
import { readInfoShot } from '$lib/server/infoShotsStorage';
import { requireProjectScope } from '$lib/server/toolScope';
import type { RequestHandler } from './$types';

/**
 * One info image's bytes, for `/config`'s thumbnails and preview:
 * `GET /api/game-config/info-shots/file?project=<key>&key=<image>[&v=<stamp>]`.
 *
 * Same session + project gate as the list beside it — an authoring read, never a public URL. The
 * key is a bare file name (`isInfoImageKey`), so nothing outside the project's `info-shots/`
 * folder is addressable. The type is the key's extension, which the upload set from the file's own
 * bytes. Cached briefly and privately: the page adds `v` (the image's size from the index), so a
 * key that is deleted and uploaded again under the same name is fetched anew.
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	const user = await requireGameConfigAccess(locals);
	const { clientKey, projectKey } = await requireProjectScope(
		user,
		url.searchParams.get('project'),
	);
	const image = await readInfoShot(clientKey, projectKey, url.searchParams.get('key') ?? '');
	if (!image) throw error(404, 'not found');
	return new Response(image.body.slice().buffer, {
		headers: {
			'content-type': image.contentType,
			'content-length': String(image.body.byteLength),
			'content-disposition': 'inline',
			'x-content-type-options': 'nosniff',
			'cache-control': 'private, max-age=300',
		},
	});
};
