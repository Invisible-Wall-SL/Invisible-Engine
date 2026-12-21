/**
 * Contract check for the edit lease's internals (`$lib/server/lease.ts` and its Python twin):
 *   pnpm --filter launcher-api check:lease-internals
 *
 * Who may ask for a lease is `check-lease-scope.ts`. This is what the lease then does, as the
 * 2026-12-21 audit read it (`docs/reports/2026-12-21-lease-internals.md`).
 *
 * Always (CI's Lint job has no database):
 *  - the pure predicates the SQL transcribes: free, expired or already ours is takeable, and a
 *    lease is live through the instant it expires;
 *  - the Python twin (`services/_shared/iw_common/lease.py`) keeps the same timings, the same
 *    record fields and the same edges, so a move onto `doc_leases` stays a transport swap.
 *
 * With `DATABASE_URL` pointing at a throwaway Postgres, the REAL `lease.ts` over the committed
 * migrations (`DATABASE_URL=postgres://… pnpm --filter launcher-api check:lease-internals`). Only
 * `db/index.ts` is replaced, to point Drizzle at that database:
 *  - of many sessions acquiring one free doc at once, exactly one holds it;
 *  - a live lease is refused to anyone else and renewed only by its holder;
 *  - after a takeover, the old holder's heartbeat answers not-held and its release deletes nothing;
 *  - an expired lease is takeable, and the old holder's late heartbeat does not take it back;
 *  - what the design doc's open question describes is what happens: the holder is the SESSION, so
 *    a second tab of one session is granted the lease and its release removes the row under the
 *    first. A change to a per-tab holder must change these checks with it.
 */
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getTableColumns } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import * as schema from '../src/lib/server/db/schema.ts';

const src = (rel: string) => new URL(`../src/${rel}`, import.meta.url).href;
const repoText = (rel: string) =>
	readFileSync(fileURLToPath(new URL(`../../../${rel}`, import.meta.url)), 'utf8');

let checks = 0;
let failures = 0;
function check(label: string, actual: unknown, expected: unknown): void {
	checks++;
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) return;
	failures++;
	console.error(`FAIL  ${label}\n        expected ${e}\n        got      ${a}`);
}

const DATABASE_URL = process.env.DATABASE_URL;
const sql = DATABASE_URL ? postgres(DATABASE_URL, { max: 12, onnotice: () => {} }) : null;
const pgDb = sql ? drizzle(sql, { schema }) : null;
mock.module(src('lib/server/db/index.ts'), {
	namedExports: {
		schema,
		getDb: () => {
			if (!pgDb) throw new Error('fixture: no database in the offline pass');
			return pgDb;
		},
	},
});

const lease = await import(src('lib/server/lease.ts'));
type LeaseKey = import('../src/lib/server/lease.ts').LeaseKey;
type LeaseHolder = import('../src/lib/server/lease.ts').LeaseHolder;

// ── The pure predicates ───────────────────────────────────────────────────────
{
	const mine: LeaseHolder = { userId: 'u-a', sessionId: 's-1' };
	const otherTab: LeaseHolder = { userId: 'u-a', sessionId: 's-2' };
	const row = { holderUserId: 'u-a', holderSessionId: 's-1', expiresAt: new Date(10_000) };
	check('no lease is takeable', lease.isTakeable(null, mine, 0), true);
	check('our own live lease is takeable', lease.isTakeable(row, mine, 0), true);
	check("another session's live lease is not", lease.isTakeable(row, otherTab, 9_999), false);
	check('nor at the instant it expires', lease.isTakeable(row, otherTab, 10_000), false);
	check('one millisecond later it is', lease.isTakeable(row, otherTab, 10_001), true);
	check('one user in two sessions is two holders', lease.isSameHolder(row, otherTab), false);
	check(
		'heartbeat 10 s, expiry 45 s',
		[lease.LEASE_HEARTBEAT_MS, lease.LEASE_TTL_MS],
		[10_000, 45_000],
	);
}

// ── The Python twin ───────────────────────────────────────────────────────────
{
	const py = repoText('services/_shared/iw_common/lease.py');
	const constant = (name: string) =>
		Number((py.match(new RegExp(`^${name} = ([0-9_]+)$`, 'm'))?.[1] ?? '').replaceAll('_', ''));
	check(
		'lease.py keeps the same heartbeat and expiry',
		[constant('LEASE_HEARTBEAT_MS'), constant('LEASE_TTL_MS')],
		[lease.LEASE_HEARTBEAT_MS, lease.LEASE_TTL_MS],
	);
	const rowBody = py.slice(py.indexOf('def _row('), py.indexOf('def read('));
	check(
		'its record carries the doc_leases columns, and only holderName besides',
		[...rowBody.matchAll(/"([A-Za-z]+)":|row\["([A-Za-z]+)"\]/g)].map((m) => m[1] ?? m[2]),
		[...Object.keys(getTableColumns(schema.docLeases)), 'holderName'],
	);
	check(
		'its key is <client>/<project>/_leases/<tool>/<doc>.json',
		/f"\{self\.client_key\}\/\{self\.project_key\}\/_leases\/"\s+f"\{self\.tool_id\}\/\{self\.doc_key\}\.json"/.test(
			py,
		),
		true,
	);
	check(
		'it is takeable on the same edge (expiresAt < now)',
		py.includes('return ms(row.get("expiresAt")) < now_ms'),
		true,
	);
	check(
		'and live on the same edge (expiresAt >= now)',
		py.includes('ms(row.get("expiresAt")) >= _now_ms()'),
		true,
	);
	const ts = readFileSync(fileURLToPath(src('lib/server/lease.ts')), 'utf8');
	check(
		'lease.ts takes over on expires_at < now() and reads live on expires_at >= now()',
		[
			ts.includes('setWhere: sql`${docLeases.expiresAt} < now() or (${sameHolderSql})`'),
			ts.includes('sql`${docLeases.expiresAt} >= now()`'),
		],
		[true, true],
	);
}

// ── The real module over Postgres ─────────────────────────────────────────────
if (sql) {
	await migrate(pgDb!, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
	await sql`delete from doc_leases`;
	for (const [id, name] of [
		['u-a', 'Ana'],
		['u-b', null],
	] as const) {
		await sql`insert into users (id, email, name) values (${id}, ${`${id}@test.invalid`}, ${name}) on conflict do nothing`;
	}
	const key = (docKey: string): LeaseKey => ({
		toolId: 'editor',
		clientKey: 'acme',
		projectKey: 'slots',
		docKey,
	});
	const a1: LeaseHolder = { userId: 'u-a', sessionId: 'a-1' };
	const a2: LeaseHolder = { userId: 'u-a', sessionId: 'a-2' };
	const b1: LeaseHolder = { userId: 'u-b', sessionId: 'b-1' };
	const holderOf = async (k: LeaseKey): Promise<string | null> => {
		const [row] =
			await sql`select holder_session_id as s from doc_leases where tool_id = ${k.toolId} and client_key = ${k.clientKey} and project_key = ${k.projectKey} and doc_key = ${k.docKey}`;
		return row?.s ?? null;
	};
	const expire = (k: LeaseKey) =>
		sql`update doc_leases set expires_at = now() - interval '1 second' where doc_key = ${k.docKey}`;

	// One free doc, many sessions at once.
	{
		const k = key('race');
		const answers = await Promise.all(
			Array.from({ length: 24 }, (_, i) =>
				lease.acquire(k, { userId: i % 2 ? 'u-a' : 'u-b', sessionId: `racer-${i}` }),
			),
		);
		const winners = answers.filter((r) => r.held);
		check('postgres: of 24 sessions acquiring one free doc, one holds it', winners.length, 1);
		check(
			'postgres: every loser is told the same holder, the one in the row',
			[
				...new Set(
					answers.flatMap((r) => (r.held ? [] : [r.heldBy.sessionId])).concat([await holderOf(k)]),
				),
			],
			[winners[0]?.lease.holderSessionId],
		);
	}

	// A live lease.
	const doc = key('editor');
	const first = await lease.acquire(doc, a1);
	check('postgres: a free doc is granted', first.held, true);
	const refused = await lease.acquire(doc, b1);
	check(
		'postgres: a live lease is refused to another user, naming the holder',
		[refused.held, !refused.held && refused.heldBy.sessionId],
		[false, 'a-1'],
	);
	check(
		'postgres: and to the same user in another session',
		(await lease.acquire(doc, a2)).held,
		false,
	);
	const again = await lease.acquire(doc, a1);
	check(
		'postgres: the holder re-acquires, keeping when it first took it',
		[again.held, again.held && again.lease.acquiredAt.getTime()],
		[true, first.held && first.lease.acquiredAt.getTime()],
	);
	const strangerBeat = await lease.heartbeat(doc, b1);
	check(
		"postgres: someone else's heartbeat extends nothing and names the holder",
		[strangerBeat.held, !strangerBeat.held && strangerBeat.heldBy?.sessionId],
		[false, 'a-1'],
	);
	await lease.release(doc, b1);
	check("postgres: someone else's release deletes nothing", await holderOf(doc), 'a-1');
	check(
		'postgres: liveLeases reports the holder by name, and by email when there is none',
		[
			await lease.liveLeases([doc, key('nobody')]),
			(await lease.takeover(key('b-doc'), b1)) && (await lease.liveLeases([key('b-doc')])),
		],
		[
			[{ toolId: 'editor', docKey: 'editor', holderSessionId: 'a-1', holderName: 'Ana' }],
			[
				{
					toolId: 'editor',
					docKey: 'b-doc',
					holderSessionId: 'b-1',
					holderName: 'u-b@test.invalid',
				},
			],
		],
	);

	// Takeover.
	const taken = await lease.takeover(doc, b1);
	check('postgres: takeover is granted over a live holder', taken.lease.holderSessionId, 'b-1');
	const lostBeat = await lease.heartbeat(doc, a1);
	check(
		"postgres: the old holder's heartbeat answers not-held and names the new one",
		[lostBeat.held, !lostBeat.held && lostBeat.heldBy?.sessionId],
		[false, 'b-1'],
	);
	await lease.release(doc, a1);
	check("postgres: the old holder's release leaves the new lease", await holderOf(doc), 'b-1');
	check(
		'postgres: the old holder cannot acquire it back while it is live',
		(await lease.acquire(doc, a1)).held,
		false,
	);

	// Expiry.
	await expire(doc);
	check('postgres: an expired lease is not live', await lease.liveLeases([doc]), []);
	const lateBeat = await lease.heartbeat(doc, b1);
	check('postgres: its holder may still renew it while nobody has taken it', lateBeat.held, true);
	await expire(doc);
	const reclaimed = await lease.acquire(doc, a1);
	check(
		'postgres: an expired lease is granted to the next session, as a fresh acquisition',
		[
			reclaimed.held,
			reclaimed.held && reclaimed.lease.acquiredAt.getTime() > taken.lease.acquiredAt.getTime(),
		],
		[true, true],
	);
	check(
		"postgres: the expired holder's late heartbeat does not take it back",
		[(await lease.heartbeat(doc, b1)).held, await holderOf(doc)],
		[false, 'a-1'],
	);
	await lease.release(doc, a1);
	check("postgres: the holder's own release removes the row", await holderOf(doc), null);
	check(
		'postgres: a heartbeat on a released lease answers not-held with no holder',
		await lease.heartbeat(doc, a1),
		{ held: false, heldBy: null },
	);

	// The open question, as it is today: the holder is the session, not the tab.
	{
		const k = key('two-tabs');
		const tabOne = await lease.acquire(k, a1);
		const tabTwo = await lease.acquire(k, a1);
		check(
			'postgres (open question): a second tab of one session is granted the same lease',
			[tabOne.held, tabTwo.held],
			[true, true],
		);
		await lease.release(k, a1);
		check(
			'postgres (open question): its release removes the row under the first tab',
			[await holderOf(k), await lease.heartbeat(k, a1)],
			[null, { held: false, heldBy: null }],
		);
		check(
			'postgres (open question): and another user takes the gap',
			(await lease.acquire(k, b1)).held,
			true,
		);
	}

	await sql`delete from doc_leases`;
	await sql.end();
} else {
	console.log('check:lease-internals — DATABASE_URL not set: the Postgres pass was skipped');
}

if (failures) {
	console.error(`\n${failures} of ${checks} lease-internals checks FAILED`);
	process.exit(1);
}
console.log(`all ${checks} lease-internals checks pass`);
