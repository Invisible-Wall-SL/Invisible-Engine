import { error, json } from '@sveltejs/kit';
import { isPoseId, POSE_LIBRARY_MAX } from 'engine-3d/poser-pure';
import { objectOrNull, readJson, requireTool } from '$lib/server/http';
import { listPosePictureIds, POSE_PICTURE_FOLDER, posePictureKey } from '$lib/server/poseStorage';
import { deleteObjects, presignPut } from '$lib/server/r2';
import { requireProjectScope } from '$lib/server/toolScope';
import type { RequestHandler } from './$types';

/** How long the browser has to PUT one picture straight to R2. */
const PUT_TTL_SECONDS = 300;

const gate = (locals: App.Locals) => requireTool(locals, 'poser', 'Invisible Poser');

function ids(v: unknown, label: string): string[] {
	if (v === undefined) return [];
	if (!Array.isArray(v) || v.length > POSE_LIBRARY_MAX || !v.every(isPoseId)) {
		throw error(400, `${label} must be a list of pose ids.`);
	}
	return [...new Set(v as string[])];
}

/** The ids of the poses whose picture is in the project. */
export const GET: RequestHandler = async ({ url, locals }) => {
	const user = await gate(locals);
	const { clientKey, projectKey } = await requireProjectScope(
		user,
		url.searchParams.get('project'),
	);
	return json({ ids: await listPosePictureIds(clientKey, projectKey) });
};

/**
 * Publish pose pictures where the Atlas Maker reads them (`docs/design/invisible-poser.md` §4).
 * Body: `{ put?: id[], remove?: id[] }`. Each `put` id gets a presigned PUT for its PNG, which the
 * page uploads straight to R2 (a 1024 picture is past adapter-node's body limit, the reason the
 * Flipbook source image goes the same way); each `remove` id's picture is deleted. The key is
 * built here from the session's project and a validated id, never from a path the page sent.
 */
export const POST: RequestHandler = async ({ request, url, locals }) => {
	const user = await gate(locals);
	const { clientKey, projectKey } = await requireProjectScope(
		user,
		url.searchParams.get('project'),
	);
	const body = objectOrNull(await readJson(request, 'Invalid JSON body.'));
	const put = ids(body?.put, 'put');
	const remove = ids(body?.remove, 'remove').filter((id) => !put.includes(id));
	try {
		await deleteObjects(remove.map((id) => posePictureKey(clientKey, projectKey, id)));
		const uploads = await Promise.all(
			put.map(async (id) => ({
				id,
				url: await presignPut(
					posePictureKey(clientKey, projectKey, id),
					'image/png',
					PUT_TTL_SECONDS,
				),
				ref: `${POSE_PICTURE_FOLDER}/${id}.png`,
			})),
		);
		return json({ uploads, removed: remove });
	} catch {
		throw error(502, 'Failed to prepare the pose pictures.');
	}
};
