import { error } from '@sveltejs/kit';
import { freeFont } from '$lib/repaintFonts';
import { requireDirectorAccess } from '$lib/server/director/access';
import { answering } from '$lib/server/director/api';
import { readFreeFont } from '$lib/server/director/repaintFonts';
import type { RequestHandler } from './$types';

/** `GET /api/director/repaint/font?id=<font>&file=<n>`: a file of a font on the Repaint tab's list,
 *  to show words in it before it is picked. Nothing is stored. */
export const GET: RequestHandler = ({ locals, url }) =>
	answering(async () => {
		await requireDirectorAccess(locals);
		const font = freeFont(url.searchParams.get('id') ?? '');
		const index = Number(url.searchParams.get('file') ?? 0);
		if (!font?.files[index]) throw error(404, 'No such font.');
		return new Response((await readFreeFont(font, index)) as BodyInit, {
			headers: {
				'content-type': 'font/ttf',
				'cache-control': 'private, max-age=604800, immutable',
			},
		});
	});
