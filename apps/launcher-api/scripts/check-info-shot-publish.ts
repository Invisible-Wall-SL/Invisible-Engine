/**
 * PUBLISH AND THE FEATURE PICTURES (`docs/design/game-info-pages.md` §8.3), over the REAL
 * `publishGame.ts`, `infoShotPublish.ts`, `infoShotsRestage.ts`, `infoShotJobs.ts`,
 * `infoShotPlay.ts`, `publishedRuntime.ts`, `infoShotsExport.ts`, the test-server manifest, the
 * player's callback route, the player boot routes (`/api/editor/runtime`, `/api/published/f/…`)
 * and Game Maker's status route:
 *
 *   pnpm --filter launcher-api check:info-shot-publish   (chained from the root `check:game-info`)
 *
 * Replaced at their boundaries: R2 (in memory; an object's ETag is the MD5 of its bytes, as R2's
 * is, and a server-side copy keeps it), the `info_shot_jobs` table (an in-memory twin of
 * `infoShotJobsStore.ts`; its statements are proven by `check:info-shot-jobs`), the draft player
 * (a `fetch` that verifies each signature, and can be made to never answer), the assemble (it
 * writes a small `deploy/` tree and runs the REAL info-shots export), the sound and flow checks,
 * the project and game rows, and the two session gates.
 *
 * Pinned:
 *  1. the decision, pure: fresh / missing / stale, and a rule the last play could not picture is
 *     not asked for again on the same art; what Game Maker says of each state;
 *  2. parity: with no capture service a publish writes what a publish that looks at no picture
 *     writes, byte for byte, and touches no job and no player; an unsupported kind the same;
 *  3. publish never waits: a player that never answers `/play`, one that is down, and an old job
 *     whose `/cancel` is never answered each leave the publish answering at once;
 *  4. missing ⇒ exactly one capture, of the snapshot; when it lands the published game gets the
 *     pictures as a NEW snapshot that is the old one's files plus them, and nothing else is
 *     written; a returning player is not told 304; the pictures are not stale against the project;
 *  5. no loop: the re-stage starts no capture, and the next publish of the same art starts none;
 *  6. the re-stage is safe to repeat, and a settle that failed half-way is tried again by the
 *     player's next delivery without leaving a second snapshot;
 *  7. a snapshot players have left (a rollback, a publish of other art) is not re-staged;
 *  8. a publish of the same art that finds the capture running adopts it: its own snapshot gets
 *     the pictures;
 *  9. stale ⇒ exactly one, and art edited while the snapshot assembled reads as stale after it;
 * 10. a capture started in `/config` is attached to, never doubled, and re-stages nothing;
 * 11. "Use captured pictures" off, and a game with no rule to picture, start none;
 * 12. a play that failed is tried again by the next publish; one that ran and took nothing is not;
 * 13. nobody opens anything: the job expires at its ceiling, leaves no staging, and the next
 *     publish starts another; while Game Maker is open its status read settles a lost callback;
 * 14. a capture that cannot be queued is said in the publish's answer and fails nothing;
 * 15. Game Maker's status route refuses without the tool or the project, and answers no secret.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { error, isHttpError } from '@sveltejs/kit';
import sharp from 'sharp';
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
const CLIENT = 'acme';
process.env.ORIGIN = ORIGIN;
const service = (on: boolean) => {
	if (on) {
		process.env.DRAFT_PLAYER_URL = PLAYER;
		process.env.DRAFT_PLAYER_SECRET = SECRET;
	} else {
		delete process.env.DRAFT_PLAYER_URL;
		delete process.env.DRAFT_PLAYER_SECRET;
	}
};
process.env.INFO_SHOT_PUBLISH_CAPTURE = '1';
service(true);

// ── In-memory R2: ETag = MD5 of the bytes, kept by a server-side copy ───────────────────────────
interface Stored {
	body: Uint8Array;
	contentType: string;
	md5: string;
}
const bucket = new Map<string, Stored>();
let r2Calls = 0;
const stored = (body: Uint8Array, contentType: string): Stored => ({
	body,
	contentType,
	md5: createHash('md5').update(body).digest('hex'),
});
const quoted = (o: Stored) => `"${o.md5}"`;
const under = (prefix: string) => [...bucket.keys()].filter((k) => k.startsWith(prefix)).sort();
const text = (key: string) => new TextDecoder().decode(bucket.get(key)?.body);
const put = (key: string, body: string | Uint8Array, contentType = 'application/octet-stream') =>
	void bucket.set(
		key,
		stored(typeof body === 'string' ? new TextEncoder().encode(body) : body, contentType),
	);
/** Every object and its bytes' hash: equal before and after ⇔ nothing was written or deleted. */
const bucketState = () => new Map([...bucket.entries()].map(([k, v]) => [k, v.md5]));
/** The keys that were added, changed or removed between two states. */
function changedKeys(before: Map<string, string>, after = bucketState()): string[] {
	const keys = new Set([...before.keys(), ...after.keys()]);
	return [...keys].filter((key) => before.get(key) !== after.get(key)).sort();
}

const realR2 = await import(src('lib/server/r2.ts'));
type Cond = { ifMatch?: string; ifNoneMatch?: string } | undefined;
const write = (key: string, body: Uint8Array, contentType: string, cond: Cond) => {
	const fail = r2.failWrite?.(key);
	if (fail === 'refused') throw new Error('fixture: R2 refused the write');
	const current = bucket.get(key);
	if (cond?.ifNoneMatch === '*' && current) throw new realR2.ConflictError(key);
	if (cond?.ifMatch && (!current || quoted(current) !== cond.ifMatch)) {
		throw new realR2.ConflictError(key);
	}
	const next = stored(body, contentType);
	bucket.set(key, next);
	if (fail === 'answer lost') throw new Error('fixture: the write landed and its answer was lost');
	return quoted(next);
};
const r2 = {
	/** While set, a copy to a key it accepts throws: R2 failing half-way through a re-stage. */
	failCopy: null as ((dest: string) => boolean) | null,
	/** While set, reading this key throws. */
	failRead: '',
	/** While it names a way to fail for a key, a write to that key fails that way. */
	failWrite: null as ((key: string) => 'refused' | 'answer lost' | null) | null,
	/** Run once, before the next server-side copy into a published snapshot. */
	beforeCopy: null as (() => Promise<unknown>) | null,
	/** Run before every server-side copy: where a fixture changes a source under a copier. */
	onCopy: null as ((from: string, to: string) => Promise<void> | void) | null,
	/** Run before an operation on a key: where a fixture holds one writer and lets another in. */
	before: null as ((op: string, key: string) => Promise<void> | void) | null,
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
					if (key === r2.failRead) throw new Error('fixture: R2 did not answer');
					const o = bucket.get(key);
					return o ? { text: text(key), etag: quoted(o) } : null;
				},
				getObjectBytes: async (key: string) => {
					await r2.before?.('getObjectBytes', key);
					const o = bucket.get(key);
					return o ? { body: o.body, contentType: o.contentType, etag: quoted(o) } : null;
				},
				getObjectStream: async (key: string) => {
					const o = bucket.get(key);
					return o ? { body: new Response(o.body).body!, contentLength: o.body.length } : null;
				},
				putObjectText: async (key: string, body: string, contentType: string, cond: Cond) =>
					write(key, new TextEncoder().encode(body), contentType, cond),
				putObjectBytes: async (key: string, body: Uint8Array, contentType: string, cond: Cond) =>
					write(key, body, contentType, cond),
				copyObject: async (from: string, to: string, contentType?: string, sourceEtag?: string) => {
					if (r2.failCopy?.(to)) throw new Error('fixture: R2 refused the copy');
					if (r2.beforeCopy && to.includes('/published/')) {
						const run = r2.beforeCopy;
						r2.beforeCopy = null;
						await run();
					}
					await r2.onCopy?.(from, to);
					const o = bucket.get(from);
					if (!o || (sourceEtag && quoted(o) !== sourceEtag)) return false;
					bucket.set(to, { ...o, contentType: contentType ?? o.contentType });
					return true;
				},
				deleteObject: async (key: string) => void bucket.delete(key),
				deleteObjects: async (keys: string[]) => keys.forEach((key) => bucket.delete(key)),
				listAllKeys: async (prefix: string) => under(prefix),
				listAllObjects: async (prefix: string) => {
					await r2.before?.('listAllObjects', prefix);
					return under(prefix).map((key) => {
						const o = bucket.get(key)!;
						return { key, size: o.body.length, lastModified: 0, etag: o.md5 };
					});
				},
				listObjects: async (prefix: string) => {
					const prefixes = new Set<string>();
					const keys: string[] = [];
					for (const key of under(prefix)) {
						const rest = key.slice(prefix.length);
						const slash = rest.indexOf('/');
						if (slash === -1) keys.push(key);
						else prefixes.add(prefix + rest.slice(0, slash + 1));
					}
					return { keys, prefixes: [...prefixes] };
				},
				headObject: async (key: string) => {
					const o = bucket.get(key);
					return o ? { etag: quoted(o), size: o.body.length, lastModified: 0 } : null;
				},
				objectExists: async (key: string) => bucket.has(key),
				presignGet: async (key: string) => `https://r2.test/get/${key}?sig=g`,
				presignPut: async (key: string, contentType: string) =>
					`https://r2.test/put/${key}?sig=p&type=${encodeURIComponent(contentType)}`,
			},
			() => (r2Calls += 1),
		),
	},
});

// ── The table: an in-memory twin of `infoShotJobsStore.ts` ──────────────────────────────────────
let dbCalls = 0;
const { isInfoShotJobActive } = await import(src('lib/infoShotCapture.ts'));
const rows = new Map<string, InfoShotJob>();
const table = {
	insertFails: false,
	/** Run once before the next insert: another request's job taking the project's one slot. */
	beforeInsert: null as (() => Promise<void> | void) | null,
	/** While set, ending a job and giving a claim back both throw: the process dying mid-settle. */
	down: false,
};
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
		if (table.insertFails) throw new Error('fixture: the database did not answer');
		const first = table.beforeInsert;
		table.beforeInsert = null;
		await first?.();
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
	markInfoShotJobPlaying: async (jobRef, play, now) =>
		move(jobRef, (job) => job.state === 'queued', { ...play, state: 'playing', updatedAt: now }),
	claimInfoShotJob: async (jobRef, now, lapsedBefore) =>
		move(
			jobRef,
			(job) => job.state === 'playing' && (!job.claimedAt || job.claimedAt < lapsedBefore),
			{ claimedAt: now, updatedAt: now },
		),
	finishInfoShotJob: async (jobRef, end, now, hold) => {
		if (table.down) throw new Error('fixture: the database did not answer');
		return move(
			jobRef,
			(job) =>
				isInfoShotJobActive(job.state) &&
				(!hold ||
					(job.claimedAt?.getTime() === hold.claimedAt.getTime() &&
						(hold.snapshotId === undefined || job.snapshotId === hold.snapshotId))),
			{ ...end, updatedAt: now, finishedAt: now },
		);
	},
	releaseInfoShotJob: async (jobRef, now, claimedAt) => {
		if (table.down) throw new Error('fixture: the database did not answer');
		move(
			jobRef,
			(job) => job.state === 'playing' && job.claimedAt?.getTime() === claimedAt.getTime(),
			{ claimedAt: null, updatedAt: now },
		);
	},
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
};
mock.module(src('lib/server/infoShotJobsStore.ts'), {
	namedExports: counted(twin as unknown as Record<string, () => unknown>, () => (dbCalls += 1)),
});
const jobsOf = (projectKey: string) =>
	[...rows.values()]
		.filter((job) => job.projectKey === projectKey)
		.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
/** Wait until `jobRef` has left `state` (the hand-over runs after the publish answered). */
async function leaves(jobRef: string, state: string): Promise<InfoShotJob> {
	for (let i = 0; i < 400; i++) {
		const job = rows.get(jobRef);
		if (job && job.state !== state) return { ...job };
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
	throw new Error(`fixture: ${jobRef} never left ${state}`);
}
async function until(what: string, ok: () => boolean): Promise<void> {
	for (let i = 0; i < 400; i++) {
		if (ok()) return;
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
	throw new Error(`fixture: never saw ${what}`);
}

// ── Rows, gates and everything a publish reads that is not its subject ──────────────────────────
const KINDS: Record<string, string> = {};
const realProjects = await import(src('lib/server/projects.ts'));
mock.module(src('lib/server/projects.ts'), {
	namedExports: {
		...realProjects,
		projectGameType: async (key: string) => KINDS[key] ?? 'lines',
		projectClientKey: async () => CLIENT,
		projectName: async (key: string) => `Game ${key}`,
		getOrMintReadToken: async (key: string) => `tok-${key}`,
		projectAllowsRead: async (key: string, token: string) => token === `tok-${key}`,
		projectReadClient: async (key: string, token: string) =>
			token === `tok-${key}` ? CLIENT : null,
	},
});
const GAMES = new Map<string, string>();
const realGames = await import(src('lib/server/games.ts'));
mock.module(src('lib/server/games.ts'), {
	namedExports: {
		...realGames,
		gameExists: async (key: string) => GAMES.has(key),
		getGame: async (key: string) =>
			GAMES.has(key) ? { key, url: GAMES.get(key)!, name: key, projectKey: key } : undefined,
		deleteGame: async (key: string) => void GAMES.delete(key),
		createGame: async (key: string, _name: string, url: string) => void GAMES.set(key, url),
		setGameUrl: async (key: string, url: string) => void GAMES.set(key, url),
		renameGame: async () => undefined,
		setGameProject: async () => undefined,
	},
});
mock.module(src('lib/server/soundPublishCheck.ts'), {
	namedExports: {
		checkSoundsForPublish: async () => ({
			unapproved: [],
			licences: { total: 0, approved: 0, byLicence: {} },
		}),
	},
});
const realFlow = await import(src('lib/server/flowV2Validation.ts'));
mock.module(src('lib/server/flowV2Validation.ts'), {
	namedExports: {
		...realFlow,
		checkFlowV2ForPublish: async () => ({ status: 'absent' }),
		checkShippedFlowV2: async () => ({ status: 'absent' }),
		flowGateRefusal: () => null,
		flowScreensMissing: () => [],
	},
});
const realBugs = await import(src('lib/server/bugReportsStore.ts'));
mock.module(src('lib/server/bugReportsStore.ts'), {
	namedExports: { ...realBugs, resolveFixedBugs: async () => undefined },
});
let refreshes = 0;
const refresh = {
	/** Awaited once by the next refresh: a publish held between its commit and its decision. */
	hold: null as (() => Promise<void>) | null,
};
mock.module(src('lib/server/testServerRefresh.ts'), {
	namedExports: {
		postTestServerRefresh: async () => {
			refreshes += 1;
			const hold = refresh.hold;
			refresh.hold = null;
			await hold?.();
			return new Response(null, { status: 202 });
		},
	},
});
const realSettings = await import(src('lib/server/appSettings.ts'));
mock.module(src('lib/server/appSettings.ts'), {
	namedExports: { ...realSettings, getDeployToken: async () => 'DEPLOY' },
});
const realCache = await import(src('lib/server/runtimeBundleCache.ts'));
mock.module(src('lib/server/runtimeBundleCache.ts'), {
	namedExports: { ...realCache, invalidateRuntimeBundle: () => undefined },
});
const USER = { id: 'publisher-1', role: 'developer', email: 'publisher@fixture.test' };
const gate = { tool: 0, scope: 0 };
let scopeAsked = 0;
const realHttp = await import(src('lib/server/http.ts'));
mock.module(src('lib/server/http.ts'), {
	namedExports: {
		...realHttp,
		requireTool: async (locals: { user?: typeof USER }, tool: string) => {
			if (gate.tool) throw error(gate.tool, `refused by the ${tool} gate`);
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
			return { clientKey: CLIENT, projectKey: project };
		},
	},
});
const realFreeze = await import(src('lib/server/draftFreeze.ts'));
mock.module(src('lib/server/draftFreeze.ts'), {
	namedExports: {
		...realFreeze,
		freezeDraft: async (input: { prefix: string; draftId: string; runtime: unknown }) => {
			put(`${input.prefix}deploy/a.png`, 'x');
			put(`${input.prefix}draft.json`, JSON.stringify({ draftId: input.draftId }));
			put(`${input.prefix}runtime.json`, '{}');
			return {
				meta: {
					draftId: input.draftId,
					runtime: input.runtime,
					contract: { protocol: 'lines', grid: { reels: 5 } },
				},
			};
		},
	},
});

// ── The assemble: a small deploy tree, and the REAL info-shots export ───────────────────────────
const { SUB, gameConfigDocKey, infoShotKey, infoShotsIndexKey, publishedPointerKey } = await import(
	src('lib/server/projectPaths.ts')
);
const assemble = {
	calls: 0,
	/** Run once, while a snapshot is being assembled, after its export read the project's images:
	 *  an author saving meanwhile, or a capture landing. */
	during: null as (() => Promise<unknown> | void) | null,
};
{
	const rel = 'lib/server/runtimeBundle.ts';
	const all: Record<string, unknown> = {};
	const source = readFileSync(new URL(`../src/${rel}`, import.meta.url), 'utf8');
	for (const m of source.matchAll(/^export (?:async )?(?:function\*?|class|const|let) (\w+)/gm)) {
		all[m[1]] = () => {
			throw new Error(`fixture: ${rel} ${m[1]} is not faked`);
		};
	}
	mock.module(src(rel), {
		namedExports: {
			...all,
			buildRuntimeBundle: async (projectKey: string) => {
				assemble.calls += 1;
				const { exportInfoShots } = await import(src('lib/server/infoShotsExport.ts'));
				const { loadGameConfigDoc } = await import(src('lib/server/gameConfigStorage.ts'));
				const deploy = `${SUB.deploy(CLIENT, projectKey)}/`;
				const art = text(`${SUB.symbols(CLIENT, projectKey)}/symbols.json`);
				put(`${deploy}editor-art/board.json`, `{"board":${art}}`, 'application/json');
				put(`${deploy}editor-symbols/symbols.json`, art, 'application/json');
				put(`${deploy}_pages/page-1.webp`, `page of ${art}`, 'image/webp');
				const exported = await exportInfoShots(CLIENT, projectKey);
				const config = await loadGameConfigDoc(CLIENT, projectKey);
				const during = assemble.during;
				assemble.during = null;
				await during?.();
				return {
					config,
					symbols: { map: {}, index: {} },
					doc: { scenes: [] },
					componentDefs: {},
					editorArt: { spinesMissing: [] },
					...(Object.keys(exported.shots).length ? { infoShots: exported.shots } : {}),
				};
			},
		},
	});
}

// ── The draft player ────────────────────────────────────────────────────────────────────────────
const { SIGNATURE_HEADER, signDraftRequest, verifyDraftRequest } = await import(
	src('lib/server/director/draftSigning.ts')
);
interface PlayBody {
	jobRef: string;
	mode: string;
	draft: { files: { path: string; url: string }[] };
	put: { shots: { scenario: string; screen: string; block: string; key: string; url: string }[] };
	callback: { url: string; token: string };
}
const player = {
	calls: [] as string[],
	plays: new Map<string, PlayBody>(),
	progress: new Map<string, { status: string; report?: unknown; error?: string }>(),
	/** The player throws: it is not there. */
	down: false,
	/** The player takes the request and never answers it. */
	silent: false,
};
const never = new Promise<Response>(() => undefined);
globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
	const url = new URL(String(input));
	if (url.origin !== PLAYER) throw new Error(`fixture: fetch reached ${url.origin}`);
	const method = init?.method ?? 'GET';
	const body = typeof init?.body === 'string' ? init.body : '';
	const signature = (init?.headers as Record<string, string> | undefined)?.[SIGNATURE_HEADER];
	const signed = verifyDraftRequest(SECRET, method, url.pathname + url.search, body, signature);
	player.calls.push(`${method} ${url.pathname}${signed ? '' : ' UNSIGNED'}`);
	if (player.down) throw new Error('the player does not answer');
	if (player.silent) return never;
	if (!signed) return new Response('{}', { status: 401 });
	if (url.pathname === '/play') {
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
const asked = (what: string) => player.calls.filter((call) => call === what).length;

const { normalizeGameConfigDoc, resolveGameInfo, HARVEST_INFO_CTX, infoShotAutoKey } =
	await import('game-config');
const { setBlockHidden, setBlockPicture, setInfoAutoShots } = await import(
	src('routes/(app)/config/gameInfoDoc.ts')
);
const view = await import(src('lib/infoShotCapture.ts'));
const jobs = await import(src('lib/server/infoShotJobs.ts'));
const { infoShotBasis, infoShotCapturePrefix, planInfoShotSlots } = await import(
	src('lib/server/infoShotPlay.ts')
);
const { loadInfoShots } = await import(src('lib/server/infoShotsStorage.ts'));
const { restageInfoShots } = await import(src('lib/server/infoShotsRestage.ts'));
const pub = await import(src('lib/server/publishedRuntime.ts'));
const { publishGame } = await import(src('lib/server/publishGame.ts'));
const { TEST_SERVER_MANIFEST_KEY } = await import(src('lib/server/testServerManifest.ts'));
const callbackRoute = await import(
	src('routes/api/game-config/info-shots/capture/callback/+server.ts')
);
const makerRoute = await import(src('routes/api/game-maker/feature-pictures/+server.ts'));
const runtimeRoute = await import(src('routes/api/editor/runtime/+server.ts'));
const assetRoute = await import(
	src('routes/api/published/f/[token]/[project]/[snapshot]/[...rel]/+server.ts')
);

// ── A project, a publish, a play ────────────────────────────────────────────────────────────────
const linesConfig = () =>
	normalizeGameConfigDoc(
		JSON.parse(
			readFileSync(new URL('../src/lib/data/gameConfig/lines.json', import.meta.url), 'utf8'),
		),
	);
const symbolsKey = (projectKey: string) => `${SUB.symbols(CLIENT, projectKey)}/symbols.json`;
function seedProject(projectKey: string, config: unknown = linesConfig(), kind = 'lines'): void {
	KINDS[projectKey] = kind;
	put(gameConfigDocKey(CLIENT, projectKey), JSON.stringify(config), 'application/json');
	put(symbolsKey(projectKey), '{"art":1}');
	put(`${SUB.editor(CLIENT, projectKey)}/scenes.json`, '{"a":1}');
	put(`${SUB.manifests(CLIENT, projectKey)}/atlas.json`, '{"v":1}');
}
/** The author changes the game's art: what a picture's basis is made of. */
const editArt = (projectKey: string, art: number) =>
	put(symbolsKey(projectKey), JSON.stringify({ art }));
put(
	'test_server/_runtime/lines/current.json',
	JSON.stringify({ runtimeId: 'lines', version: '1.2.3', commit: 'abc' }),
);
put('test_server/_runtime/lines@1.2.3/index.html', '<html>');
put(
	'test_server/_runtime/arcade/current.json',
	JSON.stringify({ runtimeId: 'arcade', version: '1.0.0', commit: 'abc' }),
);

const scopeOf = (projectKey: string) => ({ clientKey: CLIENT, projectKey });
const MIN = 60_000;
interface Published {
	snapshot: { id: string };
	featurePictures?: {
		state: string;
		jobRef?: string;
		why?: string;
		captured?: number;
		message?: string;
	};
	url: string;
}
const publish = (projectKey: string, options: Record<string, unknown> = {}): Promise<Published> =>
	publishGame(projectKey, ORIGIN, { by: USER.email, userId: USER.id, ...options });
interface Meta {
	id: string;
	infoShotsOf?: string;
	createdAt: string;
	by: string | null;
}
/** The project's published pointer, and the snapshot players are on (`live`). */
const pointerOf = async (projectKey: string) => {
	const pointer = JSON.parse(text(publishedPointerKey(CLIENT, projectKey))) as {
		current: string;
		snapshots: Meta[];
	};
	return { ...pointer, live: pointer.snapshots.find((s) => s.id === pointer.current) };
};
const snapshotPrefix = (projectKey: string, id: string) =>
	`${SUB.published(CLIENT, projectKey)}/${id}/`;
/** A snapshot's frozen files, deploy-relative, each with its bytes' hash. */
const filesOf = (projectKey: string, id: string) => {
	const prefix = `${snapshotPrefix(projectKey, id)}deploy/`;
	return new Map(under(prefix).map((key) => [key.slice(prefix.length), bucket.get(key)!.md5]));
};
const bundleOf = (projectKey: string, id: string) =>
	JSON.parse(text(`${snapshotPrefix(projectKey, id)}runtime.json`)) as Record<string, unknown>;

const PLANNED: string[] = planInfoShotSlots('lines', {
	contract: { protocol: 'lines' },
	config: linesConfig(),
}).slots.map((slot: { block: string }) => slot.block);
const N = PLANNED.length;
check('a default lines game is asked for several pictures', N >= 3, PLANNED);

/** A picture of the game's art as it is at `revision`: a different file for different art. */
const webp = async (revision: number): Promise<Uint8Array> =>
	new Uint8Array(
		await sharp({
			create: { width: 4, height: 3, channels: 3, background: { r: revision * 40, g: 90, b: 30 } },
		})
			.webp({ lossless: true })
			.toBuffer(),
	);
/** What the player does with a `/play`: PUT a picture for every slot but `failing`, and report. */
async function playOut(jobRef: string, revision: number, failing: Record<string, string> = {}) {
	const play = player.plays.get(jobRef);
	if (!play) throw new Error(`fixture: no /play was taken for ${jobRef}`);
	const picture = await webp(revision);
	return {
		mode: 'infoShots',
		slots: play.put.shots.map(({ scenario, screen, block, key }) => {
			if (block in failing) return { scenario, screen, block, ok: false, reason: failing[block] };
			put(key, picture, 'image/webp');
			return { scenario, screen, block, ok: true, w: 4, h: 3 };
		}),
	};
}
const noSession = new Proxy(
	{},
	{
		get() {
			throw new Error('fixture: the callback read the session');
		},
	},
);
/** POST the player's callback to the real route, signed as the player signs it. */
async function callBack(jobRef: string, message: Record<string, unknown>) {
	const play = player.plays.get(jobRef);
	const url = new URL(play?.callback.url ?? jobs.infoShotCallbackUrl(jobRef));
	const raw = JSON.stringify({ jobRef, ...message });
	const request = new Request(url, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			authorization: `Bearer ${play?.callback.token ?? ''}`,
			[SIGNATURE_HEADER]: signDraftRequest(SECRET, 'POST', url.pathname + url.search, raw),
		},
		body: raw,
	});
	const res: Response = await callbackRoute.POST({ request, url, locals: noSession } as never);
	return { status: res.status, body: await res.json() };
}
/** The whole of a capture: the play runs, and its callback lands. */
async function land(jobRef: string, revision: number, failing: Record<string, string> = {}) {
	await leaves(jobRef, 'queued');
	return callBack(jobRef, { status: 'finished', report: await playOut(jobRef, revision, failing) });
}
/** A player's boot of the published game, as the runtime makes it. */
async function boot(projectKey: string, etag?: string) {
	const url = new URL(`${ORIGIN}/api/editor/runtime?project=${projectKey}&k=tok-${projectKey}`);
	const request = new Request(url, etag ? { headers: { 'if-none-match': etag } } : {});
	const res: Response = await runtimeRoute.GET({ url, request } as never);
	return {
		status: res.status,
		etag: res.headers.get('etag'),
		body: res.status === 200 ? ((await res.json()) as Record<string, unknown>) : null,
	};
}
async function asset(projectKey: string, snapshot: string, rel: string) {
	const res: Response = await assetRoute.GET({
		params: { token: `tok-${projectKey}`, project: projectKey, snapshot, rel },
	} as never);
	return {
		status: res.status,
		md5: createHash('md5')
			.update(Buffer.from(await res.arrayBuffer()))
			.digest('hex'),
	};
}
async function makerStatus(projectKey: string | null, locals: object = { user: USER }) {
	const url = new URL(`${ORIGIN}/api/game-maker/feature-pictures`);
	if (projectKey) url.searchParams.set('project', projectKey);
	try {
		const res: Response = await makerRoute.GET({ url, locals } as never);
		return { status: res.status, body: await res.json(), raw: '' };
	} catch (e) {
		if (!isHttpError(e)) throw e;
		return { status: e.status, body: null, raw: e.body.message };
	}
}
/** Run with the console's warnings and errors off: a failure that is logged, as it should be. */
async function quietly<T>(run: () => Promise<T>): Promise<T> {
	const real = { error: console.error, warn: console.warn };
	console.error = () => undefined;
	console.warn = () => undefined;
	try {
		return await run();
	} finally {
		Object.assign(console, real);
	}
}
const realInfo = console.info;
console.info = () => undefined;

// ── 1. The decision and the line, pure ──────────────────────────────────────────────────────────
console.log('1. the decision and what Game Maker says');
{
	const shot = (block: string, basis: string) => ({ source: 'capture', block, basis });
	const need = (input: Parameters<typeof view.infoShotPublishNeed>[0]) =>
		view.infoShotPublishNeed(input) as { need: string; untaken: string[] };
	check(
		'no picture yet ⇒ missing',
		need({ wanted: ['a', 'b'], shots: [], basis: 'B', lastJob: null }).need === 'missing',
	);
	check(
		'every wanted rule pictured on this art ⇒ fresh',
		same(
			need({
				wanted: ['a', 'b'],
				shots: [shot('a', 'B'), shot('b', 'B')],
				basis: 'B',
				lastJob: null,
			}),
			{ need: 'fresh', untaken: [] },
		),
	);
	check(
		'a wanted rule whose picture is of other art ⇒ stale',
		need({ wanted: ['a'], shots: [shot('a', 'OLD')], basis: 'B', lastJob: null }).need === 'stale',
	);
	check(
		'one missing and one stale ⇒ missing',
		need({ wanted: ['a', 'b'], shots: [shot('a', 'OLD')], basis: 'B', lastJob: null }).need ===
			'missing',
	);
	check(
		'an upload is no captured picture',
		need({
			wanted: ['a'],
			shots: [{ source: 'upload', block: 'a', basis: 'B' }],
			basis: 'B',
			lastJob: null,
		}).need === 'missing',
	);
	const skippedB = {
		taken: 1,
		unchanged: 0,
		skipped: [{ block: 'b', scenario: 's', screen: 'c', reason: 'a wait timed out' }],
	};
	check(
		'a rule the last play could not picture on this art is not asked for again, and is counted',
		same(
			need({
				wanted: ['a', 'b'],
				shots: [shot('a', 'B')],
				basis: 'B',
				lastJob: { basis: 'B', result: skippedB },
			}),
			{ need: 'fresh', untaken: ['b'] },
		),
	);
	check(
		'but it is when that play was on other art, or tried nothing (it failed outright)',
		need({
			wanted: ['a', 'b'],
			shots: [shot('a', 'B')],
			basis: 'B',
			lastJob: { basis: 'OLD', result: skippedB },
		}).need === 'missing' &&
			need({
				wanted: ['a', 'b'],
				shots: [shot('a', 'B')],
				basis: 'B',
				lastJob: { basis: 'B', result: null },
			}).need === 'missing',
	);
	const allSkipped = {
		taken: 0,
		unchanged: 0,
		skipped: ['a', 'b'].map((block) => ({ block, scenario: 's', screen: block, reason: 'x' })),
	};
	check(
		'STALE pictures the last play could not retake on this art are not asked for again either',
		same(
			need({
				wanted: ['a', 'b'],
				shots: [shot('a', 'OLD'), shot('b', 'OLD')],
				basis: 'B',
				lastJob: { basis: 'B', result: allSkipped },
			}),
			{ need: 'fresh', untaken: ['a', 'b'] },
		),
	);
	check(
		'until the art changes again',
		need({
			wanted: ['a', 'b'],
			shots: [shot('a', 'OLD'), shot('b', 'OLD')],
			basis: 'NEWER',
			lastJob: { basis: 'B', result: allSkipped },
		}).need === 'stale',
	);
	check(
		'an old picture of a rule the game no longer shows makes nothing stale',
		need({
			wanted: ['a'],
			shots: [shot('a', 'B'), shot('gone', 'OLD')],
			basis: 'B',
			lastJob: null,
		}).need === 'fresh',
	);

	const job = (state: string, more: object = {}) => ({
		jobRef: 'dp_0000000000000001',
		state,
		reason: 'publish',
		source: 'snapshot',
		snapshotId: 's',
		slots: 5,
		createdAt: '2026-12-07T10:00:00.000Z',
		finishedAt: null,
		result: null,
		error: null,
		...more,
	});
	const status = (j: object | null) => ({
		configured: true,
		unsupported: null,
		job: j,
		captured: 0,
		stale: false,
	});
	const line = view.infoShotPublishLine;
	const started = { state: 'started', jobRef: 'dp_0000000000000001', why: 'missing' };
	check(
		'nothing to say: an unsupported kind, pictures off, no rule to picture',
		['unsupported', 'off', 'nothing'].every((state) => line({ state }, null).text === ''),
	);
	check(
		'not set up is said, quietly, with why in the tooltip',
		line({ state: 'not-configured' }, null).tone === 'off' &&
			/not set up/.test(line({ state: 'not-configured' }, null).text) &&
			line({ state: 'not-configured' }, null).details.length === 1,
	);
	check(
		'capturing: before the first reading, while queued and while playing',
		[null, status(job('queued')), status(job('playing'))].every(
			(s) =>
				line(started, s).tone === 'busy' &&
				/Capturing feature pictures/.test(line(started, s).text),
		),
	);
	const done = line(
		started,
		status(job('applied', { result: { taken: 5, unchanged: 0, skipped: [], restage: 'live' } })),
	);
	check(
		'"5 feature pictures captured"',
		done.text === '5 feature pictures captured' && done.tone === 'done',
		done,
	);
	check(
		'one picture is singular',
		line(started, status(job('applied', { result: { taken: 1, unchanged: 0, skipped: [] } })))
			.text === '1 feature picture captured',
	);
	const late = line(
		started,
		status(
			job('applied', { result: { taken: 5, unchanged: 0, skipped: [], restage: 'superseded' } }),
		),
	);
	check(
		'pictures that landed after players moved on say so, and what to do',
		late.tone === 'warn' &&
			/earlier version/.test(late.text) &&
			/Publish again/.test(late.details[0]),
		late,
	);
	const fromConfig = line(
		{ state: 'attached', jobRef: 'dp_0000000000000001' },
		status(
			job('applied', {
				reason: 'manual',
				source: 'project',
				snapshotId: null,
				result: { taken: 5, unchanged: 0, skipped: [] },
			}),
		),
	);
	check(
		'a capture Game Config started is not said to be in the published game',
		fromConfig.tone === 'warn' &&
			fromConfig.text === '5 feature pictures captured in Game Config' &&
			/Publish to ship them/.test(fromConfig.details[0]),
		fromConfig,
	);
	const failed = line(
		started,
		status(job('failed', { error: 'The capture service could not play the game.' })),
	);
	check(
		'failed: the reason is in the tooltip, and that the game is as it was',
		failed.tone === 'error' &&
			failed.text === 'Feature pictures not captured' &&
			failed.details[0] === 'The capture service could not play the game.' &&
			/keeps the pictures it had/.test(failed.details[1]) &&
			failed.details.at(-1) === 'The next publish tries again.',
		failed,
	);
	const tookNothing = line(
		started,
		status(
			job('failed', {
				error: 'No picture was taken: a wait timed out',
				result: { ...skippedB, taken: 0 },
			}),
		),
	);
	check(
		'a play that ran and took nothing says when Publish will try again: when the art changes',
		!/next publish tries again/.test(tookNothing.details.join(' ')) &&
			/when the game's art changes/.test(tookNothing.details.at(-1) ?? ''),
		tookNothing,
	);
	check(
		'a capture that could not be queued is an error line with its reason',
		line({ state: 'not-started', message: 'the database did not answer' }, null).tone === 'error' &&
			line({ state: 'not-started', message: 'the database did not answer' }, null).details[0] ===
				'the database did not answer',
	);
	check(
		'fresh says how many, and that they are current',
		line({ state: 'fresh', captured: 5, untaken: 0 }, null).text ===
			'5 feature pictures, up to date',
	);
	const untaken = line({ state: 'fresh', captured: 4, untaken: 1 }, null);
	check(
		'fresh with a rule that could not be pictured does not say "up to date"',
		untaken.tone === 'warn' &&
			untaken.text === '4 feature pictures, 1 could not be captured' &&
			/when the game's art changes/.test(untaken.details.join(' ')),
		untaken,
	);
	check(
		'a page that did not publish follows a capture it found running, and says nothing otherwise',
		line(null, status(job('playing'))).tone === 'busy' && line(null, status(null)).text === '',
	);
	check(
		'the publish answer is read back as it was sent, and junk is no decision',
		same(view.infoShotPublishCaptureFrom(started), started) &&
			same(view.infoShotPublishCaptureFrom({ state: 'fresh', captured: 3, untaken: 1 }), {
				state: 'fresh',
				captured: 3,
				untaken: 1,
			}) &&
			same(view.infoShotPublishCaptureFrom({ state: 'attached', jobRef: 'j', adopted: true }), {
				state: 'attached',
				jobRef: 'j',
				adopted: true,
			}) &&
			view.infoShotPublishCaptureFrom({ state: 'maybe' }) === null &&
			view.infoShotPublishCaptureFrom(null) === null,
	);

	const step = view.infoShotWatchStep;
	check(
		'the watch reads again only while a job is active',
		step(null, status(null)).again === null &&
			step(null, status(job('playing'))).again === view.INFO_SHOT_POLL_MS &&
			step(status(job('playing')), status(job('applied'))).again === null,
	);
	check(
		'a job seen running and now ended has landed, once',
		step(status(job('playing')), status(job('applied'))).landed === true &&
			step(status(job('applied')), status(job('applied'))).landed === false &&
			step(null, status(job('applied'))).landed === false,
	);
	check(
		'a status that could not be read is tried again, slower before the first one',
		step(null, null).again === view.INFO_SHOT_RETRY_MS &&
			step(status(job('playing')), null).again === view.INFO_SHOT_POLL_MS,
	);
}

// ── 2. Parity ───────────────────────────────────────────────────────────────────────────────────
console.log('2. parity: no capture service, an unsupported kind');
{
	/** Everything a publish of `projectKey` left in R2, with its name, ids and times taken out. */
	const written = (projectKey: string, snapshotId: string, before: Map<string, string>) =>
		changedKeys(before).map((key) => {
			const clean = (s: string) =>
				s
					.replaceAll(projectKey, 'PROJECT')
					.replaceAll(snapshotId, 'SNAPSHOT')
					.replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, 'TIME');
			// The manifest lists every game: only this one's entry is this publish's.
			const body =
				key === TEST_SERVER_MANIFEST_KEY
					? JSON.stringify(JSON.parse(text(key)).games[projectKey])
					: bucket.has(key)
						? text(key)
						: null;
			return [clean(key), body === null ? null : clean(body)];
		});
	service(false);
	seedProject('par_a');
	seedProject('par_b');
	const calls = { db: dbCalls, player: player.calls.length };
	let before = bucketState();
	const bare = await publish('par_a', { featurePictures: false });
	const wroteBare = written('par_a', bare.snapshot.id, before);
	before = bucketState();
	const plain = await publish('par_b');
	const wrotePlain = written('par_b', plain.snapshot.id, before);
	check(
		'no capture service ⇒ the publish writes what one that looks at no picture writes, byte for byte',
		wroteBare.length > 5 && same(wroteBare, wrotePlain),
		{ bare: wroteBare.map(([k]) => k), plain: wrotePlain.map(([k]) => k) },
	);
	check(
		'and reads no job, writes no row and calls no player',
		dbCalls === calls.db && player.calls.length === calls.player && rows.size === 0,
		{ dbCalls, calls },
	);
	check(
		'its answer says capture is not set up; the one asked for none says nothing',
		plain.featurePictures?.state === 'not-configured' && !('featurePictures' in bare),
		[plain.featurePictures, Object.keys(bare)],
	);
	check(
		'the game is registered and playable either way',
		GAMES.has('par_a') && GAMES.has('par_b') && /par_b/.test(plain.url),
	);

	service(true);
	seedProject(
		'm3',
		{ family: 'arcade', outcome: 'rules', arcade: { field: { w: 800, h: 600 } } },
		'arcade',
	);
	const r2Before = r2Calls;
	const m3 = await publish('m3');
	const m3Calls = r2Calls - r2Before;
	check(
		'a kind with no capture script publishes, and starts nothing',
		m3.featurePictures?.state === 'unsupported' &&
			jobsOf('m3').length === 0 &&
			dbCalls === calls.db &&
			player.calls.length === calls.player,
		m3.featurePictures,
	);
	const r2Bare = r2Calls;
	await publish('m3', { featurePictures: false });
	check(
		'and reads nothing a publish does not already read (the basis is not read for it)',
		r2Calls - r2Bare === m3Calls,
		{ withDecision: m3Calls, without: r2Calls - r2Bare },
	);
}

// ── 3. Publish never waits ──────────────────────────────────────────────────────────────────────
console.log('3. publish never waits for the capture');
{
	const within = async <T>(ms: number, run: Promise<T>): Promise<T | 'TOO LATE'> => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const late = new Promise<'TOO LATE'>((resolve) => {
			timer = setTimeout(() => resolve('TOO LATE'), ms);
		});
		try {
			return await Promise.race([run, late]);
		} finally {
			clearTimeout(timer);
		}
	};
	seedProject('wait_a');
	player.silent = true;
	const plays = asked('POST /play');
	const done = await within(2000, publish('wait_a'));
	check(
		'a player that never answers /play: the publish has answered, with the job it queued',
		done !== 'TOO LATE' &&
			done.featurePictures?.state === 'started' &&
			Boolean(done.featurePictures.jobRef),
		done === 'TOO LATE' ? done : done.featurePictures,
	);
	await until('the play being handed over', () => asked('POST /play') === plays + 1);
	const waiting = jobsOf('wait_a');
	check(
		'the play was handed over after it, and the job is still waiting for the player',
		waiting.length === 1 && waiting[0].state === 'queued' && waiting[0].reason === 'publish',
		waiting.map((job) => job.state),
	);
	check(
		'the game is live meanwhile',
		done !== 'TOO LATE' &&
			(await pointerOf('wait_a')).current === done.snapshot.id &&
			GAMES.has('wait_a'),
	);

	// An old job past its ceiling, and a player that never answers the /cancel it is sent.
	rows.get(waiting[0].jobRef)!.createdAt = new Date(Date.now() - 6 * MIN);
	const again = await within(2000, publish('wait_a'));
	check(
		'an old job whose /cancel is never answered does not hold the next publish',
		again !== 'TOO LATE' && again.featurePictures?.state === 'started',
		again === 'TOO LATE' ? again : again.featurePictures,
	);
	check(
		'that old job expired and left no staging',
		rows.get(waiting[0].jobRef)?.state === 'expired' &&
			under(infoShotCapturePrefix(scopeOf('wait_a'), waiting[0].jobRef)).length === 0,
	);
	await until('the second play being handed over', () => asked('POST /play') === plays + 2);
	player.silent = false;

	seedProject('wait_b');
	player.down = true;
	const down = await quietly(() => within(2000, publish('wait_b')));
	const downJob =
		down === 'TOO LATE'
			? null
			: await quietly(() => leaves(down.featurePictures?.jobRef ?? '', 'queued'));
	check(
		'a player that is down: the publish succeeds, and the job says why it failed',
		down !== 'TOO LATE' &&
			down.featurePictures?.state === 'started' &&
			downJob?.state === 'failed' &&
			Boolean(downJob.error) &&
			(await pointerOf('wait_b')).current === down.snapshot.id,
		[down === 'TOO LATE' ? down : down.featurePictures, downJob?.state, downJob?.error],
	);
	check(
		'and left no staging behind',
		under(`${SUB.infoShots(CLIENT, 'wait_b')}/captures/`).length === 0,
	);
	player.down = false;
}

// ── 4 + 5. Missing ⇒ one capture; the published game gets the pictures; no loop ─────────────────
console.log('4. missing ⇒ exactly one capture, and the published game gets the pictures');
{
	seedProject('main');
	const plays = asked('POST /play');
	const first = await publish('main');
	const jobRef = first.featurePictures?.jobRef ?? '';
	const playing = await leaves(jobRef, 'queued');
	check(
		'a first publish queues one capture, for missing pictures',
		first.featurePictures?.state === 'started' &&
			first.featurePictures.why === 'missing' &&
			jobsOf('main').length === 1 &&
			asked('POST /play') === plays + 1,
		first.featurePictures,
	);
	check(
		'of the snapshot it just published, for the publisher, with every planned picture',
		playing.state === 'playing' &&
			playing.source === 'snapshot' &&
			playing.snapshotId === first.snapshot.id &&
			playing.draftId === first.snapshot.id &&
			playing.reason === 'publish' &&
			playing.requestedBy === USER.id &&
			playing.slots === N,
		playing,
	);
	const play = player.plays.get(jobRef)!;
	const snapshotFiles = play.draft.files.filter((file) => file.path !== 'draft.json');
	check(
		"the player is handed that snapshot's own files, not a second freeze",
		snapshotFiles.length > 3 &&
			snapshotFiles.every((file) => file.url.includes(snapshotPrefix('main', first.snapshot.id))),
		snapshotFiles.map((file) => file.path),
	);
	check(
		'the published snapshot ships no picture yet',
		!('infoShots' in bundleOf('main', first.snapshot.id)) &&
			![...filesOf('main', first.snapshot.id).keys()].some((rel) => rel.startsWith('info-shots/')),
	);
	const basisAtPublish = await infoShotBasis(scopeOf('main'));
	check(
		'the job holds the basis the publish read',
		playing.basis === basisAtPublish,
		playing.basis,
	);

	const manifestBefore = bucket.get(TEST_SERVER_MANIFEST_KEY)!.md5;
	const urlBefore = GAMES.get('main');
	const assembles = assemble.calls;
	const refreshesBefore = refreshes;
	const before = bucketState();
	const landed = await land(jobRef, 1, { [PLANNED[N - 1]]: 'a wait timed out' });
	const job = rows.get(jobRef)!;
	check(
		'the callback is recorded and the job applied, its pictures live',
		landed.status === 200 &&
			landed.body.recorded === true &&
			job.state === 'applied' &&
			job.result?.taken === N - 1 &&
			job.result.restage === 'live',
		[landed, job.state, job.result],
	);
	const pointer = await pointerOf('main');
	const next = pointer.current;
	const meta = pointer.live!;
	const old = pointer.snapshots.find((snapshot) => snapshot.id === first.snapshot.id);
	check(
		'players are on a NEW snapshot, made from the published one, which stays in the list',
		next !== first.snapshot.id &&
			meta.infoShotsOf === first.snapshot.id &&
			Boolean(old) &&
			pointer.snapshots.length === 2,
		pointer,
	);
	check(
		"it keeps that publish's time and publisher",
		meta.createdAt === old?.createdAt && meta.by === USER.email,
		meta,
	);
	const oldFiles = filesOf('main', first.snapshot.id);
	const newFiles = filesOf('main', next);
	const carried = [...oldFiles].filter(([rel]) => !rel.startsWith('info-shots/'));
	check(
		'every file of the published snapshot is in it, byte for byte',
		carried.length >= 3 && carried.every(([rel, md5]) => newFiles.get(rel) === md5),
		[...newFiles.keys()],
	);
	const added = [...newFiles.keys()].filter((rel) => !oldFiles.has(rel)).sort();
	const wantAdded = [
		...PLANNED.slice(0, N - 1).map((block) => `info-shots/${infoShotAutoKey(block)}`),
		'info-shots/index.json',
	].sort();
	check(
		'and the only files it adds are the pictures taken and their index',
		same(added, wantAdded),
		added,
	);
	const picture = createHash('md5')
		.update(await webp(1))
		.digest('hex');
	check(
		'each is the picture the project now holds',
		PLANNED.slice(0, N - 1).every(
			(block) =>
				newFiles.get(`info-shots/${infoShotAutoKey(block)}`) === picture &&
				bucket.get(infoShotKey(CLIENT, 'main', infoShotAutoKey(block)))?.md5 === picture,
		),
	);
	const index = JSON.parse(text(`${snapshotPrefix('main', next)}deploy/info-shots/index.json`));
	const { infoShots, ...restNew } = bundleOf('main', next);
	check(
		'its bundle is the published one plus `infoShots`, which is the index it ships',
		same(restNew, bundleOf('main', first.snapshot.id)) &&
			same(infoShots, index) &&
			Object.keys(index).length === N - 1 &&
			PLANNED.slice(0, N - 1).every((block) =>
				same(index[infoShotAutoKey(block)], { w: 4, h: 3, block }),
			),
		index,
	);
	const touched = changedKeys(before).filter(
		(key) =>
			!key.startsWith(snapshotPrefix('main', next)) &&
			!key.startsWith(`${SUB.infoShots(CLIENT, 'main')}/`) &&
			key !== publishedPointerKey(CLIENT, 'main'),
	);
	check(
		'nothing else is written: not the old snapshot, the live deploy tree, the manifest or the game',
		touched.length === 0 &&
			bucket.get(TEST_SERVER_MANIFEST_KEY)!.md5 === manifestBefore &&
			GAMES.get('main') === urlBefore &&
			assemble.calls === assembles &&
			refreshes === refreshesBefore,
		touched,
	);
	check('the staging is gone', under(`${SUB.infoShots(CLIENT, 'main')}/captures/`).length === 0);

	const returning = await boot('main', `"${first.snapshot.id}"`);
	check(
		'a returning player is not told 304: the bundle with the pictures, under a new ETag',
		returning.status === 200 &&
			returning.etag === `"${next}"` &&
			same(returning.body?.infoShots, index) &&
			String(returning.body?.assetBase).endsWith(`/main/${next}/`),
		[returning.status, returning.etag],
	);
	const served = await asset('main', next, `info-shots/${infoShotAutoKey(PLANNED[0])}`);
	check(
		'and the picture is served from the new snapshot',
		served.status === 200 && served.md5 === picture,
		served,
	);
	check(
		'the one before still serves what it shipped, for a player mid-session',
		(await asset('main', first.snapshot.id, 'editor-art/board.json')).status === 200 &&
			(await asset('main', first.snapshot.id, `info-shots/${infoShotAutoKey(PLANNED[0])}`))
				.status === 404,
	);

	console.log('5. no capture loop');
	check(
		'the re-stage started no capture',
		jobsOf('main').length === 1 && asked('POST /play') === plays + 1,
	);
	const status = await makerStatus('main');
	check(
		'pictures taken of a snapshot are not stale against the project it was published from',
		status.body.stale === false &&
			status.body.captured === N - 1 &&
			(await loadInfoShots(CLIENT, 'main')).doc.shots[infoShotAutoKey(PLANNED[0])].basis ===
				(await infoShotBasis(scopeOf('main'))),
		status.body,
	);
	const second = await publish('main');
	check(
		'the next publish of the same art starts none (the rule that timed out is not asked for again)',
		second.featurePictures?.state === 'fresh' &&
			second.featurePictures.captured === N - 1 &&
			jobsOf('main').length === 1 &&
			asked('POST /play') === plays + 1,
		second.featurePictures,
	);
	check(
		'and ships the pictures itself, through the export',
		same(bundleOf('main', second.snapshot.id).infoShots, index) &&
			filesOf('main', second.snapshot.id).get(`info-shots/${infoShotAutoKey(PLANNED[0])}`) ===
				picture,
	);
	const third = await publish('main');
	check(
		'nor does the one after',
		third.featurePictures?.state === 'fresh' && jobsOf('main').length === 1,
		third.featurePictures,
	);

	// ── 6. Safe to repeat ───────────────────────────────────────────────────────────────────────
	console.log('6. the re-stage is safe to repeat');
	const state = bucketState();
	check(
		'asked again for the snapshot players have left: nothing',
		(await restageInfoShots(scopeOf('main'), first.snapshot.id)) === 'superseded' &&
			changedKeys(state).length === 0,
	);
	check(
		'asked for the live snapshot, which already ships these files: nothing',
		(await restageInfoShots(scopeOf('main'), third.snapshot.id)) === 'unchanged' &&
			changedKeys(state).length === 0,
	);
	const redelivered = await callBack(jobRef, { status: 'finished', report: { slots: [] } });
	check(
		'a redelivered callback writes nothing',
		redelivered.status === 200 &&
			redelivered.body.recorded === false &&
			changedKeys(state).length === 0,
		redelivered,
	);

	seedProject('retry');
	const published = await publish('retry');
	const retryJob = published.featurePictures?.jobRef ?? '';
	await leaves(retryJob, 'queued');
	const report = await playOut(retryJob, 1);
	r2.failCopy = (dest) => dest.includes('/published/') && dest.includes('/info-shots/');
	let threw = false;
	await quietly(async () => {
		try {
			await callBack(retryJob, { status: 'finished', report });
		} catch {
			threw = true;
		}
	});
	const half = await pointerOf('retry');
	check(
		'R2 failing half-way through the re-stage: the settle fails, the job stays playing and unclaimed',
		threw && rows.get(retryJob)?.state === 'playing' && rows.get(retryJob)?.claimedAt === null,
		[threw, rows.get(retryJob)?.state],
	);
	check(
		'players stay where they were and no half-made snapshot is left',
		half.current === published.snapshot.id &&
			half.snapshots.length === 1 &&
			under(`${SUB.published(CLIENT, 'retry')}/`).every(
				(key) =>
					key === publishedPointerKey(CLIENT, 'retry') ||
					key.startsWith(snapshotPrefix('retry', published.snapshot.id)),
			),
		under(`${SUB.published(CLIENT, 'retry')}/`).length,
	);
	r2.failCopy = null;
	const delivered = await callBack(retryJob, { status: 'finished', report });
	const healed = await pointerOf('retry');
	check(
		"the player's next delivery settles it: the pictures are live, in one new snapshot",
		delivered.body.recorded === true &&
			rows.get(retryJob)?.state === 'applied' &&
			rows.get(retryJob)?.result?.restage === 'live' &&
			rows.get(retryJob)?.result?.unchanged === N &&
			healed.snapshots.length === 2 &&
			healed.live?.infoShotsOf === published.snapshot.id,
		[delivered, rows.get(retryJob)?.result, healed.snapshots.length],
	);
}

// ── 7. A snapshot players have left ─────────────────────────────────────────────────────────────
console.log('7. a superseded snapshot is not re-staged');
{
	seedProject('roll');
	const v1 = await publish('roll', { featurePictures: false });
	const v2 = await publish('roll');
	const jobRef = v2.featurePictures?.jobRef ?? '';
	await pub.rollbackSnapshot(CLIENT, 'roll', v1.snapshot.id);
	const before = bucketState();
	const landed = await land(jobRef, 1);
	const pointer = await pointerOf('roll');
	check(
		'rolled back while it played: the pictures are kept in the project, the job says superseded',
		landed.body.recorded === true &&
			rows.get(jobRef)?.state === 'applied' &&
			rows.get(jobRef)?.result?.restage === 'superseded' &&
			rows.get(jobRef)?.result?.taken === N,
		rows.get(jobRef)?.result,
	);
	check(
		'players stay on the version they were rolled back to, and no snapshot was made',
		pointer.current === v1.snapshot.id &&
			pointer.snapshots.length === 2 &&
			changedKeys(before).every((key) => key.startsWith(`${SUB.infoShots(CLIENT, 'roll')}/`)),
		changedKeys(before),
	);
	check(
		'Game Maker says they are for an earlier version',
		view.infoShotPublishLine(v2.featurePictures, (await makerStatus('roll')).body).tone === 'warn',
	);

	seedProject('newer');
	const a = await publish('newer');
	const aJob = a.featurePictures?.jobRef ?? '';
	await leaves(aJob, 'queued');
	editArt('newer', 2);
	const b = await publish('newer');
	check(
		'a publish of OTHER art while it plays attaches, and does not adopt it',
		b.featurePictures?.state === 'attached' &&
			b.featurePictures.jobRef === aJob &&
			rows.get(aJob)?.snapshotId === a.snapshot.id &&
			jobsOf('newer').length === 1,
		[b.featurePictures, rows.get(aJob)?.snapshotId],
	);
	await land(aJob, 1);
	const after = await pointerOf('newer');
	check(
		'its pictures, of the old art, do not reach the newer version',
		after.current === b.snapshot.id &&
			rows.get(aJob)?.result?.restage === 'superseded' &&
			!('infoShots' in bundleOf('newer', b.snapshot.id)),
		rows.get(aJob)?.result,
	);
	const c = await publish('newer');
	check(
		'the publish after that finds them stale and captures once more',
		c.featurePictures?.state === 'started' &&
			c.featurePictures.why === 'stale' &&
			jobsOf('newer').length === 2,
		c.featurePictures,
	);
}

// ── 7b. Only the pictures: the published config and its other images stay as published ──────────
console.log('7b. the re-stage changes the captured pictures and nothing else of the game');
{
	const config = linesConfig();
	const other = resolveGameInfo(config, HARVEST_INFO_CTX)
		.sections.flatMap((section: { id: string; blocks: { id: string }[] }) =>
			section.blocks.map((block) => ({ section: section.id, block: block.id })),
		)
		.find((at: { block: string }) => !PLANNED.includes(at.block))!;
	setBlockPicture(config, other.section, other.block, { kind: 'image', key: 'cover.png' });
	seedProject('surgical', normalizeGameConfigDoc(config));
	const cover = async (revision: number) =>
		new Uint8Array(
			await sharp({
				create: { width: 4, height: 3, channels: 3, background: { r: 9, g: 9, b: revision } },
			})
				.png()
				.toBuffer(),
		);
	const coverKey = infoShotKey(CLIENT, 'surgical', 'cover.png');
	put(coverKey, await cover(1), 'image/png');
	put(
		infoShotsIndexKey(CLIENT, 'surgical'),
		JSON.stringify({
			version: 1,
			shots: { 'cover.png': { w: 4, h: 3, bytes: 80, source: 'upload' } },
		}),
		'application/json',
	);
	const a = await publish('surgical');
	const published = bucket.get(coverKey)!.md5;
	check(
		'a published game ships the image its rule names',
		filesOf('surgical', a.snapshot.id).get('info-shots/cover.png') === published,
	);
	// Since the publish the author replaced that image and switched captured pictures off, unpublished.
	put(coverKey, await cover(2), 'image/png');
	const draft = normalizeGameConfigDoc(JSON.parse(text(gameConfigDocKey(CLIENT, 'surgical'))));
	setInfoAutoShots(draft, false);
	put(gameConfigDocKey(CLIENT, 'surgical'), JSON.stringify(draft), 'application/json');
	await land(a.featurePictures?.jobRef ?? '', 1);
	const pointer = await pointerOf('surgical');
	const files = filesOf('surgical', pointer.current);
	const bundle = bundleOf('surgical', pointer.current);
	check(
		'the image the author uploaded stays the file that was published',
		pointer.live?.infoShotsOf === a.snapshot.id &&
			files.get('info-shots/cover.png') === published &&
			bucket.get(coverKey)!.md5 !== published,
		[...files.keys()],
	);
	check(
		'the pictures follow the PUBLISHED config, not the draft saved since',
		same(bundle.config, bundleOf('surgical', a.snapshot.id).config) &&
			Object.keys(bundle.infoShots as object).length === N + 1 &&
			PLANNED.every((block) => files.has(`info-shots/${infoShotAutoKey(block)}`)),
		Object.keys(bundle.infoShots as object),
	);

	// Players move to another version while the new snapshot is being copied.
	seedProject('cas');
	const v1 = await publish('cas', { featurePictures: false });
	const v2 = await publish('cas');
	const jobRef = v2.featurePictures?.jobRef ?? '';
	await leaves(jobRef, 'queued');
	const report = await playOut(jobRef, 1);
	r2.beforeCopy = () => pub.rollbackSnapshot(CLIENT, 'cas', v1.snapshot.id);
	await callBack(jobRef, { status: 'finished', report });
	const after = await pointerOf('cas');
	check(
		'players moved on while the re-stage was copying: they are not moved back',
		rows.get(jobRef)?.result?.restage === 'superseded' &&
			after.current === v1.snapshot.id &&
			after.snapshots.length === 2,
		[rows.get(jobRef)?.result, after.current],
	);
	check(
		'and the snapshot it had begun is deleted',
		under(`${SUB.published(CLIENT, 'cas')}/`).every(
			(key) =>
				key === publishedPointerKey(CLIENT, 'cas') ||
				key.startsWith(snapshotPrefix('cas', v1.snapshot.id)) ||
				key.startsWith(snapshotPrefix('cas', v2.snapshot.id)),
		),
	);
}

// ── 8. A publish of the same art adopts the running capture ─────────────────────────────────────
console.log('8. a publish of the same art adopts the capture it finds running');
{
	seedProject('adopt');
	const a = await publish('adopt');
	const jobRef = a.featurePictures?.jobRef ?? '';
	await leaves(jobRef, 'queued');
	const plays = asked('POST /play');
	const b = await publish('adopt');
	check(
		'it attaches: no second job, no second play',
		b.featurePictures?.state === 'attached' &&
			b.featurePictures.jobRef === jobRef &&
			jobsOf('adopt').length === 1 &&
			asked('POST /play') === plays,
		b.featurePictures,
	);
	check(
		'the job now names the newer snapshot as the one its pictures are for, and still what it played',
		rows.get(jobRef)?.snapshotId === b.snapshot.id && rows.get(jobRef)?.draftId === a.snapshot.id,
		[rows.get(jobRef)?.snapshotId, rows.get(jobRef)?.draftId],
	);
	await land(jobRef, 1);
	const pointer = await pointerOf('adopt');
	check(
		'when it lands, the version players are on gets the pictures',
		rows.get(jobRef)?.result?.restage === 'live' &&
			pointer.live?.infoShotsOf === b.snapshot.id &&
			Object.keys((bundleOf('adopt', pointer.current).infoShots ?? {}) as object).length === N,
		[rows.get(jobRef)?.result, pointer.snapshots.map((s) => s.infoShotsOf)],
	);
}

// ── 9. Stale ────────────────────────────────────────────────────────────────────────────────────
console.log("9. stale ⇒ exactly one, and the basis is the publish's");
{
	seedProject('stale');
	const a = await publish('stale');
	await land(a.featurePictures?.jobRef ?? '', 1);
	editArt('stale', 2);
	check(
		'after the art changes the pictures read as stale',
		(await makerStatus('stale')).body.stale === true,
	);
	const plays = asked('POST /play');
	const b = await publish('stale');
	const jobRef = b.featurePictures?.jobRef ?? '';
	check(
		'the next publish queues exactly one capture, for stale pictures',
		b.featurePictures?.state === 'started' &&
			b.featurePictures.why === 'stale' &&
			jobsOf('stale').length === 2,
		b.featurePictures,
	);
	const oldPicture = createHash('md5')
		.update(await webp(1))
		.digest('hex');
	const newPicture = createHash('md5')
		.update(await webp(2))
		.digest('hex');
	const key = `info-shots/${infoShotAutoKey(PLANNED[0])}`;
	check(
		'that snapshot ships the OLD pictures until the capture lands',
		filesOf('stale', b.snapshot.id).get(key) === oldPicture,
	);
	await land(jobRef, 2);
	const pointer = await pointerOf('stale');
	check(
		'then players get a snapshot with the new ones, under new URLs',
		asked('POST /play') === plays + 1 &&
			rows.get(jobRef)?.result?.restage === 'live' &&
			pointer.current !== b.snapshot.id &&
			filesOf('stale', pointer.current).get(key) === newPicture &&
			filesOf('stale', b.snapshot.id).get(key) === oldPicture,
		rows.get(jobRef)?.result,
	);
	check(
		'and they are current: nothing stale, the next publish starts none',
		(await makerStatus('stale')).body.stale === false &&
			(await publish('stale')).featurePictures?.state === 'fresh' &&
			jobsOf('stale').length === 2,
	);

	// Art saved WHILE the snapshot assembled: the pictures must not claim to show it.
	seedProject('race');
	const before = await infoShotBasis(scopeOf('race'));
	assemble.during = () => editArt('race', 7);
	const raced = await publish('race');
	const racedJob = raced.featurePictures?.jobRef ?? '';
	const playing = await leaves(racedJob, 'queued');
	const now = await infoShotBasis(scopeOf('race'));
	check(
		'art saved while the snapshot assembled: the job keeps the basis read before the assemble',
		before !== now && playing.basis === before,
		{ before, now, job: playing.basis },
	);
	await land(racedJob, 1);
	check(
		'so its pictures read as stale against the project, and the next publish captures again',
		(await makerStatus('race')).body.stale === true &&
			(await publish('race')).featurePictures?.why === 'stale',
	);
}

// ── 10. A capture started in /config ────────────────────────────────────────────────────────────
console.log('10. a capture started in /config is attached to');
{
	seedProject('manual');
	const first = await publish('manual', { featurePictures: false });
	const started = await jobs.requestInfoShotCapture(scopeOf('manual'), {
		source: { kind: 'project' },
		reason: 'manual',
		userId: USER.id,
	});
	await started.submission;
	const plays = asked('POST /play');
	const second = await publish('manual');
	check(
		'the publish adds no job and no play, and leaves that job its own',
		second.featurePictures?.state === 'attached' &&
			second.featurePictures.jobRef === started.job.jobRef &&
			jobsOf('manual').length === 1 &&
			asked('POST /play') === plays &&
			rows.get(started.job.jobRef)?.snapshotId === null,
		second.featurePictures,
	);
	const before = bucketState();
	await land(started.job.jobRef, 1);
	const pointer = await pointerOf('manual');
	check(
		'when it lands nothing published changes: a /config capture re-stages nothing',
		rows.get(started.job.jobRef)?.state === 'applied' &&
			rows.get(started.job.jobRef)?.result?.restage === undefined &&
			pointer.current === second.snapshot.id &&
			pointer.snapshots.length === 2 &&
			changedKeys(before).every((key) => key.startsWith(`${SUB.infoShots(CLIENT, 'manual')}/`)),
		changedKeys(before),
	);
	check(
		'Game Maker says they are not in the published game yet',
		view.infoShotPublishLine(second.featurePictures, (await makerStatus('manual')).body).tone ===
			'warn',
	);
	const third = await publish('manual');
	check(
		'the next publish ships its pictures and starts no capture',
		third.featurePictures?.state === 'fresh' &&
			jobsOf('manual').length === 1 &&
			Object.keys((bundleOf('manual', third.snapshot.id).infoShots ?? {}) as object).length === N &&
			first.snapshot.id !== third.snapshot.id,
		third.featurePictures,
	);
}

// ── 11. Off, and nothing to picture ─────────────────────────────────────────────────────────────
console.log('11. pictures off, and no rule to picture');
{
	const off = linesConfig();
	setInfoAutoShots(off, false);
	seedProject('off', normalizeGameConfigDoc(off));
	const calls = { db: dbCalls, player: player.calls.length };
	const published = await publish('off');
	check(
		'"Use captured pictures" off ⇒ none, with no job read and no player called',
		published.featurePictures?.state === 'off' &&
			jobsOf('off').length === 0 &&
			dbCalls === calls.db &&
			player.calls.length === calls.player,
		published.featurePictures,
	);

	const bare = linesConfig();
	for (const section of resolveGameInfo(bare, HARVEST_INFO_CTX).sections) {
		for (const block of section.blocks) setBlockHidden(bare, section.id, block.id, true);
	}
	seedProject('bare', normalizeGameConfigDoc(bare));
	const nothing = await publish('bare');
	check(
		'no shown rule would take a captured picture ⇒ none',
		nothing.featurePictures?.state === 'nothing' &&
			jobsOf('bare').length === 0 &&
			player.calls.length === calls.player,
		nothing.featurePictures,
	);
}

// ── 12. Failed plays ────────────────────────────────────────────────────────────────────────────
console.log('12. what the next publish does after a capture that failed');
{
	seedProject('fail');
	const a = await publish('fail');
	const aJob = a.featurePictures?.jobRef ?? '';
	await leaves(aJob, 'queued');
	const before = bucketState();
	const failed = await callBack(aJob, { status: 'failed', error: 'the browser crashed' });
	check(
		'a play that failed leaves the published game as it was',
		failed.body.recorded === true &&
			rows.get(aJob)?.state === 'failed' &&
			(await pointerOf('fail')).current === a.snapshot.id &&
			changedKeys(before).every((key) => key.includes('/captures/')),
		changedKeys(before),
	);
	const b = await publish('fail');
	check(
		'the next publish tries again',
		b.featurePictures?.state === 'started' && jobsOf('fail').length === 2,
		b.featurePictures,
	);
	const bJob = b.featurePictures?.jobRef ?? '';
	await leaves(bJob, 'queued');
	const none = Object.fromEntries(PLANNED.map((block) => [block, 'the force was refused']));
	await callBack(bJob, { status: 'finished', report: await playOut(bJob, 1, none) });
	check(
		'a play that ran and took nothing ends failed, with what it tried',
		rows.get(bJob)?.state === 'failed' && rows.get(bJob)?.result?.skipped.length === N,
		rows.get(bJob)?.state,
	);
	const plays = asked('POST /play');
	const c = await publish('fail');
	check(
		'and is NOT tried again at every publish of the same art',
		c.featurePictures?.state === 'fresh' &&
			c.featurePictures.captured === 0 &&
			jobsOf('fail').length === 2 &&
			asked('POST /play') === plays,
		c.featurePictures,
	);
	editArt('fail', 3);
	check(
		'until the art changes',
		(await publish('fail')).featurePictures?.state === 'started' && jobsOf('fail').length === 3,
	);
}

// ── 13. Nobody opens anything ───────────────────────────────────────────────────────────────────
console.log('13. a lost callback, with and without a page open');
{
	seedProject('lost');
	const a = await publish('lost');
	const aJob = a.featurePictures?.jobRef ?? '';
	await leaves(aJob, 'queued');
	check(
		'the play staged its files',
		under(infoShotCapturePrefix(scopeOf('lost'), aJob)).length > 0,
	);
	// The callback never comes and nobody reads the status: the row simply stays as it is.
	const job = rows.get(aJob)!;
	job.createdAt = new Date(Date.now() - 21 * MIN);
	job.updatedAt = job.createdAt;
	check('unread, the job is still playing 21 minutes later', rows.get(aJob)?.state === 'playing');
	const cancels = asked('POST /cancel');
	const b = await publish('lost');
	check(
		'the next publish expires it, deletes its staging, tells the player, and starts another',
		rows.get(aJob)?.state === 'expired' &&
			under(infoShotCapturePrefix(scopeOf('lost'), aJob)).length === 0 &&
			asked('POST /cancel') === cancels + 1 &&
			b.featurePictures?.state === 'started' &&
			b.featurePictures.jobRef !== aJob,
		[rows.get(aJob)?.state, b.featurePictures],
	);
	check(
		'a callback for the expired job then changes nothing',
		(await callBack(aJob, { status: 'finished', report: { slots: [] } })).body.recorded === false,
	);

	// Game Maker open: its status read asks the player, and settles the job the callback missed.
	const bJob = b.featurePictures?.jobRef ?? '';
	await leaves(bJob, 'queued');
	player.progress.set(bJob, { status: 'finished', report: await playOut(bJob, 1) });
	rows.get(bJob)!.updatedAt = new Date(Date.now() - MIN);
	const read = await makerStatus('lost');
	const pointer = await pointerOf('lost');
	check(
		"Game Maker's status read settles it from the player's /progress, and re-stages",
		read.status === 200 &&
			read.body.job.state === 'applied' &&
			read.body.job.result.restage === 'live' &&
			pointer.live?.infoShotsOf === b.snapshot.id,
		read.body.job,
	);
	check(
		'which the page reads as "<n> feature pictures captured"',
		view.infoShotPublishLine(b.featurePictures, view.infoShotCaptureStatusFrom(read.body)).text ===
			`${N} feature pictures captured`,
	);

	// No page open, but a publish: it asks the player about the job it finds, without waiting.
	seedProject('lost2');
	const c = await publish('lost2');
	const cJob = c.featurePictures?.jobRef ?? '';
	await leaves(cJob, 'queued');
	player.progress.set(cJob, { status: 'finished', report: await playOut(cJob, 1) });
	rows.get(cJob)!.updatedAt = new Date(Date.now() - MIN);
	const d = await publish('lost2');
	await leaves(cJob, 'playing');
	check(
		'a publish that finds a job playing attaches, and has the player asked about it',
		d.featurePictures?.state === 'attached' && rows.get(cJob)?.state === 'applied',
		[d.featurePictures, rows.get(cJob)?.state],
	);
	const active = await jobs.capturingProjects();
	check(
		'the projects with a capture running are the ones Game Maker follows when it opens',
		active.has('wait_a') && active.has('newer') && !active.has('lost2') && !active.has('main'),
		[...active],
	);
}

// ── 14. A capture that cannot be queued ─────────────────────────────────────────────────────────
console.log('14. a capture that cannot be queued fails nothing');
{
	seedProject('nojob');
	table.insertFails = true;
	const a = await quietly(() => publish('nojob'));
	table.insertFails = false;
	check(
		'the database refusing the job: the game is published, and the answer says why not captured',
		a.featurePictures?.state === 'not-started' &&
			/did not answer/.test(a.featurePictures.message ?? '') &&
			(await pointerOf('nojob')).current === a.snapshot.id &&
			GAMES.has('nojob'),
		a.featurePictures,
	);
	// The image index stops answering once the snapshot is assembled: only the capture reads it then.
	seedProject('noindex');
	assemble.during = () => {
		r2.failRead = `${SUB.infoShots(CLIENT, 'noindex')}/index.json`;
	};
	const b = await quietly(() => publish('noindex'));
	r2.failRead = '';
	check(
		'an image index that cannot be read: published all the same, and no job',
		b.featurePictures?.state === 'not-started' &&
			(await pointerOf('noindex')).current === b.snapshot.id &&
			jobsOf('noindex').length === 0,
		b.featurePictures,
	);
	check(
		'the line for it is an error with the reason in its tooltip',
		view.infoShotPublishLine(a.featurePictures, null).tone === 'error' &&
			/did not answer/.test(view.infoShotPublishLine(a.featurePictures, null).details[0]),
	);
}

// ── 15. Game Maker's status route ───────────────────────────────────────────────────────────────
console.log('15. the status route');
{
	const ok = await makerStatus('main');
	check(
		'it answers the status the config route answers',
		ok.status === 200 &&
			same(Object.keys(ok.body).sort(), ['captured', 'configured', 'job', 'stale', 'unsupported']),
		ok.body,
	);
	const counts = () => [r2Calls, dbCalls, scopeAsked];
	let before = counts();
	gate.tool = 403;
	const noTool = await makerStatus('main');
	gate.tool = 0;
	check(
		'without Game Maker: refused before the project is looked at or anything is read',
		noTool.status === 403 && same(counts(), before),
		[noTool.status, counts(), before],
	);
	check('without a session: 401', (await makerStatus('main', {})).status === 401);
	before = [r2Calls, dbCalls];
	gate.scope = 1;
	const noProject = await makerStatus('main');
	gate.scope = 0;
	check(
		'without the project: refused before anything is read',
		noProject.status === 403 && same([r2Calls, dbCalls], before),
		noProject.status,
	);
	const all = JSON.stringify([
		ok.body,
		(await makerStatus('lost')).body,
		(await makerStatus('wait_a')).body,
	]);
	check(
		'no answer carries the secret, a token, a presigned URL or an R2 key',
		!all.includes(SECRET) && !/sig=|r2\.test|Bearer|acme\//.test(all),
	);
	const published = JSON.stringify(await publish('main'));
	check(
		"nor does a publish's answer about the pictures",
		!published.includes(SECRET) && !/sig=|r2\.test|Bearer/.test(published),
	);
}

// ── Helpers of the sections below ───────────────────────────────────────────────────────────────
/** A promise a fixture holds a writer at, and lets go of. */
function holdPoint() {
	let open = () => {};
	let arrive = () => {};
	const opened = new Promise<void>((resolve) => (open = resolve));
	const reached = new Promise<void>((resolve) => (arrive = resolve));
	return {
		open,
		reached,
		wait: () => {
			arrive();
			return opened;
		},
	};
}
/** Wait for something that happens after a publish has answered (a re-stage it did not await). */
async function eventually<T>(what: string, read: () => Promise<T>, ok: (value: T) => boolean) {
	for (let i = 0; i < 400; i++) {
		const value = await read();
		if (ok(value)) return value;
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
	throw new Error(`fixture: never saw ${what}`);
}
const picturesOf = (projectKey: string, id: string) =>
	Object.keys((bundleOf(projectKey, id).infoShots ?? {}) as object).length;
const snapshotFolders = (projectKey: string) => [
	...new Set(
		under(`${SUB.published(CLIENT, projectKey)}/`)
			.map((key) => key.slice(`${SUB.published(CLIENT, projectKey)}/`.length).split('/')[0])
			.filter((id) => id !== 'pointer.json'),
	),
];

// ── 16. The deployment's switch ─────────────────────────────────────────────────────────────────
console.log('16. Publish captures only where the deployment has them switched on');
{
	const written = (projectKey: string, snapshotId: string, before: Map<string, string>) =>
		changedKeys(before).map((key) => {
			const clean = (text: string) =>
				text
					.replaceAll(projectKey, 'PROJECT')
					.replaceAll(snapshotId, 'SNAPSHOT')
					.replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, 'TIME');
			const body =
				key === TEST_SERVER_MANIFEST_KEY
					? JSON.stringify(JSON.parse(text(key)).games[projectKey])
					: bucket.has(key)
						? text(key)
						: null;
			return [clean(key), body === null ? null : clean(body)];
		});
	delete process.env.INFO_SHOT_PUBLISH_CAPTURE;
	seedProject('flag_a');
	seedProject('flag_b');
	// What earlier publishes left running (the re-stage a `fresh` one does not wait for) is over.
	await new Promise((resolve) => setTimeout(resolve, 60));
	const calls = { db: dbCalls, player: player.calls.length, jobs: rows.size };
	let before = bucketState();
	let reads = r2Calls;
	const bare = await publish('flag_a', { featurePictures: false });
	const bareReads = r2Calls - reads;
	const wroteBare = written('flag_a', bare.snapshot.id, before);
	before = bucketState();
	reads = r2Calls;
	const plain = await publish('flag_b');
	const wrotePlain = written('flag_b', plain.snapshot.id, before);
	check(
		'off (the default), with the capture service set up and every picture missing: the publish writes and reads what one that looks at no picture does',
		wroteBare.length > 5 && same(wroteBare, wrotePlain) && r2Calls - reads === bareReads,
		{ reads: [bareReads, r2Calls - reads] },
	);
	check(
		'it reads no job, writes no row, calls no player, and its answer has no word of pictures',
		dbCalls === calls.db &&
			player.calls.length === calls.player &&
			rows.size === calls.jobs &&
			!('featurePictures' in plain),
		Object.keys(plain),
	);
	for (const [value, on] of [
		['0', false],
		['yes', false],
		['true', true],
		['1', true],
	] as const) {
		process.env.INFO_SHOT_PUBLISH_CAPTURE = value;
		check(
			`INFO_SHOT_PUBLISH_CAPTURE=${value} is ${on ? 'on' : 'off'}`,
			jobs.infoShotPublishCaptureOn() === on,
		);
	}

	// Game Config's button does not depend on it.
	delete process.env.INFO_SHOT_PUBLISH_CAPTURE;
	const byHand = await jobs.requestInfoShotCapture(scopeOf('flag_b'), {
		source: { kind: 'project' },
		reason: 'manual',
		userId: USER.id,
	});
	await byHand.submission;
	await land(byHand.job.jobRef, 1);
	check(
		'off: a capture from Game Config still runs and stores its pictures',
		rows.get(byHand.job.jobRef)?.state === 'applied' &&
			(await loadInfoShots(CLIENT, 'flag_b')).doc.shots[infoShotAutoKey(PLANNED[0])]?.source ===
				'capture',
	);

	// Switched off while a Publish capture is in flight: it lands in the project and moves nothing.
	process.env.INFO_SHOT_PUBLISH_CAPTURE = '1';
	seedProject('flag_c');
	const live = await publish('flag_c');
	delete process.env.INFO_SHOT_PUBLISH_CAPTURE;
	before = bucketState();
	await land(live.featurePictures!.jobRef!, 1);
	const row = rows.get(live.featurePictures!.jobRef!);
	const pointer = await pointerOf('flag_c');
	check(
		'switched off mid-capture: the pictures are stored and no published pointer moves',
		row?.state === 'applied' &&
			row.result?.taken === N &&
			row.result.restage === undefined &&
			pointer.current === live.snapshot.id &&
			pointer.snapshots.length === 1 &&
			!changedKeys(before).some((key) => key.includes('/published/')),
		[row?.result, pointer.current],
	);
	process.env.INFO_SHOT_PUBLISH_CAPTURE = '1';
}

// ── 17. An engine release makes no picture stale ────────────────────────────────────────────────
console.log('17. an engine release is not in the basis');
{
	seedProject('engine');
	const first = await publish('engine');
	await land(first.featurePictures!.jobRef!, 1);
	const basis = await infoShotBasis(scopeOf('engine'));
	put(
		'test_server/_runtime/lines/current.json',
		JSON.stringify({ runtimeId: 'lines', version: '1.2.4', commit: 'def' }),
	);
	put('test_server/_runtime/lines@1.2.4/index.html', '<html>');
	const after = await publish('engine');
	check(
		'after a runtime release the basis is what it was, and the next publish starts no capture',
		(await infoShotBasis(scopeOf('engine'))) === basis &&
			after.featurePictures?.state === 'fresh' &&
			jobsOf('engine').length === 1 &&
			(await makerStatus('engine')).body.stale === false,
		after.featurePictures,
	);
	editArt('engine', 2);
	check('the art still is', (await infoShotBasis(scopeOf('engine'))) !== basis);
}

// ── 18. Retention ───────────────────────────────────────────────────────────────────────────────
console.log('18. a version and the one made from it when its pictures landed count once');
{
	const meta = (id: string, infoShotsOf?: string) => ({
		id,
		createdAt: '',
		by: null,
		flow: 'absent' as const,
		runtime: 'lines',
		files: 0,
		bytes: 0,
		...(infoShotsOf ? { infoShotsOf } : {}),
	});
	const day = (n: number, suffix = '0000') => `2026120${n}T101530Z-${suffix}`;
	const plain = [1, 2, 3, 4, 5, 6, 7].map((n) => meta(day(n)));
	check(
		'without a re-staged version the rule is what it was: the five newest',
		same(
			pub.retain(plain, day(7)).map((s: Meta) => s.id),
			[7, 6, 5, 4, 3].map((n) => day(n)),
		) &&
			same(
				pub.retain(plain, day(1)).map((s: Meta) => s.id),
				[7, 6, 5, 4, 1].map((n) => day(n)),
			),
	);
	const each = [1, 2, 3, 4, 5, 6].flatMap((n) => [meta(day(n)), meta(day(n, 'ffff'), day(n))]);
	const kept = pub.retain(each, day(6, 'ffff')).map((s: Meta) => s.id);
	check(
		'six publishes whose captures all landed: five versions stay, each with both its snapshots',
		kept.length === 10 &&
			[2, 3, 4, 5, 6].every((n) => kept.includes(day(n)) && kept.includes(day(n, 'ffff'))) &&
			!kept.includes(day(1)) &&
			!kept.includes(day(1, 'ffff')),
		kept,
	);
	check(
		'so players can still be taken back to each of the four publishes before the live one',
		[2, 3, 4, 5].every((n) => kept.includes(day(n))),
	);
	const rolledBack = pub.retain(each, day(1, 'ffff')).map((s: Meta) => s.id);
	check(
		'a live version older than the five newest is kept whole, in place of the oldest of them',
		rolledBack.includes(day(1)) &&
			rolledBack.includes(day(1, 'ffff')) &&
			!rolledBack.includes(day(2)) &&
			rolledBack.length === 10,
		rolledBack,
	);

	// Through real publishes: each a second apart (snapshot ids have one-second resolution).
	seedProject('keep');
	mock.timers.enable({ apis: ['Date'], now: Date.now() });
	const published: string[] = [];
	for (let art = 1; art <= 6; art++) {
		editArt('keep', art);
		const out = await publish('keep');
		await land(out.featurePictures!.jobRef!, art);
		published.push(out.snapshot.id);
		if (art === 5) {
			const five = await pointerOf('keep');
			check(
				'five publishes, each re-staged: ten snapshots, and all four earlier publishes are there',
				five.snapshots.length === 10 &&
					published.every((id) => five.snapshots.some((snapshot) => snapshot.id === id)) &&
					five.live?.infoShotsOf === published[4],
				five.snapshots.map((snapshot) => snapshot.id),
			);
		}
		mock.timers.tick(1000);
	}
	mock.timers.reset();
	const six = await pointerOf('keep');
	const folders = snapshotFolders('keep');
	check(
		'the sixth drops the first version whole — both snapshots, and their files',
		six.snapshots.length === 10 &&
			!six.snapshots.some(
				(snapshot) => snapshot.id === published[0] || snapshot.infoShotsOf === published[0],
			) &&
			folders.length === 10 &&
			!folders.includes(published[0]),
		[six.snapshots.map((snapshot) => snapshot.id), folders],
	);
}

// ── 19. A capture that lands while the next publish assembles ───────────────────────────────────
console.log('19. a capture that lands while the next publish assembles');
{
	seedProject('during');
	const first = await publish('during');
	const jobRef = first.featurePictures!.jobRef!;
	await leaves(jobRef, 'queued');
	// The second publish's export has read the image index (empty); then the capture lands.
	assemble.during = () => land(jobRef, 1);
	const second = await publish('during');
	check(
		'the second publish shipped no picture, and found nothing to capture',
		picturesOf('during', second.snapshot.id) === 0 &&
			second.featurePictures?.state === 'fresh' &&
			jobsOf('during').length === 1,
		second.featurePictures,
	);
	const pointer = await eventually(
		'the pictures in the published game',
		() => pointerOf('during'),
		(p) => p.live?.infoShotsOf === second.snapshot.id,
	);
	check(
		'players are given them all the same: its snapshot is re-staged, with every picture',
		picturesOf('during', pointer.current) === N && asked('POST /play') >= 1,
		pointer.current,
	);
	const plays = asked('POST /play');
	// That look at the published snapshot is held: the publish must have answered without it.
	const looking = holdPoint();
	r2.before = (op, key) => {
		if (op !== 'listAllObjects' || !/\/published\/[^/]+\/deploy\/$/.test(key)) return;
		r2.before = null;
		return looking.wait();
	};
	const third = await Promise.race([
		publish('during'),
		new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
	]);
	await looking.reached;
	check(
		'a publish does not wait for that look: it answers while it is still held',
		third !== null && third.featurePictures?.state === 'fresh',
		third?.featurePictures,
	);
	looking.open();
	if (!third) throw new Error('fixture: the publish waited for the re-stage');
	check(
		'and the publish after that ships them itself and re-stages nothing',
		picturesOf('during', third.snapshot.id) === N && asked('POST /play') === plays,
	);
	await new Promise((resolve) => setTimeout(resolve, 30));
	check('(no successor is made of it)', (await pointerOf('during')).current === third.snapshot.id);

	// The same with a capture started in Game Config.
	seedProject('during_m');
	const byHand = await jobs.requestInfoShotCapture(scopeOf('during_m'), {
		source: { kind: 'project' },
		reason: 'manual',
		userId: USER.id,
	});
	await byHand.submission;
	assemble.during = () => land(byHand.job.jobRef, 1);
	const out = await publish('during_m');
	const after = await eventually(
		"Game Config's pictures in the published game",
		() => pointerOf('during_m'),
		(p) => p.live?.infoShotsOf === out.snapshot.id,
	);
	check(
		'a Game Config capture that landed during the assemble reaches the published game too',
		out.featurePictures?.state === 'fresh' && picturesOf('during_m', after.current) === N,
	);
}

// ── 20. Who gets a running capture's pictures ───────────────────────────────────────────────────
console.log('20. taking a running capture: the insert race, a claimed job, a slow older publish');
{
	// (a) Between this publish's look at the jobs and its insert, another request's job takes the
	// project's one slot.
	seedProject('slot');
	const older = await publish('slot', { featurePictures: false });
	const basis = await infoShotBasis(scopeOf('slot'));
	table.beforeInsert = async () => {
		await twin.insertInfoShotJob(
			{
				jobRef: 'dp_00000000000000aa',
				clientKey: CLIENT,
				projectKey: 'slot',
				source: 'snapshot',
				snapshotId: older.snapshot.id,
				reason: 'publish',
				requestedBy: null,
				basis,
			},
			new Date(),
		);
	};
	const lost = await publish('slot');
	check(
		'a publish whose insert lost takes the job that won, when that job captures the same art',
		lost.featurePictures?.state === 'attached' &&
			lost.featurePictures.jobRef === 'dp_00000000000000aa' &&
			(lost.featurePictures as { adopted?: boolean }).adopted === true &&
			rows.get('dp_00000000000000aa')?.snapshotId === lost.snapshot.id &&
			jobsOf('slot').length === 1,
		[lost.featurePictures, rows.get('dp_00000000000000aa')?.snapshotId],
	);
	await twin.finishInfoShotJob('dp_00000000000000aa', { state: 'failed', error: 'x' }, new Date());

	// (b) The job is already claimed by its settle when the next publish takes it.
	seedProject('claimed');
	const p1 = await publish('claimed');
	const j1 = p1.featurePictures!.jobRef!;
	await leaves(j1, 'queued');
	const report = await playOut(j1, 1);
	const applying = holdPoint();
	r2.before = (op, key) => {
		if (op !== 'getObjectBytes' || !key.includes('/captures/')) return;
		r2.before = null;
		return applying.wait();
	};
	const settle = callBack(j1, { status: 'finished', report });
	await applying.reached;
	const p2 = await publish('claimed');
	check(
		'a publish that finds the job mid-settle takes it',
		p2.featurePictures?.state === 'attached' &&
			(p2.featurePictures as { adopted?: boolean }).adopted === true &&
			rows.get(j1)?.snapshotId === p2.snapshot.id,
		p2.featurePictures,
	);
	applying.open();
	await settle;
	const afterB = await pointerOf('claimed');
	check(
		'and is told the truth: the settle re-stages the snapshot the job names NOW',
		rows.get(j1)?.state === 'applied' &&
			rows.get(j1)?.result?.restage === 'live' &&
			afterB.live?.infoShotsOf === p2.snapshot.id &&
			picturesOf('claimed', afterB.current) === N,
		[rows.get(j1)?.result, afterB.live],
	);

	// (b2) The job is taken between the settle's re-stage and its finish.
	seedProject('between');
	const q1 = await publish('between');
	const k1 = q1.featurePictures!.jobRef!;
	let q2: Published | null = null;
	r2.beforeCopy = async () => {
		q2 = await publish('between');
	};
	await land(k1, 1);
	const afterB2 = await pointerOf('between');
	const taken = q2 as Published | null;
	// By then the pictures are in the project, so the newer publish shipped them itself: the
	// settle finds nothing to add to it, and says so of THAT snapshot, not of the one it left.
	check(
		'taken while the settle was re-staging the older snapshot: it goes round for the newer one',
		taken?.featurePictures?.state === 'attached' &&
			rows.get(k1)?.state === 'applied' &&
			rows.get(k1)?.snapshotId === taken.snapshot.id &&
			rows.get(k1)?.result?.restage === 'unchanged' &&
			afterB2.current === taken.snapshot.id &&
			picturesOf('between', afterB2.current) === N &&
			jobsOf('between').length === 1,
		[rows.get(k1)?.result, afterB2.live, taken?.featurePictures],
	);
	check(
		'and leaves no half-made snapshot behind',
		same(
			snapshotFolders('between').sort(),
			afterB2.snapshots.map((snapshot) => snapshot.id).sort(),
		),
		snapshotFolders('between'),
	);

	// (c) An older publish is slow between its commit and its decision; a newer one goes live and
	// takes the job first.
	seedProject('slow');
	const r0 = await publish('slow');
	const m1 = r0.featurePictures!.jobRef!;
	await leaves(m1, 'queued');
	const held = holdPoint();
	refresh.hold = held.wait;
	const olderPublish = publish('slow');
	await held.reached;
	const newer = await publish('slow');
	held.open();
	const late = await olderPublish;
	check(
		'the newer publish has the job; the older one, arriving later, does not take it back',
		(newer.featurePictures as { adopted?: boolean }).adopted === true &&
			late.featurePictures?.state === 'attached' &&
			(late.featurePictures as { adopted?: boolean }).adopted === false &&
			rows.get(m1)?.snapshotId === newer.snapshot.id &&
			(await pointerOf('slow')).current === newer.snapshot.id,
		[newer.featurePictures, late.featurePictures, rows.get(m1)?.snapshotId],
	);
	await land(m1, 1);
	check(
		'so the pictures reach the version players are on',
		(await pointerOf('slow')).live?.infoShotsOf === newer.snapshot.id,
	);
}

// ── 21. A settle that dies after the pointer moved ──────────────────────────────────────────────
console.log('21. a settle that dies after the swap is told what it did');
{
	seedProject('died');
	const out = await publish('died');
	const jobRef = out.featurePictures!.jobRef!;
	await leaves(jobRef, 'queued');
	const report = await playOut(jobRef, 1);
	// The re-stage commits; then the process loses its database (neither the finish nor the
	// release lands), as when it is killed.
	r2.before = (op, key) => {
		if (op === 'getObjectBytes' && key.includes('/captures/')) return;
	};
	const realWrite = r2.failWrite;
	r2.failWrite = (key) => {
		if (key === publishedPointerKey(CLIENT, 'died')) table.down = true;
		return null;
	};
	let threw = false;
	await quietly(async () => {
		try {
			await callBack(jobRef, { status: 'finished', report });
		} catch {
			threw = true;
		}
	});
	r2.failWrite = realWrite;
	r2.before = null;
	table.down = false;
	const swapped = await pointerOf('died');
	check(
		'the pointer moved and the job is still playing, under a claim nobody holds',
		threw &&
			swapped.live?.infoShotsOf === out.snapshot.id &&
			rows.get(jobRef)?.state === 'playing' &&
			rows.get(jobRef)?.claimedAt !== null,
		[threw, swapped.live, rows.get(jobRef)?.state],
	);
	rows.get(jobRef)!.claimedAt = new Date(Date.now() - 3 * MIN);
	const before = bucketState();
	const again = await callBack(jobRef, { status: 'finished', report });
	const after = await pointerOf('died');
	check(
		'the retry after the claim lapsed ends it applied and LIVE, not superseded',
		again.body.recorded === true &&
			rows.get(jobRef)?.state === 'applied' &&
			rows.get(jobRef)?.result?.restage === 'live',
		rows.get(jobRef)?.result,
	);
	check(
		'and writes no second snapshot',
		after.current === swapped.current &&
			after.snapshots.length === 2 &&
			!changedKeys(before).some((key) => key.includes('/published/')),
		changedKeys(before),
	);
}

// ── 22. Who is live is read past the pointer cache ──────────────────────────────────────────────
console.log('22. the re-stage reads who is live past the pointer cache');
{
	seedProject('cache');
	const zero = await publish('cache', { featurePictures: false });
	const byHand = await jobs.requestInfoShotCapture(scopeOf('cache'), {
		source: { kind: 'project' },
		reason: 'manual',
		userId: USER.id,
	});
	await byHand.submission;
	await land(byHand.job.jobRef, 1);
	// This process caches the pointer (a player boots), then ANOTHER process publishes: the
	// pointer object changes under the cache.
	await boot('cache');
	const one = pub.newSnapshotId(new Date(Date.now() + 5000));
	for (const key of under(snapshotPrefix('cache', zero.snapshot.id))) {
		bucket.set(key.replace(zero.snapshot.id, one), bucket.get(key)!);
	}
	const stored = JSON.parse(text(publishedPointerKey(CLIENT, 'cache')));
	put(
		publishedPointerKey(CLIENT, 'cache'),
		JSON.stringify({
			version: 1,
			current: one,
			snapshots: [{ ...stored.snapshots[0], id: one }, ...stored.snapshots],
		}),
	);
	check(
		'this process still holds the pointer from before the other publish',
		(await pub.currentPointer(CLIENT, 'cache'))?.current === zero.snapshot.id,
	);
	const outcome = await restageInfoShots(scopeOf('cache'), one);
	check(
		"the other process's snapshot is re-staged, not taken for superseded",
		outcome === 'live' && (await pointerOf('cache')).live?.infoShotsOf === one,
		outcome,
	);
}

// ── 23. Stale pictures that cannot be retaken ───────────────────────────────────────────────────
console.log('23. stale pictures that cannot be retaken are not asked for at every publish');
{
	seedProject('stuck');
	const first = await publish('stuck');
	await land(first.featurePictures!.jobRef!, 1);
	editArt('stuck', 2);
	const second = await publish('stuck');
	check('the art changed ⇒ a capture', second.featurePictures?.why === 'stale');
	const failing = Object.fromEntries(PLANNED.map((block) => [block, 'a wait timed out']));
	await land(second.featurePictures!.jobRef!, 2, failing);
	check(
		'the play ran and could take nothing: the job failed, with each rule it tried',
		rows.get(second.featurePictures!.jobRef!)?.state === 'failed' &&
			rows.get(second.featurePictures!.jobRef!)?.result?.skipped.length === N,
	);
	const plays = asked('POST /play');
	const third = await publish('stuck');
	const said = view.infoShotPublishLine(third.featurePictures, null);
	check(
		'the next publish of the same art starts none, and does not call them up to date',
		third.featurePictures?.state === 'fresh' &&
			(third.featurePictures as { untaken?: number }).untaken === N &&
			jobsOf('stuck').length === 2 &&
			asked('POST /play') === plays &&
			said.tone === 'warn' &&
			/could not be captured/.test(said.text),
		[third.featurePictures, said],
	);
	const failed = view.infoShotPublishLine(
		second.featurePictures,
		(await makerStatus('stuck')).body,
	);
	check(
		'and the failed capture said so: Publish tries again when the art changes',
		failed.tone === 'error' && /when the game's art changes/.test(failed.details.join(' ')),
		failed,
	);
	check(
		'the published game keeps the pictures it had',
		picturesOf('stuck', third.snapshot.id) === N,
	);
	editArt('stuck', 3);
	const fourth = await publish('stuck');
	check(
		'new art ⇒ it is tried again',
		fourth.featurePictures?.state === 'started' && jobsOf('stuck').length === 3,
		fourth.featurePictures,
	);
	await land(fourth.featurePictures!.jobRef!, 3);
}

// ── 24. A commit that fails ─────────────────────────────────────────────────────────────────────
console.log(
	'24. a re-stage whose pointer write fails leaves nothing staged, and no live snapshot deleted',
);
{
	seedProject('refused');
	const out = await publish('refused');
	const jobRef = out.featurePictures!.jobRef!;
	await leaves(jobRef, 'queued');
	const report = await playOut(jobRef, 1);
	r2.failWrite = (key) => (key === publishedPointerKey(CLIENT, 'refused') ? 'refused' : null);
	let threw = false;
	await quietly(async () => {
		try {
			await callBack(jobRef, { status: 'finished', report });
		} catch {
			threw = true;
		}
	});
	r2.failWrite = null;
	check(
		'the pointer write is refused: the settle fails, players stay, and the staged snapshot is gone',
		threw &&
			(await pointerOf('refused')).current === out.snapshot.id &&
			same(snapshotFolders('refused'), [out.snapshot.id]) &&
			rows.get(jobRef)?.state === 'playing' &&
			rows.get(jobRef)?.claimedAt === null,
		snapshotFolders('refused'),
	);
	const retried = await callBack(jobRef, { status: 'finished', report });
	check(
		"the player's next delivery lands it",
		retried.body.recorded === true && rows.get(jobRef)?.result?.restage === 'live',
	);

	seedProject('landed');
	const two = await publish('landed');
	const job2 = two.featurePictures!.jobRef!;
	await leaves(job2, 'queued');
	const report2 = await playOut(job2, 1);
	r2.failWrite = (key) => (key === publishedPointerKey(CLIENT, 'landed') ? 'answer lost' : null);
	threw = false;
	await quietly(async () => {
		try {
			await callBack(job2, { status: 'finished', report: report2 });
		} catch {
			threw = true;
		}
	});
	r2.failWrite = null;
	const moved = await pointerOf('landed');
	check(
		'the pointer write landed and its answer was lost: the snapshot players are now on is not deleted',
		threw &&
			moved.live?.infoShotsOf === two.snapshot.id &&
			under(snapshotPrefix('landed', moved.current)).some((key) => key.endsWith('runtime.json')) &&
			(await boot('landed')).status === 200,
		[threw, moved.current],
	);
	const settled = await callBack(job2, { status: 'finished', report: report2 });
	check(
		'and the retry ends the job live without a second snapshot',
		settled.body.recorded === true &&
			rows.get(job2)?.result?.restage === 'live' &&
			(await pointerOf('landed')).snapshots.length === 2,
		rows.get(job2)?.result,
	);
}

// ── 25. A picture that changes under a copy ─────────────────────────────────────────────────────
console.log('25. a picture replaced under the export, or under the re-stage');
{
	const sized = async (w: number, h: number): Promise<Uint8Array> =>
		new Uint8Array(
			await sharp({
				create: { width: w, height: h, channels: 3, background: { r: 9, g: 9, b: 9 } },
			})
				.webp({ lossless: true })
				.toBuffer(),
		);
	seedProject('sizes');
	const first = await publish('sizes');
	await land(first.featurePictures!.jobRef!, 1);
	const KEY = infoShotAutoKey(PLANNED[0]);
	const source = infoShotKey(CLIENT, 'sizes', KEY);
	// A capture has put a new file and not yet written its entry: the index still says 4 × 3.
	const larger = await sized(8, 6);
	put(source, larger, 'image/webp');
	const shipped = await publish('sizes', { featurePictures: false });
	const index = bundleOf('sizes', shipped.snapshot.id).infoShots as Record<
		string,
		{ w: number; h: number }
	>;
	check(
		'the export ships the file with the size its own bytes have, not the one the index still holds',
		same([index[KEY].w, index[KEY].h], [8, 6]) &&
			filesOf('sizes', shipped.snapshot.id).get(`info-shots/${KEY}`) ===
				createHash('md5').update(larger).digest('hex'),
		index[KEY],
	);
	// Replaced between being sized and being copied: it is not shipped under the other's size.
	const largest = await sized(16, 12);
	r2.onCopy = (from, to) => {
		if (from !== source || !to.includes('/deploy/info-shots/')) return;
		r2.onCopy = null;
		put(source, largest, 'image/webp');
	};
	const raced = await quietly(() => publish('sizes', { featurePictures: false }));
	const racedIndex = (bundleOf('sizes', raced.snapshot.id).infoShots ?? {}) as Record<
		string,
		unknown
	>;
	check(
		'replaced under the copy: that picture is left out of this version rather than mis-sized',
		!(KEY in racedIndex) && !filesOf('sizes', raced.snapshot.id).has(`info-shots/${KEY}`),
		racedIndex[KEY],
	);

	seedProject('pinned');
	const out = await publish('pinned');
	const jobRef = out.featurePictures!.jobRef!;
	await leaves(jobRef, 'queued');
	const report = await playOut(jobRef, 1);
	const pinned = infoShotKey(CLIENT, 'pinned', KEY);
	r2.onCopy = (from, to) => {
		if (from !== pinned || !to.includes('/published/')) return;
		r2.onCopy = null;
		put(pinned, larger, 'image/webp');
	};
	let threw = false;
	await quietly(async () => {
		try {
			await callBack(jobRef, { status: 'finished', report });
		} catch {
			threw = true;
		}
	});
	check(
		'replaced under the re-stage: nothing goes live with a file its index does not fit, nothing is left staged',
		threw &&
			(await pointerOf('pinned')).current === out.snapshot.id &&
			same(snapshotFolders('pinned'), [out.snapshot.id]) &&
			rows.get(jobRef)?.state === 'playing',
		snapshotFolders('pinned'),
	);
	await callBack(jobRef, { status: 'failed', error: 'cancelled' });
}

console.info = realInfo;
console.log(`\n${checks} checks, ${failures} failed`);
process.exit(failures ? 1 : 0);
