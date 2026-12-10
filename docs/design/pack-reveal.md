# Pack reveal: opening a card pack in 2D, with a 3D look

> Status: **R1–R3 built, in review (2026-12-09); R4–R5 planned.** Asked by the owner on 2026-12-09: the
> pack-opening moment of a gacha "pack rip" product (reference studied: a public pack-opening demo,
> played in demo mode), **front end only** — the prize pool, the outcome, the player's collection
> and the wallet belong to a backend someone else builds. Must run **inside our slot games**, so it
> is Pixi 2D: no three.js in a slot runtime (`runtime-bytes` keeps the four 2D runtimes
> byte-identical and three.js lives only in `arcade3d`). Current state:
> [status/pack-reveal](../status/pack-reveal.md).

## 1. What the moment is

One pack, one card (several packs play one after another, with a "1 / 3" counter):

1. **The pack** sits centred, lit, swaying a little in 3D. A dotted line across its top says
   *Slice to open*.
2. **Slice.** The player swipes along the line. The pack tears along the swipe: the strip above
   flies off turning in perspective, light bursts out of the opening, sparks fly.
3. **The card back** rises out of the pack and turns to face the player, a card with thickness.
4. **The tease.** Before it turns over, the back changes tint and glows by rarity (silver →
   blue → gold → purple), each step a beat the player waits on.
5. **The flip.** A tap turns the card over in perspective. Rare cards land with a foil sheen
   that follows the pointer (or the phone's tilt), a glare, glitter.
6. **The result** hands control back to the host (the slot, or the shell): the card, its
   rarity and its value. Keep / Sell are the host's buttons, not the reveal's.

**Skip** jumps to the result of the current pack; **turbo** shortens every beat (the game's turbo,
through the particle clock, as Element FX does).

## 2. Can Pixi do the 3D look? Yes, with meshes, not a 3D engine

Everything in the moment is a few flat things seen in perspective — a card (a thin box), a pack (a
bent sheet), a torn strip, sparks. None needs a depth buffer or a scene graph in 3D:

- **The card is a thin box drawn by one `Mesh`.** Its 3D pose (turn about X, Y, Z, lift toward
  the eye, focal length) is applied on the CPU to ~120 vertices a frame: the front and back quads
  and a strip around the rounded-rectangle outline for the edge. A convex box needs no depth
  sort: a face turned away from the eye is simply not drawn. Texture coordinates carry a `q`
  term so the art is perspective-correct on two triangles.
- **Light and foil are a fragment shader** fed the face's turned normal and the eye direction:
  diffuse + a moving specular glare, a back tint and rim glow for the tease, and foil styles
  (holo rainbow bands, glitter, metal) masked by an optional foil mask, driven by the angle the
  card is seen at — so tilting the card moves the foil, as on a real one.
- **Tilt** follows the pointer over the card (or the device's orientation) through a spring, with
  a slow idle sway when nothing drives it.
- **The pack** (R2) is the same idea on a subdivided sheet: a gentle bend over time and a normal
  map for the wrapper's crinkle. The tear cuts it into two meshes along the swipe (a jagged edge),
  and the strip flies with the card's pose maths. The light burst and sparks are the FX tool's
  particles; the screen flash is an Element FX.

What we reuse: the perspective maths of Element FX's `perspective` pass (`efxPerspective`), the
break family's "a still flown as `MeshSimple` pieces" approach for the strip, `@barvynkoa/particle-emitter`
effects authored in `/fx`, P10.4 drag / swipe for the slice, the turbo clock, and the component
state machine + Flow for the sequence.

## 3. Where it lives

| Piece | Home | Step |
|---|---|---|
| `CardMesh` — the thin card box, its pose, light, tint, foil | `packages/pixi-svelte/src/lib/packReveal/` (`pixi-svelte/packReveal`) | R1 |
| `TiltSpring` — pointer / gyro → pose, idle sway | same | R1 |
| `PackMesh` + the tear | same | R2 |
| `PackRevealStage` — the whole moment as one Pixi container (`enter → armed → tearing → rising → settle → tease → ready → flipping → shown → leaving`), `<PackReveal>` | same | R2–R3 |
| The built-in component `packReveal` (params: name, area, pack art, card back, sizes, five rarity slots) and its coded part `PackRevealPart`, which fetches the drawing as a lazy chunk on the first opening | `engine-layout` built-in components, `apps/lines/src/components` | R3 |
| Flow actions `packRevealOpen { target, cards, auto, holdOnReveal, blocking }`, `packRevealNext`, `packRevealSkip`; events `packRevealSliced`, `packRevealTeased`, `packRevealRevealed`, `packRevealDone` (no dots: a dot in a Flow name splits an event from its field) | `engine-flow-v2` standard vocabulary, `apps/lines/src/game/packReveals.ts` | R3 |
| Authoring: place and tune it in the Scene Editor, preview a rarity | launcher `/editor` | R4 |
| A slot trigger: a book event that opens a pack, its mock in the test server | `apps/lines`, `services/test-server` | R5 |

It is not a game kind: a slot game (or a thin shell) places the component and opens it from Flow.

## 4. The data contract (what the backend hands the front end)

Per pack opened, per card:

```ts
type RevealCard = {
	id: string;
	name: string;
	image: string;          // URL of the card face (the backend's CDN), or a baked art key
	rarity: string;         // an id the game maps to a back tint and a foil style
	value?: number;         // shown by the host, in the game's currency units
	foilMask?: string;      // optional URL: where on the face the foil shows
};
```

Card faces come from the backend at runtime, so they are **not** an R2 asset class of ours
(rule 8 does not apply to them); the pack art, the card backs and the frames are scene art and
ship through the existing art export. Until the backend exists, R5's mock deals cards from a
sample pool.

## 5. Build plan

- **R1 — the card.** `CardMesh` (pose, thickness, rounded corners, front / back, light, back tint
  and rim glow, foil: holo / glitter / metal, foil mask), `TiltSpring`, and a Storybook story with
  placeholder art that flips, tilts with the pointer and switches rarity. Gate: the story renders
  on WebGL1 and WebGL2 with no GL errors.
- **R2 — the pack and the tear.** `PackMesh`, the slice gesture, the strip flying off, the burst.
- **R3 — the sequence.** The stage and its state machine, the built-in component, the Flow
  vocabulary, skip, turbo, multi-pack, auto.
- **R4 — authoring** in the Scene Editor.
- **R5 — in a slot**: the book event, the mock, a sample game, a playtest playbook.

## 6. Not in scope

The shop (pack shelf, odds dialog, pack counter), the collection / activity / shipments screens,
the wallet and every server call: the owner will decide on them separately.
