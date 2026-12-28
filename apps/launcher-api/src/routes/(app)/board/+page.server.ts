import { error, redirect } from '@sveltejs/kit';
import { roleHasTool } from '$lib/roles';
import { SESSION_COOKIE } from '$lib/server/auth';
import { loadBoardWithEtag } from '$lib/server/boardStorage';
import { getRoleOverrides } from '$lib/server/roleToolAccess';
import { resolveToolScope } from '$lib/server/toolScope';
import { getToolOverrides } from '$lib/server/userToolAccess';
import type { PageServerLoad } from './$types';

/**
 * Invisible Concept Board (`/board`, `docs/design/invisible-concept-board.md`): the project's
 * pictures, concepts and designs on one shared canvas. The loader gates on the tool and reads the
 * project's board.
 */
export const load: PageServerLoad = async ({ locals, cookies, parent, url }) => {
	if (!locals.user) throw redirect(303, '/login');
	const { tools } = await parent();
	const roleOverrides = await getRoleOverrides(locals.user.role);
	const userOverrides = await getToolOverrides(locals.user.id);
	if (!roleHasTool(locals.user.role, 'board', roleOverrides, userOverrides)) {
		throw error(403, 'Your role does not have access to Invisible Concept Board.');
	}
	const { clientKey, projectKey } = await resolveToolScope({
		url,
		sessionToken: cookies.get(SESSION_COOKIE),
		user: locals.user,
	});
	const { doc, etag } = await loadBoardWithEtag(clientKey, projectKey);
	const author = locals.user.name?.trim() || locals.user.email.split('@')[0];
	return { clientKey, projectKey, tools, doc, etag, author };
};
