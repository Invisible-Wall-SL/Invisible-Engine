import { error, json } from '@sveltejs/kit';
import { clipFrameRefs } from 'engine-flipbook';
import { ENV } from '$lib/server/env';
import { loadFlipbookDoc } from '$lib/server/flipbookStorage';
import { jsonObjectOrNull } from '$lib/server/http';
import { getObjectTextWithEtag, headObject, listAllObjects, putObjectText } from '$lib/server/r2';
import {
	JOB_ID,
	SHEET_PICTURE_FILE,
	bareEtag,
	characterSheetClip,
	characterSheetCutStale,
	characterSheetJob,
	characterSheetOf,
	characterSheetsRoot,
	clipFrameKeys,
	cutFrameOf,
	cutBackgroundOf,
	cutMatteOf,
	cutTemplateSlots,
	cutUrls,
	jobRoot,
	newJobId,
	resolveCharacterSheet,
	resolveClipFrame,
	type CutFrame,
	type Resolved,
	type StoredCut,
} from '$lib/server/rigFromFrame';
import { toolHandoff } from '$lib/server/toolLaunch';
import { gate } from '$lib/server/toolScope';
import type { RequestHandler } from './$types';

/**
 * A fresh container first fetches the models from R2 (~175 MB) and loads them (~2.5 s); a cut is
 * ~5–8 s on one or two CPU threads, a re-cut of the same frame (a joint dragged) ~2–3 s.
 */
const TIMEOUT_MS = 240_000;
const MAX_TRACK_BYTES = 1_000_000;

/**
 * Cut a Flipbook frame into a rig template's parts and props (frame to rig F1,
 * docs/design/frame-to-rig.md §4.3). Body `{ clipId, frame, track, templateId, job?, background?,
 * matte? }`: the clip's frame index, its 🎥 Motion track frame (with any joint the author dragged)
 * and the template; `job` re-cuts into an earlier cut's folder; `matte` (the author's settings,
 * {@link cutMatteOf}) or, from an earlier page, `background` (`cpu`, the default, or `gpu`) is how a
 * frame drawn on an opaque background has it taken off first (§4.3b). atlas-tool runs SAM
 * 2.1 and the props step and writes `<project>/rig-from-frame/<job>/`; the answer is its `cut.json`
 * plus the URLs the page draws. `characterSheet` (a name) in place of `clipId` and `frame` cuts a
 * character sheet (§12 F2m), always into its one folder for the template, which every rig taking a
 * part from it reads: `expect` is the ETag of the sheet's cut the page holds (null: none), `picture`
 * the picture's version it tracked, and a cut or a picture changed since is a 409. Gated by `rigger`.
 */
export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	const scope = await gate(locals, cookies, {
		tool: 'rigger',
		forbiddenMessage: 'Your role does not have access to the Invisible Rigger.',
	});
	const { clientKey, projectKey } = scope;
	const user = locals.user;
	if (!user) throw error(401, 'Not signed in.');
	const body = await jsonObjectOrNull(request);
	if (!body) throw error(400, 'bad body');
	const clipId = typeof body.clipId === 'string' ? body.clipId : '';
	const frame = typeof body.frame === 'number' ? body.frame : -1;
	const templateId = typeof body.templateId === 'string' ? body.templateId : '';
	const track = body.track;
	if (!track || typeof track !== 'object' || JSON.stringify(track).length > MAX_TRACK_BYTES)
		throw error(400, 'No joints were sent.');
	const sheet = typeof body.characterSheet === 'string' ? body.characterSheet : '';
	const job = sheet
		? characterSheetJob(sheet, templateId)
		: typeof body.job === 'string' && JOB_ID.test(body.job)
			? body.job
			: newJobId();

	let where: Resolved<CutFrame>;
	let picture = '';
	if (sheet) {
		const expect = body.expect;
		if (expect !== null && typeof expect !== 'string')
			throw error(400, 'Say which cut of the character sheet the page holds (its ETag, or null).');
		const have = await headObject(`${jobRoot(clientKey, projectKey, job)}/cut.json`);
		if (bareEtag(expect) !== bareEtag(have?.etag))
			throw error(
				409,
				'The character sheet was cut elsewhere since this page read it: it is read again.',
			);
		const at = await resolveCharacterSheet(
			sheet,
			scope,
			typeof body.picture === 'string' ? body.picture : undefined,
		);
		if (at.ok) picture = at.value.version;
		where = at;
	} else {
		const clip = (await loadFlipbookDoc(clientKey, projectKey)).clips.find((c) => c.id === clipId);
		if (!clip) throw error(404, 'That Flipbook clip is not in this project.');
		where = await resolveClipFrame(clip, frame, scope, user);
	}
	if (!where.ok) throw error(where.status, where.message);
	const template = await cutTemplateSlots(templateId);
	if (!template.ok) throw error(template.status, template.message);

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
	let res: Response;
	try {
		res = await fetch(`${base}/rig-from-frame`, {
			method: 'POST',
			headers: { ...headers, 'content-type': 'application/json' },
			body: JSON.stringify({
				job,
				frame: {
					pageKey: where.value.pageKey,
					region: where.value.region,
					canvas: where.value.canvas,
				},
				track,
				template: template.value,
				clip: sheet ? characterSheetClip(sheet) : { id: clipId, frame },
				background: cutBackgroundOf(body.background),
				matte: cutMatteOf(body.matte),
			}),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
	} catch (e) {
		throw error(502, `Could not reach the cut service: ${(e as Error).message}`);
	}
	if (!res.ok) throw error(502, `The cut service answered ${res.status}.`);
	const out = (await res.json()) as { error?: string; root?: string } & Record<string, unknown>;
	if (out.error) throw error(422, out.error);
	const root = jobRoot(clientKey, projectKey, job);
	if (out.root !== root) throw error(502, 'The cut service wrote somewhere unexpected.');
	// Which picture the sheet's cut is of: one replaced since leaves the cut `stale`.
	if (sheet)
		await putObjectText(
			`${root}/${SHEET_PICTURE_FILE}`,
			JSON.stringify({ etag: picture }),
			'application/json',
		);
	const head = await headObject(`${root}/cut.json`);
	const at = sheet ? { clipId: null, frame: null, characterSheet: sheet } : { clipId, frame };
	return json({ ...out, ...at, etag: head?.etag ?? null, urls: cutUrls(root) });
};

/** The newest cuts read when a clip is opened: older ones are not offered again. */
const SAVED_CUTS_READ = 40;

/**
 * The cuts kept for a clip (frame to rig F2b): `?clipId=`. Each the newest cut of its frame, newest
 * first, as `cut.json` stores it with its ETag (the touch-ups' and Create rig's precondition) and
 * the URLs the page draws it from, so reopening the dialog on the clip shows the cut again and goes
 * straight to Create rig. A cut from before cuts named their clip is matched by the frame's pixels.
 * `&job=` answers that one cut as `{ cut }` (null when it is gone or another clip's): the cut a rig
 * was made from, which ✂ Edit cut opens (§12 F2j), or a character sheet's cut a part of it is taken
 * from (§12 F2m: `characterSheet` names it, and it has no frame). Gated by `rigger`.
 */
export const GET: RequestHandler = async ({ url, locals, cookies }) => {
	const { clientKey, projectKey } = await gate(locals, cookies, {
		tool: 'rigger',
		forbiddenMessage: 'Your role does not have access to the Invisible Rigger.',
	});
	const clipId = url.searchParams.get('clipId') ?? '';
	const clip = (await loadFlipbookDoc(clientKey, projectKey)).clips.find((c) => c.id === clipId);
	if (!clip) throw error(404, 'That Flipbook clip is not in this project.');
	// A cut of a frame the clip no longer has (trimmed since) is no frame of it.
	const count = clipFrameRefs(clip).length;
	const inClip = (frame: number | null) => (frame !== null && frame < count ? frame : null);
	// ✂ Edit cut (§12 F2j): the one cut a rig was made from, whichever is its frame's newest.
	const one = url.searchParams.get('job');
	if (one !== null) {
		if (!JOB_ID.test(one)) throw error(400, 'Bad job id.');
		const root = jobRoot(clientKey, projectKey, one);
		const got = await getObjectTextWithEtag(`${root}/cut.json`);
		if (!got) return json({ cut: null });
		const cut = JSON.parse(got.text) as StoredCut;
		const sheet = characterSheetOf(cut);
		const frame = sheet ? null : inClip(cutFrameOf(cut, clipId, await clipFrameKeys(clip)));
		const head = await headObject(`${root}/cut.json`);
		const pictureKey = `${characterSheetsRoot(clientKey, projectKey)}/${sheet}`;
		const at = sheet
			? {
					clipId: null,
					frame: null,
					characterSheet: sheet,
					...((await characterSheetCutStale(root, pictureKey)) ? { stale: true } : {}),
				}
			: { clipId, frame };
		return json({
			cut:
				frame === null && !sheet
					? null
					: {
							...cut,
							root,
							...at,
							etag: got.etag,
							saved: head?.lastModified ?? Date.now(),
							urls: cutUrls(root),
						},
		});
	}
	const prefix = `${jobRoot(clientKey, projectKey, '')}`;
	const listed = (await listAllObjects(prefix))
		// A character sheet's cuts are listed with the sheets, and take no place among a clip's.
		.filter((o) => /^(?!cs-)[^/]+\/cut\.json$/.test(o.key.slice(prefix.length)))
		.sort((a, b) => b.lastModified - a.lastModified)
		.slice(0, SAVED_CUTS_READ);
	const keys = await clipFrameKeys(clip);
	const read = await Promise.all(
		listed.map(async (o) => {
			const got = await getObjectTextWithEtag(o.key);
			if (!got) return null;
			let cut: StoredCut;
			try {
				cut = JSON.parse(got.text) as StoredCut;
			} catch {
				return null;
			}
			const frame = JOB_ID.test(cut.job ?? '') ? inClip(cutFrameOf(cut, clipId, keys)) : null;
			return frame === null ? null : { cut, frame, etag: got.etag, at: o.lastModified };
		}),
	);
	const seen = new Set<number>();
	const cuts = [];
	for (const r of read) {
		if (!r || seen.has(r.frame)) continue;
		seen.add(r.frame);
		const root = jobRoot(clientKey, projectKey, r.cut.job);
		cuts.push({
			...r.cut,
			root,
			clipId,
			frame: r.frame,
			etag: r.etag,
			saved: r.at,
			urls: cutUrls(root),
		});
	}
	return json({ cuts });
};
