import { error } from '@sveltejs/kit';
import { getDeployToken } from './appSettings';
import { isProjectBuildToken } from './buildToken';
import { tokensMatch } from './tokensMatch';

/** How a presented `?k=` stands against the configured deploy token. */
export type DeployTokenVerdict = 'unset' | 'mismatch' | 'ok';

/**
 * `unset` when no deploy token is configured (the endpoint then refuses everyone rather than
 * opening up), otherwise a constant-time compare: an absent `?k=` is a mismatch.
 */
export function deployTokenVerdict(
	presented: string | null,
	configured: string | undefined,
): DeployTokenVerdict {
	if (!configured) return 'unset';
	return presented !== null && tokensMatch(presented, configured) ? 'ok' : 'mismatch';
}

/** Which token got a build request through: the studio-wide one, or the project's own. */
export type BuildTokenScope = 'studio' | 'project';

/**
 * The `?k=` gate for a build endpoint that works on ONE project: the deploy token, which spans
 * every project, or that project's own build token. Answers which one it was, for a route that
 * takes more than the project key from its caller. 503 `notConfigured` when no deploy token is
 * configured, 401 when `?k=` is absent, wrong, or another project's build token.
 */
export async function requireBuildToken(
	url: URL,
	projectKey: string,
	notConfigured: string,
): Promise<BuildTokenScope> {
	const presented = url.searchParams.get('k');
	const configured = await getDeployToken();
	const verdict = deployTokenVerdict(presented, configured);
	if (verdict === 'unset') throw error(503, notConfigured);
	if (verdict === 'ok') return 'studio';
	if (isProjectBuildToken(presented, projectKey, configured)) return 'project';
	throw error(401, 'Invalid or missing token.');
}
