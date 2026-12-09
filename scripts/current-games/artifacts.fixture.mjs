// A re-run never reads an earlier attempt's artifact. A run keeps every attempt's artifacts, and
// `download-artifact` by name picked the first: run 47296821982 attempt 2 ("Re-run failed jobs"
// after a failed build) handed every shard attempt 1's aborted plan, and each died on
// `units is not iterable`. So every upload a re-run can repeat overwrites, and a render handed a
// plan with no units stops with the reason instead.
//
//   node scripts/current-games/artifacts.fixture.mjs

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const workflow = readFileSync(
	join(HERE, '..', '..', '.github/workflows/current-games.yml'),
	'utf8',
);

let failures = 0;
const test = (name, fn) => {
	try {
		fn();
		console.log(`ok   ${name}`);
	} catch (e) {
		failures++;
		console.error(`FAIL ${name}\n     ${e.message}`);
	}
};

/** Every `upload-artifact` step's `with:` block, keyed by its artifact name. */
const uploads = new Map(
	workflow
		.split(/\n(?= {6}- )/)
		.filter((step) => /uses: actions\/upload-artifact@/.test(step))
		.map((step) => [/^ {10}name: (.+)$/m.exec(step)?.[1], step]),
);

test('every upload overwrites the artifact an earlier attempt left under its name', () => {
	for (const name of [
		'current-games-prepare',
		'current-games-runtimes',
		'current-games-plan',
		'current-games-gates',
		'current-games-part-${{ matrix.shard }}',
		'current-games-report',
		'current-games-report-json',
	])
		assert.ok(uploads.has(name), `no upload named ${name}`);
	for (const [name, step] of uploads)
		assert.match(step, /^ {10}overwrite: true$/m, `${name} does not overwrite`);
});

const render = (plan) => {
	const dir = mkdtempSync(join(tmpdir(), 'cg-artifacts-'));
	try {
		writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan));
		return spawnSync(
			process.execPath,
			[
				join(HERE, 'run.mjs'),
				...['--phase', 'render', '--plan', join(dir, 'plan.json'), '--shard', '1/2'],
				...['--out', join(dir, 'out')],
			],
			{ encoding: 'utf8' },
		);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
};

test('a render handed an aborted plan stops with the plan’s reason', () => {
	const r = render({ version: 2, aborted: 'a missing secret', games: [] });
	assert.equal(r.status, 2, r.stderr);
	assert.match(r.stderr, /the plan was aborted, so there is nothing to render: a missing secret/);
});

test('a render handed a plan with no units stops and says why', () => {
	const r = render({ version: 2, games: [] });
	assert.equal(r.status, 2, r.stderr);
	assert.match(r.stderr, /the plan has no render units/);
	assert.doesNotMatch(r.stderr, /TypeError/);
});

if (failures) {
	console.error(`${failures} failure(s)`);
	process.exit(1);
}
