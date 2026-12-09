import { error, json } from '@sveltejs/kit';
import { ENV } from '$lib/server/env';
import { jsonObjectOrNull } from '$lib/server/http';
import { headObject } from '$lib/server/r2';
import { fillCheck } from '$lib/server/rigFrameFill';
import { planCutParts } from '$lib/server/rigFramePlan';
import { JOB_ID } from '$lib/server/rigFromFrame';
import { irigTarget } from '$lib/server/riggerIrigWrite';
import { toolHandoff } from '$lib/server/toolLaunch';
import { gate } from '$lib/server/toolScope';
import type { RequestHandler } from './$types';

/** The canvases are made before the answer (~2 s for a 720² frame); a cold container reads the cut. */
const TIMEOUT_MS = 120_000;

const isRecord = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The open cut's parts as a 🎨 redraw would be made on them now (frame to rig F3,
 * docs/design/frame-to-rig.md §12 F3): body `{ job, etag, modules?, rig? }`, as 🎨 sends it. The
 * parts are placed as the sheet places them (`planCutParts`) and atlas-tool makes their canvases,
 * writing nothing; the answer (`fillCheck`) is each part's CPU fill as the kept cut stands (its
 * touch-ups, its parts from other frames, its module set) and its canvas's print, which the page
 * compares with each redraw's to mark one made on an earlier cut, and the redraw's version, for one
 * made by an earlier redraw. Gated by `rigger`.
 */
export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	const { clientKey, projectKey } = await gate(locals, cookies, {
		tool: 'rigger',
		forbiddenMessage: 'Your role does not have access to the Invisible Rigger.',
	});
	const user = locals.user;
	if (!user) throw error(401, 'Not signed in.');
	const body = await jsonObjectOrNull(request);
	if (!body) throw error(400, 'bad body');
	const job = typeof body.job === 'string' && JOB_ID.test(body.job) ? body.job : '';
	if (!job) throw error(400, 'Bad job id.');
	const rig = isRecord(body.rig)
		? irigTarget(clientKey, projectKey, body.rig.dir, body.rig.stem)
		: null;
	if (rig && !(await headObject(rig.key))) throw error(404, `There is no rig "${rig.stem}".`);
	const { planned } = await planCutParts({
		clientKey,
		projectKey,
		job,
		etag: body.etag,
		modules: body.modules,
		rig,
	});
	const base = ENV.ATLAS_TOOL_URL.replace(/\/$/, '');
	if (!base) throw error(503, 'The Atlas Maker service is not configured (ATLAS_TOOL_URL).');
	const { headers } = await toolHandoff({
		tool: 'atlas',
		user,
		clientKey,
		projectKey,
		via: 'header',
		withPublish: false,
	});
	const { scale, origin, parts, order, merge } = planned;
	let res: Response;
	try {
		res = await fetch(`${base}/rig-from-frame/fill/check`, {
			method: 'POST',
			headers: { ...headers, 'content-type': 'application/json' },
			body: JSON.stringify({
				job,
				scale,
				origin,
				parts,
				order,
				...(merge ? { merge } : {}),
				cutEtag: body.etag,
			}),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
	} catch (e) {
		throw error(502, `Could not reach the Atlas Maker service: ${(e as Error).message}`);
	}
	if (!res.ok) throw error(502, `The Atlas Maker service answered ${res.status}.`);
	const out = (await res.json()) as { error?: string; check?: unknown };
	if (out.error) throw error(422, out.error);
	const check = fillCheck(out.check);
	if (!check) throw error(502, 'The Atlas Maker service answered no check of the cut.');
	return json({ job, etag: body.etag, ...check });
};
