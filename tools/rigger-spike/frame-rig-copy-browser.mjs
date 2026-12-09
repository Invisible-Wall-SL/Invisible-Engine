// Browser gate for the copy of unkept touch-ups frame to rig keeps in this browser (IndexedDB,
// docs/design/frame-to-rig.md F2l). On the SHIPPED view.html in a real Chromium against
// frame-rig-fake.mjs (a launcher that stores a cut as R2 does, a slow tracker). Checked:
//  - a stroke not kept is copied to IndexedDB, and closing the tab asks first;
//  - the page opened again offers the copy and opens its cut with it (↶: the cut as kept); 💾 drops
//    the copy; refused, the copy goes; a copy made on an older version of the cut says OK would
//    replace that version;
//  - with no IndexedDB the dialog works, and once kept, closing the tab does not ask;
//  - each page mutant (the copy never written, never offered or left after 💾, closing the tab
//    unasked, an older version's copy offered as plainly) turns a check red;
//  - the page threw nothing.
//   node tools/rigger-spike/frame-rig-copy-browser.mjs
import {
	MEMORY,
	SLOW,
	STORED,
	runGate,
	same,
	settle,
	stroke,
	ctrl,
	SAVE_ON,
	DRAFT,
	keep,
	refusedBy,
} from './frame-rig-fake.mjs';

/** Page mutants: [what, [[from, to], …], the sections that run it]; each must turn a check red. */
const PAGE_MUTANTS = [
	[
		'the copy never written',
		[['f2rDraft.timer = setTimeout(f2rDraftWrite, F2R_DRAFT_WAIT_MS);', 'f2rDraft.timer = 0;']],
		['copy'],
	],
	['the copy never offered', [['await f2rDraftListed(gen);', 'void gen;']], ['copy']],
	[
		'💾 leaving the copy',
		[['f2rDraftDrop(cut.job);\n    f2rBuildOverlay();', 'f2rBuildOverlay();']],
		['copy'],
	],
	[
		'closing the tab over touch-ups not kept unasked',
		[['&& !cine && !f2rDirty()) return;', '&& !cine) return;']],
		['copy'],
	],
	[
		'a copy on an older version offered as plainly',
		[['return confirm(d.etag === c.etag', 'return confirm(true']],
		['copy'],
	],
];

const q = JSON.stringify;

await runGate({
	name: 'frame-rig-copy',
	mutants: PAGE_MUTANTS,
	sections: [
		[
			'copy',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog, reuse, drafted } = h;
				const kept = () => keep(h);
				const refused = () => refusedBy(h);
				// 8. The copy in IndexedDB: written, offered when the page opens again, dropped by 💾.
				await openDialog(m);
				await reuse();
				const unkept = await evaluate(stroke());
				await drafted();
				const draft = await evaluate(DRAFT);
				const leaving = await evaluate(
					'(() => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()',
				);
				ok(
					'a stroke not kept is copied to IndexedDB, and closing the tab asks first',
					!!draft && same(draft.labels, unkept) && leaving,
					q({ draft: draft && draft.labels.h, unkept: unkept.h, leaving }),
				);
				await openDialog(m, '&keep=1');
				await waitFor('!!f2r.cut && !f2r.busy && f2rDirty()', 15000);
				const offered = await evaluate(
					`({ asked: window.__confirms.filter((c) => /copied in this browser/.test(c)).length, memory: ${MEMORY}, save: ${SAVE_ON} })`,
				);
				const asKept = await evaluate(ctrl('z'));
				await evaluate(ctrl('y'));
				// The copy written again first, so only 💾 can drop it.
				await drafted();
				await kept();
				const dropped = await evaluate(DRAFT);
				ok(
					'the page opened again offers the copy, opens its cut with it (↶: the cut as kept), and 💾 drops the copy',
					offered.asked === 1 &&
						same(offered.memory, unkept) &&
						offered.save &&
						!same(asKept, unkept) &&
						!dropped &&
						same(await evaluate(STORED()), unkept),
					q({ offered: { ...offered, memory: offered.memory.h }, asKept: asKept.h, dropped }),
				);
				await evaluate(stroke({ as: 'neck', dy: 14 }));
				await drafted();
				await openDialog(m, '&keep=1', { answer: false });
				await settle(SLOW * 3);
				await waitFor('!f2r.busy', 15000);
				const refusedCopy = await evaluate(
					`(async () => ({ asked: window.__confirms.filter((c) => /copied in this browser/.test(c)).length, cut: !!f2r.cut, left: (await f2rDraftDo("readonly", (st) => st.getAll())) || [] }))()`,
				);
				ok(
					'…refused, the copy goes',
					refusedCopy.asked === 1 && !refusedCopy.cut && refusedCopy.left.length === 0,
					q({ ...refusedCopy, left: refusedCopy.left.length }),
				);
				// A copy made on an older version of the cut (kept since, here or in another tab).
				await evaluate(`(() => {
			const c = f2r.kept[0];
			return f2rDraftDo("readwrite", (st) => st.put({ key: f2rDraftKey(c.job), at: Date.now(), clip: f2r.clip.id, job: c.job, frame: c.frame,
				etag: '"older"', size: c.size, labels: new Uint8Array(c.size[0] * c.size[1]), cut: { names: c.names, props: c.props, sources: {}, parts: c.parts }, joints: null, moved: false }));
		})()`);
				await openDialog(m, '&keep=1', { answer: false });
				await settle(SLOW * 3);
				await waitFor('!f2r.busy', 15000);
				const stale = await evaluate(
					'window.__confirms.filter((c) => /copied in this browser/.test(c))',
				);
				ok(
					'a copy made on an older version of the cut says so: OK would replace that version',
					stale.length === 1 &&
						/kept or re-cut since/.test(stale[0]) &&
						/replaces that newer version/.test(stale[0]),
					q(stale),
				);
				await openDialog(m, '', { noIdb: true });
				await reuse();
				await evaluate(stroke());
				await drafted();
				await kept();
				ok('with no IndexedDB the dialog works', !(await refused()), 'kept without IndexedDB');
				const after = await evaluate(
					'(() => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()',
				);
				ok('…and once kept, closing the tab does not ask', !after, q(after));
			},
		],
	],
});
