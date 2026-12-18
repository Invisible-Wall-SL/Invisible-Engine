import { json } from '@sveltejs/kit';
import { listAllComponents } from '$lib/server/componentStorage';
import { requireEditorAccess } from '$lib/server/editorAccess';
import { r2Slug } from '$lib/server/projectPaths';
import { accessibleProjects } from '$lib/server/projects';
import type { RequestHandler } from './$types';

/**
 * Every authored component of the projects the caller can access + the shared library, each
 * tagged with its project key. Powers the Storybook "Authored Components" gallery (served
 * same-origin from the launcher, so the session cookie carries the auth). The `editor` tool is
 * not a project grant: the reach is `accessibleProjects`, which is every project for an admin.
 */
export const GET: RequestHandler = async ({ locals }) => {
	const user = await requireEditorAccess(locals);
	const projects = await accessibleProjects(user.id, user.role);
	return json(await listAllComponents(new Set(projects.map((p) => r2Slug(p.key)))));
};
