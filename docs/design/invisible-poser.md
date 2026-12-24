# Invisible Poser — a posing dummy for character art

> Status: **P1 and P2 built 2026-12-23** (the tool, its picture, and the Atlas Maker link; the
> blueprint has not run on a GPU). P3 is planned, not built.
> State: [status/poser](../status/poser.md). Guide: [tools/poser](../tools/poser.md). Agents:
> `launcher-studio` (the page), `games-3d` (`engine-3d`, the only package that carries three.js),
> `atlas-python-tools` (P2). Related: [character-facings-network](character-facings-network.md)
> (the stills this guides), [character-pipeline](character-pipeline.md) (where a character's
> actions and facings live), [invisible-blueprints](invisible-blueprints.md).

**Owner request (2026-12-23):** the ComfyUI stream "Build With Us: 2D Animated Sprites" shows a
posed 3D mannequin used to get a character into an exact pose, and "we should find a way to include
it in our pipeline for character creation". The day before, on bringing Google Flow images in: "I
am sure we can easily plug it into our atlas editor, but I think we would loos the Flow app
capability".

## In short

1. In the stream the mannequin is **not a ComfyUI node**. It is a small 3D poser in the presenter's
   own app. He poses a dummy, saves a picture of it, and gives that picture and the character's
   reference to an image edit model, which redraws the character in the pose.
2. So the thing to own is **the pose picture**. A picture works with any model that takes a
   reference image: our Qwen edit blueprints on ComfyUI, and Google Flow. A pose node inside
   ComfyUI would serve ComfyUI only. The owner chose our own poser (decision card, 2026-12-23).
3. Our facing tests already found that a guide picture turns a character where words alone did
   not ([character-facings-network §8](character-facings-network.md)). The poser makes that guide
   on purpose instead of by hand.
4. **P1 (built):** Invisible Poser, `/poser`. Pose, frame, save the picture, keep poses per project.
5. **P2 (built):** the Atlas Maker takes a pose picture beside the character reference, and a
   `qwen_character_pose` blueprint uses both.
6. **P3:** a character's sheet in Invisible Characters names a pose per action and facing.

## 1. The dummy

`packages/engine-3d/src/pure/poser.ts` is the dummy as data, with no three.js: 19 joints, a pose
(Euler XYZ degrees per joint, the hips' move, two hands open or fist), the body's six proportions,
the camera view and the picture settings. It normalises a pose to one spelling, mirrors it, works
the joints' places out, and stands a pose on the floor. `pnpm check:engine-3d-poser` pins it.

The dummy is drawn from capsules, spheres and boxes, so there is **no mesh to license**. It has a
nose and a brow so the facing reads, and its left limbs are warm and its right limbs cool so a model
can tell a crossed arm's side.

`packages/engine-3d/src/poser/stage.ts` draws it (`mountPoser`). The page owns the data; the stage
draws what it is given and reports what the pointer changed. Two entries keep it off every game
runtime: `engine-3d/poser` (three.js, loaded lazily by the page) and `engine-3d/poser-pure` (the
data, which the launcher's server validates a stored library with). Neither is re-exported from
`engine-3d`'s main entry or `pure.ts`, so no runtime's bytes move.

## 2. The picture

The stage's frame has the picture's aspect, so what is framed is what is saved. `snapshot` hides
the handles, the gizmo and the floor grid, renders at the picture's size and returns a PNG.
Backgrounds: white, grey, black, green, transparent. Camera presets cover the turnaround and the
five facings a game draws (S, SE, E, NE, N at the isometric pitch, no perspective).

## 3. Storage

One doc per project, `<client>/<project>/poser/poses.json`: the body, the picture settings and up
to 200 named poses, each with its view. Saved by compare-and-swap with a backup of the doc it
replaces. It is authoring input: a game ships the art made from a pose picture, never the pose, so
there is no export, bake or pull (CLAUDE.md rule 8 does not apply).

## 4. P2 — the pose picture in the Atlas Maker

Today a region has **one** reference image, and a blueprint's `shape_ref` is turned into a grey
silhouette centred on a 1024 canvas (`normalize_shape_ref`), which is right for a Canny shape and
wrong for a pose. So:

1. A new binding role, `pose_ref`, uploaded as it is, and a region field of the same name.
2. A **Pose** picker on the region card that lists the project's poses and renders the chosen one
   (the launcher renders it and stores the PNG under the project's refs; the Python tool only
   reads a file).
3. A `qwen_character_pose` blueprint: `qwen_character_facing` with the pose on
   `TextEncodeQwenImageEditPlus`'s `image2` and a prompt that says "the character of image 1 in
   the pose of image 2". Draft until it has run on a GPU, like the facing blueprint.

As built: the picker is the region's Advanced dialog (**Pick a pose**), not the card face; the
pictures are published by the Poser's Save, named by pose id so a region follows a pose that is
saved again; the atlas-tool re-reads a pose picture from R2 at every render. Current state and
what is untested: [status/poser](../status/poser.md).

Outside the Atlas Maker the picture is still used by hand: **Download PNG** or **Copy picture**,
then give it to Google Flow as a reference.

### Pose frames

An animation from poses is a run of regions, one per pose, named `<name>_01…`, each on
`qwen_character_pose` with the same character picture and seed. The Atlas Maker's **🧍 Add pose
frames** writes them. No new renderer and no new Flipbook mode: the Atlas Maker renders and packs
them as it does any region, and Flipbook's Detected animations groups the run into a clip.

## 5. P3 — poses on a character's sheet

[character-pipeline](character-pipeline.md) makes a character's actions a table with an animation
per facing. A pose is the start frame of one cell. P3 lets a cell name a saved pose, so "the run,
facing east" is a picture the stills network can be asked for by name.

## 6. Not planned

- Finger posing, faces, props, a second dummy. The picture guides a model; it is not the art.
- Animating the dummy. A clip is pose frames (§4) or a video model animating a still (Flipbook's video mode).
- An OpenPose skeleton export. DWPose is non-commercial ([frame-to-rig §3](frame-to-rig.md)) and
  our stills models take a plain picture.
