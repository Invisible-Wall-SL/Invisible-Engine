# Pack reveal — status

> Design: [docs/design/pack-reveal.md](../design/pack-reveal.md) · Agent: _none yet — closest is `engine-pixi-svelte`_

**One-line state (2026-12-09):** R1 (the card), R2 (the pack, the slice and the tear) and R3 (the
sequence, the built-in `packReveal` component and its Flow actions) are built on branch
`claude/project-thread-eiwuxf`, in review. A slot game can place the component and open packs from
Flow; no game does yet, and it has not run inside a live game, only in Storybook
(`PACK_REVEAL/component`, `PACK_REVEAL/sequence`, `PACK_REVEAL/card`). R4 (authoring) and R5 (the
slot trigger: a book event and its mock) are next.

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

- **`PackMesh`** (`packReveal/PackMesh.ts`, `packShader.ts`): a pillow-bent foil wrapper on one
  mesh (crinkle, shine, breathing), split on a zigzag tear line into body and strip. `setSlice(guide,
  from, to)` draws the dotted guide and the glowing cut over a span, `tear` 0..1 peels the strip off
  and flies it away, `setOpen` pours light from the opening, `setFade` is its opacity (a custom
  program ignores `alpha`).
- **`LightBurst`**: an additive quad with a core, a halo and turning rays. **`Sparks`**
  (`sparks.ts`): one-shot bursts and the slice trail on `@barvynkoa/particle-emitter`, stepped by
  the stage's clock.
- **`PackRevealStage`** (`packReveal/PackRevealStage.ts`): the sequence. `open(cards)` plays one
  pack per card through `enter → armed → tearing → rising → settle → tease → ready → flipping →
  shown → leaving`; `onEvent` reports `phase`, `pack`, `sliced`, `teased`, `revealed`, `done`. The
  player drags along the line (the cut follows the pointer in either direction, completes past 80%
  or on release past 45%, closes again otherwise) and taps to flip and to move on. `auto` plays
  those, `speed` divides every beat (turbo), `skip()` jumps to the card, `holdOnReveal` leaves
  moving on to the host, `layout(w, h)` fits it to an area. **`<PackReveal>`** is its pixi-svelte
  child, ticking on the app ticker.
- **Story** `apps/lines/src/stories/PackRevealSequence.stories.svelte` (placeholder art in
  `packRevealArt.ts`): a rarity each, four packs, Skip, Turbo, Auto; `window.__packReveal` and
  `window.__packRevealEvents` for probes.
- **Checked** in headless Chromium (SwiftShader, WebGL2 this time): no GL or console errors; a
  dragged slice, each tease step, the flip, four packs on auto with turbo and a skip all ran, the
  event log matched, 60 fps. The card story still renders after the `pose.ts` refactor.

- **The component** `packReveal` (`engine-layout` `PACK_REVEAL_DEF`, params and their reader in
  `packRevealLook.ts`): `name` (what Flow opens it by), the area, the wrapper and card-back art,
  sizes, the light colour and five rarity slots (id, colour, amount, glow, foil; a cleared id
  leaves the ladder). Its coded part `apps/lines/src/components/PackRevealPart.svelte` registers
  under the name (`game/packReveals.ts`), draws nothing until opened, then imports
  `pixi-svelte/packReveal` (a lazy chunk), loads the faces (`image` as a URL through `Assets.load`,
  else an art key; a missing or failed one draws a stand-in, as unset pack and back art do), plays,
  raises the Flow events, follows the game's turbo (`particleTimeScale`) and cuts to the card on
  the stop press (`roundSkip`).
- **Flow** (`standardVocab.ts`, `flowEffects.ts`): `packRevealOpen`, `packRevealNext`,
  `packRevealSkip`; `packRevealSliced`, `packRevealTeased`, `packRevealRevealed`,
  `packRevealDone`; the `RevealCard` struct. See [tools/flow](../tools/flow.md).
- **Checked (R3)** in Storybook's `PACK_REVEAL/component`, through the seam the Flow handlers call:
  the drawing loads on the first opening, stand-in art, faces from URLs, a broken URL falling back,
  skip, next, five packs on auto, and the blocking promise resolving. The Flow handlers themselves
  and the events reaching a flow have NOT run: that needs a game with the component in a screen.

## Open items

1. Run it inside a real slot game: place the component in a screen, open it from a flow, see the
   events arrive. Nothing has exercised `flowEffects.ts`'s three handlers or `dispatch` yet.
2. R4 — Scene Editor authoring: the def is a runtime built-in; whether the editor's New menu offers
   it and previews it well is unchecked. R5 — the slot trigger (book event + test-server mock).
3. The sparks and the flash are built in; an `/fx` effect and an Element FX flash could replace
   them per game.
4. Gyro tilt on phones is not wired (the spring takes it; nothing feeds it yet).
5. Not checked on a real GPU or a phone. Card faces from another origin need CORS headers.

## Recent changes

- **2026-12-09 — R3.** The built-in component, its part, the Flow vocabulary and handlers, the
  texture helpers (`packReveal/art.ts`), `PackRevealStage.timeScale`, the component story.
  Runtime bytes re-recorded (`scripts/runtime-bytes/*.json`): every runtime's bundle grew by about
  2.9 KB gzip (the def, its params, the part's shell, the vocabulary and the handlers) and gained
  one lazy chunk of 11.9 KB gzip (the drawing), fetched on a game's first opening only.
  `flowEffects.ts` cannot be imported into a story alone (it initialises with the book-event map),
  so the story drives the seam.

- **2026-12-09 — R2 and the sequence.** `PackMesh` rendered for the first time and tuned (softer
  crinkle, a shorter light pour), `LightBurst`, `Sparks`, `PackRevealStage`, `<PackReveal>` and the
  sequence story. The slice uniform became a span (`uCut`), so a slice can start anywhere and run
  either way. Storybook here needed `pnpm exec storybook dev -p 6001` from `apps/lines` (the
  script's `public` argument is rejected by this Storybook version).

- **2026-12-09 — R1.** `CardMesh`, `TiltSpring`, `<PackCard>`, the story and the design doc. The
  first run failed to compile on WebGL1: `half` is a reserved word in GLSL ES 1.00 (renamed
  `halfSize`). Storybook pre-bundles `pixi-svelte`, so a shader edit needs a restart with
  `node_modules/.vite` cleared to show.
