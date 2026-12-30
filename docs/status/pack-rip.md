# Pack Rip — status

> Design: [docs/design/pack-rip.md](../design/pack-rip.md) · Authoring plan:
> [docs/design/pack-template.md](../design/pack-template.md) · Agent: _none yet — closest is
> `engine-pixi-svelte`_

**One-line state (2026-12-11):** a standalone page (`apps/pack-rip`, `pnpm --filter pack-rip dev`
→ http://localhost:3010), one full-screen canvas of shaded 2D foil packs (the Pixi pack reveal's meshes): a draggable carousel,
the slice, the light, the card's rise, the rarity tease, the flip, and won mystery packs that open
in a chain. Mock backend and the owner's three placeholder cards. Online at
https://games.invisiblewall.org/packrip/ (the in-page mock).

## Online

`.github/workflows/pack-rip-publish.yml` builds the app on every push to main that touches it (or
`pixi-svelte`'s pack reveal), and by hand: it publishes `dist/` to the Invisible Test Server as game key
`packrip`, protocol `freePlay` (nothing is dealt there), POSTs /refresh and waits until the page
serves the new bundle. A launch without `rgs_url` runs the in-page mock.

## Current state

- **Several packs fan out, and a torn pack shows its cards** (2026-12-30, needs the `pack` runtime's
  next release). The owner asked for packs in front of each other that can be counted, "like the
  greeting cards" of his reference, and for the cards inside to show.
  - **The fan** (`packPlaces`, replacing the even rows): the first pack upright in front, each one
    behind turned a step further left about a point under the front pack and a little smaller, at most
    40° in all, fitted to the Foil Pack's room params. One slice still cuts them all; the tear now runs
    through them from the front pack back (`PackSpread` `RIPPLE`). This part needs no Rescaffold.
  - **The cards inside** (`PackCards`, drawn under each pack): the tops of the card backs stand out of
    the opening like stairs as the strip flies off, so they can be counted and no rarity shows. The Foil
    Pack has two new params, `cardsInside` and `cardBackImage`, fed for the pack in hand. Flow's new
    `takeCards {instance, count}` takes cards out: the starter calls it as each card emerges, and for
    all of them before several packs sink. A taken card slides up out of the pack, the furthest back
    first.
  - **An existing pack project** gets the fan from the runtime release, and the cards only after
    Rescaffold: its Pack component must declare the two params and its flow must call `takeCards`.
  - Checked: the fan and the cards on the meshes alone in headless Chromium (1 to 10 packs, wide and
    tall rooms; screens in `pack-fan/` of the project files), `check:pack-runtime` (the fan's places),
    `check:pack-starter`, `check:pack-project`. **Not seen in the played game:** `pack-play.mjs` drew an
    empty page in the cloud container on this day, on unchanged `main` too.

- **Packs open on a phone** (2026-12-29, needs the `pack` runtime's next release). The browser took a
  moving finger for its own page pan and cancelled the press, so no slice, shop turn or slider drag
  got past its first few pixels; a mouse never showed it. The pack game's canvas now has
  `touch-action: none` (`stockShelf`). `pack-play.mjs --touch` plays the whole session with a finger.

- **Grades, selling from the collection, and turbo** (2026-12-29, needs the `pack` runtime's next
  release). A card has a **Grade** (`PSA 10`; `PACK_CARD_FACTS`), first in its close-up and typed in
  Game Config. A collected card's close-up sells it, and the collection's **Sell all cards** sells all
  of it (`sellCollected`; demo credits only, the partner's server has no such call yet). With turbo
  on the starter's flow opens the pack as it is bought and shows all its cards (`$engine.turbo`);
  before, turbo only shortened the flow's waits.
- **An older pack project takes the newest starter** (2026-12-29): Rescaffold in `/admin`
  (`packStarterUpdate.ts`). A part whose fingerprint is one of the starter's own
  (`packStarterPrints.json`, from the 2026-12-28 starter on) is replaced; any other is the author's and
  stays. After changing the starter run `check:pack-project --update`, or the gate fails. Not carried
  over: Game Config (so no grades), sounds, effects and pictures.

- **The original reveal, and packs opened together** (2026-12-28, needs the `pack` runtime's next
  release). The owner: the original glowed in a different colour per rarity at the ripped pack, then the
  card popped out of it spinning. Old and new were filmed on a stepped clock and compared frame by
  frame.
  - **The climb is the pack's**: before each card the torn pack comes back up and plays `climb` once per
    rarity from the lowest, its inside (`lightPack` → the Foil Pack's `insideColor`) and the light behind
    it in that rarity's colour; then the card's `emerge` spins it up once round while the pack sinks. The
    card's own `tease` state is gone.
  - **As many packs as are opened** stand side by side (`PackSpread`: even rows, the size that fits the
    Foil Pack's room params), cut and torn by one slice, each with sparks.
  - **Results** run from the highest value down (`$engine.cardsByValue`), and so do the prices and the
    close-up. The line under the total counts the packs and their whole cost. Won packs shrink the more
    there are.
  - **Balance** in the header, hidden while a pack is opened. **Demo options**: random, or one pack or
    several, each without or with a mystery pack.
  - Fixed: the shop's background went black for a frame at each step of the quantity slider. A Foil
    Light, Pack or Card was rebuilt whenever its component was fed again, even with the same values, and a
    new light was drawn once before it was lit. Each is now kept until its art or size changes.
    `pack-play.mjs` moves the slider and measures the light in the very next frame.

- **The original page's look, in pack projects** (2026-12-28). The owner compared a new pack project
  with the live page: "looks nothing like the one we build stand alone". The starter was rebuilt
  screen by screen against captures of the page at `?renderer=2d`, wide and tall, with the features asked for
  the same day. It is 34 components now, and the files are `referenceLayouts/pack.ts` (screens),
  `packParts.ts` (pack, card, light, words), `packInterface.ts` (tiles, buttons, panels), `packNodes.ts`
  (shared builders).
  - **Drawn by the engine**: the page's printed wrapper and card back (`packReveal/print.ts`, shared
    with `apps/pack-rip`), its light (`PackLight`, the Foil Light part), and two-colour text
    (`<a>…</a>` with `accent`).
  - **Several packs**: 1 to 10 on a slider, bought and sliced together. All their cards are then dealt
    face down and turn over; one pack still reveals each card on its own.
  - **What's inside**: every card the selected pack can hold, with rarity and price range, worked out from
    the same demo rewards that deal it.
  - **Card details**: `PACK_CARD_FACTS` (card game, set, number, year, language, finish, condition,
    artist), edited in Game Config, shown beside a revealed card, in "What's inside" and in the
    close-up. The game server's contract carries the same optional fields.
  - A list item whose component has a **Size** takes that box in a game-fed list too, and is pressed
    only inside it: a glow around a tile no longer takes its neighbour's press.

  The three seeded cards are the live page's third-party placeholders, and must be replaced before
  any public release. `pack-play.mjs` plays all of it, wide and tall.

- **The original page's feel, in pack projects** (2026-12-28). The owner made a pack project and
  missed what the page does: one card per pack, no drag to open, a still shop, short packs. What
  changed, all of it usable in any component:
  - a repeater `direction: 'carousel'` (`engine-layout` `repeaterCarousel.ts`; the page's own rubber
    band, coast and spring), which feeds each item `fromCentre` and `offCentre`;
  - a listener action `track`, which sets a number input from the pointer, and a value binding's
    `input`, which reads a state machine input;
  - the Foil Pack's `sliceAt` / `sliceBy` (a slice that follows the finger) and `follow` on both foil
    parts (`PointerLean`: pointer, phone tilt, idle sway);
  - the Foil Pack is 380 × 669, the page's proportions; the slots' pack reveal keeps 380 × 560;
  - the default shelf's demo packs hold 3, 4, 5, 5 and 6 cards, as the page's do;
  - the starter's shop is one carousel in both orientations, with a halo in the pack's colour, and its
    pack is sliced open along the top, either way: past 80% it tears, past 40% when let go, else it
    closes. Sparks run at the slice's end. A tap no longer opens it.

  A placed effect's particles take no pointer now: a wide glow took the press of what lay beside it.
  **An existing pack project** gets the card counts and the engine from the `pack` runtime's next
  release; its screens, components and timelines are its own copies, so the shop and the slice come
  with a new project, or with Rescaffold (below).

- **The starter opening** (pack-template S3, 2026-12-23): what a new pack project will own, all of it
  authored content. `engine-layout/pack-starter` holds the screens, the components and one timeline
  per state of their state machines; `engine-flow-v2` `reference/packSeed.ts` is the flow: shop → the
  pack drops in → a drag along its top tears it → each card flies out face down, is teased once per rarity it
  climbs, turns over (a longer turn for the best rarity) and flies off → all of them fly back in a row
  → keep or sell → shop, and a collection. No rarity is named anywhere. Gates: `check:pack-starter`
  (Publish's own flow check, every key lands, no state jumps) and `scripts/playtest/pack-play.mjs`
  (played from shop to collection in a browser). Engine fix it needed: a value binding or a timeline
  arriving at exactly 1 (alpha, scale) or 0 (rotation) was not drawn, so an alpha keyed 0 then 1 stayed
  at 0 (`foldBoundTransform`).
  On a portrait screen the cards come back in lines of three and the collection is four across; the two
  collections are a list each, shown by orientation, since a list's arrangement cannot differ per
  screen shape. How many cards stand side by
  side is the Flow's `arrangeCards` (6, or 3 in portrait). `pack-play.mjs --portrait` plays it.
  Nine sounds and four of the six particle effects (the tear, the tease, the turn, the best card) are
  cues on the timelines; the slice's sparks and the shop's halo run while shown: `sfx:<name>`, or the effect's own name, which fires the one the component places. An
  effect takes the pack's light or the card's rarity colour. The effects are in `packEffects.ts`; the
  mp3s and the particle sheet are synthesised by `scripts/pack-starter/make-files.mjs`.
  **Not there yet:** a card's teases all
  sound at one pitch (a cue's rate is fixed on its timeline).
- **Game Maker creates it** (pack-template S4, 2026-12-23): `scaffoldProject` gives a `pack` project
  its config (`data/gameConfig/pack.json`), all its screens (kept whole), its
  components, their timelines, the flow, and its own sounds, particle sheet and effects
  (`packStarterFiles.ts`), so Invisible Sound and FX open on them; the launcher shows it every tool but the slot, arcade and
  card ones. A timeline id is lower case with underscores, because it is stored under its slug. Gate:
  `check:pack-project` makes a project, ships it, edits a screen, a timeline and a component through
  the editors' stores and finds each edit in the next bundle; what it ships was played with
  `pack-play.mjs --project`, in landscape and portrait. That play found a new project losing the
  starter's screen boxes (`mainSizesMap`), which drew a phone at nearly twice the size; the seed
  carries them now. Not tried in the signed-in launcher.
- **On the shared runtime** (pack-template S2, 2026-12-23): `apps/lines` built with
  `PUBLIC_IE_FAMILIES=pack` plays a pack project. `engine-game` `packDriver.ts` holds the shelf, the
  pack in hand, its cards, the won packs, the collection and the demo balance; `apps/lines`
  `game/packs.svelte.ts` feeds them to screens (repeater lists, `packs.*` values), to Flow
  (`PACK_VOCAB`) and to spawned components (`showCard`, `showPack`). It draws nothing itself. The
  contract and the demo moved to `game-config` (`packContract.ts`, `packDemo.ts`), which the live page
  uses too. Gates: `check:pack-runtime` (headless) and `scripts/playtest/pack-play.mjs` (a pack game of
  screens, components and one graph, in a browser). Flow fix it needed: in a For Each set to run at once, each
  iteration now reads the instance IT spawned; they all read the last one's before.
  **Not there yet:** the Component Editor
  has no picker for the values a card is fed.
- **The pack block** (`game-config` `packGame.ts`, pack-template PK1): the shelf (tiers, prices,
  colours, taglines, wrapper art, demo rewards), the rarity ladder, the card back and mystery-pack
  art, the page's colours and words, and the demo chances. The page (`theme.ts` `themeOf`) and the
  mock (`mockTiers`) read it through `resolvePack`; `theme/theme.json` beside the page is a pack
  block.
- **The pack game type** (pack-template PK2, first half): `pack` is a family and a kind; a
  project's Game Config stores the block beside `family: 'pack'` and `/config` edits its shelf and
  rarity ladder ([status/game-config](game-config.md)). Director has a draft family pack. The published page does not read a
  project's config yet (S5).
- **The opening is data** (pack-template PK3a): the block's `reveal` (`game-config`
  `packReveal.ts`) is a preset plus what was changed in its beats (`open`, `ladder`, `cardIn`,
  `flip`, `hold`, `cardOut`, `summary`, and overrides per rarity), and `PackStage2d` plays it. The
  default, "Slice and rise", is the opening as it was: old and new stage stepped side by side gave
  the same positions on 600 frames for a common, rare and legendary card, by hand and in turbo.
  Pack Lab's own `theme.json` uses "Reveal each, then all": every card flies out of the pack, flips,
  stays, flies off, then they all fly back in together. No editor yet (PK3b): it is JSON.
- **Several cards per pack**: `Opening.cards[]` in the contract, the mock and the proposed wire. A
  tier's demo `cards` says how many the mock deals (Pack Lab: 3, 4, 5, 5, 6), sharing the cards'
  part of the budget in steps of five cents, so amounts show cents when they have them. The result shows the
  total, a chip per card and the won packs.
- **Tier layer** (the owner's Pack Lab rules) in `packages/game-config/src/packDemo.ts`: budget per opening, the 35%
  split into cards + 1–3 won packs of a strictly higher tier (the top tier wins none), scenarios Random / Single
  card / Wildcard / Multi-pack / Tier ladder. Unchanged by the rebuild, as is the wire.
- **Stage** (`apps/pack-rip/src/stage2d.ts`, `PackStage2d`, behind the `PackStage` interface of
  `stage.ts`): every pack is a `PackMesh` and every card a `CardMesh` from `pixi-svelte/packReveal`,
  in one transparent Pixi canvas. The tier carousel (drag, coast, snap; the packs swing with the
  drag and turn under the pointer, so the foil's shine moves); the pack on offer is the same mesh
  that is then opened; the slice along the dotted line (either way, completes past 80% or on
  release past 40%); the strip peels off, light and sparks; the open pack climbs the rarity ladder (shake, flash, colour, closer);
  the card rises out back first in its rarity colour; flip; foil on the face. Won packs come out from behind the card 0.45 s after it
  lands, into slots right next to it; a mystery pack turns edge on and comes back as its tier's
  pack. Packs are 300:528 (20% taller than before).
- **Page**: full screen, no panels. Tier name, range, tier chips and the buy button under the
  carousel; rewards beside the card on wide screens and under it on a phone; "Open next pack" is
  the main button while a pack waits; collection drawer (totals, unopened packs, cards, a card
  viewer); demo scenarios popover (mock only); turbo; sound toggle (remembered); Space/Enter slice
  and flip, arrows browse.
- **Backend**: the slots' delivery profile picks the game server and session (`connection.ts`);
  `RgsPackRipBackend` speaks the proposed wire (design §3) and its `balance` is shown in the top
  bar when the server sends one. No game server ⇒ the mock.
- **Not used by the page any more**: the three.js stage (`engine-3d/packReveal`, `PackStage3d`). It
  is still in the repo; see open item 6.
- **Checked** in headless Chromium (SwiftShader): Multi-pack (three openings, unmask, collection)
  at 1400×860 and 390×780, Tier ladder's first opening, no console errors. svelte-check, eslint and
  the build pass. Screens: `pack-reveal/fable/` in the project files.

## Open items

0. A pack game authored in the Scene Editor and Component Editor, on the shared runtime
   ([pack-template](../design/pack-template.md), steps S1 to S6; the owner's direction of
   2026-12-23). This page stays as it is until that game replaces it (S5).
1. Where the app lives long term: its own repo vs here (asked the owner).
2. Real art: wrapper images per tier, card back, wildcard back. The painted stand-ins are
   placeholders; the pack's look depends heavily on the wrapper art.
3. The real backend: agree the wire with the backend team (design §3) and add a mock of it to
   `services/test-server`, so the published page can also be launched against a game server.
4. Not checked on a real GPU or a real phone: the look was tuned on a software renderer, so the
   foil's brightness wants one pass on real hardware. Sound was not heard at all
   (headless), only wired.
5. Gyro tilt on iPhone needs a permission prompt on a tap; not asked for yet.
6. Remove `engine-3d/packReveal` once the owner confirms the 2D look is the one to keep.

## Recent changes

- **2026-12-23 — rarities are the author's, and the plan changed.** `/config` adds, removes, moves and
  renames a rarity (its id is the game server's name for it) and sets a demo card count per tier.
  A preset's stronger build-up and the demo odds follow the ladder's order, not names. The planned
  tool Invisible Pack Lab and its opening timeline were built, then dropped before merging: the owner
  wants everything authored in the Scene Editor and Component Editor.
- **2026-12-23 — the pack game type (pack-template PK2, first half).** The `pack` family and kind
  in every family list, the block stored in the Game Config, the Pack game section of `/config`,
  the tools a pack project is shown, Director's draft family pack. A pack config is refused by
  Publish as unplayable until its own runtime is released.
- **2026-12-23 — the pack block (pack-template PK1).** What the page draws and what the mock deals
  moved out of `theme.ts` and `mockBackend.ts` into one block of the Game Config package, with a
  reader, a validator and a fixture (`packages/game-config/pack.fixture.ts`). The demo scenarios are
  built from the shelf (a shelf of one tier offers Random and Single card only). Checked in headless
  Chromium: the same shelf, the same five scenarios, a Multi-pack opening to its two mystery packs,
  no console errors.
- **2026-12-11 — squares on the foil on Android.** The wrapper's crinkle came from a hash computed in
  the shader, which Android GPUs round differently per cell, so the cells showed as a grid. It is now
  read from a baked noise texture (`pixi-svelte/packReveal/crinkleNoise.ts`). Not yet confirmed on
  an Android phone. Lesson: `docs/knowledge/lessons/engine.md`.
- **2026-12-11 — the common beat.** The ladder on the open pack starts with common's own flash, shake
  and colour (it started at uncommon, so a common card had no beat of its own).
- **2026-12-11 — anticipation on the pack.** The rarity build-up moved from the card's back to the
  open pack: after the tear, one beat per rarity step (shake, flash, the light turning that rarity's
  colour, the pack a step closer), then the card comes out already in its rarity colour. A common
  card comes straight out after the tear's flash.
- **2026-12-18 — won packs are a strictly higher tier again.** The owner confirmed the backend
  brief's rule over the 2026-12-11 one below; the mock, its demo scenarios (Wildcard €10 pack,
  Multi-pack €10 + €20, Tier ladder up to €100) and the docs follow it. A €100 pack never wins a pack.
- **2026-12-11 — won packs are the same price or cheaper** (replaced 2026-12-18, above). The owner's rule replaces the
  prototype's "strictly higher tier" (under which a €100 pack never gave a pack). Simulated over
  200,000 rips per tier, at least one pack / two or more: €5 9% / 4%, €10 19% / 4%, €20 19% / 10%,
  €50 35% / 9%, €100 35% / 17%. The demo scenarios were rewritten to fit (Tier ladder is now Pack
  chain).
- **2026-12-11 — click the pack.** A click on the middle pack of the carousel opens it, the same as
  the Rip pack button; a click on a side pack brings it to the middle.
- **2026-12-11 — halo.** A soft glow in the pack's colour sits behind the pack on offer and the pack
  being opened (it was in the 3D version and had been lost).
- **2026-12-11 — back to shaded 2D.** The owner preferred the earlier 2D shaded pack: the stage is
  now the Pixi pack reveal's meshes (carousel, Ready to Rip, rip, rewards), packs are 20% taller,
  and won packs show next to the card as it lands.
- **2026-12-11 — rebuilt.** One full-screen 3D stage for the whole flow (carousel, rip, rewards),
  new foil pack and card, sound, the page relaid around it; the 2D renderer removed.
- **2026-12-11 — keep opening.** Won packs read as packs (mystery pack → tier pack), the
  "Open next pack" loop and the "Your packs" list; the tier shelf became a swipeable carousel.

- **2026-12-11 — online.** The publish workflow; the page plays at
  https://games.invisiblewall.org/packrip/.
- **2026-12-11 — first WIP.** The page, the contract, the mock, the theme, both renderers, the
  three.js plugin.
