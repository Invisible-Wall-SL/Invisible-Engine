import { json } from '@sveltejs/kit';
import { listFxAtlases } from '$lib/server/fxAtlases';
import { gate } from '$lib/server/toolScope';
import type { RequestHandler } from './$types';

/**
 * List the project's atlases the Rigger can build a new rig from — sourced from the
 * Atlas Maker / Sheet Maker MANIFESTS (`<project>/manifests/*.json`), the same way
 * the editor finds them (NOT the `spines/` prefix, which is empty for a fresh
 * project). `rigger`-gated.
 */
export const GET: RequestHandler = async ({ locals, cookies }) => {
	const { clientKey, projectKey } = await gate(locals, cookies, {
		tool: 'rigger',
		forbiddenMessage: 'Your role does not have access to the Invisible Rigger.',
	});
	return json({ atlases: await listFxAtlases(clientKey, projectKey) });
};
