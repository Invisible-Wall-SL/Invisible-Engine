import { error, json } from '@sveltejs/kit';
import { requireTool } from '$lib/server/http';
import { readInfoShotCapture } from '$lib/server/infoShotJobs';
import { requireProjectScope } from '$lib/server/toolScope';
import type { RequestHandler } from './$types';

/**
 * The capture of a game's feature pictures, as Game Maker follows it after a publish
 * (`docs/design/game-info-pages.md` §8.3):
 *
 *   GET /api/game-maker/feature-pictures?project=<key>   → InfoShotCaptureStatus
 *
 * The read `/config` makes of the same job (`/api/game-config/info-shots/capture`), gated on Game
 * Maker instead: a publisher need not hold Invisible Game Config. While the job is playing it
 * also asks the capture service about it, at most every 30 seconds, so a capture whose callback
 * never came still lands while this page is open. It starts nothing: Publish does.
 */

const NO_STORE = { 'cache-control': 'no-store' };

export const GET: RequestHandler = async ({ url, locals }) => {
	const user = await requireTool(locals, 'gameMaker', 'Invisible Game Maker');
	const scope = await requireProjectScope(user, url.searchParams.get('project'));
	try {
		return json(await readInfoShotCapture(scope), { headers: NO_STORE });
	} catch {
		throw error(502, 'Failed to read the capture status.');
	}
};
