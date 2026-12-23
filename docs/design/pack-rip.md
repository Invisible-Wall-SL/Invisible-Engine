# Pack Rip: a standalone pack-opening app with tiered packs

> Status: **WIP (2026-12-11)**, front end only. Asked by the owner on 2026-12-11: the card-opening
> experience as **an app of its own (not part of any slot)**, modelled on the owner's Pack Lab
> prototype (`pack_ripping_poc.html`) and the look of the funmachine.xyz pack_rip demo. Current
> state: [status/pack-rip](../status/pack-rip.md). The earlier in-slot reveal is
> [pack-reveal](pack-reveal.md).

## 1. What it is

- **A carousel of price tiers** (Core €5 · Rare €10 · Epic €20 · Mythic €50 · Apex €100): the
  packs themselves, shaded as foil, dragged left and right. The one in the middle is the one on offer.
- **One opening = one reward budget**, decided by the backend, split into **one or more cards + 0–3 won
  packs**. A won pack comes out as a sealed **mystery pack**; it turns once to show a pack of a
  **strictly higher tier** (the backend brief's rule, confirmed by the owner 2026-12-18; the top tier wins none), which opens in turn (recursively), free.
  `Σ card values + Σ won pack prices = budget`. This tier layer is the owner's must-keep.
- **The rip**: the pack comes to the middle, the player slices along the dotted line, the strip
  flies off, light and sparks pour out, and the open pack climbs the rarity ladder (one step at a
  time: a shake, a flash, the light in that rarity's colour, the pack a little closer). The card then
  rises out back first, already in its rarity colour, a tap flips it, and the face lands
  with its foil.
- **After it**: the card with its won packs right next to it as it lands, its value, "Open next pack" as the main button
  while any pack is waiting, the collection (cards, session totals, unopened packs). Skip, turbo
  (opens by itself, faster), sound.

One full-screen canvas of shaded 2D meshes carries all of it; the page's HTML is only the text and the buttons on top.
There is no flat pack or card picture anywhere in the flow (the collection's thumbnails aside).

## 2. Pieces

| Piece                                                                                                    | Home                                                                                 |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| The page (Svelte 5 + Vite, its own build)                                                                | `apps/pack-rip`                                                                      |
| The contract: `PackRipBackend` (`tiers()`, `open({ tierId, fromBonusPack })` → `Opening`), `CardRecord`  | `apps/pack-rip/src/types.ts`                                                         |
| The mock backend: the prototype's rules and its five demo scenarios, the owner's three placeholder cards | `apps/pack-rip/src/mockBackend.ts`                                                   |
| The pack block (everything an author owns) and the stand-in art painted when it names no image           | `game-config` `packGame.ts`, `apps/pack-rip/src/theme.ts`, `art.ts`, `public/theme/` |
| The sounds, synthesised (no audio files)                                                                 | `apps/pack-rip/src/sound.ts`                                                         |
| The stage: `PackStage2d`, built on the Pixi pack reveal's meshes (`PackMesh`, `CardMesh`, `LightBurst`)  | `apps/pack-rip/src/stage2d.ts`, `pixi-svelte/packReveal`                             |

**The page lays out, the stage fits.** The page names rectangles of its own layout (`setSlot`:
`shelf`, `hero`, `card`, `bonus:<id>`) and the stage fits its packs and its card into them, so CSS
alone decides where things sit on a phone, a desktop or a phone on its side. The stage takes a pack
through `prepare(source)` (the entrance, played while the backend answers) → `play(request)` (slice
to face-up card) → `showResult(wonPacks)`; a won pack shows its tier with `unmaskBonus`.

The stage is fetched as its own chunk at boot. `?quality=high|low` pins the drawing quality; by
default it steps down (device pixel ratio 1, then no bloom) when the frame rate does not hold.

## 3. Shipping and the backend

It ships like a slot: `index.html` + assets, served from any host. Which game server it talks to
and the player's session come from the same **delivery profile** the slots use
(`packages/delivery-profile`, `src/connection.ts`): baked with `PUBLIC_DELIVERY_PROFILE`,
repointed by a `config.json` beside the page, and, only while the profile allows it, by
`?rgs_url=` / `?sessionID=`; an operator's embed can hand over the token and service path
(`params.GameSettings`). No game server at all (a plain internal build) runs the mock.

The wire (`src/rgsBackend.ts`) is a **proposal** for the backend team, shaped like the slots'
batched actions so one RGS can serve both: `POST {url}?sid=…&seq=n` with
`[{ "action": "packTiers" }]` → `{ tiers }` and
`[{ "action": "packOpen", "context": { "tierId" } | { "fromBonusPack" } }]` → `{ opening }`, an
optional `balance` on every answer, `{ error: { code, message } }` on failure.

## 4. Art and authoring

The page draws only what the game's `pack` block names ([pack-template](pack-template.md) §2):
per tier a wrapper image (`art`, 300:528, the whole front) and a colour, a card back (`cardBack`,
255:361), the mystery pack's wrapper (`mysteryPackArt`), the rarity ladder, the page's colours and
words. The wrapper image is drawn on the bent pack mesh: the pillow, the crinkle and the shine are
the stage's, so flat art is enough (transparent pixels cut the pinked edge). Until a project's
config carries the block (pack-template PK2 to PK5), `theme/theme.json` next to the page (or
`?theme=<url>`) is that block; an unset wrapper or back is painted from the tier colour, so a block
with no images still plays. Card faces are NOT the block's art: they come from the backend's
database as URLs (served with CORS headers, since WebGL draws them).

## 5. Why shaded 2D, not 3D

The page was rebuilt once as a full three.js scene (2026-12-11, `engine-3d/packReveal`). The owner
preferred the art of the earlier shaded 2D pack reveal (`pixi-svelte/packReveal`: a mesh bent into a
pillow, lit as crinkled foil, turned in perspective), so the page draws every pack and card with
those meshes, and they turn under the pointer and with the carousel's drag. The pack is 20% taller
than the first one (300:528), the shape of a real card pack.

## 6. Not in scope

The backend (prize pool, outcomes, the database, wallet, collection storage), payments, the
shop's odds dialog, shipping. All amounts are demo credits; the mock's weights are placeholders,
not a proposed RTP.
