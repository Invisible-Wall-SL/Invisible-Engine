import { createHmac } from 'node:crypto';
import { tokensMatch } from './tokensMatch';

// Imports nothing that reads settings or the database: `projects.ts` imports this, and several
// gates load the real `projects.ts` before they replace `appSettings`.
const BUILD_TOKEN_PREFIX = 'iwb1_';

/**
 * The build token of ONE project: what a desktop build of that project presents as `?k=` in place
 * of the studio-wide deploy token. It is derived from the deploy token and the project key, so it
 * needs no storage, cannot be turned into another project's token or back into the deploy token,
 * and changes for every project when the deploy token is rotated.
 *
 * Not the project's read token (`getOrMintReadToken`): that one is public, it travels in every
 * game URL, and a build also writes (the exports, the symbol defaults).
 */
export function projectBuildToken(projectKey: string, deployToken: string): string {
	const mac = createHmac('sha256', deployToken).update(`build-token:v1:${projectKey}`);
	return BUILD_TOKEN_PREFIX + mac.digest('base64url');
}

/** Whether `presented` is the build token of `projectKey` under the configured deploy token. */
export function isProjectBuildToken(
	presented: string | null,
	projectKey: string,
	deployToken: string | undefined,
): boolean {
	if (!deployToken || !presented || !projectKey) return false;
	return tokensMatch(presented, projectBuildToken(projectKey, deployToken));
}
