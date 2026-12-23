# Pack template: making and changing Pack Lab in the pipeline

> **Status: plan, 2026-12-23; PK1, PK2 and PK3a built; PK3 and PK3b built except the art slots, which come with PK4.** Asked by the owner on 2026-12-23: the authoring tools
> that create and change Pack Lab from the launcher, using every pipeline tool it needs. This is
> Phase 1 ("Pack template") of [native-mobile-runtime](native-mobile-runtime.md) §5a and §7, written
> out as a build plan. The game itself is [pack-rip](pack-rip.md); current state:
> [status/pack-rip](../status/pack-rip.md).

## 1. Where it starts from

Pack Lab is `apps/pack-rip`: a hand-written page with its own build, published by its own workflow
as the test-server game `packrip`. Nothing in the launcher can change it. Its look was a `theme.ts`
in the app and its shelf (tiers, prices, demo odds) a constant in its mock backend.

**Done when** a pack game is created in Invisible Game Maker, its shelf, rarity ladder, art, words
and sounds are changed in the launcher with a live view of the real pack, and ☁ Publish puts it
online, with no code change and no workflow run. Pack Lab is the first game made that way and plays
exactly as it does today at every step.

## 2. What an author owns: the `pack` block

One block in the project's Game Config (`packages/game-config/src/packGame.ts`), sparse like every
other block: a value at its default is not stored.

| Part                                         | Fields                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| The shelf (`tiers`, cheapest first)          | id, name, price, colour, tagline, wrapper art; demo rewards            |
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

## 3. Which pipeline tools a pack game uses

| Tool                                   | What it does for a pack game                                                          | Step     |
| -------------------------------------- | ------------------------------------------------------------------------------------- | -------- |
| Invisible Game Maker                   | creates the project (kind `pack`), seeds the block, publishes                         | PK2, PK5 |
| Invisible Game Config                  | the Pack section: currency, locale, demo odds, Raw JSON                               | PK2      |
| **Invisible Pack Lab** (new, `/packs`) | the shelf, the ladder, art, colours and words beside a live pack, with a test opening | PK3      |
| Atlas Maker, ComfyUI, Sheet Maker      | make the wrapper, card back and mystery-pack art                                      | PK4      |
| Invisible FTP Browser                  | upload finished art                                                                   | PK4      |
| Invisible Localization                 | the page's words, per language                                                        | PK6      |
| Invisible Sound                        | the slice, the tear, each rarity beat, the flip (synthesised today)                   | PK6      |
| Invisible Test Server                  | serves the published game; a mock of the pack wire                                    | PK5, PK6 |
| Profiler, Bug Reports, the playtester  | as for every published game                                                           | PK6      |

A pack game has no reels, symbols, scenes or Flow graph, so it does **not** use Symbols, Win Text,
Scene Editor, Flow, Component Editor, Rigger, Flipbook, FX, Shader Graph, Characters or the Card
Library. `FAMILY_TOOLS` hides them for the family (PK2).

## 4. The runtime

Pack Lab keeps its own app. The other families are branches of `apps/lines`
([game-families](game-families.md) §6.4), because they reuse its board, HUD and Flow interpreter; a
pack game reuses none of them, and `apps/pack-rip` is also the reference the native runtime is
checked against. `runtimeFor()` is the seam that section left open for this: a `pack` row in
`RUNTIMES` whose build is `apps/pack-rip`, released to `_runtime/pack@<version>/` by the same
workflow and booted by the test server with `?runtime=1&project=<key>&k=<token>`, reading the
project's runtime bundle (the `pack` block and the art index) the way `apps/lines` does. The four
existing runtimes do not change by a byte.

## 5. Build plan

Each step is its own pull request, leaves Pack Lab playing as before, and is proven by a gate.

| Step                                                                           | Delivers                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Done when                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PK1. The pack block** (built 2026-12-23)                                     | `packGame.ts` (types, defaults, reader, validator, resolver); `apps/pack-rip` reads it instead of its own theme and mock constants; `theme/theme.json` is a pack block                                                                                                                                                                                                                                                                                                              | `pack.fixture.ts` passes; the page shows the same shelf and deals the same demo scenarios                                                                                                                                                         |
| **PK2. The family and the kind**                                               | `pack` in the family and kind lists and every copy of them; `GameConfigDoc.pack`; the `/config` Pack section; `FAMILY_TOOLS` and the hidden-tool notice; Game Maker creates a pack project with the default block                                                                                                                                                                                                                                                                   | A pack project is created in Game Maker and its block saved in `/config`; every slot, match-3, arcade and card doc normalizes byte-identically                                                                                                    |
| **PK3. Invisible Pack Lab** (`/packs`; built 2026-12-23 without the art slots) | The editing page under the config's lease and History: shelf, ladder, art slots, colours, words; a live pack and card drawn with the game's own meshes; a test opening on the demo scenarios; the tool guide (hard rule 9)                                                                                                                                                                                                                                                          | An author changes a tier's price and colour and a rarity's foil and sees them on the pack before saving                                                                                                                                           |
| **PK4. Art through the chain**                                                 | The pack art picker (a project image or an atlas region); a `packArt` exporter: export → `deploy/` → bake → pull → register (hard rule 8); `check:art-scope` fails a named picture that does not ship                                                                                                                                                                                                                                                                               | A wrapper made in Atlas Maker reaches the published page with no file copied by hand                                                                                                                                                              |
| **PK5. The `pack` runtime and Publish**                                        | `apps/pack-rip` boots a project's runtime bundle; the `pack` row in `RUNTIMES`; `runtime-release.yml` builds it; Publish, its gates and the current-games harness learn a game with no flow and no layout; Pack Lab becomes a pipeline project and `pack-rip-publish.yml` is retired; Deliver packages a pack game for a partner as it does a slot, and the page reads the operator's own settings (`GameSettings.config`: currency, language), not only its token and service path | Pack Lab is published from Game Maker and plays at its address exactly as today; a canary pack game is rebuilt by the harness; a build delivered with a partner's profile plays on the partner's page, against the server its `config.json` names |
| **PK6. Words, sound, the wire, QA**                                            | The words through Localization; the sounds as Invisible Sound slots (the synth stays the fallback); a mock of the agreed pack wire in `services/test-server`; a playtest playbook; a `pack-games` build agent and `docs/knowledge/families/pack.md`                                                                                                                                                                                                                                 | A translated Pack Lab with authored sounds plays against the test server's mock                                                                                                                                                                   |

The native export (phases 2 to 6 of [native-mobile-runtime](native-mobile-runtime.md)) packs the
same baked config, so nothing here is redone for the phones.

## 6. Authoring and animating the opening (owner, 2026-12-23)

The owner wants to author and animate the unpacking itself, not only its colours: for instance an
opening in the style of the mobile game AdVenture Capitalist, where the container is tapped open
and its cards are revealed one after another, then shown together. Today the opening is code: one
fixed sequence in `stage2d.ts` (slice, strip, light, rarity ladder, rise, flip) with its timings
inline.

**The opening becomes data: a `reveal` in the pack block**, played by the stage and edited in
Invisible Pack Lab.

- **Beats, in order.** Each beat is one of a closed list the stage knows how to play: `enter` (the
  pack arrives), `open` (how the player opens it: `slice`, `tap`, `hold` or `auto`), `burst` (light
  and sparks), `ladder` (one step per rarity), `cardOut` (how a card leaves the pack: `rise`,
  `flyOut`, `deal`), `flip`, `settle` (where the card parks), `summary` (every card of the opening
  together), `wonPacks`. A closed list, as for card effects and Flow nodes: no scripts.
- **Each beat's feel.** Duration, delay, easing (the names in `constants-shared/motionLibrary`),
  shake, flash, scale and travel, the light's strength, and the sound it plays. A rarity may
  override any of them, so a legendary holds longer and shakes harder.
- **Presets.** "Slice and rise" is today's opening, value for value, and is the default, so a
  block with no `reveal` plays exactly as now. "Tap and reveal" is the tap-open, one-card-at-a-time
  opening with a summary. An author starts from a preset and changes it.
- **In Pack Lab:** a timeline of the beats beside the live pack, with play, scrub and replay, a
  rarity picker and a card-count picker, so every change is seen on the real meshes at once.
- **Several cards per pack (owner, 2026-12-23: yes).** A pack holds several cards and may also hold
  mystery packs or other packs. The contract today deals one card and up to three won packs per
  opening ([pack-rip](pack-rip.md) §3), so `Opening.card` becomes `Opening.cards[]`
  (`Σ card values + Σ won pack prices = budget`), in the page's contract, the mock, the proposed
  wire and the backend brief. How many cards a tier's pack holds is the game server's; the block
  carries a demo count per tier for the mock.

**The opening the owner asked for (2026-12-23), the "Reveal each, then all" preset:** it should feel
like a video game. After the pack opens, every card found in it is revealed on its own, one after
another, each flying in and flying out; when all have been shown they come back together, flying
in to one view of the whole pull, with the won packs. No reference recording exists, so the preset
is tuned by eye in Pack Lab and shown to the owner as a capture.

**The shape of the data** (built in PK3a; the exact values and ranges are `PACK_REVEAL_FIELDS` in
`game-config` `packReveal.ts`):

| Part            | What it sets                                                                                                |
| --------------- | ----------------------------------------------------------------------------------------------------------- |
| `open`          | by `slice`, `tap` or `auto`; seconds, shake, flash, how many sparks                                         |
| `ladder`        | on or off, seconds per rarity step, shake and flash per step                                                |
| `cardIn`        | `rise` or `flyIn`, from where, seconds, easing (`backOut` overshoots), arc, spin                            |
| `flip`          | by a tap, by itself after a delay, or the card `arrives` face up; seconds                                   |
| `hold`          | how long a revealed card stays, or until a tap                                                              |
| `cardOut`       | to where (`stack` keeps it in view), seconds, easing, arc, spin                                             |
| `summary`       | layout (`grid`, `row`, `fan`), from where, seconds, stagger, easing, arc, spin; a pack of one card has none |
| `rarities.<id>` | overrides of `ladder` to `cardOut` for one rarity                                                           |
| `sounds`        | the sound of each beat (PK6)                                                                                |

Easings are a closed list of names; distances are in card heights and positions are named anchors
(`pack`, `stack`, `offLeft`, `offRight`, `offTop`, `offBottom`), so one reveal fits a phone
and a desktop.

It is two steps; PK3a came before PK3, so the tool is built on a stage that already plays data:

| Step                                                               | Delivers                                                                                                                                                                          | Done when                                                                                                                                     |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **PK3a. Several cards, and the reveal as data** (built 2026-12-23) | `Opening.cards[]` in the contract, the mock and the wire proposal; the `reveal` block, its reader, validator and presets; `stage2d.ts` plays beats instead of its inline sequence | "Slice and rise" on a one-card pack matches today's opening at fixed times; "Reveal each, then all" plays a five-card pack with its won packs |
| **PK3b. The reveal editor** (built 2026-12-23)                     | The timeline in Invisible Pack Lab; several cards in the stage, the mock and the summary                                                                                          | An author builds the tap-and-reveal opening of a five-card pack without code and replays it per rarity                                        |

## 7. Decisions for the owner

1. **A tool of its own, or only a `/config` section?** Both, as for card games (2026-12-23, the
   recommended option; the owner can still change it). The `/config` section is the plain form;
   Invisible Pack Lab is where the pack is seen while it is changed.
2. **Where art lives** (PK4): project images picked by path, atlas regions, or both. Recommended:
   both, since a wrapper is one large picture and usually not worth packing into an atlas.
3. **The game server's tiers.** With a real game server the shelf comes from `packTiers`. The plan
   treats the server's ids and prices as the truth and the block as their look, matched by id; a
   tier the server sends with no look is painted in a neutral colour.
4. **Several cards in one pack** (§6): **yes** (owner, 2026-12-23), with mystery packs and other
   packs beside them.
5. **The reference opening** (§6): no recording; the owner described it (§6) and judges it from a
   capture of the preset.
6. **The backend brief** (`pack-reveal/Pack Rip backend wire brief for the RGS team.pdf`, 2026-12-11)
   says one card per opening. It needs a revision for `cards[]` before it goes to the game server
   team again; has it been sent?
