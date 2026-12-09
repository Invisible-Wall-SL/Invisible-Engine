# Rigger sheet rigs and templates — lessons

What has bitten 🗺 From my sheet, the rig templates and their modules, newest first. Format and
rules: [README](../README.md). Current state lives in [status/rigger.md](../../status/rigger.md)
(open items 19 and 24). Rigger lessons are split across five files: [rigger.md](rigger.md) (newest
and general), [rigger-sheet.md](rigger-sheet.md) (sheet rigs, templates, modules),
[rigger-frame.md](rigger-frame.md) (🎞 frame to rig, the cut and the fills),
[rigger-2p5d.md](rigger-2p5d.md) (2.5D rigs, 3D motion import), [rigger-older.md](rigger-older.md).

### A sheet rig carried every template bone, drawn or not

- **Symptom:** a sheet rig had 30 finger bones on hands drawn whole, plus cheeks, brows and hair nobody drew, so its skeleton did not match the sheet.
- **Cause:** a template's bone list was fixed; `templateMade` dropped only *optional* bones, and nothing asked which bones the mapping needs.
- **Fix:** compute the needed set from what the fit makes (`rigSheetBones.ts` `sheetBones` → `RigFit.leftOut`) and remove the rest through the existing `withoutBones` pass, so every consumer reads the pruned template. Leaving a bone out *inside* a chain breaks whatever took its direction from that child (a capture `rest`, the neck's follow marks): write the direction out or keep the mark bones.
- **Guard:** `tools/rigger-spike/sheet-bones.mjs` (13 mutants). A gate's "rig made before" built with today's `sheetRig` takes on every new fit field: strip them (`slots`, `leftOut`) so it models an old rig.
- **PR:** #1993 (2026-11-27)

### The Slots panel listed empty template slots and Photoshop file names

- **Symptom:** a sheet rig's Slots panel showed the template's slots, empty ones too (ear, cheek, eyelid), and props named with the Photoshop file; the owner could not see which region a slot drew.
- **Cause:** regions were attached to the template's slots by `path`, the whole slot list was emitted, and every consumer found parts by template slot name. A stored prop name (`sheet.json`) also outlives a later naming fix (#1951's `propName`).
- **Fix:** a role map (`RigFit.slots`) applied last in `fitTemplate` (`rigRegionSlots.ts`); 🔄 Update rig migrates old rigs through one simultaneous rename (`renameInRig`, `rigRename.ts`).
- **Guard:** `tools/rigger-spike/sheet-region-slots.mjs`. Gates read a sheet rig's slots through the role map (`slotOf`), never by the template's slot name.
- **PR:** #1988 (2026-11-27)

### Refactoring the templates looked too risky to start

- **Symptom:** the same head, neck, arms and hands were written out two or three times across the built-ins with hand-copied differences, so a module could not be offered on another template without copying it again.
- **Cause:** the templates grew as flat literals; ordering constraints (per-side interleaving, draw order, object key order) made "concatenate the pieces" look unsafe.
- **Fix:** builders return per-side pieces and the preset alone writes the order (`rigTemplateBody.ts`), landed step by step against a byte snapshot committed *before* the first move.
- **Guard:** `tools/rigger-spike/rig-template-presets.mjs` (section hashes of every built-in and module option). To refactor shipped data, snapshot its outputs first and hash by section so a failure says where.
- **PR:** #1983 (2026-11-27)

### A rig variant with no hands meant a whole new template

- **Symptom:** a variant (no hands) meant a new template kept in step with the others by hand, and changing an existing rig's hands meant rebuilding it, losing its clips, meshes and controls.
- **Cause:** a template was a monolith, and what a part touches (slots, controls, keys, the motion map, the 3D setup, the control layer) was written beside it, not derived from it.
- **Fix:** subtractive modules: an option names bones only, and one generic pass (`templateWithModules`) removes everything naming them. On an existing rig, `changeModules` applies the diff between the two module sets' builds, weights handed up and renumbered; it refuses rather than drops what the author hung on a removed bone.
- **Guard:** `tools/rigger-spike/rig-modules.mjs` (the page's filter equals the server's), `rig-modules-change.mjs` (an author's mesh weighted past the removed bones catches a missed renumber).
- **PR:** #1974, #1976 (in #1979) (2026-11-27)

### Removing an unused bone broke the skin of every rig

- **Symptom:** a first cut of the optional jointed-mouth bone failed ten `sheet-rig.mjs` guards (joints off their bones, torso and head bending into the wrong bones) though no rig drew the mouth.
- **Cause:** `templateRig` weighted every mesh against the whole bone list, then dropped the unused `teeth_upper`. Weighted vertices name bones by positional index, so every bone after it shifted by one.
- **Fix:** `templateMade` decides the made slots and bones first, and world, bind pose and bends are computed on that list (`sheetPreview` uses the same helper). Any bone removal renumbers every weighted vertex.
- **Guard:** `tools/rigger-spike/sheet-mouth.mjs` `mouth`; the full `sheet-rig.mjs` suite fails on any index shift. Test removals with weights on bones *after* the removed range.
- **PR:** #1945 (2026-11-26)

### The neck and head slid sideways over the torso under a 3D capture

- **Symptom:** a 3D capture made the owner's sheet rig's neck and head slide sideways over the torso (38 units off it for a 5 cm head slide).
- **Cause:** 📍 Follow positions landed the head on the face by translating `neck` in the chest's frame, so every proportion or parallax mismatch became a slide; the neck drawing was rigid on `neck`.
- **Fix:** a two-bone neck that bends (shared, ≤ 35°), skinned along it and at its seams. The new bone is a template `link` that older rigs fold away until 🔄 Update rig inserts it, so no version bump strands their Controls.
- **Guard:** `tools/rigger-spike/sheet-neck.mjs` (13 mutants). A "follow" that translates a joint to land a tracked point turns every mismatch into a slide: land it with the joint's own bounded degrees of freedom.
- **PR:** #1967 (2026-11-27)

### A yaw slid the features while the head and its glasses stayed still

- **Symptom:** under a 3D capture's yaw, a sheet rig's features slid while the head's drawing and the glasses stayed still; a face found on the head did not slide at all.
- **Cause:** the head's outline is `viewer: 'square'` (its one drawing never turns), the skin moved only by the face's one region at a depth cut for a narrow fall (0 once found features took the room), and head props hung from the square `head_image`.
- **Fix:** a dome of skin regions (plateau on `face`, a ring of `head_turn_*` bones, the outline) at depths sized by a fold check that includes the head card's narrowing; head props re-hung on `head`.
- **Guard:** `tools/rigger-spike/sheet-head-turn.mjs` (mutants: `fold` drops the cut, `yaw` the depths and re-hang, `update` the as-made rule).
- **PR:** #1956 (2026-11-27)

### Head 2× changed nothing on a 3D import

- **Symptom:** on a 3D import, **Head 2×** (or ½×) turned the head exactly as far as 1×.
- **Cause:** the face gains were applied only in the 2D face map (`head_tilt` / `head_turn` / `head_pitch`); a 3D import replaces those channels and `solveBones3d` read the face's matrix unscaled.
- **Fix:** `solveBones3d({ headGain })` scales the face's turn against its neutral; `solveMotion` passes `opts.gain.head`.
- **Guard:** `tools/rigger-spike/sheet-head.mjs` `gain` (2× turns twice as far, ½× half; mutants drop the gain at either end).
- **PR:** #1954 (2026-11-26)

### The owner's under-lids were mapped as the half-closed lid

- **Symptom:** `UnderEyelidL/R` were suggested as the `eyelid_*_half` image, the real lower lids stayed unmapped, and props got 40-character names.
- **Cause:** `under` was not a synonym of `lower`, so the region's words scored 0.67 for `eyelid_l_half`; `propName` read the whole Photoshop export name.
- **Fix:** `under` → `lower`, an eye named alone → its white, a hood worn on the torso, names read past the layer prefix (`layerName`), one `suggestSheet` the page and the gate share.
- **Guard:** `tools/rigger-spike/sheet-mouth.mjs` `names` runs the owner's exact names; each mutant turns it red.
- **PR:** #1951 (2026-11-26)

### A Setup reorder of a sheet rig could not survive 🔄 Update rig

- **Symptom:** a sheet rig's added shapes sat in whatever order the template and prop rules gave; the author could not change it, and a Setup reorder had no way through 🔄 Update rig.
- **Cause:** the order was computed in the launcher only (`sheetRig` placed props), the page had no copy, and neither the mapping nor the fit could carry an order.
- **Fix:** one pure ordering (`rigSlotOrder.ts`, `rigSheetMap.ts`) bundled into the page; the author's order travels as `SheetMapping.layers` → `RigFit.order` and is applied only when the list changed (`keepDrawOrders`).
- **Guard:** `sheet-rig.mjs` / `sheet-rig-update.mjs` `layers`; `sheet-rig-browser.mjs`: a dialog key handler registered in capture phase, because a same-target bubble listener cannot stop Setup's own Ctrl+].
- **PR:** #1942 (2026-11-26)
