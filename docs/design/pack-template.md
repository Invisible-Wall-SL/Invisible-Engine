# Pack template: a pack game authored in the Scene Editor and Component Editor

> **Status: plan rewritten 2026-12-23 on the owner's direction; S1 to S4 are built.** The owner, that day:
> "I do not want it fixed, I want everything to be authored in the scene editor and component
> editor with state machines." So a pack game runs on the shared runtime (`apps/lines`) like every
> other family: its pages are screens, its packs and cards are components with timelines and state
> machines, and its opening is a Flow graph. This replaces the first plan, a hand-written page
> with a tool of its own (Invisible Pack Lab, `/packs`), whose PK1 and PK3a are on `main`.
> The live page is [pack-rip](pack-rip.md); current state: [status/pack-rip](../status/pack-rip.md).

## 1. Where it starts from

The live Pack Lab is `apps/pack-rip`: its own page, its own build, its own workflow. Its shelf,
results and collection are HTML and CSS in one file, and its opening is code
(`stage2d.ts`) that reads numbers from a `reveal` block. An author can change those numbers and
nothing else.

**Done when** Invisible Game Maker creates a pack project that plays, and an author can move, restyle,
add, remove and re-animate anything on any of its screens, the opening included, in `/editor` and
`/flow-v2`, then publish it with no code change. Several versions can then be made and shown as
several projects.

## 2. What an author owns: the `pack` block

One block in the project's Game Config (`packages/game-config/src/packGame.ts`), sparse like every
other block: a value at its default is not stored.

| Part                                         | Fields                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| The shelf (`tiers`, cheapest first)          | id, name, price, colour, tagline, wrapper art; demo rewards            |
| The demo's cards (`cards`)                   | id, name, picture, rarity, and the eight details a collector reads     |
| The rarity ladder (`rarities`, lowest first) | id, label, colour, foil (`none`, `glitter`, `metal`, `holo`), glow     |
| Art                                          | card back, mystery-pack wrapper (the tier wrappers sit on their tiers) |
| The page                                     | title, eyebrow, currency, locale, seven colours, twelve words          |
| Demo play                                    | the chance of each reward step (`demoWeights`)                         |

It never holds an outcome. The game server decides every opening and owns the card faces
([pack-rip](pack-rip.md) §3); the demo rewards and chances only feed the mock that plays when no
game server is connected, and are placeholders, not a proposed RTP. Where the game server sends a
tier's price, the server's price wins.

`normalizePack` reads a stored block and drops what it cannot read; `validatePack` refuses an
author's mistake (a tier with no price, two tiers at one price, demo rewards that do not line up
with the demo chances); `resolvePack` fills every default. The defaults are Pack Lab as it shipped
before the block existed.

## 3. What the editors already do, and what is missing

Read from the code on 2026-12-23.

| The opening needs                                 | Today                                                                                                                             | Missing                                                   |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Pages: shelf, opening, results, collection        | Screens, shown and hidden by Flow; a repeater draws one component per item of a list and can scroll                               | the lists: shelf, opened cards, won packs, collection     |
| A pack and a card that animate                    | Component timelines and state machines, per placed or spawned instance; keys on position, scale, rotation, alpha, tint, effects   | nothing                                                   |
| The 3D foil card and the tearing pack             | The meshes exist (`pixi-svelte/packReveal`), but only inside the coded `packReveal` component, which plays its own fixed sequence | **a node for each, with their own keyable channels**      |
| Slice or tap to open                              | Pointer listeners on any node, `swipe` and drag included, that set an input or raise an event                                     | a cut that follows the finger, as a behaviour of the pack |
| One card after another                            | Flow's For Each (in sequence), Spawn, Wait for state, Despawn                                                                     | the opening's cards as a list Flow can loop               |
| Each rarity looks and behaves differently         | Conditions on number inputs; engine-fed values per instance, as a card game's frames have                                         | the rarity's place on the ladder, colour and foil, fed in |
| The timeline drawn on the real thing while edited | The stage previews state machines, rigs and effects                                                                               | the pack and card meshes on that stage                    |

Two of these are real work: the two mesh nodes with their preview, and the family that feeds the
game's data to screens and Flow. The rest is authored content.

## 4. How a pack game is built

- **The page's own feel, authored** (2026-12-28): a `carousel` list feeds each item how far it is from
  the middle, a listener can `track` the pointer with a number input, a binding can read that input, and
  the foil parts have `sliceAt`, `sliceBy` and `follow`. The starter uses all four.
- **The page's own look, authored** (2026-12-28): the starter is the live page screen by screen, plus
  several packs opened with one slice, "What's inside", the collector's details of each card and the
  demo menu. A third node, Foil Light, draws the page's rays and halo; the Foil Pack prints its own
  wrapper from its tier's colour, name and price when it has no art.
- **Two nodes, Foil Card and Foil Pack.** They draw `CardMesh` and `PackMesh` inside any component.
  A timeline can key, on the card: `turn`, `tilt`, `lift`, `glow`, `foil`, `tintAmount`; on the pack:
  `turn`, `tilt`, `lift`, `tear`, `light`. Art, colours and foil style are properties, bindable to
  the component's params as an image or a colour is. The coded `packReveal` component stays for
  slots and is not used here.
- **Components.** `Pack` (states: idle, opening, torn, gone), `Card` (states: hidden, flyIn, back,
  tease, reveal, flyOut, gathered), `ShelfTile`, `WonPack`, `RarityTag`. They ship as ordinary
  starters that the project owns and can change or replace.
- **Rarities stay a list the author edits** (§2). A card gets `rarity` (its place counted from the
  bottom), `fromTop` (counted from the top, 0 = the best), the rarity's label, colour and foil. A state
  machine sends `fromTop == 0` to a bigger reveal, so adding or removing a rarity breaks nothing.
- **Flow runs the opening.** The starter graph: buy → show the opening screen → wait for the pack to be
  torn → For Each card: spawn it, step the tease once per rarity step, wait for its reveal, let it
  fly out, despawn → For Each card again: spawn it in the gathered layer, staggered → show the
  won packs → the player keeps or sells. An author can reorder, drop or add any step.
- **The `pack` family** (`apps/lines/src/families/pack.ts`, with its `off/` twin) holds the
  shelf, the purchase, the opening and the collection. It gives Flow a vocabulary (`PACK_VOCAB`:
  buy, take a won pack, open, keep, sell; the lists `cards`, `wonPacks`, `shelf`, and each card's own
  `steps`) and the screens their lists and values. `showCard` and `showPack` give a spawned component
  its card's or pack's values. It never decides an outcome: the game server does, or the demo mock.
- **Its own runtime** `pack`, a row in `RUNTIMES` built from `apps/lines` with
  `PUBLIC_IE_FAMILIES=pack`, as match-3 and cards are, released by dispatch only until a pack game is
  published (S5). The other runtimes carry its seam's stub and nothing else of it; the current-games
  proof covers them.

## 5. What is reused, replaced and dropped

| Piece                                                              | Fate                                                                                   |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| The `pack` block: shelf, prices, rarity ladder, demo chances (PK1) | **Kept**, edited in Invisible Game Config                                              |
| The pack kind in Invisible Game Maker                              | **Kept**; its seed gains screens, components and a Flow graph (S4)                     |
| The card, pack, light and spark meshes                             | **Kept**, offered as nodes (S1)                                                        |
| The contract (`Opening.cards[]`), the demo mock, the wire proposal | **Kept**, moved behind the family (S2)                                                 |
| The `reveal` block and `stage2d.ts` (PK3a)                         | **Replaced** by component timelines and Flow; stay only while the live page needs them |
| The live page's HTML, colours and words in the block               | **Replaced** by screens and components                                                 |
| Invisible Pack Lab (`/packs`) and its opening timeline (PK3, PK3b) | **Dropped** before it shipped; the Scene Editor does its job                           |
| `apps/pack-rip` and `pack-rip-publish.yml`                         | Stay online untouched until the new game replaces them (S5), then removed              |

## 6. Build plan

Each step is its own pull request and leaves every current game, and the live page, as they are.

| Step                                     | Delivers                                                                                                                                                               | Done when                                                                                                                             |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **S1. Foil Card and Foil Pack nodes**    | The two node kinds, their timeline channels, the runtime drawing, the stage preview in `/editor`, export of the art they name                                          | An author builds a Card component, keys a flip and a glow, and sees it on the real mesh in Animate                                    |
| **S2. The family on the shared runtime** | `families/pack.ts`, its lists, values and Flow vocabulary; the demo mock; the `pack` runtime row                                                                       | A baked test project buys and opens a five-card pack, driven only by its screens and Flow; no other runtime carries the family's code |
| **S3. The starter opening**              | The starter components with their state machines and the starter Flow: "Reveal each, then all", authored, not coded                                                    | The opening matches today's preset by eye, on a capture shown to the owner                                                            |
| **S4. A new pack project plays**         | Game Maker seeds the screens, components and Flow for a pack project; `FAMILY_TOOLS` opens Scene Editor, Flow, Rigger, FX, Sound and the rest to the family            | A pack project made in Game Maker plays at once, and moving a card in `/editor` moves it in the game                                  |
| **S5. Publish and iterate**              | Publish for the family, the playtest playbook, the canary game in the current-games harness; the live page is replaced                                                 | Two different versions of the game are online at two addresses                                                                        |
| **S6. The partner's server**             | After a version is chosen: the revised server brief, a mock of the agreed wire in `services/test-server`, partner packaging and the operator's settings, as for a slot | A delivered build plays against the server its `config.json` names                                                                    |

Words, sound, effects and art need no step of their own (the starter's sounds and particles came
with S4): screens, components and Flow already carry them through Localization, Invisible Sound, FX and the atlas tools.

## 7. Decisions

1. **Everything is authored in the Scene Editor and Component Editor, with state machines**
   (owner, 2026-12-23). Closes "a tool of its own, or a `/config` section": no tool of its own.
2. **Several cards in one pack**, with mystery packs and other packs beside them (owner, 2026-12-23).
3. **The opening**: every card is revealed on its own, then all come back together, each flying in and
   out, like a video game (owner, 2026-12-23). No recording exists; it is judged from a capture.
4. **Rarities can be added and removed** and nothing names one in code (owner, 2026-12-23).
5. **Pre-production** (owner, 2026-12-23): the 2026-12-11 server brief has not been sent, and
   different versions are shown first. It says one card per opening, so it is revised before it goes
   (S6).
6. **The game server's tiers** are the truth for ids and prices; the block gives their look, matched by
   id, and a tier with no look is painted in a neutral colour.
