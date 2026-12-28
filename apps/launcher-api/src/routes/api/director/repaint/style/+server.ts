import { error, json } from '@sveltejs/kit';
import { requireDirectorAccess } from '$lib/server/director/access';
import { NO_STORE, answering } from '$lib/server/director/api';
import { isUploadId } from '$lib/server/director/mockups';
import { addRepaintStyle, currentRepaint, readRepaintStyle } from '$lib/server/director/repaint';
import { RunError } from '$lib/server/director/runs';
import { requireProjectScope } from '$lib/server/toolScope';
import type { RequestHandler } from './$types';

/**
 * A repaint's style pictures (ADR-0016 §7), kept on the game's repaint copy:
 *
 *   POST /api/director/repaint/style?project=<game>   (multipart) file=<png|jpg> owned=1
 *   GET  /api/director/repaint/style?project=<game>&id=<style id>
 *
 * `owned=1` is the person's word that the picture is ours or the client's; without it the upload is
 * refused before anything is stored.
 */

async function copyScope(locals: App.Locals, url: URL) {
	const user = await requireDirectorAccess(locals);
	const project = url.searchParams.get('project')?.trim();
	if (!project) throw error(400, 'Name the project.');
	const { projectKey } = await requireProjectScope(user, project);
	const repaint = await currentRepaint(projectKey);
	if (!repaint?.ready) throw new RunError(409, 'no_copy', 'This game has no repaint copy yet.');
	return { user, ...(await requireProjectScope(user, repaint.copyKey)) };
}

export const POST: RequestHandler = ({ url, locals, request }) =>
	answering(async () => {
		const { user, clientKey, projectKey } = await copyScope(locals, url);
		let form: FormData;
		try {
			form = await request.formData();
		} catch {
			throw error(400, 'Expected a multipart form.');
		}
		const file = form.get('file');
		if (!(file instanceof File)) throw error(400, 'Send one picture.');
		return json(
			await addRepaintStyle({
				client: clientKey,
				project: projectKey,
				bytes: new Uint8Array(await file.arrayBuffer()),
				owned: form.get('owned') === '1',
				by: { uid: user.id, name: user.name ?? user.email },
			}),
			{ headers: NO_STORE },
		);
	});

export const GET: RequestHandler = ({ url, locals }) =>
	answering(async () => {
		const { clientKey, projectKey } = await copyScope(locals, url);
		const id = url.searchParams.get('id') ?? '';
		const found = isUploadId(id) ? await readRepaintStyle(clientKey, projectKey, id) : null;
		if (!found) throw error(404, 'No such picture.');
		return new Response(found.bytes as BodyInit, {
			headers: {
				'content-type': found.mediaType,
				'cache-control': 'private, max-age=86400',
			},
		});
	});
