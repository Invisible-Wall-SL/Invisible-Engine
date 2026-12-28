import { error } from '@sveltejs/kit';
import { parseBoardFile } from '$lib/board/boardDoc';
import { boardImageKey, boardThumbKey } from '$lib/server/boardStorage';
import { requireTool } from '$lib/server/http';
import { getObjectStream } from '$lib/server/r2';
import { requireProjectScope } from '$lib/server/toolScope';
import { userContentHeaders } from '$lib/server/userContent';
import type { RequestHandler } from './$types';

/**
 * One board picture: its preview by default, the original with `?full=1`, as a download with
 * `?download=1`.
 *
 * A picture's id is made once and its bytes never change, so the answer is cached for good in the
 * caller's own browser (`private`): a board of a hundred pictures costs a hundred requests once,
 * not on every visit. The gate and the project check still run on every request that reaches us.
 */
export const GET: RequestHandler = async ({ params, url, locals }) => {
	const user = await requireTool(locals, 'board', 'Invisible Concept Board');
	const { clientKey, projectKey } = await requireProjectScope(
		user,
		url.searchParams.get('project'),
	);
	const file = parseBoardFile(params.file);
	if (!file) throw error(404, 'not found');
	const download = url.searchParams.get('download') === '1';
	const full = download || url.searchParams.get('full') === '1';
	const original = boardImageKey(clientKey, projectKey, file.id, file.ext);
	// A picture whose preview failed to upload still shows: the original stands in for it.
	const obj =
		(full ? null : await getObjectStream(boardThumbKey(clientKey, projectKey, file.id))) ??
		(await getObjectStream(original));
	if (!obj) throw error(404, 'not found');
	const headers: Record<string, string> = {
		...userContentHeaders(full ? original : 'preview.webp', { download }),
		'cache-control': 'private, max-age=31536000, immutable',
	};
	if (obj.contentLength !== null) headers['content-length'] = String(obj.contentLength);
	return new Response(obj.body, { headers });
};
