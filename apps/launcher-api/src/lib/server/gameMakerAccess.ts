import { GAME_PUBLISH_CAPABILITY } from '$lib/roles';
import { userGrants } from './http';

type User = NonNullable<App.Locals['user']>;

/**
 * Whether `user` may use Game Maker's publish actions (Publish, Re-publish all, Make live, Partner,
 * Share link): the `gameMaker` tool and the `gamePublish` capability, both. The capability alone
 * left the actions callable by a user whose Game Maker had been revoked. The desktop publish chain
 * (`/api/launcher/*`, `requireLauncherPublisher`) is not a Game Maker action and needs no tool.
 */
export async function canPublishFromGameMaker(user: Pick<User, 'id' | 'role'>): Promise<boolean> {
	const grants = await userGrants(user);
	return grants.hasTool('gameMaker') && grants.hasCapability(GAME_PUBLISH_CAPABILITY);
}
