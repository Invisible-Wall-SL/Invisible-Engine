# Invisible Rigger — status

> Design: [docs/design/invisible-rigger.md](../design/invisible-rigger.md) · Templates: [rig-templates.md](../design/rig-templates.md) · Guide: [docs/tools/rigger.md](../tools/rigger.md) · Agent: [`.claude/agents/invisible-rigger.md`](../../.claude/agents/invisible-rigger.md) · Detail: [rigger-history.md](rigger-history.md)

**One-line state:** Built and shipping — bones, meshes, weights, animation (incl. image sequences
and a dopesheet stretch), localized text art and FX/flipbook event bindings are on `main`, and
rigs travel the full ship chain. Saves are conditional with 20 restorable versions, and rig edits
undo/redo. Every rig now runs on our own license-free runtime, `packages/engine-rig` (Phase 6,
2026-10-06). Characters are rigged from art two ways — **🎞 Frame to rig** (a Flipbook frame cut,
filled and fitted) and **🗺 From my sheet** (an artist's own region sheet mapped) — onto templates
built from shared pieces with switchable modules (open items 19, 23, 24). ⏳ The whole tool still
owes owner live-verify against real R2, the Nelly sheet rig and NellyRigtest frame rig first.

## Current state

Online 4.2-format skeleton editor at `/rigger` (launcher-native, full-page, `rigger`-gated; static `static/rigger/view.html` + vendored `rigger-fx.js` / `rigger-text.js` bundles, cache-busted by `?v=BUILD_ID`). Reads/writes byte-valid 4.2-format JSON under our `.irig` extension, saved to R2 beside the artist's source. The design's build plan is complete, Phase 6 included: rigs are read, posed and drawn by our own 4.2-format-compatible runtime, `packages/engine-rig` — `engine-rig/pixi` (`RigView`) in the games, the Scene Editor and FX; `engine-rig/webgl` (vendored as `static/rig-viewer/vendor/invisible-rig.js`, rebuilt with `pnpm --filter launcher-api build:invisible-rig`) in the Rigger, the Rig Viewer and the editor. No third-party runtime code ships (`scripts/check-rig-runtime-free.mjs`):

- **Bones** — transform edits, canvas drag, reparent (cycle-safe), rename (rewrites every reference), add/delete (a delete keeps every dependant where the setup pose had it); **IK / transform / path / physics constraints** (add — at the next free solve order —, edit, rename, delete, dopesheet tracks; a rig whose constraint never runs for an order clash offers **🩹 Repair**; in Animate mode the panel shows and keys the values at the playhead).
- **Slots / skins** — draw-order reorder (the list shows the front at the top, like a layers panel), 📁 slot folders, region placement, add/rename/delete/duplicate, **✨ Auto FX slots**, multi-skin. An image's **pivot** is its anchor: stored inline as an inert `pivot: [u, v]` on the region attachment (fraction of the UNTRIMMED image), choosing one moves the art so that point sits on the slot position, and rotation/scale turn around it; no bone is created. A leftover `<slot>-pivot` bone from the first design folds back from the panel.
- **Image sequences** — declare a numbered atlas run as a rig `sequence`, key it (mode / start image / hold), shown as a dopesheet track. The editor refuses any declaration that does not fully resolve against the atlas, because rig's loader throws on it and the rig would no longer open.
- **Mesh** — region→mesh and draw-a-mesh (drawing the image's own pixels on a trimmed or rotated atlas region, keeping a sequence's frames; a banner offers **🩹 Repair** for meshes earlier versions mapped wrong), vertex move/add/remove, constrained-Delaunay re-triangulate, UV panel (3.6a), constraint edges (✎ Edge, 3.6b), hull promote/demote (⬡ Hull, 3.6c), isolated-mesh edit (⛶), linked meshes (a source on the same slot, in any skin). Every index-keyed store, deform timelines included, is permuted through `permuteMeshVertices` / `reorderDeform`.
- **Weights** — bind-to-bone, per-vertex numeric editing, weight brush + heatmap, and **Auto-weight to chain** (inverse-square distance to the chain's length-bearing bone segments, ≤4 influences).
- **Animation** — keyframing (◆ Key children keys a bone and everything under it), dopesheet (a **foldable tree of the bone hierarchy** whose folded rows carry their rows' keys, multi-select, marquee, column / same-time / parents / children selection — Shift-click the ruler, **T**, **P**, **C** —, alt-drag duplicate, per-key and per-selection easing, **stretch about an anchor key**, snapping to keys and a playhead that snaps to them), graph editor (every key read as the runtime reads it: a time or value the file leaves at its default is filled in when the rig opens, `normalizeKeys`), slot / draw-order / deform / sequence channels, and **timeline events** that can bind an Invisible **FX** effect and/or an Invisible **Flipbook** clip to ONE keyframe (`animation` + `time` baked as a `RigBeat`), with draw-at-slot depth, alpha / scale / delay / duration / speed and a **Continuous** flag. The stage previews FX and clips on an overlay on each side of the rig.
- **Localized text as art** — a text element is rasterised once per locale onto a second page of the rig's own atlas and placed as `<id>@<locale>` region attachments; the engine swaps attachments at mount. Opening a rig re-bakes and saves drifted text; wide translations are re-rasterised smaller to the source width. Design: [invisible-cinematic §12.4a](../design/invisible-cinematic.md).
- **Bounds** — the frame that fills a symbol cell, read where the header puts it (`authoredRigBox`) by `/symbols`, the Scene Editor and the game (`<RigProvider anchor={0.5}>`: a rig's anchor is a point of this frame). A carrier rig (bindings, no art) is sized from its bound clips' declared boxes, or seeded for hand-drawing.
- **Origin** — a rig placed on a screen sits by its skeleton origin (the Scene Editor and the game put it on the node's x/y); fitting into a box (a symbol cell) is what reads the Bounds frame. The origin is the amber ⊕ on the stage with Bones or Bounds on, and **⊕ Centre origin** moves the root bone(s) so the frame's centre is the origin (`centreRigOrigin`), naming the root on an FX / clip binding with no bone or slot so the game keeps drawing it where the Rigger did.
- **Atlas snapshot** — a bundle carries a frozen copy of its source sheet's geometry; `ensureBundleAtlasFresh` re-derives it on the read and bake paths when the source revision drifts, and **⟳ Re-sync atlas** forces it. Manifest geometry is reconciled against the TexturePacker JSON on read (never the trim). The bundle's page is the sheet page with each rotated region turned 180° (the Rigger and the editor read it); the game never downloads it: while the bundle is in sync with its sheet, `exportRigBundle` ships the sheet's own page through the page store with those regions read clockwise (`rotate:270`), so a rig and its sheet share one file and one texture.
- **Save** — `.irig` saves are ETag-conditional (a colleague's newer save prompts; the retry is `If-Match` on the version shown), refused with 422 when the rig would not load again (`irigDocProblem`), backed up to `<client>/<project>/rigger-backups/<dir>/<stem>/` (20 kept) and restorable from **🕘**; the tab warns before closing with unsaved rig or cinematic edits, and opening, creating, importing or tweaking another rig over unsaved edits asks first in the page (💾 Save, then … / Don't save / Cancel; `confirmLeaveRig`). Unsaved means the open rig differs from its last save (`rigHist.saved`), not that an edit happened. A rig that fails to open leaves no rig open — the document, the selection and the save precondition change together — so nothing can be saved under its name, while 🕘 can still restore an earlier save of it. The rig and animation library saves create only (a taken name shows who saved it and when; the confirmed overwrite is `If-Match` on that entry), and the rig library refuses a rig that would not load (the tab's full parse, then `irigDocProblem`); applying or importing a library rig that would not load is refused too. `＋ New rig` / upload refuse a name that differs from an existing bundle only by case, even when both are created at once, and a create that died after its claim does not keep the name: its lone `.irig` (unlisted, no atlas, untouched for 10 minutes) is backed up to 🕘 and reclaimed. Every `skeletons.json` rebuild (save, new, upload, delete, the editor's reindex) goes through `reindexProjectSkeletons`, so an atlas-less rig is never dropped from the index.
- **Undo / redo** — ↶ ↷ and Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y over a bounded snapshot history of
  `rawDoc` plus the selection, skin on stage and open clip (`historyNote` / `historyFlush` /
  `historyStep` in `view.html`). A step is one user action, one pointer gesture, a burst of typing in
  one field (≤ 800 ms gaps), or a `historyStep` operation (delete cascades, convert, import,
  auto-weights, 🩹 Repair). Cinematic keeps its own history for its own document; the rig's takes the
  keys everywhere else, tweaking included. Local to the tab, never saves, an undo leaves the rig
  unsaved unless it lands on the saved rig; any open clears it. Capped at 100 steps and 64 MB.
- **Libraries** — cross-project rig + animation libraries (Postgres catalog rows); copy/paste or save/load a clip, save/apply/import a whole rig.
- **Rig templates** — Bust with face, Half body, Full body and Full body with face, each a preset of
  pieces defined once (`rigTemplateBody.ts`: a two-bone neck, head and face, arms, hands, legs) with
  switchable **modules** (Hands: with fingers / simple / none) chosen in ＋ New rig and changed in
  place later (🧩, 🗺 Edit mapping, ✂ Edit cut). A template's Controls, starter clips, 🎤 Lip-sync,
  🎥 Motion (2D or 3D) and 📐 Save as template work on every rig made from it (open item 19).
- **Rigs from art** — **🎞 Frame to rig** cuts a Flipbook frame into a template's parts (an opaque
  background taken off on the CPU or the GPU, tuned in 🧽 Background and brushable; parts from
  their best frames; legs and pelvis for a whole body), fills what each part hides (CPU, 🧵 Patch
  fill or 🎨 GPU redraw, picked per part) and fits the template to it (🦴 Create rig, ✂ Edit cut,
  🔄 Update rig) — open item 23. **🗺 From my sheet** maps an artist's own regions onto the template
  (names read off Photoshop layers, Layers, a jointed mouth, ＋🦴 Custom part, ↻ Head turn, one slot
  per region, only the bones the mapping needs) — open item 24. Every wait in 🎞 shows the round
  spinner.
- **Ship chain** — export → `deploy/` → bake → pull → register (owner-confirmed 2026-08-04), plus the `rigFx` / `rigFlipbooks` manifests. A rig plays its bound content wherever it is mounted (`<RigProvider>`).

The `.irig` round-trips through the loader (Phase 0: 120/120 skeletons, against the reference runtime's; now against `engine-rig`). `.skel` binary is view-only. Offline suites live in `tools/rigger-spike/` (they extract the shipped functions from `view.html` through `tools/rigger-spike/view-sandbox.mjs` and run them against `engine-rig`, bundled by `tools/rigger-spike/rig.mjs`). A new spike that runs view.html code names its entry functions to `viewSandbox()`; it never copies a `pull()` or lists what to pull.

**Runtime parity gates** (`tools/rig-parity/`, not in check:all — they `npm pack` the 4.2.120 reference runtime into a temp dir as a black-box oracle, never a repo dependency): `parity.mjs` (loaded data, poses, AnimationState, events — every repo rig plus the reference runtime's 20 examples as `.json` and `.skel`), `fuzz.mjs` (generated rigs), `render.mjs` (Pixi pixels in Chromium; `--slot-objects` also attaches a marker to every other slot) and `render-webgl.mjs` (the static tools' renderer). Run them on any `engine-rig` change and on any new rig. CI runs `parity.mjs` alone, as the advisory `rig parity` workflow (`.github/workflows/rig-parity.yml`, path-filtered to the runtime, the gate and rig files); the other three still run only by hand.

## Open items / next

1. ~~Rig undo~~ — built 2026-10-01 (Recent changes); kept so the numbers after it stay put.
2. ~~Index rebuilds could drop an atlas-less rig~~ — fixed 2026-09-30 (Recent changes); kept so the numbers after it stay put.
3. **Better auto-weights** — the proximity skinner scored poorly against artist ground truth; a geodesic/heat algorithm + a representative character-mesh gate (Spike 2) is open.
4. **Localized text** — no rename for a text element (the id is the attachment name); a text element converted to a **mesh** cannot be width-fitted (its locales are linked meshes sharing the source hull); **persistent FX slots** (an always-on, keyable emitter living on the rig, the other half of §12.4a) are unbuilt.
5. **Phase 3.6d hull-loop reordering** — the permutation primitive exists; no UI.
6. ~~Save residuals (animation-library save, case-only New-rig clash, `irigDocProblem` by-name gaps)~~ — fixed 2026-09-30 (Recent changes); kept so the numbers after it stay put.
7. **Spike reds on other rigs** (the gate runs one representative rig; these are each their own
   task): `synth` miscounts regions on `buy_button` / `multiframe` / `reelhouse_glow`; the mesh
   spikes throw on `apps/price/.../symbolsSpecial`. (`delete` is green on all 153 rigs.) `ik` and
   `transform` are green or skip with a reason on all 153 since K0 (2026-11-20, Recent changes):
   `ik` 118 / 35 skips, `transform` 138 / 15. Each skip is a rig with nothing to measure, the same
   7 in each of the 5 games' copies — `ik`: no 2-bone chain below the root with a third bone apart
   from it (`fs_total_number`, `buy_button` 1.0, `transition`, `tumble_multiplier`, and the three
   below); `transform`: fewer than two non-root bones (`explosion`, `tumble_win`, `ui_explosion`).
8. ~~Bone delete is uncompensated~~ — fixed 2026-10-01 (Recent changes); kept so the numbers after
   it stay put.
9. ~~Skins in the editor: ＋ add image… in a non-default skin, deleting the default skin~~ — fixed
   2026-09-30 (Recent changes); kept so the numbers after it stay put.
10. ~~＋ Linked mesh / ▸ Convert to mesh drop a sequence~~ — fixed 2026-09-30 (Recent changes); kept
    so the numbers after it stay put.
11. ~~Stage errors half hidden under the mode bar~~ — fixed 2026-09-30 (Recent changes); kept so
    the numbers after it stay put.
12. ~~A mesh made from a trimmed image is mapped wrong~~ — fixed 2026-09-30 (Recent changes), with a
    🩹 Repair for meshes saved before; kept so the numbers stay put.
13. **An image packed at 180° draws wrong as a region** — upside down — in `engine-rig` (so in the
    game too): `RegionAttachment.updateRegion` undoes a quarter-turn pack, 90 counter-clockwise and
    (since 2026-10-16) 270 clockwise, but not a half turn; a mesh undoes all four. The repo's only
    180 / 270° packs are 18 regions in `apps/price/…/symbolsSpecial` (from a packer other than rig's),
    all drawn by meshes. Re-packing without 180° rotation is the fix; the Rigger could warn on open.
14. ~~Seven spikes hard-code `.pnpm/esbuild@0.25.5/…`~~ — fixed 2026-10-01 (Recent changes).
15. ~~The parity gates run only by hand~~ — `parity.mjs` runs in CI as the advisory `rig parity`
    workflow, 2026-10-16 (Recent changes). `fuzz.mjs` (~30 s, pure Node) could join it;
    `render.mjs` / `render-webgl.mjs` need Chromium and stay manual.
16. **Before a bone channel's first key, the preview shows that key; the game shows the setup
    pose.** `sampleChannel` returns `keys[0]` for any `t` at or before it, while engine-rig holds the
    setup value until the first key. 340 channels of the anticipation rig differ there (e.g.
    `anticipation1_intro` / `radial13` scale.x at 0: 0.08 in the Rigger, 1 in the game). Constraint
    tracks already skip until their first key (2026-10-20); bone channels could do the same.
    `tools/rigger-spike/keydefaults.mjs` compares bones only from their first key on for this
    reason (`before: false`); drop that with the fix.
17. ~~◆ Key IK keys softness 0, bend +, no compress, no stretch~~ — fixed 2026-11-20 by rig controls
    K0 (Recent changes); kept so the numbers after it stay put.
18. **`.irig` as our own format** — proposed in [irig-format](../design/irig-format.md): a
    versioned `.irig` with our extensions (pivot, FX / Flipbook bindings, localized text) as typed
    fields, 4.2 JSON through an importer. Approved 2026-11-03 (import only); Phases 0–4a built (Recent
    changes): new rigs are irig v1, a Rigger or Director save stores a 4.2 rig as v1, and a runtime
    rollback below the Phase 3 release is refused. Phase 5 ran 2026-11-09: every project rig on R2 is
    irig v1 (246, each backed up). Left: the `.json` rename on export; Phase 6 (retire the 4.2
    assumptions); 4b (panels onto `IrigDoc`, which closes item 16) is incremental.

19. **Rig templates** — [rig-templates](../design/rig-templates.md): fixed skeletons with a parts
    contract so new art attaches itself and clips play on every character of a template. T1–T3
    are built (2026-11-17): the **Bust with face** template in ＋ New rig, the **Controls** section
    (was Face) that keys it, and its seven starter animations. T4 is built too: **🎤 Lip-sync** keys
    the mouth from a voice line, with atlas-tool running Rhubarb Lip Sync. T7's template half is
    built: the **Full body** template, 15 body controls and five starter clips (`idle`, `celebrate`,
    `win_small`, `win_big`, `walk`). ⏳ None tried in the authed Rigger against real art; T4 also
    owes its first atlas-tool deploy with the Rhubarb layer and one real line keyed live. T5 + T7b
    are built: **🎥 Motion** keys the face or the body from a Flipbook clip or a video, tracked by
    MediaPipe in the browser. ⏳ Owed: an import in the authed Rigger on a real template rig, and a
    real cartoon flipbook with drawn blinks and talking (only stills and painted stand-ins tried).
    T6 (two Qwen blueprints + the part cutter `rig_parts.py`) had its first real run on
    2026-12-01: all 21 parts of a Qwen pirate cut and attach (Recent changes). ⏳ Owed: stronger
    brow expressions (the reworded prompts keep the edit local, but raised and angry brows read
    weakly). The edit model is on the network volume since 2026-12-02 (grown to 450 GB, #2037).
    T8 is built (2026-11-18): **📐 Save as template** turns any rig into a shared, versioned template
    with no code change ([§7](../design/rig-templates.md)). ⏳ Owed: a save in the authed Rigger
    against real R2, then a ＋ New rig from it on new art.
    The built-ins are now **Bust with face 4, Full body 3 and Half body 3** (2.5D P4, 2026-11-20):
    each carries a 3D setup (side turnaround, parts at depth, draw-order layers), `motion.bones3d`
    and the rig-controls control bones, so 🎥 Motion keys them in 3D by default. ⏳ Still owed:
    the same authed-page check of these versions on real art.
    Since 2026-11-27 the built-ins are **presets of shared pieces** (`rigTemplateBody.ts`,
    byte-identical under `rig-template-presets.mjs`), with a **two-bone neck** (`neck_upper`, a
    `link` older rigs fold away until 🔄 Update rig puts it in) and switchable **modules**
    ([rig-modules](../design/rig-modules.md): Hands — with fingers / simple / none) chosen in ＋ New
    rig and changed in place (`changeModules`: 🧩, 🗺 Edit mapping, ✂ Edit cut). A fourth built-in,
    **Full body with face** (`full-body-face`, 2026-12-01), is Half body on Full body's legs, for a
    whole character that talks. Next on the module mechanism: legs / neck / mouth as modules
    (rig-modules §3), Full body with fingers.
20. **A malformed draw-order key still hangs the game** — the Rigger's rebuild is bounded
    (2026-11-20, Recent changes), but `engine-rig` keeps the unbounded loop
    (`skeletonJson.ts:844`, `skeletonBinary.ts:992`) and `irigDocProblem` accepts a key naming a
    slot twice or an offset off the list or onto a taken place. Since the Rigger keeps the first
    offset and the runtime the last, such a key can look right in the editor and break the game.
    Next: make the save check refuse such keys (cheap, no game change), then harden the readers
    behind the rig parity gates.

21. **2.5D rigs** — [rig-2p5d](../design/rig-2p5d.md): 3D bone orientation and depth in the
    Rigger, baked to ordinary 4.2 timelines (no runtime change). Designed and proven 2026-11-20;
    **P1 built** the same day: the bake is `src/lib/rig2p5d.ts` (`bake2p5d`, `rig2p5dProblems`,
    `pose3d`, `orientOf` / `anglesOf`), bundled as `static/rigger/vendor/rigger-2p5d.js` (not
    loaded by `view.html` yet), gated by `tools/rigger-spike/rig-2p5d.mjs` (114 checks) on the
    module. The owner's four decisions (design §11: per-rig tolerance, side or full turnaround fixed
    before building, 2D crossfades with baked transitions opt-in, quaternion keys) are in P1 where
    they touch the bake and in the §10 plan for the rest. **P6 built** too: the reduction fits 4.2
    bezier runs and gives each timeline its own keys (gate: 127 checks). **P2 built** the same day:
    the `rig3d.json` sidecar (`src/lib/rig3d.ts`) is saved with the irig by every save
    (`src/lib/server/rigger3d.ts`, design §3.1), which bakes stale 3D clips into it and refuses a 2D
    edit of a baked part unless told to re-bake or detach; gated by `check:rig3d` and
    `check:rigger-writes`. **P4 built** the same day: 🎥 Motion keys each bone's 3D turn into a
    2.5D rig's clip and bakes it (design §8; the built-ins are now Bust with face 4, Full body 3,
    Half body 3, carrying the rig-controls control bones). **P7 built** (opt-in baked transitions,
    **⇄ Bake transition**). **P3a built**: 🧊 Make 3D / 3D from this clip / Detach, tilt-twist-depth
    fields, the keys as authored, a re-bake after each edit behind the loading overlay. The 3D
    bake also reads the flat bones' 2D keys, and 🎥 Motion in 3D draws and turns the hands as the
    game plays them. Open: **P3b** (the stage: turned and side views, the 3D gizmo — in review as
    #1839; the 3D turn curves in the graph; the transitions panel), P5 (drawings by angle); a 3D
    clip from real footage is 7–14× its 2D import's size (the bake keys the tracker's jitter at
    0.45 rig units); the bake of a 30 s clip takes ~8 s on the page's main thread (a Worker would
    free it); template proportions differ from the performer's (arm ≈ 0.75×; an IK retarget on the
    tracked wrists is proposed, after K4 / T12b).
    **Captures** (2026-11-26–27): the clipping the owner saw was the bake's draw order — fixed with
    the body's depth (`thick`), a capture-scaled hysteresis, 🔒 locks and **↕ as keyed** (#1948);
    the import's Head × now scales a 3D head turn (#1954); 📍 Follow positions bends the two-bone
    neck instead of sliding it (#1967). ⏳ Each needs the owner's capture re-imported (a rig keeps
    its old bake until then), then a live check on `test_captureV10` / `NellyAnimTest`.

22. **Rig controls** — [rig-controls](../design/rig-controls.md): finish IK and constraints (solve
    order, keying, presets, FK / IK switch and matching, poles, spline IK, space switching) and add
    the control layer (control shapes, hidden / locked bones, layers, selection sets, mirror, reset,
    a picker) in a `controls.json` sidecar no game reads; templates gain IK at setup mix 0; IK on a
    3D rig is solved in the bake. Designed 2026-11-20, proof `tools/rigger-spike/rig-controls.mjs`
    (45 checks). The owner took every recommendation the same day (design §10). **Built
    2026-11-20** (Recent changes): K0 (the order-clash bug, 🩹 Repair, keying what the panel
    shows), C1 (the `controls.json` sidecar, one save model for every authoring sidecar), K1
    (constraints you can see: stage links, the numbered solve order with drag, the §4.4 presets),
    C2 (control shapes picked on the stage, locks and limits, hidden bones, layers, sets, the
    animator view, ⟲ reset to rest) and the templates' control bones (in 2.5D P4's versions).
    Open: **K2** (FK / IK switch and matching, poles, spaces, constraint mix curves in the graph
    editor — in progress), C3 (picker, mirror, limbs), T12a (📐 Save as template carrying the
    sidecar), a dopesheet mark on a key outside a limit. ⏳ K1 and C2 are not live-verified on a
    real rig in the authed page.
23. **Frame to rig** — [frame-to-rig](../design/frame-to-rig.md): a Flipbook frame cut into a
    template's named parts and props, filled, packed and rigged on a skeleton fitted to it.
    Designed with a proof on NellyAnimTest frame 0 (2026-11-21, `tools/frame-to-rig/`, not gates).
    **Built** (as-built notes per phase in the design's §12): F1 (the scored frame strip, the
    atlas-tool cut job on SAM 2.1, the cut screen with joints, brush and lasso), F2a + F4 (the
    fitted `templateRig`, ramp-weighted bending parts), F2b–F2j (parts, sheet and 🦴 Create rig;
    per-part frames and the prop editor; the head on its neck; every part skinned; each part from
    its best frame; the face on the drawn head; ✂ Edit cut and 🔄 Update rig after the rig is made),
    modules (a part left out is drawn into the one above), **opaque backgrounds** taken off in the
    cut (CPU key + SAM by default, BiRefNet on the GPU on request) with the **🧽 Background**
    precision controls and a brushable mask, **F2k** (a whole, squatting body on Full body with
    face), **F3** (🎨 the per-part Qwen-Image-Edit-2509 redraw, Standard or High detail, on RunPod
    serverless unless Runs on picks an R&D pod, My computer or OpenAI's GPT Image) and **🧵
    Patch fill** — each part picks CPU (Telea, the default) | Patch | GPU — and the round spinner on
    every wait. Next: F5 (T6's face edits on the cut head, hand poses, turn drawings).
    ⏳ Owed: the owner's NellyRigtest clip on the authed page against R2 and the live atlas-tool
    (cut, 🦴 Create rig, 🎨 / 🧵), with real SAM on a real squat; 🔄 Update rig on frame 80's rig
    once the 2026-12-11 head-at-rest change is deployed (its setup pose, Cheek and Squint, the
    glasses seen through); 🎨 on the owner's frame through the
    live atlas-tool for the other parts (the head ran there on RunPod serverless with the remove
    graph, 2026-12-04, `fill-5f6883344faf`: done, no magenta left — how it reads is the owner's to
    judge, it waits unpicked under 🎨); 🔄 Update rig on frame 80 and its head redrawn again
    once the 2026-12-04 page-and-fringe change is deployed; frame 80's torso and arms redrawn (↻)
    once the 2026-12-07 joints-and-retry change is deployed, the torso's passes' `kept` / `ended` /
    `armed` read off its fill.json (with the SAM check it is expected to fail on its CPU fill);
    🎨 **Runs on: OpenAI** on the live atlas-tool once `OPENAI_IMAGE_API_KEY` is set there (frame
    80's torso and head first; OpenAI runs no SAM, so its torso pass is judged by `kept` / `ended`);
    the opaque-background matte prompting SAM with the legs too (it reads the upper body only);
    📎 character sheets on the authed page against R2 and the live atlas-tool (the owner's sheet
    added, tracked, cut with 🧽 Background, frame 80's torso taken from it, 🔄 Update rig, the rig
    posed at frame 80: a front view lent to a ¾ crouch may look turned against the head and arms).
    Known limits: white clothes on white can keep a pocket of background, dark-on-dark a gap or
    strip (− clicks or a higher threshold); a squat's straightened setup folds 68 triangles at the
    knees; a redraw can carry a faint magenta cast where a thin made area meets the silhouette (the
    neck's cap: +8 on (R+B)/2 − G); every part still starts on its CPU fill until picked; where
    glasses reach past the face nothing is made behind them (hidden, they leave a gap there); a
    hidden area the model paints as background at the outline keeps its CPU fill; on Qwen, the
    torso's remove pass where an arm crosses it draws the arm back (as shown, or a new sleeve; SAM
    now catches both and the torso keeps its CPU fill) or the background in its place: 0 of 6 real
    passes on frames 80 and 77 gave a clean chest, nor did ~75 passes of other graphs (inpainting
    included), so Qwen is no fix there (Patch fill has no arm but clones the chain and print into
    the gap; no frame of NellyRigtest shows the torso uncovered, so it now comes from a 📎 character
    sheet, owed below). **Runs on: OpenAI** takes it off (15 of 15 on frame 80), but draws a print
    the arm hid anew, so its letters can change where they meet the frame's; the rig posed as a
    crouch draws the torso over the knee (the template draws
    legs behind it: put the leg's slots in front of the torso to show it).

24. **🗺 From my sheet** — [frame-to-rig §13](../design/frame-to-rig.md): an artist's own sheet
    of regions mapped onto a template's parts, with the same fit and skin as a frame. **Built**
    (2026-11-24 → 11-27; as built in §13.1–13.1i): parts arranged on a canvas, 🗺 Edit mapping and
    🔄 Update rig, ⇄ Swap sides, a fresh first guess per new rig; the author's **Layers** (draw
    order, kept through 🔄 Update rig); the owner's own region names read (under-lids, eyes, hood,
    past the Photoshop prefix); a **jointed mouth** (lips, teeth, tongue) and **＋🦴 Custom part**;
    **↻ Head turn** (the drawn head turns round with a 3D capture); **one slot per region**, named
    after it; **only the bones the mapping needs** (🦴 Bones keeps more). 🔄 Update rig migrates
    rigs made before each step (renames, left-out bones, the neck link, the head turn). ⏳ Owed:
    the owner's live verify on the Nelly sheet rig — 🗺 Edit mapping → 🔄 Update rig on
    `rocketreskintest1`, then scrub `S_NellyAnimTest` / `NellyAnimTest` (Layers with the Wacom, the
    lips and teeth, the roll and turn) — since every step was verified on a fixture named as the
    owner's layers only (production reads are denied in auto mode); the owner confirms the hood and
    the ~13 names not readable here. Not wired yet: ↻ Head turn on frame-made and template rigs;
    ears drawn apart have no bone. Other known limits: design §13.4.

## Blocked (owner / external)

- **Whole-tool live-verify** is owner-driven — the browser has surfaced bugs the headless spikes missed before. Since Phase 6 also owed: a live look at the Rigger, `/rig-viewer`, the editor, `/fx` and a published game on `engine-rig` (the parity gates compare pixels in headless Chromium, not on the live pages). First in line: the Nelly sheet rig (open item 24) and the NellyRigtest frame rig (open item 23).
- **Legal confirmation of the license-free position** — `engine-rig` is a clean-room implementation of the documented 4.2 format and runtime behaviour, with the reference runtime used only as a test oracle fetched at test time. Counsel should confirm before relying on it commercially. Specifically owed: a real save / conflict / restore against R2; baked rig text on screen in a game; rig FX slot depth in a published game.
- **No lossless round-trip to the desktop editor's project file** — the external editor's limitation (it can only _import_ our JSON).

## Recent changes

- 2026-12-11 — **The head drawn as it is at rest, every face bone skinned, glasses seen through
  (launcher, atlas-tool).** The owner, on NellyRigtest frame 80 after 🎨 redrew the head: "once I
  apply the rig it get all distorted … the cheek they are not skinned to anything … the sunglasses
  get the eyes rendered! so I end up with 2 different eyes on the face!" Design: frame-to-rig §12 F2n.
  - **Measured on the owner's `rig_Nelly_Testv2`** (read through the launcher; its meshes rebuilt
    locally from the local copy of frame 80's cut, vertex for vertex the same). At the setup pose the
    head's drawn vertices lay 5.6 px off its picture on average and 59 px at worst (colour 9.8/255
    off). The UVs, the page fitting and the bind are right: the rig's own `frame` pose draws the head
    0.00 px off.
  - **Cause 1, the neck's seam through the face** (`skinBends`). The head was skinned to the neck
    across a line through the head's turning point (the jaw's middle), along the neck and head's
    bisector, and the neck claimed first. With the neck leaning 57° off the head, the neck took
    the lower-left cheek, the jaw and half the mouth, so any pose that turns the head on its neck
    (the setup among them) pulled the mouth low and bent the jaw. Fixed: the seam lies across the
    head's own axis, whole on the head down to the drawn chin (`frameFace`'s `chin`), and the face's
    regions claim first on both sides of it.
  - **Cause 2, 🔄 Update rig left the drawn bones where an older cut put them** (`frameRigUpdate`).
    The owner's rig kept its old skeleton while the new art was bound where the new cut draws it:
    face bones up to 0.8 units off, the cheeks (placed now) 18, the glasses' pivot 15 units low.
    Fixed: the bones the cut places on its drawing (`face`, its features, each prop's pivot) move to
    where the build places them, under the same parent. Every other bone, and the author's own,
    stays.
  - **The cheeks and the lower lids carry regions**, so Cheek, Cheeks puff and Squint move the
    drawn face (4.4 / 2.8, 2.1 and 0.4 / 0.3 px on frame 80). The blink keeps the eye's room first.
    The face's room now bounds shear as well as squeeze, so the jaw aside over the lower lip pulled
    down no longer folds the skin. A skin list holds up to 32 entries (was 16).
  - **A prop seen through** (atlas-tool `see_through`). Its lens (what the cut found of it, less
    the bridge, the arms and a 1 px rim) is rebuilt as its tint at an opacity, so the redrawn eyes
    show through. The opacity found is the least that keeps the frame's tint over the skin round it
    (0.79 on frame 80). The frame stays as drawn: 0 of its pixels change. The prop row's **lens**
    list sets the opacity (see-through, 30–90%, opaque); glasses start see-through.
  - **Proof on frame 80** (local, the owner's rig): after 🔄 Update rig with this code, the head at
    its setup pose lies 0.00 px off its picture (colour 0.0/255), and the glasses sit over the eyes
    with tinted lenses and no eyes of their own. Pictures (a likeness) are outside the repo.
  - **Gates:** `frame-rig.mjs` `head` (at rest) and `face` (every face bone weighted, the new
    controls, no fold), 494/494 checks with mutants; `frame-rig-update.mjs` `placed`;
    `test_rig_frame_parts.py` `lens` (4 mutants; the fixture sheet remade, glasses seen through);
    `frame-rig-browser.mjs` (the lens list; 2 page mutants); `check:rig-from-frame` §6. The
    fixture's `parts/request.json` remade (its fit only).
  - ⏳ Owed: on the authed page after deploy, 🔄 Update rig on frame 80's rig, then its setup pose,
    Cheek, Squint and Blink, and the glasses' lens list. 🎨 does not redraw a prop (CPU lens only).
- 2026-12-11 — **Rig library and Animation library dialogs scroll.** With 19 rigs the 🗂 Rig
  library list ran past the bottom of its dialog and could not be scrolled, so the last rigs were
  unreachable. `#rigLibList` and `#animLibList` now share `#list`'s rule (fill the box, scroll
  inside it) with a thin, visible scrollbar (`static/rigger/view.html`).
- 2026-12-11 — **🎨 never strands a part: one with nothing to redraw is current on its CPU fill,
  and the pelvis goes on under what covers it (atlas-tool, launcher).** The owner, on NellyRigtest
  frame 80 with High detail on OpenAI: "some parts … can't render anymore, I get an error and I
  can't redraw them in any way". Four rows (`foot_l`, `foot_r`, `pelvis`, `hand_l`) read
  "⚠ earlier cut", their GPU option off, and every ↻ (and ↻ 4) answered "couldn't queue the
  redraw: Nothing in this cut hides enough to redraw".
  - **Cause (code):** a part whose canvas changed since its redraw (#2050's print check) is marked
    out of date and offered ↻; but when it hides nothing on the cut as it stands, or less than
    `MIN_MADE` (a seam), 🎨 skips it, and a ↻ naming only such parts made `start` raise. Its stale
    redraw could never be taken and never be replaced. 🎨 on every part was never at risk: skipped
    parts go to `skipped` and the rest are queued.
  - **Measured (borut/getting_hot, frame 80, the cut `f2r-mx7bbivr-3fb0a012` read through the
    launcher's routes and rebuilt locally with main's code):** the pelvis made 0 px before and after
    #2091; its 437 px of December 4 were all rim (#2076 stopped counting rim). Every pelvis is made
    whole as just its visible pixels (`_hull_whole` had no case for it, since legs were cut), so it
    could never hide anything, though the left forearm lies across it below the waist. In that
    project the feet make 5,506 and 10,181 px and `hand_l` 3,072, so they are redrawable there; the
    owner's screen (feet stale, `hand_l` under 200 px) was not reproduced from it.
  - **Fix, the panel:** once the parts are made again, a part with nothing to redraw
    (`f2rFillIdle`: the check's `skipped`) keeps only a redraw that still fits it. Its row reads
    **CPU fill · nothing to redraw**, why in its tooltip, its picture the cut as it stands, with no
    ⚠ and no ↻. ↻ N leaves it out, and the rig's report no longer sends it to ↻. A part the cut no
    longer makes has no row. A queue naming it leaves it out, and one naming nothing else is not
    sent: a note says why, never an error. The check now returns every non-prop part's picture.
  - **Fix, atlas-tool:** a redraw whose parts all hide too little queues and stores nothing and
    answers `fill: null` with `skipped`; the launcher's route passes that on (`fillSkipped`).
  - **Fix, the pelvis:** it is made whole as its hull through the waist and the hips, under what is
    drawn in front of it only (`UNDER_FRONT`, the head's rule without its specks). It never covers a
    part drawn behind it. Frame 80's pelvis now makes 13,910 px under the left forearm, and every
    other part's canvas print is unchanged.
  - **Gates:**
    - `test_rig_frame_fill.py` refused and check: an idle-only queue answers quietly, a mixed one
      redraws only the part that hides enough, and every non-prop part has a picture (3 new
      mutants).
    - `test_rig_frame_parts.py` pelvis: under the right forearm, hand and thigh of the squat
      fixture, never over the left leg (2 mutants).
    - `frame-rig-redraw-browser.mjs` stuck-part case: 7 checks and 7 page mutants.
    - `check:rig-from-frame` §8 `fillSkipped`.
  - ⏳ Owed: on the authed page after deploy, open frame 80's 🎨 and check that no row is stuck;
    then ↻ the pelvis (or 🎨) and 🔄 Update rig.
- 2026-12-10 — **🎨 Runs on: OpenAI — GPT Image takes the arm off the torso where Qwen drew it
  back (atlas-tool, launcher).** The owner asked to try OpenAI's GPT Image on NellyRigtest frame
  80, after days of Qwen copying the arm. Tested on frame 80's torso and head canvases rebuilt
  locally with main's code (the torso's print `bb2aabd909b92143`, the one the Qwen A/B used),
  through OpenAI's image edit endpoint with the made pixels as the mask, only the made pixels pasted
  back as `after_of` does (`tools/frame-to-rig/gpt_redraw.py`):
  - **Torso:** 15 of 15 passes (`gpt-image-2.6-sunburst`, three wordings, medium and high) took
    the arm, the hand and the knee off and drew the hoodie behind them (front, folds, pocket,
    drawstrings, the white shirt and the chain kept), judged by eye on every picture: `kept_of`
    0.06–0.22, `ended_of` 0–3 % (one 13 %). Qwen-Image-Edit-2509 gave a clean chest on 1 seed of 6
    with its best wording, and Qwen-Image with the inpaint ControlNet took the arm off on 6 of 6 but
    drew drapes or satin, never the hoodie.
  - **Head:** 4 of 4 took the glasses and the hand off, eyes open, the skin and light matched, as
    clean as Qwen's best (#2076) and less smoothed.
  - **Flaws:** told nothing of light, it lit what it drew flat (the frame's warm rim light lost);
    `OPENAI_ASK` (match the light, rim light and shading round it) keeps it. It draws a print the
    arm hid anew ("LEGEND" for the frame's half-hidden word), so letters change where they meet
    the frame's. Small seams can show at an edge where a hand was.
  - **Cost and time:** $0.05 a pass at medium, $0.06 at high (1024², token-billed), 18–29 s at
    medium, 40–43 s at high, no queue or cold start. High looked no better: medium is the setting.
    18 passes in all, about $0.94 at list price.
  - **Wired:** `runOn: "openai"` (`rig_frame_fill.OpenAI`): the same pass the graph states — its
    picture, its mask and its words, `OPENAI_ASK` added — sent to OpenAI's image edit endpoint, the
    picture fitted on white into the GPT size nearest its shape (a limb's 224×1024 is past the 3:1 a
    free size may be), the mask transparent where the pass's mask is above 0, the answer cut back
    to the pass's size and taken like any pass (`after_of`, the remove pass's `kept` / `ended`
    retries). The key is atlas-tool's `OPENAI_IMAGE_API_KEY`, never in fill.json or an error; a
    job asks for OpenAI's model with it before any picture is sent, a 429 or 5xx is asked again
    (3 tries), a refusal fails its part in OpenAI's words, a pass a restart lost is sent again
    once. OpenAI runs no SAM, so its torso pass is judged by `kept` / `ended` alone (2026-12-07's
    arm check needs a ComfyUI): it answers `Missing` for SAM's files at once, and the torso runs
    unchecked. The 🎨 panel's Runs on gains **OpenAI**; with no key it is refused before anything
    is made. Through the product's own code on frame 80: torso, head and `upper_arm_r` (a hole pass)
    each clean in one pass.
  - ⏳ Owed: an admin sets `OPENAI_IMAGE_API_KEY` on Railway atlas-tool (a project key with image
    access); then 🎨 on OpenAI on frame 80 through the live atlas-tool.
- 2026-12-08 — **An effect bound to a keyframe can stop with its animation.** New **Stop with the
  animation** tick on an event's FX binding (`fx.stopWithAnimation`). The game stops the effect's
  emission when the rig's own track starts another clip (`<RiggedEffect>`'s `start` listener,
  rule `endsWithAnimation` in `pixi-svelte/riggedBeat.ts`); particles in flight still finish. Before,
  a looping emitter keyed on a state clip (Getting Hot's turbo button: Lightning on `R_Turbo` ON)
  kept emitting after the button went back to Idle. Read through `readRigFxOverrides`, so it bakes
  like `continuous`; irig schema revision 3 → 4. Flipbook bindings don't have the tick yet.
  Checked against the real `R_Turbo` rig in the engine-rig runtime (ON's beat arms it, the next
  clip's start ends it); not played in a browser.
- 2026-12-08 — **📎 Character sheets: a picture of the character any cut may take a part from
  (launcher).** No frame of NellyRigtest shows the torso uncovered, and no GPU graph gives a clean
  one where an arm crosses it. The owner wants to upload a sheet themselves and use it for every
  cut.
  - **The page:** 📎 at the end of the frame strip adds a picture from the author's computer. It is
    turned upright, made at most 2048 px a side and sent as a PNG, by a presigned PUT, to
    `<project>/rig-character-sheets/<name>.png`. Every clip's dialog lists the project's sheets after
    the clip's frames, as frames N + k, so the strip, the part chips, the colours and ◧ Assembled
    work unchanged. A sheet opens like a frame: tracked once (one picture through the tracker), its
    joints dragged, ✂ cut with 🧽 Background, touched up and 💾 kept. Then a clip cut's part chip,
    then the sheet, takes the part from it. A sheet lends and never takes, so 🦴 Create rig and 🎨
    are off while one is open. 🗑 removes the picture and keeps its cuts.
  - **The cut:** `POST /api/rigger/from-frame` takes `characterSheet` in place of `clipId` and
    `frame`. It resolves the whole picture as the frame (`resolveCharacterSheet`) and always cuts into
    the sheet's one folder per template (`characterSheetJob`). That folder lists the sheet's cut with
    no scan, and a re-cut reaches every rig that takes a part from it. The cut names
    `character-sheet:<name>` as its clip. atlas-tool is unchanged.
  - **The rules:** `partSourceProblem` lets a cut take a part from a frame of its own clip or from
    any character sheet, never another clip's frame, and a sheet's cut takes none. `planCutParts`
    refuses to make a rig from a sheet's cut, and a part from a sheet has no frame (`frames[part]`
    null).
  - **`/api/rigger/from-frame/character-sheets`:**
    - GET lists the sheets, each with its version (the picture's ETag) and its kept cut for the
      template. A cut records the picture it was cut from (`picture.json`), so a cut of a picture
      replaced since is `stale`, and neither opens nor lends;
    - POST presigns an upload, and refuses a name in the project already unless the page asked
      (`replace`);
    - DELETE removes a picture.
  - **No blind overwrite of a sheet.**
    - A sheet's cut says which cut of the sheet the page holds (`expect`, its ETag or null) and which
      picture it tracked (`picture`). The launcher refuses either changed since with a 409, and the
      page reads the sheets again and opens the sheet as it is now.
    - The picture is read bounded (64 MB) and on its ETag.
    - Still open: two cuts of one sheet started within one cut's few seconds, and a rig made from
      the sheet's folder while it is being cut again, which may read it half old, half new.
  - **Also:**
    - a clip's cut of a frame the clip no longer has (trimmed since) is no frame of it;
    - a sheet's cuts no longer take a place among the 40 newest a clip's list reads;
    - a sheet cut's unkept touch-ups are offered once the sheets are read;
    - a new rig on another template reads the sheets' cuts again.
  - **Gates:**
    - `check:rig-from-frame` §10: 16 checks and 5 page mutants;
    - a new browser gate, `frame-rig-sheet-browser.mjs`, on the shipped page. It covers adding a
      sheet, cutting it, a part taken from it and kept, the page opened again, a cut made elsewhere,
      a name taken, a template switch, and a sheet's unkept touch-ups. It has 16 checks and 13
      mutants, and `frame-rig-fake.mjs` now serves sheets;
    - the other frame-to-rig browser gates pass. The sheet's strip tile is worded apart from a
      frame's, because their mutants replace the first match.
  - **Owed:** the owner's sheet on the authed page (open item 23).

- 2026-12-07 — **🎨 checks the torso's redraw for an arm or a sleeve with SAM 3.1, and makes it
  again when it finds one (atlas-tool).** `kept_of` sees what covers the torso drawn back as it was
  shown, not one drawn afresh: on frame 80 it took a pass that kept the forearm folded across the
  belly (0.15) and one that drew a new sleeve (0.20).
  - **How:** the torso's pass now checks its own picture in the same graph. SAM 3.1 (ComfyUI core's
    `SAM3_Detect`, `sam3.1_multiplex_fp16` already on the network volume; Meta's SAM License,
    commercial use allowed) is asked for "arm" and "sleeve", and what it finds comes back as the
    saved picture's alpha (`JoinImageWithAlpha`). So neither transport changes.
  - **The measure:** `armed_of` is the share of the made pixels that the pass both painted and SAM
    found. What it left as the CPU fill does not count, because SAM reads that gold smear as an arm.
    Past `ARM_MAX` (0.05) the pass drew the arm back: it is made again like one `kept_of` catches
    (up to 3), and a torso every pass of which drew one fails on its CPU fill. `armed` goes in
    fill.json beside `kept` and `ended`. High detail stitches each crop's find as it stitches the
    crops. A target without SAM runs the pass unchecked. Only the torso is checked; the head keeps
    `kept_of` alone. REDRAW_VERSION 5.
  - **Calibrated** on 15 passes judged by eye (frame 80, an R&D pod):
    - an arm kept, copied or drawn new read 0.21–0.64;
    - every clean front, the smear and the CPU fill read 0.000;
    - `kept_of` had passed two of them.
    - The branch's own graph on the pod read 0.641 for the arm copied and 0.000 for a clean front, at
      62 s a pass (no slower).
  - **Expect frame 80's torso to fail on its CPU fill now:** 0 of the 6 seeds of today's graph
    there were clean by this check.
  - **Tried, not shipped** (branch `claude/f2r-torso-ab`, ~75 passes):
    - every Qwen graph that sees the garment round the arm-shaped hole fills it with an arm. That
      held for the edit model shown the arm, for the edit model with DiffSynth's inpaint ControlNet
      shown only the hole, and for plain Qwen-Image told "black hoodie";
    - plain Qwen-Image with generic words leaves the arm out but paints a different garment (satin
      drapes).
  - **Next for a torso crossed by an arm:** lend it from a frame of the clip where it shows.

- 2026-12-07 — **A part keeps no other part it is not joined to, and 🎨 stops taking a torso that
  kept the arm (atlas-tool).** The owner, on NellyRigtest frame 80 (a crouch): the torso's redraw
  "is still drawing the hand and the arm, but also a part of the leg". Measured on a copy of their
  cut rebuilt with the launcher's own planner (every canvas print matching the live one but
  hand_l's):
  - **The leg.** The template draws the legs behind the torso, so where the torso's outline runs
    behind the knee drawn up in front of its belly, the frame's pixels were kept as the torso's own
    (§4.4's overlap): 10070 px of the left shin, 4171 of its thigh. Overlap is now kept only over a
    part the part is joined to (`joins`, `JOINTS`: a round end over the joint it bends at). Over a
    part drawn behind that it is not joined to, the torso goes on, made (`GOES_ON`: the knee is
    removed and the torso continued under it), and any other part ends where it begins (frame 80:
    the left arm over 1284 px of the left leg, the right upper arm over 5214 px of the lent right
    knee; the squatting fixture's neck over 760 px of a hand). A part a template brings of its own
    joins every part, as before. Frame 80's torso makes 84773 px, not 66704; the fixture's sheet
    changed by 1 px. **Not a stale cut** (the owner's guess: "my cut excludes it"): the torso
    canvas of their redraw `fill-696baa89bd9a` is pixel for pixel the one their kept cut makes now
    (0 px differ; their touch-ups moved 75046 label px, and a canvas made before them is another
    size), and the cut's torso label is 47389 px; the leg was the 16248 px the parts step kept on
    top of it.
  - **The arm and the hand: not fixed on the GPU.** No real serverless remove pass on the torso
    has given a clean chest. Of four on main's canvas (frames 80 and 77: the owner's three and one
    run here, seed 1001), three drew the arm back as they were shown it (`kept_of` 0.51–0.79) and
    one drew a new sleeve in its place (0.28), a quarter of the area white. Shown the branch's
    canvas on frame 80 (made on the live code with the legs ordered in front: the same canvas
    print), one took the arm, hand and knee off and painted 86 % of the area as background
    (`leaked`, so the CPU fill); the other (seed 2002) drew a new sleeve (0.20), 42 % left as the
    CPU fill at the knee. What changed: a remove pass whose picture keeps what it was shown
    (`kept_of` > 0.4) or leaves over 40 % of what it makes as the canvas (`ended_of`) is made again
    from another seed, up to 3 passes, and the one that removed it leaving the least is taken (what
    it left is the CPU fill); a part each of whose passes drew it back fails on its CPU fill, naming
    it, rather than handing the author the arm (`<part>.seen.png` holds what each pass is checked
    against; `kept`, `ended` and `best` go in fill.json). The torso is told by name what covers it,
    a leg too, as the head was. A new sleeve drawn where the arm was reads as removed.
  - `REDRAW_VERSION` 4. On frame 80 the torso's canvas changes, and so do the limbs that ended at
    a leg or a knee (upper_arm_l, lower_arm_l, upper_arm_r, lower_arm_r, hand_l, hand_r): their
    redraws need ↻.
- 2026-12-04 — **🔄 Update rig packs a frame its parts once overflowed, and 🎨's head redraw keeps a
  clean edge (atlas-tool).** The owner, after 🎨 with High detail on every part of NellyRigtest
  frame 80: 🔄 Update rig said "The parts do not fit one 2048-px page"; the GPU head had white blobs
  and slivers past the face and dark specks off its side. Measured on their cut and redraw
  `fill-dbd17cbaeb00`, read through the launcher's routes:
  - **The page.** Not the redraws: a redraw is taken only onto a canvas its own size, so High
    detail never changes what is packed. Frame 80's 18 canvases (each centred on its bone, so a
    limb's is twice its length: shin_r 232×810, lower_arm_l 598×618) cover half a 2048 page, but
    placed largest-area first they took 2026×2114. `pack_sheet` now tries five orders (area,
    height, longest side, width, perimeter) and keeps the smallest page: tallest first gives
    2038×1242 on those sizes, and the fixture's sheet went 1142×1134 → 1156×754. Past 2048² the page
    may grow to 4096 a side (every iPhone's texture limit, the launcher's KTX2 cap); past that the
    error names the four largest parts and says what sizes them (the shoulders: drag the shoulder
    joints out and re-cut, or cut a frame facing the camera).
  - **The fringe** — 1954 px of the GPU head at 240+ on every channel against 21 (an earring) in
    its CPU canvas, from four causes:
    1. A prop's host was made whole under all of the prop: the head under the sunglasses' lens tip
       past the cheek and the arm past the hair. Told to remove the glasses on white, the model
       painted the white there. Now only within the host's hull (`hull_of`): 198 px of frame 80's
       lens tip fall outside it, and on the fixture an earring hanging off the ear (118 px) and a
       bracelet's edge (14 px) were made as head and forearm.
    2. Nine specks of 1–6 px labelled head lay in the hood, up to 15 px past the cheek: the dark
       specks, and they stretched the head's hull over the lens tip (85 px of it left outside). A
       `NO_OVERLAP` part's specks of up to `SPECK_PX` (24) go to the label round them
       (`despeckled`), and the head is made one piece with what shows of it (`joined`: four
       detached made bits of 6–22 px went).
    3. The warp's blur of a part's own soft outline (under half its own, nothing covering it) was
       made: 495 px round the head, so its remove pass redrew and blended a 12 px band all round the
       outline against white (the white jaw edge). They are its `rim` now, which 🎨 leaves as it is
       (the canvases stay as they were, so no redraw stops fitting over this one). A part hiding
       nothing is not redrawn any more (the fixture's hand_l: 716 px, all rim).
    4. What is left of the white the model paints in from the outline (`leaked`: 240+, joined to
       the outside through such white) keeps the canvas's pixels, the CPU fill or the frame's own.
  Re-composited on the owner's real head redraw (picture in the session notes, a real likeness so
  not in the repo): 1954 → 7 near-white px (the earring), no specks. `REDRAW_VERSION` 3: every
  earlier redraw shows as an older redraw (still pickable). On frame 80 the head's canvas changed
  (lens tip and specks off) and hand_r's and the neck's took the specks beside them, so those three
  redraws no longer fit: ↻ them. Gates `test_rig_frame_parts.py`
  (overhang, specks, rim: 6 new mutants; the host-whole and hood guards now read "within its
  outline") and `test_rig_frame_fill.py` (leak, rim: 3 new mutants; High detail's stitch guard
  needs three passes to see a wrong-pass stitch and now requires them). ⏳ Owed: 🔄 Update rig and
  a 🎨 head on frame 80 on the deployed atlas-tool (no GPU pass ran this code: prod runs main).

- 2026-12-04 — **🎨 runs on RunPod serverless by default, with an R&D pod as an option (Rigger +
  atlas-tool).** The owner, blocked again by pods that would not start, read "unknown" or had no
  ComfyUI: "this is becoming impossible for me to work with". 🎨 never needed a pod: it went where
  the project's ⚙ Run generation on (the Atlas Maker's setting) said, and every GPU redraw on the
  owner's cut has run on serverless (7 on 2026-12-02, all done); the pod passes were sessions' A/B
  runs by hand, and the product had no way to send 🎨 to a pod at all. Now 🎨 has its own **Runs on:
  Serverless | R&D pod | My computer** beside Standard | High detail (remembered per browser),
  sent as `runOn` and checked by the launcher (`fillRunOn`) and atlas-tool
  (`rig_frame_fill.RUN_ON`); **Serverless** when it names none, whatever ⚙ Run generation on says.
  **R&D pod** picks the first pod RunPod reports running whose ComfyUI answers on a GPU
  (`/system_stats`: a CUDA device), records it by id, sends it no Cloudflare Access token, and is
  refused with nothing made when none is running; a pod stopped before its job runs fails the
  parts, which keep their CPU fill. Measured on the owner's own redraws (one part a pass,
  2026-12-02 and 2026-12-04): a worker already up bills **36.5 s** a pass (1.9 s queue + 34.7 s);
  one that has to load the edit model bills **142–195 s** (16–55 s queue + 121–173 s execution,
  the 20 GB model loaded from the network volume), 40–206 s wall a part. Cost = billed seconds ×
  the endpoint's per-second GPU price (`RUNPOD_ENDPOINT_GPU`; at `pricing.json`'s placeholder L40S
  $0.00053/s: about $0.02 a warm pass, $0.08–0.10 a cold one, ~$0.4 for 16 passes on one worker
  with one cold start). Nothing bills between redraws, while an R&D pod bills $0.57/h (RTX PRO
  4000) to $8.99/h (B200) for as long as it is up, and idle auto-stop was off on 2026-12-04. A
  pass's pictures travel base64 under RunPod's 10 MB `/run` cap (the biggest real pass picture is
  0.69 MB, about a 2 MB body; now guarded). Proven live before the change (it routes nothing new
  for this project): one real serverless redraw of the owner's head on today's graph,
  `fill-5f6883344faf` — 167.3 s billed (23.1 s queue + 144.1 s, a cold worker), 175.6 s wall, done
  on the first attempt, 52 % of the head's pixels redrawn (mean 62 levels) with no magenta left
  and the outline kept. Gates: `test_rig_frame_fill.py` (the R&D pod guard, the route's default,
  the /run cap; 4 new mutants), `check:rig-from-frame` 8b, `frame-rig-redraw-browser.mjs` (🎨 sends
  `serverless`; a Runs on pick goes with ↻ and is remembered; 2 page mutants, and the one gone
  vacuous since #2028 — a failed part's GPU offered — re-anchored, 14/14). The cut's GPU
  background (BiRefNet) still follows ⚙ Run generation on, now through
  `rig_frame_fill.from_project` (`target_of` no longer reads the Atlas Maker's `pod`; a new matte
  check calls it with no transport injected, which is how its tests had hidden that). ⏳ Owed: 🎨
  with Runs on = R&D pod against a real pod (none was running; no pod is started by a session).

- 2026-12-03 — **The "unsaved changes" prompt is the page's own, says which rig it means, and
  offers 💾 first; only a real difference from the last save is unsaved (Rigger).** The owner
  clicked 🦴 Create rig in 🎞 Frame to rig and got a browser `confirm()` naming
  `rig_Nelly_Testv2`, the rig open behind the dialog. They read it as about the cut, which has no
  💾 there. Now `confirmLeaveRig` is an in-page dialog (💾 Save, then create / Don't save /
  Cancel) for every open, create, import and tweak. From 🎞 or 🗺 it says the rig is the one
  behind the dialog and that the dialog's cut or mapping is not affected. A 💾 that fails says
  why in the dialog and replaces nothing, and its Escape no longer also closes the dialog under it.
  `dirty` was also set where nothing was left to save: an undo back to the saved rig, an edit
  typed back, a 3D clip re-baked on view (`adoptBake3d`), the Bounds placeholder shown on a rig
  with no art. And a save cleared it over edits made while it was on its way, or over a 🗺
  mapping it could not store. The history now keeps the stored state (`rigHist.saved`: set on
  open, by each save from what it sent and the mapping as stored, and carried by derived changes
  through `historyDerived`), and `dirty` is "the open step differs from it". What the owner's rig
  held is unknown (prod R2 not read). Gates: `rig-switch.mjs` (60 checks, 10 mutants),
  `rig-undo.mjs` updated (92 checks, 13 mutants); the spikes that open rigs over edits answer the
  dialog through `tools/rigger-spike/leave-rig.mjs`.

- 2026-12-03 — **🎨 The head's redraw keeps the kept cut's outline, removes the hand and glasses
  instead of redrawing them, and leaves no seam (atlas-tool).** The owner, after #2049/#2050, on
  their NellyRigtest head: "not usable at all": a different outline from the kept cut (the jaw,
  a wedge where the hand was), a finger back on the cheek, hard seams and the glasses outline
  traced. Measured on their frame 10 cut (offline, the cut as of 2026-12-02):
  - **Not a stale cut.** 🎨 keeps unkept touch-ups first (`f2rFillStart` → `f2rSave`), the launcher
    refuses an ETag that isn't the kept `cut.json` (`planCutParts`), and atlas-tool reads
    `labels.png` from R2 on every request (no cache). The outline came from the head made whole
    as the convex hull of what shows and the face mesh: under a hand at the cheek it ran straight
    from the cheek past the knuckles to the chin (the wedge), and where the mesh is wider than a
    face turned into the hood it kept the hood's black as the head's own (1488 px on frame 10,
    the dark wedge in every head redraw since #2041); a strip the owner painted off the face onto the
    torso came back too (kept as the head's own, or made again as `not_own`'s touch-up pixels). Now
    the hull stops at the face mesh below its cheeks (`below_cheeks`), and the head is made whole
    only under what is drawn in front of it (`NO_OVERLAP`): its outline is the kept cut's, touch-ups
    and all, but where the glasses and hand hide it.
  - **The hand.** Shown a magenta hole the hand's shape, the model completed the hand; the hand's
    outline and shadow left round the hole as the head's own (the cheek 45 → 82 over the 6 px next
    to the hand, against 88 beyond) cued it. The head now removes what covers it, as the torso
    does (#2046): shown as the frame shows it, told what to remove by name (`covers` off the cut:
    "Remove the glasses and the hand and fingers in front of this face…"), redrawn from pure noise
    with the noise mask reaching `REDRAW_REACH` (12 px) into its own pixels, the 6 px rim taken
    whole. A head job queued before runs as it was made.
  - **The seams.** A redraw was pasted onto the made pixels alone. Now it is blended into the
    frame's own round them (`blended`: GROW px for a hole pass, the rim then a feather to
    `REDRAW_REACH` for a remove pass), and the parts job takes that band with it (`redrawn`). On
    five real Qwen passes of the owner's head (#2045's A/B), re-composited: main's traced glasses
    outline and the line down the chin are gone; the gradient on the old hole's edge over 4–7 px
    either side 1.00–1.04 → 0.76–0.88. No light is matched: past 2 px into the band the model's
    pixels were the frame's within a level (median), and a pull-push light match carried the
    outline's darkness into the hole as smears round the eyes (tried, dropped).
  `REDRAW_VERSION` 2: every earlier redraw shows as out of date (↻). Gates `test_rig_frame_parts.py`
  (`jaw`: 5 mutants) and `test_rig_frame_fill.py` (face, remove, http, take, seam: 9 new mutants);
  the fixture sheet changed only by the head's 14 overlap px. ⏳ Owed: the remove pass on the head
  is unproven on a GPU (no pod ran; the five passes were #2045's hole graph): 🎨 on the owner's
  head once deployed, or an R&D pod A/B; limbs keep their hole graph.

- 2026-12-02 — **◧ Assembled draws a leg taken from another frame (Rigger).** On the owner's
  NellyRigtest cut (frame 10, `shin_r` and `thigh_r` from frame 44) the stage showed only the
  hatching where frame 10's leg was. `f2rAssembly` placed the torso, neck, head and the arm chains
  only, and `f2rComposite` skips a lent part with no placement. Now `F2R_LIMBS` chains each leg
  thigh → shin → foot as the arms are chained (joint onto joint, turned, scaled by the shoulders as
  each frame's fit is, the joints down the leg moving with a lent segment's length), the pelvis
  turns with the hips' line, and a lent part either frame has no joints for moves unturned, its
  middle onto this frame's part's, instead of drawing nothing. A lent part drawing under ¼ of what
  this frame draws of it (`F2R_SLIVER`: a 7 px neck under that frame's chin) shows this frame's
  pixels rather than a stray patch over a hatched hole. 🦴 Create rig had no such gap: the parts
  request places every lent part by its own frame's fit, a lent leg keeping that frame's length,
  now guarded by `frame-rig-squat.mjs`'s `lent` (pelvis, thigh, shin and foot from a frame turned
  12° at 0.85 its size: read off it, every joint within 0.5 px; 3 mutants). The stage's gate is the
  new `tools/rigger-spike/frame-rig-assembled-browser.mjs` (Full body with face on the squat
  fixture; main's page shows the legs 100 % hatched; 6 page mutants). ⏳ Owed: the owner's cut on
  the deployed page.

- 2026-12-02 — **🎨 The GPU redraw repaints what a part hides instead of handing the CPU fill back
  (atlas-tool).** The owner: "I have generated using GPU, but it seems like I get the same result as
  the CPU". Measured on their cut (NellyRigtest frame 10): every finished redraw differed from its CPU
  fill by 2.4–6.2 / 255 over the made pixels, while the job's plumbing was right (each `in.png`
  recomputed byte for byte, the mask the whole made area, the worker answering its SaveImage). Cause:
  Qwen-Image-Edit copies its reference picture inside the noise mask, and the graph showed it the CPU
  fill, both as the edit node's picture and as the latent's start. Now the edit node is shown the
  made pixels as one flat magenta (`HOLE`), the instruction per kind of part names that colour as
  where the part is hidden (the head's also says not to draw glasses), and only the latent starts
  from the CPU fill (a second LoadImage), noised 0.75 of the way; whatever cast of the magenta
  is left is moved into green at the same luminance after the pass (`decast`). Standard and High
  detail alike. Real passes on an R&D pod (RTX PRO 4500), the owner's canvases:
  - main's graph vs this one at 0.75, Standard, mean change from the CPU fill over the made pixels:
    torso 2.0 → 22.2, shin_l 8.4 → 40.2, neck 3.6 → 14.2, head 6.3 → 40.1. At 0.9 and 1.0 the
    model kept the magenta (pink lenses, a pink neck); the edit node with no reference picture
    (0.8) came back blotchy; 0.7 and 0.8 landed within ±2 of 0.75 on the cast.
  - High detail at 0.75, all 16 parts: 16 done, none failed, one pass each, 49–119 s a part
    (19.4 min). Change from the CPU fill 13.6–42.0 (the owner's own redraws of torso, thigh_l,
    shin_l and neck: 2.6–5.8); fine detail up where there is any to measure (head 2.24 → 6.04, torso
    0.73 → 1.66, upper_arm_r 1.36 → 3.02); magenta left in at most 2.1 % of a part's made pixels
    (shin_r was 20 % before `decast`). By eye: hoodie folds where the forearm crossed the torso,
    an eye behind the glasses, skin and shadow under the chin.
  The 12 parts that showed "failed: CPU fill kept" all came from one job, at 08:37Z: it ran before
  the edit model was on the network volume (10:01Z), and RunPod refused every pass for the missing
  `unet_name`. Nothing has failed since. That error is now stored naming the file the worker lacks
  (`worker_error`; the old 300-character cut ended just before it). Gate `test_rig_frame_fill.py`
  (48 mutants: main's graph back, the hole left out, the latent from the hole, the cast left in, a
  cut error). ⏳ Owed: 🎨 again on the owner's cut once deployed: the parts redrawn earlier today
  were made by the old graph.

- 2026-12-01 — **🧵 Patch fill: frame to rig picks CPU | Patch | GPU per part (#2026 atlas-tool,
  #2028 Rigger).** Redraw quality `"patch"` fills what a part hides on the CPU with patches of the
  part's own pixels (OpenCV shift-map, `opencv-contrib-python-headless==5.1.0.95`, Apache-2.0,
  `rig_frame_fill_patch.py`). It runs in the job thread with no GPU, one part at a time, each capped
  at 60 s (`RIG_FILL_PATCH_TIMEOUT`) in a child process whose whole tree is killed on timeout; a
  part that fails or overruns keeps its CPU fill. Its output is `<part>.gpu.png` like a redraw, so
  picks, staleness and the sheet's take need no new path, and the sheet reports `filled: "patch"`.
  In the Rigger, 🧵 beside 🎨 queues a patch fill of every part; each part's row shows its CPU fill,
  newest patch fill and newest GPU redraw, picks **CPU | Patch | GPU** (a button only for the kinds
  that exist) and compares all three; 🦴 Create rig's report lists **Patch-filled (🧵)** apart from
  **Redrawn on the GPU (🎨)**. A patch fill and a GPU redraw of a cut run apart (one of each at a
  time). The CPU (Telea) fill stays every part's default. Why patches: the real runs found no GPU
  inpainter better — FLUX.2 klein and Qwen-Image base paint the background into a hole beside the
  silhouette, and the edit model copies its seed. Gates `test_rig_frame_fill_patch.py` (fill,
  capped, job, turns, resume, take, dependency; 9 mutants), `check:rig-from-frame` (the `patch`
  round trip), `frame-rig-busy-browser.mjs` (+2 mutants for 🧵). ⏳ Not checked against the live
  launcher and atlas-tool.

- 2026-12-01 — **Full body with face, and 🎞 Frame to rig from a whole, squatting body (#2018
  atlas-tool, #2025 Rigger).** The owner's NellyRigtest clip (81 frames, a whole character squatting
  and talking) had no template. New built-in **Full body with face** (`full-body-face`, v1): Half
  body standing on Full body's legs, assembled from the template pieces; Full body is unchanged and a
  faceless template is refused when the cut starts. The cut (atlas-tool) reads pose points 25–32 for
  a template with legs and cuts the pelvis and each thigh, shin and foot; points are kept off an arm
  or hand over them, and a limb split by a forearm across it stays whole. On a squatting fixture the
  legs keep 93–100 % of their pixels (before: the torso and the arms took them); Half body's cut is
  unchanged. The fit puts the legs at their 3D length: the rest pose stands, the squat is the
  `frame` clip with the hips dropped and the thighs drawn short; the legs are skinned at hip, knee
  and ankle, the torso and pelvis across the waist, and scored per part. 🎥 3D Motion with 📍 Follow
  positions drives a squatting clip and 👣 Plant feet holds it. Measured: joints exact, seams ≤ 1.65
  px near the squat. Known limit: the straightened setup folds 68 triangles at the knees. Gates
  `test_rig_from_frame_squat.py` (5 mutants), `frame-rig-squat.mjs` (13 mutants),
  `check:rig-frame-score`, `check:rig-from-frame`. Design [frame-to-rig §12 F2k](../design/frame-to-rig.md).
  ⏳ Owed: NellyRigtest on the authed page; real SAM on a real squat; the opaque-background matte
  still prompts SAM with the upper body only.

- 2026-12-01 — **🎞 Frame to rig shows the round spinner on every wait (#2022).** The Rigger's round
  spinner, with what it waits for, in the dialog's bar and on the button that started it (disabled
  meanwhile); cleared on success and on error. Covers frames tracked and scored (strip and Parts
  list), ✂ Cut / Re-cut and the background removal before it (CPU or GPU), a part's frame cut, a
  kept cut opened, touch-ups kept, 🦴 Create rig / 🔄 Update rig, 🎨 Redraw (Standard or High
  detail, per part while its passes run) and ✂ Edit cut — one `f2rWait(label, button)` per wait,
  ended in a `finally`. Fixed with it: 🦴 Create rig and 🎨 stayed disabled after every cut
  (`f2rCut` reset `busy` without rendering again). Gate `frame-rig-busy-browser.mjs` (13 checks, 8
  mutants run on every run).

- 2026-12-01 — **F3 High detail redraw (#2020, atlas-tool).** 🎨 **Standard | High detail**. The
  owner found the GPU redraws low-res beside the parts' own pixels. Measured cause: the CPU-fill seed
  holds ~0.2 of the art's fine detail and the edit model keeps what its reference shows in the hole;
  the torso gets ×1.38 model pixels; only the made pixels take the resample round trip. Not a
  scale-down (template parts are 80–750 px). High detail redraws a crop round each hidden area at a
  whole ×1–4 (about 1 MP), stitched into its own area only, then matches the part's sharpness and
  noise-floor grain and feathers the 3 px seam; +25–36 % GPU, +13–17 s a pass (estimate per job in
  `fill.json`). Standard is unchanged and the default. Real run (R&D pod, 8 passes): Standard comes
  back smoother than the CPU fill on 3 of 4 cases; High detail gives 1.4–5.5× Standard's fine
  detail at ×2–4 (a hand at ×6 got less, so the cap is ×4); the VAE is not a cause; by eye the gain
  is modest — structure the smear lost (an eye, a print) is not brought back at denoise 0.65, and a
  follow-up at 0.8, with or without a restore prompt, changed nothing by eye and lost torso detail.
  The next lever was a different reference fill (shipped as 🧵 Patch fill, above). Gate
  `test_rig_frame_fill.py` (crops, match, seam, detail; planted mutants). Montage and numbers: the
  session notes `f3-detail-run/`.

- 2026-12-01 — **🧽 Background: precise cuts of dark clothes, and the cut's precision controls
  (#2019 atlas-tool, #2021 Rigger; wording #2023, #2024).** The background key reads the frame
  denoised, so its tolerance is the noise left after that (a 2 ΔE floor and a +3 band, was 5 / +8);
  a thin SAM claim is kept where the colour says it is the character, and background-coloured
  pieces are decided by their cores. On the real SAM's dark-ground answer IoU goes 0.876 → 0.911
  (0.983 with two clicks) and drawn outlines 48 % → 99.6 % kept. The cut takes `matte` settings —
  remover, tolerance, SAM threshold, refine, grow, feather and click points — kept in `cut.json`
  `matte.settings`. The cut screen's foldable **🧽 Background** section (replacing 🧽 GPU) sets
  them, with **＋ Keep / − Take off** click points and a **◑ Cut-out** before/after view; a change
  re-cuts by itself (600 ms), never over unkept touch-ups; ✂ Edit cut opens with them, 🔄 Update rig
  keeps the cut they made, and another frame's cut gets the knobs, not the points.
  `/api/rigger/from-frame` forwards `matte` (`cutMatteOf`). The "character not found" refusal now
  points at the 🧽 Background panel. Known limit: on dark-on-dark SAM still claims a gap or strip it
  cannot tell from the clothes (− clicks or a higher threshold take it off). Gates
  `test_rig_frame_matte.py` (165 checks, 24 mutants, a recorded real-SAM answer),
  `check:rig-from-frame` §9 (7 checks, 4 mutants).

- 2026-12-01 — **🎞 Frame to rig takes an opaque background off, shown as a brushable mask (#2015
  atlas-tool, #2016 Rigger).** ✂ Cut no longer refuses a frame on a solid background (most of what
  the Flipbook makes): the cut job takes the background off first (`rig_frame_matte.py`,
  frame-to-rig §4.3b) — on the CPU by default (a border-colour key with a gradient surface,
  flood-filled from the border, SAM 2.1 prompted by the pose deciding interior whites, arm–body
  gaps and a white shirt touching the border, and an unmixed, halo-free edge), or with
  BiRefNet-general (MIT) on the GPU when asked, through F3's transport and queue (bounded at 100 s,
  CPU fallback). It writes `source.png` and `cut.json.matte`. Such a cut opens over the frame as
  drawn with what was taken off hatched; the Brush and the Lasso paint ✕ background or give pixels
  back to a part, and 💾 keeps the outline (the edits route accepts an outline change only on a cut
  with `matte`; `rig_frame_matte.brushed` in the parts step is the one reader of the brushed alpha).
  🦴 Create rig, ✂ Edit cut, 🔄 Update rig and every per-part frame use it. Checked against the
  real SAM 2.1: IoU 0.9999 on four fixtures. Known limit: white clothes on white may keep a pocket
  of background (brush it or use the GPU remover). Gates `test_rig_frame_matte.py` (six fixtures,
  eleven mutants), `check:rig-from-frame` §4.

- 2026-12-01 — **＋ New rig no longer freezes on "Loading atlases…".** `/api/rigger/atlases`
  resolved every manifest in the project one after another (each is ~4–6 sequential R2 reads:
  manifest, its head, the TexturePacker JSON, the deployed/source page probes), so the wait grew
  with the project's atlas count, behind a full-screen overlay. It now reuses `listFxAtlases`
  (the same set `/fx` lists), which loads manifests 8 at a time; the panel stays usable while the
  list loads (the atlas dropdown is disabled until it lands, Create waits for it), and a reopen
  shows the last listing at once and refreshes it behind, keeping the pick.

- 2026-12-01 — **Frame to rig F3: the GPU redraw of what each part hides, end to end (#2011, #2013,
  #2014).** atlas-tool (`rig_frame_fill.py`, `POST` / `GET /rig-from-frame/fill`) queues one masked
  Qwen-Image-Edit-2509 pass per part on the parts job's own canvases, CPU-seeded at 0.65 denoise,
  each pass recorded on submission and resumed by a new container; a failed or timed-out pass keeps
  the CPU fill, and the parts job takes a redraw per part (`gpu`) only while it fits today's canvas.
  The frame-to-rig dialog's **🎨 Redraw hidden areas (GPU)** section shows each part's CPU fill
  beside its GPU redraw; the author picks per part (↻ redraws one again), every part starts on CPU
  (one the rig's sheet already draws with a redraw starts picked), and 🦴 Create rig / 🔄 Update rig
  take the picks. Two real runs on the fixture: the grey-hole graph (denoise 1.0) left limb ends
  grey or white; the seeded graph is never worse than the CPU fill and better on two joint ends.
  Review fixes (#2014): a job cut off by a deploy is looked at again once the old lease can have
  expired, and one nobody ran for 12 h is closed when read; `Http.poll` reads the queue before the
  history (a prompt finishing between the two reads was paid for twice, ~2 % of passes); a cancel
  posts raw and interrupts that prompt only (ComfyUI answers `/interrupt` with an empty 200, which
  had raised). Gates `test_rig_frame_fill.py` (29 mutants), `frame-rig-redraw-browser.mjs` (12 page
  mutants), `check:rig-from-frame` §8. Design [frame-to-rig §12 F3](../design/frame-to-rig.md). ⏳
  Owed: a run on the owner's frame, and a live check on the signed-in page against R2 and the live
  atlas-tool.

- 2026-12-01 — **Rig templates T6: the first real run, and three cutter fixes it forced.** On pod
  `a1tqn0tzbqtvr1` (RTX PRO 4500): `qwen_bust_face` drew "a cheerful pirate captain…", then
  `qwen_bust_face_variant` (Qwen-Image-Edit-2509, seed 4242) made the twelve edits, ~1 min each
  after a cold load. **What held:** every edit lined up with the neutral pixel for pixel (shift
  0,0), and mouths and eyes changed ≤ 0.5 % of the character away from the feature; all eight
  mouths and both eye states cut and rebuild the model's edit by eye (`sheet.png`), and all 21
  parts attach through engine-rig (`template-art.mjs --parts`: 214/214). **What broke, now fixed
  in `rig_parts.py`:** (1) `mouth_smile` changed nothing — the pirate already grins — and was a
  failure; an edit that changes nothing is now cut from the neutral. (2) Half-closing the eyes
  also redrew the brows, so the eye zone (from the first eye edit) swallowed them and no brow was
  found; the zone now comes from the TIGHTEST eye edit. (3) Angry brows dip over the eyes and a
  zone clipped at the eye top cut them in half; brows now reach the eyes' middle, and the mouth
  is looked for below the eyes (`feature_zone`). **Brow prompts:** asked for raised brows,
  "surprised", Qwen frowned, widened the eyes and opened the mouth. Both brow prompts now name no
  mood and say "do not change the eyes or the mouth"; re-run on the same pod and seed, the change
  away from the brows fell from 4.0 % to 0.1 % (up) and from 1.0 % to 0 (angry), and both cut
  exactly. **Still weak:** the expressions — the raised brows are arched but barely higher (the
  bandana sits right above them), the angry ones read as worried, and Qwen drew both thinner than
  the neutral's. "Cheerful" in the neutral prompt also beat "mouth closed": the rest mouth is a
  grin.
  **Infra found:** ComfyUI-Manager on the pod refuses a remote model install (403, its security
  level), no node downloads a file, and the network volume refused the 20.4 GB edit model twice
  ("storage quota exceeded" — the launcher's 345/400 GB counts model files only); the owner
  downloaded it onto the pod's own disk from its web terminal, which a pod recreate loses. Gates:
  `test_rig_parts.py` 53 (+6: the run's three cases, drawn), each fix mutation-checked (undo it →
  a check goes red).
- 2026-11-30 — **✂ Cut works in projects whose key is not its R2 folder.** atlas-tool's
  `/rig-from-frame` and `/rig-from-frame/parts` built the project prefix from the raw context keys,
  so a project keyed `getting-hot` (folder `getting_hot`) refused every frame with "The frame's
  sheet is not in this project." Both now use `_project_r2_prefix()` (`ui_server.py`), which slugs
  the keys like every other atlas-tool path.

- 2026-11-27 — **CI: `sheet-layers-preview.mjs` split across two files (#1994).** It had reached
  222 s of check:all's 300 s per-gate limit on `main` and timed out in its shard on #1993;
  `sheet-layers-preview-b.mjs` now runs the placed-prop, forearm-prop and finger cases.
  `face-motion-browser.mjs` reads a committed take.

- 2026-11-27 — **🗺 From my sheet makes only the bones the mapping needs (#1993).** The template's
  bones are a library (`rigSheetBones.ts` `sheetBones` → `RigFit.leftOut`, applied in `fitTemplate`
  through `withoutBones`). A rig gets each region's bone and the bones above it; mesh, IK, pole,
  space and capture-mark helpers; the face's controls for what is drawn; a bone per prop or custom
  part; and the author's kept bones (`SheetMapping.keep`, ticked in the dialog's **🦴 Bones**). The
  owner's shape: 87 → 47 template bones; a found face keeps the brows' ends; Full body with no legs
  drawn has no legs. 🔄 Update rig moves an old rig onto it: bones it newly needs go in before the
  merge, left-out bones go after it with their keys and weights handed up, poses stay identical, and
  a template bone the author's bones, slots or constraints need is kept (and kept in the mapping).
  Gate `sheet-bones.mjs` (23 checks, 13 mutants, ~30 s). ⏳ Not verified on the owner's real rig
  against R2 (production reads are denied in auto mode).

- 2026-11-27 — **🗺 From my sheet makes one slot per region (#1988).** A sheet rig's slots are named
  after their regions, past the Photoshop prefix (`upper_eyelid_l`, `hand_r_pissoff`,
  `prop_chain`), each on the bone its part rides; drawings one control swaps share a slot; template
  slots no region draws are not made. The role map `RigFit.slots` in `template.json` is applied last
  by `fitTemplate` (`rigRegionSlots.ts`), so Controls, lip-sync (a jointed mouth's shapes kept as
  `drawn`), Motion, head turn, the 2.5D bake (`thick` by part) and modules follow. 🔄 Update rig
  migrates old rigs (`rigRename.ts`): slots and raw-named props renamed with their keys, bones, 3D
  data and controls; empty template slots dropped; Layers kept. Gate `sheet-region-slots.mjs` (13
  mutants). ⏳ Verify on the owner's real rig with 🔄 Update rig (fixture only so far).

- 2026-11-27 — **Rig templates as presets of shared pieces (#1983).** Bust with face, Half body and
  Full body are assembled from pieces defined once in `rigTemplateBody.ts` — `neck`, `FACE_HEAD`
  (head + face), `arms`, `fingerHands` / `posedHands`, `legs` — each sized by its template; the
  preset alone writes the order. Every built-in and module option is byte-identical (gate
  `rig-template-presets.mjs`, a section-by-section snapshot committed before the first move, 3
  mutants); `rigTemplates.ts` 4103 → 3362 lines. Next on the same mechanism: legs / neck / mouth as
  modules ([rig-modules §3](../design/rig-modules.md)), Full body with fingers.

- 2026-11-27 — **🎞 Frame to rig with modules, and a rig's modules changed in place (#1979; #1976's
  change-in-place code landed with it).** A frame is still cut into every part; a part the module
  set leaves out is drawn into the part above it (`drawnInto` → the parts request's `merge`, applied
  by atlas-tool's parts job): with Hands → None each hand joins its forearm's image. ＋ New rig's
  Modules row applies to 🎞; ✂ Edit cut has the Modules pickers and its 🔄 Update rig changes a frame
  rig's set in place (`updateFrameRig` `from` → `changeModules`, then the merge). `changeModules`
  takes a module out of an existing rig (slots, bones, keys, constraints; weights handed to the bone
  above, bones renumbered, bared wrists reported) or puts it back from a build over the rig's art;
  🗺 Edit mapping has the Modules pickers, and ＋ New rig rigs get **🧩** (`/api/rigger/modules`; on
  a frame rig 🧩 opens ✂ Edit cut). The control layer and 3D data follow. Gates
  `rig-modules-change.mjs` (8 mutants), `rig-modules-frame.mjs` (11 mutants), atlas-tool
  `test_rig_frame_parts.py` `merged`.

- 2026-11-27 — **Rig modules: Hands (with fingers, simple, none) (#1974).** Templates declare
  switchable modules; `templateWithModules` takes what an option removes and everything naming it
  in one generic pass. Half body's hands: With fingers / Simple / None; Full body's: Simple / None —
  None keeps a bare wrist ending the arm (IK, capture reach). ＋ New rig has a **Modules** row that
  Create, upload and 🗺 From my sheet follow; the choice lives in `template.json` and the mapping,
  and the template a rig is given (Controls, IK, picker, 3D, 🎥 Motion) is built with it. Gate
  `rig-modules.mjs` (11 mutants) + the 🗺 browser gate. Design [rig-modules](../design/rig-modules.md).

- 2026-11-27 — **The neck bends instead of sliding (#1967).** Under a 3D capture the owner's sheet
  rig slid its neck and head sideways: 📍 Follow positions translated `neck` onto the face (38 units
  off the torso for a 5 cm head slide, 28 at rest). Every built-in now has a two-bone neck (`neck`,
  `neck_upper`, a `RigTemplateBone.link` added without a version bump); Follow positions bends it
  (shared, ≤ 35°, the face matched across the neck), its drawing is skinned along it and at the
  collar and chin seams, and Head nod shares the nod. Older rigs read the template with the link
  folded into `neck` (`templateWithLinks`) and an old fit split (`fitWithLinks`); 🔄 Update rig
  (sheet and frame) puts the bone in (`insertLink`) with every weighted vertex renumbered and every
  key and pose kept. Old keys on `neck` are re-targeted by reading: a control is read from all its
  drives of one property (least squares), so an old 8° nod reads 8 on the shared Head nod. Gate
  `sheet-neck.mjs` (13 mutants). Left: an existing 3D clip needs a re-import to bend instead of
  slide; the vertical difference between the rig's and the performer's head heights is kept.

- 2026-11-27 — **↻ Head turn: a 🗺 From my sheet head turns round with a 3D capture (#1956).** The
  head's drawing is a dome about the face — the plateau on `face`, a ring of four `head_turn_*`
  bones at 0.45 of its depth, the outline on `head_image`, the chin turning with the face. Props
  worn on the head re-hang on `head` at their depth; the lips and jaw sit a little in front. The
  face's depth is cut so 1× never folds at a 40° turn or a 25° nod. The **↻** slider in the 🗺
  dialog sets `SheetMapping.turn` (0–2, none = 1). 🔄 Update rig gives older rigs the turn and
  writes the depths into `rig3d.json`; saving the mapping refreshes `template.json`'s fit. On the
  owner's shape a 25° turn slides the face 20.3 (was 15.9), the outline 0, the glasses with the
  eyes; a found face slides 5.3 (was 0). Gate `sheet-head-turn.mjs` (7 guards, 11 mutants). Design
  [frame-to-rig §13.1g](../design/frame-to-rig.md). Left: frame-to-rig and template rigs not wired;
  ears drawn apart have no bone; a found face filling its drawing turns little.

- 2026-11-27 — **The dopesheet stretch bar squashes again.** `startDopeScale` (`view.html`) took
  the squash floor (no two selected times closer than 1ms) from the smallest gap across EVERY
  selected key, so two rows keyed a fraction of a millisecond apart (2/3s stored as 0.6666 on one
  row, 0.6667 on another) pinned `minRatio` at ×1 and the grip could only spread. Only keys on one
  row can merge, so the floor now reads each row's own gaps (1ms, or 2e-4 for a pair already closer).
  Guard: a synthetic case in `tools/rigger-spike/stretch.mjs` (red on the old code at ×1.00); its
  "distinct times" check now counts per row. The spike's 9 control-time reds on
  `apps/price/.../symbolsSpecial` predate this and are unchanged.
- 2026-11-27 — **A graph box scale no longer drifts with the mouse still.** `renderGraphBody`
  re-fits the value range (keys ± 14%) on every redraw and kept the old range only while
  `graphDrag` was set; a box scale sets `graphBox`, so each mousemove rescaled the keys, the redraw
  re-fit, and the same cursor pixel read a new value. The range is now frozen while `graphDrag` OR
  `graphBox` is set; the mouseup still clears `graphBox` before `refreshAnimCounts()` →
  `renderTimeline()`, so it re-fits once on release. Guard: a new
  `check:rigger-graph-range` 10/10 (pulls the range fit, `refreshAnimCounts` and the mouseup's
  box-release branch out of `view.html` into a VM: no drag re-fits, a key drag and a box scale keep
  `graphMap`'s range, release redraws once with `graphBox` cleared and re-fits); red on the old line
  (the box-scale case) and on a mouseup that redraws before clearing `graphBox` (2 checks).
  `check:rigger-writes` 265. ⏳ Not live-verified.
- 2026-11-26 — **3D capture: the import's Head gain reaches a 3D import; the sheet rig's head roll
  is gated (#1954).** Diagnosed on the owner's region names with a 3D capture: a roll turns the
  head's whole drawing and its features; a yaw or nod only slid the features over the head's one
  drawing (fixed by ↻ Head turn, #1956). The import's **Head ×** now scales a 3D import's whole head
  turn (`solveBones3d({ headGain })`); before, it did nothing in 3D. Gate `sheet-head.mjs` (`roll`,
  `gain`; 5 mutants). ⏳ The owner re-imports `NellyAnimTest` and confirms the roll on the live rig.

- 2026-11-26 — **🗺 From my sheet reads the owner's own region names (#1951).** `suggestSheet` is
  the dialog's whole first guess, shared with the gate: `UnderEyelid` → the lower lid (it went to
  the half-closed lid image), `EyeL` → the eye white, a hood → the torso, props named past the
  Photoshop file prefix (`layerName`). Leftover regions are counted in the note, each with ＋🦴.
  Blink and Look are gated on drawn lids and pupils. Gate `sheet-mouth.mjs` `names` (the owner's 25
  known names, 5 mutants) and `eyes` (2 mutants). ⏳ The owner confirms the hood and the ~13 names
  not readable here; live-verify on `S_NellyAnimTest`.

- 2026-11-26 — **🗺 From my sheet: a jointed mouth and ＋ Custom part (#1945).** Bust with face and
  Half body gain optional `lip_upper`, `lip_lower`, `teeth_upper`, `teeth_lower`, `tongue` parts and
  an optional `teeth_upper` bone; the lips bend on the mouth corners and their own bones, so the
  mouth controls, Talk, lip-sync and 🎥 Motion move a jointed mouth. Optional slots and bones are
  made only when drawn (`templateMade`, decided before weighting), so rigs without them, frame-made
  included, don't change. 🗺 matches lip / teeth / tongue names (Spanish too; `Teeth` alone is the
  upper row); if shapes and parts are both mapped, the shapes win and the parts start hidden.
  **＋🦴 Custom part** maps any unmatched region to a new bone under a chosen template bone — a prop
  by another name, so it works in Layers and in 🔄 Update rig. Gates `sheet-mouth.mjs` `mouth` (15
  checks, 11 mutants) and `custom` (7, 3), `sheet-rig-update.mjs` `custom`, `sheet-rig-browser.mjs`
  (5 page mutants). ⏳ Live-verify on `S_NellyAnimTest`'s real lips and teeth (verified on a fixture
  named as the owner's Photoshop layers).

- 2026-11-26 — **Capture clipping fixed: the 2.5D draw order gets the body's depth, a capture-scaled
  hysteresis, a switch and locks; Animate keys draw order by dragging (#1948).** Reproduced on a
  sheet-made Half body rig with a synthetic 3D capture: the bake compared card centres with a
  6-unit hysteresis (under 1 cm) and the body was flat at depth 0, so relaxed arms dropped behind the
  torso and a 3° lean put one forearm over the other arm for the whole clip (not a joint seam). Now
  `rig3d.json` `thick` reads the body at its back face (set by a capture import from the shoulder
  width), `hysteresis` scales with the capture (about 4 cm), `locks` (🔒 popover) keep pairs, and
  `depthOrder: false` (🧊 **↕ as keyed**) makes the bake key none and the save accept hand keys;
  Animate's ⋮⋮ keys the draw order at the playhead. Design [rig-2p5d §4.5](../design/rig-2p5d.md).
  Gates `capture-draw-order.mjs` (16 checks, 12 mutants), `check:rigger-writes` (+2),
  `slot-eye-dnd-browser.mjs` step 11 (7 mutants). ⏳ The owner re-imports their capture (a rig baked
  before keeps its old bake until re-imported or its settings change), then live-verifies on
  `test_captureV10`.

- 2026-11-26 — **🗺 Edit mapping's Layers preview agrees with 🔄 Update rig (the #1942 review).**
  The preview judged the list without the update's "the merged order moves" condition, on the open
  rig's slots (so a prop worn anew was missing) and then again on the template's order: a rig whose
  Setup drew `upper_arm_l` behind `head`, with a forearm prop worn anew left where the list puts it,
  warned under the list while 🔄 Update rig accepted it. Now ONE rule decides: `sheetLayersApplied`
  (`rigSheetFit.ts`) — the list changed since the kept mapping, moves a slot of the merged rig, and
  is held to the depth controls as `layersJudged` says — returns the order 🔄 Update rig applies or
  the refusal. `updateSheetRig` calls it on `frameRigUpdate`'s result; the preview
  (`sheetEditPreview`, `rigSheetUpdate.ts`) calls it on `mergedSlots`, the merge's own slot step
  (`rigFrameUpdate.ts`: props taken off dropped, new props placed by the same `newSlotPlaces` the
  merge splices with), over the same `merging` inputs the update builds. The page's preview sends
  `rig: { slots, skins, kept }` (`skins`: only the one `madeParts` reads, `default` else the first,
  its attachment names by slot; the route refuses more, and names over 256) (was `{ slots, layers }`); without a rig
  the preview refuses exactly what 🦴 Create rig refuses (`sheetRig`'s own check, unchanged). A
  Layers refusal is tagged (`LayersFitted`, `layers: true`): the endpoint answers
  `{ message, layers: true }` and the page shows the pill from `s2r.previewLayers`, not by matching
  `/the Layers/`. `layersJudged`, `slotsAgainstDepth` and `sheetLayerOrder` are module-private now.
  Guards: a new gate `sheet-layers-preview.mjs` 38/38, 74 s (its `preview` guard: 7 edits each
  asserting the slots the preview judges equal `frameRigUpdate`'s merged slots and its verdict and
  words the update's, 3 creates equal 🦴 Create rig's; the reviewer's case failed on `main` — preview
  warned, update accepted — and passes now; 7 mutants red, each run on the cases it targets, 2 of
  them changing only the merge's slot handling and caught only by the slots check). Its own gate
  because with it `sheet-rig-update.mjs` ran 440 s and timed out in CI; that file is 76/76 in 79 s
  now, its `layers` mutants each run on the phases they target (the moved
  `layers` mutants re-anchored), `sheet-layers.mjs` 126/126, `sheet-rig.mjs` 3418/3418,
  `frame-rig-update.mjs` 125/125 (a mutant re-anchored on `newSlotPlaces`),
  `frame-rig-update-browser.mjs` 22/22, `sheet-rig-browser.mjs` 76/76 (the forearm-prop case, no
  warning), its 16 Layers page mutants red (2 new), `check:rigger-writes` 265 (the preview's `rig`
  parsed and refused). ⏳ Not live-verified.
- 2026-11-26 — **Timeline tree, selection shortcuts, snapping; |◀ ▶| on slot keys and Properties
  that follow the keys (owner's list).** The overview dopesheet nests its rows by the bone hierarchy
  (`treeTracks` / `foldTracks` in `view.html`; **tree** toggles it, kept per browser): keyless
  parents get a `bare` row, a slot sits under its bone, a mesh's deform / sequence rows under their
  slot; ▾ folds (Alt: a whole branch, `tlFolded`, this tab only) and picking a bone unfolds the rows
  above it once (`revealSelectedRows`). Folded rows stay tracks (`dopeTrackById`), so a selection,
  Delete and T / P / C reach their keys; the folded row draws them as `foldedKeyDot`s that select,
  drag, duplicate, ease and delete every key at that time. Shift/Ctrl-click on the ruler selects a
  column (`selectColumnKeys`); **T** adds the selection's columns, **P** / **C** the parents' /
  children's keys at the same times (`selectRelatedKeys`; C includes the slots on the bone and under
  it). **◆ Key children** (`keyWithChildren`). Snap: a dragged key and a stretch grip snap to the
  other keys' times too (the ⇥ tooltip already promised it, `dopeSnapKeys`), the scrubbed playhead
  lands on a key within 7 px (Alt: free). **🧲 Snap to bone** (mode bar, on by default, Alt flips it
  for a drag): a dragged bone's origin lands on another bone's origin or tip within 10 px
  (`snapBoneLocal`), solved from where the bone measurably lands so a constrained bone is exact. The
  names column is resizable (`tlGutter`, 180 px by default). Fixes: **|◀ ▶| ignored a selected slot's
  keys whenever a bone was also selected** (`selectSlot` keeps `selBone`) and slot, event, draw-order,
  sequence and constraint keys with nothing selected — it now steps through `selectionKeyTimes`, else
  `allKeyTimes`. **Properties did not refresh** on a pause (the bone / slot panels kept the time they
  were drawn at), a moved sequence key (its inspector lost the key) or a click on a bone / slot key
  (nothing happened): `syncKeyPanels` redraws them when the playhead or `rigEditRev` (bumped by
  `markDirty` and undo) moved, never under a held pointer or a field being typed in; the constraint
  panel's stamp carries the revision too, so a key edit elsewhere redraws it; a click on a key seeks to
  it and selects its owner after the click (`dopeClickKey`, so the double-click still deletes). Guards: new
  `tools/rigger-spike/timeline-tree-browser.mjs` (46 checks, 22 page mutants); `pen-drag-browser.mjs`
  and `rig-limbs-browser.mjs` turn the bone snap off (their drags measure raw distances; W's sparks
  share one origin), and `pen-drag-browser.mjs` frames the rig again on entering Animate (the mode
  bar, a button wider, covered the bone it had picked in Setup, so the press never reached the
  stage); `cinematic-timeline.golden.json` re-recorded for the four Tweak-mode steps whose
  dopesheet is now the tree. Red on `main` before this change too, in this container:
  `rig-control-shapes-browser.mjs` (the ring drag held to a limit) and `rig-3d-stage-browser.mjs`
  (the Local ring's 30° turn, 29.56°). ⏳ Not yet tried on the authed page.

- 2026-11-26 — **🔄 Update rig no longer refused by Setup's own order (the #1942 review).** Live on
  `main` since #1948 (which stacked on #1942's Layers code) and fixed by #1942: a rig whose Setup
  drew `upper_arm_l` behind `head` could not be updated after any 🗺 Edit mapping change:
  the Layers list opens from the rig's slots, goes out as `layers`, and the edited mapping's build
  held it to the Arm depth control. `updateSheetRig` now builds both mappings in the template's order
  (`sheetRig` `fitLayers: false`), applies the list to the merged rig only when it changed since the
  kept mapping AND moves a slot, and holds the order it applies to the depth controls
  (`slotsAgainstDepth`, on the merged order, so a finger Setup drew behind the head counts) as
  `layersJudged` says: when the list moves a slot the open rig had, or draws a slot new to it that a
  depth control steps (a prop worn anew on an arm, refused behind the head as 🦴 Create rig refuses
  it); a prop worn elsewhere (a badge on the torso) is not judged — so the server keeps the rig's
  order for any client, and a changed list still meets the control. A slot drawn wrong that the
  list does not name is worded for Setup's slots ("fix the order in Setup's slots, or leave the
  Layers as opened"). The dialog's preview sends the open rig (`rig: { slots, layers }`) and
  `sheetPreview` judges with the same `layersJudged` (on the rig's order with the list applied, then
  the list itself), else draws the list unjudged in its order, so ◧ Arranged draws what the rig
  draws and warns of what the update would refuse. Also: one `MAX_LAYERS` (256,
  `rigTemplateFit.ts`) for `parseRigFit` and `parseSheetMapping`; ↺ Start over's confirm names the
  Layers; ✕ mid-drag ends the Layers drag (`s2rLayerDragEnd`); the Layers tooltip and the guide say a
  clip's draw-order keys still draw what they drew, so a new order shows at setup and in clips that
  key none. `sheet-rig-browser.mjs` gave Setup's ⋮⋮ drag room: the rig panel left the slot list's
  scroller 9 px tall, so the grip sat in the drag's auto-scroll edge and the drop landed rows off
  (65/67 every run); it now drags in a 2000 px-tall viewport and checks both points clear the edge
  first. Guards: `sheet-rig-update.mjs` 163/163 (5 checks, 7 mutants new; each check failed on the
  code before), `sheet-rig.mjs` 3530/3530, `sheet-rig-browser.mjs` 75/75, 59/59 page mutants (3
  new; 2 Layers mutants re-anchored on `s2rMapping(st)`'s text, where #1941 had left them
  unplanted). ⏳ Not live-verified.

- 2026-11-26 — **🗺 From my sheet: a Layers list (#1942; on `main` first with #1948, stacked on
  it).** The owner could not set which added
  shape sits in front of which at setup. The dialog's side panel lists every slot the mapping draws
  in (each mapped part's, each prop's), front at the top: the template's order, each prop over its
  part (or behind it where the Photoshop layer names say); ⋮⋮ drags a row (mouse, pen, finger),
  Ctrl+] / [ steps the picked one, Shift all the way; ◧ Arranged draws the new order at once. Kept as
  `SheetMapping.layers` (sent only while it differs from the template's), carried as `RigFit.order`
  (`inDrawOrder` in `rigSlotOrder.ts`, ridden by `template.json`); 3D draw-order layers keep their
  longest run together (`layersTogether`); an order against a depth control (an arm behind the head
  or the torso) is refused, naming it, and shown under the list. The page and the launcher share one
  order (`rigSheetMap.ts` `sheetSlotOrder` / `sheetPropPlaces` / `sheetLayerList`, bundled in
  `vendor/rigger-motion.js`). 🗺 Edit mapping opens the list from the rig's slots; 🔄 Update rig
  applies it only when changed, through `keepDrawOrders`. A sheet's prop is a real slot, so Setup's ⋮⋮
  drags it. Design [frame-to-rig §13.1e](../design/frame-to-rig.md). Guards: `sheet-rig.mjs`
  `layers`, `sheet-rig-update.mjs` `layers`, `sheet-rig-browser.mjs`. ⏳ Not live-verified.

- 2026-11-26 — **＋ New rig starts from scratch (#1927), and its review fixes (#1941, merged).**
  (#1927) 🗺 From my sheet and 🎞 From a Flipbook frame open on the first guess, not the open rig's
  `sheet.json`, the dialog's last state or the clip's newest kept cut; ⇄ Swap sides is no longer
  remembered per sheet. **↺ Reuse** offers the open rig's mapping, the mapping left in the dialog or
  a kept cut of the clip; **↺ Start over** (icon) puts the first guess back as one step **↶** takes
  back, asking over hand edits not kept. (#1941, the #1927 review) Frame: ＋ New rig → 🎞 again resets
  as an undoable step (`f2rSnapshot`), so dragged joints, a part's frame picked by hand and the cuts
  made here come back with ↶; a pending ↶ survives a close, not a change of template (nor mid-cut);
  after ↶, ↺ Reuse no longer offers the cut that is open. Opened while a cut runs, the dialog is
  left alone. Sheet: closed right after ↺ Start over, the mapping it replaced is left for ↺ Reuse
  what you left (`s2rMapping(st)`); Start over and ↶ move `s2r.gen` on, so a face track lands on
  neither, and a head restored mid-track is tracked again. Only one left mapping is remembered
  (`s2r.left`). Guards: `frame-rig-browser.mjs` 45/45, 16 page mutants; `sheet-rig-browser.mjs`
  56/56, 40 page mutants (4 new); `rig-workspace-browser.mjs` 57/57 with #1934/#1935 merged in. ⏳
  Not yet tried on the authed page against R2.

- 2026-11-26 — **Review fixes for folders (#1925).** (1) A step with a free slot and a folder's
  middle slot selected (`w,x,a,b,c,d`, folder `a,b,c`, `{x,b}`, Ctrl+]) took unselected `a` out of
  its folder: `slotFolderStep` now moves a folder's selected slots only inside it, every free slot
  past whole folders, and (4) a folder whose every slot is selected by hand whole, where it used to
  empty the folder. Guard: `tools/rigger-spike/slot-folder-step.mjs` (the cases plus a sweep of every
  selection × direction over three rigs, 4 mutants). (2) `fitControls` returns the groups that could
  not become folders as `unconverted` (and the save GET passes it on), instead of a notice the page
  parsed: a group naming a missing slot garbled it and hid the real notice. (3) A save still
  sending `slotGroups` (a tab opened before the deploy) is saved with them as folders, as the read
  turns them, not refused with a 422. (5) The preview and the slot panel play a clip's rgba and
  split colour keys in the clip's own order, as engine-rig does (`clipColourAt`), where rgba used to
  lose to split keys. A folder's ✎ / 🗑 are off outside Setup. Guards: `check:rig-controls`,
  `slot-colour-keys-browser.mjs` (step 5, a mutant), `slot-folders-browser.mjs` (the notice).
  Still open: the dopesheet's easing buttons cover `rgba` / `rgba2` keys only, not split ones.

- 2026-11-26 — **📁 Slot folders, and the Slots list with the front at the top.** The owner's
  verdict on #1906's loose groups ("closer to Photoshop"): they are replaced by true folders, rows
  inside the list (▸ / ▾, 📁 name, count; members indented), one level, a slot in one folder at most,
  a folder's slots always together in the draw order. ＋📁 in the header or Ctrl+G makes one of the
  selection, gathering spread slots into one run at the frontmost of them (just in front of its
  folder when that folder keeps other slots): a draw-order change, so Setup only, one undo step,
  through `applySlotOrder` (every draw-order key kept). Drag: a drop between a folder's slots or
  under a closed folder's row puts slots in, anywhere else takes them out; a folder's ⋮⋮ drags it as a
  block (into another folder: lands in front of it). ↑ ↓ / Ctrl+] [: a slot passes a whole folder,
  slots of one folder move inside it and leave it where they are at its edge, a folder moves whole;
  Shift goes all the way (inside the folder for its slots). The folder's eye solos / hides, ✎ or a
  double-click renames, 🗑 ungroups; the view slider (on the selected or dimmed folder) and ⤓ are
  #1906's. Closed state and opacity are per browser (`rigger.slotFolderShut:…`,
  `rigger.slotGroupAlpha:…`, ids `f:<name>`). Kept in `controls.json` as `slotFolders`
  (`src/lib/rigControls.ts`, bundle rebuilt); the invariant lives in one place, `fitSlotFolders`, run
  on every rebuild (`fitControlsToRig`) and on the server's read: a new slot placed inside a folder's
  run joins it, a copy of a member (⧉ Duplicate, ✨ Auto FX) joins its folder (`slotFolderAdopt`),
  and a folder keeps its largest run, so a slot moved out leaves (＋ Add slot and an import, at the
  front, join none). `slotGroups` is read only: a group whose slots are together and unshared became
  a folder, the others are left out without touching the draw order and named in the open's notice.
  The template's group eyes are back to the compact chip bar they were before #1906 (no slider). The
  list is turned over (display only: rawDoc, the .irig and keys unchanged); its caption is gone,
  the header tooltip says which end is the front. Guards: `check:rig-controls` (folders, fit,
  migration), `tools/rigger-spike/slot-folders-browser.mjs` (58 checks, replaces
  `slot-groups-browser.mjs`), `slot-eye-dnd-browser.mjs` updated to the flipped list. Not yet
  confirmed in the authed WebGL page.

- 2026-11-26 — **A slot's colour keys go on the timeline its clip already uses.** The slot panel's
  opacity slider and ◆ Key opacity, its colour picker, ◆ Key, ◆ Key all and ⤓ wrote an `rgba` key
  on a slot whose clip colours it with the split 4.2 `rgb` / `alpha` (or `rgb2`) timelines, and
  engine-rig reads `rgba` after them, so the game lost the clip's fades. One path now:
  `keySlotColor(slot, hex, part)` keys `alpha` for an opacity change and `rgb` (`rgb2`, carrying the
  dark, on a two-colour slot) for a colour change on such a slot; with no `part` (◆ Key, Key all)
  only the split timelines the clip has. Slots with no colour keys or with `rgba` / `rgba2` keep
  today's keys, so no clip ends with both kinds on a slot. A dark colour over `rgb` keys, which carry
  none, is refused with a hint. The panel reads the opacity the split keys play
  (`slotColorAt` / `slotDarkAt` via `clipColourAt`), the Animate stage now poses `rgb` / `rgb2` /
  `alpha` keys in the clip's order (`poseAtTime`), and they get timeline rows (✕ / retime / copy).
  Re-keying an eased colour key now refits its value handles to the new value
  (`upsertBoneKey`, now given the colour key's values). Setup is unchanged: there the only
  colour writers are ⤓ (setup alpha) and the dark-colour switch. Guard:
  `tools/rigger-spike/slot-colour-keys-browser.mjs` (26 checks played through engine-rig,
  `--mutants` 8/8). Open: the easing buttons still cover only `rgba` / `rgba2` keys.

- 2026-11-25 — **Your own slot groups, with a view opacity.** ＋ in the Slots header saves the
  Shift / Ctrl selection as a named group, beside the template's groups (layers, swap `hides`), with
  the same eye (click, Alt / right-click solo); ✎ renames, 🗑 deletes. The groups are kept in the
  rig's `controls.json` (new field `slotGroups`, `src/lib/rigControls.ts`; the bundle
  `vendor/rigger-controls.js` rebuilt), so they ride the save, backups and the rig library and
  everyone who opens the rig has them; slots are a new ref kind there (`renamesBetween` pairs a slot
  renamed in place on the same bone), so a renamed slot follows, a deleted one leaves, an emptied
  group goes. A template made from the rig does not carry them. Every group row has a 0–100 %
  slider that dims its slots on the stage only (per rig in this browser, `rigger.slotGroupAlpha:…`;
  a slot in several groups gets the product; scaled and put back around the draw in `withSlotEye`).
  ⤓ writes it into the rig: Setup multiplies the members' setup alpha (what the stage showed), Animate
  keys each member's opacity at the playhead (alpha there × slider) — on `alpha` for a slot the clip
  colours with the split `rgb` / `alpha` timelines, since an `rgba` key is read after them and
  would override both — and the slider goes back to 100 %. Guards: `check:rig-controls` (schema,
  fit, rename) and the browser gate, since replaced by `slot-folders-browser.mjs` when folders
  replaced these groups (2026-11-26).

- 2026-11-25 — **↑ ↓ on a slot no longer throws the panel back to the top.** Every structural
  rebuild (`rebuildFromRawDoc` → `buildInspector`) empties the inspector's lists, which clamped the
  `#inspector` scroller to 0, so moving a slot far down a long list meant scrolling back to it after
  every click. `buildInspector` now keeps the scroll position across the rebuild (every caller
  benefits: drag, Ctrl+[ / ], constraint picks, skin switches), and ↑ ↓ scroll the moved row into view
  when it crosses the edge.

- 2026-11-24 — **👁 Slot eye and drag-and-drop draw order (#1893).** Each row of the Slots (draw
  order) panel has a 👁 that hides the slot on the stage in Setup, Animate and Preview (its art is
  not drawn — `withSlotEye` takes the attachment off for the draw alone — and the selected slot's
  handles are neither drawn nor picked). Editor-only: kept per rig in `localStorage` by bundle and
  stem, never in `rawDoc`, a key or the `.irig`. Alt-click or right-click solos a slot, 👁 in the
  header shows all, and a template rig gets group eyes from its `rig3d.layers` and its channels'
  `hides`. In Setup a ⋮⋮ grip (a `<button>`, pointer events, `touch-action:none`, so a pen or finger
  drags it) moves a slot or the Shift / Ctrl selection as a block, one undo step through the same
  path as ↑ / ↓ (draw-order keys kept); Ctrl/Cmd+] / [ steps it, Shift to the front / back. Gate
  `slot-eye-dnd-browser.mjs` (64 checks, 21 mutants). ⏳ Owner live-verify with the tablet.

- 2026-11-22 — **One view.html sandbox for the spikes, `tools/rigger-spike/view-sandbox.mjs`.**
  21 spikes each hand-built their `vm` sandbox and copied a `pull()` (some with a fixed list of
  functions), so a product change that made a view.html function call a new helper or read a new
  top-level `let` turned CI red with a bare ReferenceError: four times in one week (`rig3d` #1849,
  three draw-order helpers #1861, `controlsDoc` #1870). `viewSandbox({ entry, globals, stubs,
  mutate })` lexes the page's top-level declarations, pulls the entry functions and everything they
  name, transitively, and defines every top-level `let` / `var` / `const` they read (its own
  initialiser when that needs nothing from the page, else `null`); the spike's own values win. A
  name it still cannot supply fails naming it and the view.html function and line that read it.
  All 21 moved (output identical, mutants unchanged); the old `pull()` also mis-cut 10 consts.
  Gate `view-sandbox-check.mjs` (20 checks): the node-only spikes pass on a page whose functions
  read new top-level names, fail when the new helper throws, and the messages name what is missing.
- 2026-11-21 — **Frame to rig F2a + F4: a template rig fitted to a character**
  ([design](../design/frame-to-rig.md) §4.6, §4.7, open item 23). `templateRig` takes a fit
  (`rigTemplateFit.ts`): the bones' lengths along the template's own directions, and with them every
  translate drive (a shortening brings the next joint in by the fitted length) and template clip key
  that moves a fitted bone, the control bones on what they mark and the poles' depths; the frame's
  pose as the clip `frame` at t = 0; props as slots drawn beside the slot they name, moving in depth
  with it; and bending parts weighted along their chain, a linear ramp across each joint as wide as
  the limb (the torso on hip, spine and chest; an arm as one piece standing in for the forearm). A bad
  fit is refused with its reason (400). `/api/rigger/new` and `/upload` take `fit`; the rig stays an
  ordinary `.irig`, the fit kept in `template.json` so `/api/rigger/template` answers the fitted
  template. Gate `frame-fit.mjs`: synthetic joints → fit → engine-rig within 0.0000 rig units on Half
  body, Full body and Bust; every control and starter clip finite; the one-piece arm bent 35° with no
  crack (rigid parts cut at the joint: 36 px), its ends riding their bones exactly (the proximity
  skinner drifts 11 units), folding only past 75°; T12a's control layer binds to every fitted rig
  and K4's 3D IK reaches with the fitted arm; 27 mutants red.

- 2026-11-21 — **Frame to rig designed, the hard steps proven on the owner's frame**
  ([design](../design/frame-to-rig.md), open item 23). On NellyAnimTest frame 0 (read-only from R2)
  with the shipped Half body 3: MediaPipe joints prompt SAM 2.1 small on CPU (2–3 s for all parts);
  the chain, glasses, watch, bracelet, ring and earring are found by MediaPipe's multiclass segmenter
  and cut as props of their own; the parts, on a skeleton fitted from the joints and posed by
  engine-rig, redraw the frame at alpha IoU 0.998 with every limb joint 0.0 px off. What the fill
  must make: 61,408 px (24.2%) under body parts, 73% of it deeper than 8 px; another 26,523 px under
  props. A masked inpaint (FLUX.2 klein 4B, on the local GPU) drew the arms back into the torso's
  hole: the torso's fill is the open case for Qwen-Image-Edit, whose graphs are prepared. The first
  frame ranks 66th of 130 (its right forearm drawn at 0.27): the design picks the best frame.

- 2026-11-21 — **Three Rigger browser gates that flaked on CI are deterministic**, and 🎥 Motion's
  video import no longer reads a frame early. `seeked` / `loadeddata` can fire before the
  element puts the frame up, so on a loaded machine the import tracked the frame before (or a blank
  one): `videoSource` (`src/rigger-motion/main.ts`, vendored bundle rebuilt) now waits for each
  seek's frame (`requestVideoFrameCallback`), reads the length of a duration-less WebM on a second
  element (its seek to the end puts frames up late), and skips a seek that does not move. The
  gates: `motion-overlay-browser.mjs` builds its video frame by frame with WebCodecs (640×360, one
  keyframe, muxed like a recorder's: no duration, no cues) instead of recording against the clock,
  reads its truth once each frame is up, and samples "while playing" on the page's own frames;
  `rig-control-shapes-browser.mjs` and six sibling spikes await the save they start
  (`saveToR2()`'s promise, or `view-save.mjs` `CLICK_SAVE` for a click on 💾) instead of an ETag, a
  post count or a sleep: a save still reads the rig list back while busy, and drops a second
  save meanwhile. `rig-3d-author-browser.mjs` pins the bake estimate of its "quick bake" as it
  did its slow one (a loaded machine's earlier bakes made it "slow"). Under 6 parallel runs + 4 CPU
  burners on 4 cores: overlay "From" failed 4 of 24 before and the new gate against the old import
  still fails (CI's `[red,red,red,red,blue,blue]`), 36 of 36 pass after; control shapes failed 3 of
  24 before, 36 of 36 after; the other save spikes 4 of 4 each. If a browser never calls the frame
  callback back for a video outside the page, the import waits 2 s once and then reads at
  `seeked`. ⏳ Not live-verified (an import on a real camera take).
- 2026-11-20 — **A link opens the Rigger on a rig by its bundle name** (character pipeline C6b,
  [design/character-pipeline](../design/character-pipeline.md)). `/rigger?rig=<folder>[&project=<key>]`
  (`$lib/riggerLinks.ts` `riggerLinkFor`): the redirect carries the name as `view.html#rig=<folder>`,
  and `loadSkeletons` opens the first skeleton of that folder, or shows the list with "This project
  has no rig named …". `?project=` is synced into the session like every tool's
  (`resolveToolScope`); `/rigger` ignored it before. Invisible Characters links here from a sheet's
  rig, and reads a rig's cost with `$lib/characters/rigCost.ts`: the draw calls of its dearest pose
  as the game's Pixi `RigView` batches (a new one at each change of blend mode, one per dark-tint
  slot). _Gates:_ `tools/rigger-spike/rig-link-browser.mjs` (the real `view.html` in Chromium
  against a fake launcher: 9 checks, 1 mutant) and `tools/rigger-spike/rig-draw-calls-browser.mjs`
  (WebGL draw calls counted on the context for six rigs of `apps/lines/static`, pose by pose,
  against the stated cost: 25 checks; a slot a clipping mask hides whole is counted and not drawn,
  so a masked pose can be drawn in fewer). No vendored bundle changed. ⏳ Not live-verified.
  _Found in review, not fixed (older than this step):_ several Rigger write routes are not
  pinned to the tab's project (`scopeMismatch`), and this link is one more way to move the
  session's project under an open tab.
- 2026-11-20 — **Re-keying a bone keeps its easing (#1843).** A drag, ◆ Key, ⟲ Rest or a Controls slider on an eased bone key dropped its curve and left the previous key's curve bent toward the old value. `upsertBoneKey` keeps the curve and refits both segments to the new value. Gate `rekey-ease.mjs` (vs engine-rig, 7 mutants). Open: constraint keys (IK / transform / path / physics mixes) still drop their easing on re-key (their curves list other values, each layout to be read off engine-rig's `readCurves`); a key inserted inside an eased segment leaves the earlier key's handles spanning the whole old segment.
- 2026-11-20 — **Mesh shape (deform) keys fixed, owner report (#1840).** Animate posed shapes into the attachment's setup vertices, for the selected mesh only. Now every keyed shape is posed into `slot.deform` as engine-rig does (`poseDeforms`): deselected meshes, Setup showing the setup shape, setup before the first key, linked meshes keyed on their source, per-skin keys and no skin fork. ◆ Key / ✕ Key / ◆ Key all / |◀ ▶|, the slot panel's "mesh shape" row and the dopesheet row's ◆ cover shapes, and their keys draw as channel keys. Gates `deform-keys.mjs`, `deform-keys-browser.mjs` (both mutation-checked); the cinematic golden was re-recorded for the dopesheet change. Found, not fixed: pasting a clip with deform keys onto a rig without that mesh passes the paste's compatibility check, and engine-rig refuses such a rig; in the dopesheet overview two skins whose own same-named meshes are both keyed share one row, which reads the active skin first.
- 2026-11-20 — **A renumbering mesh edit carries its linked meshes' deform keys along (#1838).** − Remove vertex (clean fan and re-weave), ⟁ Re-triangulate's merge and outside-drop, and ⬡ promote/demote re-indexed only the edited mesh's own deform timelines, so a linked mesh keyed on its own name (a `timelines: false` one, whose keys index the source's vertices) deformed the wrong vertices; engine-rig pads or truncates silently. `meshDeformArrays` (`view.html`) now also collects every linked mesh on the slot, in any skin, whose source is the mesh (inheriting ones too). Gate `linkedmeshdeform.mjs` (shipped edits on unweighted and weighted meshes, each linked mesh posed through engine-rig before and after; 12 mutants).
- 2026-11-20 — **The 2.5D bake reads the flat bones' 2D keys (#1836).** `clipOf` now carries the rotate / translate / scale keys of every bone lying flat under a baked one (`flatBonesOf`), so the widened error card (§4.4) sees fingers and face parts where their 2D keys take them, not only at setup. Their other timelines refuse the save; they stay unowned (`withBake` leaves them). Stored 3D clips with keyed flat bones re-bake once on their next save. Gates `check:rig3d` §7 (finger parity within the tolerance), `check:rigger-writes` (re-keying a flat finger re-bakes and keeps its curl).
- 2026-11-20 — **🎥 Motion in 3D: hands drawn where the game plays them, and turned to the tracked hand (#1837).** Animate-mode `poseAtTime` now plays the one-axis bone timelines; it had skipped the bake's `sheary`, so a 3D import's fingers were drawn up to 685 units off their hand (median 30–42) and hands, forearms and the face block shifted wherever the bake skews (the game was always right). A 3D import reads each hand's direction in the picture from the hand Hand Landmarker finds on that wrist (`Bone3dPoints.hand`, `HAND_ON_WRIST`), depth from the pose; the pose's own hand points were a median 9–10° and up to > 45° off. Measured: rig hands 0.5–0.7° from the tracked hand (were 9–37°); fingertips 117 → 54 on a close shot. Gates `motion-3d.mjs` (page pose = engine-rig; hand reading), `keydefaults.mjs` (split channels). Open: positions still differ by the template's proportions (arm ≈ 0.75× the performer's); proposed an IK retarget on the tracked wrists (after K4 / T12b) and Half body's Nearer / further pivoting at the chest.
- 2026-11-20 — **Mesh reset: ⟲ back to the saved shape, ▭ back to the image (#1833).** Two icon buttons in the mesh panel (right of ⛶ Isolate mesh), each one undo step, asking before throwing weights or deform keys away. ⟲ restores the mesh as last opened / saved (`rawDocSaved`, moved by 💾), weights remapped by bone name, deform keys kept when the vertices are the same ones else back to the saved ones; off when a weighted-to bone was renamed / deleted or an unweighted mesh's slot changed bone. ▭ makes the ▸ Convert quad (unweighted, over the ink) where the image sits — the image it was converted from while three points still sit on it, else a majority vote over current + saved points (`imagePlacement`); off on hand-shaped meshes; stays a mesh. Gates `meshreset.mjs` (`--mutants` 20/20), `meshreset-browser.mjs` (25; `--mutants` 4/4). ⏳ owner live-verify on the authed page. Open (found, not fixed): − Remove vertex, ⟁'s dedup / drop and ⬡ Hull re-indexed only the mesh's own deform keys, not those of a linked mesh with `timelines: false` (fixed by #1838).
- 2026-11-20 — **2.5D rigs P3a: authoring a 3D clip (#1834).** 🧊 in the Animations tools (Make 3D with the turnaround and tolerance; Turn 3D off → `rig3d: null`); 🧊 3D from this clip / ⇲ Detach; rotation / tilt / twist / depth in the bone panel (tilt and twist about the bone's length — template bones run along −y); the dopesheet, ◆ Key, canvas drags, the graph editor and stretch work on the keys as authored, the bake's tracks hidden and locked; one re-bake after each edit (`rebakeClip3d`) behind the loading overlay when it would hold the page ≥ 150 ms ("Baking “clip” in 3D — about N s…"), also for the 3D motion import. Gates `rig-3d-author-browser.mjs` (35), `check:rig3d` §7, `check:rigger-writes` (turn-off). Open: P3b (stage views and the gizmo, #1839 in review; 3D turn curves in the graph; the transitions panel); the bake still holds the main thread (a Worker would free it).
- 2026-11-20 — **Rig controls C2: control shapes (design rig-controls §5.1–5.3, §5.5, §5.8; #1831).** The bone's Control card (role, shape, colour, size, display, keys, limits, hidden / locked, layer, ⌖ to the chain tip), the Control layer section (layers, selection sets, ⟲ rest, ⌫ clear, 👁 show hidden), 🎛 Controls (animator view) and Local | View in the bar; shapes drawn and picked before bones; locks and limits in Animate; the gizmo as parts for P3. Stored in `controls.json` through C1 (`vendor/rigger-controls.js`), undoable, carried by the rig library. Gates `rig-control-shapes.mjs` (97, 33 mutants), `rig-control-shapes-browser.mjs` (38). Open: a dopesheet mark on a key outside a limit; 📐 Save as template carrying the sidecar (T12a); the picker, mirror and limbs (C3, K2). ⏳ live-verify on a real rig in the authed page.
- 2026-11-20 — **Rig controls C1: the `controls.json` sidecar, saved with the irig (rig-controls §5.7; #1828).** The control layer's data home, server side (no UI: C2). _Schema_ (`src/lib/rigControls.ts`): per bone its role, shape, colour, size, line width, fill, offset and turn, display, keyable channels and per-channel limits, hidden and locked, its layer; layers, sets, limbs, constraint presets, mirror line and pairs, picker buttons — every §5.7 field declared and checked now. Strict on write (`controls-invalid`, each problem named), lenient on read: what names a bone or constraint the `.irig` lost is dropped with a notice; one the launcher cannot read is kept and never blocks a save. _One save model:_ P2's paired write is generalised to the folder's authoring sidecars (`src/lib/rigSidecars.ts`; `writeIrig` takes a plan per sidecar): `rig3d.json`, `controls.json`, then the `.irig`, each conditional, every sidecar the request stored put back when a later write loses; backups (`<id>.controls.json`), restore, retention, delete, the skeleton index and promotion follow the same list. A torn `controls.json` refuses saves (`controls-torn`); another rig's is left alone. _Rename and delete:_ today's Rigger sends no sidecar, so the save follows the `.irig` — a bone or constraint renamed in place is renamed in the sidecar, anything else that went is dropped and named in `controlsDropped`. _Contract for C2:_ `GET /api/rigger/save` answers `controls: { etag, doc, dropped? }` (or `{ etag, problems }`, `torn`); `POST` takes `controls` with `controlsBaseEtag` and answers `controlsEtag`, `controlsDropped`; carried by the rig library and Director's rebind; promotion leaves it behind. _Never in a game:_ `check:rig-controls` (89) proves `exportRigBundle` writes the same keys and bytes with and without it; 45 new `check:rigger-writes` cases, 2 in `check:director-adapters`, 1 in `check:shared-rig-promote`; 52 mutants, all caught. `pipeline-concurrency` reviewed it: one regression fixed, four older gaps in the design's §9 as follow-ups.
- 2026-11-20 — **2.5D rigs P4: motion import in 3D ([rig-2p5d §8](../design/rig-2p5d.md); #1829).** The owner's complaint — imported motion looks flat, a rotation axis missing — fixed by turning each bone in 3D and baking. 🎥 Motion offers **🧊 3D** (the default on a 2.5D template) or **2D** (the T10 tricks, a clip the Controls can still edit). The solver (`src/lib/rigMotion3d.ts`, frame maths `rig3dMath.ts`) reads each pose point in the picture (x, y at the frame's pixels per metre) and in depth (the tracker's 3D points: alone they pointed the arms 2–5° off the video), turns the body's bones along the spine line facing the viewer, the torso image to the shoulder line (picking its ¾ / side drawing by angle), the clavicles, limbs and hands along their points rolled to face the viewer, and the head to the face's matrix; writes `orient` keys; holds a reading past a bone's `reach` (a body upside down across a camera cut). The import (`src/lib/rig3dImport.ts`, on the page through `vendor/rigger-2p5d.js`, entry `src/rigger-2p5d/main.ts`) keys the 2D controls into the clip as authored, moves the bake-owned bones' keys into `rig3d.json`, bakes at once, is one undo step with the 3D data, and 💾 sends the 3D data with `resolve: rebake`. New template versions — **Bust with face 4, Full body 3, Half body 3** — with the 3D setup (side turnaround, parts at depth, the torso's drawings, draw-order layers), `motion.bones3d`, the head's image on `head_image`, and the rig-controls control bones (`hand_ik_*` with chest / world space bones, `elbow_pole_*`, Full body's `foot_ik_*`, `foot_ik_*_world`, `knee_pole_*`). The bake gained: a bone **flat** in its parent's card is not baked (it keeps its 2D keys — 6× faster, 2.7× fewer keys on a Half body import); draw-order **layers** (`rig3d.json` gains an optional `layers`); and each bone computes only its own chain. Two plan changes, measured on the T10 footage: limbs roll to face the viewer instead of hinging in the bend plane (edge-on 6× in 4 s: 2,705 vs 1,746 keys), and the body's bones face the viewer with the torso image taking the turn (66,070 keys and 7,608 runs past tolerance before, 13,047 and 238 after). Against `main`'s 2D import on the same footage: arms follow the video at 0.2–0.5° median (main 0.4–1.1°), limbs keep their length and width, front / behind 98–100%, head parallax 2.0 rig units per degree (main 1.1); the cost is size (walk 8 s: 44 KB → 447 KB; bridge 30 s: 106 KB → 1.5 MB, 7.7 s to bake) — open item 21. Gates `motion-3d.mjs` (111), `motion-3d-browser.mjs` (19); `rig-2p5d.mjs` stays 127/127; 37 mutants, all caught. Numbers and overlay shots: the design §8 table.
- 2026-11-20 — **Rig controls K1: constraints you can see ([rig-controls §4.2–4.4, §4.6](../design/rig-controls.md); #1827).** _Stage:_ with **Bones** on a constraint's bones take its colour (IK amber, transform violet, path teal, physics pink), with a dashed line to its target, a diamond on the target and a path's curve; mix 0 faint, the selected one bright with its bones ringed, one that never runs red. Grabbing a bone whose rotation or position a running constraint solves says so in the hint (`constraintOwners` / `ownedChannelHint`; physics and a relative transform add to the pose and never warn). _Solve order:_ the Constraints list is the solve order, numbered; in Setup a row drags to another place (`moveInSolveOrder`: orders 0..R−1, a left-out constraint stays out, so the save never sees a gained clash). _Presets:_ **＋ Add constraint ▾** — Two-bone IK, Aim / look at, Spline IK, Orient, Copy location, Copy scale, Child of, Look (eyes), Jiggle, plain Path / IK / Transform — each one native 4.2 constraint at the next free order. A preset that reaches a target waits for a click on the stage or bone tree, or **＋ New control** (a slotless bone placed so nothing moves); Two-bone IK keeps the elbow's side, Child of keeps the bone where it is, Look is relative local at 0.15, Spline IK is a path through the joints weighted to 2–4 new controls in chain mode. Impossible presets are greyed out with the reason. Gates `rig-presets.mjs` (38, 18 planted mutants) and `rig-constraints-browser.mjs` (27). Constraint mix curves in the graph editor moved to K2; the sidecar's preset names wait for C1/C2 (C1 built since). ⏳ not yet checked in the authed page on R2.
- 2026-11-20 — **2.5D rigs P7: baked transitions, opt-in (#1826).** A transition between two 3D clips is declared in `rig3d.json` as a clip `<from>_to_<to>` with `transition: { from, to, at?, duration }`. `transition3d` (`rig2p5d.ts`) slerps every 3D bone from the from-clip's pose at `at` (its end when omitted) to the to-clip's first pose and blends the other channels; the result is baked like any clip. The save bakes, records, edit-checks and resolves it like a 3D clip, and detaching a clip detaches its transitions. **⇄ Bake transition** in the Animations tools (3D rigs only, prompts; its panel is P3's) declares one and saves. Gate (145): within 0.43 rig units of the true 3D slerp; from 50 ms before an edge-on step the joins move a corner 0.29 / 0.00 units where the 2D crossfade jumps 155. The 2D crossfade stays the default.
- 2026-11-20 — **Rig controls K0: the constraint fixes ([rig-controls §4.1](../design/rig-controls.md)).**
  _The bug:_ engine-rig runs one constraint per `order` value in 0..count−1, and ＋ Add IK /
  ＋ Add transform gave `order = count of their own kind`, so on `W` a new IK switched its path
  constraint `shake` off and a new transform constraint never ran. Every ＋ Add (IK, transform,
  path, physics) now claims the next free order across all four kinds, then re-packs. The re-pack
  (after an add, a delete, a rig-library import) keeps what runs: a constraint an order clash leaves
  out stays out, and the one past a deleted constraint's gap still runs (`repackConstraintOrders`,
  `constraintOrderClashes` in `view.html`); a library import runs after the host's. _🩹 Repair:_ a
  rig that opens with a clash changes nothing by itself; the amber banner names each constraint that
  never runs and why, the Constraints list tags it **⚠ never runs**, and **🩹 Repair** re-numbers the
  solve order (a left-out one right after the one it shared an order with), unsaved and undoable,
  with a notice of what moved. _The save:_ `saveRig` (every `.irig` save — the Rigger's and
  Director's rebinds) refuses a rig that **gains** a clash against the stored `.irig`, else its
  source `.json` (`gainedOrderClashes` in `riggerIrig.ts`, `422 order-clash`, naming the constraint
  and the reason); one the stored rig already has still saves. The Rigger checks the same before it
  posts. _Keying (open item 17, decision 1):_ in Animate mode a constraint's panel shows its values
  at the playhead in the open clip (the setup's before the clip's first key for it), an edit keys
  that value there and never touches the setup, and ◆ Key keys what the panel shows — all five for
  an IK (a bend − stays bend −), the six transform mixes, a path's position / spacing / mix track,
  the seven physics values (`constraintValuesAt`, `keyConstraintValues`). Targets, offsets, modes,
  `uniform` and a physics bone are greyed there (setup only); the panel follows the playhead when it
  stops. Only new keys differ. _The panel shows what the solve reads:_ a 2-bone IK softness, bend
  and stretch; a 1-bone IK compress and stretch; `uniform` added (setup only). _Found on the way:_
  ＋ Add IK always made a 1-bone chain (it compared engine-rig's `BoneData.parent`, an object, with
  bone names) — it now chains the selected bone and its parent, as its tooltip said. _Harnesses (open
  item 7):_ `ik.mjs` / `transform.mjs` add their constraint beside the rig's own at the next free
  order (and check every one still runs), pick an IK target by world distance, give a transform pair
  with no bone turned apart a 30° offset (sign-flipped under a reflected target, as the runtime
  does), and skip with a reason on a rig with nothing to measure; both run on `W` and `S` in CI
  (`RIG_EXTRA`). Gates: `rig-controls.mjs` 19 → 45 (the shipped add / repair / delete / import /
  clash reader / ◆ Keys through engine-rig; the Rigger's and the server's readers match engine-rig
  on 300 random orderings), 12 `check:rigger-writes` `order:` cases, a new browser gate
  `rig-order-browser.mjs` (22 checks: the banner, Repair, undo, the save refusal, the animate panel),
  `keydefaults.mjs` on the new ◆ Key path; 25 code and 7 harness mutants each caught. No runtime,
  irig schema or game change.

- 2026-11-20 — **Rig controls: the owner's decisions ([rig-controls §10](../design/rig-controls.md)).**
  Every recommendation taken: ◆ Key keys what the panel shows and the panel stops editing the setup
  in animate mode (closes the question in open item 17); an order clash offers 🩹 Repair; Half body
  gets IK hands (poles; chest, world and prop spaces, chest by default) and Full body IK feet in
  world space, off until a clip turns them on; the control bones ride in 2.5D P4's v3 (no v4);
  motion import stays FK with IK matched after, plus foot plant; the 2D control layer (K0, K1, C1,
  C2, K2) runs before 2.5D P3. The plan's order (design §8) and rig-2p5d §8 / §11 follow.
- 2026-11-20 — **2.5D rigs P2: the `rig3d.json` sidecar, saved with the irig.** A rig is 3D when its
  folder holds a `rig3d.json` naming it (`rig`). Schema and conversion in `src/lib/rig3d.ts`
  (strict like `readIrig`: unknown fields and wrong types refused; names checked against the irig;
  cards read from regions and mesh weights; the bake's input is the sidecar's keys plus the irig's
  2D keys on the bones the baked ones hang from, never its own last output). Every `.irig` write —
  the Rigger's save, a restore, Director's rebind — goes through `saveRig`
  (`src/lib/server/rigger3d.ts`) and `writeIrig`: the sidecar first under the ETag it was read at,
  then the `.irig` under the client's, the sidecar put back if the `.irig` loses its race (a removal
  checked first and done last); stale ETags refused before anything is baked or written; a write
  whose answer was lost but whose bytes landed counts as written. The sidecar carries a hash of its
  `.irig` (`irig`), re-marked with every `.irig` change, so a torn pair (a save mid-way or cut off)
  refuses every save (`409 rig3d-torn`) until it lands or a version is restored. Stale 3D clips are
  baked (their bones' timelines, the draw order, drawing slots' attachment keys and the followers'
  derived setup), current ones are not. A 2D edit of a baked part (or deleting / renaming a 3D clip)
  is refused with what changed (`409 baked-edited`) unless the save's `resolve` says `rebake` or
  `detach`; a tab holding an earlier bake of the clip is not an edit. The turnaround is fixed once
  set. Backups keep the sidecar as the save read it, under the same id, and retention drops both; a
  restore puts back the pair as it was (a pre-3D backup removes the sidecar); deleting `<stem>.irig`
  deletes its sidecar first; the skeleton index and bundle purge never take it for a skeleton, and a
  shared-library promotion leaves it behind. `GET /api/rigger/save` answers `rig3d: { etag, doc }`
  for P3. Today's 2D Rigger needs no change: it can edit everything the bake does not own and is
  refused, with a message it shows, when it edits a baked part. `rig2p5d.ts` gains one export
  (`bakedBonesOf`; bundle rebuilt). Gates: `check:rig3d` (59: schema refusals, irig fit, cards, the
  bake's input and where its output goes, hashing across the Rigger's load, and parity — the
  `.irig` alone, strict reader and engine-rig, within 0.45 rig units of the 3D pose with the bake's
  drawings), 50 new `check:rigger-writes` cases on the real routes, two in `check:director-adapters`
  and one in `check:shared-rig-promote`; every guard mutation-checked. The write path was reviewed
  by `pipeline-concurrency`; its findings (an undo after a write that had landed, a backup of a
  sidecar some other save wrote, a save committing against a sidecar about to be undone, a blind
  undo with no ETag, a delete undone over someone else's sidecar) are what the mark, the lost-answer
  check, backups-as-read and removal-last fix. Found by the gates: a 2D save added an empty `clips`
  to a sidecar and rewrote it; the bake's scope was passed as the clip plan. No game, `engine-rig`
  or irig schema change.
- 2026-11-20 — **Rig controls designed ([rig-controls](../design/rig-controls.md)): IK and constraints
  finished, plus a control layer.** Audit against the code: the Rigger adds, edits, keys and
  dopesheets all four constraint kinds, but the stage and the graph editor know nothing of them,
  every ◆ Key keys the setup value the panel edits (in animate mode too), compress is offered on
  two-bone IK where the runtime ignores it, and nothing exists for solve order, FK / IK, poles,
  chains past two bones, aim / orient, spaces, shapes, layers, mirror or a picker. The runtime runs
  one constraint per `order` value and none past the count; the Rigger's ＋ Add IK and ＋ Add
  transform give `order = count of their kind`, so on `W` a new IK at mix 0 switches its path
  constraint `shake` off (bones move up to 15.7 units) and a new transform constraint never runs
  (open item 22). Open item 7's `ik` / `transform` reds are harness faults except that clash. The
  design keeps the game on plain 4.2: every relation is a native constraint solved live or keys the
  Rigger writes; control shapes, roles, layers, sets, limits, limbs and the picker live in a
  `controls.json` sidecar saved through 2.5D P2's paired write and never exported; templates gain IK
  at setup mix 0; a 3D rig's IK is solved inside the bake with P4's limb solver. Proof:
  `tools/rigger-spike/rig-controls.mjs` (19 checks, `check:all`) — the order clash on `W`; an IK at
  setup mix 0 changes no FK clip (0 units, and a crossfade back ends on the FK pose); FK → IK and
  IK → FK matching (0.008 / 0.002 units across the step); a space switch through space bones (0.0085,
  then rigid on the prop); a one-bone aim (3·10⁻⁶ °); four mutants fail (wrong bend sign 70 units, no
  FK keys 54.5, no space-bone key 125, IK solved before the spaces 7.8). Its first version was
  vacuous: key times are float32, so a probe at exactly the switch time read before the step; the
  mutants caught it. Plan (§8): K0 after P2, C1 beside P4, K1 → C2 → K2 before P3, then C3 → T12a,
  and K4 (IK in 3D) → T12b (templates' IK) → K3 (foot plant) after P5; P4 is asked to carry the
  templates' control bones in its v3. No app code, game or runtime change.
- 2026-11-20 — **2.5D rigs P6: bezier key fitting ([rig-2p5d §4.4](../design/rig-2p5d.md)).** The
  bake's Douglas–Peucker over 120 Hz linear keys is replaced: from each key the next is the furthest
  check point whose run — a 4.2 bezier per channel, handles fitted by least squares to the curve as
  engine-rig plays it (nine float32 samples of the stored handles, linear between) — holds the
  tolerance; then each timeline (rotate, translate, scale, shearY) keeps only the keys it needs. The
  error is now measured against the 3D pose itself, not the floored target, so floor and reduction
  together stay within the tolerance at every check (between them the gate finds at most 0.47; P1's
  hinged clip missed by 0.53). Measured on the
  gate's seven clips, P1 → P6: key frames / bone / s crossed 39.4 → 12.5, hinged 19.5 → 7.7, calm
  3.6 → 1.6, stretch 10.1 → 3.3, curves 35.0 → 16.2, turns 3.2 → 1.6; timeline keys 2.4–4.3× fewer;
  clip JSON 27–52 % smaller, gzipped 3–42 % (crossed 37 → 22 KB); max corner error 0.45–0.47 on
  every clip (P1 0.43–0.53); bake 22–216 ms per clip, 2.1–2.3× P1's (the fitting and the per-timeline pass). Honestly: against straight runs under the same
  reduction the curves cut key frames 1.6–2.9× but roughly break even gzipped (a curved key writes
  three times the numbers) — most of the size win is the reduction itself. Found on the way: time
  handles crowding a run's end on a parent near edge-on made its child unfollowable (2.7 units off,
  thirds only now); a timeline's long run beside another's short ones peaked between checks where a
  card is thin (0.62, now bisected there). Gate 114 → 127 checks: tighter key-frame and new
  timeline-key budgets, every curve 4.2-shaped, a calm clip under a ×3 parent, and four new
  mutations that fail — straight runs only (36.3 key frames / bone / s), handles written as
  progress (125,170 units off), error measured in local space (1.19; 1.33 under the ×3 parent), a
  step written as one key (18,368). `bake2p5d`'s input and output shape are unchanged (keys now
  carry `curve`). No game, `engine-rig` or irig schema change.
- 2026-11-20 — **2.5D rigs P1: the bake as a module.** The spike's bake is now
  `apps/launcher-api/src/lib/rig2p5d.ts` (pure, typed, no runtime import), bundled for the page as
  `static/rigger/vendor/rigger-2p5d.js` (`build:rigger-2p5d`, in `check:vendored-bundles`; 21 KB,
  9 KB gzipped). Built to the owner's four decisions (design §11): orientation keys are quaternions
  (`orient`, the turn from the setup, slerped along the shorter arc with a 4.2 curve over the
  progress; `orientOf` / `anglesOf` convert to and from rotate / tilt / twist for the graph editor,
  the reading nearest the previous key); `translate` / `scale` / `depth` and a hinge's plain 2D
  `rotate` are 4.2 channels sampled exactly as engine-rig samples a timeline; a stepped key or a late
  first key is a step. The rig carries its own `tolerance` / `floor` / `hysteresis` (a bake option
  overrides) and a `turnaround`: `side` shows a front-half drawing mirrored past 90° (as a card's
  back is), `full` its back drawings. Bones with no 3D keys keep their 2D keys as written; followers
  are always baked. `rig2p5dProblems` refuses a constraint at a non-zero mix on a baked bone or a bone
  one hangs from, drawings by angle with no turnaround, a back drawing on a side turnaround (or none
  on a full one), `orient` and `rotate` on one bone, a non-normal inherit or setup shear on a baked
  chain, and malformed keys; the bake refuses the same. Faults found and fixed while porting: a
  stepped key on the dense grid filed a key read after the step before it (inner keys now lie
  strictly between a run's limit samples); steps closer than their limits were read across each
  other (now one step); a refinement key the float32 times could not place was dropped without
  reporting the run (now reported unmet); a crossfade from mid-clip spun 363° because shearY piles up
  across flips (every run between steps now starts on the angle branch nearest the setup, and each
  clip ends with its angles in (−180°, 180°]). The gate (`tools/rigger-spike/rig-2p5d.mjs`, 44 → 114
  checks) bundles the module and adds a weighted sleeve (≤ 0.41 units of its 3D skin), in-plane
  scale / translate / depth keys, eased, overshooting and stepped orientation keys (`pose3d` within
  0.001 of the gate's own sampling), both turnarounds past the side view, a per-rig tolerance,
  `orientOf` / `anglesOf`, crossfades through AnimationState (no spin, continuous from a clip's end
  or middle), a clip with no 3D keys baking to itself, and the validator. Measured: max corner error
  0.43–0.53 rig units on all seven clips; 3.6 (calm), 10.1 (stretch), 19.5 (hinged), 35.0 (curves),
  39.4 (crossed) key frames per bone per second; bake 11–160 ms per clip. Eight mutations fail, the
  first seven at the spike's own figures. Known limit (design §7): a crossfade that starts within
  milliseconds of an edge-on step jumps (56 units); baked transitions (P7) are the opt-in for that.
  The spike's `rig-2p5d-bake.mjs` is deleted. No game, `engine-rig` or irig schema change.
- 2026-11-20 — **🎥 Motion follows the performance, and shows its source behind the rig (rig
  templates T11, [§5.5–5.6](../design/rig-templates.md)).** The owner found T10's import barely
  different and not following (elbows held at their edge on 62% / 90% of frames, head turn 38%).
  Their report's "not carried" list was Half body version 1's: the rig predated T10's depth
  controls. **Only the latest built-in versions are kept now** (owner: nothing ships on the old
  ones): Bust with face 1–2, Half body 1 and Full body 1 are gone with `RIG_TEMPLATE_VERSIONS` and
  the no-depth face block; a rig naming a removed version opens with no template (no Controls; its
  keys still play); the three latest are byte-identical before and after. **Reference overlay:** the 🎥 row's
  Reference block draws the import's video (kept in the browser) or Flipbook clip under the rig in
  Animate mode at the frame under the playhead (From + playhead − the import's playhead), with
  opacity, tracked points (⦿), move / scale handles (✥, kept on the stage) and ⤢ line-up (by the
  motion map's scale and its anchored joints, or the eyes); per animation, kept for the session.
  New **From** (seconds into a video). **Cause of the elbows, measured** on Tears of Steel (CC BY)
  through the shipped bundle, keyed and posed by engine-rig: not a flip, world space, a mirror,
  units or T10 — a hanging arm's forearm bends _inward_ in the picture on 58–100% of frames, and
  the template allowed 42° that way. The elbow now reaches ±168° both ways (travel unchanged, so
  keys keep their meaning); a turn is read within one gap of its reach (held at the edge it came
  from). **Following:** head tilt solved under the body's twist and lean; sides read
  by the picture (mirrored video, turned back); twist and shrug read nothing side-on; a hand far
  from the performer's wrists (someone else's: 79% of hands on a two-person shot) keys no fingers;
  image swaps held 0.15 s (the ¾ torso flickered single frames); a turn's keys within 1°.
  **Auto-range** per group in the import row (body off by default, measured), never stretching,
  blinks (`saturate`, new contract field) and curls saturate; what it scaled is reported. Before →
  after (Half body v1): walk — left elbow clamped 80% → 0%, left forearm off the video by 21.3° /
  51.1° (median / p90) → 0.4° / 1.2°; bridge — right elbow 34% → 0%, right forearm 17.8° / 32.5°
  → 0.4° / 1.2°; NASA talking head at gains 2× — brows 29% → 4%, gaze y 30% → 4%, blinks 21% →
  2%. Depth re-checked on footage: shortening, behind and the torso turn show; nearer is subtle
  (camera cuts jump it); **head turn and nod barely show** (a talker's 10° moves the face 8 units on
  a 260-unit head, about 2.8× short of a round head) — fixing that changes travel, so it needs new
  versions (not done). §5.6 states what 2D fakes and what needs 3D. Gates: new `motion-follow.mjs`
  61 (elbows, mirroring, parent-relative, side-on, swap hold, auto-range, hand guard, all posed by
  engine-rig) and `motion-overlay-browser.mjs` 27 (overlay, sync, opacity, alignment, handles,
  session, From); `check:rig-templates` 360 (the per-version checks of the removed versions gone; a
  removed version reads as no template), rigger-writes 129, `half-body-browser` 27, motion-solve 66,
  motion-depth 116, half-body 916, face-channels 756, motion-amplitude 92; 41 mutants, all caught.
  ⏳ Owed: the owner's own clip through the overlay, on a ＋ New rig.
- 2026-11-20 — **2.5D rigs designed and proven ([rig-2p5d](../design/rig-2p5d.md)).** The owner
  found imported motion flat and rejected a 3D runtime. Design: bones carry tilt, twist and depth in
  a `rig3d.json` sidecar (not the irig: the strict reader and the rollback floor), and each clip is
  baked into rotate / translate / scale / shearY keys under `Inherit.Normal` — each bone's world 3D
  frame projected, its local = inverse(parent as played) × own — plus draw order from depth with a
  hysteresis and drawings by angle on a follower image bone. An edge-on card is floored (≤ 0.35
  units of its own art) and its flip is a step (two keys at one time). The gate
  `tools/rigger-spike/rig-2p5d.mjs` (44 checks, in `check:all`) bakes a reaching, swinging, rolling
  arm (held exactly edge-on, 12–14 crossings) and plays it through the real engine-rig: every card
  corner within 0.53 rig units of the 3D projection at 1 kHz and around every crossing; 3.6 key
  frames per bone per second for calm motion, 19.7 hinged, 39.7 with joints out of plane. Seven
  mutations each fail (no shear, local projection, no dense bake, no reduction (size), no floor, no
  step, no hysteresis). No app code changed.
- 2026-11-20 — **A malformed draw-order key no longer freezes the tab.** `faceOrderOfKey`,
  `dropSlotFromDrawOrderKey` and `reconstructDrawOrder` in `view.html` each rebuilt a key's order
  with SkeletonJson's `while (oi !== o.i)` loop: a key naming one slot twice never left it (the
  Controls panel runs it on any template with a depth control), and an offset past either end or
  onto a taken place wrote outside the order or left holes. One shared `drawOrderOfOffsets` now
  keeps a repeated slot's first offset and drops an out-of-range or colliding one, so every key
  yields each slot once. `check:rig-templates` runs the three from `view.html` in a VM with a 1 s
  limit (a repeated slot, offsets past either end, two slots on one place, and a well-formed key
  against `orderOffsets` and engine-rig) — against the old code the repeated slot times out and 9
  checks fail. It also pins the swap fallback #1802 introduced: below a control's first step,
  `swapPart` and `faceSwapPart` show that step's image (before, the key was empty), or the next
  one toward the rest when the art lacks it. 418 checks; rigger-writes 129, `face-channels` 1177,
  `half-body` 916, `motion-depth` 118, `motion-solve` 66, `motion-amplitude` 94, `delete` 387,
  `keydefaults` and `draworder` green. Not changed: engine-rig's `SkeletonJson` (`skeletonJson.ts`)
  and `SkeletonBinary` (`skeletonBinary.ts`) keep the same unbounded loop, so such a key would still
  hang the game; the save validator does not refuse one.
- 2026-11-19 — **🎥 Motion and the templates use depth (rig templates T10, [§5.4](../design/rig-templates.md)).**
  The owner found the import flat: no depth. **Measured first** on real footage through the shipped
  bundle (a NASA interview, public domain; Tears of Steel's bridge scene and walk, CC BY): the face
  matrix's yaw / pitch jitter 0.1–0.4° on 5–24° swings (the old nose-offset turn followed the 3D yaw
  at r = 0.51 on the talking head), pose world limb shortening swings 14–100× its jitter, a wrist's
  depth against the shoulders jitters 0.004–0.026 m, the shoulder line's turn under 1° on 33–101°,
  distance ~1% (face matrix 0.2%); the hand model's 3D shortening only 5–7× (so hands read the
  pose's hand points); a hand behind the body reads behind it at visibility ~0.2. **Built** (all
  ordinary keys, no game runtime change): limbs **shorten** toward their joint (scale along the
  limb, floor 0.3, the next joint brought in; each limb image on a `<slot>_image` bone so nothing
  below is squashed); a hand behind the back or the head draws its arm **behind** the torso / head
  (a new `order` control keyed as the draw order, 6 cm hysteresis, 0.15 s hold; by hand an arm holds
  to its next change across the other arm's keys); the **head turn and nod** come from the face's 3D
  pose with parallax (nose further, back hair the other way; new **Head up / down**); the body
  **turns** (¾ / side torso swaps when the art has them, **Body side-on** narrows) and comes
  **nearer** (root scale ±15%; the bust reads the face's distance). The 🎥 row has **Shorten /
  Behind / Turn / Nearer** strengths; past-the-edge depth is reported. New versions **Bust with face
  v3, Full body v2, Half body v2** (`BUST_FACE_V2`, `FULL_BODY_V1`, `HALF_BODY_V1` kept; their maps
  follow). Contract: `scaleX` drives, `order` controls, `pose` / `foreshorten` / `depth` / `turn` /
  `approach` motion entries — validator, save schema (controls up to 128), pose check and the 📐
  editor (**＋ depth**, scale X, preview) all know them. Fixed in passing: a swap whose image the art
  lacks now falls back toward its rest (a missing angry brow keyed an empty brow). The amplitude
  fixture's talk clip gained its face matrices (recaptured, every other value identical). Gates:
  new `motion-depth.mjs` 118 (fixed 3D tracks posed through engine-rig), `check:rig-templates` 400,
  `motion-solve` 66, `half-body` 916, `face-channels` 1177, `motion-amplitude` 94 (head turn now 8.0
  units on the talking head, was 3.6), `half-body-browser` 27 (depth row and import), rigger-writes
  129; 47 mutants, all caught. ⏳ Owed: depth on a real performance in the authed Rigger, and ¾ /
  side torso art. 2D still can't show a full turnaround without back-view art, a hand crossing the
  other arm, or the near hand drawn larger. Pre-existing: `face-motion-browser.mjs`'s video step
  times out on Windows.
- 2026-11-19 — **Half body template: torso, arms, every finger, hand capture and the shared face
  (rig templates T9).** `HALF_BODY` (`half-body`) in ＋ New rig: root → hip → spine → chest → neck
  → head, per side clavicle → upper arm → forearm → hand, per hand thumb, index, middle, ring and
  pinky at three joints each, and **Bust with face's face block** on the head (`faceBlock('head')`,
  `rigTemplateFace.ts`, taken whole: same bones, images, controls and motion map, so face art, face
  clips, lip-sync and face imports carry between the two); 71 bones. **Hands:** one image per finger
  segment, curled by scale Y along the finger (reads as closing toward or away from the viewer at
  slot size), plus drawn poses `hand_*_open/_fist/_point/_thumbs_up` as swaps on the hand slot that
  hide the 15 segment images (`hides`); a pose the art lacks falls back to the finger rig, and art
  with no segments works with `hand_*` as the whole hand. A mesh weighted to finger bones was not
  chosen: it needs per-character weighting and bleeds between touching fingers. **Draw order:** the
  face after the head and ears, under both arms, so a raised hand covers it. **57 controls**: the
  face's (head tilt and turn among them; Half body's own tilt was dropped for the block's), lean,
  twist, breath, head nod; per side shrug, raise, reach, elbow, wrist, pose, curl-all, thumb, four
  finger curls, spread; **curl-all** is a new control kind that keys other controls (`sets`).
  **Eight starter clips** (`idle`, `wave`, `point`, `thumbs_up`, `fist_pump`, `celebrate`,
  `win_small`, `win_big`), each keying the pose and the fingers together, with the face to match.
  **🎥 Motion** tracks the face, the body and the hands in one pass, the hands with MediaPipe
  **Hand Landmarker** (model card read 2026-11-19: Apache-2.0, covers detector + landmarks;
  `hand_landmarker.task` float16 v1, 7.8 MB, committed beside the other two): curls from 3D joint
  flexion, thumb, spread; hands to the nearer body wrist (`src/lib/rigMotionHand.ts`); head tilt from
  the face only. Validator, zod schema, pose check, 📐 editor (carries / previews `sets` and `hides`)
  all know the two new fields. Gates: `check:rig-templates` 307, `check:rigger-writes` 129 (+1, a
  half-body upload), new `tools/rigger-spike/half-body.mjs` 768 (every control, every clip on three
  kinds of art, finger solve from fixed hand fixtures, the face posed as on the bust, mouth /
  lip-sync / talk / blink, one face + body + hands solve) and `half-body-browser.mjs` 21 (real face,
  pose and hand models load and run, the face row, import, sliders, 📐 preview). 67 mutants, all
  caught. ⏳ Owed: a real hand video, real half-body art in the authed Rigger. Pre-existing:
  `face-motion-browser.mjs`'s video step times out on Windows on `main` too.
- 2026-11-19 — **🎥 Motion reads clearly, and Bust with face v2 has a full face.** The owner found
  motion import weak ("movements barely caught", too few face bones). Measured stage by stage on
  real footage (a NASA interview, public domain; Tears of Steel, CC BY) through MediaPipe, the
  solve, the page's keying and engine-rig: smoothing and key reduction lost under 5%; the motion
  was lost at both ends: no neutral calibration (a Tears of Steel actor's eyelids half-closed or
  closed on every frame, tilt pinned at its edge on 99%), mouth shapes placed for shouting (image at
  rest on 72–100% of talking frames), and v1's travel (a talking jaw 3.1 rig units p5–p95, brows
  6.8, gaze 5.2 on a 300-unit head). **Solve** (`src/lib/rigMotion.ts`): every face reading is
  taken against the performer's **neutral** (the first second, or ±0.25 s around an author-chosen
  **Neutral at** moment); a **gain per group** (mouth, eyes, brows, gaze, head) in the import row
  replaces the raw-score strength; a forward-backward **One-Euro** filter replaces the Gaussian;
  key reduction keeps every **turning point**; the clip report counts only the far edge;
  `MotionOptions.trace` returns every stage. **Face block** (`src/lib/server/rigTemplateFace.ts`,
  `faceBlock(head)`, for the half-body template too): bones for mouth corners, both lips, jaw
  sideways, cheeks, upper lids (following the gaze) and lower lids, inner and outer brows, the
  nose; 16 new controls (`smile_*`, `stretch_*`, `lip_upper`, `lip_lower`, `jaw_side`, `sneer`,
  `cheek_*`, `puff`, `squint_*`, `brow_in_*`, `brow_out_*`), every one mapped from the 52
  blendshapes; about 2× v1's travel. Bones, not deform keys: brows and mouths are **weighted
  meshes** (`RigTemplatePart.bend`), so controls never fight over a deform timeline and the
  weights carry across mouth swaps. Mouth shapes set corners and lips (`shapes.pose`) for talk,
  lip-sync and starter clips; new `sad` and `angry` clips. **Versions:** bust-face is v2; v1 is
  kept (`BUST_FACE_V1`) and a rig opens with the version it was made from (`rigTemplateById(id,
version)`), so v1 rigs keep their controls and take only the better motion map. After, on the
  same 16 s: jaw 9.9 (peak 21), brows 21, gaze 9.5, corners 7, lips 8, upper lids 34, mouth off
  rest 36%, every blink closed, eyes open at rest; a v1 rig gets jaw 5.8, brows 10.6. Gates: new
  `motion-amplitude.mjs` 88/88 over real landmark data (`motion-amplitude.fixture.json`, no
  network); `motion-solve.mjs` 62 (was 53), `face-channels.mjs` 706 (was 572),
  `check:rig-templates` 191 (was 148), `check:rigger-writes` 128, `template-art.mjs` 114 (meshes
  measured; `bust-face.json` regenerated, the cutter's test passes); 22 planted mutants each turn a
  gate red. `face-motion-browser.mjs` passes up to its recorded-video step, which times out on this
  Windows machine on main too ("this browser cannot read that video"). ⏳ Not tried in the authed
  Rigger on real art, and not on the owner's own clip.
- 2026-11-18 — **📐 Save as template (rig templates T8).** Any open rig becomes a shared rig
  template that then works like `bust-face` and `full-body`: ＋ New rig (parts attach by name,
  missing ones listed), the Controls section, 🎬 starter animations, 🎤 lip-sync when it has a
  mouth-shapes control with a lip-sync map, 🎥 motion when it carries a tracking map. Design in
  [rig-templates §7](../design/rig-templates.md). **Store:** R2,
  `_shared/rig-templates/<id>/v<n>.json` (create-only, never rewritten) + `<id>/head.json`, moved
  under the caller's precondition; no index object (`rigTemplateStore.ts`). A rig keeps the version
  it was made from (`template.json` `{id, version}`); a deleted template's rigs keep their keys and
  lose only the Controls section. **Derivation is server-side** (`rigTemplateFromRig.ts`): bones
  with setup rotation / length / scale, slots with blend and colour, default-skin images as parts
  with their placement on the bone; a mesh becomes an image part, a clipping / path / point / box is
  left out, and the author is told what was not carried. **Starter clips are the rig's own
  animations as timelines** (`clip.animation`), checked to name only the template's bones, slots
  and parts; deform, constraint and event timelines are refused. **Every save** runs a strict zod
  parse (`rigTemplateSchema.ts`), `rigTemplateProblem`, and `rigTemplateSaveProblem`
  (`rigTemplateCheck.ts`): a rig made from it, with every part and with only the needed ones, saves
  as an irig and poses every control at min / rest / max and every clip at start / middle / end
  under engine-rig. Routes: `POST /api/rigger/templates/save`, `POST /api/rigger/templates/delete`;
  `GET /api/rigger/templates` and `/api/rigger/template` serve both kinds through one summary
  (`origin`, `saved`). Page: the 📐 modal (Parts, Controls editor with live preview, Starter
  animations, Shared templates); a carried motion map keeps only the controls still there, and body
  motion on a bone turned in the setup pose is refused (the solve reads unturned directions). Gates:
  `check:rig-templates` 148 (was 74), `check:rigger-writes` 127 (was 101: create, taken name,
  version, stale confirm, refusals, list, a New rig from a saved template, the version a rig
  remembers, two racing creates, an orphan stepped over, delete, a half-done delete),
  `face-channels.mjs` 399 (a saved template's controls and own clip pose under engine-rig) and the
  new `template-save-browser.mjs` 20/20; all 31 planted mutants caught (the first run missed 7,
  each closed with a check). Not built: authoring a NEW motion map in the page (carried
  only), and other skins / constraints / events in a template.
- 2026-11-17 — **Motion import: the review's remaining nits.** One import at a time
  (`faceMotionBusy` in `view.html`): a panel re-rendered mid-import keeps 🎥 Key at playhead off and
  a second click starts nothing, where two `track()` loops used to interleave on one VIDEO-mode
  tracker. Frame sources have `close()`, which `track()` always calls and which runs when a source
  fails to build, so a video's object URL and a clip's sheet `ImageBitmap`s are freed whatever the
  outcome. `faceKeyMotion` keeps the curve of an axis no imported channel writes on a shared
  translate / scale timeline (gaze y under a gaze-x-only import), where it used to clear it. The solve
  groups channels sharing key times through every timeline they reach, so three or more chained
  channels key together (it was one pairwise pass). Gates: `motion-solve.mjs` 53/53 and
  `face-motion-browser.mjs` 32/32, each new check red on the code before.
- 2026-11-17 — **Body motion: a child is solved against its parent's held value.** `bodySeries`
  (`src/lib/rigMotion.ts`) solved frame by frame and carried only the parents solved on that frame,
  so where a parent was a gap (hips or a shoulder under `minVisibility`) the child was solved as if
  the parent were at rest, while `fillGaps` then held the parent: the posed arm jumped by the lean,
  or the forearm by the whole upper-arm angle. It now solves entry by entry, parents first, against
  each parent's gap-filled series. Guarded by two `motion-solve.mjs` checks (50/50), red before the
  fix: a 15° lean with the hips out of sight for four frames (arm −164.7° → −152.0°), and a raised
  arm with the shoulder out of sight (forearm 178.7° → 100.3°).
- 2026-11-17 — **The motion import sends nothing off-site, and MediaPipe's licence ships with it.**
  `@mediapipe/tasks-vision` 1.2.0 builds a usage logger into every landmarker that POSTs usage stats
  to `odml.pa.googleapis.com` every 60 s, with no option to turn it off. `vite.rigger-motion.config.ts`
  now swaps that class at build time for one that starts failed (its callers queue nothing; it has
  no timer and no sender). The swap matches the pinned 1.2.0 source and fails the build if it stops
  matching, so an upgrade cannot quietly bring the logger back. `check:vendored-bundles` also fails
  if `rigger-motion.js` names any `http(s)://` address (red on the previous bundle, which named only
  the logger's). Apache-2.0 §4: `static/rigger/vendor/mediapipe/LICENSE` (verbatim) and `NOTICE`
  (what is redistributed, and that the bundle is modified), plus a banner in the bundle.
- 2026-11-17 — **Rig templates T5 + T7b: motion from a Flipbook clip or a video.** The Controls
  section's **🎥 Motion** keys the face (bust-face) or the body (full-body) from a performance at the
  playhead, one undo step. Tracker: **MediaPipe** Face Landmarker + Pose Landmarker, in the browser
  on the CPU (`src/rigger-motion/main.ts` → committed `static/rigger/vendor/rigger-motion.js`,
  `build:rigger-motion`, in `check:vendored-bundles`); a video is read from the picked file, never
  uploaded. Licences: every MediaPipe model card says Apache-2.0 (BlazeFace, Face Mesh V2,
  Blendshape V2, BlazePose GHUM 3D) and so does `@mediapipe/tasks-vision` (pinned 1.2.0, dev dep).
  DWPose was refused: its `dw-ll_ucoco` weights are trained on UBody, non-commercial research only
  (RTMW too). Hosting: the two `.task` models are committed in `static/rigger/vendor/mediapipe/`
  (13 MB); the 14 MB SIMD WASM is copied there from the pinned package by
  `scripts/copy-mediapipe-wasm.mjs` in `predev` / `prebuild` (gitignored), so no CDN at run time and
  no binary churn in git. Solve: `src/lib/rigMotion.ts` (pure) turns the track into channel keys;
  the mapping is template data (`motion` on `BUST_FACE` / `FULL_BODY`, `RigMotionMap`), checked by
  `rigTemplateProblem` (channels, blendshape names, point indices, parents before children, a
  rotate the channel really drives, the root axis). Face: blendshapes → mouth shape (nearest, held
  80 ms) + jaw + blinks + brows (against the performer's median) + gaze; eye corners → tilt, nose →
  turn. Body: each bone along its two points less its parents' carried turn; hips → root, scaled by
  the torso; ears closer than 12% of the torso are a gap. Clamped to each channel's range (the share
  past it is reported), Gaussian-smoothed, RDP-reduced to 2% of the range plus every swap frame;
  channels sharing a bone timeline are keyed at the same times. New `move` control (root x) on Full
  body. The page writes through `faceKeyMotion` (replaces the imported channels' keys under the
  performance; a mouth keys only its image when the jaw is imported too) and lists what did not carry
  over (untracked frames, past-range controls, the template's `motion.cannot`). Face **strength**
  1× / 1.5× / 2× for drawn sources. Gates: `tools/rigger-spike/motion-solve.mjs` 48 (fixed face and
  pose tracks → keys → engine-rig poses: blink, wink side, mouth + video jaw, one-frame flicker,
  brow swap on its crossing, tilt, turn, gaze x/y, arm raise with a straight elbow, step, move + hop,
  side-on ears, low-visibility gap, past-range arm, key reduction, keys replaced under the import);
  `face-motion-browser.mjs` 27 (the real MediaPipe load on blank frames, clip frames from two sheets
  at their untrimmed size and the clip's rate, a recorded video at the chosen rate, one undo, the
  report, the strength option, no button on a rig without a motion map); `check:rig-templates` 73
  (+15 motion-map refusals); `face-channels.mjs` 361. Mutation-checked: 23 solve / validator / keying
  mutations and 4 page / bundle mutations each turn a gate red. **Real footage, by hand** (not a
  gate; numbers in the design §5.3): filmed face 271/288 frames, filmed walk 384/384, Sintel's
  stylised 3D face 69/144 and 36/192, Pepper (2D cartoon) 25/25 front, ¾ and line art, 0/25 in
  profile, tilt within ~2–4°; drawn closed eyes / open mouth score ~40% of a filmed face's.
- 2026-11-17 — **Rig templates T4: lip-sync from audio.** The Controls section's **🎤 Lip-sync** (bust-face) keys
  the mouth and jaw from a voice line at the playhead. Voice lines are uploaded with a presigned PUT
  to `<client>/<project>/voices/` (`SUB.voices`, `riggerVoice.ts`, `GET|POST /api/rigger/voice`).
  They are authoring-only: no export, bake or pull touches them. `POST /api/rigger/lipsync`
  decodes the line to 16 kHz mono WAV (`decodeToMonoWav`, ffmpeg-static) and forwards it with an
  `api` launch token to atlas-tool `POST /lipsync` (`lipsync.py`). That runs Rhubarb Lip Sync
  1.14.0, installed by `rhubarb_install.py` (pinned SHA-256; MIT, bundled models BSD-style, licence
  notes in rig-templates §5.2). The cues come back as Rhubarb letters. The template maps each to an
  image (`shapes.lipsync`; `rigTemplateProblem` requires all nine letters on the mouth slot). The page
  keys them with `faceKeyLipSync` through `faceKeyShape`, inside one `historyStep`. Gates:
  `test_lipsync.py` (17: refusals, the command built, cue checks, the real binary when
  `RHUBARB_BIN` is set); `check:rig-templates` +3; `face-channels.mjs` +60 ( Rhubarb's real
  answer for a spoken line, posed under engine-rig, replacing only mouth/jaw keys under the line,
  ending on rest, the fallback on required-only art); `face-lipsync-browser.mjs` (new, 14: the real
  page against a fake API — upload presign + PUT, the request, the keys, one undo step, playback).
  Mutation-checked: 6/6 on the helper and the map, 5/5 on the page. Checked locally: an mp3 runs
  through `decodeToMonoWav` and the real Rhubarb (Windows build) and gives 31 cues for a 6.7 s line
  in about 4 s. Not yet run on Railway.
- 2026-11-17 — **Rig templates T6: art for a Bust-with-face character (tools built, real run
  owed).** Two bundled Atlas Maker blueprints, both Apache-2.0 end to end: `qwen_bust_face`
  (Qwen-Image + 8-step Lightning, square 1024, front view on plain white) and
  `qwen_bust_face_variant` (Qwen-Image-Edit-2509 on the neutral as reference, ComfyUI's own 2509
  wiring at 20 steps / CFG 2.5). Twelve edit passes: eight mouth shapes, both eyes half / closed,
  both brows up / angry (one pass per pair, split per side by the cutter, because asking the model
  for one side is unreliable); `py rig_parts.py --prompts` prints them. The cutter
  (`services/atlas-tool/rig_parts.py`, Pillow only) aligns each variant to the neutral (a coarse
  then full-size shift search), diffs them, keeps the connected change where the feature lives
  (mouth below and between the eyes, brows above), and gives every variant of a feature ONE
  footprint (the union of their changes, padded and feathered) so any shape covers any other when
  the Rigger swaps them. A part is a **patch**: the feature plus the skin around it, cut from the
  variant; the neutral through the same footprint is `mouth_rest` / `brow_*_neutral`. `head` is
  everything above the neck's narrowest row, `body` everything below; ears, hair, nose, eye whites
  and pupils stay painted into the head (all optional, so ＋ New rig lists them missing, and gaze
  has no pupils to move). `_l` is the **picture's** left (the template's `eye_l` bone is at −x).
  **Found on the way:** `templateRig` centres every image on its slot's bone with no offset, so a
  plain crop would stack on the bones. The cutter writes each part on a canvas centred on its
  bone's position mapped into the picture, at a scale that puts the eyes on the eye bones, so the
  art lands where the neutral had it (a packer trim keeps it there: offsets carry the untrimmed
  canvas). The bone positions come from `services/atlas-tool/rig_templates/bust-face.json`,
  generated from the TypeScript template by `tools/rigger-spike/template-art.mjs --write`. The
  eye fit costs resolution: a 1024 picture whose eyes are ~300 px apart comes out about 0.3×,
  because the template's eyes are 90 units apart and a part's size is its pixel size. Gates:
  `test_rig_parts.py` 32 (a drawn face, shifted variants, a drifted edit: names, sides,
  footprints, neutral + patches rebuilds each variant, every part on its bone),
  `template-art.mjs` 96 (the JSON in step with the template; every part drawn centred on its bone,
  image-up = rig-up, trimmed or not; `--parts <dir>` checks a real cutter output through
  engine-rig), `test_blueprint_cards.py` (both cards against their blueprints). **The uncertain
  step is still unmeasured on real output:** every check is on drawn art. What will decide it:
  how much Qwen-Image-Edit moves outside the feature (`parts.json` → `variants.*.outside_feature`;
  above 5 % the cutter warns), and whether the threshold (36) separates a redrawn line from noise.
- 2026-11-17 — **Rig templates T7: the Full body template.** `FULL_BODY` (`full-body`) in
  `rigTemplates.ts`, offered in ＋ New rig from `RIG_TEMPLATES`: root → hip → spine → chest → neck →
  head, upper arm / lower arm / hand and thigh / shin / foot per side. Parts per segment; the hands
  swap `hand_*_open` (needed) / `_fist` / `_point`; needed = torso, head, every limb segment and
  the open hands. Channels: lean, hop, raise arm / bend elbow / hand pose / step leg / bend knee
  per side, head tilt / nod, breath. Clips: `idle` (4 s), `celebrate` (2 s), `win_small`,
  `win_big` (3 s), `walk` (1 s loop through the rest pose). **No IK**: a constraint at full mix
  overrides the rotation keys the channels write, so the clips would not move the legs; a
  planted-foot crouch needs it and waits for T7b. New validator rule: two channels may not drive
  the same bone property (a key is the channel's absolute value, so the second would overwrite the
  first). The outline section is now **Controls** (was Face); Blink / Idle blinks show only when the
  template has blink channels. Gates: `face-channels.mjs` 295 (+107: every channel of both
  templates round-trips and poses; every clip of both starts and ends at rest — every driven bone at
  setup, every swap / shape slot on its rest image — on full and needed-only art; arms, hop, walk,
  fist and the missing-fist fallback under engine-rig), `check:rig-templates` 55 (+6),
  `check:rigger-writes` 101 (+1: a full-body upload). Mutation-checked: clips not closed at rest,
  a walk ending on a bent knee, two channels on one bone, the fist needed instead of the open hand,
  full body dropped from the list — each turns a gate red.
- 2026-11-17 — **Rig templates T3: starter animations.** A template carries `clips`: channel keys
  (`[time, channel, value]`), built in `rigTemplates.ts` so every channel a clip touches starts and
  ends at rest. `bust-face` has `idle` (4 s), `blink`, `talk` (2 s, opens on rest), `happy`,
  `surprised`, `win_small`, `win_big`; `rigTemplateProblem` refuses a clip keying a missing
  channel, a value out of range, a shape from another slot, a time past its end or a duplicate name.
  The Face section's **🎬 Starter animations** writes them through the same `face*` channel code
  (`faceAddStarterClips`), keeping any animation of the same name. A mouth shape the rig lacks now
  falls back to the one it has with the nearest jaw opening (`faceKeyShape`), so a clip never
  names a missing image. Gates: `face-channels.mjs` 188 (+78: every clip on full and required-only
  art lasts its length and starts/ends at rest under engine-rig; the fallback; no overwrite),
  `check:rig-templates` 34 (+6). Mutation-checked (no fallback → 3 red; no end keys → 31 red).
  Found on the way: engine-rig stores key times as float32, so a check sampling a finished clip at
  exactly its length reads the key before the last; the game clamps to the stored end and is right.
- 2026-11-17 — **Rig templates T2: the Face section.** A template now carries face `channels`
  (`rigTemplates.ts`): drives (a bone's x / y / rotate / scaleY as `value × per` from setup) and
  swaps (a slot's image by value step), or `shapes` for the mouth (part → jaw opening, the talk
  order, the rest shape). `rigTemplateProblem` checks them; `GET /api/rigger/template?dir=` returns
  the open rig's template from its `template.json`. In `view.html` the `face*` helpers write ordinary
  keys into the current animation (a translate / scale key keeps its other axis; a swap step whose
  image the rig lacks is skipped, never keyed) through one funnel (`faceEdit`: Animate mode,
  `ensureCurAnim`, `markDirty` → undo); the panel is sliders + mouth buttons + Blink / Idle blinks /
  Talk 2 s, synced to the playhead each frame. Gates: `tools/rigger-spike/face-channels.mjs` (110:
  the shipped helpers on a real `bust-face` rig, every result posed through engine-rig's loader and
  AnimationState), `check:rig-templates` (+9: bad channels refused, the sidecar reader). Both
  mutation-checked. The panel was driven in the browser pane over the shipped code with a real
  template rig (Talk, Blink with a missing half eyelid, the Animate-off refusal); not yet in the
  authed Rigger.
- 2026-11-17 — **Rig templates T1: Bust with face in ＋ New rig.** `src/lib/server/rigTemplates.ts`
  holds the template (bones, draw order, parts with needed/optional) and makes the rig over the
  art's regions: a part whose image exists attaches at its untrimmed size, a missing one is left
  out and reported, since the runtime throws on an attachment its atlas lacks. `new` and `upload`
  take `templateId`, write `template.json` beside the `.irig` and answer the missing parts;
  `GET /api/rigger/templates` lists them for the Apply dropdown, and a popup names what the art
  lacked. The template link is a bundle sidecar, not an irig field: `readIrig` refuses unknown
  fields, so a published runtime would refuse every template rig. Also fixed: the delete counted
  `source.json` / `text.json` as skeletons, so a rig made from an atlas never had its folder
  purged. Gates: `check:rig-templates` (template well-formed; full, required-only and no art each
  pass `irigDocProblem` and load, pose and measure under `engine-rig` with only that art's
  regions), `check:rigger-writes` (+6: real routes), `tools/rigger-spike/new-rig-template.mjs`
  (every inline script of `view.html` parses; the Apply choice and the popup). Each guard was
  mutation-checked.
- 2026-11-16 — **Rig templates designed** ([rig-templates](../design/rig-templates.md)): a template
  = a library rig + a versioned parts/channels contract + a `template` field on the rig. The
  bust-with-face skeleton, part and mouth-shape set, face channels (written as ordinary timelines,
  so no runtime change), the three motion sources (Face panel, audio lip-sync, DWPose face
  tracking) and build plan T1–T7. Docs only.
- 2026-11-12 — **A 3.8 export imports too (upgraded to 4.2 on the way in).** `spine38Upgrade.ts`
  rewrites a 3.8 skeleton into the 4.2 format before the import's irig conversion: bone `transform`
  → `inherit`, constraint mixes (`rotateMix` → `mixRotate`, `translateMix` → `mixX`, …), linked-mesh
  `deform` → `timelines`, slot `color` / `twoColor` keys → `rgba` / `rgba2`, rotate `angle` →
  `value` unwrapped by whole turns (3.8 rotated between keys the short way round, 4.x does not),
  path `position` / `spacing` keys → `value`, animation `deform` → `attachments.….deform`, and every
  curve from one normalised Bézier shared by the key's values to one absolute Bézier per value. The
  atlas needs nothing (the reader reads the 3.x region fields). `importSkeleton` upgrades a 3.8
  export; the Rigger asks `/api/rigger/import/upgrade` for the 4.2 skeleton so its own loader checks
  the result before anything is written. Exports older than 3.8 are still refused. Gate:
  `scripts/spine38-upgrade.fixture.ts` poses the upgraded file in `engine-rig` against an
  independent 3.8 evaluator written from the 3.8 runtime's rules (exact Bézier solve) for every
  converted timeline kind, within 5% of a key step (the runtime's curve sampling; 8 mutants of the
  upgrader land at 44% and above); `SPINE38_DIR=<folder>` runs it over real exports too. Run
  against the reference runtime's nine 3.8 example rigs: all pass, worst 3.2% (a near-vertical curve
  start); against the same rigs' 4.2 re-exports, 121 of 178 unchanged curve segments match Spine's
  own conversion to 0.01 and all 1,679 comparable rotate key values match it exactly (the rest were
  re-edited in 4.x). Not tried on the owner's own 3.8 rig yet (`DarkAssassin.json`). Launcher
  deploy, not a runtime release.
- 2026-11-12 — **Import an exported rig as a new `.irig`.** ＋ New rig → _or import an exported
  rig_ takes a skeleton (4.x `.json`, or an `.irig`), its `.atlas` and the atlas's page images.
  The browser checks it first (binary `.skel`, 3.x exports, missing pages, pages outside the
  atlas's folder, and a parse through the Rigger's own tolerant loader). `/api/rigger/import`
  converts it (`importSkeleton` in `riggerImport.ts`: irig v1 through `asIrigOrSpine42`, the
  new-rig rule, then `irigDocProblem`), claims `<name>.irig` and presigns a PUT for each page;
  `/api/rigger/import/finish` checks the pages landed, writes `<name>.atlas` as a create-only
  write (it can never replace an existing rig's atlas) and reindexes. An import abandoned before
  finish leaves only the claim and pages, which `reclaimAbandonedClaims` frees after 10 minutes.
  Every `.json` export in the repo with an `.atlas` beside it converts to irig v1 (68), except a
  parity fixture whose page sits in another folder (refused, by design). Gates: 17 import checks
  in `check-rigger-writes.ts` (2 mutants caught). Not live-verified against R2: the browser flow
  ran against stubbed routes with a real 4.1 export. Launcher deploy, not a runtime release.
- 2026-11-09 — **irig v1, Phase 5: every project rig on R2 is irig v1** (owner approved the write).
  `r2-migrate-irig.ts --write` wrote all 246 project rigs through the save's `writeIrig`, each
  with its 4.2 file in the rig's 🕘 History; a dry run after it reports 246 `already`. Not written,
  by design: the `_shared/spines/` library (3) and one `test_server/` published copy. 2 written
  rigs (`borut/hotfruits` `R_AnticipationColumn`, `R_HoefIjzer`) have no atlas and were already
  missing from that project's index; they still are.
- 2026-11-09 — **irig v1, Phase 5: the R2 migration, dry run** ([irig-format](../design/irig-format.md)
  §6). `scripts/r2-migrate-irig.ts` (`irigMigration.ts`) gives every `.irig` a verdict and, with
  `--write`, upgrades only rigs whose import drops nothing the reader reads and whose
  `skeletonDataSnapshot` (moved into `engine-rig`) is unchanged, through the save's `writeIrig`.
  **Bug found by the dry run:** keying "no attachment" in the Rigger wrote `"name": null`, which
  the strict reader refuses, so on a v1 rig that edit broke (since Phase 3); 22 R2 rigs carried such
  keys from exports. The Rigger now writes no name, and the importer maps `null` to no name (the
  4.2 reader reads both as no attachment). Second dry run: 250 of 250 `upgrade`, none dropping a
  key; nothing written. Gates: 4 migration checks in `check-rigger-writes.ts` (2 mutants caught),
  a null-name check in `irig.fixture.ts`, a "key no attachment" step in `rig-undo.mjs` (fails
  `--irig` with the old Rigger line); a schema mutant dropping bone `x` turns a verdict to
  `poses-differ`. Engine change, so this merge is a runtime release.
- 2026-11-09 — **irig v1, Phase 4a: a save imports a 4.2 rig** ([irig-format](../design/irig-format.md)
  §6). `/api/rigger/save` and Director's `rigger.rebind_attachments` store a 4.2 skeleton as irig v1
  through `asIrigDocument` (`riggerIrig.ts`), the rule new rigs already use: imported when the
  import only drops keys the 4.2 reader ignores, kept 4.2 when it would change a value. The planned
  load-side adapter was not needed: Phase 3's `--irig` runs show the Rigger edits v1 as it is. The
  "text and origin sidecars fold in" line was wrong and is gone: Phase 0 kept both as sidecars.
  Gates: 2 new checks in `check-rigger-writes.ts`, 1 in `check-director-adapters.ts` (3 mutants
  caught). No engine package changed, so this merge is a launcher deploy, not a runtime release.
- 2026-11-08 — **irig v1, Phase 3: new rigs write irig v1** ([irig-format](../design/irig-format.md)
  §6). `/api/rigger/new` and `/api/rigger/upload` write v1; a 4.2 library rig applied at creation
  is imported unless the import would change a value, and then stays 4.2. The rig index lists a v1
  file with no header (`irig 1`). Two Rigger writes the strict reader refuses, found before the
  first v1 file: the header's `iwLockBounds` (now an irig field) and the text panel's linked-mesh
  `deform: true` (now the 4.2 key `timelines`, same meaning). `rig-undo.mjs` and
  `rigtext-panel.mjs` gained an `--irig` run in check:all (the text panel failed it before the fix).
  The runtime rollback floor: releases record `rigReader` (`IRIG_SCHEMA_REVISION`, now 3), and
  `runtime-pointer.mjs` refuses a release reading less than `main`'s; every earlier release is
  below it. Gates: 6 new checks in `check-rigger-writes.ts` (4 mutants caught),
  `runtime-releases.fixture.ts`, the schema-revision check in `irig.fixture.ts`. Engine change, so
  this merge is a runtime release.
- 2026-11-08 — **irig v1, Phase 2: server consumers read irig v1**
  ([irig-format](../design/irig-format.md) §6). `irigDocProblem` checks a stamped document with
  `readIrig` before its reference checks, so the Rigger save, the backup restore, the rig library
  save and Director's rig writes refuse what a game would refuse at load. The rig library save no
  longer stamps a 4.2 `spine` header on an irig document. `saved_by` is now an irig field, since
  Director stamps it on every rig it writes and the reader refuses unknown keys; that makes this an
  engine change (runtime release), so the rollback floor moves to this release. The vendored WebGL
  bundle is rebuilt. Gate: 10 new checks in `check-rigger-writes.ts` (a mutant that skips the
  `readIrig` check fails 4). Nothing writes v1 yet.
- 2026-11-03 — **irig v1, Phase 1: the runtime reads irig v1**
  ([irig-format](../design/irig-format.md) §6). `SkeletonJson.readSkeletonData` recognises the
  `irig` stamp, checks the document with `readIrig` and reads it with the same walk (v1 keeps every
  4.2 field under its 4.2 name), taking the version from `importedFrom`; so every game, tool and
  the vendored WebGL bundle (rebuilt) reads irig with no change of its own. The `.irig` asset loader
  accepts a stamped document with no header. 4.2 files keep their direct path: the importer is
  stricter than the 4.2 reader (it drops a wrong-typed value the reader coerces), so 4.2 files are
  not imported at load before Phase 5. Gate: all 33 distinct repo rigs read as irig into the same
  `SkeletonData` as their 4.2 file; a newer version, an unknown key and a wrong-typed value are
  refused at load (a mutant that skips the check fails all three). Nothing writes v1 yet.
- 2026-11-03 — **irig v1, Phase 0: the schema and the round-trip gate**
  ([irig-format](../design/irig-format.md) §6). `packages/engine-rig/src/irig/`: `schema.ts` is the
  v1 schema as data (4.2 meaning field for field, plus `pivot` and the event `fx` / `flipbook`
  bindings), and the TypeScript types are inferred from it; `irig.ts` has `importSpine42Json` (keeps
  what the 4.2 reader reads, reports the rest), `readIrig` (strict), `writeIrig` and the internal
  `exportSpine42Json`. Nothing calls them yet: no consumer, no runtime path. `irig.fixture.ts`
  (`check:all`): all 33 distinct repo skeletons import losing only 100 bones' 4.1-era `transform`,
  survive write → read, export back to the original key for key, and read through `SkeletonJson`
  into identical `SkeletonData`; a rig with every extension keeps them all; the reader refuses a
  newer version, a 4.2 file, unknown keys and wrong types. A planted mutant (blend dropped and
  wrongly allow-listed) fails 38 checks. `engine-rig` gained `@types/node` for the fixture, as
  `engine-shadergraph` has.
- 2026-11-02 — **Design proposal: `.irig` as our own format** ([irig-format](../design/irig-format.md)).
  The runtime has been ours since Phase 6, but the file is still 4.2-format JSON, so our
  extensions live as inline keys the runtime discards, a naming convention and sidecars. The
  proposal: a typed `IrigDoc` in `engine-rig`, irig v1 = 4.2 semantics plus those extensions,
  a 4.2 importer (import only, owner 2026-11-02), shipped reader-first so no runtime release or rollback
  can meet a file it cannot read. Not built; open item 18.
- 2026-10-27 — **Ask the AI on the bar.** `view.html` loads the shared window `/shared/ask-ai.js`
  (with the deploy's `?v=`) and mounts it before Report bug; it asks `/api/ask-ai` on the session.
  See [launcher status](launcher.md) (Ask the AI).

Detail for every entry below from 2026-07-16 on is in [rigger-history.md](rigger-history.md).

- 2026-10-20 — **A key that leaves a value at its default previews as the game plays it.** Rig
  JSON omits a key's value when it equals the default, and the desktop editor's rigs do (556 of the
  anticipation rig's 1,483 scale keys). The Rigger read every omitted value as 0, or as the
  constraint's setup value. Not every default is 0:
  scale is 1, IK mix is 1, and transform and path mixes are 1, with mixY taken from mixX and
  mixScaleY from mixScaleX. So `anticipation1_intro`'s `glow` previewed at scaleY 0 for the whole
  clip while the game played 1. That affected the animate preview, the graph's curves, dots and
  range, the easing presets and the constraint posing. `fillKeyDefaults` now writes engine-rig's
  defaults (`KEY_DEFAULTS`) into every key once, at open, clip import and rig-library merge,
  alongside `normalizeKeyTimes` (`normalizeKeys`). ◆ Key IK writes all five IK fields, and the IK
  preview now steps compress / stretch too. Before its first key, a constraint track now holds the
  setup values, as the runtime does; the filled first key would otherwise have shown there. A save
  of a desktop rig now writes those defaults out (larger file, same playback). Gates:
  `tools/rigger-spike/keydefaults.mjs` (in `check:all`) and `graphcurve.mjs` (a second bone with
  omitted values). The new spike checks the table against a hand-written list of the fields
  engine-rig reads, and checks the three load paths call `normalizeKeys`. Against engine-rig it
  then checks that: the filled rig loads into the same timelines as the file; every clip poses as
  engine-rig plays it; a fixture leaving out every defaulted field also poses right; and without
  the fill it fails. All 155 repo rigs pass; before the fix, 10,754 channels on 134 of them read wrong.
- 2026-10-20 — **⊕ Centre origin, and the origin is drawn** (in review, ⏳ not browser-verified).
  Reported: a new rig (`R_Widget`) looked right here but drew far up-left of its selection box in
  the Scene Editor. A placed rig sits by its skeleton origin, and this rig's art sat ~950 px left of
  and ~580 px above it; the stage frames the art (`fitView`), so nothing here showed the origin.
  Now an amber ⊕ marks it (`drawOriginOverlay`, with Bones or Bounds on), and **⊕ Centre origin**
  first re-fits an unlocked frame to the art (`settleRigBounds`, the frame a save writes, so a stale
  or x/y-less frame cannot leave the origin off-centre after the save), then shifts every parentless
  bone's setup position by minus the frame's centre (translate keys are relative, so every pose
  keeps its shape), moves the frame with the art (keeping `iwLockBounds`), and names `bones[0]` on an
  FX / clip binding with no bone or slot: the Rigger previews such a binding there
  (`fxBoneTransform`) but the game mounts it at the bare origin, which agreed only while that bone
  sat on it. One undo step. Spike: `tools/rigger-spike/origin.mjs` (77 checks over 7 shapes: as
  shipped, far off, a rotated + scaled root, a locked frame, a stale frame, a second root, a frame
  with no x/y; a save's re-fit is simulated; four planted mutants all caught).
  The Scene Editor half (the box now frames the art around the origin) is in
  [editor status](editor.md). 2026-10-21: `R_Widget`'s offset turned out to be the Scene Editor's
  rig layer ignoring the node's screen anchor, not the rig (fixed there, [editor status](editor.md)).
  ⊕ Centre origin is still the right tool for a rig that really is built away from its origin.
- 2026-10-20 — **The graph editor draws y and scaleY with their own tangents.** It sampled each
  curve by its field alone, so a translate or scale key's y read x's half of the bezier: a y key with
  flat handles drew as a sharp V while the bone (and the game) eased smoothly through it. The graph's
  drawing was wrong, not the saved data or the playback. `graphValueAt` samples the channel's whole
  field list. Gate: `tools/rigger-spike/graphcurve.mjs` (in `check:all`) compares every graphed
  curve with what `engine-rig` plays, and fails on the old sampling.
- 2026-10-16 — **A rig ships its sheet's page, not a lossless copy of it** (needs the engine release
  that reads `rotate:270`, PR A of this pair; merge after it). Measured on the Book of Borut remake's
  live build: 36.9 MB of its 48.4 MB of texture pages were rig pages, each the sheet page it came from
  with the rotated regions turned 180° and saved lossless — 3–4× the lossy sheet page (R_Cinematic2:
  11.35 MB against S_Cinematic2's 3.24 MB, pixel-identical outside the turned regions) — and each
  downloaded beside that sheet page as a second texture. The turn existed because the reference
  runtime read a quarter turn on a region only as counter-clockwise; ours reads clockwise as
  `rotate:270`. For a rig with a rotated region, `exportRigBundle` takes its own sync's result
  (`ensureBundleAtlasFresh` now returns the sheet page and the `.atlas` it writes, so nothing is read
  twice) and `bundleSheetPage` (`rigBundleSync.ts`) proves nothing else wrote the bundle since: the
  `.atlas` is exactly the synced one, and the page is no newer than `source.json`, which every sync and
  `rigger/new` write last. Then it ships the sheet page through the `PageStore` (the SAME `_pages/` file
  the sheet's export writes) and rewrites that page's rotations to `rotate:270` (`clockwiseOnPage`,
  `rigAtlasRotation.ts`). Anything else ships as before: no store (boot splash), an uploaded rig, an
  `.atlas` or page uploaded into a sheet-made bundle (the editor's rig-folder sync writes them without
  `source.json`), a bundle that drifted and did not re-sync, a sheet page that vanished mid-export. A
  rig with no rotated region already dedups (its copy is byte-identical) and is left alone. The Rigger
  and the editor still read the bundle's own atlas and page, so neither changes. **This sets a
  runtime rollback floor** — see "Rollback" in [games-deploy.md](../design/games-deploy.md). Estimated on the remake: rig pages 36.9 MB → ~4.2 MB (only the four rigs whose sheet
  the game does not also load add a page), so the WebP tier drops by ~33 MB; the KTX2 tier shares the
  sheet's twin the same way. Reaches a game at its next publish; the orphaned lossless pages fall out
  of `_pages/` at that assemble's prune. Gates: `check:rig-sheet-page` (the real export, sync and
  page store over an in-memory R2: shared page, byte-identical, `rotate:270`, and every unchanged case
  above; fails on the old export, and with either guard removed) and `check:rig-atlas-rotation`.
  ⏳ Re-measure the remake after its republish.
- 2026-10-16 — **The rig parity gate runs in CI.** `.github/workflows/rig-parity.yml` runs
  `node tools/rig-parity/parity.mjs` on every PR and push to `main` that touches
  `packages/engine-rig`, `tools/rig-parity` (or the esbuild loader it borrows), any `spines/` or
  `rigs/` folder, any `.atlas` / `.skel`, or the lockfile. It is advisory, like the other parity
  workflows, and making it required is the owner's call (`docs/INFRA.md`, "Required checks"). It
  landed in its own PR, after the fix it checks. The current-games verdict fails a PR that both
  reaches a game and edits a workflow file (a harness edit). A workflow-only PR passes it as
  untouched.
- 2026-10-16 — **The rig parity gate is green again.** `node tools/rig-parity/parity.mjs` had
  failed on `main` since #1107 (2026-10-07) on the two demo rigs in
  `packages/pixi-svelte-storybook/static/rigs/`. They are the first repo rigs whose `skeleton`
  header has no `hash` or `spine` field. The reference reader copies both fields as written, so
  they come out `undefined`, but `engine-rig` turned a missing one into `null`. It now copies them
  as written too, like the x/y/width/height/fps next to them. Results: 155 repo skeletons, 80,582
  checks, 0 failures; the reference runtime's examples and 400 fuzz seeds are also clean.
  `invisible-rig.js` rebuilt. The gates still have no CI job (open item 15).
- 2026-10-15 — **Bound FX draw on their own side of the rig again.** Owner report: FX ignored their
  draw-at-slot order and always drew under the rig, in the Rigger only. A clip with cues on both
  sides creates the back and front overlays together, and the canvas lookup that set each one's
  z-index took the wrong canvas, so both ended up under `#cv`. Each band now mounts into a host
  element of its own that carries its z-index (`.fxBand`), so there is no lookup left to get wrong.
  `view.html` only; no bundle rebuild.
- 2026-10-13 — **The vendored bundles can no longer go stale silently.** The FX forces played
  everywhere but here because `static/rigger/vendor/rigger-fx.js` had not been rebuilt since #1108;
  `rigger-text.js` had drifted the same way (both were still on PixiJS ~8.8). Both are rebuilt, and
  `pnpm --filter launcher-api check:vendored-bundles` (run by CI through `check:all`) now fails
  whenever a committed bundle (`rigger-fx.js`, `rigger-text.js`, `invisible-rig.js`) differs from a
  fresh build of its source. Detail in [status/fx](fx.md).
- 2026-10-07 — **Our own names everywhere.** Code, tools and docs now name rigs after our runtime:
  pixi-svelte's `RigProvider` / `RigTrack` / `RigSlot` / `RigBone` / … and `rig*.ts` helpers, the
  launcher's `lib/server/rig.ts` + `rigIndex.ts`, `constants-shared/rig`, the routes `/rig-viewer`,
  `/api/editor/rig[s]` and `/api/admin/rigs`, the scripts `check-rig-runtime-free`,
  `check-builtin-rigs` and `gen-builtin-rigs`, the vendored runtime's global `window.invisibleRig`,
  and every comment and doc (the frozen `docs/history.md` had names updated in place, no entries
  added). The third-party desktop editor's launcher entry and guide are gone. The pixi-svelte
  Storybook rig stories play the reference game's own rigs plus two small demo rigs
  (`static/rigs/`) instead of third-party example art. Stored values keep their spelling, so every
  saved doc and published game reads unchanged: the `'spine'` node kind / asset type, the R2
  `spines/` prefixes, a rig file's `skeleton.spine` header, the `spineViewer` tool id, and the
  stored param kinds and keys (`spineAnimation`, `spineKey`, `winSpine`, …).
  `tools/rig-parity` still names the reference packages it downloads as its oracle, and
  `check-rig-runtime-free` names their npm scope to block it.
- 2026-10-06 — **Phase 6: our own rig runtime, `packages/engine-rig`; no third-party runtime code ships.**
  A clean-room TypeScript runtime for 4.2-format data: JSON (`.irig`/`.json`) and binary (`.skel`)
  readers, the atlas reader, bone world transforms (every inherit mode), IK / transform / path /
  physics constraints, every timeline, `AnimationState` mixing and events, skins, sequences and
  clipping. On top: `engine-rig/pixi` (`RigView`, a Pixi 8 container with per-slot meshes, blend
  modes, two-colour tint, clipping, slot objects, and `Assets` loaders for `.atlas`/`.skel`/`.irig`)
  and `engine-rig/webgl` (the `invisibleRig`-global `SceneRenderer`/`AssetManager` the static pages use).
  Every consumer moved: pixi-svelte, engine-layout, components-shared, the launcher's FX stage,
  editor runtime, Rigger and Rig Viewer (`invisible-rig.js` replaces the vendored
  reference WebGL runtime), `check-builtin-rigs`, the fx and rigger spikes.
  `scripts/check-rig-runtime-free.mjs` replaces the old version gate; Dependabot's rig
  block is gone. Parity against the 4.2.120 reference runtime (`tools/rig-parity/`), 0 failures: data,
  poses and state on all 153 repo rigs (~80k checks) and the reference runtime's 20 examples as JSON and `.skel`;
  600 fuzzed rigs; Pixi pixels on 138 repo + 112 example frames (worst 0.00%); WebGL pixels on 276
  repo + 224 example frames (≤ 0.05%). The first current-games run caught slot objects (the
  counters and win text the game attaches with `addSlotObject`) drawn under their slot's art, never
  faded with the slot and placed without shear; `RigView` now follows the reference Pixi runtime 4.2.120 there
  too (full bone matrix, slot alpha, drawn after the slot's attachment, clipping masks, placed on
  update). It also measures like `RigView`: `bounds` is the bounding-box attachments' box when one
  shows, else every region and mesh unclipped and whatever its alpha, and Pixi's `getLocalBounds`
  / `width` / hit-testing read that rather than the slot meshes. `render.mjs` now checks `bounds`
  and `getLocalBounds()` on every frame too, and with `--slot-objects` holds everything at 0.00% on
  every repo and example frame (the old view failed 67 frames and 51 bounds checks). The second run
  caught one more: like `RigView`, a `RigView` is not posed until its first `update` (every world
  transform is zero, so a mounted, not yet played rig draws nothing); posing it in the constructor
  had shown the `lines` symbol explosion's first frame behind each win. `render.mjs --fresh` holds
  that, and `--all-animations` renders every animation (596 repo frames, 0.00%). One
  deliberate viewer change: the Rigger and `/rig-viewer` used to
  pick the reference WebGL runtime for a 4.1 export, and now read it as the game always has (4.2 semantics).
  Only `apps/price/…/symbolsSpecial` notices — its 4.1-only bone `transform` (`onlyTranslation` /
  `noScale`) is ignored, exactly as in the game.
- 2026-10-05 — **Invisible Director can drive this tool.** Invisible Director's `rigger.list_rigs` /
  `rigger.rebind_attachments` (`apps/launcher-api/src/lib/server/director/ops/rigger.ts`) save
  through the Rigger's own `writeIrig`, under `If-Match`. A rebind only re-points a region
  attachment at another region of the rig's own atlas; bones, slots and timelines are never touched,
  and a sequence or region-less attachment is refused. The region drawn is read as rig reads it
  (`path`, else `name`, else the key); a rebind to it is reported unchanged and writes nothing. A rig
  with only its source `.json` is saved as its `.irig`. The `.irig` ships verbatim, so its
  `saved_by` stamp names the agent and the run but not the owner. The page is unchanged; its save
  (`/api/rigger/save`) drops a Director stamp the rig carried, as every other tool's save does.
- 2026-10-01 — **The esbuild spikes resolve esbuild through the workspace** (was open item 14).
  `irig-save`, `rigtext`, `rigtext-runtime`, `rigtext-panel`, `reindex-preserve`,
  `cinematic-flow` and `cinematic-storage` hard-coded `.pnpm/esbuild@0.25.5/…`; they now
  `import { ESBUILD } from './esbuild.mjs'`, which resolves esbuild from `packages/engine-layout`
  (the package that declares it). `rig.mjs` and `esbuild.mjs` share one ancestor-walking
  resolver, `resolve.mjs`. All seven pass on esbuild 0.28.2 (the #929 group bump).
- 2026-10-01 — **`cinematic-pixi` checks the ticker by behaviour, not by regex** — part C builds a
  real `RigView` on the real `Ticker.shared` and asserts one registration, one update per tick, no
  second registration on a repeated `autoUpdate = true`, and that `autoUpdate = false` detaches it.
  Its old source regex broke on the reference Pixi runtime 4.2.120's rewritten setter. Verdict:
  [cinematic](cinematic.md).
- 2026-10-01 — **Rig edits undo and redo** (was open item 1). ↶ ↷ beside the mode toggle, Ctrl+Z /
  Ctrl+Shift+Z / Ctrl+Y, in Preview / Setup / Animate and while tweaking a cinematic clip; the plain
  Cinematic stage keeps its own history. One step per user action, drag, typing burst or
  multi-edit operation; an undo restores the selection, skin and clip, never saves, and marks the
  rig unsaved; opening any rig, or failing to, clears it. Gate: `rig-undo.mjs` (89 checks, real
  page; `--mutants` plants 12 mutants, all caught). Also: save / ⤓ / the bounds toggle no longer
  slip their derived frame write into the next undo step, importing a library rig no longer
  asks first over unsaved edits (it undoes), and the cinematic no longer throws every frame while
  it boots.
- 2026-10-01 — **Deleting a bone keeps everything where it was in the setup pose** (was open item
  8). Its children, its slots and the vertices weighted to it moved to its parent keeping their
  LOCAL values, so they jumped by the deleted bone's transform. The delete now composes that
  transform in: child bones get new local values in their own inherit mode (all five), images,
  points and unweighted vertices (and their deform keys) are carried into the parent's space, and
  an influence on the bone becomes one on the parent at the same world point, merged with the
  parent's own influence on that vertex. The pose kept is the one the stage draws, constraints
  applied, so a bone a surviving constraint moves keeps its dependants there too. An image under a
  non-uniform scale or shear can't take the shear (an image has none): it keeps its centre, axis
  and area. The bone's own animation keys go with it (as since #880), so in an animation its
  dependants no longer follow its motion (the confirm says so), and a child's own translate keys
  now move it along the parent's axes rather than the deleted bone's. `delete.mjs` checks every remaining bone and every attachment of
  every skin against the setup pose (1e-3) for every bone of `anticipation`, `W` and `S` (both now
  in CI) and a new synthetic rig. The old code fails it on all of them, 19 planted mutants are
  each caught, and it is green on all 153 checked-in rigs. A bone at scale 0 (which flattens
  everything under it) is the one delete left uncompensated.
- 2026-10-01 — **✨ Auto FX slots no longer breaks a slot that shows an image sequence.**
  It duplicated the slot and re-pointed the copy's `path` at the FX region, which re-aims every
  frame of a sequence at a region that does not exist (`symbexpl__glow01`), and the rig no longer
  opened ("Region not found"). Carrying the sequence is not possible: the Sheet Maker writes one
  `<frame>_glow` per frame, which no rig sequence can name. So Auto FX now skips such a layer
  and says why, before it duplicates anything, and names a per-frame layer (`symbexpl_01_glow`)
  as a sequence frame's rather than "not slotted". `repointSlotSetupImage` refuses a sequence
  itself. `sequence.mjs` (CI, on `W`) fails on the old behaviour.

- 2026-10-01 — **The spikes get rig from one helper, `tools/rigger-spike/rig.mjs`.** 48 spikes
  hard-coded the reference core runtime's 4.2.74 `.pnpm` store path (and `cinematic-pixi` the reference Pixi runtime's), so any version change, even a 4.2 patch, broke them with
  ERR_MODULE_NOT_FOUND. A spike now does `import { RIG_CORE } from './rig.mjs'`. The helper
  resolves the package from `packages/pixi-svelte` (the game's pin), trying each ancestor checkout
  for a worktree with no install. It exits 1 with "the reference core runtime X found, spikes require 4.2.x" for
  anything other than 4.2.x, because the spikes check 4.2-format data. A planted `4.3` requirement
  fails the spikes with that message. Why rig stays on 4.2: [infra](infra.md) (2026-10-01).

- 2026-09-30 — **The browser spikes share one Chrome launcher,
  `tools/rigger-spike/chrome.mjs`.** A new browser spike imports `launchChrome` and never spawns
  Chrome itself. `check:all` runs these spikes one at a time. The launcher fixes the "no devtools
  endpoint" CI flake; the cause and the proof are in [infra](infra.md) (2026-09-30).
- 2026-09-30 — **A create that died after its claim no longer holds the name.** `＋ New rig` /
  upload claim `<name>/<name>.irig` before writing the page, atlas and index, so a request that died
  in between left a folder the index never lists — nobody could open or delete it, and it kept the
  name (case-insensitively) for good. A create now first reclaims such a folder when it is unlisted,
  has no atlas, holds only `<name>.irig` and page images and was untouched for 10 minutes: the
  `.irig` goes to 🕘 backups, is taken over with `If-Match` on the listed ETag, then the folder is
  deleted, so two creates reclaiming at once never delete each other's fresh claim.
  `check:rigger-writes` 51 checks: 15 red on the previous routes, and each rule of the reclaim has
  a mutant that turns a check red.

- 2026-09-30 — **A mesh made from an image draws the image's pixels, and 🩹 Repair fixes the ones
  saved wrong** (were open items 10 and 12). A mesh's UVs are a fraction of the UNTRIMMED image,
  but ▸ Convert to mesh and ✎ Draw mesh laid 0..1 across the trimmed ink's quad, squeezing the
  whole image (and whatever the atlas packs beside the ink) into it; both now map through the
  ink's place on the image (`regionInkUVs`). Convert, Draw and ＋ Linked mesh dropped a sequence's
  `sequence` (placeholder art); they keep it, and the linked-mesh source picker gives and takes
  the frames. On a sequence whose frames are trimmed differently, Convert covers every frame's ink
  and both ask first. The UV panel draws the whole untrimmed image with the ink in its place (all
  four packs). On open, a banner lists meshes the old tools mapped wrong that can be told apart
  safely — a flat mesh whose UVs run past the ink and fit its box, not the image's — and linked
  meshes missing their source's frames, each with **🩹 Repair** (it is a judgement from shape)
  or **keep as is**. UV drags stop at the ink. New gate `tools/rigger-spike/trimmesh.mjs` (515
  checks): the shipped actions on the vendored runtime, drawn by its WebGL renderer in Chromium
  and compared per pixel against the region and an untrimmed twin; the pre-fix page fails both
  items; 20 mutants caught. Found, not fixed: open item 13.

- 2026-09-30 — **Save residuals closed** (open items 2 and 6). The animation-library save is
  create-only / `If-Match` like the rig library's (one shared `putLibraryEntry`); `＋ New rig` and
  upload re-list after their claim and back off on a case-only clash (`Hero` / `hero` created at
  once can no longer both land); `rigger/new`, `upload`, `delete` and `editor/spines/reindex`
  rebuild `skeletons.json` through `reindexProjectSkeletons`, so an atlas-less rig is never
  dropped (`buildSkeletonsIndex` is gone); `irigDocProblem` now also checks a skin's bone and
  constraint lists and an animation's constraint keys, draw-order slots and event names, and no
  longer refuses a falsy field the loader skips. Gates: `check:rigger-writes` (real route
  handlers on an in-memory R2; 27/34 red on the previous code), `irig-save.mjs` (153 rigs, a
  per-name differential against the reference core runtime; 85 of 181 red on the previous check),
  `reindex-preserve.mjs`.

- 2026-09-30 — **＋ add image… in a skin other than default belongs to that skin only; the default
  skin can't be deleted** (was open item 9; owner decision A). Adding an image made it the slot's
  setup attachment, one name for every skin, so added in another skin it left the slot empty in
  default. It is now that skin's same-named override of the name the slot shows (sampling the art
  through `path`), and the setup attachment is left alone; a slot with no setup attachment gets the
  region's name, suffixed until no skin holds it there, so default still draws nothing. The skin's
  own plain image under that name is replaced in place; its own mesh, sequence or other kind is
  refused. In default nothing changed. 🗑 on the default skin now refuses and says why.
  `skins-panel.mjs` (real page, Chromium, 71 checks; the previous page fails 27) and
  `linkedmesh.mjs` (every slot of the CI rigs, in default and a new skin) check that every other
  skin draws what it drew, and that the rig read back through the loader draws the same.

- 2026-09-30 — **Stage errors read in full** (was open item 11). The error bar and the amber
  missing-images banner sat at the floating mode bar's own `top`, so the middle of every stage
  error was covered (and the two covered each other). They now stack in `#stageMsgs` below the mode
  bar, lower still while the cinematic tweak bar shows. `rig-switch.mjs` checks the error box
  clears the mode bar (fails on the previous page).

- 2026-09-30 — **The placement fields, the pivot and replace image edit the image the stage
  shows** (the lookups open item 9 listed). x / y / rotation / scale and the ✥ pivot moved the
  image on stage but were written into the first skin holding its name, usually default: with a skin on
  stage that overrides a same-named image, default's moved and the one on stage snapped back at the
  next rebuild. Replace image fell back to that first skin rather than to default. All three now go
  through `rawDocAttSkin` — the skin on stage's image if it has one, else default's — and a pivot
  held while turning or scaling is read from, and written back to, that one entry.
  `linkedmesh.mjs` runs all three, shipped, with each skin of a synthetic rig on stage (default
  listed first and second, with and without a pivot on each skin's image) and on every slot of the
  CI rigs showing an image; the previous `view.html` fails 67, 823 and 475 of its checks.

- 2026-09-30 — **▸ Convert to mesh and ✎ Draw mesh rewrite the image the stage shows.** They
  rewrote the first skin holding the image's name, usually default: with a skin on stage that
  overrides a same-named image, default's became a mesh of the other skin's quad and the stage did
  not change. Both now take the skin on stage's image if it has one, else default's
  (`rawDocAttSkin`, which `rawDocAttEntry` reads too); rig-text locale linking and the path / tint
  carry-over are unchanged. `linkedmesh.mjs` runs both, shipped, with each skin of a synthetic rig
  on stage and on every slot of the CI rigs that shows an image, from an empty and an overriding
  skin; the previous `view.html` fails 14, 266 and 150 of its checks. Found, not fixed: Convert
  drops a sequence image's frames (open item 10), and a mesh made from a trimmed image is mapped
  wrong (open item 12). The placement fields, the pivot and replace image looked up the same wrong
  skin (fixed in the entry above).

- 2026-09-30 — **A rig that fails to open leaves no rig open — 💾 can no longer save one rig's
  content under another's name** (was open item 11). Opening S, then a rig that failed to load
  (e.g. "Parent mesh not found"), left S's document open under the failed rig's selection and
  `.irig` ETag, so 💾 overwrote the failed rig's `.irig` with S (the precondition passed), 📦
  offered S to the library under its name and ⤓ downloaded S as it. The open rig is now closed
  before anything is fetched, and a failed open leaves nothing: ⤓ .irig, 💾 and 📦 are disabled,
  🕘 stays available to restore an earlier save of the failed rig (the repair), and a failed rig
  is not what the next visit reopens. Opening a rig from the list, ＋ New rig and upload now ask
  before discarding unsaved edits (the list click never asked). A save, a restore or a text
  document answering after a switch no longer lands on the next rig.
  `tools/rigger-spike/rig-switch.mjs` (37 checks, real page in Chromium; the old page fails 20).
  Found, not fixed: open item 11 (stage errors half hidden).

- 2026-09-30 — **A rig that will not load can no longer reach the rig library, or leave it.**
  📦 Save rig to library skipped the full parse 💾 Save runs, and the server's `irigDocProblem`
  (behind both saves and the 🕘 restore) never resolved a linked mesh's parent or an animation's
  deform / sequence keys, so a broken rig could be saved to the library and break every rig it was
  imported into. The library save now runs the tab's full parse before asking for a name, and
  shows a server refusal as text rather than raw JSON. `irigDocProblem` resolves both references as
  SkeletonJson does — a linked mesh's parent on its own slot, in the skin its `skin` names (none =
  the LAST skin named `default`, a name = the FIRST skin with it), and a mesh; an animation's skin,
  its slot, and the attachment whenever a deform or sequence key reads it, which must then have
  vertices (deform) or a declared sequence (sequence). A library rig saved before these checks is
  refused when applied to a new rig (422, before anything is written) and when imported (the merge
  is tried on a copy; the open rig is left untouched). The import also dropped the imported rig's
  event definitions, so a rig with FX / flipbook bindings (event keys) broke the rig it was merged
  into; its events now come along under the prefix (`rigmerge.mjs`).
  `tools/rigger-spike/irig-save.mjs` pins each rule against the reference core runtime on a synthetic rig and on
  every checked-in rig (all 153 load and pass, `S`'s 180 linked meshes included). The references
  it still skips are open item 6; a failed rig switch found in review is fixed in the entry above.

- 2026-09-30 — **The Skin picker lists the rig's skins as they are, and every edit lands in the
  skin on stage.** The picker's options were built once, when the rig opened, and a `<select>`
  reads back `""` for a value no option carries: in a skin added, renamed or imported since,
  ＋ add image… wrote into the first skin, the slot's attachment list showed default's, and the
  rebuild after the edit put the default skin back on stage. The picker is now re-rendered with
  the inspector from the skins the rig has, edits read the skin on stage (`activeSkinName`), and
  the rebuild keeps that skin on stage, a renamed one included. ＋ add image… takes its placement
  from the image the slot shows (default's, in a new skin — it used to find none). ＋ path drawn in
  such a skin could replace a path of the same name (the linked-mesh hazard again); it sees the
  right skin now too. `linkedmesh.mjs` runs the shipped rebuild and picker; the new
  `skins-panel.mjs` drives the real page in Chromium (36 checks; the old page fails 22);
  `sequence.mjs`, which had gone vacuous, puts its skin on stage again. Found, not fixed: open
  item 9.

- 2026-09-30 — **Linked meshes added or re-pointed in a non-default skin now load.** Rig reads
  a linked mesh's absent `skin` as the DEFAULT skin; ＋ Linked mesh and the source picker omitted
  it whenever the parent was in the ACTIVE skin, so with any other skin active the rig stopped
  loading ("Parent mesh not found", save refused) or silently bound default's same-named mesh.
  `skin` is now omitted only for `default`, and the same model is fixed in rig import (every
  Rig-exported linked mesh relies on the implicit default, which import renames — `S` has 180)
  and in the source the picker shows. The source list is the selected slot's meshes: Rig never
  finds a parent on another slot. A skin rename now carries the animations' deform keys, and the
  default skin can no longer be renamed (without one, a game that sets no skin draws nothing). A
  new attachment can no longer take the name of one in its own skin that the stale top-bar picker
  hid (it replaced an imported rig's source mesh). `tools/rigger-spike/linkedmesh.mjs` (CI: a
  synthetic rig, `anticipation`, `S`); `rigmerge.mjs` now runs the shipped import.

- 2026-09-30 — **Deletes no longer leave a rig that will not open.** Deleting a path
  constraint's target slot broke the load ("Couldn't find target slot") in 72 of the 153
  checked-in rigs, `symbols/l3` included, so the save was refused with a 422. Bone, slot,
  attachment, skin and constraint deletes now go through one cascade (`dropConstraints`) that
  removes every IK / transform / path / physics constraint that can no longer work, its keys and
  its skin-list entries, re-packs `order`, and names what went in a notice. It also remaps weighted
  path / clipping / bounding-box indices, keeps weighted deform keys aligned, turns an orphaned
  linked mesh into a plain mesh (a deleted parent broke `S`) and rebuilds draw-order keys (a slot
  delete left a hole in `mm_bg` / `W`'s animated order). `tools/rigger-spike/delete.mjs` now
  runs the shipped functions (the old copy had drifted, hence the `l3` red) on a synthetic rig
  with every constraint kind, plus every bone / slot / path attachment of the given rig.

- 2026-09-30 — **The rigger spikes are a CI gate** (`Checks` workflow, `pnpm check:all`): every
  spike with a usage line runs; the per-rig ones against `apps/lines/.../anticipation` (regions, a
  weighted multi-influence mesh, an unweighted mesh, 12 path constraints), plus `W` for `sequence` /
  `meshremove` and `S` for `retriangulate`. 59 runs, all green. Four harnesses had drifted, none
  over a bug in shipped code:
  - **`brush` / `weights`** assumed re-weighting a vertex never moves it. That holds only when its
    per-bone offsets agree; a bone moved after binding leaves them up to 20 px apart (l1–l4), and
    keeping the bind pose — what `view.html` does, and what rig does — must then move the vertex
    by `Σ Δwᵢ·pᵢ`. Both now PREDICT the landing point from the pre-edit data and assert it to 1e-3,
    which is stricter than the old `< 0.01` (a 0.05 offset corruption now fails).
  - **`rigtext-browser` / `rigtext-panel`** mocked the pre-7ac812b8 strings shape, asserted a width
    growth eac50ae6 removed on purpose, and mocked a save without #832's conditional GET (so the
    re-bake hung 40 s). They also never found Chromium on Linux; `CHROME_PATH` comes first now.
    34/34 and 50/50.

- 2026-09-29 — **Docs caught up**: the guide documents **Auto-weight to chain** (it said auto-weights were not built) and the current localized-text behaviour (every translation baked, auto re-bake on open); the design doc's §0/§9 now point here for progress. Status detail split into [rigger-history.md](rigger-history.md).
- 2026-09-28 — **Multi-author-safe `.irig` save** (#832, live `dd31c4f4`): conditional save with
  an `If-Match` retry on the version shown, project mismatch refused, pre-save validation on both
  sides (422), 20 rolling backups + 🕘 restore through the same guarded write, beforeunload guard,
  create-only rig library save. `tools/rigger-spike/irig-save.mjs` agrees with the reference core runtime on every
  reference break across all 153 checked-in skeletons.
- 2026-09-24 — **Image sequences are authorable.** A declaration that does not resolve is refused
  by name; `makeAttachmentLoader` substitutes a placeholder per missing frame. An absent `delay`
  inherits while `0` holds, `start` is whatever number the first region carries, and removing a
  declaration must remove its timeline. Keys go only into a skin that declares the sequence.
  `tools/rigger-spike/sequence-all.mjs` (153 rigs).
- 2026-09-23 — **Dopesheet stretch about an anchor key**, and the `sequence` timeline became a
  track. A sequence `delay` is seconds per sub-frame and is inherited, so any retime must rescale
  it; bezier `curve` control times are refitted (`fitKeyCurve`); `retimeTrackKey` drops a key it
  lands on, so the apply order is farthest-first when spreading and all remaps precede all retimes.
  `stretchAnimation` now walks every timeline kind (`scaleKeyTimes`). A plain click must not
  rebuild the timeline DOM (Chrome drops the click, killing double-click-to-delete).
- 2026-09-23 — **The pivot is an image anchor, not a bone.** The first version moved or added bones;
  reworked after owner feedback so nothing touches the skeleton. That first version's lesson still
  applies elsewhere: weighted vertices name bones by positional INDEX, so a slot depends on bones it
  never names. The ＋ Add constraint buttons were dead because `selectBone` never refreshed the
  panel (now `renderConstraintTools()`), and disabled buttons now look disabled.
- 2026-09-18 — The rig FX preview was offset at 150% zoom (`resolution` without `autoDensity`) —
  fixed in the shared overlay factory; see [symbols.md](symbols.md).
- 2026-09-04 — **Bound FX / clips play wherever the rig is mounted** — the join moved into
  `<RigProvider>` ([fx status](fx.md)).
- 2026-09-03 — **Carrier-rig content draws at its authored size in game** — bound content is scaled
  by the host bundle's load scale ([engine status](engine.md)).
- 2026-09-02 — **The Bounds box is the frame that fills a symbol cell, centred, everywhere.**
  Consumers had assumed an origin-centred box; `authoredRigBox` is now the one reading and a
  centred box pivots at (0,0) (parity). `packages/pixi-svelte/fixtures/rigBox.fixture.ts`.
- 2026-09-02 — **An event binding is one KEYFRAME, and a key at t=0 plays.** The manifest was keyed
  by event NAME; bindings now carry the beat (`riggedBeatMatches`). The rigged players attach their
  listeners during init, before `<RigTrack>`'s first apply fires frame-0 events. Follow-ups: a
  missing import shipped green (a bare template identifier compiles as a global) and blanked the
  reels; the reference Pixi runtime allows ONE object per slot, so bindings share a host
  (`rigSlotHost.attachToSlot`).
- 2026-09-01 — **Carrier rigs**: sized from their bound clips (`computeRigBounds` third tier;
  `RIG_FALLBACK_NATURAL_SIZE` is the one fallback), previewed without the mirror
  (`fxMatrix` strips the reflection), and shipped with a decodable placeholder page (the old one
  was a corrupt PNG, so the whole bundle — and its bindings — failed to load in game only).
  Rebuild `rigger-fx.js` (`pnpm --filter launcher-api build:rigger-fx`) after any
  `fxOverlay.client.ts` edit.
- 2026-08-31 — **A rig event can play a Flipbook clip** (`event.flipbook`, baked as
  `rigFlipbooks`), on the same code path as FX. Frames are cut by `flipbookFrames.client.ts`
  honouring rotation, trim, declared box and direction (`check:flipbook-frames`).
- 2026-08-27 — **FX bindings gained depth and modifiers** (`slot`, alpha/scale/delay/duration/
  speed, `continuous`; one clamp, `readRigFxOverrides`), and the stage became able to show them: the
  WebGL context is `premultipliedAlpha: true` and clears transparent, with an FX overlay on each
  side of the rig. Preview mode runs the event crossing too, using `getAnimationTime()`.
- 2026-08-25 — **The text fit now sticks**: attachment size is the tool's (refreshed every bake),
  placement is the author's. Meshed text cannot be fitted (open item 4).
- 2026-08-20 — **⟳ Re-sync atlas flipped rotated regions**: the `deploy/_boot/` mirror was picked
  as the source page. Derived subtrees (`editor-<kind>`, `_boot`, `_pages`) can never be a
  page's source (`check:deployed-page`).
- 2026-08-18 — **Localized text follows `/localization` on its own** (auto-sync on open, bake saves
  the rig, every translation baked); text is fitted to the source width; the rasteriser pads to
  the ink so glyph overhangs are never cut. Imported JSON omits `time` at 0 — normalised on load
  (`normalizeKeyTimes`).
- 2026-08-17 — **Text as localized art in the rig** — the text page lives in the rig's own atlas
  (derived from `<bundle>/text.json` on every synthesis, hashed into the bundle revision); the
  engine swaps only to a sibling `<base>@<locale>` that exists.
- 2026-08-10 — **Stale manifest geometry is reconciled against the TexturePacker JSON on read**
  (placement + rotation only — never trim).
- 2026-08-04 — Phase 3.6a–c (UV panel, constraint edges, hull promote/demote) and ship-from-Rigger
  closed (owner-verified).
- 2026-07-28 — **Save can no longer silently un-ship a rig** (`reindexSkeletonsPreserving`); the
  other index writers are open item 2.
- 2026-07-16 — **Rig + animation library catalogs are Postgres rows**, not a shared R2 blob.
- 2026-07-16 — **reverted** the same day's `parseRegions` snake_case trim read: it re-based the atlas coordinate space under every rig's frozen geometry. `parseRegions` is deliberately camelCase-only — read the landmine comment on `RawRegion` before "fixing" it again ([detail in history](../history.md)).
- 2026-07-16 — "＋ add image…" inherits the slot's setup placement; "replace image (keep mesh)…" re-derives `width`/`height` from the new region ([detail in history](../history.md)).
- Before 2026-07-16 — FX overlay with the full bone transform, `?v=BUILD_ID` cache-bust, the event-key inspector, Auto FX slots ([history](../history.md)).
