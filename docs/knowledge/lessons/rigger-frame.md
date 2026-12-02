# Rigger frame to rig — lessons

What has bitten 🎞 Frame to rig, newest first: the cut and its background removal
(`services/atlas-tool/rig_frame_matte.py`, `rig_from_frame.py`), the parts and fills
(`rig_frame_parts.py`, `rig_frame_fill.py`, `rig_frame_fill_patch.py`) and the dialog in
`static/rigger/view.html`. Format and rules: [README](../README.md). Current state lives in
[status/rigger.md](../../status/rigger.md) (open item 23). Rigger lessons are split across five
files: [rigger.md](rigger.md) (newest and general), [rigger-sheet.md](rigger-sheet.md),
[rigger-frame.md](rigger-frame.md), [rigger-2p5d.md](rigger-2p5d.md), [rigger-older.md](rigger-older.md).
ComfyUI job plumbing traps live in [comfyui.md](comfyui.md); atlas-tool's Python traps in [atlas.md](atlas.md).

### 🦴 Create rig refused a full-body frame, then the squat's legs folded

- **Symptom:** on a full-body frame 🦴 Create rig failed with "the template has no face, eye_l, eye_r bone to fit"; once a face was there, a squat's legs folded when straightened and their seams cracked.
- **Cause:** the frame fit is built round the face block and Full body has none. A squat's thigh is drawn short, fat and folded onto its shin, so a joint band sized by drawn length is narrower than the leg, and a knee band across a 140° fold's bisector reaches the hip.
- **Fix:** a Half-body-based **Full body with face**; the legs fitted at their 3D length and drawn short in the `frame` clip; leg bands sized by rest length, each joint's reach kept off the next joint.
- **Guard:** `tools/rigger-spike/frame-rig-squat.mjs` (its seams and straightened-fold ratchet; mutants for the reach caps and the band sizing).
- **PR:** #2025 (2026-12-01)

### A GPU redraw of a hidden area read soft beside the part's own pixels

- **Symptom:** the 🎨 redraws looked low-res next to the parts; a higher denoise or a "restore" prompt changed nothing by eye.
- **Cause:** measured, not the model's working size: the CPU (Telea) seed keeps ~0.2 of the fine detail and an edit model (Qwen-Image-Edit) redraws what its reference picture shows; too few model pixels for the torso; a fractional resample only the made pixels take. Masked base-model inpainting (FLUX.2 klein, Qwen-Image) paints the background into a hole touching the silhouette.
- **Fix:** High detail (a crop per hidden area at a whole ×1–4 to ~1 MP, stitched only into its area, sharpness and noise-floor grain matched, the seam feathered); then the seed itself, 🧵 Patch fill (shift-map from the part's own pixels).
- **Guard:** `test_rig_frame_fill.py` crops / match / seam / detail; `test_rig_frame_fill_patch.py`. Measure grain as a low percentile of local HF RMS (median |HF| counts line work); an oracle drawn at model scale splits geometry loss from model loss.
- **PR:** #2020, #2026 (2026-12-01)

### 🦴 Create rig did nothing after a cut, and nothing looked busy

- **Symptom:** in 🎞 it was unclear when the tool was working (tracking, cutting, a GPU background, a redraw); after a cut, 🦴 Create rig sometimes did nothing when clicked.
- **Cause:** the waits had no shared busy state: each set `f2r.busy` and a note, buttons were disabled by whichever render last ran, and `f2rCut` reset `busy` in its `finally` without rendering again.
- **Fix:** one `f2rWait(label, button)` per wait, ended in a `finally`, showing the existing spinner in the bar and on the button; the cut re-renders when it ends.
- **Guard:** `tools/rigger-spike/frame-rig-busy-browser.mjs` reads each wait in the same task as the click that starts it (no timer race) and runs its page mutants in the same browser on every run.
- **PR:** #2022 (2026-12-01)

### A full-body frame cut gave the legs to the torso and the arm over them

- **Symptom:** a Full body frame cut handed the pelvis and legs to the torso, and a thigh's far piece to the forearm lying across it.
- **Cause:** the cut's parts and joints were Half body's (`POSE_USED = 25`), and the partition's "island → the neighbour it touches most" rule gave a limb's far piece to the forearm across it.
- **Fix:** legs are read (pose points 25–32) and cut for a template with legs; a piece cut off by a part in front of it, lying in the part's own capsule, stays the part's.
- **Guard:** `services/atlas-tool/test_rig_from_frame_squat.py` (mutants: legs unread, points on the arm, no negatives, the split rule off, the torso past the waist).
- **PR:** #2018 (2026-12-01)

### A black hoodie on a dark ground lost its outlines and kept the arm gap

- **Symptom:** shadows, folds and drawn outlines were cut away and the gap between arm and body was kept.
- **Cause:** the key's tolerance came from per-pixel noise with a 5 ΔE floor, so clothes 4–10 ΔE off the background counted as background and SAM's coarse claim decided them; its one-cell opening deleted every thin dark line.
- **Fix:** key a denoised frame (2 ΔE floor), keep thin claims with colour evidence, decide pieces by their cores; give the author tolerance, threshold, edge and ＋ / − click controls (🧽 Background, gated as small pure page functions in a VM, `check:rig-from-frame` §9).
- **Guard:** `test_rig_frame_matte.py`'s dark fixtures on a recorded real-SAM answer (98 KB): a perfect stand-in hid the loss. Neither default change worked alone; measure each change alone and together.
- **PR:** #2019, #2021 (2026-12-01)

### A background removal mistake could never be painted out

- **Symptom:** a removal right 99 % of the time still needs a fix-up path, and the label map's "outline never changes" invariant (`checkedLabels`) would have made every matte error permanent.
- **Cause:** the invariant held only because the cut used to inherit the clip's own alpha; once the cut makes the alpha, the outline is authored data.
- **Fix:** relax it only for cuts that carry `matte`, with one reader (`rig_frame_matte.brushed`, in the parts step) turning brushed labels into alpha for every consumer.
- **Guard:** `check:rig-from-frame` §4 (outline-free only with `matte`); `test_rig_frame_matte.py`'s brushed-outline checks.
- **PR:** #2016 (2026-12-01)

### ✂ Cut refused every frame on a solid background

- **Symptom:** "the cut needs the character drawn on transparency" on AI-generated clips — most of what the Flipbook makes.
- **Cause:** F1 assumed a transparent clip and treated an opaque frame as an error, with no way to remove the background in the cut.
- **Fix:** key the border colour, let SAM (already loaded) arbitrate what the key cannot (interior whites, gaps, white clothes at the border), de-fringe by unmixing; the GPU (BiRefNet) is an option, never a requirement.
- **Guard:** `test_rig_frame_matte.py`. When a later stage can hide an earlier one's failure, assert the earlier stage on its own output; run the real model once before trusting a stand-in, then teach the stand-in its failure (speckled logits on flat white).
- **PR:** #2015 (2026-12-01)

### A GPU redraw came back grey or white where it should repaint

- **Symptom:** a part's hidden area, sent as a grey hole at denoise 1.0, came back grey or painted white on the real pod; the fake ComfyUI had passed it.
- **Cause:** Qwen-Image-Edit reads a grey patch beside the white round the part as background, and a fake paints whatever it is asked.
- **Fix:** seed the made pixels with the CPU fill and noise them 0.65 of the way, so the model repaints the smear.
- **Guard:** judge an inpaint graph on a real pod before it ships; every part still starts on its CPU fill and the author picks per part.
- **PR:** #2014 (2026-12-01)

### The parts sheet came out named after its last part

- **Symptom:** while refactoring `validate()`, the parts sheet was named `prop_wrist_r`.
- **Cause:** the new local `name` (the sheet's) was shadowed by the parts loop's own `name` (Python loop variables leak into the function).
- **Fix:** renamed it `sheet_name`.
- **Guard:** `test_rig_frame_parts.py`'s `sheet` guard; keep a request-level sheet check in any refactor of `validate`.
- **PR:** #2011 (2026-12-01)

### A module set leaving a hand out could not be cut from a frame

- **Symptom:** the parts job refused a cut part with no image ("places no image for hand_l"), and dropping the part would have left a hole where the hand is drawn.
- **Cause:** the cut partitions every pixel into the whole template's parts; the module set was applied after, to a template with no home left for those pixels.
- **Fix:** keep the cut whole and map each missing part into the part of the nearest kept bone above it (`drawnInto` → the parts request's `merge`).
- **Guard:** `tools/rigger-spike/rig-modules-frame.mjs` `request`, atlas-tool `test_rig_frame_parts.py` `merged`. When an option removes a piece from a partition, decide where its share goes: the partition must still cover the input.
- **PR:** #1979 (2026-11-27)
