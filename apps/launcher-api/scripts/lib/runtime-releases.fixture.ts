/**
 * The runtime rollback floor for irig rigs (docs/design/irig-format.md §7). Run:
 * pnpm exec tsx apps/launcher-api/scripts/lib/runtime-releases.fixture.ts
 *
 * A release records the irig schema revision it reads (`rigReader`); the "Runtime rollback"
 * workflow refuses a release that reads less than the launcher on `main` writes.
 *
 * And the release history (`releases.json`) is written as a compare-and-swap, over an in-memory R2
 * that honours `If-Match` / `If-None-Match`: two release runs of one runtime each keep their entry.
 */

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IRIG_SCHEMA_REVISION } from '../../../../packages/engine-rig/src/irig/schema.ts';
import {
	keys,
	promote,
	prune,
	readHistory,
	readPointerForSwap,
	rigReaderProblem,
	rigReaderRevision,
	updateHistory,
} from './runtime-releases.mjs';

let failures = 0;
let checks = 0;
function check(ok: boolean, what: string): void {
	checks++;
	if (!ok) {
		failures++;
		console.error(`  ✗ ${what}`);
	}
}

const floor = await rigReaderRevision();
check(
	floor === IRIG_SCHEMA_REVISION,
	`the scripts read revision ${floor}, the schema says ${IRIG_SCHEMA_REVISION}`,
);

const release = (rigReader?: number) => ({
	version: 'v',
	...(rigReader === undefined ? {} : { rigReader }),
});
check(
	/predates the record/.test(rigReaderProblem(release(), floor) ?? ''),
	'a release from before the record is refused',
);
check(
	rigReaderProblem(release(floor - 1), floor) !== null,
	'a release reading an older revision is refused',
);
check(
	rigReaderProblem(release(floor), floor) === null,
	'a release reading this revision may serve',
);
check(rigReaderProblem(release(floor + 1), floor) === null, 'a newer release may serve');

const dir = mkdtempSync(join(tmpdir(), 'rig-floor-'));
const renamed = join(dir, 'schema.ts');
writeFileSync(renamed, 'export const IRIG_SCHEMA_REV = 3;\n');
let threw = false;
try {
	await rigReaderRevision(renamed);
} catch {
	threw = true;
}
check(threw, 'a schema whose revision cannot be found stops the scripts, not a silent floor of 0');

// ── The release history is a compare-and-swap ───────────────────────────────
type Entry = { version: string; promotedAt?: string };
type Cond = { IfMatch?: string; IfNoneMatch?: string };
class GetObjectCommand {
	constructor(readonly input: { Key: string }) {}
}
class PutObjectCommand {
	constructor(readonly input: { Key: string; Body: string } & Cond) {}
}
const named = (name: string) => Object.assign(new Error(name), { name });

function fakeR2() {
	const store = new Map<string, { body: string; etag: string }>();
	let seq = 0;
	const put = (key: string, value: unknown) =>
		void store.set(key, { body: JSON.stringify(value), etag: `"e${++seq}"` });
	/** Runs once, between a writer's read and its write: the other release run. */
	const racing: (() => void)[] = [];
	const s3 = {
		send: async (command: GetObjectCommand | PutObjectCommand) => {
			const { Key } = command.input;
			if (command instanceof GetObjectCommand) {
				const got = store.get(Key);
				if (!got) throw named('NoSuchKey');
				return { Body: { transformToString: async () => got.body }, ETag: got.etag };
			}
			if (Key.endsWith('/releases.json')) racing.shift()?.();
			const { IfMatch, IfNoneMatch, Body } = command.input;
			const current = store.get(Key);
			if (IfNoneMatch && current) throw named('PreconditionFailed');
			if (IfMatch && current?.etag !== IfMatch) throw named('PreconditionFailed');
			put(Key, JSON.parse(Body));
			return {};
		},
	};
	const history = (id: string) =>
		(JSON.parse(store.get(keys.history(id))?.body ?? '{"releases":[]}') as { releases: Entry[] })
			.releases;
	const add = (id: string, version: string) =>
		put(keys.history(id), { runtimeId: id, releases: [{ version }, ...history(id)] });
	return {
		r2: { s3, bucket: 'b', sdk: { GetObjectCommand, PutObjectCommand } },
		put,
		racing,
		add,
		versions: (id: string) => history(id).map((r) => r.version),
		history,
	};
}
const record = (version: string) => (history: Entry[]) => [
	{ version },
	...history.filter((r) => r.version !== version),
];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

{
	const fake = fakeR2();
	fake.racing.push(() => fake.add('lines', 'dispatch'));
	await updateHistory(fake.r2, 'lines', record('push'));
	check(
		same(fake.versions('lines'), ['push', 'dispatch']),
		`two first releases at once keep both entries, got ${fake.versions('lines')}`,
	);

	fake.racing.push(() => fake.add('lines', 'dispatch-2'));
	await updateHistory(fake.r2, 'lines', record('push-2'));
	check(
		same(fake.versions('lines'), ['push-2', 'dispatch-2', 'push', 'dispatch']),
		`a release recorded during another keeps both entries, got ${fake.versions('lines')}`,
	);

	fake.racing.push(() => fake.add('lines', 'during-promote'));
	const swap = await readPointerForSwap(fake.r2, 'lines');
	await promote(fake.r2, 'lines', { version: 'push' }, 'release', swap);
	check(
		fake.versions('lines').includes('during-promote'),
		'a promote keeps the entry a release recorded while it ran',
	);
	check(
		fake.history('lines').find((r) => r.version === 'push')?.promotedAt !== undefined,
		'…and still marks its own release as having been live',
	);

	const before = fake.versions('lines').length;
	const pruned = await prune(fake.r2, 'lines');
	check(
		pruned.length === 0 && fake.versions('lines').length === before,
		'a prune with nothing to drop writes nothing',
	);

	const busy = fakeR2();
	for (let i = 0; i < 6; i++) busy.racing.push(() => busy.add('lines', `other-${i}`));
	let gaveUp = false;
	try {
		await updateHistory(busy.r2, 'lines', record('push'));
	} catch (e) {
		gaveUp = /kept changing/.test(String(e));
	}
	check(gaveUp, 'a history that keeps changing stops the release, not a blind write');
	check(!busy.versions('lines').includes('push'), '…having written nothing of its own');
	check((await readHistory(busy.r2, 'lines')).length === 6, "…and every other run's entry is kept");
}

console.log(`${checks - failures}/${checks} checks passed`);
if (failures) process.exit(1);
