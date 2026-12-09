# Pack reveal — status

> Design: [docs/design/pack-reveal.md](../design/pack-reveal.md) · Agent: _none yet — closest is `engine-pixi-svelte`_

**One-line state (2026-12-09):** R1 (the card) is built on branch `claude/project-thread-3w4o0e`,
in review: a card as a thin box in perspective, drawn by one Pixi mesh, with rarity tint, rim glow
and three foils (holo, glitter, metal), tilting toward the pointer. Shown in Storybook
(`PACK_REVEAL/card`). Not used by any game yet; R2–R5 (pack and tear, sequence, authoring, slot
trigger) are next.

## Current state

- **`CardMesh`** (`packages/pixi-svelte/src/lib/packReveal/CardMesh.ts`, exported as
  `pixi-svelte/packReveal` only — not from the package root, so no slot runtime bundles it). One
  `Mesh` with its own geometry (front and back quads, a 28-point rounded rim for the edge, 64
  vertices) and program (`cardShader.ts`). `update()` turns and projects the vertices on the CPU
  (pose: `rotX`, `rotY`, `rotZ`, `lift`; `focal` as a multiple of the longer side) and drops faces
  turned away from the eye instead of depth-sorting. Texture coordinates carry `q`, so the art is
  perspective-correct. The fragment program clips the rounded corners, lights the face (diffuse,
  specular, glare), and draws `setTint` / `setGlow` (the rarity tease) on the back and edge and
  `setFoil('holo' | 'glitter' | 'metal' | 'none')` on the front, through an optional foil mask.
  Atlas sub-textures work (each texture's frame is passed in).
- **`TiltSpring`**: pointer (or gyro) as −1..1 → tilt angles through a damped spring, with an idle
  sway after `idleAfter` seconds without input.
- **`<PackCard>`** (`packReveal/PackCard.svelte`): the mesh as a pixi-svelte child; geometry and
  textures fixed at creation, pose and looks follow props.
- **Story** `apps/lines/src/stories/PackRevealCard.stories.svelte`: placeholder art painted on a
  canvas, rarity buttons, Flip, pointer tilt; `window.__packCard` for probes.
- **Checked** in headless Chromium (SwiftShader, which Pixi ran as WebGL1): no GL or console
  errors after the fix below; flip, tilt and each rarity screenshotted.

## Open items

1. R2 — **half-done (WIP, 2026-12-09):** `PackMesh` + `packShader.ts` are written and type-check
   but have never been rendered: a pillow-bent foil wrapper (crinkle, shine, breathing) split on a
   zigzag tear line into body and strip; `setSlice(guide, progress)` draws the dotted guide and the
   glowing cut, `tear` 0..1 peels the strip off its right end and flies it away, `setOpen` pours
   light from the opening. Still to do: a story, the slice gesture (pointer drag along the line →
   `setSlice` progress, complete past ~85%), the spark burst and flash, the card rising out, then a
   browser check. `pose.ts` (shared rotation / perspective) was factored out of `CardMesh`; the card
   story was not re-run after that refactor.
2. R3 — the sequence as a built-in component + Flow vocabulary; skip, turbo, multi-pack.
3. R4 — Scene Editor authoring. R5 — the slot trigger (book event + test-server mock).
4. Gyro tilt on phones is not wired (the spring takes it; nothing feeds it yet).
5. Not checked on a real GPU or a phone.

## Recent changes

- **2026-12-09 — R1.** `CardMesh`, `TiltSpring`, `<PackCard>`, the story and the design doc. The
  first run failed to compile on WebGL1: `half` is a reserved word in GLSL ES 1.00 (renamed
  `halfSize`). Storybook pre-bundles `pixi-svelte`, so a shader edit needs a restart with
  `node_modules/.vite` cleared to show.
