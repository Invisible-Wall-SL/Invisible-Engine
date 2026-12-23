# Pack template: making and changing Pack Lab in the pipeline

> **Status: plan, 2026-12-23; PK1 built.** Asked by the owner on 2026-12-23: the authoring tools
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

| Step                                       | Delivers                                                                                                                                                                                                                                                                             | Done when                                                                                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **PK1. The pack block** (built 2026-12-23) | `packGame.ts` (types, defaults, reader, validator, resolver); `apps/pack-rip` reads it instead of its own theme and mock constants; `theme/theme.json` is a pack block                                                                                                               | `pack.fixture.ts` passes; the page shows the same shelf and deals the same demo scenarios                                                      |
| **PK2. The family and the kind**           | `pack` in the family and kind lists and every copy of them; `GameConfigDoc.pack`; the `/config` Pack section; `FAMILY_TOOLS` and the hidden-tool notice; Game Maker creates a pack project with the default block                                                                    | A pack project is created in Game Maker and its block saved in `/config`; every slot, match-3, arcade and card doc normalizes byte-identically |
| **PK3. Invisible Pack Lab** (`/packs`)     | The editing page under the config's lease and History: shelf, ladder, art slots, colours, words; a live pack and card drawn with the game's own meshes; a test opening on the demo scenarios; the tool guide (hard rule 9)                                                           | An author changes a tier's price and colour and a rarity's foil and sees them on the pack before saving                                        |
| **PK4. Art through the chain**             | The pack art picker (a project image or an atlas region); a `packArt` exporter: export → `deploy/` → bake → pull → register (hard rule 8); `check:art-scope` fails a named picture that does not ship                                                                                | A wrapper made in Atlas Maker reaches the published page with no file copied by hand                                                           |
| **PK5. The `pack` runtime and Publish**    | `apps/pack-rip` boots a project's runtime bundle; the `pack` row in `RUNTIMES`; `runtime-release.yml` builds it; Publish, its gates and the current-games harness learn a game with no flow and no layout; Pack Lab becomes a pipeline project and `pack-rip-publish.yml` is retired | Pack Lab is published from Game Maker and plays at its address exactly as today; a canary pack game is rebuilt by the harness                  |
| **PK6. Words, sound, the wire, QA**        | The words through Localization; the sounds as Invisible Sound slots (the synth stays the fallback); a mock of the agreed pack wire in `services/test-server`; a playtest playbook; a `pack-games` build agent and `docs/knowledge/families/pack.md`                                  | A translated Pack Lab with authored sounds plays against the test server's mock                                                                |

The native export (phases 2 to 6 of [native-mobile-runtime](native-mobile-runtime.md)) packs the
same baked config, so nothing here is redone for the phones.

## 6. Decisions for the owner

1. **A tool of its own, or only a `/config` section?** Recommended: both, as for card games. The
   `/config` section is the plain form; Invisible Pack Lab is where the pack is seen while it is
   changed. PK3 can be dropped if the form is enough.
2. **Where art lives** (PK4): project images picked by path, atlas regions, or both. Recommended:
   both, since a wrapper is one large picture and usually not worth packing into an atlas.
3. **The game server's tiers.** With a real game server the shelf comes from `packTiers`. The plan
   treats the server's ids and prices as the truth and the block as their look, matched by id; a
   tier the server sends with no look is painted in a neutral colour.
