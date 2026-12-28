import { error } from '@sveltejs/kit';
import { answering } from '$lib/server/director/api';
import { readTry } from '$lib/server/director/repaintPaint';
import { repaintScope } from '$lib/server/director/repaintScope';
import type { RequestHandler } from './$types';

/** `GET /api/director/repaint/try?project=<game>&id=<try>`: one painted piece, cut out. */
export const GET: RequestHandler = (event) =>
	answering(async () => {
		const { copy } = await repaintScope(event);
		const png = await readTry(copy, event.url.searchParams.get('id') ?? '');
		if (!png) throw error(404, 'No such picture.');
		return new Response(png as BodyInit, {
			headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=86400' },
		});
	});
