# Invisible Poser — status

> Design: [docs/design/invisible-poser.md](../design/invisible-poser.md) · Guide: [docs/tools/poser.md](../tools/poser.md) · Agents: `launcher-studio` (the page), `games-3d` (`engine-3d`)

**One-line state (2026-12-23):** P1 and P2 are built and no pose picture has been through an image
model yet: `/poser` poses a 3D dummy, frames it and keeps poses per project; Save sends each pose's
picture to the project, an Atlas Maker region picks one, and the draft `qwen_character_pose`
blueprint gives the model the character and the pose. How well a character follows the pose is
unknown until one render is looked at.

## Current state

- **The tool** (`poser`, Assets stage, every game family; admin, developer, artist, animator,
  pipeline tester). `apps/launcher-api/src/routes/(app)/poser/`, `/api/poser` (GET, PUT with
  `baseEtag` or `force`), `src/lib/server/poseStorage.ts`.
- **The dummy** is data in `packages/engine-3d/src/pure/poser.ts` (entry `engine-3d/poser-pure`)
  and drawn by `src/poser/stage.ts` (entry `engine-3d/poser`, three.js, loaded lazily). The
  launcher now depends on `engine-3d`; no game runtime reaches either entry.
- **Gate:** `pnpm check:engine-3d-poser` (154 checks: skeleton, one spelling per pose, kinematics
  against hand-worked cases, the mirror, every starter pose on every body, the library's refusals).
- **Checked in a browser** (headless Chromium, software GL, a harness page, 2026-12-23): the scene
  graph's joints equal the pure kinematics for every starter pose on every body preset (worst error
  4e-16 m); a click picks a joint; a drag on a gizmo ring turns it; pictures come out at 1024²,
  1024 × 1536 and 640² with white, green and transparent backgrounds.

- **P2, the Atlas Maker link.** After a save (and once at load, for poses with no picture) the
  page draws each new or changed pose and PUTs it to
  `<client>/<project>/input/refs/poses/<id>.png` through `/api/poser/pictures` (presigned; it also
  deletes the pictures of poses that left). The atlas-tool has a `pose_ref` blueprint role and
  region field, a **Pick a pose** picker in a region's Advanced (shown only when the blueprint binds
  the role; it pulls the folder from R2 before listing), and the bundled draft blueprint
  `qwen_character_pose`: `qwen_character_facing` plus a second `LoadImage` on
  `TextEncodeQwenImageEditPlus.image2`. A pose picture is re-read from R2 at every render, so a
  pose saved again is used without a restart. Gate: `test_character_pose_blueprint.py` (51 checks).

## Open items / next

1. **The page itself has not been opened in a signed-in launcher.** It builds, lints and passes
   `check:undefined-names`; the stage under it was driven in a harness. First thing to do on the
   deployed launcher: open `/poser`, save a pose, reload, download a picture.
2. **No GPU run yet.** Nobody has given a pose picture to Qwen-Image-Edit or Google Flow and looked
   at what comes back. That decides the default dummy style and background.
3. **`qwen_character_pose` has never run.** `image2` is a real input of the node (read in
   ComfyUI's `nodes_qwen.py`), but nothing here shows what the model does with a coloured dummy.
   Look at one render before a batch; if the dummy's colours or joints leak into the art, try the
   flat grey dummy and a plain background, then adjust the baked prompt. The blueprint's card does
   not declare the pose as an input (the card schema has no such key), so Director cannot use it.
   The pose picker lists file names, not thumbnails.
4. **Pose frames have not been rendered.** The regions, the dialog and the names Flipbook groups are
   tested; how alike frames drawn one by one come out is not known. If they drift, the next thing
   to try is a video blueprint between two posed stills.
5. **P3: a character's sheet names a pose per action and facing.** Design §5.
6. No edit lease: two people posing in one project are caught by the save's compare-and-swap (a
   409 with Reload or Overwrite), not warned beforehand.
7. No version-history button, though every save keeps a backup under `poser/backups/`.
8. Starter poses are hand-written and plain. Tune them once artists have used them.

## Recent changes

- 2026-12-24 — **Poses to a Flipbook clip.** The Atlas Maker's **🧍 Add pose frames** takes an
  animation name, a character picture, a seed and an ordered list of poses, and writes one region
  per pose (`<name>_01…`, on `qwen_character_pose`, same character and seed). Flipbook needed no
  change: its Detected animations already groups such a run. `pose_frame_regions`,
  `_pose_catalogue`, `/poses`, `/poseimg/<id>`, `/addposeregions` in `ui_server.py`;
  `test_pose_frames.py` (22 checks). The dialog was driven in a local Atlas Maker; the save from
  the browser could not be seen there (no R2), the endpoint was called directly instead.

- 2026-12-24 — **A region can choose a blueprint itself.** A region's Pipeline dropdown (Advanced)
  listed only sdxl / flux / gpt_image, so the pose blueprint could only be reached by switching the
  project's Pipeline, which every atlas inherits: the owner did that on a slot-symbols atlas. The
  dropdown now lists every image blueprint (`_region_pipeline_options`); the runner already took a
  blueprint id on a region. A region-level blueprint renders with the blueprint's default
  settings (`region_bp_params` keeps saved settings for the active pipeline only).
- 2026-12-24 — **Send to Atlas Maker button** (Picture card). The owner posed a dummy with the left
  side bar hidden, found Save greyed out and no way to send the pose: Save is only enabled once the
  pose is a named project pose, and the "+" that names it is in the left side bar. The button names
  or updates the pose on the stage, saves and publishes in one click, and says where to pick it.
  Checked on the real page in a harness with the left bar hidden (new pose, unchanged, changed).
- 2026-12-23 — **P2 built** (owner: "non vedo nessuna integrazione con comfyUI o atlas maker").
  Checked without a GPU: the page published pictures in a harness with the network mocked (a pose
  with no picture at load, a changed pose after Save, a stale picture deleted); the Atlas Maker ran
  locally on a scratch project and its Advanced dialog showed the pose field only for the pose
  blueprint, opened the picker in `refs/poses` and wrote the picked path into the field; the
  runner test drives the graph with both pictures. Not checked: a render, and the deployed tools.
- 2026-12-23 — **Side bars resize and hide** like the editors' (`$lib/ui/PanelResizers`, moved out
  of `(app)/editor`; widths under `iw-poser-panels`), and they no longer scroll sideways: the cause
  was `SectionCard`'s hidden tooltip (absolute, up to 560 px) widening a 280 px scrolling panel, so
  the tooltip is now `position: fixed` and placed on open, as `InfoTip` already was. The stage frame
  keeps the picture's shape when the stage gets narrow. Checked on the real page in a harness, not
  yet on the deployed launcher.
- 2026-12-23 — **P1 built.** Owner request from the ComfyUI stream "Build With Us: 2D Animated
  Sprites"; the owner chose our own poser over a ComfyUI pose node so the picture also works in
  Google Flow.
