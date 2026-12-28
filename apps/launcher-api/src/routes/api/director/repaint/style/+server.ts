import { error, json } from '@sveltejs/kit';
import { NO_STORE, answering } from '$lib/server/director/api';
import { isUploadId } from '$lib/server/director/mockups';
import { addRepaintStyle, readRepaintStyle } from '$lib/server/director/repaint';
import { addOurStyle, removeStyle } from '$lib/server/director/repaintPaint';
import { repaintScope } from '$lib/server/director/repaintScope';
import type { RequestHandler } from './$types';

/**
 * A repaint's style pictures (ADR-0016 §7), kept on the game's repaint copy:
 *
 *   POST /api/director/repaint/style?project=<game>   (multipart) file=<png|jpg> owned=1 [ours=1]
 *   GET  /api/director/repaint/style?project=<game>&id=<style id>
 *   DELETE  the same: gone from the repaint, and what used it follows the main style again
 *
 * `owned=1` is the person's word that the picture is ours or the client's; without it the upload is
 * refused before anything is stored. `ours=1` says more: it is ours and not a client's, so it may go
 * to GPT Image with the rest of a game that is ours.
 */

export const POST: RequestHandler = (event) =>
	answering(async () => {
		const scope = await repaintScope(event);
		const { user, copy } = scope;
		let form: FormData;
		try {
			form = await event.request.formData();
		} catch {
			throw error(400, 'Expected a multipart form.');
		}
		const file = form.get('file');
		if (!(file instanceof File)) throw error(400, 'Send one picture.');
		const added = await addRepaintStyle({
			client: copy.clientKey,
			project: copy.projectKey,
			bytes: new Uint8Array(await file.arrayBuffer()),
			owned: form.get('owned') === '1',
			by: { uid: user.id, name: user.name ?? user.email },
		});
		const paint = form.get('ours') === '1' ? await addOurStyle(scope, added.id) : undefined;
		return json({ ...added, paint }, { headers: NO_STORE });
	});

export const DELETE: RequestHandler = (event) =>
	answering(async () => {
		const scope = await repaintScope(event);
		const id = event.url.searchParams.get('id') ?? '';
		if (!isUploadId(id)) throw error(404, 'No such picture.');
		return json(await removeStyle(scope, id), { headers: NO_STORE });
	});

export const GET: RequestHandler = (event) =>
	answering(async () => {
		const { copy } = await repaintScope(event);
		const id = event.url.searchParams.get('id') ?? '';
		const found = isUploadId(id)
			? await readRepaintStyle(copy.clientKey, copy.projectKey, id)
			: null;
		if (!found) throw error(404, 'No such picture.');
		return new Response(found.bytes as BodyInit, {
			headers: {
				'content-type': found.mediaType,
				'cache-control': 'private, max-age=86400',
			},
		});
	});
