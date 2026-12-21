import { error } from '@sveltejs/kit';
import { COMPONENT_PUBLISH_CAPABILITY } from '$lib/roles';
import { userGrants } from './http';

/**
 * Who may WRITE or DELETE in a studio-shared library: the Scene Editor's templates and custom
 * kinds, the Rigger's rig, animation and rig-template libraries, the Flow function library. Each
 * is one set of objects under `_shared/` that every project reads, so the tool grant that lets a
 * user read it is not enough to change it: a write also needs the `componentPublish` capability
 * (on for admin, grantable per role in /admin → Roles), as shared components, fonts, shaders and
 * timelines already do. Reads and lists stay under the tool gate alone.
 */
type User = NonNullable<App.Locals['user']>;

const holds = async (user: Pick<User, 'id' | 'role'>): Promise<boolean> =>
	(await userGrants(user)).hasCapability(COMPONENT_PUBLISH_CAPABILITY);

/**
 * 403 unless `user` may change `what` (e.g. `the shared rig library`). Call it after the route's
 * tool gate, before reading the body.
 */
export async function requireSharedLibraryWrite(
	user: Pick<User, 'id' | 'role'>,
	what: string,
): Promise<void> {
	if (!(await holds(user))) throw error(403, `Your role cannot change ${what} — ask an admin.`);
}

/** The same answer for a page load, so the page offers no control that would 403. */
export async function canWriteSharedLibraries(locals: App.Locals): Promise<boolean> {
	return locals.user ? holds(locals.user) : false;
}
