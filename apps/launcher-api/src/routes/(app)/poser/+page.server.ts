import { error, redirect } from '@sveltejs/kit';
import { roleHasTool } from '$lib/roles';
import { SESSION_COOKIE } from '$lib/server/auth';
import { listPosePictureIds, loadPoseLibraryWithEtag } from '$lib/server/poseStorage';
import { getRoleOverrides } from '$lib/server/roleToolAccess';
import { resolveToolScope } from '$lib/server/toolScope';
import { getToolOverrides } from '$lib/server/userToolAccess';
import type { PageServerLoad } from './$types';

/**
 * Invisible Poser (`/poser`, `docs/design/invisible-poser.md`): pose a 3D dummy and save the
 * picture an image model redraws a character in. The loader gates on the tool and reads the
 * project's saved poses.
 */
export const load: PageServerLoad = async ({ locals, cookies, parent, url }) => {
	if (!locals.user) throw redirect(303, '/login');
	const { tools } = await parent();
	const roleOverrides = await getRoleOverrides(locals.user.role);
	const userOverrides = await getToolOverrides(locals.user.id);
	if (!roleHasTool(locals.user.role, 'poser', roleOverrides, userOverrides)) {
		throw error(403, 'Your role does not have access to Invisible Poser.');
	}
	const { clientKey, projectKey } = await resolveToolScope({
		url,
		sessionToken: cookies.get(SESSION_COOKIE),
		user: locals.user,
	});
	const [{ doc, etag }, pictures] = await Promise.all([
		loadPoseLibraryWithEtag(clientKey, projectKey),
		listPosePictureIds(clientKey, projectKey).catch((): string[] => []),
	]);
	return { clientKey, projectKey, tools, doc, etag, pictures };
};
