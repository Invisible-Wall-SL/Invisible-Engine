// The harness renders each game on the runtime id its publish would pick (`lib/runtimes.mjs`): a
// kind maps to its family's id, a checkout with no runtime list serves every id from one `lines`
// build, a checkout's builds take their families from ITS OWN list, and a side's folder resolves
// an id through its `runtimes.json` (a folder without one is a single plain build).
//
//   node scripts/current-games/runtimes.fixture.mjs

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { GAME_KINDS } from '../../packages/constants-shared/gameKinds.ts';
import { RUNTIME_IDS } from '../../packages/constants-shared/runtimes.ts';
import {
	RENDERED_IDS,
	familiesIn,
	runtimeDirFor,
	runtimeFolders,
	runtimeIdFor,
} from './lib/runtimes.mjs';

const ROOT = join(import.meta.dirname, '../..');
const tmp = mkdtempSync(join(tmpdir(), 'cg-runtimes-'));
try {
	for (const kind of ['lines', 'ways', 'cluster', 'scatter', 'bookOf', 'holdAndWin', 'custom-x'])
		assert.equal(runtimeIdFor(kind), 'lines', kind);
	for (const kind of ['match3', 'arcade', 'card', 'pack'])
		assert.equal(runtimeIdFor(kind), kind, kind);
	for (const kind of GAME_KINDS)
		assert.ok(
			RENDERED_IDS.includes(runtimeIdFor(kind)),
			`CI builds the runtime a ${kind} game plays on`,
		);

	assert.deepEqual(
		runtimeFolders(ROOT, RUNTIME_IDS),
		Object.fromEntries(RUNTIME_IDS.map((id) => [id, id])),
		'a checkout with a runtime list builds each id',
	);
	const other = join(tmp, 'other/packages/constants-shared');
	mkdirSync(other, { recursive: true });
	const list = readFileSync(join(ROOT, 'packages/constants-shared/runtimes.ts'), 'utf8');
	writeFileSync(
		join(other, 'runtimes.ts'),
		list.replace(/(id: 'lines', family: 'slot', families: )'[^']*'/, "$1'probe'"),
	);
	assert.equal(familiesIn(join(tmp, 'other'), 'lines'), 'probe', "a checkout's own list decides");
	assert.equal(familiesIn(ROOT, 'card'), 'card');
	const old = join(tmp, 'old');
	mkdirSync(old);
	assert.deepEqual(
		runtimeFolders(old, ['lines', 'arcade']),
		Object.fromEntries(RUNTIME_IDS.map((id) => [id, 'lines'])),
		'a checkout with no runtime list serves every id from lines, whichever ids were asked for',
	);

	const side = join(tmp, 'side');
	mkdirSync(side);
	writeFileSync(join(side, 'runtimes.json'), JSON.stringify({ lines: 'lines', arcade: 'lines' }));
	assert.equal(runtimeDirFor(side, 'arcade'), join(side, 'lines'));
	assert.throws(() => runtimeDirFor(side, 'card'), /no card runtime/);
	const plain = join(tmp, 'plain');
	mkdirSync(plain);
	assert.equal(runtimeDirFor(plain, 'card'), plain, 'a plain build serves every id');
} finally {
	rmSync(tmp, { recursive: true, force: true });
}
console.log('runtimes: every game renders on the id its publish would pick');
