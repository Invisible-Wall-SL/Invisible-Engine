// Browser gate for frame to rig's 📎 character sheets (docs/design/frame-to-rig.md §12 F2m). On the
// SHIPPED view.html in a real Chromium against frame-rig-fake.mjs (a launcher that stores a cut as R2
// does, a slow tracker). Checked:
//  - 📎 comes last in the strip, after the clip's frames; a picture added there lands in the project's
//    sheets as a PNG named in lower case, at most 2048 px a side, and opens at once after the clip's
//    frames with its joints tracked;
//  - ✂ Cut on it cuts the sheet by its name, not as a frame of the clip; 🦴 Create rig stays off and
//    🎨 says a sheet's parts are redrawn with the cut that takes them; a part of its cut takes no
//    frame; ✂ Re-cut on it asks first;
//  - on the clip's kept cut, a part's chip then the sheet cuts the sheet for it and takes the part
//    from it: the part's row and the strip say so, and 💾 keeps it; the page opened again lists the
//    sheet with its cut, which a new rig's dialog may lend from;
//  - a re-cut of the page's own cut goes; one of a cut since made elsewhere is refused and the page
//    reads the sheet again; a picture added under a name taken asks before it replaces it;
//  - a new rig on another template neither shows nor lends the sheet's cut of the one before;
//  - a sheet cut's unkept touch-ups, offered when the page opens again, open it as the sheet;
//  - each page mutant turns a check red; the page threw nothing.
//   node tools/rigger-spike/frame-rig-sheet-browser.mjs
import { SEEN, keep, runGate, stroke } from './frame-rig-fake.mjs';

const SHEET = 'nelly-sheet.png';
const JOB = 'cs-nelly-sheet-half-body';

/** Page mutants: [what, [[from, to], …], the sections that run it]; each must turn a check red. */
const PAGE_MUTANTS = [
	['no 📎 in the strip', [['if (f2r.sheetsRead){', 'if (false){']], ['add']],
	[
		'the picture not made smaller',
		[['Math.min(1, F2R_SHEET_MAX / Math.max(bmp.width, bmp.height))', '1']],
		['add'],
	],
	[
		'the sheet cut as a frame of the clip',
		[
			[
				'return s ? { characterSheet: s.name, expect: f2rSheetEtag(s.name), picture: s.version } : { clipId',
				'return { clipId',
			],
		],
		['cut'],
	],
	[
		'🦴 Create rig on a sheet',
		[[' || f2r.busy || !!f2rSheetAt(f2r.sel);', ' || f2r.busy;']],
		['cut'],
	],
	[
		"a sheet's cut taking a part from a frame",
		[
			[
				'  if (f2rSheetAt(f2r.sel)){ f2rNote("a character sheet lends parts and takes none: open a clip\'s frame to take a part from it"); return; }\n',
				'',
			],
		],
		['cut'],
	],
	[
		'a sheet re-cut without asking',
		[['if (auto !== true && !confirm("Re-cutting "', 'if (false && !confirm("Re-cutting "']],
		['cut'],
	],
	[
		"a sheet's lent cut not standing for the sheet",
		[['if (sheet){ kept.frame = i; delete f2r.sourceCuts[kept.job]; }', 'if (false){}']],
		['lend'],
	],
	[
		"a sheet's kept cut not lent in a new rig's dialog",
		[[' || !!c.characterSheet); }', '); }']],
		['lend'],
	],
	[
		"the sheet's own cut not sent as the one replaced",
		[['return (c && c.etag) || null;', 'return null;']],
		['elsewhere'],
	],
	[
		'a sheet cut elsewhere not read again',
		[['if (sheet && r.status === 409){ await f2rSheetsRefresh(gen); reopen = true; }', '']],
		['elsewhere'],
	],
	['a taken name replaced unasked', [['if (r.status === 409){', 'if (false){']], ['elsewhere']],
	[
		"another template's sheet cuts kept on a template switch",
		[
			[
				'(c.characterSheet && c.template === f2r.tpl.id)), ...f2r.kept];',
				'c.characterSheet), ...f2r.kept];',
			],
			['if (!same) f2rSheetsRefresh();', ''],
		],
		['switch'],
	],
	[
		"a sheet cut's copy opened before the sheets are read",
		[[' || !!c.characterSheet !== sheets) continue;', ') continue;']],
		['copy'],
	],
];

const q = JSON.stringify;

/** A 3000 × 1000 picture added through 📎 as "Nelly Sheet!.png"; the sheet opened. */
async function addSheet({ evaluate, waitFor, tracked }) {
	await tracked();
	await waitFor('f2r.sheetsRead && !f2r.busy', 15000);
	await evaluate(UPLOAD);
	await waitFor('f2r.sheets.length === 1 && f2r.sel === 2 && !!f2r.frame && !f2r.busy', 15000);
}

/** A sheet added, then ✂ cut. */
async function cutSheet(h) {
	await addSheet(h);
	await h.evaluate('document.getElementById("f2rCut").click(), true');
	await h.waitFor('!!f2r.cut && !f2r.busy', 15000);
}

/** The picture sent through 📎 (its file input, as a picked file is). */
const UPLOAD = `(async () => {
		const c = document.createElement("canvas"); c.width = 3000; c.height = 1000;
		const g = c.getContext("2d"); g.fillStyle = "#c33"; g.fillRect(0, 0, 3000, 1000);
		const blob = await new Promise((r) => c.toBlob(r, "image/png"));
		const input = document.getElementById("f2rSheetFile"), dt = new DataTransfer();
		dt.items.add(new File([blob], "Nelly Sheet!.png", { type: "image/png" }));
		input.files = dt.files;
		input.dispatchEvent(new Event("change"));
		return true;
	})()`;

await runGate({
	name: 'frame-rig-sheet',
	mutants: PAGE_MUTANTS,
	sections: [
		[
			'add',
			async (h, m, ok) => {
				const { evaluate, openDialog } = h;
				await openDialog(m);
				await h.tracked();
				await h.waitFor('f2r.sheetsRead', 15000);
				const strip = await evaluate(
					'(() => { const s = document.getElementById("f2rStrip"), last = s.lastElementChild; return { n: s.children.length, add: !!last && last.classList.contains("add") && last.textContent === "📎" }; })()',
				);
				ok(
					"📎 comes last in the strip, after the clip's frames",
					strip.n === 3 && strip.add,
					q(strip),
				);
				await addSheet(h);
				const landed = await evaluate(`(async () => {
					const seen = await ${SEEN};
					const r = await fetch("/api/editor/asset?key=" + encodeURIComponent("c/p/rig-character-sheets/${SHEET}"), { cache: "no-store" });
					const b = r.ok ? await createImageBitmap(await r.blob()) : null;
					return { uploads: seen.uploads, size: b ? [b.width, b.height] : null };
				})()`);
				ok(
					"the picture lands in the project's sheets as a PNG named in lower case, at most 2048 px a side",
					landed.uploads.length === 1 &&
						landed.uploads[0].key === `c/p/rig-character-sheets/${SHEET}` &&
						landed.uploads[0].type === 'image/png' &&
						landed.size?.join() === '2048,683',
					q(landed),
				);
				const opened = await evaluate(
					'({ sel: f2r.sel, pose: !!(f2r.frame && f2r.frame.pose), why: document.getElementById("f2rWhy").textContent, tile: document.getElementById("f2rStrip").children[2].classList.contains("sheet") })',
				);
				ok(
					"it opens at once after the clip's frames, its joints tracked",
					opened.sel === 2 &&
						opened.pose &&
						opened.tile &&
						opened.why.startsWith('the character sheet nelly-sheet'),
					q(opened),
				);
			},
		],
		[
			'cut',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog } = h;
				await openDialog(m);
				await addSheet(h);
				await evaluate('document.getElementById("f2rCut").click(), true');
				await waitFor('!!f2r.cut && !f2r.busy', 15000);
				const cut = await evaluate(`(async () => ({
					sent: (await ${SEEN}).cuts.at(-1),
					frame: f2r.cut.frame,
					create: document.getElementById("f2rCreate").disabled,
					redraw: document.getElementById("f2rRedrawBody").textContent,
					mark: (document.getElementById("f2rStrip").children[2].querySelector(".f2rMarks") || {}).textContent,
				}))()`);
				ok(
					'✂ Cut cuts the sheet by its name, not as a frame of the clip',
					cut.sent?.sheet === SHEET &&
						!cut.sent.clipId &&
						cut.sent.job === JOB &&
						cut.frame === 2 &&
						cut.mark === '✂',
					q(cut),
				);
				ok(
					'🦴 Create rig stays off on a sheet, and 🎨 says its parts are redrawn with the cut that takes them',
					cut.create && /redrawn with the cut that takes them/.test(cut.redraw),
					q(cut),
				);
				const picked = await evaluate(
					'(f2rPickFrameFor("torso"), { pick: f2r.pickFor, note: document.getElementById("f2rNote").textContent })',
				);
				ok(
					"a part of a sheet's cut takes no frame",
					picked.pick === null && /lends parts and takes none/.test(picked.note),
					q(picked),
				);
				const before = (await evaluate(SEEN)).cuts.length;
				await evaluate(
					'(window.__answer = false, window.__confirms.length = 0, document.getElementById("f2rCut").click(), true)',
				);
				await new Promise((r) => setTimeout(r, 400));
				await waitFor('!f2r.busy', 15000);
				const recut = await evaluate(
					`(async () => ({ cuts: (await ${SEEN}).cuts.length, asked: window.__confirms }))()`,
				);
				ok(
					'✂ Re-cut on a sheet asks first (its cut is every lender’s), and No keeps it',
					recut.cuts === before &&
						recut.asked.some((x) => /for every cut that takes a part from it/.test(x)),
					q(recut),
				);
			},
		],
		[
			'lend',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog, reuse } = h;
				await openDialog(m);
				await addSheet(h);
				await reuse();
				await evaluate('(f2rPickFrameFor("torso"), true)');
				await evaluate('document.getElementById("f2rStrip").children[2].click(), true');
				await waitFor('!!(f2r.cut.sources && f2r.cut.sources.torso) && !f2r.busy', 15000);
				const lent = await evaluate(`(async () => {
					const row = [...document.querySelectorAll("#f2rParts .f2rRow.part")].find((d) => d.dataset.part === "torso");
					const tile = document.getElementById("f2rStrip").children[2];
					return {
						source: f2r.cut.sources.torso,
						sent: (await ${SEEN}).cuts.at(-1),
						frame: f2rFrameOf("torso"),
						row: row ? row.textContent : null,
						tile: tile.classList.contains("from") && !!tile.querySelector('.f2rBadge i[data-part="torso"]'),
					};
				})()`);
				ok(
					"on the clip's kept cut, a part's chip then the sheet cuts the sheet for it and takes the part from it",
					lent.source === JOB && lent.sent?.sheet === SHEET && !lent.sent.clipId,
					q(lent),
				);
				ok(
					"the part's row and the strip say it comes from the sheet",
					lent.frame === 2 && /the character sheet nelly-sheet/.test(lent.row ?? '') && lent.tile,
					q(lent),
				);
				await keep(h);
				const kept = (await evaluate(SEEN)).edits.at(-1);
				ok('💾 keeps the part from the sheet with the cut', kept?.sources?.torso === JOB, q(kept));
				await openDialog(m, '&keep=1');
				await h.tracked();
				await waitFor('f2r.sheetsRead && f2r.sheets.length === 1', 15000);
				const again = await evaluate(
					'(() => { const c = f2r.saved.find((x) => x.characterSheet); return { frame: c && c.frame, usable: !!c && f2rUsable(c), fresh: f2r.fresh }; })()',
				);
				ok(
					"the page opened again lists the sheet with its cut, which a new rig's dialog lends from",
					again.frame === 2 && again.usable && again.fresh,
					q(again),
				);
			},
		],
		[
			'elsewhere',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog } = h;
				await openDialog(m);
				await cutSheet(h);
				const recut = async () => {
					const before = (await evaluate(SEEN)).cuts.length;
					await evaluate(
						'(window.__alerts.length = 0, document.getElementById("f2rCut").click(), true)',
					);
					await new Promise((r) => setTimeout(r, 400));
					await waitFor('!f2r.busy', 15000);
					return {
						cut: (await evaluate(SEEN)).cuts.length > before,
						alerts: await evaluate('window.__alerts'),
					};
				};
				const own = await recut();
				ok('✂ Re-cut of the sheet cut this page holds goes', own.cut && !own.alerts.length, q(own));
				// Another author cuts the sheet meanwhile: the cut this page holds is no longer R2's.
				const theirs = await evaluate(`(async () => {
					const s = f2r.sheets[0];
					const r = await fetch("/api/rigger/from-frame", { method: "POST", headers: { "content-type": "application/json" },
						body: JSON.stringify({ characterSheet: s.name, expect: f2r.cut.etag, picture: s.version, templateId: f2r.tpl.id, track: f2r.frame }) });
					return (await r.json()).etag;
				})()`);
				const refused = await recut();
				const after = await evaluate(`f2rSheetEtag(${q(SHEET)})`);
				ok(
					'one of a cut since made elsewhere is refused, saying so, and the page reads the sheet again',
					!refused.cut && refused.alerts.some((a) => /cut elsewhere/.test(a)) && after === theirs,
					q({ refused, after, theirs }),
				);
				await evaluate('(window.__confirms.length = 0, window.__answer = false, true)');
				const uploads = (await evaluate(SEEN)).uploads.length;
				await evaluate(UPLOAD);
				// The upload starts after the picture is made smaller, later than a fixed wait on a slow
				// runner; wait for the question itself (a mutant that never asks times out here).
				await waitFor(
					'window.__confirms.some((c) => /in the project already/.test(c))',
					10000,
				).catch(() => false);
				await waitFor('!f2r.busy', 15000);
				const asked = await evaluate(
					`(async () => ({ asked: window.__confirms.filter((c) => /in the project already/.test(c)).length, uploads: (await ${SEEN}).uploads.length }))()`,
				);
				ok(
					'a picture added under a name taken asks first, and No sends nothing',
					asked.asked === 1 && asked.uploads === uploads,
					q(asked),
				);
			},
		],
		[
			'switch',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog } = h;
				await openDialog(m);
				await cutSheet(h);
				await evaluate(`(() => {
					window.__keptWas = f2r.kept;
					document.getElementById("f2rClose").click();
					document.getElementById("newRigBtn").click();
					return true;
				})()`);
				await waitFor(
					'!!document.querySelector(\'#newRigApply option[value="template:full-body"]\')',
					15000,
				);
				await evaluate(
					'document.getElementById("newRigApply").value = "template:full-body"; document.getElementById("newRigFromFrame").click(); true',
				);
				await waitFor(
					'document.getElementById("f2rModal").classList.contains("open") && f2r.kept !== window.__keptWas && !f2r.busy',
					15000,
				);
				await new Promise((r) => setTimeout(r, 600));
				const other = await evaluate(`(() => {
					const tile = document.getElementById("f2rStrip").children[2];
					return {
						tpl: f2r.tpl.id,
						sheets: f2r.saved.filter((c) => c.characterSheet).map((c) => c.template),
						mark: !!(tile && tile.querySelector(".f2rMarks")),
					};
				})()`);
				ok(
					"a new rig on another template neither shows nor lends the sheet's cut of the one before",
					other.tpl === 'full-body' && !other.sheets.includes('half-body') && !other.mark,
					q(other),
				);
			},
		],
		[
			'copy',
			async (h, m, ok) => {
				const { evaluate, waitFor, openDialog, drafted } = h;
				await openDialog(m);
				await cutSheet(h);
				await evaluate(stroke());
				await drafted();
				await openDialog(m, '&keep=1');
				await waitFor('!!f2r.cut && !f2r.busy && f2rDirty()', 15000);
				const opened = await evaluate(
					'({ sel: f2r.sel, sheet: f2r.cut.characterSheet, why: document.getElementById("f2rWhy").textContent, create: document.getElementById("f2rCreate").disabled, asked: window.__confirms.filter((c) => /copied in this browser/.test(c)).length })',
				);
				ok(
					"a sheet cut's unkept touch-ups, offered when the page opens again, open it as the sheet",
					opened.asked === 1 &&
						opened.sel === 2 &&
						opened.sheet === SHEET &&
						opened.create &&
						/^the character sheet nelly-sheet/.test(opened.why),
					q(opened),
				);
			},
		],
	],
});
