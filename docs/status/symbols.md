# Invisible Symbols State Machine — status

> Design: [docs/design/invisible-symbols-state-machine.md](../design/invisible-symbols-state-machine.md) · Guide: [docs/tools/symbols-state-machine.md](../tools/symbols-state-machine.md) · Agent: [`.claude/agents/invisible-symbols.md`](../../.claude/agents/invisible-symbols.md) · Detail: [symbols-history.md](symbols-history.md)

**One-line state:** Shipped — `/symbols` authors each symbol's per-state art (sprite / rig /
flipbook, plus blended layers) and the board's win-presentation globals, all travelling the full
ship chain, with conditional saves and version history. Open: the S5 end-to-end rebind proof, and
owner visual-verify of most globals on a real board.

## Current state

The **`/symbols` launcher tool** (registry "Invisible Symbols State Machine", bar name "Symbols SM")
— the editable twin of the in-game Symbol Debug grid, NOT the game's runtime state machine. It
authors a sparse override doc (`<client>/<project>/symbols/symbols.json`) that the engine merges over
each game's coded `SYMBOL_INFO_MAP`; an un-authored project renders byte-identically. The build
story of each feature is in [symbols-history.md](symbols-history.md) ("Build detail by feature").

- **The grid** — symbols × `Static` / `Spin` / `Land` / `Win` / `Post-win` / `Explosion`, plus
  `Intro` under the `emerge` swap style, `Clear reel` on a project that cascades or clears its
  board, the book states on a book game, and the eight Hold and Win states (`coinIdle`,
  `coinLand`, `coinStick`, `coinCollect`, `coinBoost`, `jackpotReveal`, `mysteryReveal`,
  `flyToMeter`) on a `holdAndWin` project (gates resolved server-side). One home for the state
  list: `engine-layout/symbolStates.ts`. An empty cell that the engine fills by inheritance
  (`intro → land`, `clearReel → explosion`, book states → `win`, `coinStick → land`,
  `coinCollect`/`coinBoost`/`jackpotReveal`/`flyToMeter → win`, `mysteryReveal → explosion`)
  draws the borrowed art with an `inherits` badge; `effectiveCell` and the engine's
  `resolveSymbolState` are pinned together by `check:symbol-state-parity`.
- **Rows offer only what they play** — the project's columns are narrowed per row by
  `engine-layout` `symbolStatesPlayed` over facts `symbolsPageConfig` reads off the config (`plays`:
  dealt, on the reels, token, roles, fills a meter). Three groups, each with its own column heads:
  the symbols (no Hold and Win state), a **Hold and Win** group of the role symbols (`holdAndWinRows`,
  drawn after the others; no `win` / `postWinStatic` / book state, the held beats, and each role's
  own beat, and `clearReel`, now a column on any project with the respin feature) and the **Coins**
  (`static` + the token's three). A slot a row does not play is an empty dashed box. Authored art or
  Element FX on a project column the row never plays, and no played state borrows
  (`unplayedStates`), is listed on the row head (**Never played … Clear**) with a **Clear all** note
  above the grid; a state a `/config` switch hides is never listed. Without a config every row offers
  every column and nothing is listed. The Hold and Win and pots overlay seeds bind only
  `seededStates` (played + their donors, `$lib/server/symbolPlays.ts` over engine-game
  `symbolStateDonor`). Pinned by `check:symbols-kind-gating` §5.
- **Kind gating** — only through `kindCapabilities()`: `bookSymbolVfx`, `tumblePattern`,
  `symbolTransition` (true for every kind but `holdAndWin`) and `stackedPictures` hide the Book
  symbol VFX / Explosion pattern / Transition / Stacked pictures sections for Hold and Win, each
  kept while the doc still authors it. A `coinSymbols` kind shows each row's Hold and Win role
  chips from the live Game Config. Pinned by `check:symbols-kind-gating`.
- **The cell editor** — Sprite / rig / Flipbook (`SYMBOL_CELL_TYPES`), a **Loop** toggle (absent
  means loop, except `explosion` / `clearReel`, which are one-shot by default via
  `symbolStateLoopsByDefault()`), a flipbook walk block (fps / direction / mirror, folded by
  `foldFlipbookPlayback`), and **Layers** — up to 8 extra pictures per cell, each with a blend mode
  (not on rig layers: a Pixi blend cannot reach skeleton geometry), **behind**, and **Dim with
  symbol**. Layers are drawn at the one choke point (`Symbol.svelte`), never report beat
  completion, and are not composited in any preview. Row heads carry display names
  (`names`, used by Invisible Win Text as `{symbolName}`).
- **Element FX per state** — the panel's **Element FX** block (under Layers) authors the doc's
  `symbolFx` (symbol → state → `ElementFxEntry[]`): `enter` (each time the symbol enters the state)
  or `always` (loops while in it); a shake on Land, a glow on Win, a melt on Explosion. Edited on
  the doc directly like `symbolSounds` (no Apply; Reset to default leaves it), ≤ 12 per state,
  entries stored verbatim, no inheritance across states. ▶ plays the real runtime on a still of
  the panel's Preview (sprite thumbnail, flipbook first frame, or a same-frame `snapshot()` of the
  rig preview); a gold ✦ badge marks each grid cell that carries effects. The prune is
  `$lib/symbolFx`; the game reads `bakedSymbolFx()` (`Symbol.svelte`, status [fx](fx.md)). Pinned by
  `check:symbol-fx`.
- **Save** — ETag-conditional; a colleague's newer save raises **Someone else saved these
  symbols** / **Overwrite theirs**. **History…** restores any of the 20 newest backups
  (`$lib/DocHistoryModal.svelte`). `/api/editor/symbols` refuses a project the caller cannot
  access. **↻ Reload from R2** drops the rig and region caches (unsaved edits kept).
- **Rows follow Invisible Game Config** — the grid lists exactly the symbols `/config` badges
  **in play** (on a reel strip), then, under a **Coins** heading, a pots overlay's coins (its
  tokens: `/config`'s unbadged **Coins** section) in pot order (`game-config` `symbolUses` /
  `symbolsUsed`, laid over the defaults by `symbolGrid` in `symbolDefaults.ts`). The
  page reads the config `/config` opens with (`resolveGameConfig`: the project's own, else its
  kind's template), and `$lib/server/symbolsPageConfig.ts` derives the rows and every config-driven
  gate (columns, add-ons, roles, jackpot and big tiers, meters) from that one doc, so a project that
  never saved its config follows the template like that page does. A used symbol with no default
  gets blank cells; a hidden symbol keeps its authored states (stacked-picture entry included) and
  its row returns with them. Every kind × setup is pinned by `check:symbols-follow-config`.
- **Defaults** — the cells' default art: each game publishes its coded map at build
  (`publish-symbol-defaults.mjs`), filtered to the in-play symbols; un-published projects fall back
  to the committed `lines.json` (`holdAndWin.json` for a Hold and Win project: the lines set plus `W`
  and the 3 Pots specials on placeholder art, `BLANK` unbound). They no longer decide the rows.
- **Previews** — one shared WebGL stage, one rig runtime (4.2, `check:builtin-rigs`), rigs
  fitted to their authored box (`measureRigBounds` / `authoredRigBox`), stage geometry from the
  canvas's own box (`symbolStageGeometry.ts`, `check:symbol-stage-geometry`), rig FX and clips on the
  shared `fxOverlay` (with `autoDensity`), coded built-ins vendored under `static/builtin/spines/`,
  and rig bundles re-derived from their source sheet when it drifts (`ensureBundleAtlasFresh`).
- **Doc-level globals** — each sparse (absent ⇒ byte-parity), each with a `gameProfile` chip:
  - `highlight` — the win-frame rig over every winning symbol of any art kind, with a `fixed` or
    `winLine` multiply tint; `boardGlow` — the free-spin reel-house glow. `off.highlight` /
    `off.boardGlow` turn either coded part off: not drawn, no art shipped (`check:symbols-off`).
  - `anticipation` ships only when the flow (or the shared library) can fire
    `enableAnticipationMode` (`anticipationArmed.ts`); otherwise the section reads **Not used**.
  - `winLine` — the LINE (`enabled`, `useConfigColor`, `fullPayline`, `allAtOnce` + delay, and the
    styled payline: `coreColor`, `blend`, `taper`, `tip`, `trailFx`, `drawSound`, `endSound` — one
    home for shape, prune, path maths and the strokes themselves (`paintWinLine`, which the game
    and the card's live preview both draw with) in `engine-layout/winLineStyle.ts`) and the
    AMOUNT TEXT (`text.enabled` defaulting to the line's, `placement: 'boardCenter'`, `countUp`,
    `fadeIn`, and `cueBigWin` — the amount counts up to the first big-win threshold and hands over
    to the overlay).
  - `winCycle` — the resting replay after a spin (`enabled`, `delay`, `showLine`, `showText`,
    `showMessage`), `holdAfterBigWin` (free spins wait for a spin press), and `dimNonWinning`.
  - `winExplode` (the winners explode and are gone, once per paying spin, just before the board is
    replaced), `winBeat.maxMs` (a ceiling on one winning symbol's beat — a shaper, distinct from
    the `WIN_BEAT_CAP_MS` runaway guard), `arrivalRelease` (the round stops awaiting the `emerge`
    intro; authored in the Transition section, deliberately not gated on a bound transition).
  - `tumblePattern` (the order and gap of the explosion waves, one definition in
    `engine-layout/tumblePattern.ts`) and `transition` (a rig / flipbook / FX bridging each
    seat's explosion to its intro, fire-and-forget).
  - `stackedPictures` — symbols drawn as one tall picture (`art` + `winArt`, height, `winHoldMs`).
  - `anticipation` — overlay rig + animation set, activation / loop sounds, per-big-tier FX.
  - `bookVfx` (layers behind / in front of the book symbol during free spins), `symbolSounds` (the
    cue one symbol plays entering `land` / `clearReel`), `names`.
  - `coinLabel` (gated on `kindCapabilities().coinSymbols` OR any config symbol with a coin role —
    `symbolsPageConfig().coinLabelSymbols`) — the value a coin prints:
    style, cash format, per-tier jackpot text + style, placement, land / count pops, count length.
    Shape, defaults and prune live once in `engine-layout/coinLabel.ts`; the bake's rebuild is
    `scripts/lib/bakeCoinLabel.mjs`.
  - `respinLandOnStop` (Hold and Win, or once authored) — **Play Land as each cell stops**: a coin
    plays `land` (and its landing cue) as its own respin cell stops, and an unbound `coinStick` no
    longer replays it. Rule: `engine-game` `respinStopState` / `respinHeldDrawState`.
  - `flights` (Hold and Win only, or once authored) — per flight kind (`toTotal`, `toCollector`,
    `boostBeam`, `toMeter`, `toMeter:<id>` for each Game Config meter): the head (built-in glow,
    re-tinted glow, sprite / rig / flipbook, none), the trail (an Invisible FX effect played as a
    moving emitter, or off), the arrival effect, the route (max bend, over-route, avoid win cells,
    padding) and the timing (speed, min / max ms, ease, stagger). One definition for the tool, the
    server and the game: `engine-layout/flightStyle.ts` (`normalizeFlights`, `resolveFlightStyle`:
    exact kind → `toMeter` family → coded, field by field) and `flightPath.ts`
    (`flightPlanOptions`, `flightEaseOf`). The section's **flight preview** plans the route with the
    game's `planFlight` over a mock 5×3 board with draggable ends and clickable win cells; an
    authored trail plays on `FxStage` through its `ownerPos` hook (still container, moving owner —
    the game's mechanism); the coded trail is a canvas approximation.
- **Ship chain** — `symbolExport.ts` → `deploy/editor-symbols/` → bake → pull →
  `bakedSymbolMap()` / `bakedSymbolAssets()`. Symbol sheets go through the shared `PageStore` with
  KTX2 twins, and the game picks the compressed tier like editor art. A bound rig that resolves
  to nothing is reported (`spinesMissing`) at bake, publish, boot and delivery.
- **Symbol size is not authored anywhere** — each symbol contain-fits its reel cell by its own art;
  the box is set by Art bounds (sprite) or the Rigger's Bounds (rig).

**Adding a doc global means touching every hand-written list** — the `.strict` Zod schema + sparse
rebuild in `normalizeSymbolsDoc`, the client type / setter / **`docSignature`** (else Save never
enables), the `symbolExport.ts` result, the `/api/editor/export-symbols` response, and the
**`bake-editor-doc.mjs` whitelist** (else only the runtime-bundle path carries it). A PER-SYMBOL
section (`symbols`, `names`, `symbolSounds`, `symbolFx`) also joins `SYMBOL_BLOCKS` in
`projectBonusImport.ts`, or a bonus import leaves it behind. `check:win-cycle` derives its field
list from the schema; the other globals are pinned by `check:clear-reel`, `check:symbol-layers`,
`check:symbol-transition`, `check:tumble-pattern`, `check:sound-bindings`, `check:coin-label`,
`check:respin-land`, `check:flights` (which also RUNS the bake's `scripts/lib/bakeFlights.mjs`
rather than grepping for it) and `check:symbol-fx` (which runs the real save, exporter, export
endpoint, bake rebuild and Director op over an in-memory R2). A global that names an Invisible FX
effect must also join the reachable-effects set in `runtimeBundle.ts` AND `bake-editor-doc.mjs`,
or the effect is pruned as an orphan.

## Open items / next

1. **S5 — prove end-to-end.** Keep symbol frame names unique across bound sheets, verify the
   shared-rig fallback, then rebind a symbol online → tokened rebuild → republish → confirm the
   new asset/animation in-game.
2. **Compressed symbol textures on a failing device** — the black-box symbols on an S24 / iPhone 18
   are attributed to raw symbol pages (107 MB vs 66 MB of compressed editor art, measured); the fix
   is built, and a re-bake + runtime release + a look on those devices is owed.
3. **Preview endpoints are still `editor`-gated** (`/api/editor/regions`, `/api/editor/rig`,
   `/api/editor/asset`) — a user holding only `symbols` gets a 403 on previews. Every default role
   holds both.
4. **Default-art cells render as placeholder chips until project assets are seeded into R2**; rig
   _default_ cells stay chips regardless — only a rebind stores a full bundle prefix that previews.
5. **`bookVfx` + `transition` can carry a `blendMode` / `dimWithSymbol` but no control offers one**
   (they share the layer schema). Adding the two selects is the whole job.
6. **Cell layers are not composited in any preview** — the grid's one WebGL canvas cannot; a
   panel-only DOM composite for sprite/flipbook layers over a sprite base is the next increment.
7. **A stacked picture's `art`/`winArt` accepts `layers`** but nothing authors them and export strips
   them — wire them through or narrow that schema.
8. **"Explode and be gone" leaves a winning board nearly empty until the next spin** — as designed;
   whether the resting board should show the winners instead is an open product call.
9. **The no-flow branch of `playBookEvents` bypasses `dispatchBookEvent`**, so on a game with no
   FlowDoc the win-cycle record (and therefore `winExplode`) stays inert.
10. **Flights: the preview draws the CODED trail as a canvas approximation**, not the
    `constants-shared` trail config the game emits (the launcher does not depend on `constants-shared`/`engine-game`). An authored trail
    and every route are the real thing (a bone-placed trail layer is mounted FREE by `FlightView`,
    as the preview draws it). `boostBeam` is listed and flown since Hold and Win Polish 2
    (booster → each coin it multiplies).
11. **Flights are not yet verified on a real board** — the authored head (its turn and 3D depth
    included) / trail / arrival in a running Hold and Win round (Storybook
    `MODE_HOLD_AND_WIN/flights` with a baked block) is owed.
12. **Flights: 3D depth scales the head only** — the trail's particles keep their size and the route
    on screen is the planned 2D one (it is not pulled toward a vanishing point). Growing the trail
    with the head needs a per-spawn scale on the emitter, which `@barvynkoa/particle-emitter` has no
    hook for (`ownerRotation` exists, an owner scale does not).
13. **Styled payline is not yet seen in a running game** — core, additive glow, tail fade, tip
    (each end mode), trail and the two sounds, one at a time and all at once. `/symbols` now has a
    live preview in the Payline style card (strokes, head and draw time shared with the game; its
    gaps vs. the game are listed in the 2026-11-27 entry), but a real round is still owed. Open
    call: whether `drawSound` / `endSound` should move to Invisible Sound's bindings with the other
    sound choices. The trail's banknote and ember effects start from the `/fx` presets **Banknotes**
    and **Embers** (see `docs/status/fx.md`); each project still has to make and save the two
    effects, with banknote art for the first.

## Blocked (owner / external)

- Owner visual-verify on a real board for the globals marked ⏳ in the history (win-line drawing,
  tints, the win dim, layers' blend, the pop, the arrival release, the transition, book VFX).

## Recent changes

- 2026-12-30 — **The "Symbol sounds" section is gone from `/symbols`** (owner's call: a card that only
  said the cues had moved). Per-symbol cues are picked in Invisible Sound; `symbolSounds` in the
  saved doc is untouched.
- 2026-12-29 — **Flights: the value amount can fly with the head.** `flights.<kind>.amount`
  (boolean, off unless authored; resolved exact → `toMeter` family → off). The Hold and Win flights
  that collect money hand `flyTo` what they collect (`FlyToOptions.amount`, book-event units + the
  coin's symbol): a coin into a collector (the respin collect, the base game's instant collect and
  collect-into-every-collector), and a coin into the total win (the feature end's tally and a swept
  letters column, which flies each coin's share). `flyTo` keeps it only when the kind's style has
  `amount` on, as text from `flightAmountText` (the coin label's cash format and the game's currency
  rendering; a jackpot coin flies its money, not its tier). `FlightLayer` draws every amount in a
  second pass after every flight, so no other flight's trail or head covers a number; it takes the
  flight's `size` and depth scale and is gone when the head lands. `/symbols` → Flights offers
  "Fly the value amount" on `toTotal` and `toCollector` (`FLIGHT_AMOUNT_KINDS`), and the preview
  flies a sample amount. Schema, normalize, resolve, `check:flights` and the `flightStyle` fixture.

- 2026-12-18 — **The win dim keeps instant-win symbols bright.** Owner: with "darken non-winning
  symbols" on, a base-game instant win (`coinInstantCollect`) paid beside a line win had its coins
  and special darkened, because the dim's lit set was only the line wins' cells.
  `winSymbolCycle.ts` now records the instant win's coins, specials and collectors (visible row
  + 1, the padded-strip key the dim uses) and lights them with the line wins; cleared on the next
  board like the wins. An instant win alone still does not start the dim. ⏳ owner visual-verify.
- 2026-12-08 — **A coin symbol can place its value label on its own.** Owner: the collector's art
  puts the value's plate elsewhere than the other coins', and the label had one placement for every
  coin. `coinLabel.symbols.<name>.placement` (x, y, scale, max width) overrides the shared placement
  field by field for that symbol; a field equal to what it inherits is pruned. The page's Placement
  group gains **Placement for** (Every coin / each coin-role symbol, `coinLabelSymbols`) driving the
  same sliders, with a reset icon for a symbol's own placement. Chain: `engine-layout` prune +
  `resolveCoinLabelLook(config, jackpot, symbol)` → server schema → `bakeCoinLabel.mjs` →
  `coinLabelLookFor` passes `symbol.name`. Absent ⇒ byte-identical. Guard: `check:coin-label` 1c.
  ⏳ owner visual-verify on the collector project.
- 2026-12-04 — **The coin value label is authorable on a coin overlay without a respin mode.** Owner:
  the values on special symbols drew in the coded `gold` font with no way to change font, size or
  position. The **Coin value label** section was gated on `kindCapabilities().coinSymbols`, which
  follows the respin feature alone, but `coinLabelFor` prints a value for any symbol with a coin
  role — so a coin overlay (Classic / Pots / Collector) whose bonus is a spins mode drew labels the
  tool hid. The page now also shows it when any dictionary symbol carries a coin role
  (now `symbolsPageConfig().coinLabelSymbols`). Runtime and bake unchanged. Guard: `check:bonus-modes-tools` 1b.
  ⏳ owner visual-verify on the reporting project.
- 2026-11-27 — **An authored win frame fits its Rigger Bounds to the cell.** Owner: the fire-ring
  frame only fit the symbol in game when its Bounds were drawn much smaller than the art, and off
  centre. `SymbolWinFrame.svelte` drew every frame by the coded payframe's rule — `width =
  SYMBOL_SIZE × 0.19` on the skeleton origin, at the symbol bundles' load scale 2. An authored
  Highlight now mounts `anchor={0.5}`, contain-fitted to the live cell (`boardGeometry()`), with
  `loadScaleBase={1}`: the Bounds frame's centre on the cell centre, the frame exactly one cell. The
  coded `anticipation`/`payframe` fallback is unchanged. A frame already shrunk to compensate draws
  smaller now: redraw its Bounds around the symbol. Guard: `check:symbol-layers` (5 checks, red on
  the old mount).

- 2026-11-27 — **Payline style laid out like Flights** (owner: "follow the layout we have in the
  Flights section as a standard"). The Flights arrangement is now the shared
  `$lib/ui/EditorPreviewLayout.svelte` (`list?` / `editor` / `preview` / `about?` snippets — a
  200 px list, the framed field panel, the preview column with a "Preview" label above and an
  "About the preview" InfoTip below; a wrapping row; the preview column is `position: sticky` so it
  stays in view beside a long panel), registered in `docs/ui-inventory.md` §22. Flights moved onto
  it with no visual change (headless screenshots before/after at 1400 and 800 px match to one
  anti-aliased pixel; box metrics identical). Payline style's fields now sit in the panel and
  `PaylinePreview` in the preview column; the preview measures its frame and scales the stage to
  it (aspect kept, capped at 560 px), so a narrow column no longer scrolls sideways. Two `.wl-sub`
  rules collided (the Payline sub-headings and the Symbol sounds note): the headings are
  `.wl-heading` now, and the note lost the uppercase/bold it had been inheriting.
  - **Seen:** a throwaway Vite harness mounting the real `+page.svelte` with load data built by
    `symbolsPageConfig` over the lines and Hold and Win templates (deleted after).
  - **Flights side by side (owner's call):** its caption ("Drag A … head: built-in glow") is now
    capped to the canvas width (640 px), so the preview sits beside the panel at 1400 px instead of
    under it; it still stacks at 800 px. Seen in a harness of `EditorPreviewLayout` with the real
    `FlightPreview` (no sideways scroll at either width).
- 2026-11-27 — **Payline preview fixes** (review of #1969, editor only — `WinLine.svelte`,
  `winLineStyle.ts` and every game runtime untouched).
  - **A missing effect no longer reads "loading effects…" forever.** The doc map now keeps
    `undefined` = fetching and `null` = not found; the caption names the missing id
    (`effect “pop” is missing`). Pure `previewEffectStatus` / `previewEffectNote`.
  - **A board with another row count no longer stretches:** the canvas backing resizes when either
    side changes (`canvasBacking` / `canvasNeedsResize`; it compared the width only).
  - **No WebGL context churn on replay.** The `{#key run}` remount (up to three `FxStage` Pixi
    Applications, each a WebGL context, per replay) is gone: the stages stay mounted and a replay
    calls `FxStage`'s existing `replay()` (particles cleared, emitters rewound). The tip stage stays
    mounted while hidden (`opacity` 0, `emitting={tipShown}`). Browser harness (Chromium, the real
    component under Vite, effects stubbed): 30 replays created **61** contexts before, **0** after
    (60 back-to-back: still 0); no "Too many active WebGL contexts".
  - **The board is redrawn only while a play moves** (`previewSettledMs` / `previewMoving`: the
    landing, the tip's fade or the burst) or a setting changes, not on every frame.
  - `check:payline-preview` §8 covers all of it (69 → 87 checks).

- 2026-11-27 — **Payline style preview.** The Payline style card opens on a live preview: a
  board of the project's grid (Game Config reels and rows; 5 × 3 without one) with a win on one of
  its paylines — the most zig-zagging by default, a **Payline** picker and a **Pays N of a kind**
  picker beside it; a project with no paylines gets a triangle zig-zag. It replays 300 ms after any
  line setting changes, and on its ↻ `IconButton` (new `replay` icon). Sound is off by default
  (**Sound** checkbox); it plays the project's own uploads through Invisible Sound's file route for
  a user who holds that tool, and says when a sound is an engine sound heard in game only.
  - **The game's own drawing, shared rather than copied:** the strokes moved out of
    `WinLine.svelte` into `engine-layout` `paintWinLine` (+ `winLineDrawMs`, `winLineHeadAt`,
    `winLineGlowAdditive`, `WIN_LINE_HALOS`), which the game calls with its Pixi `Graphics` and the
    preview with a Canvas 2D adapter. `winLineStyle.fixture.ts` §6 proves `paintWinLine` makes the
    very calls the old component code made (2,000 random lines × shapes × styles × passes, the old
    code kept verbatim as the oracle), so games draw identically; the runtime manifests are
    re-recorded for the moved code (`lines` bundle −59 B gzip). The launcher already depends on
    `engine-layout` (open item 10's "no `engine-game`/`constants-shared`" still holds).
  - **Timeline = the game's:** linear draw over `winLineDrawMs`; the trail emits from the head
    until the line lands (a see-through `FxStage` driven through `ownerPos`, layers freed and
    re-keyed as `FlightView` frees them, so particles stay where born); the tip then stays, fades
    over `WIN_LINE_TIP_FADE_MS`, or goes while the burst emits for `SymbolLayer`'s one-shot time;
    a line that is not animated is drawn whole with no trail, as in the game.
  - **`FxStage`** gained `transparent` (a black clear at alpha 0 — a coloured one composites as a
    haze) and `worldScale` (an effect tip drawn at its `scale`).
  - **Gaps vs. the game (preview only):** cells sit on a plain 120-unit grid (no column gaps,
    perspective or live symbol Y); particles composite over the board rather than blending into it
    (an additive particle reads as normal); an effect tip with **Turn with the line** turns new
    particles only (the game turns the whole effect); a flipbook tip shows its first frame; the
    canvas does not double-blend where one stroke crosses itself, which Pixi does; only the traced
    path shape is shown (not the ways / cluster bars); one line at a time.
  - **Gates:** `pnpm --filter launcher-api check:payline-preview` (board, sample choice, defaults
    read off `bakedWinLineConfig`'s source, replay key, timeline and sounds, burst time, wiring);
    `check:win-line-style` now checks the renderer paints through `paintWinLine`. Seen in Chromium
    through a throwaway harness of the component (the page itself needs auth, Postgres and R2).
- 2026-11-26 — **"Show all win lines at once" no longer carries the lines into a bonus.** Owner
  bug: with the switch on, the trigger spin's paying lines and amounts stayed over the whole bonus
  game. In that mode `WinLine.svelte` ignores a per-win `winLineHide`, and the only `all` clears were
  the next spin's and the resting cycle's. The mode layer (`stateModes.svelte.ts` `present`) now
  broadcasts `winLineHide { all: true }` on every `enter` transition, before the flow's intro: one
  seam for free spins, Hold and Win and bonus modes, coded or flow-driven. The toast, win dim and
  recorded wins are left alone (a flow rides the free-spin award on the toast; the per-spin pop
  reads the wins).
- 2026-11-26 — **Styled payline** (owner-approved, from a mockup: a flaming line with a white-hot
  core, red glow, a lens flare at the moving tip, embers and banknotes spawning along it). New
  sparse `winLine.line` fields, all absent ⇒ the line draws, mounts and sounds as before:
  `coreColor` (a thinner inner stroke on top), `blend: 'add'` (the halo in its own additive
  `Graphics`), `taper: { alpha, width }` (the start's share of the tip's, stroked in 8 butt-ended
  runs cut clear of corners, round half-disc caps at both ends), `tip` (sprite frame / flipbook clip
  / effect at the head, `scale`, `rotateWithLine`, `blend`, `atEnd: stay | fade | burst` +
  `endEffectId`), `trailFx` (≤ 4 effects) and `drawSound` / `endSound` (owner scope addition).
  - **One home:** `engine-layout/src/lib/winLineStyle.ts` — types, `pruneWinLineStyle` (used by the
    server's and the page's `pruneWinLine`), `winLineEffectIds`, and the path maths: `pathSlice` is
    now what `WinLine.svelte`'s `tracePath` strokes (proved identical to the old walk over 2,000
    random lines), `pathHeadPose` the head and its tangent, `taperRuns` the taper.
  - **Trail:** each effect plays through `engine-game`'s `FlightView` (the flights' moving-owner
    trail): its container stays still in board space and `ownerPos` moves the emitter
    (`emitter.updateOwnerPos`), so particles stay where they were born. `emit` goes false when the
    line lands (`landHead`); particles live out their lives and are destroyed when the line's entry
    leaves (hide, next spin, the next line in one-at-a-time mode). No engine change was needed.
  - **Tip:** drawn through `SymbolLayer` in a container that MOVES with the head (a tip rides it —
    unlike the trail). A slammed round never animates, so it mounts no trail and plays no draw
    sound; a skip shows the tip's end state at once (no fade, no burst).
  - **Ship chain:** a sprite tip → `collectSymbolRefs` (`addLayerRefs`) and `bakedWinLineAssets()`
    in `stateApp.ts`; a flipbook tip's clip → the clip walk (deep over the symbols doc); the effects
    → `winLineEffectIds` in `runtimeBundle.ts` and `bakedWinLineEffectIds` in the bake's keep-set;
    the sounds → the sound export's reachability walk (the symbols doc is a source). The bake's
    inline `winLine` rebuild moved to `scripts/lib/bakeWinLine.mjs` so the gate runs it.
  - **UI:** a **Payline style** `SectionCard` in the Win lines section (InfoTips, ↺ reset and bin
    `IconButton`s); the page server now lists `soundNames` (project library one-shots + engine).
  - **Gates:** `packages/engine-layout/winLineStyle.fixture.ts` (slice = old trace, head pose,
    taper coverage / corners, prune, effect ids) and the launcher's `check:win-line-style`
    (round-trip, refusal, client signature, every ship-chain link, sounds).
  - **Review follow-ups (same day):** `winLineShow` gained `replay`, set by the resting cycle's
    per-pass draw and its all-at-once re-send (`showAllWinLines({ replay })`) — a replay redraws
    the line, tip and trail, but plays neither sound. A line cleared mid-draw (hide, next spin)
    returns before its tip end and impact. `coreColor` must be a hex colour
    (`normalizeWinLineColor`, re-checked by the game; the older colour fields are untouched). The
    taper's corner push now repeats until the cut clears every corner. The card's ↺ also clears
    the sounds, and the page's sound list is `soundOptionsFor(...).sfx`.
  - **Not verified:** the look and the sounds in a running game or the tool (no browser here);
    the owner should play a round with each setting. The draw / impact sounds live on the symbols
    doc, picked in `/symbols` as asked — the house convention moved other sound choices to
    Invisible Sound's bindings, so moving these there is an open question.

- 2026-11-12 — **Anticipation and win-frame follow-ups** (review notes on #1632 / #1635).
  - `?anticipation=` on a project whose flow never arms the mode shows the **coded** look: the
    export dropped the authored `anticipation` block, so the param tests the engine ramp, not the
    authored styling. On a **pruned standalone build** (`config-vite` sets `__IE_STOCK_PRUNED__`) the
    param is ignored when the URL-less walk leaves the stock overlay rig out, and the boot logs
    `[stock-assets] ignored ?anticipation=: … may have left its rig out` — nothing is fetched and the
    mode is never armed. The shared runtime and dev are unchanged. Pinned by
    `check-stock-asset-prune.mts` §6.
  - **Publish-time race (known, accepted):** the export reads the flow and the symbols doc at
    publish. A flow saved mid-publish that newly arms anticipation can ship without the authored
    styling (coded look) until the next publish; the reverse ships an unused block.
  - `off` now accepts `false` (`.strict()`, `pruneSymbolsOff` keeps only `true`); the export writes the
    pruned `off`. The "overridden" badge renders once per header; the **Not used** note names the
    Flow action as the palette shows it (`enableAnticipationMode`).
- 2026-11-12 — **The win frame and the board glow can be turned off.** Owner: a new game had no use
  for the stock win frame (the `anticipation`/`payframe` rig) or the pink free-spin glow, but every
  game drew and downloaded them. Each section header now has an **On/Off** switch. Off writes
  `off: { highlight?: true, boardGlow?: true }` (sparse; a swapped rig stays on the doc, so On
  restores it). The export ships neither the pointer nor the rig of an off part, the flag reaches both
  bundle paths, `Symbol.svelte` draws no frame, `BoardFrame.svelte` never lights, and the stock-asset
  walk (`stockAssets.ts`) keeps neither stock rig. In the same pass, the walk stopped keeping the
  `anticipation` rig for the **reel anticipation** overlay unless a doc fires
  `enableAnticipationMode` (or the `?anticipation=` test param is set) — that overlay only mounts
  while the mode is armed. Gates: `check:symbols-off` (new), `stockAssets.fixture.ts` (three new
  cases). Runtime change: merging re-points every online game; untouched projects behave as before,
  apart from no longer downloading the tease rig when nothing arms it.
  Same day, on the owner's ask: the export drops the whole `anticipation` block (so a swapped
  overlay rig no longer ships) when no flow can arm the mode, and the section shows **Not used** —
  `flowArmsAnticipation` reads the flow v2 doc + shared library for the switch, kept wide on purpose
  (a false "armed" only ships a rig). `check:symbols-off` §5.
- 2026-11-10 — **Jackpot coins can have their own art per tier** (Hold and Win, default off). New
  section **Jackpot coins**. When it is on, each coin row gets one grid row per jackpot tier
  (`<coin>:<TIER>` in `symbols`). The whole story, runtime and gate (`check:jackpot-coin-art`) are in
  [hold-and-win.md](hold-and-win.md) Recent changes.
- 2026-10-29 — **Copy Static to every state, for reskinning.** Owner asked for an easy way to put a
  symbol's Static art on all its other states. A Static cell's **⇉** copies it to every state that
  row shows; **⇉ all** in a group's Static header does every symbol in the group. Each target gets
  its own override (copy of the effective Static, override else default, minus the tool-only
  `previewKey`) via `copyStaticToStates` in `symbols.client.ts`; it confirms before replacing
  existing edits, never touches Element FX, and saves only on **Save**.
- 2026-10-23 — **Each row offers only the states the game plays for it.** Owner: the Hold and Win
  and pots overlay rows showed every state (17 columns on a Hold and Win + 3 Pots project), most of
  them never played for that symbol (a token's Spin / Land / Win / Post-win / Explosion; a coin's
  Win / Post-win; a plain coin's Coin boost / Respins add / Mystery reveal …), so art could be set
  that ships but never shows. Traced each beat to its subject in the game (`Board.svelte` lights
  only paying cells, and role symbols carry no paytable; `holdAndWinPresentation.ts`'s
  `playHeldBeat` / `lightBaseCell` subjects; `RespinCell`'s `spin` / `coinLand`; `OverlayToken` /
  the reel rider / `FlightLayer` for tokens) into `symbolStatesPlayed(columns, facts, { bookReveal })`
  in `engine-layout/symbolStates.ts`. `symbolsPageConfig` adds `plays` (per row: `dealt`,
  `onReels` — a non-respin strip deals it and the project is not a coin board — `token`,
  `holdAndWinRoles`, `fillsMeter` — a symbol-filled meter's symbol) and `holdAndWinRows`, and orders
  `symbols` with that group last so `/win-text` lists rows in the order `/symbols` draws them. Page:
  per-group `stateHeads` + `<colgroup>` sized to the widest group (cells size by it too), an empty
  `cell-off` slot for a state the row does not play, `unplayed` (authored cells no played state
  borrows, and Element FX on a state not played — FX never borrow) on each row head with **Clear**,
  and a **Clear all** note. Render-only: the doc, the export and the game are unchanged, so a
  project looks exactly as before until someone clears what is listed. The rig-animation warning
  now scans only the cells a row offers. Gates: `check:symbols-kind-gating` §5 (every kind × setup:
  no bonus ⇒ every column as before; tokens their four; no Hold and Win state on a role-less row
  except a meter filler's flight; no `win` / `postWinStatic` / book state on a role row; each role
  beat only on its role; the held set; the classic preset's coin, blank and line rows exactly; the
  page wiring) — 3374 checks; a mutation of the rule fails 22. `check:symbols-follow-config`,
  `check:symbol-state-parity`, `check:symbol-fx`, the svelte-check ratchet and lint unchanged.
  Not verified in a live browser (no launcher DB / R2 in the session).
  **Review round:** a held coin's `clearReel` (the respin board's `presentCellsCleared` /
  `presentColumnComplete`) had no column and its `explosion` donor was hidden, so **Clear all** would
  have deleted the pop every seeded Hold and Win project binds. `visibleStatesFor` now shows
  `clearReel` with the respin feature; the rule takes `clearsBoard` (cascade or board clear) so a
  line symbol still offers it only there; `unplayedStates` (now in `symbols.client.ts`) lists only
  project columns and nothing without a config; and the seeds (`holdAndWinSymbolsSeed`,
  `potsOverlaySymbolsSeed`) bind only `seededStates` — a coin every placeholder state but
  `postWinStatic`, a token `static` + `win` — so a new project lists nothing. Facts moved to
  `$lib/server/symbolPlays.ts` (page + seeds). §5 grew to 3981 checks (Clear reel per row, the
  reviewer's scenario, a switch-hidden state, every seed lists nothing and resolves every played
  state to the art the whole placeholder set did); `check:project-scaffold` and
  `check:pots-overlay-add-on` pin the trimmed seeds. Known limit: an authored flow that lights a
  win's whole payline (the raw `boardWithAnimateSymbols` cue) can play `win` → `postWinStatic` on a
  coin sitting on the unpaid tail; `postWinStatic` is listed as never played there.
- 2026-10-21 — **Element FX per symbol state** (authoring + ship; the game side is in
  [status/fx](fx.md)). Owner ask: "when a symbol lands it shakes, when it wins it glows, when it
  explodes it melts". New doc section `symbolFx` (symbol → state → `ElementFxEntry[]`), beside
  `symbolSounds` and for the same reason (an override cell replaces the whole binding). Server: a loose schema (`z.record(z.enum(SYMBOL_STATES), z.unknown())`, both
  levels `.catch`) so an unknown state is stripped with a warning and nothing in the section can
  fail the doc, then `$lib/symbolFx` `pruneSymbolFx` (a non-blank symbol, `SYMBOL_STATES` keys,
  arrays of plain objects, ≤ `SYMBOL_FX_MAX` = 12, empties pruned at both levels), entries VERBATIM
  so a kind from a newer build survives a save; `SymbolsDoc.symbolFx` is typed off that prune, the
  strict cell schema untouched. Client: `symbolFxOf` / `setSymbolFx` (the same prune) and
  `docSignature` (pruned, symbols sorted, states in `SYMBOL_STATES` order, entry keys sorted). Ship:
  `symbolExport.ts` → `symbolFx` (absent when empty) → `/api/editor/export-symbols` →
  `bake-editor-doc.mjs` (`scripts/lib/bakeSymbolFx.mjs`, a shape rebuild) and the runtime bundle,
  both as `bundle.symbols.symbolFx`; `projectBonusImport` `SYMBOL_BLOCKS` carries it with an
  imported symbol; Director `symbols.set_state` keeps it (it spreads the doc); a `gameProfile` chip
  "Symbol Element FX (N symbols)". UI: the panel's **Element FX** block under Layers, the Scene
  Editor's `EditorElementFx` with `triggers` `enter` / `always` ("When it enters this state" /
  "While in this state (loops)"), no stop cue, not keyable, edited on the doc directly (no Apply);
  a `✦ on <symbol>:` row of the states that carry effects (click to open one); a gold **✦** badge
  (✦ N for several, tooltip lists them) in each grid cell's foot; a **Preview** field for sprite
  cells (rig and flipbook had one). ▶: `symbolFxPreview.client.ts` copies the panel preview's
  canvas into a still and plays it through the Scene Editor's `playOnStill` in an overlay mounted
  in the preview box, reaching 0.6× the preview's side past it; the canvas hides while it plays;
  Escape, a press on the preview, a change of art, or play-out ends it. The rig preview's context
  does not preserve its drawing buffer, so `SymbolRigPreview` gained `isReady()` / `snapshot()`,
  copied at the end of its own frame. Gates: new `check:symbol-fx` (39 checks; real
  `saveSymbolsDoc` / `exportEditorSymbols` / export endpoint / bake rebuild / Director op over an
  in-memory R2; mutation-tested on the normalizer, signature, exporter, endpoint, bake, bonus import
  and cap), `check:doc-readers-unknown-fields` (an unknown `symbolFx` state warns),
  `check:bonus-import` (the coin's FX come along). Headless Chromium (a scratch harness over the
  real `symbolFxPreview.client.ts` + `playOnStill`): the still lands on the symbol, the canvas hides
  and returns, glow / shake / melt / stale all end and clean up, and a WebGL canvas copied in its
  own frame reads back while one copied a task later is blank. ⏳ Owner check in the real page and
  on a board.

- 2026-10-20 — **Hold and Win: a coin can play Land as its own cell stops.** Reported as "the land
  animation I set only plays after all the reels have landed". That was the respin board's design,
  not a fault: a stopping respin cell draws `coinLand` (unbound ⇒ `static`), and `land` reached the
  coin only through `coinStick`, in the `coinsLand` beat, which runs after `spinRespinCells` resolves
  on the LAST cell. (The base reels already play `land` per reel, after that reel's bounce.) New
  sparse doc global `respinLandOnStop: { enabled: true }`, the switch **Play Land as each cell
  stops** in a new **Coins landing on the respin board** section (Hold and Win projects, or once
  on). On: the stop draws `land` unless `coinLand` is bound (`respinStopState`), the landing cue
  plays at the stop, the `coinsLand` beat waits for the stops' bound `land` to finish (capped at
  `INTRO_BEAT_CAP_MS`, slammable) so the held layer does not cut the last coin short, skips the cue
  it already played, and an unbound `coinStick` on those cells draws `coinIdle` instead of replaying
  `land` (`respinHeldDrawState`; the beat state is still `coinStick`, so the label's stick pop
  fires) and is held with `capMs: 0`, so a looping idle adds no wait. A stick with no stop before it
  (mystery reveal, special becoming a coin) borrows `land` as before. The blank never lands at its
  stop (`respinCellStopState`), whatever it binds. A coin board's base spin runs on the same board,
  so the switch applies there too (no `coinsLand` follows it; `landed` clears at the next spin).
  With `coinLand` bound, the stop draws it and an unbound stick draws the rest, so `land` itself
  never plays with the switch on — by the "a bound cell wins at its own moment" rule. New
  `createRespinBoard` dep `onCellLand(reel, row, symbol)`, called as each cell's spin resolves. Off
  ⇒ byte-parity (no new await, no new write). Gates: the rules in
  `engine-game/fixtures/respinBoard.fixture.ts`; the chain (schema, setter, `docSignature`, export,
  endpoint, bake whitelist, reader, the three game call sites) in `check:respin-land`
  (mutation-tested). Real clock (headless shell, 4 fps): `createRespinBoard` fired `onCellLand` per
  cell at 2.9 / 3.2 / 3.5 / 4.2 / 4.5 s with the window symbol already in `land`, and the respin
  resolved only after the last. ⏳ Owner check on a real Hold and Win board (the switch is not
  reachable in a container dev build). Runtime release on merge.

- 2026-10-16 — **Flights: a flying pots token no longer shows the win frame.** The token flies as
  `<Symbol state="flyToMeter">`, and `flyToMeter` is a `WIN_HIGHLIGHT_SYMBOL_STATES` member (it
  frames the cell a Hold and Win special leaves from), so the authored Highlight drew around the
  head in the air. `Symbol.svelte`'s `labelHidden` became `inFlight`, which turns off the win frame
  as well as the coin label; `FlightLayer` mounts the carried symbol with it. The board cell's
  `flyToMeter` frame (a special flying into its meter) is unchanged, and the overlay's tokens on the
  board never reach a framed state.

- 2026-10-16 — **Flights: a fast-slow-fast ease with a Slowdown.** `flights.<kind>.ease` takes
  `easeOutIn` (label "Fast-slow-fast"), and `flights.<kind>.slowdown` (0…1, resolved exact →
  `toMeter` family → 0.6) sets how much it slows: the curve is `(1 − s)·t + s·cubicOutIn(t)`, so
  its speed is `1 − s` of the average at mid-flight and `1 + 2s` as it leaves and lands (1 = the
  full cubic, a stop at mid-flight; 0 = linear). Other eases ignore it. `flightEaseOf` now takes
  `{ ease, slowdown }` (the resolved style, or the game's `ActiveFlight`, which carries both). The
  Slowdown input sits beside Ease in `/symbols` → Flights, shown while the kind flies
  Fast-slow-fast or once authored. Made for 3D depth: the head's pose runs on the eased t, so it
  lingers where the depth peaks. An older runtime drops the unknown ease on read and flies the coded
  one (`check:doc-readers-unknown-fields`). `flightStyle` fixture (the curve's speeds, clamp,
  family fallback) and `check:flights` (round-trips both). Runtime release on merge.

- 2026-10-16 — **Flights: the head-turn fields show for every head, and a pots token turns too.**
  "Head follows the curve" and "Head rotation" were shown only for a sprite / rig / flipbook head no
  pots token replaced, so an author on the built-in glow or a pots meter saw "3D depth" alone and
  no way to turn anything. Both now show for every head, like "3D depth", with a hint under them
  when a set turn cannot show (`flightTurnNote`: the round glow, a `none` head). A carried pots
  token now takes the whole pose like an art head: `FlightLayer` turns the `Symbol` with its label
  switched off (`labelHidden`, now `inFlight`) and draws the value itself, upright over it
  at the perspective scale, so the number never turns or mirrors. The `/symbols` preview turns the
  token art the same way.

- 2026-10-15 — **Flights: the head can follow the curve, and fly with 3D depth.**
  `flights.<kind>.headAlign` (`off` / `follow` / `upright`), `headRotation` (degrees, −180…180) and
  `depth` (−1…1), resolved exact → `toMeter` family → off / 0 / 0. One pure rule, `engine-layout`
  `flightHeadPose(style, heading, t)`, gives the head's pose at each eased t: turned to the heading
  when it follows (an `upright` head is mirrored instead of turned upside down while it heads left),
  the art turned by `headRotation` first, and the perspective of a rise out of the screen and back
  (`1 / (1 − depth·½·sin πt)`: 2× at mid-flight for 1, ⅔ for −1, 1 at both ends), with a following
  head foreshortened along its travel by the rise's slope (camera as far away as the route is long,
  so the lean does not depend on the route's length). The game keeps the pose on each flight
  (`flights.svelte.ts`, updated in place) and `FlightLayer` draws the art head through it (outer
  container: heading + scale × stretch / flip; inner: the art's turn); the glow, the "+N" label and
  a carried pots token take only the perspective scale (a token's value text must not turn or
  mirror). The `/symbols` preview applies the same pose to its art head (a CSS transform), token,
  glow and label. Fields under Head in `/symbols` → Flights ("Head follows the curve" and "Head
  rotation" show for an art head no token replaces, or once authored; "3D depth" always). Schema, normalize, resolve, `check:flights`, `check:doc-readers-unknown-fields`
  (a newer `headAlign` value is dropped on read) and the `flightStyle` fixture (+ the pose).

- 2026-10-14 — **Flights: the trail can follow the arc and be rotated.** `flights.<kind>.trailAlign`
  (boolean) and `trailRotation` (degrees, −180…180), resolved exact → `toMeter` family → off / 0.
  The game tracks each flight's heading (`engine-layout` `headingOnCurve`, the curve's tangent at
  the eased t) and feeds `(aligned ? heading : 0) + rotation` to the trail emitter through a new
  `ownerRotation` getter on `ParticleEmitter` / `EffectLayer` / `EffectPlayer` (→ `emitter.rotate`,
  which turns each NEW particle's art, launch direction and spawn offset; the ones already out keep
  theirs). The `/symbols` preview's `FxStage` takes the same getter. Fields under Trail in
  `/symbols` → Flights; schema, normalize, resolve and fixtures (`flightStyle`, + heading). A
  `noRotation` (rotation-locked) FX layer still pins its art; the coded glow trail is round, so
  only authored trails show it.

- 2026-10-14 — **Flights: a Size for the built-in head, and a preview that shows the picked head.**
  `flights.<kind>.size` (0.05–5, resolved exact → `toMeter` family → 1 like the timing fields)
  multiplies everything `FlightLayer` draws at the head: the coded glow, a pots overlay's token, the
  "+N" label, and an authored head on top of its own `head.scale`. The `/symbols` Size (×) field
  shows for every head, Built-in included; an authored head's own field is now "Head size". The
  flight preview applies the size, draws the pots token (its `flyToMeter` art, falling back to
  `static`) as the head of a meter an overlay fills — as the game does, whatever head is picked —
  draws the "+2" of `toCounter`, and plays the arrival effect at B on landing (a second `FxStage`,
  re-armed each loop). Schema, normalize, resolve and fixtures (`flightStyle`).

- 2026-10-07 — **`/config` decides the rows, for every kind and setup.** The grid already hid a
  symbol `/config` badges unused, but only when the project had SAVED its config: a project still on
  its kind's template filtered nothing, so a never-saved scatter project listed `L4` (unused in its
  template) and missed `M` (in play), a ways one missed `H5`, and a project whose published defaults
  predate the in-play filter listed `W` and `H5`. The other contradiction was a pots overlay's
  tokens: `/config` badged them unused while this page listed them (they need art). Now both pages
  read one rule, `game-config`'s new `symbolUses` (`inPlay` / `token` / `unused`): `/config` lists
  the tokens apart as **Coins**, unbadged (the overlay decides whether a coin is used; nothing
  offers to put one on the reels, a validator error), and this page lists exactly the non-unused
  symbols, the coins grouped under a **Coins** heading after the rest (`coins` from
  `symbolsPageConfig`, one `gridRow` snippet for both groups), read from `resolveGameConfig` — the
  config `/config` opens with — instead of the authored-only loader. Everything the page takes from
  the config now comes from that one doc through `symbolsPageConfig`, so a never-saved scatter
  project also gets `Clear reel`, as its template's cascade says, and the big tiers no longer cost a
  second read (`resolveBigTiers` is gone; `bigTiersOf`). A never-saved project's live game still
  runs the compiled template until `/config` is saved, so for ways and scatter the rows show the
  template it will adopt, not the board it deals today. Stacked pictures list only shown symbols.
  Nothing is deleted from the doc. Gate: `check:symbols-follow-config` runs the page's own
  composition over `resolveGameConfig`'s precedence (`resolvedGameConfigFrom`) for every built-in
  kind and a custom one × never saved / unreadable / saved / a symbol off or on the reels /
  dictionary-only / each overlay and Hold and Win preset / an imported bonus × committed, wider and
  narrower published defaults (2,569 checks); red on either old behaviour, on a page that reads the
  saved doc only, on token rows out of pot order, on a badge in `/config`'s Coins section or a coin
  in its Symbols table, and on coins left out of this page's Coins group.

- 2026-10-05 — **Invisible Director can drive this tool.** Invisible Director's adapters (PLAN 2.6,
  `apps/launcher-api/src/lib/server/director/ops/`) now read and write this tool's doc
  (`symbols.get_map` / `symbols.set_state`: one symbol × state cell at a time, keeping its layers)
  through its own storage module, under `If-Match`, stamping `saved_by` (`tool: 'director'`, the
  agent, the run). A save without a stamp drops a carried one (`savedBy.ts`), so `saved_by` always
  names the last save. The page is unchanged.
- 2026-10-02 — **The page reads the Game Config add-on blocks** (Pots overlay Phase 5d). The kind's
  capabilities now take the config's add-ons (`$lib/addOns.ts`: `projectAddOns` for the
  `holdAndWin` / `potsOverlay` presence flags and the meter ids, `overlayTokenPots` for each overlay
  token → its pots, both read through `resolveMeters`). A project with a `potsOverlay` block, any
  kind: its token symbols join the grid even though no strip deals them, each with a
  `token → <pot id>` chip; the columns gain only Coin land / Coin idle / Fly to meter
  (`POTS_TOKEN_SYMBOL_STATES`, with token tooltips) unless a `holdAndWin` block is also present;
  Flights shows (on `caps.pots`) `toMeter` plus one `toMeter:<id>` row per meter — Hold and Win's
  first, then the overlay's — and hides the other flight kinds unless already authored. A
  `holdAndWin` block on any kind (e.g. Book-of with a Hold and Win bonus) gets the full coin
  columns, role chips, coin value label and flights. No block ⇒ unchanged. Gate:
  `check:symbols-kind-gating`. Guide: [Pots overlay projects](../tools/symbols-state-machine.md#pots-overlay-projects).

- 2026-10-02 — **Hold and Win: states `respinsAdd` / `coinUpgrade` (fallback Win) and Flights rows `toCounter` / `upgradeBeam`** (Phase 11a, #995). The bake keeps both flight keys; `check:flights` now asserts every `FLIGHT_KINDS` entry survives the bake. Detail: [status/hold-and-win](hold-and-win.md).

- 2026-10-02 — **Hold the spin button to keep spinning — a per-project switch, off by default**
  (`winCycle.spinButtonHold`, in the "Winning symbols after the spin" section beside **Wait for a
  spin press after a big win**). It gates the hold-to-spin added to the spin button in #975, which
  had shipped always on. Wired like `holdAfterBigWin` everywhere: the `.strict` schema plus sparse
  rebuild in `symbolsStorage`, the client getter/setter and the dirty signature (`check:win-cycle`
  covers it: 91 checks), the bake whitelist in `bake-editor-doc.mjs`, and a `gameProfile` chip. The
  runtime path forwards `winCycle` whole. The game reads it through `bakedWinCycleConfig()` and
  hands it to `utils-shared/spinHold` (`setSpinButtonHoldSource`), read at each press. Space-hold
  is unaffected.

- 2026-10-01 — **Flights: an Arc knob** (Hold and Win Phase 4 polish, item 9). `flights.<kind>.path.arc`
  (−1…1, a share of the straight distance; + bows up on screen, − down; absent/0 = straight, so every
  existing route is unchanged) shapes the PREFERRED route in `planFlight`; avoidance still detours
  around a win cell on the arc. One mapping (`flightPlanOptions`) feeds the game's `flyTo` and the
  `/symbols` preview. Field in `/symbols` → Flights beside "Max detour"; schema, normalize (clamped,
  0 dropped), resolve (toMeter family) and fixtures (`flightPath` / `flightStyle`).

Detail for every entry is in [symbols-history.md](symbols-history.md).

- 2026-10-01 — **A save keeps the top-level blocks this build does not know.** Before an
  `If-Match` save, `saveSymbolsDoc` reads the stored doc. If its ETag is the save's `baseEtag`, it
  copies every top-level key `symbolsDocSchema` does not declare onto the PUT
  (`storedUnknownBlocks`). An author saving from an older launcher after a rollback no longer
  deletes a block a newer one wrote. A create, a forced overwrite or a stale ETag copies nothing.
  Nested unknown keys are still dropped and are recoverable from backups. A backup restore keeps
  the restored bytes' unknown blocks instead (`{ unknownFrom: 'doc' }`). A known-only doc saves
  byte-identically. Gate: `check:save-keeps-unknown-blocks`. Rule: `docs/conventions/doc-readers.md`
  "Round-tripping".

- 2026-10-01 — **An unknown enum VALUE costs one entry, not the whole doc.** A newer launcher's
  cell `type`, layer `kind`, blend mode, tumble pattern, flight head kind or ease, cash format,
  `tintMode`, `placement`, non-rig `highlight`/`boardGlow` or `version: 2` failed the parse, so
  `loadSymbolsDocWithEtag` fell back to the empty doc and the export pruned `deploy/editor-symbols/`
  to match. Now a READ drops the optional field (its default applies) or the smallest entry that
  cannot stand without it (the cell, the layer, the stacked symbol, the block), with one server
  warning naming both. The SAVE (`PUT /api/editor/symbols`) still answers 400, as the typo guard. A
  backup restore and the published-defaults publish drop instead of refusing. Known-only docs read
  byte-identically. Proof is in section 15 of `check:doc-readers-unknown-fields`. The per-field
  table and the save trade-off are in `docs/conventions/doc-readers.md` §"Unknown enum values".
  What an older launcher drops is gone from R2 on its next save, so the backups have to hold it:
  `putDocWithBackup`'s 5-minute `'auto'` window now coalesces only over bytes the same process
  wrote. A doc another instance or build wrote is copied even inside the window
  (`check:doc-backups`). This applies to every doc with backups.

- 2026-10-01 — **An unknown field or symbol state no longer wipes the whole symbols doc.** Every
  nested block was `.strict()` and the state records are keyed by `z.enum(SYMBOL_STATES)`, so one
  field or state a newer launcher wrote failed the parse and `loadSymbolsDocWithEtag` fell back to
  the empty doc — the tool, the export/bake and the runtime bundle all lost every binding (and the
  next save overwrote the real one). `normalizeSymbolsDoc` and the published-defaults parse
  (`parseSymbolDefaults`) now strip unknown keys first (`stripUnknownKeys`, a server warning names
  each path); malformed KNOWN fields still 400. The six gates that asserted "an unknown key is
  refused" now assert "ignored, with a warning". This supersedes #961's silent fix (`coinLabel`/`flights`
  turned `.strip()`, unknown states deleted in `migrateLegacySymbolStates`): those blocks are
  `.strict()` again and the strip pass drops the same keys, now with the warning. Real R2 docs normalize unchanged. Rule:
  `docs/conventions/doc-readers.md`.

- 2026-10-01 — **Live proof + two fixes (Hold and Win Phase 7).** On `hw-3pots-sample` (authoring
  path, real clock) the authored coin label and every flight kind render as authored (numbers in
  [status/hold-and-win](hold-and-win.md)). #963: held coin labels drew BLACK on the respin board —
  pixi `BitmapText` defaults `fill` to white only in its constructor and `CoinLabel` re-assigns a
  fill-less style every render; it now passes `fill: 0xffffff`. The tint hint says a tint multiplies
  the font (gold turns cyan green); "Max bend" is now "Max detour" (it never arcs a route with
  nothing in the way). #961: `coinLabel` / `flights` strip unknown fields and the state-keyed maps
  drop an unknown state, so an older launcher loses one key, not the doc (`check:clear-reel` now
  pins "dropped, siblings kept").
- 2026-10-01 — **Hold and Win Phase 7a — states, roles, kind gating, defaults.** Eight H&W symbol
  states with inheritance that replays Phase 4's coded beats (an unauthored project is
  unchanged); `mysteryReveal` is terminal; the win frame draws on every `WIN_HIGHLIGHT_SYMBOL_STATES`
  state. The respin board requests `coinLand` on a stopping cell (it plays the reel's `spin` while
  rolling) and rests held cells on `coinIdle`; the presentation beats request `coinStick` (sticks,
  specialBecomesCoin, a mystery landing as what it became), `coinBoost` (payer, multiplier booster),
  `coinCollect` (the per-coin collect step beside its flight, Grand's column-letter coins, and both
  sides of a base-game instant collect), `jackpotReveal` (coin jackpot, full board, a jackpot coin's
  factor step under a boost), `mysteryReveal` (mystery opening) and `flyToMeter` (a base-board
  special flying to its pot). A streak's or a column's coins still leave on `clearReel`; the wheel
  plays no symbol state. Grid columns gated on
  `kindCapabilities().holdAndWin`; three new capability flags hide four sections for Hold and Win;
  role chips on row heads; `symbolDefaultsFor('holdAndWin')`. New gate `check:symbols-kind-gating`.
  The Scene Editor's two symbol-state pickers offer the eight Hold and Win states only to a
  `holdAndWin` project (`symbolStatesForKind`, pinned in the same gate).
- 2026-10-01 — **Coin value label** (Hold and Win Phase 7b): a new `coinLabel` doc global and a
  "Coin value label" section, shown for a coin-symbol kind. It styles the label a coin prints
  (font / size / tint, per jackpot tier too), its cash format (money or × bet, fewest decimals,
  trimmed zeros), each tier's text (the ` ×N` suffix kept), its placement, and two pops (as the
  coin sticks; as a count lands) plus the count-up length. One home for the shape, defaults and
  prune (`engine-layout/coinLabel.ts`), shared by the page, `normalizeSymbolsDoc` and the game, so a
  draft signs exactly like the saved doc. Full chain: export → endpoint → bake
  (`scripts/lib/bakeCoinLabel.mjs`, run by the fixture) → `bakedCoinLabel()` → `coinLabelFor` /
  `components/CoinLabel.svelte` / `RespinHeldSymbol` pops. Fonts need no new wiring: the font
  export ships the whole catalog. Absent ⇒ the coded label byte-for-byte (`coinLabelText` with no
  format, the same `bookEventAmountToCurrencyString`). Pinned by `check:coin-label` (39) and the
  engine-game `coinLabel` fixture. ⏳ owner visual-verify on a Hold and Win board.
- 2026-10-01 — **Flights** (Hold and Win Phase 7c): the `flights` doc global and its section. The
  block is strict in shape and forgiving in value — junk keys and invalid values are dropped and
  numbers clamped by `engine-layout`'s `normalizeFlights`, which the page's `setFlightStyle`, the
  server's `normalizeSymbolsDoc` and `docSignature` all run, so the page never signs a doc the save
  changes. Ship chain: sprite / rig heads through `collectSymbolRefs` (`bakedFlightAssets()`),
  flipbook heads through the clip walk, trail / arrival effects added to BOTH reachable-effects
  sets (`flightEffectIds` / `bakedFlightEffectIds`), the block through the exporter, the export
  endpoint, the bake (`scripts/lib/bakeFlights.mjs`) and `bakedFlights()`. The game's `flyTo`
  resolves each flight's style (speed, min / max, stagger, ease, padding, bend, over-route,
  avoidance) and `FlightLayer` draws an art head through `SymbolLayer`, an authored trail through
  `FlightView`'s `<EffectPlayer ownerPos>` and the arrival once at the target; an absent block
  resolves to exactly the coded flight (pinned by `engine-game/fixtures/flightStyle.fixture.ts`).
  `flightPath.ts` moved from `engine-game` to `engine-layout` so the tool and the game plan with
  one copy (engine-game re-exports it). `FxStage` gained `ownerPos` / `emitting` /
  `showReference`; `SymbolFxPreview`'s doc + art reads moved to `fxPreview.client.ts`.

- 2026-09-30 — **Leaving with unsaved edits asks first**: the page tracked `dirty` but registered no leave guard, so a tool-bar switch, Back, a reload or a tab close discarded edits silently. It now calls the shared `guardUnsavedWork` (app confirm in-app, browser prompt on unload). A History… restore marks the doc settled before its reload, so the author is not asked a second time over a restore already applied. (No history entry — see the launcher status of the same date.)
- 2026-09-29 — **Docs caught up**: the guide covers the Save conflict prompt and no longer points at the removed reel symbol-size control. Status detail split into [symbols-history.md](symbols-history.md).
- 2026-09-29 — **Version history** — each save backs up the `symbols.json` it replaces
  (`symbols/backups/`, newest 20); **History…** restores through the normal save path (#847).
- 2026-09-28 — A bound rig that resolves to nothing is reported, not shipped silently
  (`spinesMissing`); a manual Save asks before overwriting a newer save again (#821 — the click
  event had been arriving as `force`; guarded by `check:event-bound-flags`); `/api/editor/symbols`
  refuses an inaccessible project.
- 2026-09-22 — **Symbols ship GPU-compressed**: `bakedSymbolAssets()` never selected the KTX2 twins
  the exporter built; symbol sheets now go through `PageStore` (including from the bake endpoint,
  which had passed no store), and `runtimeBundle`'s `prune:pages` is the only `_pages/` pruner.
- 2026-09-18 — The FX preview was offset at 150% browser zoom — `resolution` from
  `devicePixelRatio` without `autoDensity`; fixed in the overlay shared with the Rigger.
- 2026-09-17 — **Cell layers** (blend, behind, draw order), with the blend on the renderable rather
  than the wrapper, and **Dim with symbol** — the dim tint moved from `SymbolWrap` onto each drawn
  piece, because a Pixi tint can only darken further down the tree.
- 2026-09-16 — A win screen can **park** on the player (`waitForPress` on the Flow `winUpdate`
  node), released by mouse as well as Space; the big-win run-up moved to `dispatchBookEvent` and
  hands its number to the overlay (`check:big-win-cue`); the arrival release moved into the
  Transition section.
- 2026-09-15 — Win amount **count-up / fade-in / big-win cue**; **arrival release**; **longest win
  beat**; terminal states (`explosion`, `clearReel`) are one-shot by default (a looping pop had
  spent the whole beat cap every paying spin). Guards read source through
  `scripts/lib/read-lf.mjs` so they hold on CRLF checkouts.
- 2026-09-10 → 09-11 — **Winning symbols explode** and are gone, once per paying spin at the seam
  that replaces the board (a per-book pop missed most spins; a per-win pop broke shared paylines);
  a beat settles only the state it set (a slam had frozen the pop for 4 s); `tumbleExplosion`
  renamed **Clear reel**, legacy keys folded before the Zod parse (an unlisted key would have read
  the whole doc as empty); `symbolSounds` reaches both bundle paths.
- 2026-09-08 → 09-09 — **Explosion pattern** (waves, board-ranked for the per-column clear, spread
  capped at 2 s, unknown names degrade to one frame); spent seats are undrawn; the transition rides
  its own seat's pop; `holdAfterBigWin` was unsaveable (missing from `docSignature`) — now
  `check:win-cycle`.
- 2026-09-07 — The Highlight draws on sprite and flipbook symbols too (`SymbolWinFrame.svelte`).
- 2026-09-03 — **Explosion → intro Transition**; rig cells no longer blank on a cold load (one
  runtime).
- 2026-09-02 / 09-01 — Rigs fit their authored box; bound FX / clips no longer drawn mirrored.
- 2026-08-28 — A flipbook cell can walk its clip differently per state.
- 2026-08-27 — Every state has an authorable Loop; the stage is sized from the canvas's own box
  (FX had drifted by a scrollbar); `Intro` column; the parity gate derives its expectations.
- 2026-08-25 — Symbol sounds; stacked `winArt` (and `edgeCutoffs` now survive the bake).
- 2026-08-24 — Line and amount text split, amount can sit mid-board; all win lines at once; engine
  symbol rigs' canvases retightened (the lows had shipped ~38% undersized).
- 2026-08-21 — `_shared/spines/` carries the engine's 29 rig bundles (one per skeleton);
  `loadSkeletonIndexWithShared()` on both the read and export paths; the no-animation banner speaks
  only for 0 or 2+ animations; `Tumble explosion` split from `Explosion`.
- 2026-08-10 — Stacked pictures: over-height runs tile, rig tall art anchored at 0.
- 2026-07-28 → 07-16 — Scatter gets the highlight; book-symbol VFX; full payline / replay text;
  `winCycle` was never saved (the PUT body is now a spread) and was missing from the bake;
  display names; flipbook binding kind; coded defaults preview; board glow swappable.
- Before 2026-07-16 — resting win replay, shared win-line renderer, rig FX preview with the full bone
  transform, all-atlas frame scan ([history](../history.md)).
