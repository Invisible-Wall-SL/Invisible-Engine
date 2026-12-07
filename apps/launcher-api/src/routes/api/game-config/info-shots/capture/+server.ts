import { error, json } from '@sveltejs/kit';
import { requireGameConfigAccess } from '$lib/server/gameConfigAccess';
import {
	infoShotCaptureStatus,
	infoShotJobView,
	requestInfoShotCapture,
	resumeInfoShotCapture,
} from '$lib/server/infoShotJobs';
import { InfoShotPlayRefusal } from '$lib/server/infoShotPlay';
import { requireProjectScope } from '$lib/server/toolScope';
import type { RequestHandler } from './$types';

/**
 * CAPTURE FEATURE PICTURES (`/config` → Game info; `docs/design/game-info-pages.md` §8.2):
 *
 *   POST /api/game-config/info-shots/capture?project=<key>   start a capture of the SAVED config
 *   GET  /api/game-config/info-shots/capture?project=<key>   the latest job, and what the button shows
 *
 * Session-gated on the `/config` entitlement, then on the project the request names, as the
 * sibling image routes are. The start answers at once — 202 with the new job, or 200 with the one
 * already running — and the play is settled later by the player's callback
 * (`./callback/+server.ts`). The read answers `InfoShotCaptureStatus`; while a job is playing it
 * also asks the player about it, at most every 30 seconds, so a callback that never came still
 * lands. Refusals are `{ error, message }`.
 */

const NO_STORE = { 'cache-control': 'no-store' };

export const GET: RequestHandler = async ({ url, locals }) => {
	const user = await requireGameConfigAccess(locals);
	const scope = await requireProjectScope(user, url.searchParams.get('project'));
	try {
		const status = await infoShotCaptureStatus(scope);
		if (status.job?.state !== 'playing') return json(status, { headers: NO_STORE });
		const job = await resumeInfoShotCapture(scope).catch((e) => {
			console.error(`info-shot job ${status.job?.jobRef}: not resumed:`, e);
			return null;
		});
		const settled = job !== null && job.state !== 'playing';
		return json(settled ? await infoShotCaptureStatus(scope) : status, { headers: NO_STORE });
	} catch {
		throw error(502, 'Failed to read the capture status.');
	}
};

export const POST: RequestHandler = async ({ url, locals }) => {
	const user = await requireGameConfigAccess(locals);
	const scope = await requireProjectScope(user, url.searchParams.get('project'));
	try {
		const { started, job } = await requestInfoShotCapture(scope, {
			source: { kind: 'project' },
			reason: 'manual',
			userId: user.id,
		});
		return json(
			{ started, job: infoShotJobView(job) },
			{ status: started ? 202 : 200, headers: NO_STORE },
		);
	} catch (e) {
		if (!(e instanceof InfoShotPlayRefusal)) throw e;
		return json({ error: e.code, message: e.message }, { status: e.status, headers: NO_STORE });
	}
};
