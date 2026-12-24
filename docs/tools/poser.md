# Invisible Poser

Pose a **3D dummy**, frame it, and save the **picture**. Give that picture to an image model with
your character's reference, and the model redraws the character in that pose. It is how you get
the exact run, swing or stance you want instead of the one the model picks.

> Part of a game character? [Where each part of a character is made](invisible-characters.md#where-each-part-of-a-character-is-made) lists every tool that makes one.

## What it is

The page has the dummy in the middle, on a stage shaped like the picture you will save. The left
side has **Starter poses**, the **Project poses** you saved and the dummy's **Body**. The right side
has the picked **Joint** and the **Picture** settings. Hover a card's title or its ⓘ to read what it
is for. Drag the edge of either side to resize it, or use the arrow tab on the edge (or a
double-click) to hide it; the page remembers the widths.

## Posing

- **Click a joint** (a dark dot, or the limb itself), then **drag a coloured ring** to turn it. The
  right side shows the same rotation as three sliders.
- **Drag the empty stage** to walk around the dummy. **Scroll** to zoom. **Shift-drag** to pan.
- **Move** (or `G`) picks the hips and moves the whole body. **Rotate** (or `R`) goes back to
  turning. `Esc` lets go of the joint.
- **Mirror** swaps left and right. **Stand on floor** puts the lowest foot on the ground.
  **Reset** returns to the T-pose. **Undo** and **Redo** are `Ctrl+Z` and `Ctrl+Shift+Z`.
- Tick **Right hand fist** or **Left hand fist** for a closed hand.

Start from a **starter pose** (T-pose, A-pose, Idle, Walk, Run, Jump, Punch, Sword ready, Hit,
Victory) and adjust it.

## Body

Match the dummy to your character before you pose: **Standard, Cartoon, Chibi, Heroic, Heavy**, or
the sliders (legs, arms, torso, build, width, head). The body is shared by every pose in the
project.

## Framing

The buttons under the stage set the camera: **Front, 3/4, Side, Back**, and **Iso S, SE, E, NE, N**,
the five facings a game draws (the game mirrors the other three). **No perspective** flattens the
view, which is what a side-on or isometric game draws. **Fit** recentres.

## The picture

- **Size**: square 1024, portrait, landscape or square 640.
- **Background**: white, grey, black, green or transparent.
- **Dummy**: left limbs warm and right limbs cool (the default, so a model can tell crossed limbs
  apart), flat colours, or plain grey.

**Download PNG** saves the picture. **Copy picture** puts it on the clipboard.

## Using the picture

- **Google Flow, or any image model with reference images:** add your character's reference and
  the pose picture, and ask for "the character from the first image in the pose of the second,
  plain background".
- **ComfyUI on a pod:** in a Qwen Image Edit graph, load the character as image 1 and the pose
  picture as image 2.
- **The Atlas Maker:** click **Send to Atlas Maker** in the Picture card. It asks for a name if
  the pose on the stage is new (or updates the open pose), saves, and sends the picture. **Save** at
  the top does the same for every project pose that changed; it is greyed out until a project pose
  was added or changed, so a pose that was only posed is not saved yet. To turn several poses
  into one animation for Invisible Flipbook, use the Atlas Maker's **🧍 Add pose frames**
  ([guide](atlas-maker.md#several-poses-as-one-animation--add-pose-frames)). In the Atlas Maker, a region on the `qwen_character_pose` blueprint picks one under
  **⚙ Advanced → 🧍 Pick a pose** ([how](atlas-maker.md#a-character-in-a-pose-qwen_character_pose)).
  The picture is drawn with the Body and Picture settings at the time of the save, and is drawn
  again when you change the pose or those settings and save.

## Saving poses

**+** on Project poses names and keeps the current pose with its view. Click a saved pose to open
it; **Update** appears when you have changed it. The bin removes it. Poses reach the project when
you press **Save** at the top. If someone else saved meanwhile, you are offered their version or
yours.

## Who can use it

Admin, developer, artist, animator and pipeline tester, on every kind of project.
