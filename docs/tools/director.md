# Invisible Director

Invisible Director makes a new game by re-theming a game that already works. Runtime agents do the
work inside the existing tools, and the run stops at checkpoints for you to review. Agents never
publish and never change the template's math. You publish in Invisible Game Maker.

Director's first page has two tabs. **New game** makes a game; **Repaint** (`/director/repaint`)
paints new UI art for a game that already exists (see "Repaint a game" below).

A new game has three screens: **New game** (`/director`), then the run's page (`/director/<run id>`), which is the
**Mockup breakdown** while the first checkpoint waits and the **Live run** screen from then on.
Director also repairs one bug in a game that already exists (see "Repair a game bug" below). That run
has its own layout on the same page and starts from a bug, not from New game.

- **Where it runs:** the launcher itself, at `/director` (a run at `/director/<run id>`). It opens
  full-page behind the launcher's sign-in, never in an iframe. On the launcher home it sits in the
  **Create** section, next to Game Maker and Game Config.
- **Access:** the `director` tool. By default only the `admin` role has it. Admins can grant or
  revoke it per role in **Admin › Roles**, or per user. Creating a game also needs Invisible Game
  Maker, as in Game Maker itself.
  - Not signed in: you are sent to the sign-in page.
  - Signed in without access: the page shows a 403 error, "Your role does not have access to
    Invisible Director."
  - A repair run also needs **Triage game bugs** and access to the project (see below).
  - A run answers only to the person who created it: anyone else gets "No such run." The same
    rule covers every image the run page shows (variants, crops, exported art).

## Before you start: mark a template

Director starts every new game from a **template**: a published game an admin has marked for it.

1. Publish the game in [Invisible Game Maker](game-maker.md) first. An unpublished project cannot be
   marked.
2. Open **Admin › Projects**. Each project row has a **Director template** button.
   - Greyed out: the project is not published. Hovering says so.
   - Click it to mark the project. It turns purple and reads **✓ Director template**.
   - Click it again to unmark it. Unmarking is always allowed.

Only admins see Admin › Projects. A template must be a project the person running Director can
open; Director never lists a template they cannot reach. Without a template for a game type, the
New game screen says so under **Template**.

## New game (`/director`)

The same project setup as Game Maker's "Create a game", plus what the agents need.

1. **Project.** Name, key (filled in from the name until you edit it; `a-z`, `0-9`, `_`, `-`, 64
   at most), client (the clients you may create under, as Game Maker lists them) and game type.
   The key must be free: a key that names an existing project is refused with Game Maker's words.
   So is a key that differs from a project's under the same client only by `-` vs `_` (`my_game`
   beside `my-game`): both would store their files in one folder, so the hint asks for another key.
2. **Template.** The published games marked for Director, for the game type you picked. Under the
   pick, the template's **GAME** and **USING** chips (the same as its Game Maker card) and its
   **LOCKED** items: math contract, paytable, bet modes, paylines, feature rules. The agents never
   change these; a mockup that clashes with one is reported, not worked around.
   - **Only slot templates can run today.** A match-3 or arcade template is listed, but its card
     says **Not ready for Director** with the reason (Director has no ready pack for that game
     family yet), and **Create project & start agents** stays disabled. The server refuses such a
     run too (`no_family_pack`), before anything is created.
3. **Starting point.** Upload design mockups (PNG or JPG, 20 MB each, 12 at most) and tag each with
   the screen it shows. The tags are the template's game family's: for a slot, Base game, Hold and
   Win bonus, Bonus, Free spins, Big win, Paytable and Intro; for every family, **Style reference
   only** (palette and mood, never a region). Each card shows the stored file and a tag picker; ×
   removes it. Mockups are stored under the key and client of the game you are about to create,
   so once one is uploaded the key and client lock until you remove them all. Removing the last
   one deletes that key's stored mockups, and mockups left under a key that never became a game
   are cleared by an admin after 14 days without an upload (Admin › Settings › Invisible Director).
   - **Match the mockups closely / Use them as a starting point** sets the fidelity the art agents
     work to.
   - **These designs belong to us or to the client** is required before the run can be created or
     started whenever there are mockups. Every new upload clears it, so no image is covered by a
     check made before it existed. Once ticked it shows who confirmed.
   - **Notes and style** are optional with mockups and required without: a run with no mockups
     builds a style board from them instead.
   - **Saved prompts** sit above the notes: texts kept per client and reusable under any client you
     may create games for. The picker groups them by client, the form's client first. **Load** fills
     Notes (it asks first when Notes already holds something else); loading changes only the text
     box, never the create request. **Save as…** takes a name (up to 80 characters, unique per
     client ignoring case) and a client, defaulting to the form's: pick another client to reuse a
     prompt for it. **Update** (shown once you have loaded one) writes the edited Notes back; if
     someone saved it meanwhile you are told, and Load to see their version. **Delete** asks first.
     You only ever see the prompts of clients you may create games for.
4. **Checkpoints.** Where the agents stop and wait for you: **Mockup breakdown** (recommended),
   **Art plan** (recommended: how each region will be made — the Atlas Maker pipelines, sizes and
   variants — and what it costs, before anything renders), **After each region batch**, and
   **Before publishing**, which is always on. The first three start ticked.
5. **What this run will do** (right): the agents and their models, the template's regions per
   atlas, and the **estimate** — Claude API and RunPod ranges, your reviews, and the total against
   the budget cap a run started now would get (Settings' `DIRECTOR_RUN_BUDGET_USD`). The RunPod
   line is priced per recipe chain, at the GPU atlas-tool reports, from the reviewed blueprint
   cards and the GPU seconds measured on past runs. Each template atlas is listed with the chain it
   was priced at ("12 × symbols" · `sdxl 1024 ×3 → birefnet → finish`); hover the chain to see
   whether it is the fallback (the reviewed `fallbackRecipe` in the estimate profiles) or the
   template's own default ("template default v2", see "How a run
   works"). The bar turns amber when the high end is over the cap: the run would pause there and
   ask you. The figures are placeholders until the pilot measures real runs, and the panel says
   so: a card whose GPU seconds are a guess is priced from its own figure at the low end up to
   `pricing.json`'s `seedSecondsPerRender` per image at the high end, the floor the Art plan is
   priced at, so the high end is what the Art plan of those chains will show. Cold start counts
   once per region and step, as the Art plan counts it. No RunPod or model call is made for an
   estimate.
   - **A priced estimate does not promise a priced plan.** A chain step whose card has no GPU
     seconds at all is estimated from the profiles' fallback figure, but the Art plan cannot price
     that step, so the plan cannot be approved and nothing renders (it fails closed) until the
     card has its seconds or the technician picks another pipeline.
   - **An estimate with no price blocks the run.** When the GPU side cannot be priced — the
     blueprint catalogue cannot be read from atlas-tool, atlas-tool reports no GPU
     (`RUNPOD_ENDPOINT_GPU`), `pricing.json` has no price for that GPU, or a chain uses a blueprint
     billed in credits — the total reads **Unknown**, a red line lists why, and **Create project &
     start agents** is disabled. The server refuses to start such a run too.
6. **Create project & start agents.** Creates the project the way Game Maker does — the template
   copied with "Duplicate · full", the math contract recorded — then starts the run and opens its
   page. Pressing again after a lost connection resends the same request, never a second one
   ("This request is still being created" means the first is still copying; wait a moment). A key
   taken meanwhile says so; so does a missing ownership check, or an estimate that has not arrived
   yet ("Wait for the estimate: a run starts only on a priced estimate.").
7. **Your runs** (below the form): every run you created, with its state, spend and a link. A
   repair run carries a **Repair · BUG-`<n>`** tag that opens its bug, and shows "—" in the
   Template column.

## Mockup breakdown (`/director/<run id>`)

The first checkpoint. The Mockup analyst reads each mockup, and the run waits for you before
anything renders.

- **Header, meters and steps:** the same as on the Live run screen (below). Here the pill reads
  "Waiting for you · step 1 of 5" and the RunPod meter "Idle until you confirm".
- **Banner:** "Waiting for you: check what the agents found in your mockups. Nothing renders until
  you confirm."
- **Images:** one tab per mockup ("Base game · 8 found", "Style reference"). The picture shows the
  numbered dashed boxes the analyst found: amber dotted for one that needs you, red for one that
  clashes with a locked item.
- **Found in …:** every element with its template region(s) and status — **Matched**, **Needs
  you** (no region for it, or a clash the template's facts do not confirm) or **Left out** (a
  confirmed clash, naming the locked item). The pill counts regions matched across all mockups.
- **Needs your call:** the left-out and needs-you elements with the analyst's reason, the font
  gaps ("No matching font in Font Maker yet"), and the template regions no mockup covers, which
  the agents design from your notes and the palette.
- **Fonts to bake:** the bakes the Builder staged. Bake and save each one in Invisible Font Maker
  (**Open Font Maker** opens the project there), then **Mark done**. Marking is refused until a
  font with that folder is in the project's fonts. The card stays on the Live run screen too, so
  a bake staged later is never out of sight.
- **Crops per region:** what was cut from your mockups for each matched region; the art director
  judges every variant against these.
- **Palette from your mockups:** the swatches the images support; proposed colours the images do
  not support are listed as dropped.
- **Confirm:** **Looks right, start rendering** approves the checkpoint. No RunPod work begins
  before it, nor, with the Art plan checkpoint on, before you approve the Art plan (below).
  **Send my changes** sends the analyst back with your note (the note is required for that). A 200
  means recorded: the page follows the run's live stream and shows the worker's answer, including
  a refusal when the run had already moved on ("The worker refused your last request: …").
  Pressing again after a lost connection resends the same request.
- **Latest:** under the banner, the newest row of the run's stream while you are here, with
  "reconnecting" when the stream dropped (the browser reopens it) or "the live stream could not be
  opened; polling every 5 s" when it never opened.

Without mockups the checkpoint shows the coordinator's **style board** text with the same two
buttons. A breakdown the page cannot read still opens the checkpoint, with its text and the two
buttons of the generic checkpoint panel (see below).

Every other state of the run — not started, agents working, a later checkpoint, paused, stopped,
failed, handed off — is the Live run screen.

## Live run (`/director/<run id>`)

The same page once the breakdown is confirmed (or whenever no breakdown is waiting): the Art plan
and each region batch stop for your review, the galleries fill in as the agents render, and the
run ends in your hands. Everything on it is read from the run's event stream, so it is the same
picture on a reload.

- **Header:** the game, its key and the state pill — "Not started", "Agents working · step 3 of 5",
  "Waiting for you · step 3 of 5", "Paused · step 3 of 5", "Stopping", "Stopped", "Failed",
  "Handed off". Under them: client · "from `<template key>`" · the mockup count (and style
  references) · "ownership confirmed by …" · **Open in Game Maker ↗** (once the project exists) ·
  **Play draft ↗** when the project has a game URL. Play draft is the authoring Live link in a new
  tab, never a publish.
- **Meters:** **Elapsed** since the run was created; **Claude API** spend; **RunPod `<GPU>`**
  spend with "· n jobs queued" while renders wait on the GPU ("Idle until you confirm" before the
  first). The label names the GPU renders bill on: the latest render's, else the one atlas-tool
  reports. **Cap** — "$x of $y" with a bar, marked over once the cap is reached. Then
  **Pause** and **Stop**, each shown only when the run allows it. Stop asks first — "Stop this
  run? The agents stop after their current call and every queued render is cancelled. The project
  stays as it is." — and the button to confirm is **Stop the run**.
- **Steps:** five cards — **1 · Mockup breakdown**, **2 · Style pack**, **3 · Regions**,
  **4 · Build**, **5 · Hand-off**. A done step shows ✓; the current one is outlined in amber. The
  line under each is its figures ("3 mockups · 34 of 39 regions matched", "Palette and refs taken
  from your mockups · Art plan ✓" (before that, "Art plan waiting" or "Art plan being revised"),
  "21 of 39 approved" with a progress bar on Regions, "Scene Editor, Symbols SM, Win Text", "You
  publish it in Game Maker") or its state in words first: "Waiting for you · …", "Paused · …",
  "Failed · …", "Stopped · …", and "Not reached · …" on the steps a stopped or failed run never
  got to. A handed-off run shows all five done.
- **Banner:** one line for the run's state, with the one button that matters there.
  - Waiting on the Art plan: "Waiting for you: the Art plan is ready. See how each region will be
    made and what it costs. Nothing renders until you approve." **Review the plan** scrolls to it.
  - Waiting on a region batch: "Waiting for you: 6 regions are ready to review. The agents keep
    working on the rest." **Review 6 now** opens the first region in the review panel.
  - Waiting before publish: "Waiting for you: the draft is built. Play it, then approve to hand it
    off — you publish it in Game Maker." **Review the build**.
  - Waiting at a checkpoint this page has no panel for: "Waiting for you at the … checkpoint."
    **Review now**.
  - Not started: "Not started. Start the agents when the mockups are ready." **Start agents**. A
    draft whose project was never created cannot start; the banner says to create the game again.
  - Agents working: "Agents are working on step 3, Regions." then "n renders queued on RunPod" or
    the latest thing an agent did.
  - Paused at the budget cap: "Paused at the budget cap: $x of $y spent." with a **New cap, $**
    field and **Raise cap and resume** (enabled once a figure is typed; never above what Settings
    allows).
  - Paused for you: "Paused for you." with the worker's reason, and **Resume**.
  - "Stopping. The agents finish their current call and every queued render is cancelled." ·
    "Failed." with the last error · "Stopped. Nothing more happens on this run; the project stays
    as it is." · "Done: the draft is yours. Publish it in Invisible Game Maker when you are happy
    with it." with **Play draft ↗** and **Open in Game Maker ↗**.
  - Under the banner: a red "The worker refused your last request: …" when the run had moved on
    before the worker read your action; a green "Recorded. …" line after each action that was
    taken; a red line when a request failed ("Press the button again: the same request is resent,
    never a second one." after a lost connection).
- **Region groups:** one tab per batch of the coordinator's plan, with its count — "7 of 11 · 2 to
  review", "2 of 2 · done", "4 of 6 · 1 to redo", "9 of 14 · drafting", "0 of 4 · queued",
  "3 of 6 · 1 failed". Regions
  no batch names sit under **Other regions**. The page opens on the first tab with something to
  review.
- **The group card:** the group's name with an **Atlas Maker · `<atlas>`** chip when all its
  regions render on one atlas, and the filters **All · n**, **To review · n** (only while there is
  something to review), **Approved · n**, **Drafting · n** (drafting and queued together), and
  **Redo · n** / **Failed · n** when there are any. One
  tile per region: the thumbnail is the art director's pick, else the first variant, else your
  mockup's crop, else the region's short name; under it the region ("H2 · Coral mask") and a status
  chip — **Queued**, **Drafting** (a render is on RunPod; the tile pulses), **To review**,
  **Approved**, **Redo** (the art director rejected the latest variants; they go back to the
  queue) or **Failed** (the render failed, was cancelled or produced nothing; hover for why). Click
  a tile to open it below.
- **Region review** (under the tiles while a batch waits): "TO REVIEW · 1 of 6" with ‹ › to step
  through the batch, the region's name, then **Your mockup** (the crop) beside **Variant A**,
  **Variant B**, **Variant C**… with **Art director's pick** on the one the art director chose,
  then the **Finished tile** ("Committed") once the region's chain has committed it. Click any
  image for full size (click or Escape closes it). Under them, **Art director:** the verdict and
  its reason, and **QA:** when QA looked at it. **Your note** is optional for approving and needed
  to redo. **Approve these 6 regions** (or **Approve this region**) approves the whole batch —
  "Approved art goes into this project's Atlas Maker sheet." **Redo with my note** sends the batch
  back to the agents with your note. If the batch's renders have not reached the page, the panel
  shows the coordinator's words and offers **Approve the batch** / **Redo with my note** instead.
  When no batch is waiting, clicking a tile opens the same panel without the note and buttons.
- **How this was made** (in the region panel, for a region with a recipe; folded until its tile
  is committed): the recipe revision, "approved", "approved automatically" or "not approved", and
  "edited by you" when you edited it. Then one line per step — kind, pipeline, size × variants, the
  atlas/region it ran on, its settings, status, the card's purpose and licence chip — with the
  image that step left as a thumbnail; click it for full size.
- **Before hand-off** (while the run waits before publishing): "The draft is built", the
  coordinator's summary, **Play draft ↗** (or "No game URL is recorded for this project yet, so
  there is nothing to play."), **Open in Game Maker ↗** and **The agents' link ↗** when the
  checkpoint names one. Your note is optional for approving and needed to send it back.
  **Licence-flagged art in this build** lists every step of the plan's recipes, and every step
  whose art reached the project even if a later plan dropped its region, whose blueprint is
  blocked or conditional for its licence: the worse of the licence it was planned with and its
  card's now (a card no longer reviewed counts as conditional). It is grouped by blueprint
  (blocked first) and names each region and step ("H1 (step 2)"), for you to check before you
  publish; with none, a line says so. **Approve and hand off** waits until the list is read
  ("Reading the licence list…"; if it cannot be read, **Try again**). **Approve and hand off** /
  **Send back with my note**. "Approving ends the run. Director
  never publishes: you do, in Game Maker."
- **Any other checkpoint:** its name and the agents' text, the note, **Approve** / **Send back
  with my note**. This is also the panel for a breakdown the page could not read.
- **Art plan** (in step 2, Style pack): opens by itself once the atlas technician has a recipe —
  the chain of Atlas Maker steps — for every region the coordinator's plan names, in place of the
  region panel: "How each region will be made". Nothing renders on RunPod before you approve it.
  - **The plan:** the recipes grouped by region group, each group with its region count and price.
    Regions with the same chain share one row: the chain (`sdxl 1024 ×3 → birefnet → finish`),
    "11 × H1, H2, H3, H4 and 7 more", the row's price, and a **guess** chip when a card's GPU
    seconds are a guess with nothing measured yet. Under it, one line per step: kind, pipeline,
    size and variants, the card's purpose, and a licence chip when the card's licence is blocked
    or conditional. Beside the title, the plan's GPU projection against what is left of the cap
    ("GPU ~$0.62 · $11.40 left of the cap"), amber when it is more than that: the run will then
    pause for you before the render that crosses it. Every chain is priced again from the current
    cards and the GPU seconds measured so far. It fails closed: a card whose GPU seconds are a
    guess is priced at no less than `pricing.json`'s `seedSecondsPerRender` per image, and a
    pipeline with no measured queue delay yet adds its `seedDelaySecondsPerJob`: the same figures
    as the high end of the New game estimate for the same chains.
  - **Edit a row** (an edit applies to every region in it): the pipeline (only reviewed image
    pipelines that fit the step, never one billed in credits; a new pipeline drops the step's
    settings), the size, the variants, a setting under **Settings** within the card's range (left
    empty, the card's default applies), or ✕ to remove a process step. An edited row says **Your
    edit**. Edits are checked with the same rules the worker uses: a broken rule shows a red line
    under the chain and blocks sending.
  - **Looks right, start rendering** approves the plan as you see it. It is disabled while you
    have unsent edits, while the plan cannot be priced (a red box lists why) and while a planned
    region has no recipe yet ("Not planned yet: …"). The plan is priced again when you approve: if
    it changed since you saw it ("the Art plan changed since you saw it"), or can no longer be
    priced (a card lost its review, the GPU lost its price, the catalogue cannot be read), the
    approval is refused and the plan stays open.
  - **Send my edits (N regions)** goes to the worker, not to an agent: it checks the edits again
    against the plan with all of them applied (so a size or pipeline change across a whole row
    passes as a whole), stores them as each region's next revision and brings the plan back for
    you to approve. Each edit names the revision it was made on: one made on an older revision (a
    second tab, or a technician's revision since) is refused. If one breaks a rule, none is
    stored, Activity lists why, and your edits stay on the page to fix. Steps before the first one
    you changed keep what they already rendered. A note sent with edits is read by the agents once
    you approve the plan. **Discard edits** drops them.
  - With no edits, **Send my changes** sends your note (required) back to the agents: the atlas
    technician revises the plan and brings it back.
  - A region a newer coordinator plan leaves out loses its recipe's approval and is listed under
    "Left out of the plan": its recipe no longer renders, and anything it already made stays in
    the project. A later revision that changes a pipeline or where a step runs, costs more on
    today's prices, or would render again a step that has already rendered (a changed setting
    restarts that step and every step after it), needs your approval again.
  - **A step that keeps failing comes back to you.** A failed render is retried twice; if it fails
    a third time since you last approved its recipe in the Art plan (a revision, an automatic
    approval or **Resume** in between does not start the count again), its region's recipe loses
    its approval, nothing more of it renders, and the Art plan opens again with that region in it
    ("asks you to approve again a render that kept failing" in Activity; on its row, "H1 failed 3
    times: approving lets it try 3 more times") — even with the Art plan checkpoint off. Only
    approving it there lets it try again: not an automatic approval, and not **Resume** (a pause
    names the step, and resuming opens the Art plan for it). If it fails while you have the run
    paused or another checkpoint open, Activity says so, and the Art plan asks once you resume or
    resolve it. A step that is rendering cannot be revised or edited until its render settles
    (Activity says "step 1 is rendering"). The region step does not end while one of its renders
    is still running; a render queued later, while building, that fails past its retries renders
    nothing more in this run, and Activity says that too. An approval you send from a view that
    still showed the step approved is refused ("the Art plan changed since you saw it"): look
    again and approve what is there now.
  - Outside the checkpoint — while the technician is still planning, after you approve, or with
    the checkpoint off — the same plan shows read-only below the region panel, folded behind one
    line ("Every recipe is approved · show the recipes", or how many still wait for approval).
- **Fonts to bake:** as on the breakdown (above).
- **As they land:** one gallery per place the agents saved an image under the project — **Atlas
  pages**, **Sheets**, **Atlases**, **Symbols**, **Scenes**, **Renders**, **References**,
  **Rigs**, **Fonts** — newest first, up to 60 each; click one for full size. A region's mockup
  crop is on its tile and in its review, not here. Until the first image lands, **Your mockups**
  shows the uploads instead: "The galleries fill in as the agents' renders land."
- **Activity** (right column): the run's rows newest first, grouped under the step they happened
  in, each with the time, who (**You**, **Coordinator**, **Mockup analyst**, **Art director**,
  **Atlas artist**, **Animator**, **Builder**, **QA**, **Game doctor**, **Worker**), what they did, a tool chip
  when a tool was used (Atlas Maker, ComfyUI · RunPod, Game Maker, Scene Editor, Symbols SM, Win
  Text, Localization, Font Maker, Rigger, Flipbook, Sound, FX, Component Editor, Build) and a
  cost chip on billing rows
  ("$0.22 · RunPod 4090 · 38 s", "$0.40 · Opus 5.5"). **hide costs** hides the billing rows. The
  pill says **Live** while the stream is open, **Reconnecting** while the browser reopens a dropped
  one, **Polling** when it could not be opened (the page then asks for the run every 5 s). 150 rows
  show at a time; **Show older · n more** pages back.
- **Message the coordinator** (**Message the Game doctor** on a repair run): a text box and **Send**, while the run is running, waiting or
  paused. Otherwise the box is disabled and says "The run is not live, so nobody reads a message
  now." Your message appears in the feed as **You** "…", and the coordinator answers there with
  what changed in the plan ("Sent. The coordinator answers in the activity feed.").

Every button here is one request with one id: a double click or a retry after a lost connection
resends the same request and is recorded once. The note, the message and the cap field lock while
their request is outstanding, so nothing you typed is lost.

## Repair a game bug

A repair run fixes one bug in a game that already exists, inside that game's own project. Nothing is
copied and no game is created. You start it from the bug, not from New game.

1. Open the bug in [Invisible Game Bug Reports](game-bugs.md) and click **Repair with Director**.
   It shows only if you have Director and **Triage game bugs**, the bug is **Open** or **Working
   on**, and no Director run is live on that project.
2. The run's page opens as a **draft**. The header names the bug: "repairing BUG-12: `<title>`",
   with a link back to it. Under the banner an **Estimate** card reads "One pass: ~$1.2–5.8. With
   one revise at Repair review: up to $9" and "The run pauses at its cap of $10". No GPU is used.
   The figures are placeholders until the pilot measures real repair runs. **Start agents** starts
   it, as for a new game.
3. The page shows what is different from a new game:
   - **Steps:** **1 · Reproduce**, **2 · Fix**, **3 · Verify**, **4 · Repair review**,
     **5 · Hand-off**. The pill reads "Agents working · step 2 of 5".
   - No mockups, style board, region groups or Art plan. The RunPod meter is gone.
   - The agents are the **Game doctor** (reads the bug, makes it happen, plays the game again), the
     **Builder** and the **Animator** (change the project when the doctor asks). The Game doctor
     never changes anything itself and never publishes. **Message the Game doctor** sends it a note,
     for example how to make the bug happen.
4. When the doctor has finished, the run waits at **Repair review** ("Waiting for you: the repair
   is ready to review"). The panel shows:
   - The outcome as a title: **Fixed**, **Hand it to the pipeline**, **Needs a person** (the cause
     is the math, Game Config or art) or **Could not reproduce it**.
   - **What caused it**, **What was found**, **What changed** and **Played again**: "Played again:
     it passed", "Played again: it still fails", "Not played" or, when the draft player is not
     deployed yet, "Not played (the draft player is not deployed yet)".
   - For **Hand it to the pipeline**, the pipeline bug **exactly as it will be filed**: tool or
     area, title and text. It is filed only when you approve.
   - Your note (optional for approving, needed to send it back), then **Approve the fix** /
     **Approve and file the pipeline bug** / **Approve and end the run**, and **Send back with my
     note**. Send back returns the run to the fix step with your note.
   - Approving needs **Triage game bugs** and the project again. If it was taken away since the
     run started, the panel shows "Approving a repair needs the “Triage game bugs” permission and
     access to the project." and nothing changes. **Stop** is never refused.
5. After you approve, the banner reads "Done: …" with **Open BUG-`<n>`** and **Open in Game
   Maker ↗**. What happens to the bug:
   - **Fixed:** the bug stays **Working on**, labelled "Fixed, waiting on publish". The fix is in
     the project's working copy; you publish it in Game Maker, and that publish resolves the bug.
   - **Hand it to the pipeline:** the pipeline bug is filed, and the game bug shows "Waiting on
     pipeline · BUG-`<m>`".
   - **Needs a person** and **Could not reproduce it:** the bug goes back to the status it had
     before the run, unless someone changed it meanwhile.
   - A run that is stopped or fails does the same.

Only one Director run can be live on a project at a time, of either kind. A project marked as a
Director template cannot be repaired: a template's bug is fixed as a pipeline change. A repair run
never regenerates art; an art bug ends as **Needs a person**. Publishing in Game Maker while a repair
run is live asks you to confirm (see [Game Maker](game-maker.md)).

## Repaint a game

**Repaint** (`/director/repaint?project=<game>`) is for a game whose layout and play are right and
whose UI art is not. You pick the pieces on the game's own screens, say which picture each one should
look like, and paint them. Open it from the **Repaint** tab, or with **Repaint…** on the game's card
in Game Maker, and choose the game under **Game**.

You try everything on a copy of the project. The game changes when you press **Apply to the game…**,
and **Undo on the game…** takes it off again
([ADR-0016](../director/DECISIONS/0016-repaint-runs.md)).

1. **Pages** (left) lists the game's screens, then, for a pack game, **Cards** (see "Cards and packs"
   below), then the **shared parts** the screens are built from, such as a button used on five
   screens. The bar under a name shows how its pieces will be painted, in the
   legend's colours: own style, main style, no style yet, left as it is. **✓ 2** beside a name means
   two of its pieces show new art or a new font.
2. **The page** (middle) is the game's screen, drawn as the Scene Editor draws it, in each device
   layout. Every piece that can be painted has an outline in its colour. Click one to select it,
   shift-click to add another, or drag a box round several. Double-click a shared part to open its
   own page. **Before / After** switches between the game and the copy with the new art.
3. **Main style** (right). Add a PNG or JPG (20 MB at most). You must tick that the picture is ours
   or the client's; without the tick nothing is stored. Every piece follows the main style unless you
   say otherwise. A repaint holds up to 24 pictures. The bin on a picture removes it, from here or from an
   element's own style: elements that used it follow the main style again, and art that is already
   painted stays.
   - **Concept board** (right, on top) lists the sections of this game's
     [concept board](concept-board.md#a-section-as-the-guide-for-a-repaint) that are marked for
     Repaint, with their pictures. **Bring in … new pictures** copies them in as style pictures after
     the same tick, once for all of them. The leading picture of **Overall look** becomes the main
     style and that of **UI and buttons** the UI style, unless you chose another picture there by
     hand. A picture with a green edge is already in. When the board changes, the button counts what
     is new.
   - **UI style** (right) is the picture buttons, panels and frames follow instead of the main style.
     Click the chosen one again and they follow the main style. With a UI style set, the main style
     is what fonts are matched to and what stands in when the UI style is removed.
   - **Card style** (right, pack games only) is the picture pack wrappers and the card back follow
     instead of the main style. The leading picture of the board's **Card look** section sets it.
4. **Main fonts** (right) gives the game's words a font that fits the style. **Match fonts to the style
   picture** has Claude look at the picture and offer up to four fonts for **Titles and numbers** and
   four for **Small text**, with a colour, outline and shadow taken from it. **More fonts** lists the
   rest of the free fonts and the project's own, Font Maker's included. Click one and the page shows
   it, on the copy. **As it is** goes back to the game's font. Clear **Use its colours too** to change
   only the letters. Select a text on the page to give it its **Own font**, matched to another picture
   if you like, or to **Leave it as it is**.
5. **Element** (right) is what you selected: **Main style** (**UI style** when one is set), **Own style** with its own picture, or
   **Leave as it is**, and a **Note** ("gold rim, no glow"). Pieces that look the same change
   together. Clear **Change all … look-alikes together** to style one by itself.
6. **Image AI** picks the model for the whole game.
   - **SDXL** (the default) runs on our own GPU, so nothing leaves our servers. Two pictures a piece,
     not counted against the limit.
   - **GPT Image** gives the better art: about $0.06 and 15 seconds a picture, one picture a piece. It
     is OpenAI's, so you confirm once that the game's art may be sent there. That covers style
     pictures added later too. For a client's game, check your agreement with the client first.
7. **Paint this element** paints what is selected, every time you press it. **Paint this page**
   paints the open page's pieces that have a style and no picture of it yet; **Paint every page** does
   it for the whole game, the open page first. Both paint 24 at a time, with the price on the button.
   The line under them counts what stays as it is on this page; its ⓘ names those pieces and says why.
   You can close the page: the paint carries on, and its pictures come in when somebody
   opens the page again.
8. **Pick a result.** With one piece selected, its pictures are under the note: **Original**, then
   each try, newest first. The newest goes on the copy by itself. Click another to use it, or
   **Original** to go back. **Older style** marks a try made before you changed the style or note.
9. **Apply to the game…** (top right) puts every picked picture and font on the original game. Pick or paint
   more later and press it again to bring the game up to date. **Undo on the game…** gives the pieces
   the art and the fonts they had. Players see either one after you publish in Game Maker.

### Cards and packs

A pack game's **Cards** page shows the wrapper of every pack on its shelf, the **mystery pack** a
player can win, and the **card back**, each as the game draws it now. Click one (shift-click adds),
then style, note, paint and pick it like any other piece. A click on a pack or a card on a screen
selects them too.

- They follow the **Card style**, then the main style, never the UI style.
- **A wrapper keeps its tier's colour**, so the shelf still tells its packs apart, and is painted
  whole, with its crimped seals.
- **No words are painted unless the note asks for them.** The printed stand-in shows the tier's name
  and price; a painted wrapper does not, since a price in a picture would be wrong the day it
  changes. The shop shows both beside the pack. To have the name on the wrapper, say so in the note
  ("the word APEX in gold"). GPT Image writes it well, SDXL does not.
- **A card's face is not painted.** Faces are the game server's cards.
- **Before / After** switches the page between the game's own pictures and the picked ones. The
  screens' own canvas keeps the printed stand-in for a pack either way, as the Scene Editor does:
  play the copy to see the wrappers in motion.
- **Apply** names the pictures in the game's config (its shelf and pack art), so for a pack game with
  painted cards it needs access to Invisible Game Config as well. **Undo** takes them out again. A
  picture somebody set in Game Config since is left alone and named.

Things to know:

- **Painting does not touch the game.** The first change makes one full copy of the project, named
  "`<game>` · repaint", and everything is kept there until you apply it. **Repaint copy ↗** opens it. Everyone with
  access to the game shares that one copy. Making it needs Invisible Game Maker as well as Director.
- **Only the art changes.** A painted button keeps its place, size, words, press and animation.
- **Words stay words.** A new font changes how a text is drawn, not what it says, so it can still be
  edited and translated. The free fonts are open-licensed Google fonts, allowed in paid games. A font
  is added to the project when it is first used, and **Undo** leaves it in the project's font list.
- **A few display fonts have no accented letters**, such as Lilita One. Those letters are drawn in the
  browser's own font, so check the languages the game ships in.
- **Apply and Undo keep other people's work.** Both change only the art of the pieces concerned, on the
  game as it is now. If somebody gave a piece other art after you applied, that piece is left alone
  and named; press **Apply to the game…** again to give it the new art after all. Both need access to
  the Invisible Scene Editor.
- **Undo still works when the repaint copy is deleted**, since what it needs is kept on the game. The
  pictures themselves stay in the project's atlases, unused.
- **Choices save by themselves.** If somebody else saved first, the page says so and asks you to
  reload.
- **One paint at a time per game**, and 200 paid pictures per game.
- **Give it a close picture of the interface.** Crop the buttons, bars and panels you like, as large
  as you can, without photos or game thumbnails. A small screenshot of a whole page shows each button
  in a few pixels. A picture of its own for an important piece, such as the main button, helps most.
- **Pieces whose colour the game sets keep that colour.** A pack game's big button, its chosen tier
  and its slider's knob take the pack's colour. They are painted in white and grey, and the game puts
  its colour over them, so they get the style's shape and shine but not its colours.
- **Some pieces can't be painted**, and the panel says why when you select one: words whose font the game
  picks while it plays, invisible touch areas, soft lights and shadows, dark shades and full-screen backgrounds, symbols,
  animated art, very thin pieces, parts the game's code draws with no picture of their own, and
  pictures set in the game's config, which today includes a pack's wrapper and its cards.
- **A stretched piece stretches its art.** Pieces are painted at the size they have on the screen; a
  part resized for another device layout stretches the same picture.

## How a run works

- **Creating a run creates the game.** The same fields and validation as Game Maker's "Create a
  game" plus the template; the project is copied from the template and the run starts in `draft`.
  The project's math contract is recorded at that moment, so the agents can never move it
  unnoticed.
- **A run works to its game family's pack.** The agents' instructions are the same for every game;
  what a family adds — what is locked, the mockup screen tags, the order the region batches run in,
  what QA plays and the family's own "never" list — comes from the pack for the template's family
  (`services/director-worker/families/<family>.md`). The family is fixed when the run is created,
  so it cannot change under a run. Changing a pack changes what every agent reads: it is a pipeline
  change, like editing an agent.
- **The budget cap is fixed when the run starts**, from Settings' `DIRECTOR_RUN_BUDGET_USD`.
  Changing the setting later never moves a run that has started; raising it on a resume does.
- **Your actions each leave one entry** that the agents' worker reads: start, pause, resume
  (optionally raising the cap), stop, approve or redo a checkpoint, and a message to the
  coordinator. An action the run cannot take right now is refused with the reason, and nothing is
  written. Sending the same action twice (a double click, a retry) records it once. If the run has
  moved on by the time the worker reads an entry, the worker refuses that entry and the page shows
  it.
- **Nothing renders before you confirm the breakdown and the Art plan is approved.** With the Art
  plan checkpoint off, the worker approves the plan itself once its GPU projection fits what is
  left of the cap (How this was made then says "approved automatically"); a plan it cannot price,
  or one over the cap, pauses the run at the budget cap instead, and Activity says why.
- **An Art plan you approve becomes the template's default.** Each region group's chain (its first
  region's, if they differ) is stored as the template's default recipe for that group: the next
  run of the same template starts from it, and the New game estimate prices it ("template default
  v2").
- **You approve a batch, the art director picks the variant.** Approving a region batch approves
  every region in it; the variant that goes into the project's Atlas Maker sheet is the art
  director's pick unless your note says otherwise. Approving the build before hand-off accepts
  whatever was still to review.
- **Fonts stay yours to bake** (see "Fonts to bake" above).
- **Sounds, effects and component art are re-pointed, never made.** The builder can point a
  moment Invisible Sound already offers (a slot, a symbol's state, the anticipation pair, a win
  tier) at a sound from the project's library or the engine's built-ins. A library sound must be
  **approved** in Invisible Sound first: agents never approve one, never turn a slot you silenced
  back on, and never make or upload audio. A sound the game needs that the library lacks is named
  in the hand-off note for you to add. The animator can point an existing FX layer at other
  regions of a project atlas and recolour the colour stops it already has. Emitters, triggers,
  placement and layers stay as the template has them. The builder can also re-skin the sprites,
  rigs and flipbooks inside a component the screens place. A shared or built-in component becomes
  this project's own copy, never a change to the shared one. A component or effect placed on a
  bet or buy screen, or bound to the math, is left alone.
- **A missing pipeline piece becomes a pipeline bug.** When the coordinator asks for a pipeline
  change (Activity: "asks for a pipeline change: …"), the run files a pipeline bug on
  [Invisible Pipeline Bug Reports](pipeline-bugs.md), and the Activity line carries a `BUG-<n>`
  chip that opens it. The bug is Open and not sent; a triager decides whether it goes to Pipeline
  Changes.
- **A run is its owner's.** Someone else with access to the project sees the live stream; the run's
  page, its actions and its images answer only to the person who created it.

## Known limitations / TODOs

- Director re-themes slot games only. The match-3 and arcade packs are drafts: their templates are
  listed as not ready, until the board and Invisible Characters adapters exist and the owner turns
  them on.

- There is no Preset and no "Save as preset" (ADR-0008 card 8C removed them): the atlas technician
  plans each region from the reviewed blueprint cards, starting from the template's approved default
  recipes, else the fallback chain `sdxl 1024 ×3 → birefnet → finish`, and an approved Art plan
  leaves its chains on the template as the next run's defaults.
- The Art plan edits a whole row (every region with that chain), can remove a process step but
  not add one, and projects the GPU spend only, not the Claude spend. To change one region alone or
  add a step, say so in your note and **Send my changes**.
- A mockup's tag can be changed on its card; its stored name is the upload id, not the file name
  you uploaded.
- "Skip it" / "Request an FX region" shortcuts for a needs-you element are not actions yet: say it
  in the note and send the breakdown back.
- You approve a whole region batch, not one variant. To take a variant other than the art
  director's pick, say which in the note (for example "use variant B for H2") — that is what the
  agents read; there is no per-variant Approve button yet.
- The galleries show what the agents' events name. A tool that writes an image without posting an
  event does not appear there (the image is still in the project, and in its own tool).
- The page keeps the newest ~6000 rows of a run; on a longer run the feed and the galleries start
  from there.
- A repair run cannot repair art, and it plays the game again only once the draft player is
  deployed. Until then the review says "Not played" and you decide on the doctor's word.
- The build plan and progress live in `docs/director/PLAN.md` and `docs/director/HISTORY.md`.
