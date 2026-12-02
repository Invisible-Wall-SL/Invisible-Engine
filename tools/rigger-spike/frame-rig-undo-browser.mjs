// Browser gate for frame to rig's ↶ Undo / ↷ Redo (docs/design/frame-to-rig.md F2l). On the SHIPPED
// view.html in a real Chromium against frame-rig-fake.mjs (a launcher that stores a cut as R2 does, a
// slow tracker). Checked:
//  - two brush strokes: Ctrl+Z takes back one, then the other, to the cut as kept (nothing to keep);
//    Ctrl+Shift+Z and Ctrl+Y bring them back; the buttons do the same and name the step; the rig's
//    own undo behind the dialog never sees the keys;
//  - the props' controls are off while 💾 keeps; 💾, then ↶: something to keep again, and 💾 keeps
//    the map as it now is; ↷ and 💾 the same;
//  - a lasso fill, ＋ a prop, 🗑 a prop, a prop's ✗, a joint dragged and a joint nudged three times
//    (one step), each taken back by ↶ and brought back by ↷; a part's frame picked from another frame
//    the same; ↺ Start over, a frame with no cut, a joint dragged there: ↶ ↶ ↷ ↷ lands on that frame;
//  - touched, ✂ Re-cut, ↶, ↷: the frame clicked opens the re-cut; the page opened again offers the
//    touched cut's copy by its job, which the list no longer shows;
//  - ✂ Re-cut over touch-ups not kept: a cut of its own (no job sent); ↶ brings the touched cut back,
//    and 💾 keeps it on R2's ETag; another frame picked over them, then ↶: the same;
//  - a cut kept, opened again, touched up and kept, then ↶ twice: 💾 keeps on R2's newest ETag;
//  - the history holds at most its steps and its bytes, the oldest dropped first;
//  - each page mutant turns a check red, run on the sections that can catch it;
//  - the page threw nothing.
//   node tools/rigger-spike/frame-rig-undo-browser.mjs
import {
	KEEP,
	KEPT_NOW,
	MEMORY,
	SEEN,
	STORED,
	runGate,
	same,
	settle,
	stroke,
	ctrl,
	click,
	SAVE_ON,
	STEPS,
	keep,
	refusedBy,
	DRAG,
} from './frame-rig-fake.mjs';

/** Page mutants: [what, [[from, to], …], the sections that run it]; each must turn a check red. */
const PAGE_MUTANTS = [
	[
		'↶ leaving the label map as it is',
		[['for (let k = 0; k < idx.length; k++) L[idx[k]] = v[k];', 'void idx;']],
		['keys'],
	],
	["Ctrl+Z not the dialog's", [['if (undo) f2rUndo(); else f2rRedo();', 'void undo;']], ['keys']],
	[
		"Ctrl+Z reaching the rig's undo behind the dialog too",
		[
			[
				'e.preventDefault(); e.stopImmediatePropagation();\n    if (undo)',
				'e.preventDefault();\n    if (undo)',
			],
		],
		['keys'],
	],
	[
		'↶ after 💾 leaving nothing to keep',
		[['if (cut) for (const k of F2R_FLAGS) f2r[k] = !clean;', 'void clean;']],
		['keys'],
	],
	[
		'a re-cut over unkept touch-ups written into their cut',
		[
			[
				'const into = auto === true && f2r.cut ? f2r.cut.job : undefined;',
				'const into = f2r.cut && !f2r.cut.edited ? f2r.cut.job : undefined;',
			],
		],
		['recut'],
	],
	['a joint nudged key after key, a step a key', [['"nudge:" + f2r.pick', 'undefined']], ['edits']],
	[
		'no memory cap',
		[
			[
				'h.steps.length > F2R_HIST_STEPS || h.bytes > F2R_HIST_BYTES',
				'h.steps.length > F2R_HIST_STEPS',
			],
		],
		['reopen'],
	],
	[
		'↶ across a reopen keeping the ETag it had',
		[
			[
				'Object.assign(cut, { etag: rec.etag, saved: rec.saved, edited: rec.edited, urls: rec.urls });',
				'void cut;',
			],
		],
		['reopen'],
	],
	[
		'a brush stroke not a step',
		[['stroke: f2rHistBegin(), strokeMode', 'stroke: null, strokeMode']],
		['keys'],
	],
	[
		"a part's frame not a step",
		[['f2rHistEnd(t, part + " from frame "', 'void (t, part + " from frame "']],
		['edits'],
	],
	['a dropped prop not a step', [['f2rHistEnd(t, "🗑 " + name);', 'void t;']], ['edits']],
	[
		'a frame picked with no cut leaving the last swap where it was',
		[['top.after = after;', 'void after;']],
		['edits'],
	],
	[
		'↶ putting the copy open in the strip as R2’s',
		[
			[
				'if (!f2r.saved.some((x) => x.job === cut.job)) f2r.saved.push(rec);',
				'if (!f2r.saved.some((x) => x.job === cut.job)) f2r.saved.unshift(f2rCopy(cut));',
			],
		],
		['records'],
	],
	[
		"the props' controls live while 💾 keeps",
		[['take.disabled = f2r.busy;', 'take.disabled = false;']],
		['keys'],
	],
	[
		'a copy of a cut the list no longer shows never offered',
		[
			[
				'    if (!c){\n      const r = await fetch(',
				'    if (false){\n      const r = await fetch(',
			],
		],
		['records'],
	],
];

const q = JSON.stringify;

await runGate({
	name: 'frame-rig-undo',
	mutants: PAGE_MUTANTS,
	sections: [
		[
			'keys',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog, reuse } = h;
				const kept = () => keep(h);
				const refused = () => refusedBy(h);
				// 1. Two strokes, the keys and the buttons.
				await openDialog(m);
				await reuse();
				await evaluate(
					'window.__bubbled = 0; window.addEventListener("keydown", (e) => { if (e.ctrlKey) window.__bubbled++; }); true',
				);
				const base = await evaluate(MEMORY);
				const a = await evaluate(stroke());
				const b = await evaluate(stroke({ as: 'neck', dy: 14 }));
				const u1 = await evaluate(ctrl('z'));
				const u2 = await evaluate(ctrl('z'));
				const clean = await evaluate(`!(${SAVE_ON})`);
				const r1 = await evaluate(ctrl('z', true));
				const r2 = await evaluate(ctrl('y'));
				const dirty = await evaluate(SAVE_ON);
				const bu = await evaluate(click('f2rUndo'));
				const redoTitle = await evaluate('document.getElementById("f2rRedo").title');
				const br = await evaluate(click('f2rRedo'));
				const bubbled = await evaluate('window.__bubbled');
				ok(
					'two strokes: Ctrl+Z takes back one, then the other, to the cut as kept (nothing to keep)',
					!same(base, a) && !same(a, b) && same(u1, a) && same(u2, base) && clean,
					q({ base: base.h, a: a.h, b: b.h, u1: u1.h, u2: u2.h, clean }),
				);
				ok(
					'…Ctrl+Shift+Z and Ctrl+Y bring them back, something to keep again',
					same(r1, a) && same(r2, b) && dirty,
					q({ r1: r1.h, r2: r2.h, dirty }),
				);
				ok(
					'…the ↶ and ↷ buttons do the same and name the step',
					same(bu, a) && same(br, b) && /stroke as neck/.test(redoTitle),
					q({ bu: bu.h, br: br.h, redoTitle }),
				);
				ok(
					"…and the rig's own undo behind the dialog never sees the keys",
					bubbled === 0,
					q(bubbled),
				);

				// 2. 💾 (the props' controls off while it keeps), then ↶ and 💾; ↷ and 💾.
				const saving = await evaluate(
					'(document.getElementById("f2rSave").click(), { take: document.querySelector("#f2rProps input[type=checkbox]").disabled, motion: document.querySelector("#f2rProps select").disabled })',
				);
				await settle(30);
				await waitFor(KEPT_NOW, 15000);
				ok("while 💾 keeps, the props' controls are off", saving.take && saving.motion, q(saving));
				const back = await evaluate(ctrl('z'));
				const again = await evaluate(SAVE_ON);
				await kept();
				const storedBack = await evaluate(STORED());
				await evaluate(ctrl('z', true));
				await kept();
				const storedFwd = await evaluate(STORED());
				ok(
					'💾, then ↶: something to keep again, and 💾 keeps the map as it now is; ↷ and 💾 the same',
					same(back, a) && again && same(storedBack, a) && same(storedFwd, b) && !(await refused()),
					q({ back: back.h, again, storedBack: storedBack.h, storedFwd: storedFwd.h }),
				);
			},
		],
		[
			'edits',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog, reuse } = h;
				await openDialog(m);
				await reuse();
				// 3. A lasso fill, props, joints.
				const lassoBefore = await evaluate(MEMORY);
				const lasso = await evaluate(`(() => {
			document.getElementById("f2rLasso").checked = true;
			const cut = f2r.cut, head = cut.names.indexOf("head"), [w] = cut.size;
			document.getElementById("f2rPaint").value = String(cut.names.indexOf("torso"));
			let sx = 0, sy = 0, n = 0;
			f2r.labels.forEach((v, i) => { if (v === head){ sx += i % w; sy += (i / w) | 0; n++; } });
			const cv = document.getElementById("f2rStage"), r = cv.getBoundingClientRect(), b = f2rBox();
			const at = (x, y) => ({ clientX: r.left + (b.x + x * b.k) * r.width / cv.width, clientY: r.top + (b.y + y * b.k) * r.height / cv.height, bubbles: true });
			const cx = sx / n, cy = sy / n;
			cv.dispatchEvent(new MouseEvent("mousedown", at(cx - 15, cy - 15)));
			for (const [x, y] of [[cx + 15, cy - 15], [cx + 15, cy + 15], [cx - 15, cy + 15]]) window.dispatchEvent(new MouseEvent("mousemove", at(x, y)));
			window.dispatchEvent(new MouseEvent("mouseup", at(cx - 15, cy + 15)));
			document.getElementById("f2rLasso").checked = false;
			return ${MEMORY};
		})()`);
				const lassoUndo = await evaluate(ctrl('z'));
				const lassoRedo = await evaluate(ctrl('y'));
				ok(
					'a lasso fill: ↶ takes it back, ↷ brings it',
					!same(lasso, lassoBefore) && same(lassoUndo, lassoBefore) && same(lassoRedo, lasso),
					q({ before: lassoBefore.h, lasso: lasso.h, undo: lassoUndo.h, redo: lassoRedo.h }),
				);
				const names = 'f2r.cut.names.join(",")';
				const props = await evaluate(`(() => {
			const out = {};
			const n0 = ${names}, m0 = ${MEMORY};
			f2rAddProp("watch");
			out.added = ${names}.includes("prop_watch");
			${ctrl('z')}; out.addUndone = !${names}.includes("prop_watch") && ${names} === n0;
			${ctrl('y')}; out.addRedone = ${names}.includes("prop_watch");
			${ctrl('z')};
			[...document.querySelectorAll('#f2rProps .f2rRow[data-prop="prop_chain"] button')].find((x) => x.textContent === "🗑").click();
			out.dropped = !${names}.includes("prop_chain") && !${PRINT_SAME('m0')};
			${ctrl('z')}; out.dropUndone = ${names} === n0 && ${PRINT_SAME('m0')};
			const take = () => f2r.cut.props.find((p) => p.name === "prop_glasses").take;
			const t = document.querySelector('#f2rProps .f2rRow[data-prop="prop_glasses"] input[type="checkbox"]');
			t.checked = false; t.dispatchEvent(new Event("change"));
			out.untaken = take() === false;
			${ctrl('z')}; out.takeUndone = take() !== false;
			${ctrl('y')}; out.takeRedone = take() === false;
			return out;
		})()`);
				ok(
					'＋ a prop, 🗑 a prop and a prop’s ✗: each taken back by ↶ and brought back by ↷',
					Object.values(props).every(Boolean),
					q(props),
				);
				// ＋ a prop ticked the brush (to paint it): the joints drag with both off.
				const joint = await evaluate(`(() => {
			document.getElementById("f2rBrush").checked = document.getElementById("f2rLasso").checked = false;
			const cv = document.getElementById("f2rStage"), b = f2rBox(), rect = cv.getBoundingClientRect();
			const to = (x, y) => ({ bubbles: true, clientX: rect.left + x * rect.width / cv.width, clientY: rect.top + y * rect.height / cv.height });
			const h = f2rHandles().find((x) => x.kind === "pose" && x.k === 13), k = h.k;
			const was = [...f2r.frame.pose.landmarks[k]], x = b.x + h.at[0] * b.w, y = b.y + h.at[1] * b.h;
			cv.dispatchEvent(new MouseEvent("mousedown", to(x, y)));
			window.dispatchEvent(new MouseEvent("mousemove", to(x + 20, y + 8)));
			window.dispatchEvent(new MouseEvent("mouseup", to(x + 20, y + 8)));
			const dragged = [...f2r.frame.pose.landmarks[k]], moved = f2r.moved;
			${ctrl('z')};
			const undone = [...f2r.frame.pose.landmarks[k]], movedAfter = f2r.moved;
			${ctrl('y')};
			const steps = ${STEPS};
			for (let i = 0; i < 3; i++) document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
			const nudged = [...f2r.frame.pose.landmarks[k]], nudgeSteps = ${STEPS} - steps;
			${ctrl('z')};
			const unnudged = [...f2r.frame.pose.landmarks[k]];
			return { was, dragged, moved, undone, movedAfter, nudged, nudgeSteps, unnudged };
		})()`);
				ok(
					'a joint dragged: ↶ puts it back; nudged three times with the arrows: one step, ↶ takes all three back',
					q(joint.dragged) !== q(joint.was) &&
						joint.moved &&
						q(joint.undone) === q(joint.was) &&
						!joint.movedAfter &&
						q(joint.nudged) !== q(joint.dragged) &&
						joint.nudgeSteps === 1 &&
						q(joint.unnudged) === q(joint.dragged),
					q(joint),
				);

				// 4. A part's frame picked from another frame.
				await waitFor('!!f2r.scores && !f2r.tracking', 15000);
				await evaluate(
					'document.querySelector(\'#f2rParts [data-part="lower_arm_r"]\').click(), document.querySelectorAll("#f2rStrip .f2rThumb")[0].click(), true',
				);
				await settle(50);
				await waitFor('!f2r.busy', 15000);
				const src = 'f2r.cut.sources && f2r.cut.sources.lower_arm_r || null';
				const picked = await evaluate(src);
				await evaluate(ctrl('z'));
				const pickUndone = await evaluate(src);
				await evaluate(ctrl('y'));
				const pickRedone = await evaluate(src);
				ok(
					"a part's frame picked from another frame: ↶ takes it back, ↷ brings it",
					!!picked && pickUndone === null && pickRedone === picked,
					q({ picked, pickUndone, pickRedone }),
				);

				// 4b. ↺ Start over, a frame with no cut picked, a joint dragged there: ↶ ↶ ↷ ↷ lands on that
				// frame with that joint.
				await evaluate('document.getElementById("f2rStartOver").click(), true');
				await waitFor('!f2r.cut && f2r.sel >= 0 && !f2r.busy', 15000);
				await evaluate('document.querySelectorAll("#f2rStrip .f2rThumb")[0].click(), true');
				const there = await evaluate(DRAG);
				const press = (k) =>
					`document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "${k}", ctrlKey: true, bubbles: true, cancelable: true }))`;
				const roundTrip = await evaluate(
					`(${press('z')}, ${press('z')}, ${press('y')}, ${press('y')}, { sel: f2r.sel, at: [...f2r.frame.pose.landmarks[13]], moved: f2r.moved })`,
				);
				ok(
					'↺ Start over, another frame with no cut, a joint dragged there: ↶ ↶ ↷ ↷ lands on that frame with that joint',
					roundTrip.sel === 0 && q(roundTrip.at) === q(there) && roundTrip.moved,
					q({ roundTrip, there }),
				);
			},
		],
		[
			'records',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog, reuse, drafted } = h;
				// 4c. Touched up, ✂ Re-cut (a cut of its own), ↶, ↷: the frame clicked opens the re-cut, not the
				// copy ↶ had open; the page opened again offers that copy by its cut, which the list no longer
				// shows (its frame's newest is the re-cut).
				await openDialog(m);
				await reuse();
				await waitFor('!!f2r.scores && !f2r.tracking', 15000);
				const aJob = await evaluate('f2r.cut.job');
				const aTouched = await evaluate(stroke());
				await evaluate('document.getElementById("f2rCut").click(), true');
				await settle(50);
				await waitFor('!f2r.busy', 15000);
				const bJob = await evaluate('f2r.cut.job');
				await evaluate(ctrl('z'));
				await evaluate(ctrl('y'));
				await evaluate('document.querySelectorAll("#f2rStrip .f2rThumb")[f2r.sel].click(), true');
				await settle(50);
				await waitFor('!!f2r.cut && !f2r.busy', 15000);
				const opensB = await evaluate('f2r.cut.job');
				ok(
					'touched, ✂ Re-cut, ↶, ↷: its frame clicked opens the re-cut, not the copy ↶ had open',
					aJob !== bJob && opensB === bJob,
					q({ aJob, bJob, opensB }),
				);
				await drafted();
				await openDialog(m, '&keep=1');
				await waitFor('!!f2r.cut && !f2r.busy && f2rDirty()', 15000);
				const shadowed = await evaluate(
					`({ asked: window.__confirms.filter((c) => /copied in this browser/.test(c)).length, job: f2r.cut.job, memory: ${MEMORY} })`,
				);
				ok(
					'…the page opened again offers the touched cut’s copy by its job, opening it with the touch-ups',
					shadowed.asked === 1 && shadowed.job === aJob && same(shadowed.memory, aTouched),
					q({ ...shadowed, memory: shadowed.memory.h, touched: aTouched.h, aJob }),
				);
			},
		],
		[
			'recut',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog, reuse } = h;
				const kept = () => keep(h);
				const refused = () => refusedBy(h);
				// 5. ✂ Re-cut over touch-ups not kept; another frame over them.
				await openDialog(m);
				await reuse();
				await waitFor('!!f2r.scores && !f2r.tracking', 15000);
				const job = await evaluate('f2r.cut.job');
				const touched = await evaluate(stroke());
				await evaluate('document.getElementById("f2rCut").click(), true');
				await settle(50);
				await waitFor('!f2r.busy', 15000);
				const recut = await evaluate(`(async () => ({ job: f2r.cut.job, seen: await ${SEEN} }))()`);
				const recutBack = await evaluate(
					`(${ctrl('z')}, { job: f2r.cut.job, memory: ${MEMORY}, save: ${SAVE_ON} })`,
				);
				await kept();
				const recutKept = await evaluate(STORED());
				ok(
					'✂ Re-cut over touch-ups not kept: a cut of its own; ↶ brings the touched cut back, and 💾 keeps it on its ETag',
					recut.job !== job &&
						recut.seen.cuts.at(-1).sent === null &&
						recutBack.job === job &&
						same(recutBack.memory, touched) &&
						recutBack.save &&
						!(await refused()) &&
						same(recutKept, touched),
					q({
						recut: { job: recut.job, cuts: recut.seen.cuts },
						recutBack: { ...recutBack, memory: recutBack.memory.h },
						kept: recutKept.h,
					}),
				);
				const other = await evaluate(stroke({ as: 'neck', dy: 14 }));
				await evaluate('document.querySelectorAll("#f2rStrip .f2rThumb")[0].click(), true');
				await settle(50);
				await waitFor('!f2r.busy', 15000);
				const away = await evaluate('({ cut: !!f2r.cut, sel: f2r.sel })');
				const home = await evaluate(
					`(${ctrl('z')}, { job: f2r.cut && f2r.cut.job, memory: f2r.labels && ${MEMORY}, save: ${SAVE_ON} })`,
				);
				ok(
					'another frame picked over touch-ups not kept, then ↶: the cut and its touch-ups back, still to keep',
					!away.cut && away.sel === 0 && home.job === job && same(home.memory, other) && home.save,
					q({ away, home: { ...home, memory: home.memory && home.memory.h } }),
				);
			},
		],
		[
			'reopen',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog, reuse } = h;
				const kept = () => keep(h);
				const refused = () => refusedBy(h);
				// 6. A cut kept, opened again, touched up and kept, then ↶ twice (back across the reopening):
				// 💾 keeps on R2's newest ETag.
				await openDialog(m);
				await reuse();
				await waitFor('!!f2r.scores && !f2r.tracking', 15000);
				await evaluate(stroke());
				await kept();
				await evaluate('document.querySelectorAll("#f2rStrip .f2rThumb")[f2r.sel].click(), true');
				await settle(50);
				await waitFor('!!f2r.cut && !f2r.busy', 15000);
				await evaluate(stroke({ as: 'neck', dy: 14 }));
				await kept();
				await evaluate(ctrl('z'));
				await evaluate(ctrl('z'));
				const crossed = await evaluate(MEMORY);
				await evaluate(KEEP);
				await settle(30);
				await waitFor(
					'!f2r.busy && !document.getElementById("f2rSave").classList.contains("waiting")',
					15000,
				);
				ok(
					'a cut kept, opened again, touched up and kept, then ↶ twice: 💾 keeps on R2’s newest ETag',
					!(await refused()) &&
						!(await evaluate('f2rDirty()')) &&
						same(await evaluate(STORED()), crossed),
					q({ edits: (await evaluate(SEEN)).edits }),
				);

				// 7. The cap: steps and bytes.
				const cap = await evaluate(`(() => {
			f2rHistClear();
			for (let i = 0; i < 5; i++) f2rHistPush({ kind: "edit", label: "big " + i, diff: null, meta: {}, bytes: F2R_HIST_BYTES / 3 });
			const big = { steps: f2rHist.steps.length, bytes: f2rHist.bytes, first: f2rHist.steps[0].label };
			f2rHistClear();
			for (let i = 0; i < F2R_HIST_STEPS + 5; i++) f2rHistPush({ kind: "edit", label: "small " + i, diff: null, meta: {}, bytes: 1 });
			const many = { steps: f2rHist.steps.length, first: f2rHist.steps[0].label };
			f2rHistClear();
			return { big, many, cap: F2R_HIST_BYTES, max: F2R_HIST_STEPS };
		})()`);
				ok(
					'the history holds at most its steps and its bytes, the oldest dropped first',
					cap.big.steps <= 3 &&
						cap.big.bytes <= cap.cap &&
						cap.big.first !== 'big 0' &&
						cap.many.steps === cap.max &&
						cap.many.first === 'small 5',
					q(cap),
				);
			},
		],
	],
});

/** In the page: whether the label map's fingerprint is `name`'s (a fingerprint taken there). */
function PRINT_SAME(name) {
	return `(${MEMORY}.h === ${name}.h)`;
}
