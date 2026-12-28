# ADR-0016 — Repaint runs: new UI art for a game that already exists

- **Status:** proposed (waits for the owner)
- **Date:** 2026-12-28
- **Scope:** a Director run that takes an existing game and a style reference, and gives the game's
  UI new art. Layout, behaviour, timelines, Flow and math stay as they are. Covers the run kind, the
  UI recipe, what may be changed, how the result reaches the original game, and Pack Lab.
- **Owner's request (2026-12-28):** "I like the way the UX is, I just do not like the UI art, and I
  would like the art to be generated from a different image that is a reference", and "like using the
  director to improve a game art, instead of having it make the all game from scratch".
- **Builds on:** ADR-0002 (adapters), ADR-0003 (run state), ADR-0005 (mockups), ADR-0006 (costs),
  ADR-0008 (recipes, blueprint cards), ADR-0011 (component art), ADR-0012 (run kinds).

## Context

What the code does today (`83803df`):

- **Two run kinds.** `create | repair` (`services/director-worker/src/runState.ts:44`). A create run
  copies a template and re-themes it. A repair run fixes a bug in place and may not touch art
  (`repair_art`, ADR-0012). Neither repaints a game that exists.
- **A style reference barely reaches the art.** An image tagged "Style reference only" gives its
  colours and nothing else: `mockups/analyze.ts:232` skips the analyst for it. `atlas.set_refs`
  accepts a mockup *crop*, not the style image (`ops/atlasSetup.ts:396`).
- **The UI recipe is weak.** The default for the "UI kit" group is `sdxl` then `birefnet`
  (`blueprints/catalogue-draft.md` §F). Each piece is invented alone from text, so pieces don't match.
- **Better parts are already in the repo.** `qwen_character_pose` edits one picture guided by a
  second one, on our own GPUs, with a clear licence (`docs/reference/model-licences.md`). That is the
  mechanism UI needs: the piece gives the shape, the reference gives the look. It has never been run
  on a GPU.
- **A new pack game has no UI art to replace.** Its screens "name no art" (`docs/status/pack-rip.md`):
  buttons, tiles and panels are `rect` nodes, flat colour with a corner radius. Swapping pictures
  under the same names would change nothing. Director's builder can re-point a sprite but cannot turn
  a shape into one (`scene.update_nodes`, `components.update_art`).
- **The Pack Lab that is online can't be repainted by any tool.** It is `apps/pack-rip`, a
  hand-written page whose shelf is HTML and CSS. The version made of screens and components is built
  up to S4 of [pack-template](../../design/pack-template.md), but its runtime is not released and it
  can't be published (S5).

## Options

1. **Work in place on the game.** Players are safe, since they get the published snapshot, but people
   editing the project would see half-done art, and there is no clean way back. Rejected.
2. **Use a create run with the game as its template.** Close, but it ends in a second game, needs an
   admin to mark the template, re-themes everything, and can't dress plain shapes. Rejected.
3. **A third run kind on a draft copy, with an Apply step.** Recommended.

## Decision

### 1. The run kind `repaint`

- Started from **Repaint UI** on the game's card in Invisible Game Maker, or from Director's New
  screen as a second choice beside "New game". It needs the `director` tool, Game Maker and the
  project in scope.
- It makes a full copy of the project (`duplicateProject`, as `copyTemplate` does) named
  "`<game>` · repaint". Everything the run writes goes to the copy.
- The owner sets: the **style reference** (one to three images), **which screens**, notes, and the
  budget cap. No mockup of the game's own screens is needed; the run captures them itself.
- `kind` gains `repaint`, and the run records the source project and the ETag of every doc it may
  later change. A project with a live run is refused, as today.

### 2. Steps and checkpoints

| Step | What happens | The owner decides |
|---|---|---|
| Inventory | Code, not a model, lists every UI piece on the chosen screens: sprites, and plain shapes that could carry art. Shapes that look the same become one piece, e.g. one "main button" for all main buttons | **Piece list:** keep, drop or merge pieces |
| Look | One screen capture is painted over in the reference's style, three versions. It is a target picture, never shipped | **Look:** pick one, or redo with a note |
| Pieces | Each piece is rendered from its own flat shape plus the approved look | **Pieces:** as today's region batches |
| Dress | The builder puts the art on the copy's screens; QA compares before and after | **Before and after**, per screen |
| Apply | See §5 | **Apply to the game**, or keep the copy |

All five checkpoints are always on in the first version.

### 3. The UI recipe

- **A new blueprint, `qwen_ui_piece`**, modelled on `qwen_character_pose`: input 1 is the piece's
  shape, input 2 is the look. Qwen-Image-Edit 2509, Apache-2.0, on our own GPU.
- **The shape is drawn by code**: the region's current art, or the plain shape at its real
  proportions and corner radius. No text is ever in it. Words stay live text in the game's fonts, so
  Localization keeps working.
- **The look comes first and every piece is made from it.** That is what makes pieces match. It also
  means no picture has to be cut into layers, which was the riskiest part of the earlier idea.
- **Stretchable pieces.** Buttons and panels are rendered once and drawn as a 9-slice (`SpriteNode.slice`).
  Code proposes the insets from the corner radius; the owner can adjust them in the editor.
- **The recipe is proven before the mode is built** (card 16A): the reference the owner sent and six
  pack pieces, compared side by side with today's SDXL recipe. Two challengers run on the same
  pieces: Qwen-Image 2.1, which takes up to ten references and returns transparency itself (its
  licence must be checked first), and GPT Image, which is paid per picture and sends the art to
  OpenAI. The winner becomes the "UI kit" default for create runs too.
- **Stop rule.** If the owner accepts none of the three, 16B to 16E don't start.

### 4. What a repaint may change

- **New art goes to a new atlas**, `ui_repaint`, never over an existing tile. `art_deletion` stays as
  it is, and undoing means pointing back.
- **One new op, `scene.dress_node`**, and its twin for components: turn a `rect` into a sliced sprite
  with the same id, name, box, position, listeners, bindings and timeline keys. It refuses invisible
  hit areas, wedges and triangles, nodes with a bound colour unless the art is made to be tinted, and
  every node `scene.update_nodes` already refuses. The original node is kept in the run for undo.
- **This amends ADR-0008 for this run kind only:** a repaint may add regions, in its own atlas. A
  create run still may not.
- **Never:** move or resize a node, change text, Flow, timelines, state machines or Game Config.
- **Not in the first version:** symbols, card faces, coded components that look art up by a fixed name
  (e.g. `Frame_FSCounter.png`), and pack wrappers, which are named in the locked Game Config.

### 5. Applying it to the original game

- **Apply** copies the new atlas into the original project and makes the same node changes there. It
  replays the recorded changes; it does not overwrite the project with the copy.
- If someone edited a screen or component since the run started, that one is listed and skipped, and
  the owner can run it again. A person's edit always wins.
- **Undo repaint** replays the kept originals the same way.
- Nothing is published. The owner publishes in Game Maker, as always.

### 6. Pack Lab

- The mode targets the **pack family**, on a pack project made in Game Maker. `families/pack.md` says
  the family has no Scene Editor or Flow, which stopped being true with S2 to S4. It is corrected and
  marked ready for repaint runs only.
- The page online today changes when pack-template S5 replaces it. S5 is separate work and is not
  part of this ADR. A repainted pack project can be played in a draft before then, not published.
- Slots are the second family. They need no new op beyond §4.

### 7. The reference image

The ground rule stays: designs we upload must be ours or the client's, with the same confirmation
box. A picture of another brand's product can't be confirmed, so it can't start a run. The way round
is to describe its traits in the notes, or to make our own look picture in that direction first. The
prompt always asks for style only: no logos, characters or lettering from the reference.

### 8. Cost

- Unknown until 16A measures it. The blueprint this one is modelled on is carded at 45 s per 1024 px
  picture, marked as a guess. The estimate shown before Start uses measured times only.
- GPT Image, if it wins, first needs a `credits` spend kind (ADR-0008 owner decision 5).

## Build plan

| Card | What | Agent | Done when |
|---|---|---|---|
| **16A** | `qwen_ui_piece` blueprint and draft card; six pack pieces and one look, three recipes side by side | atlas-python-tools | The owner picks a recipe, or none (stop rule) |
| 16B | Run kind, inventory, copy, New screen and Game Maker entry; migration | director-backend, director-frontend | `runState` and `check:director-runs` fixtures cover every transition and refusal |
| 16C | Style image as a reference, the look step, repaint recipes, `dress_node` for screens and components | director-backend, invisible-components | A dressed button keeps its press, timeline and binding in a played draft |
| 16D | Before and after view, Apply, Undo; tool guide | director-frontend, director-backend, docs-keeper | Apply then Undo leaves every screen and component doc equal to the start |
| 16E | Pilot on a pack project, then one slot | regression-guardian | The owner approves both; measured costs replace the estimate |

Every card is a pipeline change with its own branch. No current game changes: nothing runs on a game
until a person starts a repaint and presses Apply.

**Depends on:** a reviewed card for the winning recipe, and OPEN_QUESTIONS 24, which still lists GPU
pricing as blocking the start of any Director run. 16A needs neither: it renders in Atlas Maker.

## Consequences

- Director gets a second use that is smaller and cheaper than a whole game, on games people know.
- A create run's UI improves too, because it gets the winning recipe.
- One more run kind to keep in the state machine and its fixtures.
- Dressing makes a screen heavier: a flat shape costs no download, a picture does. QA reports the size
  added per screen.

## Needs owner approval

1. A third run kind, on a copy, with Apply and Undo (§1, §5).
2. Start with 16A alone, and stop if no recipe is good enough (§3).
3. A repaint may add new art and turn plain shapes into pictures (§4).
4. Whether game art may be sent to OpenAI for the comparison. *Suggested default:* yes for our own
   pack game, no for client games.
5. The ownership rule stays as it is for style references (§7).
6. Pack first, slots second (§6).
