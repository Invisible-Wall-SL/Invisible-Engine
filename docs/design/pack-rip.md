# Pack Rip: a standalone pack-opening app with tiered packs

> Status: **WIP (2026-12-11)**, front end only. Asked by the owner on 2026-12-11: the card-opening
> experience as **an app of its own (not part of any slot)**, modelled on the owner's Pack Lab
> prototype (`pack_ripping_poc.html`) and the look of the funmachine.xyz pack_rip demo. Current
> state: [status/pack-rip](../status/pack-rip.md). The earlier in-slot reveal is
> [pack-reveal](pack-reveal.md).

## 1. What it is

- **A shelf of price tiers** (Core €5 · Rare €10 · Epic €20 · Mythic €50 · Apex €100), each with
  its reward-budget range.
- **One opening = one reward budget**, decided by the backend, split into **one card + 0–3
  wildcards**. Each wildcard flips over to show a sealed pack of a **strictly higher tier**, which
  opens in turn (recursively). `card value + Σ bonus pack prices = budget`. This tier layer is the
  owner's must-keep.
- **The rip**: the pack sways in 3D, the player slices along the dotted line, the strip tears off,
  light pours out, the card rises, its back teases the rarity (colour steps up the ladder), a tap
  flips it, and the face lands with its foil.
- **Around it**: the reward view (card, wildcards, the budget equation), the pending wildcards
  queue, the session inventory and the collection (history). Skip and turbo.

## 2. Pieces

| Piece                                                                                                    | Home                                                         |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| The page (Svelte 5 + Vite, its own build)                                                                | `apps/pack-rip`                                              |
| The contract: `PackRipBackend` (`tiers()`, `open({ tierId, fromBonusPack })` → `Opening`), `CardRecord`  | `apps/pack-rip/src/types.ts`                                 |
| The mock backend: the prototype's rules and its five demo scenarios, the owner's three placeholder cards | `apps/pack-rip/src/mockBackend.ts`                           |
| The theme (everything an artist owns)                                                                    | `apps/pack-rip/src/theme.ts`, `public/theme/theme.json`      |
| `RipRenderer` — one interface, two drawings                                                              | `apps/pack-rip/src/renderers/`                               |
| The 3D drawing (three.js plugin)                                                                         | `packages/engine-3d/src/packReveal` (`engine-3d/packReveal`) |
| The 2D drawing (the Pixi pack reveal)                                                                    | `pixi-svelte/packReveal`                                     |

The renderer is chosen with `?renderer=3d|2d` or the header toggle; 3D is the default. Each is a
lazy chunk fetched on the first rip.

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

The page draws only what the theme names: per tier a wrapper image and a colour, a card back, a
wildcard back, the rarity ladder (id, label, colour, foil `none|glitter|metal|holo`, glow), the
shell's colours and words. `theme/theme.json` next to the page (or `?theme=<url>`) overrides any
of it; an unset wrapper or back is painted from the tier colour, so a theme with no images still
plays. Card faces are NOT theme art: they come from the backend's database as URLs (served with
CORS headers, since WebGL draws them).

## 5. Why 3D, and why a plugin

The owner chose between bitmaps-with-shaders and full 3D once it was clear this is its own app:
full 3D (real lighting, physical iridescent foil, bloom, a pack with volume) is the funmachine
look, and the in-slot constraint that made 2D necessary does not apply. three.js stays in
`engine-3d` (`check:three-owner`), reached only by this page's dynamic import, so no slot runtime
carries it.

## 6. Not in scope

The backend (prize pool, outcomes, the database, wallet, collection storage), payments, the
shop's odds dialog, shipping. All amounts are demo credits; the mock's weights are placeholders,
not a proposed RTP.
