# Pack Rip — status

> Design: [docs/design/pack-rip.md](../design/pack-rip.md) · Agent: _none yet — closest are
> `games-3d` (the three.js plugin) and `engine-pixi-svelte`_

**One-line state (2026-12-11):** a standalone page (`apps/pack-rip`, `pnpm --filter pack-rip dev`
→ http://localhost:3010) with the tier shelf, the 3D rip, wildcards that turn into higher-tier
bonus packs, the inventory and the collection, all on a mock backend and the owner's three
placeholder cards. Online at https://games.invisiblewall.org/packrip/ (the in-page mock).

## Online

`.github/workflows/pack-rip-publish.yml` builds the app on every push to main that touches it (or
`packages/engine-3d`), and by hand: it publishes `dist/` to the Invisible Test Server as game key
`packrip`, protocol `freePlay` (nothing is dealt there), POSTs /refresh and waits until the page
serves the new bundle. A launch without `rgs_url` runs the in-page mock.

## Current state

- **Tier layer** (the owner's Pack Lab rules) in `mockBackend.ts`: budget per opening, the 35%
  split into card + 1–3 higher-tier packs, the top tier never splits, scenarios Random / Single
  card / Wildcard / Multi-pack / Tier ladder.
- **3D rip** (`engine-3d/packReveal`, `PackReveal3d`): pillow pack built from the wrapper image
  with crinkle, clearcoat and iridescence; dotted slice line, drag to cut (either direction,
  completes past 82% or on release past 45%), the strip tears off on a zigzag, light and sparks
  pour out, the card (a rounded box with a rim) rises, the back's emissive climbs the rarity
  ladder, tap to flip (two turns for epic and up), physical foil per rarity, bloom, pointer tilt,
  skip, turbo.
- **Backend**: the slots' delivery profile picks the game server and session
  (`connection.ts`); `RgsPackRipBackend` speaks the proposed wire (design §3). Checked against a
  throwaway local server with `?rgs_url=localhost:3011&sessionID=…`: tiers, an opening with a
  bonus pack. The internal default profile sends credentials, so a dev server must echo the
  origin (as the test server does for slots). No game server ⇒ the mock.
- **2D rip**: the existing Pixi pack reveal behind the same `RipRenderer` interface.
- **Tier carousel**: the tiers in their pack colours, centred one selected; swipe, arrows or
  arrow keys move it, and the tier that comes to rest in the middle is picked.
- **Won packs**: a bonus pack lands as a sealed mystery pack that reveals its tier; "Your packs"
  lists every unopened one, and "Open next pack" opens them one after another (it also shows on
  the ready screen while any wait), so a tier ladder plays straight through.
- **Shell**: reward view with an HTML holo card (pointer tilt, CSS foil), wildcard discovery,
  CSS 3D wildcard flip, budget equation, previous pack, pending queue, collection with thumbnails.
  An opening joins the collection only once its card is face up (no spoilers).
- **Checked** in headless Chromium (SwiftShader): both renderers, every scenario, a five-pack tier
  ladder chain; no console errors. Recording: `pack-rip-3d-preview.mp4` in the project files.

## Open items

1. Where the app lives long term: its own repo vs here (asked the owner).
2. Real art: wrapper images per tier, card back, wildcard back. The painted stand-ins are
   placeholders; the 3D pack's look depends heavily on the wrapper art.
3. The real backend: agree the wire with the backend team (design §3) and add a mock of it to
   `services/test-server`, so the published page can also be launched against a game server.
4. Not checked on a real GPU or a phone; no quality step for low-end phones yet (bloom off,
   pixel ratio 1).
5. Gyro tilt on phones.

## Recent changes

- **2026-12-11 — keep opening.** Won packs read as packs (mystery pack → tier pack), the
  "Open next pack" loop and the "Your packs" list; the tier shelf became a swipeable carousel.

- **2026-12-11 — online.** The publish workflow; the page plays at
  https://games.invisiblewall.org/packrip/.
- **2026-12-11 — first WIP.** The page, the contract, the mock, the theme, both renderers, the
  three.js plugin.
