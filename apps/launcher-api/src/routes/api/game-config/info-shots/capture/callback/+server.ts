import { json } from '@sveltejs/kit';
import { DRAFT_TOKEN_SCOPE, verifyCallbackToken } from '$lib/server/director/atlasCallback';
import { DRAFT_JOB_REF } from '$lib/server/director/drafts';
import { SIGNATURE_HEADER, verifyDraftRequest } from '$lib/server/director/draftSigning';
import { ENV } from '$lib/server/env';
import { completeInfoShotCapture, infoShotCallbackUrl } from '$lib/server/infoShotJobs';
import type { RequestHandler } from './$types';

const NO_STORE = { 'cache-control': 'no-store' };
const MAX_BODY_BYTES = 256 * 1024;

const answer = (status: number, body: object) => json(body, { status, headers: NO_STORE });

/**
 * The draft player's completion callback for a capture of feature pictures
 * (`docs/design/game-info-pages.md` §8.2; `services/draft-player/src/server.mjs` `postCallback`),
 * verified as Director's play callback is (`/api/director/drafts/callback`):
 *
 *   POST /api/game-config/info-shots/capture/callback?job=<jobRef>
 *     Authorization: Bearer v1.<exp>.<mac>   minted with the play for exactly this URL
 *     X-Draft-Signature: t=<unix>,v1=<mac>   over "<t>\nPOST <path+query>\n<raw body>"
 *     { jobRef, status: 'finished' | 'failed', report?, error? }
 *
 * Both are checked against `DRAFT_PLAYER_SECRET`; a forged, mismatched or expired one is a 400. No
 * session is read. Delivery is at-least-once: the job is settled once, a redelivery or a play that
 * outlived its job answers 200 `{ recorded: false }`, and an unknown job is a 404 — none of them
 * writes anything. A job that cannot be settled this instant (its hand-over is not recorded yet,
 * or another settle holds it) is a 503, which the player sends again.
 */
export const POST: RequestHandler = async ({ request, url }) => {
	const secret = ENV.DRAFT_PLAYER_SECRET;
	if (!secret)
		return answer(503, { error: 'disabled', message: 'DRAFT_PLAYER_SECRET is not set.' });

	const jobRef = url.searchParams.get('job') ?? '';
	if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
		return answer(413, { error: 'too_large' });
	}
	const body = await request.text();
	if (Buffer.byteLength(body) > MAX_BODY_BYTES) return answer(413, { error: 'too_large' });
	const bearer = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
	const signed =
		new RegExp(DRAFT_JOB_REF).test(jobRef) &&
		verifyCallbackToken(
			secret,
			infoShotCallbackUrl(jobRef),
			bearer,
			Date.now(),
			DRAFT_TOKEN_SCOPE,
		) &&
		verifyDraftRequest(
			secret,
			'POST',
			url.pathname + url.search,
			body,
			request.headers.get(SIGNATURE_HEADER),
		);
	if (!signed)
		return answer(400, {
			error: 'bad_signature',
			message: 'The callback is not signed for this URL, or has expired.',
		});

	let msg: { jobRef?: unknown; status?: unknown; report?: unknown; error?: unknown };
	try {
		msg = JSON.parse(body) as typeof msg;
	} catch {
		return answer(400, { error: 'bad_request', message: 'The body is not JSON.' });
	}
	if (msg.jobRef !== jobRef || (msg.status !== 'finished' && msg.status !== 'failed')) {
		return answer(400, {
			error: 'bad_request',
			message: "Expected { jobRef, status: 'finished' | 'failed' } for the job the URL names.",
		});
	}

	const done = await completeInfoShotCapture(jobRef, {
		status: msg.status,
		report: msg.report,
		error: msg.error,
	});
	if (done.recorded) return answer(200, { recorded: true });
	// The player treats any 4xx as final and does not resend it; a 5xx it sends again.
	if (done.reason === 'unknown_job') return answer(404, { error: 'unknown_job' });
	if (done.reason === 'finished') return answer(200, { recorded: false });
	return answer(503, { error: done.reason, message: 'The job cannot be settled yet.' });
};
