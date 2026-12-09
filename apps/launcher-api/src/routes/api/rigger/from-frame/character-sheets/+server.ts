import { error, json } from '@sveltejs/kit';
import { jsonObjectOrNull } from '$lib/server/http';
import {
	deleteObject,
	getObjectTextWithEtag,
	headObject,
	listAllObjects,
	presignPut,
} from '$lib/server/r2';
import {
	CHARACTER_SHEET_NAME,
	bareEtag,
	characterSheetCutStale,
	characterSheetJob,
	characterSheetOf,
	characterSheetsRoot,
	cutUrls,
	jobRoot,
	type StoredCut,
} from '$lib/server/rigFromFrame';
import { assertAllowed, gate } from '$lib/server/toolScope';
import type { RequestHandler } from './$types';

/** How long the page has to PUT the picture straight to R2. */
const PUT_TTL_SECONDS = 300;
const GATE = {
	tool: 'rigger',
	forbiddenMessage: 'Your role does not have access to the Invisible Rigger.',
} as const;

/**
 * The project's character sheets (frame to rig §12 F2m): pictures of a character any cut may take a
 * part from, each with its version (the picture's ETag, bare). `?templateId=` answers each with its
 * kept cut for that template (null before it is cut for it), as the clip's cuts are answered, `stale`
 * when the picture was replaced since: `{ sheets: [{ name, url, saved, version, cut }] }`, newest
 * first. Gated by `rigger`.
 */
export const GET: RequestHandler = async ({ url, locals, cookies }) => {
	const { clientKey, projectKey } = await gate(locals, cookies, GATE);
	const templateId = url.searchParams.get('templateId') ?? '';
	const root = characterSheetsRoot(clientKey, projectKey);
	const listed = (await listAllObjects(`${root}/`))
		.filter((o) => CHARACTER_SHEET_NAME.test(o.key.slice(root.length + 1)))
		.sort((a, b) => b.lastModified - a.lastModified);
	const cutOf = async (name: string, version: string): Promise<Record<string, unknown> | null> => {
		if (!templateId) return null;
		const cutRoot = jobRoot(clientKey, projectKey, characterSheetJob(name, templateId));
		const got = await getObjectTextWithEtag(`${cutRoot}/cut.json`);
		if (!got) return null;
		let c: StoredCut;
		try {
			c = JSON.parse(got.text) as StoredCut;
		} catch {
			return null;
		}
		if (c.template !== templateId || characterSheetOf(c) !== name) return null;
		const stale = await characterSheetCutStale(cutRoot, `${root}/${name}`, version);
		return {
			...c,
			root: cutRoot,
			clipId: null,
			frame: null,
			characterSheet: name,
			etag: got.etag,
			saved: (await headObject(`${cutRoot}/cut.json`))?.lastModified ?? 0,
			...(stale ? { stale: true } : {}),
			urls: cutUrls(cutRoot),
		};
	};
	const sheets = await Promise.all(
		listed.map(async (o) => {
			const name = o.key.slice(root.length + 1);
			const version = bareEtag(o.etag);
			return {
				name,
				url: `/api/editor/asset?key=${encodeURIComponent(o.key)}&v=${encodeURIComponent(version)}`,
				saved: o.lastModified,
				version,
				cut: await cutOf(name, version),
			};
		}),
	);
	return json({ sheets });
};

/**
 * Upload a character sheet: body `{ name }` (a PNG's file name, {@link CHARACTER_SHEET_NAME}) answers
 * a presigned PUT the page sends the picture to, straight to R2 (adapter-node's 512 KB body limit).
 * A name already taken is a 409 unless `replace` is true (the page asked): its cuts stay as they were
 * cut, `stale`. Gated by `rigger`.
 */
export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	const { clientKey, projectKey, prefixes } = await gate(locals, cookies, GATE);
	const body = await jsonObjectOrNull(request);
	const name = typeof body?.name === 'string' ? body.name : '';
	if (!CHARACTER_SHEET_NAME.test(name))
		throw error(400, 'A character sheet is a PNG named in lower-case letters, digits, - and _.');
	const key = `${characterSheetsRoot(clientKey, projectKey)}/${name}`;
	assertAllowed(key, prefixes);
	if (body?.replace !== true && (await headObject(key)))
		throw error(409, `A character sheet ${name.replace(/\.png$/, '')} is in the project already.`);
	return json({ name, url: await presignPut(key, 'image/png', PUT_TTL_SECONDS) });
};

/**
 * Remove a character sheet: `?name=`. The cuts made from it stay, so a rig taking a part from one
 * still updates. Gated by `rigger`.
 */
export const DELETE: RequestHandler = async ({ url, locals, cookies }) => {
	const { clientKey, projectKey, prefixes } = await gate(locals, cookies, GATE);
	const name = url.searchParams.get('name') ?? '';
	if (!CHARACTER_SHEET_NAME.test(name)) throw error(400, 'That is no character sheet name.');
	const key = `${characterSheetsRoot(clientKey, projectKey)}/${name}`;
	assertAllowed(key, prefixes);
	await deleteObject(key);
	return json({ ok: true });
};
