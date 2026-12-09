/**
 * THE CAPTURE JOB of the feature pictures (`docs/design/game-info-pages.md` §8.2), over the REAL
 * `infoShotJobs.ts`, `infoShotPlay.ts`, `infoShotsStorage.ts`, the wire signing and the three route
 * handlers (`/api/game-config/info-shots/capture` GET + POST and its `callback`):
 *
 *   pnpm --filter launcher-api check:info-shot-jobs   (chained from the root `check:game-info`)
 *
 * Replaced at their boundaries: R2 (in memory, with ETags and write preconditions), the draft
 * player (a `fetch` that verifies every request's signature and records it), the draft freeze (it
 * would run the whole export), the project's kind, and the two session gates (so each can be made
 * to refuse). A "play" here is the fixture PUTting WebPs to the keys the `/play` body presigned and
 * POSTing the player's signed callback to the real route.
 *
 * The `info_shot_jobs` table is an in-memory twin of `infoShotJobsStore.ts` by default. With
 * `INFO_SHOT_JOBS_DATABASE_URL` naming a migrated Postgres, the REAL store runs against it
 * instead, so every statement is proven wherever a database is at hand:
 *
 *   INFO_SHOT_JOBS_DATABASE_URL=postgres://… pnpm --filter launcher-api check:info-shot-jobs
 *
 * Pinned:
 *  1. what the page says of each status (idle, capturing, done, failed, not set up, stale);
 *  2. a capture is refused, with no row and no file, when no capture service is deployed and when
 *     the kind has no script;
 *  3. the start answers while the freeze is still running; the hand-over then moves the job to
 *     `playing` with its basis, draft and slot count, by one signed `/play`;
 *  4. one active job per project: a second request, or two at once, answer the running job and
 *     submit no second play; another project is not blocked;
 *  5. a hand-over that cannot go through ends the job `failed` with the reason and no staging;
 *  6. the callback: a forged, mismatched or unsigned one is a 400 that changes nothing; an unknown
 *     job a 404; a good one applies the report once (pictures stored and indexed at the job's
 *     basis, staging gone, the counts and each skipped slot's reason on the row); a redelivery
 *     writes nothing; a failed play and a play that took nothing end `failed`; it reads no session;
 *  7. expiry: past its ceiling an active job is expired, its staging deleted, the player told to
 *     drop it, and it no longer blocks; a callback for it then changes nothing;
 *  8. the fallback: a `playing` job is asked about at most once per interval, and settled from the
 *     player's `/progress`; a player that lost the play fails it; an unanswered read changes nothing;
 *  9. stale: the newest capture's basis against the project's now, never while a job is active;
 * 10. both session routes refuse without the tool or the project, before any read; no answer
 *     carries the secret, a token or a presigned URL;
 * 11. what Publish asks of the table: a basis kept from the insert, and a job that moves to
 *     another snapshot only forwards — by the pointer, not by the ids;
 * 12. a settle's claim: a job being applied is neither expired at its ceiling nor failed as
 *     lost; a settle that outlived its claim ends nothing and frees nothing of another's;
 * 13. a play that reports on no slot fails as an old capture service; the hand-over waits a
 *     bounded time, and one the row could not record drops the play;
 * 14. a captured picture deleted while a capture lands on it leaves the index and the folder
 *     agreeing, in either order.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { error, isHttpError } from '@sveltejs/kit';
import type { InfoShotJob } from '../src/lib/server/db/schema.ts';

const src = (rel: string) => new URL(`../src/${rel}`, import.meta.url).href;

let failures = 0;
let checks = 0;
const check = (name: string, ok: boolean, extra: unknown = ''): void => {
	checks += 1;
	if (ok) return;
	failures += 1;
	console.log(`FAIL  ${name}${extra === '' ? '' : ` — ${JSON.stringify(extra)}`}`);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const SECRET = 'fixture-secret-0123456789abcdef';
const PLAYER = 'http://draft-player.test:8080';
const ORIGIN = 'https://app.test';
const DATABASE_URL = process.env.INFO_SHOT_JOBS_DATABASE_URL ?? '';
process.env.ORIGIN = ORIGIN;
process.env.DRAFT_PLAYER_URL = PLAYER;
process.env.DRAFT_PLAYER_SECRET = SECRET;
if (DATABASE_URL) process.env.DATABASE_URL = DATABASE_URL;

// ── In-memory R2 with ETags and write preconditions ─────────────────────────────────────────────
interface Stored {
	body: Uint8Array;
	contentType: string;
	rev: number;
}
const bucket = new Map<string, Stored>();
let revision = 0;
let r2Calls = 0;
const etagOf = (o: Stored) => `"r${o.rev}"`;
const under = (prefix: string) => [...bucket.keys()].filter((k) => k.startsWith(prefix)).sort();
const text = (key: string) => new TextDecoder().decode(bucket.get(key)?.body);
const put = (key: string, body: string | Uint8Array, contentType = 'application/octet-stream') =>
	void bucket.set(key, {
		body: typeof body === 'string' ? new TextEncoder().encode(body) : body,
		contentType,
		rev: ++revision,
	});
/** Every object and its revision: equal before and after ⇔ nothing was written or deleted. */
const bucketState = () => JSON.stringify([...bucket.entries()].map(([k, v]) => [k, v.rev]));

const realR2 = await import(src('lib/server/r2.ts'));
type Cond = { ifMatch?: string; ifNoneMatch?: string } | undefined;
const r2 = {
	/** Run before an operation on a key: where a fixture holds one writer and lets another in. */
	before: null as ((op: string, key: string) => Promise<void> | void) | null,
	/** While set, a write to a key it accepts throws. */
	failPut: null as ((key: string) => boolean) | null,
};
const write = (key: string, body: Uint8Array, contentType: string, cond: Cond) => {
	if (r2.failPut?.(key)) throw new Error('fixture: R2 refused the write');
	const current = bucket.get(key);
	if (cond?.ifNoneMatch === '*' && current) throw new realR2.ConflictError(key);
	if (cond?.ifMatch && (!current || etagOf(current) !== cond.ifMatch)) {
		throw new realR2.ConflictError(key);
	}
	const stored = { body, contentType, rev: ++revision };
	bucket.set(key, stored);
	return etagOf(stored);
};
const counted = <T extends Record<string, (...args: never[]) => unknown>>(
	fns: T,
	count: () => void,
): T =>
	Object.fromEntries(
		Object.entries(fns).map(([name, fn]) => [
			name,
			(...args: never[]) => {
				count();
				return fn(...args);
			},
		]),
	) as T;
mock.module(src('lib/server/r2.ts'), {
	namedExports: {
		...realR2,
		...counted(
			{
				getObjectText: async (key: string) => (bucket.has(key) ? text(key) : null),
				getObjectTextWithEtag: async (key: string) => {
					const o = bucket.get(key);
					return o ? { text: text(key), etag: etagOf(o) } : null;
				},
				getObjectBytes: async (key: string) => {
					await r2.before?.('getObjectBytes', key);
					const o = bucket.get(key);
					return o ? { body: o.body, contentType: o.contentType, etag: etagOf(o) } : null;
				},
				putObjectText: async (key: string, body: string, contentType: string, cond: Cond) => {
					await r2.before?.('putObjectText', key);
					return write(key, new TextEncoder().encode(body), contentType, cond);
				},
				putObjectBytes: async (key: string, body: Uint8Array, contentType: string, cond: Cond) =>
					write(key, body, contentType, cond),
				deleteObject: async (key: string) => {
					await r2.before?.('deleteObject', key);
					bucket.delete(key);
				},
				deleteObjects: async (keys: string[]) => keys.forEach((key) => bucket.delete(key)),
				listAllKeys: async (prefix: string) => under(prefix),
				listAllObjects: async (prefix: string) =>
					under(prefix).map((key) => {
						const o = bucket.get(key)!;
						return { key, size: o.body.length, lastModified: 0, etag: etagOf(o) };
					}),
				headObject: async (key: string) => {
					const o = bucket.get(key);
					return o ? { etag: etagOf(o), size: o.body.length, lastModified: 0 } : null;
				},
				objectExists: async (key: string) => bucket.has(key),
				listObjects: async (prefix: string) => ({
					keys: under(prefix).filter((key) => !key.slice(prefix.length).includes('/')),
					prefixes: [],
				}),
				presignGet: async (key: string) => `https://r2.test/get/${key}?sig=g`,
				presignPut: async (key: string, contentType: string) =>
					`https://r2.test/put/${key}?sig=p&type=${encodeURIComponent(contentType)}`,
			},
			() => (r2Calls += 1),
		),
	},
});

// ── The table: the real store on a Postgres, or its in-memory twin ──────────────────────────────
let dbCalls = 0;
const { isInfoShotJobActive } = await import(src('lib/infoShotCapture.ts'));
const rows = new Map<string, InfoShotJob>();
const copy = (job: InfoShotJob | undefined): InfoShotJob | null => (job ? { ...job } : null);
const move = (jobRef: string, when: (job: InfoShotJob) => boolean, set: Partial<InfoShotJob>) => {
	const job = rows.get(jobRef);
	if (!job || !when(job)) return null;
	Object.assign(job, set);
	return copy(job);
};
type Twin = typeof import('../src/lib/server/infoShotJobsStore.ts');
const twin: Twin = {
	insertInfoShotJob: async (row, now) => {
		const busy = [...rows.values()].some(
			(job) => job.projectKey === row.projectKey && isInfoShotJobActive(job.state),
		);
		if (busy) return null;
		rows.set(row.jobRef, {
			...row,
			state: 'queued',
			basis: row.basis ?? null,
			draftId: null,
			slots: null,
			result: null,
			error: null,
			claimedAt: null,
			createdAt: now,
			updatedAt: now,
			finishedAt: null,
		});
		return copy(rows.get(row.jobRef));
	},
	getInfoShotJob: async (jobRef) => copy(rows.get(jobRef)),
	latestInfoShotJobRow: async (projectKey) =>
		copy(
			[...rows.values()]
				.filter((job) => job.projectKey === projectKey)
				.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0],
		),
	markInfoShotJobPlaying: async (jobRef, play, now) =>
		move(jobRef, (job) => job.state === 'queued', { ...play, state: 'playing', updatedAt: now }),
	claimInfoShotJob: async (jobRef, now, lapsedBefore) =>
		move(
			jobRef,
			(job) => job.state === 'playing' && (!job.claimedAt || job.claimedAt < lapsedBefore),
			{ claimedAt: now, updatedAt: now },
		),
	finishInfoShotJob: async (jobRef, end, now, hold) =>
		move(
			jobRef,
			(job) =>
				isInfoShotJobActive(job.state) &&
				(!hold ||
					(job.claimedAt?.getTime() === hold.claimedAt.getTime() &&
						(hold.snapshotId === undefined || job.snapshotId === hold.snapshotId))),
			{ ...end, updatedAt: now, finishedAt: now },
		),
	releaseInfoShotJob: async (jobRef, now, claimedAt) =>
		void move(
			jobRef,
			(job) => job.state === 'playing' && job.claimedAt?.getTime() === claimedAt.getTime(),
			{ claimedAt: null, updatedAt: now },
		),
	expireInfoShotJobs: async (projectKey, state, before, why, now, lapsedBefore) =>
		[...rows.values()]
			.filter((job) => job.projectKey === projectKey)
			.flatMap(
				(job) =>
					move(
						job.jobRef,
						(j) =>
							j.state === state &&
							j.createdAt < before &&
							(!j.claimedAt || j.claimedAt < lapsedBefore),
						{ state: 'expired', error: why, updatedAt: now, finishedAt: now },
					) ?? [],
			),
	touchInfoShotJob: async (jobRef, now, idleBefore) =>
		move(jobRef, (job) => job.state === 'playing' && job.updatedAt < idleBefore, {
			updatedAt: now,
		}),
	activeInfoShotJobProjects: async () =>
		[...rows.values()].filter((job) => isInfoShotJobActive(job.state)).map((job) => job.projectKey),
	retargetInfoShotJob: async (jobRef, from, to, basis) =>
		move(
			jobRef,
			(job) =>
				isInfoShotJobActive(job.state) &&
				job.reason === 'publish' &&
				job.source === 'snapshot' &&
				job.snapshotId === from &&
				job.basis === basis,
			{ snapshotId: to },
		),
};
const storeUrl = src('lib/server/infoShotJobsStore.ts');
const store: Twin = DATABASE_URL ? await import(storeUrl) : twin;
/** How many of the next `markInfoShotJobPlaying` calls throw: the database not answering. */
const table = { markFails: 0 };
mock.module(storeUrl, {
	namedExports: counted(
		{
			...store,
			markInfoShotJobPlaying: async (...args: Parameters<Twin['markInfoShotJobPlaying']>) => {
				if (table.markFails > 0) {
					table.markFails -= 1;
					throw new Error('fixture: the database did not answer');
				}
				return store.markInfoShotJobPlaying(...args);
			},
		} as unknown as Record<string, () => unknown>,
		() => (dbCalls += 1),
	),
});
const PROJECTS = ['game_a', 'game_b', 'game_c', 'game_d', 'game_m3'];
const USER = { id: 'info-shot-fixture-user', role: 'developer', email: 'fixture@info-shots.test' };
if (DATABASE_URL) {
	const postgres = (await import('postgres')).default;
	const sql = postgres(DATABASE_URL, { max: 1, onnotice: () => undefined });
	for (const key of PROJECTS) {
		await sql`insert into projects (key, name) values (${key}, ${key}) on conflict do nothing`;
	}
	await sql`insert into users (id, email) values (${USER.id}, ${USER.email}) on conflict do nothing`;
	await sql`delete from info_shot_jobs where project_key = any(${PROJECTS})`;
	await sql.end();
}
console.log(DATABASE_URL ? 'store: the real one, on Postgres' : 'store: the in-memory twin');

// ── The project's kind, the gates and the freeze ────────────────────────────────────────────────
const KINDS: Record<string, string> = { game_m3: 'match3' };
const realProjects = await import(src('lib/server/projects.ts'));
mock.module(src('lib/server/projects.ts'), {
	namedExports: { ...realProjects, projectGameType: async (key: string) => KINDS[key] ?? 'lines' },
});
const gate = { tool: 0, scope: 0 };
let scopeAsked = 0;
mock.module(src('lib/server/gameConfigAccess.ts'), {
	namedExports: {
		requireGameConfigAccess: async (locals: { user?: typeof USER }) => {
			if (gate.tool) throw error(gate.tool, 'refused by the tool gate');
			if (!locals.user) throw error(401, 'no session');
			return locals.user;
		},
	},
});
const realScope = await import(src('lib/server/toolScope.ts'));
mock.module(src('lib/server/toolScope.ts'), {
	namedExports: {
		...realScope,
		requireProjectScope: async (_user: unknown, project: string | null) => {
			scopeAsked += 1;
			if (gate.scope || !project) throw error(403, 'refused by the project scope');
			return { clientKey: 'acme', projectKey: project };
		},
	},
});
const CONTRACT = { protocol: 'lines', grid: { reels: 5 } };
const freeze = {
	calls: [] as string[],
	/** While set, a freeze waits here: the request must answer without it. */
	hold: null as Promise<void> | null,
	fails: null as Error | null,
};
const realFreeze = await import(src('lib/server/draftFreeze.ts'));
mock.module(src('lib/server/draftFreeze.ts'), {
	namedExports: {
		...realFreeze,
		freezeDraft: async (input: { prefix: string; draftId: string; runtime: unknown }) => {
			freeze.calls.push(input.prefix);
			await freeze.hold;
			if (freeze.fails) throw freeze.fails;
			put(`${input.prefix}deploy/a.png`, 'x');
			put(`${input.prefix}draft.json`, JSON.stringify({ draftId: input.draftId }));
			put(`${input.prefix}runtime.json`, '{}');
			return { meta: { draftId: input.draftId, runtime: input.runtime, contract: CONTRACT } };
		},
	},
});
let invalidated: string[] = [];
const realCache = await import(src('lib/server/runtimeBundleCache.ts'));
mock.module(src('lib/server/runtimeBundleCache.ts'), {
	namedExports: {
		...realCache,
		invalidateRuntimeBundle: (key: string) => void invalidated.push(key),
	},
});

// ── The draft player ────────────────────────────────────────────────────────────────────────────
const { SIGNATURE_HEADER, signDraftRequest, verifyDraftRequest } = await import(
	src('lib/server/director/draftSigning.ts')
);
interface PlayBody {
	jobRef: string;
	mode: string;
	put: { shots: { scenario: string; screen: string; block: string; key: string; url: string }[] };
	callback: { url: string; token: string };
}
const player = {
	calls: [] as string[],
	plays: new Map<string, PlayBody>(),
	/** Whether the last `/play` was sent with an abort signal: a bounded wait. */
	playBounded: false,
	playStatus: 202,
	progress: new Map<string, { status: string; report?: unknown; error?: string }>(),
	down: false,
};
const playerFetch = (async (input: string | URL, init?: RequestInit) => {
	const url = new URL(String(input));
	if (url.origin !== PLAYER) throw new Error(`fixture: fetch reached ${url.origin}`);
	const method = init?.method ?? 'GET';
	const body = typeof init?.body === 'string' ? init.body : '';
	const signature = (init?.headers as Record<string, string> | undefined)?.[SIGNATURE_HEADER];
	const signed = verifyDraftRequest(SECRET, method, url.pathname + url.search, body, signature);
	player.calls.push(`${method} ${url.pathname}${signed ? '' : ' UNSIGNED'}`);
	if (player.down) throw new Error('the player does not answer');
	if (!signed) return new Response('{}', { status: 401 });
	if (url.pathname === '/play') {
		player.playBounded = init?.signal instanceof AbortSignal;
		if (player.playStatus !== 202) return new Response('{}', { status: player.playStatus });
		const play = JSON.parse(body) as PlayBody;
		player.plays.set(play.jobRef, play);
		return Response.json({ jobRef: play.jobRef, status: 'queued' }, { status: 202 });
	}
	if (url.pathname === '/progress') {
		const jobRef = url.searchParams.get('jobRef') ?? '';
		return Response.json({ jobRef, ...(player.progress.get(jobRef) ?? { status: 'unknown' }) });
	}
	return Response.json({});
}) as typeof fetch;
globalThis.fetch = playerFetch;
const asked = (what: string) => player.calls.filter((call) => call === what).length;

const { normalizeGameConfigDoc, resolveGameInfo, HARVEST_INFO_CTX, infoShotAutoKey } =
	await import('game-config');
const { SUB, gameConfigDocKey, infoShotKey, infoShotsIndexKey, publishedPointerKey } = await import(
	src('lib/server/projectPaths.ts')
);
const { loadInfoShots, removeInfoShot } = await import(src('lib/server/infoShotsStorage.ts'));
const { infoShotCapturePrefix, InfoShotPlayRefusal, planInfoShotSlots } = await import(
	src('lib/server/infoShotPlay.ts')
);
const { setBlockHidden, setInfoAutoShots } = await import(
	src('routes/(app)/config/gameInfoDoc.ts')
);
const view = await import(src('lib/infoShotCapture.ts'));
const jobs = await import(src('lib/server/infoShotJobs.ts'));
const captureRoute = await import(src('routes/api/game-config/info-shots/capture/+server.ts'));
const callbackRoute = await import(
	src('routes/api/game-config/info-shots/capture/callback/+server.ts')
);

// ── A project, a clock, a play ──────────────────────────────────────────────────────────────────
const linesConfig = () =>
	normalizeGameConfigDoc(
		JSON.parse(
			readFileSync(new URL('../src/lib/data/gameConfig/lines.json', import.meta.url), 'utf8'),
		),
	);
function seedProject(projectKey: string, config = linesConfig()): void {
	put(gameConfigDocKey('acme', projectKey), JSON.stringify(config), 'application/json');
	put(`${SUB.symbols('acme', projectKey)}/symbols.json`, '{"a":1}');
	put(`${SUB.editor('acme', projectKey)}/scenes.json`, '{"a":1}');
	put(`${SUB.manifests('acme', projectKey)}/atlas.json`, '{"v":1}');
}
put(
	'test_server/_runtime/lines/current.json',
	JSON.stringify({ runtimeId: 'lines', version: '1.2.3', commit: 'abc' }),
);
put('test_server/_runtime/lines@1.2.3/index.html', '<html>');
for (const key of ['game_a', 'game_b', 'game_c']) seedProject(key);
const A = { clientKey: 'acme', projectKey: 'game_a' };
const B = { clientKey: 'acme', projectKey: 'game_b' };
const C = { clientKey: 'acme', projectKey: 'game_c' };
const D = { clientKey: 'acme', projectKey: 'game_d' };
{
	// "Use captured pictures" off: no rule holds a captured picture, so an author can delete one.
	const config = linesConfig();
	setInfoAutoShots(config, false);
	seedProject('game_d', normalizeGameConfigDoc(config));
}
/** A promise a fixture holds a writer at, and lets go of. */
function holdPoint() {
	let open = () => {};
	let arrive = () => {};
	const opened = new Promise<void>((resolve) => (open = resolve));
	const reached = new Promise<void>((resolve) => (arrive = resolve));
	return {
		open,
		reached,
		/** What the writer awaits: it says it got here, then waits to be let through. */
		wait: () => {
			arrive();
			return opened;
		},
	};
}
/** Hold the next read of a staged picture at `at`: a settle that has claimed and begun to apply. */
const holdNextStagedRead = (at: ReturnType<typeof holdPoint>) => {
	r2.before = (op, key) => {
		if (op !== 'getObjectBytes' || !key.includes('/captures/')) return;
		r2.before = null;
		return at.wait();
	};
};

let clock = Date.now();
const MIN = 60_000;
/** The module's clock: it moves a millisecond a reading, so no two jobs share a time. */
const deps = {
	player: { url: PLAYER, secret: SECRET, fetch: playerFetch },
	now: () => new Date((clock += 1)),
};
const manual = { source: { kind: 'project' as const }, reason: 'manual' as const, userId: null };
/** The pictures a default lines game gets, read off the capture script: the fixture holds no
 *  count of its own, so a capture added to the script does not fail it. */
const PLANNED: string[] = planInfoShotSlots('lines', {
	contract: CONTRACT,
	config: linesConfig(),
}).slots.map((slot: { block: string }) => slot.block);
const N = PLANNED.length;
const MISSED = PLANNED[N - 1];
check('a default lines game is asked for several pictures', N >= 3, PLANNED);

const b64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));
const WEBP = b64(
	'UklGRjYAAABXRUJQVlA4ICoAAACQAQCdASoDAAIAAsBMJaACdLoAA5gA/uwmX18AU9Uf/OJfyR+gXaAAAAA=',
);
/** What the player does with a `/play`: PUT a WebP for every slot but `failing`, and report. */
function playOut(jobRef: string, failing: Record<string, string> = {}) {
	const play = player.plays.get(jobRef);
	if (!play) throw new Error(`fixture: no /play was taken for ${jobRef}`);
	return {
		mode: 'infoShots',
		slots: play.put.shots.map(({ scenario, screen, block, key }) => {
			if (block in failing) return { scenario, screen, block, ok: false, reason: failing[block] };
			put(key, WEBP, 'image/webp');
			return { scenario, screen, block, ok: true, w: 3, h: 2 };
		}),
	};
}
/** A session that must never be read: the callback authenticates by its signature alone. */
const noSession = new Proxy(
	{},
	{
		get() {
			throw new Error('fixture: the callback read the session');
		},
	},
);
/** POST the player's callback to the real route, signed as the player signs it. */
async function callBack(
	jobRef: string,
	message: Record<string, unknown>,
	forge: { token?: string; signature?: string | null; url?: string; raw?: string } = {},
) {
	const play = player.plays.get(jobRef);
	const url = new URL(forge.url ?? play?.callback.url ?? jobs.infoShotCallbackUrl(jobRef));
	const raw = forge.raw ?? JSON.stringify({ jobRef, ...message });
	const signature =
		forge.signature === undefined
			? signDraftRequest(SECRET, 'POST', url.pathname + url.search, raw)
			: forge.signature;
	const request = new Request(url, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			authorization: `Bearer ${forge.token ?? play?.callback.token ?? ''}`,
			...(signature === null ? {} : { [SIGNATURE_HEADER]: signature }),
		},
		body: raw,
	});
	const res: Response = await callbackRoute.POST({ request, url, locals: noSession } as never);
	return { status: res.status, body: await res.json() };
}
/** Call a session route; an `error()` it throws is answered as its status. */
async function route(
	method: 'GET' | 'POST',
	projectKey: string | null,
	locals: { user?: typeof USER } = { user: USER },
) {
	const url = new URL(`${ORIGIN}/api/game-config/info-shots/capture`);
	if (projectKey) url.searchParams.set('project', projectKey);
	try {
		const res: Response = await captureRoute[method]({ url, locals } as never);
		return { status: res.status, body: await res.json(), raw: '' };
	} catch (e) {
		if (!isHttpError(e)) throw e;
		return { status: e.status, body: null, raw: e.body.message };
	}
}
/** Wait until `jobRef` has left `state` (the hand-over runs after the request answered). */
async function leaves(jobRef: string, state: string): Promise<InfoShotJob> {
	for (let i = 0; i < 400; i++) {
		const job = await store.getInfoShotJob(jobRef);
		if (job && job.state !== state) return job;
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
	throw new Error(`fixture: ${jobRef} never left ${state}`);
}
/** Run with `console.error` off: a hand-over that fails logs its cause, as it should. */
async function quietly<T>(run: () => Promise<T>): Promise<T> {
	const real = console.error;
	console.error = () => undefined;
	try {
		return await run();
	} finally {
		console.error = real;
	}
}
/** Start a capture through the module and wait for its hand-over. */
async function startPlaying(scope: typeof A): Promise<InfoShotJob> {
	const asked = await jobs.requestInfoShotCapture(scope, manual, deps);
	if (!asked.started || !asked.submission) throw new Error('fixture: the capture did not start');
	return asked.submission;
}
const stagingOf = (scope: typeof A, jobRef: string) => under(infoShotCapturePrefix(scope, jobRef));
const shotsOf = async (scope: typeof A) =>
	(await loadInfoShots(scope.clientKey, scope.projectKey)).doc.shots;

// ── 1. what the page says ───────────────────────────────────────────────────────────────────────
console.log('1. what the page says of each status');
{
	const page = { readOnly: false, starting: false };
	const base = { configured: true, unsupported: null, job: null, captured: 0, stale: false };
	const job = (state: string, more: object = {}) => ({
		jobRef: 'dp_0000000000000001',
		state,
		reason: 'manual',
		source: 'project',
		snapshotId: null,
		slots: 5,
		createdAt: '2026-12-07T10:00:00.000Z',
		finishedAt: null,
		result: null,
		error: null,
		...more,
	});
	const of = (status: object | null, over: object = {}) =>
		view.infoShotCaptureView(status as never, { ...page, ...over });
	check('before the status is read the button waits', of(null).blocked !== '' && !of(null).text);
	check(
		'a status that could not be read says why, and blocks',
		of(null, { unread: 'HTTP 502' }).tone === 'error' && of(null, { unread: 'HTTP 502' }).blocked,
	);
	check(
		'idle: nothing to say, and it can be pressed',
		same(of(base), {
			tone: 'idle',
			text: '',
			details: [],
			blocked: '',
		}),
	);
	const off = of({ ...base, configured: false });
	check(
		'not set up: disabled, and the reason is in words',
		off.tone === 'off' && /not set up/.test(off.blocked) && off.text === 'Capture is not set up',
		off,
	);
	check(
		'not set up says nothing of a variable or a secret',
		!/DRAFT_PLAYER|secret/i.test(JSON.stringify(off)),
	);
	const kind = of({ ...base, unsupported: 'A match3 game has no automatic feature pictures.' });
	check(
		'a kind with no script: disabled with its reason',
		kind.tone === 'off' && /match3/.test(kind.blocked),
	);
	check(
		'queued: preparing, and it cannot be pressed again',
		of({ ...base, job: job('queued', { slots: null }) }).text === 'Preparing the capture…' &&
			of({ ...base, job: job('queued') }).blocked !== '',
	);
	check(
		'playing: how many pictures',
		of({ ...base, job: job('playing') }).text === 'Capturing 5 pictures…' &&
			of({ ...base, job: job('playing', { slots: 1 }) }).text === 'Capturing 1 picture…',
	);
	check(
		'a start in flight reads as capturing before any job exists',
		of(base, { starting: true }).tone === 'busy',
	);
	const skipped = [{ block: 'wild', scenario: 's', screen: 'c', reason: 'a wait timed out' }];
	const done = of({
		...base,
		captured: 5,
		job: job('applied', { result: { taken: 4, unchanged: 1, skipped } }),
	});
	check(
		'done: "Up to date, 1 skipped", the reason behind it',
		done.tone === 'done' &&
			done.text === 'Up to date, 1 skipped' &&
			same(done.details, ['wild: a wait timed out']) &&
			done.blocked === '',
		done,
	);
	check(
		'done states no count: the card shows how many the project holds, once',
		of({ ...base, job: job('applied', { result: { taken: 3, unchanged: 0, skipped: [] } }) })
			.text === 'Up to date',
	);
	check(
		'done with nothing to take says so',
		/no feature/.test(
			of({ ...base, job: job('applied', { result: { taken: 0, unchanged: 0, skipped: [] } }) })
				.text,
		),
	);
	const failed = of({
		...base,
		job: job('failed', {
			error: 'No picture was taken.',
			result: { taken: 0, unchanged: 0, skipped },
		}),
	});
	check(
		'failed: the reason, and it can be tried again',
		failed.tone === 'error' &&
			failed.text === 'Capture failed: No picture was taken.' &&
			failed.details.length === 1 &&
			failed.blocked === '',
		failed,
	);
	const boot = 'the game refused to boot';
	const sameReason = of({
		...base,
		job: job('failed', {
			error: `No picture was taken: ${boot}`,
			result: {
				taken: 0,
				unchanged: 0,
				skipped: [
					{ ...skipped[0], reason: boot },
					{ ...skipped[0], block: 'scatter', reason: boot },
				],
			},
		}),
	});
	check(
		'failed for one reason every slot shares: said once, not once a slot',
		sameReason.text === `Capture failed: No picture was taken: ${boot}` &&
			sameReason.details.length === 0,
		sameReason,
	);
	check(
		'expired reads as timed out',
		/^Capture timed out/.test(
			of({ ...base, job: job('expired', { error: 'It did not finish.' }) }).text,
		),
	);
	const stale = of({
		...base,
		captured: 5,
		stale: true,
		job: job('applied', { result: { taken: 5, unchanged: 0, skipped: [] } }),
	});
	check(
		'stale wins over an old success',
		stale.tone === 'warn' && /older than the game's art/.test(stale.text),
		stale,
	);
	check(
		'a running capture wins over stale',
		of({ ...base, stale: true, job: job('playing') }).tone === 'busy',
	);
	check(
		'read-only: every resting state is blocked',
		[base, { ...base, stale: true }, { ...base, job: job('failed') }].every(
			(status) => of(status, { readOnly: true }).blocked !== '',
		),
	);
	check(
		'stale: the newest capture decides, an upload never does',
		view.infoShotsStale([{ source: 'capture', basis: 'b1', capturedAt: '2026-01-01' }], 'b1') ===
			false &&
			view.infoShotsStale([{ source: 'capture', basis: 'b1', capturedAt: '2026-01-01' }], 'b2') ===
				true &&
			view.infoShotsStale(
				[
					{ source: 'capture', basis: 'old', capturedAt: '2026-01-01' },
					{ source: 'capture', basis: 'b2', capturedAt: '2026-02-01' },
				],
				'b2',
			) === false &&
			view.infoShotsStale([{ source: 'upload' }], 'b2') === false &&
			view.infoShotsStale([], 'b2') === false,
	);
	check(
		'an answer that is not a status is not read as one',
		view.infoShotCaptureStatusFrom({ message: 'x' }) === null &&
			view.infoShotCaptureStatusFrom({ configured: true, job: { jobRef: 'x', state: 'weird' } })
				?.job === null,
	);
}

// ── 2. refusals before a row ────────────────────────────────────────────────────────────────────
console.log('2. refused before anything is written');
{
	const before = bucketState();
	let refused: InstanceType<typeof InfoShotPlayRefusal> | null = null;
	try {
		await jobs.requestInfoShotCapture(A, manual, { ...deps, player: { url: '', secret: SECRET } });
	} catch (e) {
		refused = e as InstanceType<typeof InfoShotPlayRefusal>;
	}
	check(
		'no player URL ⇒ 503 no_player',
		refused instanceof InfoShotPlayRefusal &&
			refused.status === 503 &&
			refused.code === 'no_player',
		refused,
	);
	refused = null;
	try {
		await jobs.requestInfoShotCapture(A, manual, { ...deps, player: { url: PLAYER, secret: '' } });
	} catch (e) {
		refused = e as InstanceType<typeof InfoShotPlayRefusal>;
	}
	check('no secret ⇒ the same refusal', refused?.code === 'no_player');
	refused = null;
	try {
		await jobs.requestInfoShotCapture({ clientKey: 'acme', projectKey: 'game_m3' }, manual, deps);
	} catch (e) {
		refused = e as InstanceType<typeof InfoShotPlayRefusal>;
	}
	check(
		'a kind with no capture script ⇒ 409 unsupported_kind, in words',
		refused?.status === 409 &&
			refused.code === 'unsupported_kind' &&
			/match3/.test(refused.message),
		refused,
	);
	check('none of them wrote a row', (await store.latestInfoShotJobRow('game_a')) === null);
	check('or a file, or reached the player', bucketState() === before && !player.calls.length);

	delete process.env.DRAFT_PLAYER_URL;
	const post = await route('POST', 'game_a');
	check(
		'POST without a capture service: 503 { error: no_player, message }',
		post.status === 503 && post.body.error === 'no_player' && !!post.body.message,
		post,
	);
	const get = await route('GET', 'game_a');
	check(
		'GET says it is not configured, with no job',
		get.status === 200 && get.body.configured === false && get.body.job === null,
		get,
	);
	process.env.DRAFT_PLAYER_URL = PLAYER;
	const m3 = await route('POST', 'game_m3');
	check(
		'POST for a match-3 project: 409 unsupported_kind',
		m3.status === 409 && m3.body.error === 'unsupported_kind',
		m3,
	);
	const m3Status = await route('GET', 'game_m3');
	check(
		'GET names why that kind gets none',
		m3Status.body.configured === true && /match3/.test(m3Status.body.unsupported ?? ''),
		m3Status,
	);
	check('still no row anywhere', (await store.latestInfoShotJobRow('game_m3')) === null);
}

// ── 3. the start ────────────────────────────────────────────────────────────────────────────────
console.log('3. the start answers at once; the hand-over follows');
let firstJob: string;
{
	let release = () => {};
	freeze.hold = new Promise((resolve) => (release = resolve));
	const post = await route('POST', 'game_a');
	firstJob = post.body?.job?.jobRef ?? '';
	check(
		'POST answers 202 with a queued job while the freeze is still running',
		post.status === 202 &&
			post.body.started === true &&
			post.body.job.state === 'queued' &&
			/^dp_[0-9a-f]{16}$/.test(firstJob),
		post,
	);
	check('the player has not been asked yet', asked('POST /play') === 0);
	check(
		'the job is the manual capture of the project, by the user who asked',
		same(
			[post.body.job.reason, post.body.job.source, post.body.job.snapshotId],
			['manual', 'project', null],
		) && (await store.getInfoShotJob(firstJob))?.requestedBy === USER.id,
	);
	const waiting = await route('GET', 'game_a');
	check(
		'GET shows it queued, and judges nothing stale meanwhile',
		waiting.body.job.state === 'queued' && waiting.body.stale === false,
		waiting.body,
	);
	release();
	freeze.hold = null;
	const playing = await leaves(firstJob, 'queued');
	const play = player.plays.get(firstJob);
	check('the hand-over moved it to playing', playing.state === 'playing', playing);
	check(
		'by exactly one signed /play in mode infoShots',
		same(player.calls, ['POST /play']) && play?.mode === 'infoShots',
		player.calls,
	);
	check(
		'the row has the basis, the draft and the slot count',
		/^[0-9a-f]{16}$/.test(playing.basis ?? '') &&
			!!playing.draftId &&
			playing.slots === play?.put.shots.length &&
			playing.slots === N,
		playing,
	);
	check(
		'the play calls back the job’s own URL',
		play?.callback.url === `${ORIGIN}/api/game-config/info-shots/capture/callback?job=${firstJob}`,
		play?.callback.url,
	);
	check('its draft is staged under the job', stagingOf(A, firstJob).length === 3);
	const status = await route('GET', 'game_a');
	check(
		'GET shows it playing with its slot count',
		status.body.job.state === 'playing' && status.body.job.slots === N,
		status.body,
	);
	check('a status read this early does not ask the player', asked('GET /progress') === 0);
}

// ── 4. one active job per project ───────────────────────────────────────────────────────────────
console.log('4. one active job per project');
{
	const again = await route('POST', 'game_a');
	check(
		'a second POST answers 200 with the running job',
		again.status === 200 && again.body.started === false && again.body.job.jobRef === firstJob,
		again,
	);
	const direct = await jobs.requestInfoShotCapture(A, { ...manual, reason: 'publish' }, deps);
	check(
		'and so does the module, for Publish',
		!direct.started && direct.job.jobRef === firstJob && direct.submission === null,
	);
	check('no second play was submitted', asked('POST /play') === 1 && freeze.calls.length === 1);

	const pair = await Promise.all([
		jobs.requestInfoShotCapture(B, manual, deps),
		jobs.requestInfoShotCapture(B, manual, deps),
	]);
	await Promise.all(pair.map((p) => p.submission));
	check(
		'two requests at once for another project: one starts, both name the same job',
		pair.filter((p) => p.started).length === 1 && pair[0].job.jobRef === pair[1].job.jobRef,
		pair.map((p) => [p.started, p.job.jobRef]),
	);
	check('that project was not blocked by the first', asked('POST /play') === 2);
	check(
		'each project has its own job',
		(await store.latestInfoShotJobRow('game_b'))?.jobRef !== firstJob,
	);
}

// ── 5. a hand-over that cannot go through ───────────────────────────────────────────────────────
console.log('5. a hand-over that cannot go through');
{
	player.playStatus = 500;
	const refusedByPlayer = await quietly(() => startPlaying(C));
	check(
		'the player answers 500 ⇒ failed, with words for the owner',
		refusedByPlayer.state === 'failed' &&
			/could not be started/.test(refusedByPlayer.error ?? '') &&
			refusedByPlayer.finishedAt !== null,
		refusedByPlayer,
	);
	check('and its staging is gone', stagingOf(C, refusedByPlayer.jobRef).length === 0);
	player.playStatus = 202;

	put('test_server/game_c/index.html', 'own build');
	const own = await startPlaying(C);
	check(
		'a project with its own desktop build ⇒ failed with that reason',
		own.state === 'failed' && /own desktop build/.test(own.error ?? ''),
		own,
	);
	bucket.delete('test_server/game_c/index.html');

	freeze.fails = new Error('R2 is down');
	const broke = await quietly(() => startPlaying(C));
	check(
		'a freeze that throws ⇒ failed, the cause kept out of the message',
		broke.state === 'failed' && !/R2/.test(broke.error ?? ''),
		broke,
	);
	freeze.fails = null;
	check('a failed job does not block the next', (await startPlaying(C)).state === 'playing');
	const running = await store.latestInfoShotJobRow('game_c');
	await callBack(running!.jobRef, { status: 'failed', error: 'cancelled' });

	const bare = linesConfig();
	for (const section of resolveGameInfo(bare, HARVEST_INFO_CTX).sections) {
		for (const block of section.blocks) setBlockHidden(bare, section.id, block.id, true);
	}
	seedProject('game_c', normalizeGameConfigDoc(bare));
	const plays = asked('POST /play');
	const nothing = await startPlaying(C);
	check(
		'a game with no rule to picture ⇒ applied with nothing taken, and no play',
		nothing.state === 'applied' &&
			same(
				[nothing.result?.taken, nothing.result?.unchanged, nothing.result?.skipped],
				[0, 0, []],
			) &&
			nothing.slots === 0 &&
			asked('POST /play') === plays,
		nothing,
	);
	check('and no staging is left', stagingOf(C, nothing.jobRef).length === 0);
	seedProject('game_c');

	// Publish's source: a published snapshot, played from its own files.
	const snapshotId = '20261207T101530Z-3fa9';
	const published = `${SUB.published('acme', 'game_c')}/${snapshotId}/`;
	put(`${published}runtime.json`, JSON.stringify({ config: linesConfig() }));
	put(`${published}deploy/a.png`, 'x');
	const fromSnapshot = { kind: 'snapshot' as const, snapshotId };
	const published1 = await jobs.requestInfoShotCapture(
		C,
		{ source: fromSnapshot, reason: 'publish', userId: null },
		deps,
	);
	const snap = (await published1.submission)!;
	const snapPlay = player.plays.get(snap.jobRef);
	check(
		'a capture of a published snapshot, asked by Publish: playing, the row says which',
		snap.state === 'playing' &&
			same([snap.source, snap.snapshotId, snap.reason], ['snapshot', snapshotId, 'publish']) &&
			snap.draftId === snapshotId,
		snap,
	);
	check(
		'its play reads the snapshot’s own files; only draft.json is staged',
		!!snapPlay &&
			same(stagingOf(C, snap.jobRef), [`${infoShotCapturePrefix(C, snap.jobRef)}draft.json`]),
		stagingOf(C, snap.jobRef),
	);
	await callBack(snap.jobRef, { status: 'finished', report: playOut(snap.jobRef) });
	const snapDone = await store.getInfoShotJob(snap.jobRef);
	check(
		'and lands like any other, leaving the snapshot’s files alone',
		snapDone?.state === 'applied' &&
			snapDone.result?.taken === snapPlay?.put.shots.length &&
			under(published).length === 2,
		snapDone,
	);
	for (const key of under(`${SUB.infoShots('acme', 'game_c')}/`)) bucket.delete(key);
	const missing = await jobs.requestInfoShotCapture(
		C,
		{
			source: { kind: 'snapshot', snapshotId: '20260101T000000Z-0000' },
			reason: 'publish',
			userId: null,
		},
		deps,
	);
	const noSnapshot = (await missing.submission)!;
	check(
		'a snapshot that does not exist ⇒ failed with that reason',
		noSnapshot.state === 'failed' && /snapshot/.test(noSnapshot.error ?? ''),
		noSnapshot,
	);
}

// ── 6. the callback ─────────────────────────────────────────────────────────────────────────────
console.log('6. the callback');
{
	const report = playOut(firstJob, { [MISSED]: 'a wait timed out at step 9 (waitFor)' });
	const good = { status: 'finished', report };
	const rowBefore = JSON.stringify(await store.getInfoShotJob(firstJob));
	const before = bucketState();
	const otherJob = (await store.latestInfoShotJobRow('game_b'))!.jobRef;
	const forged: [string, Parameters<typeof callBack>[2]][] = [
		['no signature header', { signature: null }],
		[
			'a signature by another secret',
			{
				signature: signDraftRequest(
					'other',
					'POST',
					`/api/game-config/info-shots/capture/callback?job=${firstJob}`,
					JSON.stringify({ jobRef: firstJob, ...good }),
				),
			},
		],
		['no bearer token', { token: '' }],
		['a token minted for another job', { token: player.plays.get(otherJob)!.callback.token }],
		['a garbage token', { token: 'v1.9999999999.deadbeef' }],
	];
	for (const [name, forge] of forged) {
		const res = await callBack(firstJob, good, forge);
		check(
			`${name} ⇒ 400 bad_signature`,
			res.status === 400 && res.body.error === 'bad_signature',
			res,
		);
	}
	const wrongUrl = await callBack(firstJob, good, {
		url: `${ORIGIN}/api/game-config/info-shots/capture/callback?job=${otherJob}`,
	});
	check('this job’s token on another job’s URL ⇒ 400', wrongUrl.status === 400, wrongUrl);
	const noJob = await callBack(firstJob, good, {
		url: `${ORIGIN}/api/game-config/info-shots/capture/callback`,
	});
	check('no job in the URL ⇒ 400', noJob.status === 400, noJob);
	const otherBody = await callBack(firstJob, good, {
		raw: JSON.stringify({ jobRef: otherJob, ...good }),
	});
	check(
		'a signed body naming another job ⇒ 400 bad_request',
		otherBody.status === 400 && otherBody.body.error === 'bad_request',
		otherBody,
	);
	const badStatus = await callBack(firstJob, { status: 'running' });
	check('a status that is not an outcome ⇒ 400', badStatus.status === 400, badStatus);
	const notJson = await callBack(firstJob, {}, { raw: 'not json' });
	check('a signed body that is not JSON ⇒ 400', notJson.status === 400, notJson);
	const ghost = `dp_${randomBytes(8).toString('hex')}`;
	const { mintCallbackToken, DRAFT_TOKEN_SCOPE } = await import(
		src('lib/server/director/atlasCallback.ts')
	);
	const unknown = await callBack(ghost, good, {
		token: mintCallbackToken(
			SECRET,
			jobs.infoShotCallbackUrl(ghost),
			600,
			Date.now(),
			DRAFT_TOKEN_SCOPE,
		),
	});
	check(
		'a rightly signed callback for no job ⇒ 404 unknown_job',
		unknown.status === 404 && unknown.body.error === 'unknown_job',
		unknown,
	);
	check(
		'none of those changed the job or a file',
		JSON.stringify(await store.getInfoShotJob(firstJob)) === rowBefore && bucketState() === before,
	);
	delete process.env.DRAFT_PLAYER_SECRET;
	const disabled = await callBack(firstJob, good);
	check('with no secret on the launcher the route is off (503)', disabled.status === 503, disabled);
	process.env.DRAFT_PLAYER_SECRET = SECRET;

	invalidated = [];
	const landed = await callBack(firstJob, good);
	const job = (await store.getInfoShotJob(firstJob))!;
	check(
		'the good callback ⇒ 200 recorded',
		landed.status === 200 && landed.body.recorded === true,
		landed,
	);
	check(
		'the job is applied: all but one taken, that one skipped with the player’s reason',
		job.state === 'applied' &&
			job.finishedAt !== null &&
			job.result?.taken === N - 1 &&
			job.result.unchanged === 0 &&
			same(
				job.result.skipped.map((s) => [s.block, s.reason]),
				[[MISSED, 'a wait timed out at step 9 (waitFor)']],
			),
		job,
	);
	const shots = await shotsOf(A);
	check(
		'the taken pictures are in the project, each a capture at the job’s basis',
		Object.keys(shots).length === N - 1 &&
			Object.values(shots).every((s) => s.source === 'capture' && s.basis === job.basis) &&
			bucket.has(infoShotKey('acme', 'game_a', infoShotAutoKey(PLANNED[0]))),
		shots,
	);
	check('the staging folder is gone', stagingOf(A, firstJob).length === 0);
	check('the project’s runtime bundle cache was dropped', same(invalidated, ['game_a']));

	const settled = bucketState();
	const rowAfter = JSON.stringify(job);
	const redelivered = await callBack(firstJob, good);
	check(
		'a redelivery ⇒ 200 recorded: false',
		redelivered.status === 200 && redelivered.body.recorded === false,
		redelivered,
	);
	const flipped = await callBack(firstJob, { status: 'failed', error: 'late' });
	check('a later "failed" for it does not undo it', flipped.body.recorded === false, flipped);
	check(
		'neither wrote a file or touched the row',
		bucketState() === settled && JSON.stringify(await store.getInfoShotJob(firstJob)) === rowAfter,
	);
	const status = await route('GET', 'game_a');
	check(
		'GET: the job applied, its pictures counted, not stale',
		status.body.job.state === 'applied' &&
			status.body.captured === N - 1 &&
			status.body.stale === false,
		status.body,
	);
	check(
		'which the page reads as "Up to date, 1 skipped"',
		view.infoShotCaptureView(view.infoShotCaptureStatusFrom(status.body), {
			readOnly: false,
			starting: false,
		}).text === 'Up to date, 1 skipped',
	);

	// The other project's play fails on the player.
	const failedPlay = await callBack(otherJob, {
		status: 'failed',
		error: 'no headless shell is installed in this image',
	});
	const failed = (await store.getInfoShotJob(otherJob))!;
	check(
		'a failed play ⇒ the job failed with the player’s reason, staging gone, no picture',
		failedPlay.body.recorded === true &&
			failed.state === 'failed' &&
			/headless shell/.test(failed.error ?? '') &&
			stagingOf(B, otherJob).length === 0 &&
			Object.keys(await shotsOf(B)).length === 0,
		failed,
	);

	// A play that finishes having taken nothing is a failure, with the slots' reasons kept.
	const empty = await startPlaying(B);
	const refusedBoot = 'the game refused to boot: bundle shape invalid';
	const none = playOut(
		empty.jobRef,
		Object.fromEntries(
			player.plays.get(empty.jobRef)!.put.shots.map((s) => [s.block, refusedBoot]),
		),
	);
	await callBack(empty.jobRef, { status: 'finished', report: none });
	const nothing = (await store.getInfoShotJob(empty.jobRef))!;
	check(
		'a finished play with no picture ⇒ failed, the shared reason in the message',
		nothing.state === 'failed' &&
			nothing.error === `No picture was taken: ${refusedBoot}` &&
			nothing.result?.skipped.length === N,
		nothing,
	);

	// A callback before the hand-over is recorded, and one racing another settle, are asked again.
	let release = () => {};
	freeze.hold = new Promise((resolve) => (release = resolve));
	const early = await jobs.requestInfoShotCapture(B, manual, deps);
	const tooSoon = await jobs.completeInfoShotCapture(early.job.jobRef, { status: 'failed' }, deps);
	check(
		'an outcome for a job still queued is not taken',
		!tooSoon.recorded && tooSoon.reason === 'not_playing',
		tooSoon,
	);
	release();
	freeze.hold = null;
	await early.submission;
	const earlyRoute = await callBack(early.job.jobRef, { status: 'finished', report: {} });
	const raced = await jobs.completeInfoShotCapture(early.job.jobRef, { status: 'failed' }, deps);
	check(
		'an empty finished report still settles the job (applied, nothing taken)',
		earlyRoute.body.recorded === true,
		earlyRoute,
	);
	check(
		'and an outcome after it answers finished',
		!raced.recorded && raced.reason === 'finished',
		raced,
	);

	const held = await startPlaying(B);
	await store.claimInfoShotJob(held.jobRef, new Date(clock), new Date(clock - 2 * MIN));
	const second = await callBack(held.jobRef, { status: 'finished', report: playOut(held.jobRef) });
	check(
		'while another settle holds the claim the route answers 503, which the player resends',
		second.status === 503 && second.body.error === 'claimed',
		second,
	);
	check('and nothing was applied by it', Object.keys(await shotsOf(B)).length === 0);
	clock += 3 * MIN;
	const lapsed = await jobs.completeInfoShotCapture(
		held.jobRef,
		{ status: 'finished', report: playOut(held.jobRef) },
		deps,
	);
	check(
		'a claim left by a settle that died lapses, and the next one applies the report',
		lapsed.recorded && lapsed.job.state === 'applied' && lapsed.job.result?.taken === N,
		lapsed,
	);
}

// ── 7. expiry ───────────────────────────────────────────────────────────────────────────────────
console.log('7. expiry');
{
	const job = await startPlaying(C);
	const cancels = asked('POST /cancel');
	clock += 19 * MIN;
	check(
		'at 19 minutes it is still the running job, and still blocks',
		(await jobs.latestInfoShotJob(C, deps))?.state === 'playing' &&
			!(await jobs.requestInfoShotCapture(C, manual, deps)).started,
	);
	check('with its staging in place', stagingOf(C, job.jobRef).length > 0);
	clock += 2 * MIN;
	const expired = await jobs.latestInfoShotJob(C, deps);
	check(
		'past 20 minutes it is expired, with why',
		expired?.jobRef === job.jobRef &&
			expired.state === 'expired' &&
			/20 minutes/.test(expired.error ?? '') &&
			expired.finishedAt !== null,
		expired,
	);
	check('its staging is deleted', stagingOf(C, job.jobRef).length === 0);
	check('the player was told to drop the play', asked('POST /cancel') === cancels + 1);
	const before = bucketState();
	const late = await callBack(job.jobRef, { status: 'finished', report: { slots: [] } });
	check(
		'a callback for the expired job ⇒ 200 recorded: false, nothing written',
		late.status === 200 && late.body.recorded === false && bucketState() === before,
		late,
	);
	check('it stays expired', (await store.getInfoShotJob(job.jobRef))?.state === 'expired');
	const next = await jobs.requestInfoShotCapture(C, manual, deps);
	await next.submission;
	check(
		'and no longer blocks: the next request starts a new job',
		next.started && next.job.jobRef !== job.jobRef,
	);
	await callBack(next.job.jobRef, { status: 'failed', error: 'cancelled' });

	// A job never handed over (its process died in the freeze) is given up on sooner.
	freeze.hold = new Promise(() => {});
	const stuck = await jobs.requestInfoShotCapture(C, manual, deps);
	clock += 4 * MIN;
	check(
		'a queued job at 4 minutes still blocks',
		!(await jobs.requestInfoShotCapture(C, manual, deps)).started,
	);
	clock += 2 * MIN;
	freeze.hold = null;
	const fresh = await jobs.requestInfoShotCapture(C, manual, deps);
	await fresh.submission;
	check(
		'past 5 minutes it is expired by the next request, which starts',
		fresh.started && (await store.getInfoShotJob(stuck.job.jobRef))?.state === 'expired',
		await store.getInfoShotJob(stuck.job.jobRef),
	);
	await callBack(fresh.job.jobRef, { status: 'failed', error: 'cancelled' });
}

// ── 8. the fallback read ────────────────────────────────────────────────────────────────────────
console.log('8. a callback that never came');
{
	const job = await startPlaying(C);
	const reads = () => asked('GET /progress');
	const start = reads();
	await jobs.resumeInfoShotCapture(C, deps);
	check('within the interval the player is not asked', reads() === start);
	clock += 31_000;
	player.progress.set(job.jobRef, { status: 'running' });
	const [one, two] = await Promise.all([
		jobs.resumeInfoShotCapture(C, deps),
		jobs.resumeInfoShotCapture(C, deps),
	]);
	check(
		'past it, two status reads at once ask once',
		reads() === start + 1 && one?.state === 'playing' && two?.state === 'playing',
		reads() - start,
	);
	check(
		'every read of the player is signed',
		!player.calls.some((call) => call.endsWith('UNSIGNED')),
	);
	clock += 31_000;
	player.down = true;
	const unanswered = await jobs.resumeInfoShotCapture(C, deps);
	player.down = false;
	check(
		'a player that does not answer changes nothing',
		unanswered?.state === 'playing' && stagingOf(C, job.jobRef).length > 0,
	);
	clock += 31_000;
	player.progress.set(job.jobRef, { status: 'finished', report: playOut(job.jobRef) });
	const resumed = await jobs.resumeInfoShotCapture(C, deps);
	check(
		'a finished play is settled from /progress: applied, every picture taken',
		resumed?.state === 'applied' &&
			resumed.result?.taken === N &&
			stagingOf(C, job.jobRef).length === 0,
		resumed,
	);
	const callbackAfter = await callBack(job.jobRef, {
		status: 'finished',
		report: playOut(job.jobRef),
	});
	check('the callback arriving after it records nothing', callbackAfter.body.recorded === false);
	for (const key of under(infoShotCapturePrefix(C, job.jobRef))) bucket.delete(key);

	const lost = await startPlaying(C);
	clock += 31_000;
	const gone = await jobs.resumeInfoShotCapture(C, deps);
	check(
		'a player that no longer knows the play ⇒ failed, staging gone',
		gone?.state === 'failed' &&
			/lost the play/.test(gone.error ?? '') &&
			stagingOf(C, lost.jobRef).length === 0,
		gone,
	);

	const failing = await startPlaying(C);
	clock += 31_000;
	player.progress.set(failing.jobRef, { status: 'failed', error: 'cancelled' });
	check(
		'a failed play is settled from /progress too',
		(await jobs.resumeInfoShotCapture(C, deps))?.state === 'failed',
	);
	const idle = reads();
	await jobs.resumeInfoShotCapture(C, deps);
	check('a project with no playing job is never asked about', reads() === idle);
}

// ── 9. stale ────────────────────────────────────────────────────────────────────────────────────
console.log('9. stale pictures');
{
	const fresh = await route('GET', 'game_a');
	check(
		'right after a capture the pictures are not stale',
		fresh.body.stale === false && fresh.body.captured === N - 1,
	);
	put(
		gameConfigDocKey('acme', 'game_a'),
		JSON.stringify({ ...linesConfig(), rtp: 0.5 }),
		'application/json',
	);
	check(
		'a change of the math does not make them stale',
		(await route('GET', 'game_a')).body.stale === false,
	);
	put(`${SUB.symbols('acme', 'game_a')}/symbols.json`, '{"a":2}');
	const moved = await route('GET', 'game_a');
	check('a change of the symbol art does', moved.body.stale === true, moved.body);
	check(
		'which the page reads as "capture again"',
		/capture again/.test(
			view.infoShotCaptureView(view.infoShotCaptureStatusFrom(moved.body), {
				readOnly: false,
				starting: false,
			}).text,
		),
	);
	const post = await route('POST', 'game_a');
	await leaves(post.body.job.jobRef, 'queued');
	const during = await route('GET', 'game_a');
	check(
		'while the recapture plays nothing is called stale',
		during.body.stale === false && during.body.job.state === 'playing',
	);
	const landed = await callBack(post.body.job.jobRef, {
		status: 'finished',
		report: playOut(post.body.job.jobRef),
	});
	const after = await route('GET', 'game_a');
	check(
		'the recapture lands and the pictures are current again',
		landed.body.recorded === true && after.body.stale === false && after.body.captured === N,
		after.body,
	);
	const none = await route('GET', 'game_b');
	put(`${SUB.symbols('acme', 'game_b')}/symbols.json`, '{"a":3}');
	check(
		'a project with captures from an older basis is stale whatever its last job was',
		none.body.captured === N && (await route('GET', 'game_b')).body.stale === true,
	);
	for (const key of under(`${SUB.infoShots('acme', 'game_b')}/`)) bucket.delete(key);
	check(
		'a project with no captured picture has nothing stale',
		(await route('GET', 'game_b')).body.stale === false,
	);
}

// ── 10. the gates, and what an answer carries ───────────────────────────────────────────────────
console.log('10. the gates');
{
	const quiet = async (run: () => Promise<{ status: number }>) => {
		const at = [r2Calls, dbCalls, player.calls.length, scopeAsked];
		const res = await run();
		return {
			status: res.status,
			silent: r2Calls === at[0] && dbCalls === at[1] && player.calls.length === at[2],
			scopeAsked: scopeAsked - at[3],
		};
	};
	for (const method of ['GET', 'POST'] as const) {
		const anon = await quiet(() => route(method, 'game_a', {}));
		check(
			`${method} with no session ⇒ 401, before the project is looked at`,
			anon.status === 401 && anon.silent && anon.scopeAsked === 0,
			anon,
		);
		gate.tool = 403;
		const noTool = await quiet(() => route(method, 'game_a'));
		gate.tool = 0;
		check(
			`${method} without the tool ⇒ 403, nothing read`,
			noTool.status === 403 && noTool.silent && noTool.scopeAsked === 0,
			noTool,
		);
		gate.scope = 1;
		const noProject = await quiet(() => route(method, 'game_a'));
		gate.scope = 0;
		check(
			`${method} for a project out of reach ⇒ 403, nothing read`,
			noProject.status === 403 && noProject.silent && noProject.scopeAsked === 1,
			noProject,
		);
	}
	const running = await route('POST', 'game_a');
	await leaves(running.body.job.jobRef, 'queued');
	const answers = JSON.stringify([running.body, (await route('GET', 'game_a')).body]);
	const token = player.plays.get(running.body.job.jobRef)!.callback.token;
	check(
		'no answer carries the secret, the callback token or a presigned URL',
		!answers.includes(SECRET) && !answers.includes(token) && !/sig=|r2\.test/.test(answers),
	);
	check('nor the client key or who asked', !/acme|requestedBy|clientKey/.test(answers), answers);
	await callBack(running.body.job.jobRef, { status: 'failed', error: 'cancelled' });
}

// ── 11. What Publish asks of the table (§8.3; its behaviour is `check:info-shot-publish`) ────────
console.log("11. Publish's statements");
{
	const snapshotId = '20261207T101530Z-3fa9';
	const scope = C;
	const first = await jobs.requestInfoShotCapture(
		scope,
		{
			source: { kind: 'snapshot', snapshotId },
			reason: 'publish',
			userId: null,
			basis: 'AT-PUBLISH',
		},
		deps,
	);
	check(
		'a basis the caller read is on the row from the start',
		first.started && first.job.basis === 'AT-PUBLISH' && first.job.state === 'queued',
		first.job,
	);
	const playing = (await first.submission)!;
	check(
		"and stays the job's after the hand-over, which read the project's own",
		playing.state === 'playing' && playing.basis === 'AT-PUBLISH',
		[playing.state, playing.basis, playing.error],
	);
	check('the project counts as capturing', (await jobs.capturingProjects()).has('game_c'));
	const newer = '20261207T111111Z-0a0b';
	const newest = '20261207T111111Z-0001';
	/** Who players are on: what a publish that wants the job is checked against. */
	const live = (current: string) =>
		put(
			publishedPointerKey('acme', 'game_c'),
			JSON.stringify({ version: 1, current, snapshots: [{ id: current }] }),
		);
	live(newer);
	check(
		'a publish of other art does not adopt the job',
		(await jobs.adoptInfoShotCapture(scope, playing, newer, 'OTHER-ART')) === false &&
			(await store.getInfoShotJob(playing.jobRef))?.snapshotId === snapshotId,
	);
	check(
		'the statement moves the job only from the snapshot the caller saw it name',
		(await store.retargetInfoShotJob(playing.jobRef, newest, newer, 'AT-PUBLISH')) === null &&
			(await store.getInfoShotJob(playing.jobRef))?.snapshotId === snapshotId,
	);
	const adopted = await jobs.adoptInfoShotCapture(scope, playing, newer, 'AT-PUBLISH');
	const row = await store.getInfoShotJob(playing.jobRef);
	check(
		'one of the same art does: the row names the newer snapshot, and its /progress clock is not reset',
		adopted === true &&
			row?.snapshotId === newer &&
			row.draftId === snapshotId &&
			row.updatedAt.getTime() === playing.updatedAt.getTime(),
		row,
	);
	// Two publishes, the second of which went live last; the first gets here after it. Its id
	// sorts AFTER the live one's (same second, a random suffix): the order is the pointer's.
	live(newest);
	const second = await jobs.adoptInfoShotCapture(scope, playing, newest, 'AT-PUBLISH');
	const late = await jobs.adoptInfoShotCapture(scope, playing, newer, 'AT-PUBLISH');
	check(
		'a publish players have already left cannot take the job back, whatever its id',
		second === true &&
			late === false &&
			newer > newest &&
			(await store.getInfoShotJob(playing.jobRef))?.snapshotId === newest,
		[second, late, (await store.getInfoShotJob(playing.jobRef))?.snapshotId],
	);
	check(
		'a publish that asks again for the snapshot the job already names is told it has it',
		(await jobs.adoptInfoShotCapture(scope, playing, newest, 'AT-PUBLISH')) === true,
	);
	await callBack(playing.jobRef, { status: 'failed', error: 'cancelled' });
	check(
		'a job that has ended is not adopted, and the project no longer counts as capturing',
		(await jobs.adoptInfoShotCapture(scope, playing, newest, 'AT-PUBLISH')) === false &&
			!(await jobs.capturingProjects()).has('game_c'),
	);
	const byHand = await startPlaying(C);
	check(
		'a capture started in /config is never adopted',
		(await jobs.adoptInfoShotCapture(scope, byHand, newer, byHand.basis ?? '')) === false &&
			(await store.getInfoShotJob(byHand.jobRef))?.snapshotId === null,
	);
	await callBack(byHand.jobRef, { status: 'failed', error: 'cancelled' });
}

// ── 12. A settle's claim ────────────────────────────────────────────────────────────────────────
console.log("12. a settle's claim");
{
	// The callback arrives just before the ceiling, and is applying when a status read passes it.
	const job = await startPlaying(C);
	const report = playOut(job.jobRef);
	clock += 19 * MIN + 50_000;
	const applying = holdPoint();
	holdNextStagedRead(applying);
	const settle = jobs.completeInfoShotCapture(job.jobRef, { status: 'finished', report }, deps);
	await applying.reached;
	clock += 20_000;
	const atCeiling = await jobs.latestInfoShotJob(C, deps);
	check(
		'a job a settle is applying is not expired at its ceiling, and keeps its staging',
		atCeiling?.state === 'playing' && stagingOf(C, job.jobRef).length > 0,
		atCeiling?.state,
	);
	clock += 31_000;
	player.progress.delete(job.jobRef);
	const resumed = await quietly(() => jobs.resumeInfoShotCapture(C, deps));
	check(
		'nor failed as lost by a /progress read the player answers "unknown" to',
		resumed?.state === 'playing' && stagingOf(C, job.jobRef).length > 0,
		resumed?.state,
	);
	applying.open();
	const landed = await settle;
	check(
		'the settle then lands whole: applied, every picture stored',
		landed.recorded &&
			landed.job.state === 'applied' &&
			landed.job.result?.taken === N &&
			Object.keys(await shotsOf(C)).length === N,
		landed,
	);

	// A settle that died (its claim lapses) no longer protects the job.
	const dead = await startPlaying(C);
	const deadReport = playOut(dead.jobRef);
	const never = holdPoint();
	holdNextStagedRead(never);
	const died = jobs.completeInfoShotCapture(
		dead.jobRef,
		{ status: 'finished', report: deadReport },
		deps,
	);
	await never.reached;
	clock += 21 * MIN;
	const expired = await jobs.latestInfoShotJob(C, deps);
	check(
		'a job whose settle died is expired at its ceiling once the claim has lapsed',
		expired?.state === 'expired' && stagingOf(C, dead.jobRef).length === 0,
		expired?.state,
	);
	never.open();
	const tooLate = await died;
	check(
		'and what that settle does when it wakes ends nothing',
		tooLate.recorded === false && (await store.getInfoShotJob(dead.jobRef))?.state === 'expired',
		tooLate,
	);

	// Two settles: the first outlives its claim, the second takes the job and is still applying.
	const twice = await startPlaying(C);
	const twiceReport = playOut(twice.jobRef);
	const first = holdPoint();
	holdNextStagedRead(first);
	const slow = jobs.completeInfoShotCapture(
		twice.jobRef,
		{ status: 'finished', report: twiceReport },
		deps,
	);
	await first.reached;
	clock += 3 * MIN;
	const second = holdPoint();
	holdNextStagedRead(second);
	const taker = jobs.completeInfoShotCapture(
		twice.jobRef,
		{ status: 'finished', report: twiceReport },
		deps,
	);
	await second.reached;
	const takersClaim = (await store.getInfoShotJob(twice.jobRef))?.claimedAt?.getTime();
	first.open();
	const outlived = await slow;
	const between = await store.getInfoShotJob(twice.jobRef);
	check(
		'a settle that outlived its claim cannot end the job another settle has taken',
		outlived.recorded === false &&
			between?.state === 'playing' &&
			between.claimedAt?.getTime() === takersClaim,
		[outlived, between?.state],
	);
	second.open();
	const took = await taker;
	check(
		'the one that holds the claim ends it',
		took.recorded && took.job.state === 'applied',
		took,
	);

	// The same, with the first settle failing: giving its claim back must not free the other's.
	const thrice = await startPlaying(C);
	const thriceReport = playOut(thrice.jobRef);
	const failing = holdPoint();
	holdNextStagedRead(failing);
	const fails = jobs.completeInfoShotCapture(
		thrice.jobRef,
		{ status: 'finished', report: thriceReport },
		deps,
	);
	await failing.reached;
	clock += 3 * MIN;
	const holding = holdPoint();
	holdNextStagedRead(holding);
	const holder = jobs.completeInfoShotCapture(
		thrice.jobRef,
		{ status: 'finished', report: thriceReport },
		deps,
	);
	await holding.reached;
	const holdersClaim = (await store.getInfoShotJob(thrice.jobRef))?.claimedAt?.getTime();
	r2.failPut = (key) => key.includes('/info-shots/auto-');
	failing.open();
	const threw = await fails.then(
		() => false,
		() => true,
	);
	r2.failPut = null;
	check(
		"a settle that fails after its claim was taken gives back nothing of the other's",
		threw && (await store.getInfoShotJob(thrice.jobRef))?.claimedAt?.getTime() === holdersClaim,
		[threw, (await store.getInfoShotJob(thrice.jobRef))?.claimedAt],
	);
	holding.open();
	check('and that one ends the job', (await holder).recorded === true);
}

// ── 13. A play that answers nothing, and a hand-over half made ──────────────────────────────────
console.log('13. an old capture service, and a hand-over half made');
{
	const job = await startPlaying(C);
	const old = await callBack(job.jobRef, { status: 'finished', report: { screens: [] } });
	const row = await store.getInfoShotJob(job.jobRef);
	check(
		'a finished play that reports on no slot fails, and says the service is probably an old build',
		old.body.recorded === true &&
			row?.state === 'failed' &&
			row.slots === N &&
			row.result === null &&
			/old build/.test(row.error ?? '') &&
			/redeploy/i.test(row.error ?? ''),
		row,
	);
	check('its staging is deleted', stagingOf(C, job.jobRef).length === 0);

	const bounded = await startPlaying(C);
	check('the hand-over waits a bounded time for the player', player.playBounded === true);
	await callBack(bounded.jobRef, { status: 'failed', error: 'cancelled' });

	// The player took the play; the row could not be marked.
	table.markFails = 1;
	const retried = await startPlaying(C);
	check(
		'a mark that fails once is tried again: the job is playing',
		retried.state === 'playing' && table.markFails === 0,
		retried.state,
	);
	await callBack(retried.jobRef, { status: 'failed', error: 'cancelled' });
	const cancels = asked('POST /cancel');
	table.markFails = 2;
	const asking = await jobs.requestInfoShotCapture(C, manual, deps);
	await quietly(async () => void (await asking.submission));
	await new Promise((resolve) => setTimeout(resolve, 20));
	const unmarked = await store.getInfoShotJob(asking.job.jobRef);
	check(
		'one that keeps failing drops the play: failed with why, no staging, the player told',
		unmarked?.state === 'failed' &&
			/could not be recorded/.test(unmarked.error ?? '') &&
			stagingOf(C, asking.job.jobRef).length === 0 &&
			asked('POST /cancel') === cancels + 1,
		[unmarked?.state, unmarked?.error, asked('POST /cancel') - cancels],
	);
	check(
		'and the project is free for the next capture',
		(await jobs.requestInfoShotCapture(C, manual, deps)).started === true,
	);
	const again = await jobs.latestInfoShotJob(C, deps);
	await leaves(again!.jobRef, 'queued');
	await callBack(again!.jobRef, { status: 'failed', error: 'cancelled' });

	// A submit whose answer was lost may have reached the player: it is told to drop the play.
	const before = asked('POST /cancel');
	player.down = true;
	const lost = await quietly(() => startPlaying(C));
	await new Promise((resolve) => setTimeout(resolve, 20));
	player.down = false;
	check(
		'a /play that did not answer is followed by a /cancel',
		lost.state === 'failed' && asked('POST /cancel') === before + 1,
		[lost.state, asked('POST /cancel') - before],
	);
}

// ── 14. An author deletes a captured picture while a capture lands on it ────────────────────────
console.log('14. a picture deleted while a capture lands on it');
{
	const KEY = infoShotAutoKey(PLANNED[0]);
	const objectKey = infoShotKey('acme', 'game_d', KEY);
	const indexKey = infoShotsIndexKey('acme', 'game_d');
	const consistent = async () => {
		const listed = KEY in (await shotsOf(D));
		return { listed, stored: bucket.has(objectKey), ok: listed === bucket.has(objectKey) };
	};
	const first = await startPlaying(D);
	await callBack(first.jobRef, { status: 'finished', report: playOut(first.jobRef) });
	check('the project holds the picture', (await consistent()).listed === true);

	// The capture has put its file; the delete runs whole before the capture writes its entry.
	const second = await startPlaying(D);
	const report = playOut(second.jobRef);
	let deleted: unknown = null;
	r2.before = async (op, key) => {
		if (op !== 'putObjectText' || key !== indexKey) return;
		r2.before = null;
		deleted = await removeInfoShot('acme', 'game_d', KEY);
	};
	const landed = await callBack(second.jobRef, { status: 'finished', report });
	const afterFirst = await consistent();
	check(
		'deleted between the file and the entry: the index names it, and the file is there',
		landed.body.recorded === true &&
			Array.isArray(deleted) &&
			afterFirst.listed &&
			afterFirst.stored,
		afterFirst,
	);
	check(
		'the job says it took every picture',
		(await store.getInfoShotJob(second.jobRef))?.result?.taken === N,
	);

	// The delete has removed the entry; the capture lands whole before the delete takes the file.
	const third = await startPlaying(D);
	const thirdReport = playOut(third.jobRef);
	let settled: { body: { recorded?: boolean } } | null = null;
	r2.before = async (op, key) => {
		if (op !== 'deleteObject' || key !== objectKey) return;
		r2.before = null;
		settled = await callBack(third.jobRef, { status: 'finished', report: thirdReport });
	};
	await removeInfoShot('acme', 'game_d', KEY);
	const afterSecond = await consistent();
	check(
		'landed between the entry and the file: the index does not name a file that is gone',
		(settled as { body: { recorded?: boolean } } | null)?.body.recorded === true &&
			afterSecond.ok &&
			!afterSecond.listed,
		afterSecond,
	);
	check(
		'every other picture of that capture is listed and stored',
		PLANNED.slice(1).every(
			(block) =>
				bucket.has(infoShotKey('acme', 'game_d', infoShotAutoKey(block))) &&
				infoShotAutoKey(block) in JSON.parse(text(indexKey)).shots,
		),
	);
}

console.log(`\n${checks} checks, ${failures} failed`);
process.exit(failures ? 1 : 0);
