// Browser gate for frame to rig's ⌫ Erase / ✚ Restore (docs/design/frame-to-rig.md F2l). On the
// SHIPPED view.html in a real Chromium against frame-rig-fake.mjs (a launcher that stores a cut as R2
// does, a slow tracker). Checked:
//  - on a frame drawn on transparency ⌫ and ✚ are off, and E says why;
//  - on a cut whose background was taken off: a 🧽 change on it, untouched but for a joint, re-cuts it
//    in place and ↶ starts again there; E turns ⌫ on (the brush with it) and a stroke takes pixels off
//    the character, none to the part picked; R turns ✚ on and a stroke gives them back to the part
//    picked, none from another part; with neither on, Shift restores for one stroke; ⌫ with the
//    lasso; each a ↶ step named for what it did;
//  - each page mutant (⌫ painting the part picked, ✚ taking other parts' pixels, E and R not the
//    dialog's, Shift no longer restoring, ⌫ / ✚ on a frame drawn on transparency, the in-place re-cut
//    leaving ↶ to a cut R2 no longer has) turns a check red;
//  - the page threw nothing.
//   node tools/rigger-spike/frame-rig-erase-browser.mjs
import {
	CUT,
	MEMORY,
	MOVE_KNOB,
	SEEN,
	runGate,
	same,
	stroke,
	ctrl,
	DRAG,
} from './frame-rig-fake.mjs';

/** Page mutants: [what, [[from, to], …], the sections that run it]; each must turn a check red. */
const PAGE_MUTANTS = [
	[
		'⌫ Erase painting the part picked',
		[['return mode === "erase" ? 255 : Number(', 'return Number(']],
		['modes'],
	],
	[
		"✚ Restore taking other parts' pixels too",
		[
			[
				'return mode === "restore" ? v === 255 : v !== 255;',
				'return mode === "restore" ? true : v !== 255;',
			],
		],
		['modes'],
	],
	[
		'E and R not the dialog’s',
		[['const mode = { e: "erase", r: "restore" }[e.key.toLowerCase()];', 'const mode = null;']],
		['modes'],
	],
	[
		'Shift no longer restoring',
		[['return f2r.paintMode || (shift ? "restore" : "");', 'return f2r.paintMode;']],
		['modes'],
	],
	[
		'⌫ / ✚ offered on a frame drawn on transparency',
		[['b.disabled = !can || f2r.busy;', 'b.disabled = f2r.busy;']],
		['modes'],
	],
	[
		'a 🧽 re-cut in place leaving ↶ to a cut R2 no longer has',
		[
			[
				'if (into){ f2rHistClear(); f2rDraftDrop(cut.job); }',
				'if (false){ f2rHistClear(); f2rDraftDrop(cut.job); }',
			],
		],
		['modes'],
	],
];

const q = JSON.stringify;

await runGate({
	name: 'frame-rig-erase',
	mutants: PAGE_MUTANTS,
	sections: [
		[
			'modes',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog, reuse } = h;
				await openDialog(m);
				await reuse();
				// 9. ⌫ Erase and ✚ Restore: on a frame drawn on transparency neither works; on a matted cut,
				// with the brush and the lasso, E / R and Shift, each a step.
				const modes = 'f2r.paintMode';
				const key = (k) =>
					`document.body.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true }))`;
				const transparent = await evaluate(
					`(${key('e')}, { mode: ${modes}, erase: document.getElementById("f2rErase").disabled, restore: document.getElementById("f2rRestore").disabled, note: document.getElementById("f2rNote").textContent })`,
				);
				ok(
					'on a frame drawn on transparency ⌫ and ✚ are off, and E says why',
					transparent.mode === '' &&
						transparent.erase &&
						transparent.restore &&
						/transparency/.test(transparent.note),
					q(transparent),
				);
				await openDialog(m, '&matted=1');
				await reuse();
				// First a 🧽 change on this cut, untouched but for a joint: re-cut in place, and R2 no longer has
				// the cut it replaced, so ↶ starts again there.
				await waitFor('!!f2r.scores && !f2r.tracking', 15000);
				await evaluate(DRAG);
				const stepped = await evaluate('!document.getElementById("f2rUndo").disabled');
				await evaluate(MOVE_KNOB);
				// The re-cut landed: in place, ↶ has nothing left (with ↶ left, it never lands so: red).
				await waitFor('document.getElementById("f2rUndo").disabled && !f2r.busy', 15000);
				await waitFor('!f2r.busy', 15000);
				const inPlace = await evaluate(
					`(async () => ({ seen: await ${SEEN}, undo: !document.getElementById("f2rUndo").disabled, job: f2r.cut.job }))()`,
				);
				ok(
					'a 🧽 change on a cut with no touch-ups re-cuts it in place, and ↶ starts again there',
					stepped && inPlace.seen.cuts.at(-1)?.sent === inPlace.job && !inPlace.undo,
					q({ stepped, cuts: inPlace.seen.cuts, undo: inPlace.undo, job: inPlace.job }),
				);
				const bg = (p) => p.n[255] || 0;
				const plain = await evaluate(MEMORY);
				const erasing = await evaluate(
					`(${key('e')}, { mode: ${modes}, brush: document.getElementById("f2rBrush").checked, pressed: document.getElementById("f2rErase").getAttribute("aria-pressed"), part: document.getElementById("f2rPaint").disabled })`,
				);
				const erased = await evaluate(stroke({ as: 'torso' }));
				const eraseTitle = await evaluate('document.getElementById("f2rUndo").title');
				const unerased = await evaluate(ctrl('z'));
				const reerased = await evaluate(ctrl('y'));
				ok(
					'E: ⌫ Erase on, the brush with it; a stroke takes pixels off the character (none to the part picked), a ↶ step named for it',
					erasing.mode === 'erase' &&
						erasing.brush &&
						erasing.pressed === 'true' &&
						erasing.part &&
						bg(erased) > bg(plain) &&
						(erased.n[CUT.names.indexOf('torso')] || 0) ===
							(plain.n[CUT.names.indexOf('torso')] || 0) &&
						/⌫ erase \(brush\)/.test(eraseTitle) &&
						same(unerased, plain) &&
						same(reerased, erased),
					q({ erasing, plain: bg(plain), erased: bg(erased), eraseTitle }),
				);
				// Restored as the torso a little below the erased band: half over it, half over the head.
				const restore = await evaluate(`(() => {
			${key('r')};
			const mode = ${modes}, before = f2r.labels.slice(), torso = f2r.cut.names.indexOf("torso");
			${stroke({ as: 'torso', again: true, dy: 6 })};
			let back = 0, stolen = 0;
			before.forEach((v, i) => { if (v === 255 && f2r.labels[i] === torso) back++; else if (v !== 255 && f2r.labels[i] !== v) stolen++; });
			return { mode, back, stolen, title: document.getElementById("f2rUndo").title };
		})()`);
				const unrestored = await evaluate(ctrl('z'));
				ok(
					'R: ✚ Restore gives the erased pixels back to the part picked and takes none from another part; ↶ takes it back',
					restore.mode === 'restore' &&
						restore.back > 0 &&
						restore.stolen === 0 &&
						/✚ restore as torso/.test(restore.title) &&
						same(unrestored, erased),
					q({ restore, unrestored: unrestored.h, erased: erased.h }),
				);
				const shifted = await evaluate(`(() => {
			${key('r')};
			const mode = ${modes}, before = bg(${MEMORY});
			${stroke({ as: 'head', again: true, shift: true })};
			return { mode, before, after: bg(${MEMORY}) };
			function bg(p){ return p.n[255] || 0; }
		})()`);
				ok(
					'with neither on, Shift held restores for that stroke',
					shifted.mode === '' && shifted.after < shifted.before,
					q(shifted),
				);
				const lassoErase = await evaluate(`(() => {
			${key('e')};
			document.getElementById("f2rBrush").checked = false;
			document.getElementById("f2rLasso").checked = true;
			const cut = f2r.cut, torso = cut.names.indexOf("torso"), [w] = cut.size, before = ${MEMORY};
			let sx = 0, sy = 0, n = 0;
			f2r.labels.forEach((v, i) => { if (v === torso){ sx += i % w; sy += (i / w) | 0; n++; } });
			const cv = document.getElementById("f2rStage"), r = cv.getBoundingClientRect(), b = f2rBox();
			const at = (x, y) => ({ clientX: r.left + (b.x + x * b.k) * r.width / cv.width, clientY: r.top + (b.y + y * b.k) * r.height / cv.height, bubbles: true });
			const cx = sx / n, cy = sy / n;
			cv.dispatchEvent(new MouseEvent("mousedown", at(cx - 10, cy - 10)));
			for (const [x, y] of [[cx + 10, cy - 10], [cx + 10, cy + 10], [cx - 10, cy + 10]]) window.dispatchEvent(new MouseEvent("mousemove", at(x, y)));
			window.dispatchEvent(new MouseEvent("mouseup", at(cx - 10, cy + 10)));
			document.getElementById("f2rLasso").checked = false;
			const after = ${MEMORY}, title = document.getElementById("f2rUndo").title;
			${ctrl('z')};
			return { mode: ${modes}, before: before.n[255] || 0, after: after.n[255] || 0, title, undone: ${MEMORY}.h === before.h };
		})()`);
				ok(
					'⌫ with the lasso: the loop goes to the background, a ↶ step',
					lassoErase.mode === 'erase' &&
						lassoErase.after > lassoErase.before &&
						/⌫ erase \(lasso\)/.test(lassoErase.title) &&
						lassoErase.undone,
					q(lassoErase),
				);
			},
		],
	],
});
