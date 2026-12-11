# Pack Rip — status

> Design: [docs/design/pack-rip.md](../design/pack-rip.md) · Agent: _none yet — closest are
> `games-3d` (the three.js plugin) and `engine-pixi-svelte`_

**One-line state (2026-12-11):** a standalone page (`apps/pack-rip`, `pnpm --filter pack-rip dev`
→ http://localhost:3010) with the tier shelf, the 3D rip, wildcards that turn into higher-tier
bonus packs, the inventory and the collection, all on a mock backend and the owner's three
placeholder cards. WIP on branch `claude/project-thread-fimseh`.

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
- **2D rip**: the existing Pixi pack reveal behind the same `RipRenderer` interface.
- **Shell**: reward view with an HTML holo card (pointer tilt, CSS foil), wildcard discovery,
  CSS 3D wildcard flip, budget equation, previous pack, pending queue, collection with thumbnails.
  An opening joins the collection only once its card is face up (no spoilers).
- **Checked** in headless Chromium (SwiftShader): both renderers, every scenario, a five-pack tier
  ladder chain; no console errors. Recording: `pack-rip-3d-preview.mp4` in the project files.

## Open items

1. Where the app lives long term: its own repo vs here (asked the owner).
2. Real art: wrapper images per tier, card back, wildcard back. The painted stand-ins are
   placeholders; the 3D pack's look depends heavily on the wrapper art.
3. The real backend: replace `MockPackRipBackend` with an HTTP client of the same interface.
4. Not checked on a real GPU or a phone; no quality step for low-end phones yet (bloom off,
   pixel ratio 1).
5. Gyro tilt on phones.

## Recent changes

- **2026-12-11 — first WIP.** The page, the contract, the mock, the theme, both renderers, the
  three.js plugin.
