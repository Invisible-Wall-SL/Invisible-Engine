import { error, json } from '@sveltejs/kit';
import { ENV } from '$lib/server/env';
import { jsonObjectOrNull } from '$lib/server/http';
import { headObject } from '$lib/server/r2';
import {
	currentRedraws,
	FILL_ID,
	fillQuality,
	fillRunOn,
	fillSkipped,
	fillUrls,
	RUN_ONS,
	QUALITIES,
	type FillDoc,
} from '$lib/server/rigFrameFill';
import { planCutParts } from '$lib/server/rigFramePlan';
import { JOB_ID, jobRoot } from '$lib/server/rigFromFrame';
import { bundlePrefixOf } from '$lib/server/rigFrameSourceStore';
import { irigTarget } from '$lib/server/riggerIrigWrite';
import { toolHandoff } from '$lib/server/toolLaunch';
import { gate } from '$lib/server/toolScope';
import type { RequestHandler } from './$types';

/** The canvases are made before the answer (~2 s for a 720² frame); a cold container reads the cut. */
const TIMEOUT_MS = 120_000;
const STATUS_TIMEOUT_MS = 30_000;
const MAX_PARTS = 24;

const isRecord = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

const scope = (locals: App.Locals, cookies: Parameters<RequestHandler>[0]['cookies']) =>
	gate(locals, cookies, {
		tool: 'rigger',
		forbiddenMessage: 'Your role does not have access to the Invisible Rigger.',
	});

async function atlasHeaders(
	user: NonNullable<App.Locals['user']>,
	clientKey: string,
	projectKey: string,
): Promise<{ base: string; headers: Record<string, string> }> {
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
	return { base, headers };
}

/**
 * 🎨 Redraw hidden areas (GPU), frame to rig F3 (docs/design/frame-to-rig.md §12 F3): queue the GPU
 * redraw of what a kept cut's parts hide. Body `{ job, etag, modules?, rig?, parts?, seed?, quality?, runOn? }`:
 * the cut and its `cut.json` ETag as the page shows it, the module set (else `rig`'s own), the parts
 * to redraw (default: every part that hides enough), a seed (↻ asks for a new one), the quality
 * (`standard`, the default; `detail`: High detail, a pass per hidden area; `patch`: 🧵 Patch fill,
 * no GPU, patches of each part's own pixels on atlas-tool's CPU) and where the GPU passes run
 * (`runOn`: `serverless`, the default, `rndPod`, `local` or `openai` — `RUN_ONS`). The parts are
 * placed exactly as 🦴 Create rig's sheet places them (`planCutParts`), so the redraw is made on the
 * canvases the sheet packs; atlas-tool makes them, answers the queued job at once and runs the passes
 * where `runOn` says. The answer is the job (`fill`) with its pictures' URLs, or `fill: null` and
 * why (`skipped`) when nothing it names hides enough to redraw.
 * Gated by `rigger`.
 */
export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	const { clientKey, projectKey } = await scope(locals, cookies);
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
	const only = body.parts;
	if (
		only !== undefined &&
		!(
			Array.isArray(only) &&
			only.length > 0 &&
			only.length <= MAX_PARTS &&
			only.every((n) => typeof n === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(n))
		)
	)
		throw error(400, 'parts names the parts to redraw.');
	const seed = body.seed;
	if (seed !== undefined && !(Number.isSafeInteger(seed) && (seed as number) >= 0))
		throw error(400, 'seed is a whole number.');
	const quality = fillQuality(body.quality);
	if (!quality) throw error(400, `quality is ${QUALITIES.join(' or ')}.`);
	const runOn = fillRunOn(body.runOn);
	if (!runOn) throw error(400, `runOn is ${RUN_ONS.join(', ')}.`);
	const { planned } = await planCutParts({
		clientKey,
		projectKey,
		job,
		etag: body.etag,
		modules: body.modules,
		rig,
	});
	const { base, headers } = await atlasHeaders(user, clientKey, projectKey);
	const { scale, origin, parts, order, merge } = planned;
	let res: Response;
	try {
		res = await fetch(`${base}/rig-from-frame/fill`, {
			method: 'POST',
			headers: { ...headers, 'content-type': 'application/json' },
			body: JSON.stringify({
				job,
				scale,
				origin,
				parts,
				order,
				...(merge ? { merge } : {}),
				...(only ? { parts_to_redraw: only } : {}),
				...(seed !== undefined ? { seed } : {}),
				quality,
				runOn,
				cutEtag: body.etag,
			}),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
	} catch (e) {
		throw error(502, `Could not reach the Atlas Maker service: ${(e as Error).message}`);
	}
	if (!res.ok) throw error(502, `The Atlas Maker service answered ${res.status}.`);
	const out = (await res.json()) as { error?: string; fill?: FillDoc | null; skipped?: unknown };
	if (out.error) throw error(422, out.error);
	if (out.fill === null) return json({ fill: null, skipped: fillSkipped(out.skipped) });
	if (!out.fill || out.fill.job !== job || !FILL_ID.test(out.fill.fill))
		throw error(502, 'The Atlas Maker service answered no redraw.');
	return json({ fill: fillUrls(jobRoot(clientKey, projectKey, job), out.fill) });
};

/**
 * A kept cut's GPU redraws, newest first: `?job=` (`&fill=` that one alone), each with its pictures'
 * URLs. atlas-tool takes on a redraw its container left behind when it is read, so reading the list is
 * what resumes one. `&dir=&stem=` adds the open rig's `current`: the redraw each of its parts is drawn
 * with now, read off the stamp of the sheet its bundle is drawn from. Gated by `rigger`.
 */
export const GET: RequestHandler = async ({ url, locals, cookies }) => {
	const { clientKey, projectKey } = await scope(locals, cookies);
	const user = locals.user;
	if (!user) throw error(401, 'Not signed in.');
	const job = url.searchParams.get('job') ?? '';
	if (!JOB_ID.test(job)) throw error(400, 'Bad job id.');
	const fill = url.searchParams.get('fill');
	if (fill !== null && !FILL_ID.test(fill)) throw error(400, 'Bad redraw id.');
	const stem = url.searchParams.get('stem');
	const rig = stem
		? irigTarget(clientKey, projectKey, url.searchParams.get('dir') ?? '', stem)
		: null;
	const { base, headers } = await atlasHeaders(user, clientKey, projectKey);
	const q = new URLSearchParams({ job, ...(fill ? { fill } : {}) });
	let res: Response;
	try {
		res = await fetch(`${base}/rig-from-frame/fill?${q}`, {
			headers,
			signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
		});
	} catch (e) {
		throw error(502, `Could not reach the Atlas Maker service: ${(e as Error).message}`);
	}
	if (!res.ok) throw error(502, `The Atlas Maker service answered ${res.status}.`);
	const out = (await res.json()) as { error?: string; fill?: FillDoc | null; fills?: FillDoc[] };
	if (out.error) throw error(422, out.error);
	const root = jobRoot(clientKey, projectKey, job);
	const docs = (fill ? (out.fill ? [out.fill] : []) : (out.fills ?? [])).filter(
		(d) => d.job === job && FILL_ID.test(d.fill),
	);
	const current = rig ? await currentRedraws(bundlePrefixOf(rig)) : {};
	// A redraw the rig is drawn with stays listed however many came after it, so ✂ Edit cut keeps it.
	if (!fill)
		for (const id of new Set(Object.values(current)))
			if (!docs.some((d) => d.fill === id)) {
				const one = await atlasFill(base, headers, job, id);
				if (one) docs.push(one);
			}
	return json({ fills: docs.map((d) => fillUrls(root, d)), current });
};

/** One redraw of the cut as atlas-tool keeps it, or null when it is gone or unreadable. */
async function atlasFill(
	base: string,
	headers: Record<string, string>,
	job: string,
	fill: string,
): Promise<FillDoc | null> {
	try {
		const res = await fetch(`${base}/rig-from-frame/fill?${new URLSearchParams({ job, fill })}`, {
			headers,
			signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
		});
		if (!res.ok) return null;
		const got = ((await res.json()) as { fill?: FillDoc | null }).fill;
		return got && got.job === job && got.fill === fill ? got : null;
	} catch {
		return null;
	}
}
