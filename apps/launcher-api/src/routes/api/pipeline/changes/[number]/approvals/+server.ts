import { error, json } from '@sveltejs/kit';
import { githubApp, GithubAppError } from '$lib/server/githubApp';
import { objectOrNull, readJson } from '$lib/server/http';
import { requirePipelineMerge } from '$lib/server/pipelineAccess';
import { approveDiffs, parseChangeNumber } from '$lib/server/pipelineChanges';
import type { RequestHandler } from './$types';

const NOTE_MAX = 500;

const isIdList = (value: unknown): value is string[] =>
	Array.isArray(value) && value.length > 0 && value.every((id) => typeof id === 'string' && id);

/**
 * Approve changed screens of a change (ADR-0007 "Diff approval"). Body: `{ diffId, note? }` for one,
 * `{ diffIds, note? }` for several at once with the same note. An id is the screen's from the
 * current-games report — it embeds the head SHA, so an id from an older head is refused (409) and a
 * new push starts every approval over; one refused id refuses them all. Needs the `pipelineMerge`
 * capability (403 otherwise). When the call completes the set, the launcher posts `success` to `current-games` on that SHA, naming the approver.
 */
export const POST: RequestHandler = async ({ locals, params, request }) => {
	const user = await requirePipelineMerge(locals);
	const number = parseChangeNumber(params.number);
	const missing = githubApp.missing();
	if (missing) return json({ error: missing }, { status: 503 });
	const { diffId, diffIds, note } =
		objectOrNull(await readJson(request, 'The body must be JSON.')) ?? {};
	const ids: unknown = diffIds === undefined ? [diffId] : diffIds;
	if (!isIdList(ids)) throw error(400, 'diffId, or a list of diffIds, is required.');
	if (note !== undefined && note !== null && typeof note !== 'string') {
		throw error(400, 'note must be a string.');
	}
	const trimmedNote = typeof note === 'string' ? note.trim().slice(0, NOTE_MAX) : '';
	try {
		const result = await approveDiffs({ number, diffIds: ids, note: trimmedNote || null, user });
		return json(result, { headers: { 'cache-control': 'no-store' } });
	} catch (err) {
		if (err instanceof GithubAppError) return json({ error: err.message }, { status: 502 });
		throw err;
	}
};
