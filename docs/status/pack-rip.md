# Pack Rip — status

> Design: [docs/design/pack-rip.md](../design/pack-rip.md) · Agent: _none yet — closest are
> `games-3d` (the three.js plugin) and `engine-pixi-svelte`_

**One-line state (2026-12-11):** a standalone page (`apps/pack-rip`, `pnpm --filter pack-rip dev`
→ http://localhost:3010), rebuilt as one full-screen 3D scene: a draggable carousel of foil packs,
the slice, the light, the card's rise, the rarity tease, the flip, and won mystery packs that open
in a chain. Mock backend and the owner's three placeholder cards. Online at
https://games.invisiblewall.org/packrip/ (the in-page mock).

## Online

`.github/workflows/pack-rip-publish.yml` builds the app on every push to main that touches it (or
`packages/engine-3d`), and by hand: it publishes `dist/` to the Invisible Test Server as game key
`packrip`, protocol `freePlay` (nothing is dealt there), POSTs /refresh and waits until the page
serves the new bundle. A launch without `rgs_url` runs the in-page mock.

## Current state

- **Tier layer** (the owner's Pack Lab rules) in `mockBackend.ts`: budget per opening, the 35%
  split into card + 1–3 higher-tier packs, the top tier never splits, scenarios Random / Single
  card / Wildcard / Multi-pack / Tier ladder. Unchanged by the rebuild, as is the wire.
- **3D stage** (`engine-3d/packReveal`, `PackStage3d`): booster geometry with flat pinked seals and
  a pillow body, a foil normal map (seal ridges, creases fanning out of the seals), a studio of soft
  boxes as the reflection; the tier carousel (drag, coast, snap; the packs swing with the drag and
  turn under the pointer); the slice (drag either way, a guide blade shows the gesture, completes
  past 80% or on release past 40%); tear with a flying strip, light column, streaked sparks, ring,
  camera kick; the card rises out of the pack; tease up the rarity ladder; flip (two turns from
  epic up); foil in the face shader (`holo` rainbow bands, `glitter` flecks, `metal` sweep) that
  plays as the card tilts; won packs fly out from behind the card; a mystery pack turns once into
  its tier's pack. Device tilt (gyro) where the browser hands it over without a prompt.
- **Page**: full screen, no panels. Tier name, range, tier chips and the buy button under the
  carousel; rewards beside the card on wide screens and under it on a phone; "Open next pack" is
  the main button while a pack waits; collection drawer (totals, unopened packs, cards, a card
  viewer); demo scenarios popover (mock only); turbo; sound toggle (remembered); Space/Enter slice
  and flip, arrows browse.
- **Backend**: the slots' delivery profile picks the game server and session (`connection.ts`);
  `RgsPackRipBackend` speaks the proposed wire (design §3) and its `balance` is shown in the top
  bar when the server sends one. No game server ⇒ the mock.
- **Gone**: the 2D (Pixi) renderer and its toggle, the dashboard panels, every flat pack picture.
  The Pixi pack reveal stays in `pixi-svelte` for slot games.
- **Checked** in headless Chromium (SwiftShader, `?quality=high`): every scenario, a five-pack tier
  ladder, 1400×860 and 390×780, no console errors. svelte-check, eslint, `check:three-owner`,
  `check:engine-3d` and the build pass. Screens: `pack-reveal/fable/` in the project files.

## Open items

1. Where the app lives long term: its own repo vs here (asked the owner).
2. Real art: wrapper images per tier, card back, wildcard back. The painted stand-ins are
   placeholders; the 3D pack's look depends heavily on the wrapper art.
3. The real backend: agree the wire with the backend team (design §3) and add a mock of it to
   `services/test-server`, so the published page can also be launched against a game server.
4. Not checked on a real GPU or a real phone: the look was tuned on a software renderer, so the
   foil's brightness and the bloom want one pass on real hardware. Sound was not heard at all
   (headless), only wired.
5. Gyro tilt on iPhone needs a permission prompt on a tap; not asked for yet.

## Recent changes

- **2026-12-11 — rebuilt.** One full-screen 3D stage for the whole flow (carousel, rip, rewards),
  new foil pack and card, sound, the page relaid around it; the 2D renderer removed.
- **2026-12-11 — keep opening.** Won packs read as packs (mystery pack → tier pack), the
  "Open next pack" loop and the "Your packs" list; the tier shelf became a swipeable carousel.

- **2026-12-11 — online.** The publish workflow; the page plays at
  https://games.invisiblewall.org/packrip/.
- **2026-12-11 — first WIP.** The page, the contract, the mock, the theme, both renderers, the
  three.js plugin.
