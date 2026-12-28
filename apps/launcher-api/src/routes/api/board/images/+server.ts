import { error, json } from '@sveltejs/kit';
import {
	BOARD_IMAGE_BYTES_MAX,
	BOARD_IMAGE_TYPES,
	isBoardId,
	type BoardImageExt,
} from '$lib/board/boardDoc';
import { boardImageKey, boardThumbKey } from '$lib/server/boardStorage';
import { objectOrNull, readJson, requireTool } from '$lib/server/http';
import { presignPut } from '$lib/server/r2';
import { requireProjectScope } from '$lib/server/toolScope';
import type { RequestHandler } from './$types';

/** How long the browser has to PUT one picture straight to R2. */
const PUT_TTL_SECONDS = 600;
/** Pictures one request may ask upload URLs for. */
const BATCH_MAX = 40;

const gate = (locals: App.Locals) => requireTool(locals, 'board', 'Invisible Concept Board');

/**
 * Upload URLs for new pictures. Body: `{ files: [{ id, ext, size }] }`. Each file gets a presigned
 * PUT for its original and one for its WebP preview, which the page uploads straight to R2 (a
 * picture is past adapter-node's body limit, the reason Invisible Poser's pictures go the same
 * way). The keys are built here from the session's project, a validated id and a known extension,
 * never from a path the page sent.
 */
export const POST: RequestHandler = async ({ request, url, locals }) => {
	const user = await gate(locals);
	const { clientKey, projectKey } = await requireProjectScope(
		user,
		url.searchParams.get('project'),
	);
	const body = objectOrNull(await readJson(request, 'Invalid JSON body.'));
	const files = body?.files;
	if (!Array.isArray(files) || !files.length || files.length > BATCH_MAX) {
		throw error(400, `files must list 1 to ${BATCH_MAX} pictures.`);
	}
	const wanted = files.map((raw) => {
		const f = objectOrNull(raw);
		const ext = f?.ext as BoardImageExt;
		if (!f || !isBoardId(f.id) || !Object.hasOwn(BOARD_IMAGE_TYPES, ext)) {
			throw error(400, 'Each picture needs an id and a type of png, jpg, webp or gif.');
		}
		if (typeof f.size !== 'number' || !(f.size > 0) || f.size > BOARD_IMAGE_BYTES_MAX) {
			throw error(
				413,
				`A picture can be at most ${Math.round(BOARD_IMAGE_BYTES_MAX / 1024 / 1024)} MB.`,
			);
		}
		return { id: f.id, ext };
	});
	if (new Set(wanted.map((w) => w.id)).size !== wanted.length) {
		throw error(400, 'Two pictures share an id.');
	}
	try {
		const uploads = await Promise.all(
			wanted.map(async ({ id, ext }) => ({
				id,
				file: `${id}.${ext}`,
				contentType: BOARD_IMAGE_TYPES[ext],
				url: await presignPut(
					boardImageKey(clientKey, projectKey, id, ext),
					BOARD_IMAGE_TYPES[ext],
					PUT_TTL_SECONDS,
				),
				thumbUrl: await presignPut(
					boardThumbKey(clientKey, projectKey, id),
					'image/webp',
					PUT_TTL_SECONDS,
				),
			})),
		);
		return json({ uploads });
	} catch {
		throw error(502, 'Failed to prepare the picture uploads.');
	}
};
