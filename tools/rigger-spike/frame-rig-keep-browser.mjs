// Browser gate for frame to rig's kept touch-ups (docs/design/frame-to-rig.md): what 💾 Keep touch-ups
// keeps survives everything that lands after it, in the page and in R2. On the SHIPPED view.html in a
// real Chromium against frame-rig-fake.mjs (a launcher that stores a cut as R2 does, a slow tracker;
// the page keeps every picture it loads, so one read again through its image cache is the one from
// before). Checked:
//  - a kept cut reused while the clip tracks, brushed, kept: R2 holds the brush; the track landing
//    after leaves it; its frame clicked again in the strip opens it as kept, and so does the page
//    opened again;
//  - on a cut whose background was taken off, brushed and kept: a 🧽 Background change cuts nothing
//    again (it says ✂ Re-cut applies it); ✂ Re-cut asks first, saying the touch-ups are kept, and
//    cuts into a folder of its own, the kept cut's label map still the brushed one;
//  - a prop's ✓ untouched by a 🧽 change made while it is not kept;
//  - the cut a rig was made from, read after a frame was cut and brushed here, does not take its
//    place;
//  - brushed and not kept: the open frame clicked again in the strip, or another clip picked, asks
//    first, and answered No leaves the brush;
//  - each page mutant (the live re-cut minding only the brush's unkept strokes, a reopened cut read
//    through the page's image cache, a kept cut re-cut into its own folder, 💾 not marking the cut
//    as kept, ✂ Re-cut asking only for the brush's unkept strokes, a late ✂ Edit cut read taking the
//    open cut's place, the open frame or another clip dropping unkept touch-ups unasked) turns a
//    check red, in the same browser;
//  - the page threw nothing.
//   node tools/rigger-spike/frame-rig-keep-browser.mjs
import {
	CLIP,
	CUT,
	KEEP,
	KEPT_NOW,
	MEMORY,
	MOVE_KNOB,
	SEEN,
	SLOW,
	STORED,
	runGate,
	same,
	settle,
	stroke,
} from './frame-rig-fake.mjs';

/** Page mutants: each must turn a check red. A mutant is one or more [from, to] replacements. */
const PAGE_MUTANTS = [
	[
		"the live re-cut minding only the brush's unkept strokes (as it shipped)",
		[
			[
				'if (auto === true && f2rTouched()) return;',
				'if (auto === true && f2r.brushDirty) return;',
			],
			['if (f2rTouched()){ f2rNote("🧽 changed', 'if (f2r.brushDirty){ f2rNote("🧽 changed'],
		],
		['knob', 'prop'],
	],
	[
		"a reopened cut read through the page's image cache",
		[['f2rLoadFresh(c.urls.labels, true)', 'f2rLoadImage(c.urls.labels)']],
		['reuse'],
	],
	[
		'a cut with touch-ups kept re-cut into its own folder',
		[
			[
				'const into = auto === true && f2r.cut ? f2r.cut.job : undefined;',
				'const into = f2r.cut ? f2r.cut.job : undefined;',
			],
		],
		['knob'],
	],
	['💾 not marking the cut as kept', [[', edited: new Date().toISOString() };', ' };']], ['knob']],
	[
		"✂ Re-cut asking only for the brush's unkept strokes",
		[
			[
				'if (auto !== true && f2rTouched() && !confirm(',
				'if (auto !== true && f2r.brushDirty && !confirm(',
			],
		],
		['knob'],
	],
	[
		"a late ✂ Edit cut read taking the open cut's place",
		[
			[
				'if (f2r.cut){ f2rNote("the cut this rig was made from is frame',
				'if (false){ f2rNote("the cut this rig was made from is frame',
			],
		],
		['late'],
	],
	[
		'the open frame clicked again dropping unkept touch-ups unasked (as it shipped)',
		[
			[
				'if (f2rDirty() && !confirm(i === f2r.sel ? ',
				'if (i !== f2r.sel && f2rDirty() && !confirm(i === f2r.sel ? ',
			],
		],
		['late'],
	],
	[
		'another clip dropping unkept touch-ups unasked (as it shipped)',
		[
			[
				'if ((f2rDirty() || f2r.moved || f2rByHand()) && !confirm("Another clip',
				'if (false && !confirm("Another clip',
			],
		],
		['late'],
	],
];

const q = JSON.stringify;
const STROKE = stroke();

await runGate({
	name: 'frame-rig-keep',
	mutants: PAGE_MUTANTS,
	sections: [
		[
			'reuse',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog, reuse } = h;
				// 1. Reused while the clip tracks (held), brushed, kept; the track lands after; opened again.
				await openDialog(m, '', { holdTrack: true });
				await reuse();
				const tracking = await evaluate('!!f2r.tracking');
				const before = await evaluate(MEMORY);
				const brushed = await evaluate(STROKE);
				await evaluate(KEEP);
				await waitFor(KEPT_NOW, 15000);
				const stored = await evaluate(STORED());
				ok(
					'a kept cut reused while the clip tracks, brushed and kept: R2 holds the brush',
					tracking && !same(before, brushed) && same(stored, brushed),
					q({ tracking, before: before.h, brushed: brushed.h, stored: stored.h }),
				);
				await evaluate('window.__releaseTrack(), true');
				await waitFor('!!f2r.scores && !f2r.tracking', 15000);
				await settle(SLOW);
				const landed = await evaluate(MEMORY);
				ok(
					'…the track landing after leaves the brush in the page',
					same(landed, brushed),
					q(landed.h),
				);
				await evaluate('document.querySelectorAll("#f2rStrip .f2rThumb")[f2r.sel].click(), true');
				await settle(50);
				await waitFor('!!f2r.cut && !f2r.busy', 15000);
				const reopened = await evaluate(MEMORY);
				ok(
					'…its frame clicked again in the strip opens it as kept',
					same(reopened, brushed),
					q({ reopened: reopened.h, before: before.h, brushed: brushed.h }),
				);
				await openDialog(m, '&keep=1');
				await reuse();
				const again = await evaluate(MEMORY);
				ok('…and so does the page opened again (↺ Reuse)', same(again, brushed), q(again.h));
			},
		],
		[
			'knob',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog, reuse } = h;
				// 2. A cut whose background was taken off, brushed and kept, then a 🧽 setting changed.
				await openDialog(m, '&matted=1');
				await reuse();
				const mBrushed = await evaluate(STROKE);
				await evaluate(KEEP);
				await waitFor(KEPT_NOW, 15000);
				// The track's own note first, so the note read after is the 🧽 change's.
				await waitFor('!!f2r.scores && !f2r.tracking', 15000);
				await evaluate(MOVE_KNOB);
				// Long past the 600 ms a 🧽 change waits before it re-cuts, on a slow runner too.
				await settle(1500 + SLOW * 3);
				await waitFor('!f2r.busy', 15000);
				const knob = await evaluate(
					`(async () => ({ memory: ${MEMORY}, stored: await ${STORED()}, seen: await ${SEEN}, note: document.getElementById("f2rNote").textContent }))()`,
				);
				ok(
					'on a matted cut brushed and kept, a 🧽 change cuts nothing again; the note says ✂ Re-cut applies it',
					knob.seen.cuts.length === 0 &&
						same(knob.memory, mBrushed) &&
						same(knob.stored, mBrushed) &&
						/Re-cut applies it/.test(knob.note),
					q({
						cuts: knob.seen.cuts,
						memory: knob.memory.h,
						stored: knob.stored.h,
						brushed: mBrushed.h,
						note: knob.note,
					}),
				);
				const kept = await evaluate('f2r.cut.job');
				await evaluate(
					'window.__confirms.length = 0, document.getElementById("f2rCut").click(), true',
				);
				await settle(50);
				await waitFor('!f2r.busy', 15000);
				const recut = await evaluate(
					`(async () => ({ confirms: window.__confirms.slice(), seen: await ${SEEN}, job: f2r.cut.job, kept: await ${STORED(q(kept))} }))()`,
				);
				ok(
					'…✂ Re-cut asks first, saying the touch-ups are kept, and cuts into a folder of its own: the kept cut is still the brushed one',
					recut.confirms.some((c) => /kept/.test(c)) &&
						recut.seen.cuts.length === 1 &&
						recut.seen.cuts[0].sent === null &&
						recut.job !== kept &&
						same(recut.kept, mBrushed),
					q({
						confirms: recut.confirms,
						cuts: recut.seen.cuts,
						job: recut.job,
						kept: recut.kept.h,
						brushed: mBrushed.h,
					}),
				);
			},
		],
		[
			'prop',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog, reuse } = h;
				// 3. A prop's ✓ untouched (not kept), then a 🧽 change.
				await openDialog(m, '&matted=1');
				await reuse();
				await evaluate(
					`(() => { const t = document.querySelector('#f2rProps .f2rRow[data-prop="prop_chain"] input[type="checkbox"]'); t.checked = false; t.dispatchEvent(new Event("change")); return true; })()`,
				);
				await evaluate(MOVE_KNOB);
				// Long past the 600 ms a 🧽 change waits before it re-cuts, on a slow runner too.
				await settle(1500 + SLOW * 3);
				await waitFor('!f2r.busy', 15000);
				const prop = await evaluate(
					`(async () => ({ seen: await ${SEEN}, take: f2r.cut.props.find((p) => p.name === "prop_chain").take, dirty: f2r.propsDirty }))()`,
				);
				ok(
					"a prop's ✓ untouched and not kept: a 🧽 change cuts nothing again and the ✗ stays",
					prop.seen.cuts.length === 0 && prop.take === false && prop.dirty,
					q(prop),
				);
			},
		],
		[
			'late',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog } = h;
				// 4. A frame cut and brushed here; then the cut a rig was made from is read (✂ Edit cut, late).
				await openDialog(m);
				await waitFor('!!f2r.scores && !f2r.tracking && f2r.sel >= 0 && !f2r.busy', 15000);
				await evaluate('document.getElementById("f2rCut").click(), true');
				await settle(50);
				await waitFor('!!f2r.cut && !f2r.busy', 15000);
				const mine = await evaluate('f2r.cut.job');
				const eBrushed = await evaluate(STROKE);
				const late = await evaluate(`(async () => {
			f2r.edit = { dir: "", stem: "rig", job: ${q(CUT.job)}, sources: {} };
			try { await f2rLoadEditCuts(f2r.clip, f2r.gen); } finally { f2r.edit = null; }
			return { job: f2r.cut && f2r.cut.job, memory: f2r.labels && ${MEMORY}, dirty: f2r.brushDirty };
		})()`);
				ok(
					'the cut a rig was made from, read after a frame was cut and brushed here, does not take its place',
					late.job === mine && same(late.memory, eBrushed) && late.dirty,
					q({ late: { ...late, memory: late.memory && late.memory.h }, mine, brushed: eBrushed.h }),
				);

				// 5. Still brushed and not kept: the open frame clicked again, then another clip; No each time.
				const asked = await evaluate(`(async () => {
			window.__confirms = [];
			window.__answer = false;
			document.querySelectorAll("#f2rStrip .f2rThumb")[f2r.sel].click();
			await new Promise((r) => setTimeout(r, ${SLOW * 2}));
			const frame = { asked: window.__confirms.length, job: f2r.cut && f2r.cut.job, memory: f2r.labels && ${MEMORY} };
			const s = document.getElementById("f2rClip"); s.value = ""; s.dispatchEvent(new Event("change"));
			await new Promise((r) => setTimeout(r, ${SLOW}));
			const clip = { asked: window.__confirms.length - frame.asked, value: s.value, job: f2r.cut && f2r.cut.job, memory: f2r.labels && ${MEMORY} };
			window.__answer = true;
			return { frame, clip };
		})()`);
				ok(
					'brushed, not kept: the open frame clicked again in the strip asks first, and No leaves the brush',
					asked.frame.asked === 1 && asked.frame.job === mine && same(asked.frame.memory, eBrushed),
					q({ ...asked.frame, memory: asked.frame.memory && asked.frame.memory.h }),
				);
				ok(
					'…and so does another clip picked: asked first, No keeps the clip and the brush',
					asked.clip.asked === 1 &&
						asked.clip.value === CLIP.id &&
						asked.clip.job === mine &&
						same(asked.clip.memory, eBrushed),
					q({ ...asked.clip, memory: asked.clip.memory && asked.clip.memory.h }),
				);
			},
		],
	],
});
