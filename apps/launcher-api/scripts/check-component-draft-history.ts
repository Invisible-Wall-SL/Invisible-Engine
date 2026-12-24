/**
 * Guard the Component Editor's undo / redo and "Restore this version".
 *
 * Run: `pnpm --filter launcher-api run check:component-draft-history`
 *
 * What the workspace relies on, asserted here:
 *  - a save (a new `version`), a copy into the project (`scope`) and a rename (`name`) are not
 *    steps, and stepping back across one keeps the live version, scope and name;
 *  - a draft undone back to what was saved is the same text, key order included, so it does not
 *    read as unsaved;
 *  - a burst of edits is one step; a restored version is always its own step, and it carries the
 *    latest's name and version, never the old ones.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ComponentDef } from 'engine-layout';
import {
	ComponentDraftHistory,
	DRAFT_COALESCE_MS,
	editJsonOf,
	withManagedFields,
} from '../src/lib/editor/componentDraftHistory';

function def(x: number, extra: Partial<ComponentDef> = {}): ComponentDef {
	return {
		id: 'demo',
		name: 'Demo',
		version: 3,
		scope: 'project',
		category: 'ui',
		root: {
			id: 'root',
			kind: 'container',
			x: 0,
			y: 0,
			children: [{ id: 'a', kind: 'rect', x, y: 0, width: 10, height: 10, color: 0 }],
		},
		...extra,
	} as ComponentDef;
}

function clocked() {
	let t = 0;
	const h = new ComponentDraftHistory(() => t);
	return { h, tick: (ms: number) => (t += ms) };
}

test('a save, a project copy and a rename are not steps', () => {
	const { h } = clocked();
	h.reset(def(0));
	h.record(editJsonOf(def(0, { version: 4 })));
	h.record(editJsonOf(def(0, { scope: 'shared' })));
	h.record(editJsonOf(def(0, { name: 'Renamed' })));
	assert.equal(h.canUndo, false);
});

test('undo across a save keeps the saved version and name', () => {
	const { h, tick } = clocked();
	h.reset(def(0));
	h.record(editJsonOf(def(5)));
	tick(DRAFT_COALESCE_MS + 1);
	const live = def(5, { version: 4, name: 'Renamed' });
	const back = h.undo(live);
	assert.ok(back);
	assert.equal(back.version, 4);
	assert.equal(back.name, 'Renamed');
	assert.equal(JSON.stringify(back), JSON.stringify(def(0, { version: 4, name: 'Renamed' })));
	const again = h.redo(back);
	assert.equal(JSON.stringify(again), JSON.stringify(live));
});

test('a draft that never had a version gets none from a step', () => {
	const fresh = def(0);
	delete (fresh as Partial<ComponentDef>).version;
	const out = withManagedFields(def(9), fresh);
	assert.equal('version' in out, false);
});

test('a burst of edits is one step, and a pause starts another', () => {
	const { h, tick } = clocked();
	h.reset(def(0));
	for (const x of [1, 2, 3]) {
		h.record(editJsonOf(def(x)));
		tick(50);
	}
	tick(DRAFT_COALESCE_MS + 1);
	h.record(editJsonOf(def(9)));
	const live = def(9);
	assert.equal(JSON.stringify(h.undo(live)), JSON.stringify(def(3)));
	assert.equal(JSON.stringify(h.undo(live)), JSON.stringify(def(0)));
	assert.equal(h.undo(live), null);
});

test('a restored version is its own step and carries the latest name and version', () => {
	const { h } = clocked();
	const latest = def(7, { version: 15, name: 'Dial' });
	const old = def(1, { version: 9, name: 'Old dial' });
	const restored = withManagedFields(old, latest);
	assert.equal(restored.version, 15);
	assert.equal(restored.name, 'Dial');
	h.reset(latest);
	h.record(editJsonOf(latest));
	h.recordStep(editJsonOf(restored));
	assert.equal(h.canUndo, true);
	assert.equal(JSON.stringify(h.undo(restored)), JSON.stringify(latest));
});
