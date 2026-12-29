# ADR-0016 — Repaint runs: new UI art for a game that already exists

- **Status:** approved (2026-12-28, owner; see "Owner decision" at the end)
- **Date:** 2026-12-28
- **Scope:** a Director run that takes an existing game and a style reference, and gives the game's
  UI new art. Layout, behaviour, timelines, Flow and math stay as they are. Covers the run kind, the
  UI recipe, what may be changed, how the result reaches the original game, and Pack Lab.
- **Owner's request (2026-12-28):** "I like the way the UX is, I just do not like the UI art, and I
  would like the art to be generated from a different image that is a reference", and "like using the
  director to improve a game art, instead of having it make the all game from scratch". Then, on how
  it should work: "a repaint tab, where we can select different elements and give it a style
  reference per element, if none is selected the element can follow the main style reference,
  everything should be visual, so we can select elements with a mouse click from a canvas, and we
  should be able to browse all the different pages" (spelling corrected).
- **Mockup:** [`07-director-repaint.png`](../mockups/07-director-repaint.png)
- **Builds on:** ADR-0002 (adapters), ADR-0003 (run state), ADR-0005 (mockups), ADR-0006 (costs),
  ADR-0008 (recipes, blueprint cards), ADR-0011 (component art), ADR-0012 (run kinds).

## Context

What the code does today (`83803df`):

- **Two run kinds.** `create | repair` (`services/director-worker/src/runState.ts:44`). A create run
  copies a template and re-themes it. A repair run fixes a bug in place and may not touch art
  (`repair_art`, ADR-0012). Neither repaints a game that exists.
- **A style reference barely reaches the art.** An image tagged "Style reference only" gives its
  colours and nothing else: `mockups/analyze.ts:232` skips the analyst for it. `atlas.set_refs`
  accepts a mockup _crop_, not the style image (`ops/atlasSetup.ts:396`).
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
- **The first Pack Lab page can't be repainted by any tool.** `apps/pack-rip` is a hand-written page
  whose shelf is HTML and CSS. Pack projects made in Game Maker can: they are screens and components,
  and one, `paclklab`, is already published (#2201). The pack starter is being changed now (carousel,
  drag to tear, pack shape), so this work builds on that version once it merges.
- **The canvas exists.** The Scene Editor's `EditorCanvas` draws every screen with its real art, in
  each device layout, and already has multi-select, a select-only mode (`animate`) and picking on any
  screen (`pickAnyScreen`, `onPickInScene`).

## Options

1. **Work in place on the game.** Players are safe, since they get the published snapshot, but people
   editing the project would see half-done art, and there is no clean way back. Rejected.
2. **Use a create run with the game as its template.** Close, but it ends in a second game, needs an
   admin to mark the template, re-themes everything, and can't dress plain shapes. Rejected.
3. **A third run kind on a draft copy, with an Apply step.** Recommended.

## Decision

### 1. The Repaint tab

Director's first page gets two tabs: **New game** (today's screen) and **Repaint**. Game Maker's game
card gets **Repaint**, which opens the tab on that game.

- **Pages** (left): every screen of the game, with a small picture and how much of it is repainted.
- **Canvas** (middle): the page as the game draws it. A click selects an element, shift-click adds,
  a dragged box takes several. Elements inside components can be picked too. Landscape and Portrait
  switch the layout. **Before / After** switches between the old and the new art.
- **Outlines** show each element's state: main style, own style, or left as it is.
- **Main style** (right): the reference every element follows unless it has its own.
- **Selected element** (right): **Main style** or **Own style** with its own picture, a note, and the
  results. Clicking a result shows it on the page at once.
- **Repaint selected** and **Repaint page** render. **Leave as it is** takes an element out.

Rules:

- **Which style wins:** the element's own reference, else the main one. With neither, Repaint is off
  and says why. Replacing the main style marks the elements that followed it as out of date; it does
  not repaint them by itself.
- **Look-alikes move together.** Nodes that draw the same shape or picture are one _element_, such as
  a main button used on five pages. A tick, on by default, changes them all. Without it, the selection
  becomes an element of its own.
- **What can't be painted says so.** Text, invisible touch areas, card faces and anything §4 leaves
  out can be selected, and the panel gives the reason.
- The canvas is `EditorCanvas` in its select-only mode, not a second canvas. The tab adds the
  outlines and the panel.

### 2. The run behind it

- `kind` gains `repaint`. The first change on a game makes, once, a full copy of the project
  (`duplicateProject`, as `copyTemplate` does) named "`<game>` · repaint". Everything is written to
  the copy. It needs the `director` tool, Game Maker and the project in scope.
- The choices live in one doc on the copy, `director/repaint.json`: the main reference, and per
  element its nodes, own reference, note, results and pick. It is saved with an ETag like every
  authored doc.
- **The owner drives, so there are no agent checkpoints to wait at.** Repaint queues the render, and
  picking a result is the approval. The atlas artist writes the prompt from the reference and the
  note; code does the rest.
- The budget cap, spend ledger, job queue, resume after a restart and Stop are the run's, unchanged.
  The tab shows the estimate before a render starts.
- The run records the source project and the ETag of every doc it may later change. One repaint per
  project at a time.

### 3. The UI recipe

- **A new blueprint, `qwen_ui_piece`**, modelled on `qwen_character_pose`: input 1 is the piece's
  shape, input 2 is the style
  reference. Qwen-Image-Edit 2509, Apache-2.0, on our own GPU.
- **The shape is drawn by code**: the region's current art, or the plain shape at its real
  proportions and corner radius. No text is ever in it. Words stay live text in the game's fonts, so
  Localization keeps working.
- **Pieces must match each other.** Every element that follows the main style is made from the same
  picture. If 16A shows that is not enough, the first approved element is added as a second reference
  for the next ones.
- **No picture has to be cut into layers**, which was the riskiest part of the earlier idea.
- **Stretchable pieces.** Buttons and panels are rendered once and drawn as a 9-slice (`SpriteNode.slice`).
  Code proposes the insets from the corner radius; the owner can adjust them in the Scene Editor.
- **The recipe is proven before anything renders from the tab** (card 16A): a reference that is ours and six pack
  pieces, compared side by side with today's SDXL recipe. Two challengers run on the same
  pieces: Qwen-Image 2.1, which takes up to ten references and returns transparency itself (its
  licence must be checked first), and GPT Image, which is paid per picture and sends the art to
  OpenAI. The winner becomes the "UI kit" default for create runs too.
- **Stop rule.** The tab itself (16B) may be built beside 16A, since it is needed whatever model wins.
  Rendering from it (16C) waits for a recipe the owner accepts.

### 4. What a repaint may change

- **New art goes to a new atlas**, `ui_repaint`, never over an existing tile. `art_deletion` stays as
  it is, and undoing means pointing back.
- **One new op, `scene.dress_node`**, and its twin for components: turn a `rect` into a sliced sprite
  with the same id, name, box, position, listeners, bindings and timeline keys. It refuses invisible
  hit areas, wedges and triangles, nodes with a bound colour unless the art is made to be tinted, and
  every node `scene.update_nodes` already refuses. The original node is kept in `repaint.json`
  for undo.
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

- The first game is a **pack project** made in Game Maker. `families/pack.md` says the family has no
  Scene Editor or Flow, which is no longer true. It is corrected and marked ready for repaint only.
- `docs/status/pack-rip.md` and pack-template still say the pack runtime is not released. The thread
  that owns them reports it released on 2026-12-24, and a dispatched Runtime release did run that
  day, so a repainted pack game can be published. Correcting those two docs is that thread's.
- `apps/pack-rip`, the first page, is not touched.
- Slots are the second family. They need no new op beyond §4.

### 7. The reference image

The ground rule stays: designs we upload must be ours or the client's, with the same confirmation
box. A picture of another brand's product can't be confirmed, so it can't be a main or an own style. The way round
is to describe its traits in the notes, or to make our own look picture in that direction first. The
prompt always asks for style only: no logos, characters or lettering from the reference.

### 8. Cost

- Unknown until 16A measures it. The blueprint this one is modelled on is carded at 45 s per 1024 px
  picture, marked as a guess. The estimate uses measured times only.
- GPT Image, if it wins, first needs a `credits` spend kind (ADR-0008 owner decision 5).

## Build plan

| Card    | What                                                                                                                  | Agent                                  | Done when                                                                                       |
| ------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **16A** | `qwen_ui_piece` blueprint and draft card; six pack pieces, three recipes side by side                                 | atlas-python-tools                     | The owner picks a recipe, or none                                                               |
| 16B     | The tab without rendering: pages, canvas selection, elements, main and own style, the copy, `repaint.json`; migration | director-frontend, director-backend    | On a pack project and a slot, every page opens and each element can be picked and given a style |
| 16C     | Repaint selected and page, results, Before / After, `dress_node` for screens and components                           | director-backend, invisible-components | A dressed button keeps its press, timeline and binding in a played draft                        |
| 16D     | Apply and Undo; tool guide                                                                                            | director-backend, docs-keeper          | Apply then Undo leaves every screen and component doc equal to the start                        |
| 16E     | Pilot on a pack project, then one slot                                                                                | regression-guardian                    | The owner approves both; measured costs replace the estimate                                    |

Every card is a pipeline change with its own branch. No current game changes: nothing runs on a game
until a person starts a repaint and presses Apply.

**Depends on:** a reviewed card for the winning recipe, and OPEN_QUESTIONS 24, which still lists GPU
pricing as blocking the start of any Director run. 16A needs neither: it renders in Atlas Maker.

## Consequences

- Director gets a second use that is smaller and cheaper than a whole game, on games people know.
- A create run's UI improves too, because it gets the winning recipe.
- One more run kind to keep in the state machine and its fixtures.
- Dressing makes a screen heavier: a flat shape costs no download, a picture does. The
  tab shows the size added per page.

## Needs owner approval

1. The Repaint tab as drawn, on a copy of the game, with Apply and Undo (§1, §2, §5).
2. Start 16A and 16B together; 16C waits for a recipe the owner accepts (§3).
3. A repaint may add new art and turn plain shapes into pictures (§4).
4. Whether game art may be sent to OpenAI for the comparison. _Suggested default:_ yes for our own
   pack game, no for client games.
5. The ownership rule stays as it is for style references (§7).
6. Pack first, slots second (§6).

## Owner decision

**2026-12-28, the owner approved the plan** on a decision card in the project thread, choosing "Approve,
compare with GPT Image". So 16A and 16B start now, 16C waits for a recipe the owner accepts, and the
comparison may send our own pack art to OpenAI. Client games' art may not be sent.

**Same day, on GPT Image:** the owner has OpenAI credits, so GPT Image does not go through comfy.org.
Atlas Maker asks OpenAI itself with atlas-tool's own key, through the `gpt_ui_piece` blueprint.

## As built (16B)

- **Which project is whose copy** is a small table, `director_repaints` (source, copy, who, ready).
  It is claimed before the copy starts, so two people never copy a game twice. The run row with
  `kind: 'repaint'` arrives with the first render, in 16C.
- **Coded parts can be repainted where they already take a picture.** The slot HUD's button frame and
  readout background are drawn by code but have image params, so each is an element. 16C sets the
  param instead of dressing a node. Coded parts with no image param stay out.
- **Pages show a bar, not a small picture.** The picture in the mockup comes later.

## As built (16C)

**The recipe, chosen by the owner on 2026-12-28: "GPT Image, SDXL for clients".** Six pack pieces were
painted with each. GPT Image was good on all six, at about $0.06 and 15 s a picture. SDXL is usable
without its LoRA and with BEN2 as the cutout, which are also the only parts that may not ship in a
paid game. Qwen-Image-Edit was dropped. Its blueprint stays a draft.

- **A person decides the model, never the code.** A game is a client's until somebody confirms that it
  and its style pictures are ours. The confirmation names the style pictures it covers, so one added
  later without its own tick is painted with SDXL.
- **No run row and no spend ledger.** The record is `director/repaint-paint.json` on the copy, saved
  with an ETag: the paints, the tries, the picks and the paid count. A paint is claimed there before
  anything is sent, so one paints at a time. In place of a budget cap there is a limit of 200 paid
  pictures per game (`MAX_PAID_PICTURES`).
- **Each paint is an atlas of its own** (`ui_repaint_<id>`), rendered by the Atlas Maker like any
  other and deleted when its pictures are in. The page asks for them; nothing waits on the server.
- **The outline is known, so code cuts the piece out.** Its inside is kept solid, which stops glass
  from turning see-through, and only a narrow band round the edge is read from the render.
- **No `scene.dress_node` op.** Dressing is a pure function, `$lib/repaintDress.ts`, that works from
  the original game's nodes, so nothing has to be kept for undo: picking the original puts back what
  the game has. 16D uses the same function on the original.
- **No 9-slice yet.** A piece is painted at its own proportions and drawn whole.
- **A piece with a bound value may get art**, such as a readout's background. Only its picture
  changes. A shape whose width is bound (a meter's fill) is refused.
- **The engine's built-in pictures** (loading bar, board frame) are read from the launcher's own copy.
  A repainted loading bar makes the game download the repaint page before the bar shows.
- **Checks:** `check:director-repaint` and `check:director-repaint-paint`.

## As built (16D)

- **Apply works on the game as it is now**, not on what it was when the copy was made. It dresses the
  current screens with the picks, so a move, a new screen or a changed text on the game is kept, and
  no whole screen has to be skipped. This replaces the ETag list of §2 and §5.
- **A person's art wins, piece by piece.** The record lists the values Apply changed on each node. A
  node that no longer holds them was changed by somebody: Undo and the next Apply leave it, name it,
  and forget it, so one more Apply takes it on again.
- **The record is on the game** (`director/repaint-applied.json`), so Undo outlives the copy. It is
  written before the screens with the old and the new values, so a request that dies half way can be
  repeated or undone.
- **The tab reads past an applied repaint.** Its pieces are found on the game with the repaint taken
  off. Otherwise a dressed button would look like another piece and lose its pictures.
- **A shared part becomes the game's own on Apply.** On Undo it goes back to the shared one, unless
  somebody saved it in between. A part that was the game's own gets a new version number.
- **The applied art is an atlas per content**, `ui_repaint_<hash>`, never changed or deleted. A game
  ships only the atlases its screens name, so an unused one costs players nothing.
- **It takes the Scene Editor's grant** as well as Director's, since it writes what that tool writes.

## As built (fonts)

The owner asked for fonts matched to the style picture, chosen over letters painted as pictures.

- **Words stay live text.** A repaint sets a text's font and, when wanted, its colour, outline and
  shadow. Painted letters could not be translated or show a changing number.
- **Two main fonts**, one for text of 22 pixels and up and one for smaller text, plus an own font per
  text. A display font that suits a title is unreadable at 14 pixels.
- **The model picks from a fixed list** (`$lib/repaintFonts.ts`, 46 fonts) and never names a font
  freely. Every font on it is under the Open Font License, has € £ ¥ and comes from Google's own
  repository at one pinned commit. Its size is corrected by measured width, so words keep their room.
- **Small text keeps its colours by default**, since they carry meaning (muted, price, error).
- **A used font goes into the project's own catalog** and ships by the chain every font uses. The copy
  gets it on a pick, the game on Apply. Undo leaves it there: another text may use it by then.
- **A font the game can't get stops the Apply** (`no_font`), rather than shipping another font.
- **Colour marks inside a text win over the font's colour**, as they do in the engine.

## As built (concept board, 2026-12-29)

The owner asked to mark sections of the game's concept board, "UI button", an overall look and a
card look, "so that they can be automatically picked up by the repaint".

- **The mark is on the board**, the pick-up in the tab. A section's `look` is `main`, `ui` or `card`.
  The tab reads the game's board on every load and lists what is marked.
- **Bringing the pictures in is one press and one tick.** §7 stands: a person says the pictures are
  ours or the client's, once for all of them. They are copied onto the repaint copy as style
  pictures (`RepaintStyle.board` names the board picture), so art stays painted from a picture that
  later leaves the board. A WebP or GIF becomes a PNG.
- **A third level of style: the UI style** (`RepaintDoc.ui`). A painted piece follows its own style,
  else the UI style, else the main one. Every piece §4 lets a repaint paint is an interface piece,
  so the UI style applies to all of them today; the main style is what fonts are matched to by
  default and the fallback.
- **The board leads, a hand does not lose.** Bringing in sets the main style from Overall look and
  the UI style from UI and buttons, to the leading picture (approved ones first, nearest the
  section's top-left corner). The doc notes what the board set (`RepaintDoc.led`); a style that is
  no longer that was chosen by hand, and stays. Bringing in takes the `board` tool as well.
- **Card look only brings pictures in.** Cards and packs are still outside a repaint (§4).
- **Checks:** `check:concept-board` section 5, and the board block of `check:director-repaint`.

## As built (following the picture, 2026-12-29)

The owner painted Pack Lab from two phone screenshots: "why not everything got painted and why the
created art is not really following the guidelines?"

- **Soft lights and shadows are left alone.** A glow, a sheen, a dark edge has no outline, and painted as
  an object it became a frame, a gold line or a black oval. `isSoftLight` tells them by how wide they
  fade; `readLights` reads the game's pictures for the model, on the page and on the server. A light
  that was painted before goes back to the game's own on the next paint or pick, and on the next Apply.
- **A shape with a bound colour can be painted**, as §4 foresaw: without a colour, its middle a light grey,
  and the colour binding becomes the picture's tint. Only for a rounded shape, a button or a pill. One
  whose edge colour is bound, such as a card's rarity edge, still can't be.
- **GPT Image gets the whole style picture.** The blueprint's graph joins the two pictures with
  `ImageBatch`, which crops the second to the shape of the first, so a phone screenshot lost its top and
  bottom. It is sent on a square of 1024.
- **The instruction no longer asks for ornament.** It says to look at the buttons, bars and panels only, and
  to match how plain they are.
- **An accent takes the font's one weight**, so a browser no longer smears a bold on it.

## As built (cards and packs)

The owner, on the question whether Repaint should paint cards: "yes, lets add the card painting". This
lifts §4's "not in the first version" for pack wrappers and the card back.

- **What is painted:** each tier's wrapper, the mystery wrapper and the card back of a pack game.
  They are the three kinds of picture its config names (`game-config` `packGame.ts`: `tiers[].art`,
  `mysteryPackArt`, `cardBack`). A card's FACE stays out: faces are the game server's cards, and the
  starter's three are third-party placeholders.
- **Pieces without a node.** They are pieces of the model like any other, owned by `config:pack`
  instead of a screen (`$lib/repaintCards.ts`), so styles, notes, tries, picks, the paid count and
  the art page are the ones every piece has. A click on a Foil Pack or a Foil Card reaches them. The
  tab lists them on a page of their own, since no screen holds them: the canvas draws a foil part
  from its component's params, as the Scene Editor does, never from the config.
- **A third shared style, the card style** (`RepaintDoc.card`): a card or a pack follows its own
  style, else the card style, else the main one. The board's Card look section leads it, as Overall
  look and UI and buttons lead theirs.
- **Painted whole.** The outline is the full rectangle at the picture's proportions (300:528 and
  255:361); the game's meshes round a card and pink a wrapper themselves. A wrapper is told its
  tier's colour. The prompts are a first version: nothing was painted with a real model yet.
- **No words unless the note asks.** The engine prints a tier's name and price only on its stand-in.
  A painted price would go stale, so a painted wrapper has neither, and a note can ask for the name.
  Printing live words over a painted wrapper is an engine change, not made here.
- **A pick is a value in the config.** On the copy the pack block names `ui_repaint.json::<region>`;
  the export already ships what a pack block names (`packArtRefs`). Only the three picture fields
  are ever written, over the version read, through `saveGameConfigDoc`.
- **Apply and Undo** write the same fields on the game. The record keeps the old and the new value
  by piece (`RepaintApplied.cards`). A picture that is neither was set by somebody since: it is
  left, named and forgotten, as a node is. Writing the config takes the `gameConfig` grant as well.
  This is the one place a repaint writes Game Config, and it never touches a price, a reward or a
  rarity.
- **Checks:** the cards block of `check:director-repaint-paint` (paint, copy, Apply, a picture set
  since, Undo, the grant) and the pack starter in `check:director-repaint`.

## Owner decision: the image model is a choice (2026-12-28)

"Instead of having own game, client game, there should be an AI choice." The limit to our own games was
a precaution written into this ADR, not a contract term. It is lifted: any game may use GPT Image.

- **Image AI** is SDXL or GPT Image, for the whole game. SDXL is the default.
- **Choosing GPT Image is a person's word** that this game's art may be sent to OpenAI. The record keeps
  who said it and when. It covers style pictures added later, which no longer have a tick of their own.
- The earlier "ours" record is not read as that word, so a game that had it asks once more.
- Whether a client's agreement allows it is for the person choosing to check. The dialog says so.
