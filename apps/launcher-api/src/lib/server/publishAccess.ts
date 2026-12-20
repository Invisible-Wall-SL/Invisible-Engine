import { json } from '@sveltejs/kit';
import { gameKeyDenial, projectSetupDenial } from '$lib/accessRules';
import { isOwnerRole } from '$lib/launcherGates';
import type { SessionUser } from './auth';
import { clientExists, clientGrantsOf } from './clients';
import { getGame } from './games';
import { canAccessProject, projectClientKey, projectExists } from './projects';

/**
 * The project half of a desktop publish's gate. `requireLauncherPublisher` answers "may this
 * caller publish at all"; these answer "may they publish THIS", and a publish route needs both.
 * Each returns the 403 to send back unchanged, or `null`.
 */

const NO_STORE = { 'cache-control': 'no-store' };

function forbidden(error: string): Response {
	return json({ error }, { status: 403, headers: NO_STORE });
}

/** `POST /api/launcher/projects`: see `projectSetupDenial`. */
export async function refuseProjectSetup(
	user: SessionUser,
	key: string,
	clientKey: string | null,
): Promise<Response | null> {
	if (isOwnerRole(user.role)) return null;
	const exists = await projectExists(key);
	const denial = projectSetupDenial(user.role, {
		projectExists: exists,
		canAccessProject: exists && (await canAccessProject(user.id, user.role, key)),
		currentClientKey: exists ? await projectClientKey(key) : null,
		clientKey,
		clientExists: clientKey !== null && (await clientExists(clientKey)),
		grantedClients: await clientGrantsOf(user.id),
	});
	return denial ? forbidden(denial) : null;
}

/**
 * Every desktop publish step that reads or writes a game by its key: see `gameKeyDenial`. Pass
 * the card when the route has already read it.
 */
export async function refuseGameKey(
	user: SessionUser,
	key: string,
	card?: { projectKey: string | null },
): Promise<Response | null> {
	if (isOwnerRole(user.role)) return null;
	const current = card ?? (await getGame(key));
	const projectKey = current?.projectKey ?? null;
	const denial = gameKeyDenial(
		user.role,
		key,
		current,
		projectKey !== null && (await canAccessProject(user.id, user.role, projectKey)),
	);
	return denial ? forbidden(denial) : null;
}
