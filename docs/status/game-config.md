# Invisible Game Config — status

> Design: [docs/design/invisible-game-config.md](../design/invisible-game-config.md) · Guide: [docs/tools/game-config.md](../tools/game-config.md) · Agent: `.claude/agents/invisible-game-config.md`

**One-line state:** shipped — an authored `/config` doc drives symbols, paytable (scatter pays
included), paylines, bet modes, grid (stepped too), win model, cascade, free spins (on/off,
trigger, awards), reel behaviour and win tiers in the game, the mock RGS and the Scene Editor
preview. The original five phases were owner-verified live on 2026-08-04; later panels
(paste-capture import, drift banner, History…) are build/fixture-verified with the browser
click-through listed under open items.

## Current state

**The currency symbol's position is a game setting (2026-12-28).** `currencyPosition`
(`game-config/src/currency.ts`): `right` is the default and is never stored, `left` and `hidden` are.
`apps/lines` publishes it to `stateMoney` at boot (`publishCurrencyPosition`), and `formatMoney`
(`utils-shared/money.ts`) places the symbol for every amount. Before this the language decided the
side (`$1.00` in English, `1,00 €` in German), so every game with no choice stored now prints it on
the right in every language. An operator's `currencyFormat` still wins. The other `apps/*` slots and
Pack Lab always print it on the right. Tool previews (Win Text, Scene Editor samples) are fixed
sample text on the right and do not follow the setting. Gate: `packages/utils-shared/money.fixture.mts`.

**The info paytable is ordered by pay (2026-12-28).** `sortByPay` (`serverPaytable.ts`) orders the
game's PAYTABLE page (coded and authored) from the highest pay to the lowest at one total bet,
scatter row included; rows that pay the same keep the old `W, H1…L5`, then dictionary, order.

**The pack family (2026-12-23, pack-template PK1 and PK2).** `family: 'pack'` and its `pack` block
(`packGame.ts`: the shelf, the rarity ladder, art slots, colours, words, demo odds; reader,
validator, `resolvePack`, `packDraft`). A pack doc needs no symbol board, is always decided by the
game server (a stored `rules` outcome is dropped) and shows one `/config` section, **Pack game**
(`packDoc.ts` setters: title, currency, locale, the shelf and ladder tables). Gates:
`packages/game-config/pack.fixture.ts`, `check:game-config-family` §3. The shared runtime does not carry
the block's code: `config-vite`'s `ownRuntimeSeams()` resolves `packGame` to
`game-config/src/off/packGame.ts` in every `apps/lines` build (a slot game grew 5.7 KB gz without
it, 0.15 KB with it; `families.fixture.mjs`). Not yet: the art slots,
colours, words and demo odds in the form (Raw JSON), and publishing, which
is refused as unplayable until the `pack` runtime exists (PK5). Plan:
[pack-template](../design/pack-template.md).

**Phase 1 — schema + storage (done).**

- `packages/game-config` — dependency-free, Node-resolvable (mirrors `engine-flipbook`):
  - `types.ts` — `GameConfigDoc`, byte-compatible with the math export (`special_properties`,
    `max_win`, single-entry paytable rows kept verbatim so paste-in works).
  - `normalize.ts` — `normalizeGameConfigDoc`, idempotent. Returns **`undefined`**, never an empty
    config, when the input can't describe a game: "no doc" must mean _fall through to the template_,
    not _blank board_. Accepts the friendly shorthands (`numRows: 3`, bare-string strip cells,
    multi-key paytable objects) so a hand-written config isn't rejected for being tidier.
  - `inPlay.ts` — **the gate**: `symbolsInPlay` / `symbolsInPlayForGameType` / `isSymbolInPlay` /
    `symbolFrequencies`, all reading the STRIPS, not the dictionary. One implementation, so the
    `W`-never-lands class of bug has a single place to be right.
  - `symbolUse.ts` — `symbolUses` / `symbolsUsed`, on top of the gate: each symbol is `inPlay`
    (dealt), `token` (a pots overlay drops it over a cell) or `unused`. `/config` badges its
    Symbols table with it and lists the tokens apart, unbadged, as **Coins**; Invisible Symbols
    lists exactly the non-unused symbols, the coins as a group of their own
    (`check:symbols-follow-config`). It never widens the gate: a token is still not dealt.
  - `validate.ts` — `validateGameConfigDoc` / `gameConfigErrors`, severity-tagged and field-pathed.
    Errors block a ship (payline off the grid, strip dealing an undrawable symbol, wrong reel
    count); warnings describe a config that renders but lies (`W` pays but is never dealt).
- `apps/launcher-api/src/lib/server/gameConfigStorage.ts` — load/save with the standard ETag
  compare-and-swap, `InvalidGameConfigError` (carries the issue list → a useful 400),
  `ConflictError` → 409. Key `gameConfigDocKey()` → `<client>/<project>/config/config.json`
  (new `SUB.config`).
- `tools/game-config-spike` — 40 offline checks, run against the **real** `apps/lines` config so
  the fixture breaks the day the template stops satisfying the contract:
  `pnpm --filter game-config-spike run doc`. All passing. It asserts the `W` case directly:
  `W` is in the dictionary, absent from the in-play set, and warned about.

**Phase 2 — seed from the template (done).**

- `apps/launcher-api/scripts/generate-game-config-defaults.ts` — derives
  `$lib/data/gameConfig/<gameType>.json` from that game type's own `src/game/config.ts`, so the
  committed default and the compiled template cannot drift. Refuses to write a default that has
  blocking errors. `pnpm --filter launcher-api gen:game-config-defaults` /
  `check:game-config-defaults` (the `--check` gate writes nothing and exits 1 on drift — verified
  by mutating the JSON).
- `$lib/data/gameConfig/lines.json` — generated, the only committed default today (`bookOf` has no
  config module in this repo; a shipped game generates its own with `--game-type` + `--config`).
  Unknown game types fall back to `lines`, the same fallback `symbolDefaultsFor` uses.
- `gameConfigDefaults.ts` — `gameConfigDefaultFor()`, `gameConfigPresetsFor()` (a kind with several
  starting configs — `holdAndWin` — see the Hold and Win section), and `resolveGameConfig()`, the ONE entry point that owns the precedence
  `authored R2 doc → committed template default → compiled config`. It returns provenance
  (`source: 'authored' | 'template'`) plus the ETag, so the tool can say "inherited from the lines
  template" and still send the right compare-and-swap precondition on first save.
- The spike re-derives the committed JSON and compares bytes, so drift fails a fixture run even if
  nobody runs `--check` — a generator nobody runs is a generator that lies. 44 checks, all passing.

**Phase 3 — the runtime carries it (done).** The risky one; it landed with the compile-time
guarantee traded for a runtime one, as planned.

- `config` joins the bundle on BOTH paths — `assembleRuntimeBundle` (live) and
  `bake-editor-doc.mjs` via the new token-gated `GET /api/game-config/doc` (baked). Omitted when
  un-authored, so an un-authored project's bundle is byte-identical and the game runs its compiled
  `config.ts`. Neither path seeds the template default: the default is what the TOOL opens with, so
  an author adopts it knowingly rather than having it ship the day a template changes.
- `bakedGameConfig()` in `editor-scenes.ts` beside `bakedSymbolMap()`; `game/gameConfig.ts` owns the
  `runtime → baked → compiled` resolution behind a memoised `getActiveGameConfig()`, with
  `resetGameConfigCache()` wired into `Game.svelte` next to `resetSymbolMapCache()` — without that
  reset an online game freezes to the template, which is the exact bug this tool exists to kill.
- **`SymbolName` widened from `keyof typeof config.symbols` to `string`.** The compile-time union
  described the _sample_ game, so it would have rejected a correct symbol id from an authored
  config. `BetMode`/`GameType` deliberately did NOT widen — they are shared vocabulary with the RGS,
  so they can't be freely invented per project.
- The lost guarantee is replaced by `warnOnGameConfigIssues()` at boot: every validator issue, plus
  an ERROR naming any symbol the strips deal that has no art (it would render as nothing mid-spin —
  the most expensive failure to diagnose).
- Consumers now read the active config instead of importing `config.ts`: `paytable.ts` (`NUM_LINES`
  → `numLines()`, `PAYTABLE` → `paytable()`), `constants.ts` (`PADDING_REELS` → `paddingReels()`,
  4 call sites), `infoManifest.ts` (config-derived fields are accessors now). They HAD to stop being
  module-scope constants: those evaluate before the async runtime bundle resolves.
- The paytable's display order became a PREFERENCE, not a filter — the old
  `LINE_ORDER.filter(...)` would have rendered an empty paytable for any project whose symbols
  aren't named `H1..L5`.
- **Verified in the running game** (`pnpm --filter lines dev`, modules imported live in the page):
  with no authored config it resolves the template (20 lines, 5×217-cell strips, paytable without
  the wild); with `bakedGameConfig()` temporarily stubbed to an authored 3-reel `ACE/KING/SCAT`
  config, the identity, line count (2), paytable rows, strips and the whole info manifest all
  followed, and the boot check correctly errored that the three symbols have no art. Stub reverted;
  re-verified back to template values.

**Deviation from the design doc, deliberate:** Phase 1 called for a Zod `GameConfigDoc` in the
launcher. It has none. A Zod mirror would be a second, hand-copied answer to "what is a valid
config" inside an app whose `build` is not a type-check — the `COMPONENT_PARAM_KINDS` failure mode
(see `apps/launcher-api/CLAUDE.md`). The canonicalizer + validator are that one answer and produce
better 400s. Reversible if a use case demands Zod.

## The grid-dimensions enhancement (numReels/numRows resize the board)

Authoring the grid now resizes the board everywhere, not just in the `/config` Grid panel. Three
commits, three surfaces:

- **Game** (`game-config-grid` Phase 1) — `boardDimensions()`/`boardSizes()`/`initialBoard()` in
  `gameConfig.ts` replace the hardcoded `BOARD_DIMENSIONS`/`INITIAL_BOARD`; `stateGame`'s board is a
  `buildBoard()` factory rebuilt by `Game.svelte`'s `rebuildBoard()` after the runtime bundle lands
  (the online async-freeze pattern). ~9 consumers read the accessors. **Verified in-browser**: a
  stubbed 6×4 config rebuilt the board to 6 reels × (4+2) cells; reverting → 5×3 (parity).
- **Mock RGS** (Phase 2) — `createMockRgs({ reels, rows, paylines })`; the test-server injects the
  config's grid from `lines.json`. The Play4Fun facade's one 5×3 assumption (a warning) is dropped;
  `clampBoardToGrid`/`padReel` already generalized. **Verified** with a node harness: a 6×4 reveal is
  6×4, defaults stay 5×3.
- **Scene Editor** (Phase 3) — `drawReelGrid` draws the config's grid count (node still owns layout);
  `reelGridWarnings` compares the node to the config, not the template. Build-verified; the rendered
  preview is owner-verify-owed (launcher-only).

**Only the board's reel/row count comes from the config.** The scene-geometry anchors and the HUD
layout stay authored in the Scene Editor per game.

## Stepped grids — SHIPPED (2026-08-24, #445 `553848a4`, runtime-released)

`numRows` finally means what it says.

> Design: [docs/design/stepped-grid.md](../design/stepped-grid.md)

`numRows` has been a per-reel array since Phase 1 and its doc comment always claimed "so a stepped
grid is expressible", but only the MATH read it that way (`activeWaysCount`, the per-reel payline
bounds check, `boardText`). Every renderer and dealer collapsed it to `Math.max(...)`. A non-uniform
config therefore SAVED, VALIDATED and SHIPPED while the board drew a rectangle against it — the
paytable pricing 720 ways over a 5×5 board, the RGS dealing five rows into a three-row column. It
was reachable by typing a number into the Grid panel. This closes that.

- **`packages/game-config/src/grid.ts`** — `resolveGrid`, the ONE resolver both halves read:
  `rowsForReel` (how tall) + `rowOffsetForReel` (where it sits, in rows, FRACTIONAL so a 4-row column
  centred in a 5-row box lands on the half-cell stagger that makes 3/4/5/4/3 a diamond).
  `stepped` is the parity gate — false for every board that exists, and every consumer early-returns
  its EXISTING path on it, not an equivalent one.
- **`gridAlign`** (`center` | `top` | `bottom`) is a new optional top-level field, stored only when
  it departs from `center` AND the grid is actually stepped, so a math-export paste-in round-trips
  byte-for-byte. Authored in the Grid panel, which shows the control only for a stepped grid.
- **Game** — `boardDimensions()` still reports the BOUNDING BOX (scene anchors are pinned to it) but
  stops claiming every column fills it. Each column gets its own clip window (`ReelColumn`) and its
  own cull bound; the offset rides into the reel as part of its `symbolLead` AND into the resting
  seat via `rowSeatIndex`, because `ReelSymbol` picks between those two y sources every frame.
- **Dealer chain** — `/config` doc → `mockContract` → manifest → test-server → mock, each hop sending
  `rowsPerReel` only when the columns differ. The mock declares what it dealt
  (`config.window.rowsPerReel`) and the facade clamps PER COLUMN against that declaration.
  The authored **bet modes** ride the same chain (`grid.betModes`, only when the project authors an
  ante or a buy) and make the lines-family mock a `betOptions` table game, so a card is charged its
  authored price. See `engine.md`, 2026-09-29.
  `ROWS=3,4,5,4,3` deals a diamond from the CLI.
- **Editor** — `reelGridGeometry` seats each column at its own height/offset from the SAME
  `resolveGrid` output, so the preview cannot show a board the game will not draw.

**Verified.** `verify-stepped-grid.mjs` (229 assertions, new) + a stepped section in
`verify-symbol-seat.mjs` (now 274,644). The two that matter are parity: the same seed dealt with
`rows: 3` and `rows: [3,3,3,3,3]` gives byte-identical responses (the RNG stream is untouched), and
a uniform seat is still literally `getSymbolX`/`getSymbolY` asserted with `Object.is`. Live in
`apps/lines` + mock, read off the Pixi scene graph: a 3/4/5/4/3 config draws five masked column
containers holding 3/4/5/4/3 symbols at offsets 1/0.5/0/0.5/1; reverting to 5×3 returns ONE mask
with all 15 symbol containers as direct children.

**Cascade + stepped WORKS** (2026-08-24). It was first flagged as a gap on the reasoning that the
tumble overlay seats falling replacements against the board's row count — that was wrong. Every seat
in the cascade already goes through `getSymbolSeat(reelIndex, …)`, a drain drops by the COLUMN's own
length, `combineTumbleReel` is length-agnostic, and the mock refills exactly what it removed per
reel. What WAS board-wide was the same pair the reel board fixed: the CLIP (the resting cascade layer
is clipped by the board-wide `BoardMask`, so a short column's replacements — stacked deliberately
ABOVE its window — sit inside the bounding box and would be drawn hanging above it, and its drained
symbols would park below it instead of leaving) and the CULL (`TumbleSymbol` passed `SymbolWrap` no
`reelIndex`). `TumbleBoardBase` now wraps its columns in the same `ReelColumn`; grouping by COLUMN is
safe where grouping by row is not, since a symbol never changes column mid-cascade, so the object
keying that keeps a falling symbol's Tween alive is untouched. `cascadeBoard.fixture.ts` runs a ramp
and a diamond beside its rectangle — 937 assertions over 291 tumble steps.

**Perspective + stepped COMPOSES** (2026-08-24), and the fix was to change how a stepped board is
CLIPPED rather than to reconcile two paint orders. The first design gave each column its own
container + mask, which forces a COLUMN-major scene graph; perspective paints ROW-major so a
front-row character covers the row behind it, and that made them mutually exclusive. The clip is now
ONE compound mask whose geometry is the union of the per-column windows (`boardMaskColumns`), so
there is no grouping at all — the child list stays flat, both `BoardBase` branches are untouched, and
either mode (or both) can be authored. `ReelColumn` is deleted; `BoardBase` and `TumbleBoardBase` are
byte-identical to `main` again. The columns TILE rather than overlap, because an overlapping polygon
would let a tall neighbour cover the notch beside a short column. Under perspective each column is
sampled at every one of its ROW BOUNDARIES rather than drawn as a four-corner trapezoid — a trapezoid
interpolates linearly in y while the contraction is linear in the ROW, and the two disagree enough
mid-column that a cell can land inside its neighbour's polygon. The fixture caught that; it was not
foreseen.

**WAYS on a stepped board — a real bug found and fixed (2026-08-24).** The gap note said the ways
reach was "correct by construction" because `createWaysReach` takes each column's height off the
board it is handed. It does — but the board it was HANDED was wrong.
`buildAnticipationArming` sliced the padded reveal to the BOUNDING BOX (`reel.slice(1, 1 + y)`,
`y = max(numRows)`), so a 3-row column — which arrives as 5 padded cells — kept its bottom PADDING
row: four cells in a three-cell column. Undetectable downstream, because a ways pay is a product over
the per-reel counts divided by the ways count and BOTH move, so the round just pays the wrong
multiple (3x4x5x4x3 = 720 ways vs 3125 if every column is counted as five); for `lines` an off-screen
symbol can complete a run. Now sliced by `grid.rowsForReel(reelIndex)` — identical on a uniform
board. `anticipationWaysReach.fixture.ts` gained a ragged-board section that converges on the real
win AND asserts that padding the short columns out to the box gives a different answer, so the slice
cannot regress silently; `verify-stepped-grid.mjs` asserts the slice itself. The rest of the family
was already safe: `bookEventHandlerMap` and `flowEffects` walk the visible rows behind a
`row < symbols.length - 1` guard, which bounds them by the column's own strip.

**Open / not wired:**

- A stepped board has not been driven through a full ROUND in a browser: the pane would not
  composite, which also throttles the animation clock, so a round never settles and a second spin
  never arms. A single spin DOES fire (spacebar). The RESTING board is verified live and
  quantitatively — `renderer.extract` reads the painted pixels back, and a 3/4/5/4/3 config paints
  column spans of 2.98 / 3.95 / 5.00 / 3.94 / 2.92 rows starting at 1.03 / 0.54 / 0 / 0.63 / 1.10,
  which is the diamond including its half-row stagger (the sub-row deviations are the symbol art's
  own margins). Reverting to 5x3 puts the mask back on the `Rectangle` path (`fill`+`stroke`, not the
  compound `fill`) with 15 symbols at y 60/180/300. The reveal + cascade paths are covered offline.

## Phase 6 — bet modes authorable + localizable (the buy-features/bonus surface)

The buy-bonus / ante menu the player sees was hardcoded: `ModalBuyBonus` → `BonusCards` read
`stateMeta.betModeMeta`, and that was only ever `DEFAULT_BET_MODE_META` in `state-shared/constants.ts`
(placeholder `SAMURAI SPIN` copy, `test-fart-cdn` URLs). **Nothing per-project ever reassigned it** —
the bet-mode face of the "one hardcoded blob for everyone" bug. Design: `invisible-game-config.md`
Phase 6. **All four sub-phases (6a schema · 6b runtime · 6c tool panel · 6d localization) are done**;
6a/6b engine-verified live, 6c/6d build-verified (launcher render owner-verify-owed, as with the rest
of the tool).

**6a — schema + resolver (done, offline-verified).**

- `packages/game-config`: new OPTIONAL top-level `betModePresentation?: Record<mode, { kind?, order?,
text? }>` on `GameConfigDoc` — an Invisible-Engine extension a math-export paste-in omits, mirroring
  `paylineColors` (kept OFF `betModes` so those entries round-trip a math export byte-for-byte).
  `kind` = `base | ante | buy`; `text` = title/description/button/dialog/betAmountLabel SOURCE strings.
- `normalizeBetModePresentation` — sparse, drops an entry for a mode not in `betModes` (like a colour
  for a deleted line); the whole map omitted when un-authored ⇒ byte-identical to a math export.
- `betModes.ts` — `resolveBetModes(doc)`: the ONE place folding math + presentation into the ordered
  `ResolvedBetMode[]` the menu needs, owning the `buyBonus→kind` derivation (`ante` is explicit-only —
  the two booleans can't express a persistent toggle) and the default copy (id as title, verb per
  kind). The 6d Localization collector (`harvestBetModes`) reads `resolveBetModes` directly so each
  string keeps a per-field label.
- `validate.ts` — warns on a `buy` card over non-buyBonus math, and an `ante` with no title.
- `game-config-spike` — 14 new checks (resolve/order/derivation/warnings/collection/idempotence), all
  pass. (The lone spike failure is the **pre-existing CRLF `lines.json` drift**, unrelated — the file
  is git-clean and differs only in line endings.)

**6b — runtime assembly (done, verified in the running game).**

- `apps/lines/src/game/betModeMeta.ts` — `buildBetModeMeta()`/`syncBetModeMeta()` map
  `resolveBetModes(getActiveGameConfig())` into state-shared's `BetModeMeta` and push it into
  `stateMeta.betModeMeta`. The ONE bridge from the leaf `game-config` shape into Svelte state.
  - **Keys UPPERCASED** (`base`→`BASE`) so the wire value sent to the RGS (`mode:
activeBetModeKey`) and the `activeBetModeKey='BASE'` resets stay byte-identical to the placeholder;
    consistent with the case-insensitive lookups that already exist (`stateBet.activeBetMode`).
  - **Text stays SOURCE strings**; the bonus components translate at render (the "key IS source text"
    i18n model), so a language set after boot still localizes — no boot-order coupling.
  - Assets (icon/dialog art) left empty on purpose — an asset class for the live-asset pipeline, a
    later phase; nothing renders bet-mode `assets.*` as sprites today, so empty is inert.
- `Game.svelte` calls `syncBetModeMeta()` at boot after the runtime-bundle branch (beside
  `resetGameConfigCache`), so an online project's authored modes/cost/copy take effect.
- **`DEFAULT_BET_MODE_META` kept, not deleted** — the other dev apps (cluster/scatter/…) still seed
  from it and aren't wired yet. `apps/lines` OVERRIDES `betModeMeta` from its config at boot; deleting
  the shared placeholder is a later cleanup once every app seeds from config.
- Render-time `translate()` added to `BonusCards` (title/description/button), `ModalBuyBonusConfirm`
  (title/dialog), and the HUD `betAmountLabel` sites (`LabelBet`/`HudCaption`/`HudReadout`). Untranslated
  strings return themselves, so other apps' placeholder copy is visually unchanged.
- **Verified live** (`apps/lines` dev + mock, buy menu opened): `betModeMeta` resolved to `BASE`
  (default/PLAY/1×) + `BONUS` (buy/BUY/100×) from the lines config; the rendered card showed
  **BONUS · $100.00 · BUY** (= $1 base × 100). Placeholder cards gone. Build passes; no new console
  errors (the two pre-existing empty-sprite-key warnings are unrelated — no code reads bet-mode assets).

**6c — the tool panel (done, build-verified).** The `/config` Bet modes panel is now a per-mode card
(was a flat math table): the math fields (cost/rtp/max_win/feature/buyBonus) plus **Kind** (a
base/ante/buy select, "auto → <derived>" when unset), **Order**, and the **copy** fields
(title/button/bet-label + description/dialog textareas). A read-only **menu preview** shows the
resolved, ordered menu (title · cost× · kind), so the author sees the effect of `resolveBetModes`.
Presentation is written SPARSELY (setters prune an emptied entry / map, mirroring the payline-colour
helpers) so an un-presented config stays byte-identical to a paste-in; `removeBetMode` drops the
presentation with the mode. Inline `betModePresentation` validator issues render under the panel.

**6d — Localization auto-collect (done, build-verified).** `/localization` grows a **Bet modes**
section, exactly like its Win Text section:

- `harvestBetModes(config)` in `localizationHarvest.ts` collects the RESOLVED bet-mode source strings
  (`resolveBetModes` — same strings the runtime renders, so a translation authored here lands in-game),
  deduped, under synthetic section id `__betModes`, `origin: 'gameConfig'`.
- New `'gameConfig'` origin added to `LocalizationEntry.origin` + `normalizeEntry` + `HarvestSection`.
  It's an AUTO origin, so the page (which gates read-only + "no longer in scenes" by `=== 'manual'`)
  needed **no changes**, and the save action's `=== 'manual'` prune already drops untranslated rows.
- The loader harvests from the **authored** config only (`loadGameConfigDoc`, no template fallback) —
  parity with the scene/win-text collectors: a project that hasn't authored a config shows no bet-mode
  rows until it does.

## Win-tier presentation moved to the `win` component (structure/presentation split)

The `/config` **Big win tiers** panel now authors tier **STRUCTURE ONLY** — count / name /
threshold / type / escalation. The per-tier PRESENTATION free-text fields (rig key,
intro/idle/outro, duration, SFX, BGM) were removed from the panel; the `win` **component**
(Scene Editor) owns them, per tier keyed by ALIAS, generated from the active config's big tiers.
The schema fields (`animation`/`spineKey`/`durationMs`/`sound` on `WinLevelTier`) are KEPT as the
coded fallback (un-authored component ⇒ byte-identical), just no longer edited in `/config`.

- **engine-layout** (`builtinComponents.ts`) — `WIN_DEF` is now generated by `winComponentDef(tiers)`
  from `winTierPresentationParams(tiers)`; `DEFAULT_WIN_TIERS` (the coded `winLevelMap` big rows) is
  the un-authored default. Per big tier `<alias>`: `<alias>Rig` (rig picker, no default so it
  falls back to config `spineKey` at runtime), `<alias>Intro`/`Idle`/`Outro` (`spineAnimation`
  dropdowns of the tier's rig), `<alias>Duration`, `<alias>Sfx`, `<alias>Bgm`. Base/shared params
  (`winSpine`/`slotName`/`showCoins` + the shared "Animations (all tiers)" set) unchanged.
- **launcher `/editor`** — `+page.server.ts` resolves the config's big tiers (`resolveWinLevels` →
  `type==='big'`) into `winTiers`; the client (`+page.svelte` `withConfigWinTiers`) rebuilds the
  `win` def's per-tier groups from them so the component mirrors the config. `EditorProperties`
  `effectiveRigBundle` now falls back to the def's first `spine`-kind param (`winSpine`), so a
  per-tier animation dropdown lists the base bundle's animations when the tier rig is unset.
- **runtime (`apps/lines`)** — animation + rig resolve IN the win tree (`WinVisual`: per-tier
  `<alias>*` ?? shared ?? config/coded convention, alias-keyed, replacing the old `TIER_PREFIX`);
  the single-tier `spineKey` gap is CLOSED (`activeRig = <alias>Rig ?? winLevelData.spineKey ??
winSpine`). Duration + sound are consumed OUT of the tree (`WinGate` duration, `winLevelSoundsPlay`)
  so they bridge via a global: `bakedWinPresentationParams()` (walks the baked/runtime doc for the
  `win` instance) → `publishWinPresentation()` at boot → `gameConfig.ts` `withWinPresentation` overlays
  per-tier `<alias>Duration`/`Sfx`/`Bgm` onto `activeWinLevelData`/`ByAlias`/`Chain`. Empty overlay
  (no win instance / dev) ⇒ byte-identical.
- **Verified:** `game-config typecheck` + `game-config-spike` (all pass), `engine-layout build`,
  `lines build` + `svelte-check apps/lines` (0 errors), `launcher-api build`. Launcher render +
  live spin are owner-verify-owed (launcher-only). Reaching online games needs a Runtime release +
  republish (the reading code ships in `_runtime/lines`).
- **SFX / BGM dropdowns (landed).** The per-tier `<alias>Sfx` / `<alias>Bgm` params are dropdowns of
  the game's real sounds, not free text: `winTierPresentationParams(tiers, soundOptions?)` accepts an
  editor-only `{ bgm, sfx }` option list (`WinSoundOptions`); the `/editor` client (`withConfigWinTiers`)
  supplies it from the ONE generated sound enum (`engine-flow-v2` `MUSIC_NAMES` / `SOUND_EFFECT_NAMES`,
  now re-exported from the package index) — BGM = `bgm_*` beds, SFX = the non-bgm cues. Rendered via the
  existing `p.options` dropdown branch (empty "(inherit default)" option). Options are an editor-only
  hint (the runtime `WIN_DEF` passes no `soundOptions` ⇒ still `kind:'string'`), so the shipped def +
  saved doc are unchanged; empty ⇒ config/coded sound (byte-identical). CAVEAT: the enum is the shipped
  `apps/lines` sound set — a game with its own `sounds.json` isn't reflected yet (noted).
- **Canvas preview (landed).** Focusing a rig / spineAnimation param on the selected instance drives
  the Scene Editor's live WebGL rig preview to that bundle + animation (WYSIWYG): a `spine` param
  previews its bundle's first/idle animation, a `spineAnimation` param previews its sibling bundle
  playing THAT animation. Generic (any rig+spineAnimation component — win / free-spin visuals / book
  reveal benefit). `EditorProperties.onPreviewRig` (focus/change on the rig + spineAnimation
  controls) → `+page.svelte` `rigPreview`/`rigPreviewNodeId` (reset on selection change) →
  `EditorCanvas` → `EditorRigLayer` (overrides the previewed instance's bind rig bundle +
  `defaultAnimation`). PREVIEW-ONLY — never written to the doc; unfocused / non-instance ⇒ the base
  `winSpine` bundle (parity). Owner-verify-owed on the auth-gated canvas.

## Config-authored win tiers (big-win levels) + sequential escalation

The coded win-level table (`apps/lines/src/game/winLevelMap.ts`, 1..10) and the facade's hardcoded
threshold ladder (`engineFacade.ts` `computeWinLevel`) are now OPTIONALLY replaced by a config-authored
tier list. All four phases landed; engine + schema build + typecheck + spike verified. Launcher
`/config` panel render is owner-verify-owed (launcher-only), as with the rest of the tool.

**Schema (`packages/game-config`).** New OPTIONAL `winLevels?: WinLevelTier[]` on `GameConfigDoc` (an
ordered tier list — `alias`/`name`/`threshold` (win-as-bet-multiplier)/`type` (`small|medium|big`) +
optional `animation{intro,idle,outro}`/`spineKey`/`sound{sfx,bgm}`/`durationMs`) plus top-level
`escalateTiers?`/`escalateFrom?`. An Invisible-Engine extension a math-export paste-in omits, mirroring
`paylineColors`/`betModePresentation`. `normalizeWinLevels` is sparse (the whole block + flags omitted
when un-authored ⇒ byte-identical). `winLevels.ts` resolver: `resolveWinLevels` (assigns 1-based
`level`), `resolveWinLevel(doc, betMult)` (the threshold ladder), `winLevelType(doc, level)` (the
big-win gate), `resolveWinLevelChain(doc, level)` (the escalation chain, `undefined` when off).
`validate.ts` flags descending thresholds (error), a big tier with no animation (warning), a duplicate
alias (error), an `escalateFrom` naming no tier (error). `game-config-spike` gains ~30 checks incl.
the byte-identical-fallback proof; all pass (the sole failing check is the pre-existing CRLF
`lines.json` drift, unrelated — the file is git-clean and `winLevels` is absent from the derived doc).

**Runtime (`apps/lines`).** `winLevelMap.ts`'s `WinLevelData` widened from the coded table's literal
union to a STRUCTURAL type (+ optional `spineKey`) so a config-built tier satisfies it; the coded
entries stay assignable (un-authored path unchanged). `WinLevelAlias` widened to `string`.
`gameConfig.ts` owns the resolution: `activeWinLevelData(level)` (config tier → `WinLevelData`, else
the coded `winLevelMap[level]`; a level off the ladder presents on its nearest tier, see
[engine](engine.md) 2026-10-02), `activeWinLevelIsBig(level)`, `activeWinLevelChain(level)`,
`publishWinLevelsToFacade()`. The win consumers route through these instead of importing the coded
table: `bookEventHandlerMap.ts` (setWin/freeSpinEnd), `flowEffects.ts` (`winLevelDataOf`),
`unskippablePresentation.ts` (`startsCelebration`). `winLevelData` widened to `WinLevelData | undefined`
across the emitter events + state vars (runtime already permitted it; `winLevelSoundsPlay` already used
optional chaining). `+layout.ts` calls `publishWinLevelsToFacade()` at boot after `resetGameConfigCache`,
before `<Authenticate>` (a resumed round is translated there; see [engine](engine.md) 2026-10-02).

**The facade↔engine contract.** The facade can't import the app (it's a drop-in for `rgs-requests`),
so `publishWinLevelsToFacade()` writes the resolved tiers (level/threshold/type only) to
`globalThis.__IE_WIN_LEVELS__`; `engineFacade.ts` reads it in `computeWinLevel` (authored ladder, else
the coded ladder) and the big-win gate `isBigWinLevel` (authored `type === 'big'`, else `>= 6`), so a
3-tier config triggers big-win on its own big tier. Un-authored ⇒ the global is cleared ⇒ both fall back
byte-identically.

**Escalation (`WinAnimation.svelte`/`WinVisual.svelte`).** `WinAnimation` gains an optional `chain`
(ordered tiers, each with its own rig key) + `countUpComplete`: it plays each tier's intro + a single
idle cycle, advancing on the idle's `complete`, lands on the final tier's LOOPING idle, then plays the
final outro once the count-up latches (`winState.countUpComplete`). Different `spineKey` per tier
reloads the bundle. No `chain` ⇒ the original single-tier intro→looping-idle path (byte-identical, no
outro). `WinVisual` builds the chain from `activeWinLevelChain(winLevelData.level)` — present only when
`escalateTiers` is on AND tiers are authored; the count-up stays ONE continuous count (driven by
`WinGate`/`winState`, untouched).

**The `/config` Win tiers panel.** Add/remove/reorder tiers (↑/↓), name/threshold/type, an
escalation toggle + start-tier select, and a resolved-ladder preview (the per-tier presentation fields
moved to the `win` component — section above; the stings to Invisible Sound). Written SPARSELY (the block + flags exist only once a tier is added), so
an un-authored config stays byte-identical. Inline `winLevels`/`escalateFrom`/`escalateTiers` validator
issues render under the panel. `docs/tools/game-config.md` updated in the same change (rule 9).

**Deliberately NOT touched:** the coded `winLevelMap` table
stays as the un-authored fallback (byte-identical requirement #4).

**Runtime bundle:** `winLevels` rides the existing config bake→pull chain (it's part of `GameConfigDoc`,
already in `assembleRuntimeBundle` + the bake) — no new asset class. But the ENGINE code that reads it
(`gameConfig.ts`, the facade, the win components) ships in the shared `_runtime/lines` bundle, so an
online game needs a **Runtime release + republish** to pick up this behavior; a `main` merge alone does
not reach a live game.

## Server-authoritative paylines & reel strips (Phase 7)

Paylines and the in-play symbol set are now **server-authoritative at runtime**, and the `/config`
paylines + strips panels are locked to **colour-only** / read-only. Design: `invisible-game-config.md`
Phase 7. Engine + facade typecheck + build verified; the facade→engine bridge verified end-to-end
against the book mock (18-check node harness, all pass). Launcher render is owner-verify-owed
(launcher-only), as with the rest of the tool. Needs a **Runtime release + republish** to reach online
games (the reading code ships in `_runtime/lines`).

- **Facade → engine bridge.** `engineFacade.ts` `captureConfig` publishes the server's boot config
  (`{ availablePayLines, symbols, window }`, `symbols` mapped into client space) to
  `globalThis.__IE_SERVER_CONFIG__` — the `__IE_WIN_LEVELS__` pattern in reverse (facade→engine),
  since the facade can't import the app. Cleared/undefined when no `config` event ⇒ parity.
- **Engine overlay.** `game/gameConfig.ts` gains `serverConfig()` — a LIVE read of the global, NOT
  folded into the memoised `getActiveGameConfig()` doc (the config event lands async, after the memo
  resets; accessors run per-render/per-spin, so a fresh read picks it up with no cache to reset —
  documented beside `resetGameConfigCache` in `Game.svelte`). When present it drives `getPaylines()`
  / `getNumLines()` (server `availablePayLines`), `getSymbolsInPlay()` (server `symbols` = the in-play
  GATE), and `paddingReels()`/`getPaddingReels()` (auto-generated cosmetic strips from the in-play set
  — a per-reel rotated repeat, ≥ `rows+2` long). `paylineColor()` keeps the AUTHORED colours mapped by
  the server payline index (unchanged code — colours read the authored doc, which is what keeps it
  colour-only). Absent server config ⇒ every accessor falls through to the authored/compiled doc,
  byte-identical.
- **Consumers follow for free.** `paytable.ts` (`numLines`/in-play filter), `infoManifest.ts`
  (paylines/numLines/paylineColors), `anticipation.ts` (paylines/numLines/reach), `initialBoard()` and
  the spinning reel all read those accessors, so line count, per-line pay display, the info page, the
  in-play badges and the anticipation reach re-point at the server with no per-consumer change.
- **Tool.** `/config` Paylines panel: cell grid + add-line + remove-line disabled with a banner
  (server owns the lines); the per-line colour swatch + clear stay editable (sparse `paylineColors`).
  Reel-strips panel: textareas read-only, add/remove game-type disabled, banner. Other panels + raw
  JSON untouched. Dead `setPaylineCell`/`setStrip` removed.
- **Verified:** `game-config typecheck` + `game-config-spike` (pass; the CRLF `lines.json` drift is
  the lone pre-existing failure, unrelated), `lines build`, `launcher-api build`, facade isolated tsc.
  The bridge + overlay contract were proven with a node harness that drives the real `requestAuthenticate`
  against the book mock: with the config event present, `getPaylines()`/`getNumLines()` reflect the 10
  server lines, `getSymbolsInPlay()` the 10 book symbols (SCAT included), and strips auto-generate 5×;
  with it absent, all fall back to the authored doc (18/18).

## Paylines panel auto-loads the live server set + reel-strips panel removed (Phase 8)

The `/config` Paylines panel no longer renders the SAVED doc's lines — when the page opens it fetches
the game's REAL paylines from its mock RGS and previews THOSE, so the tool reflects what actually
ships at runtime (e.g. Book of Borut = 10, not 20 authored). The now-defunct **Reel-strips panel was
removed entirely** (strips are server-defined / auto-generated at runtime — there was nothing left to
author). Best-effort + additive: a project with no mock, or an unreachable RGS, renders exactly as
before (the saved doc). Build-verified + node-harness-verified; launcher render owner-verify-owed.

- **Server helper.** `apps/launcher-api/src/lib/server/rgsConfig.ts` — `fetchServerPaylines(gameKey)`
  POSTs an empty-body heartbeat (`[]`) to `${TEST_SERVER_URL}/api/<gameKey>/rgs/engine?sid=…&seq=0`
  with a FRESH sid per call (both mocks emit the boot `config` event on a session's first call; the
  lines mock ONLY then), reads `events.find(e => e.event==='config').context.availablePayLines ??
.paylines`, and returns `null` on ANY failure (network / 3s-timeout / 404 / parse / no config).
  Safe global-reachable fetch: OUR test server, not the Cloudflare-blocked production Play4Fun. New
  `ENV.TEST_SERVER_URL` (code default `https://games.invisiblewall.org`, same host as `GAMES_BASE_URL`
  but kept separate).
- **Load.** `+page.server.ts` resolves the gameKey as the project key VERBATIM (confirmed in
  `publishGame.ts`: `const key = projectKey`), only probes when `loadTestServerManifest().games[key]`
  exists (project has a mock), and passes `serverPaylines: number[][] | null`. Wrapped so it can never
  block/fail the page.
- **Page.** Paylines panel renders `data.serverPaylines` (read-only grid, one row-index per reel) when
  non-null with a "live server set" banner; the colour editor keys colour `i` to
  `Object.keys(doc.paylines)[i]` (matching the runtime `paylineColor(lineIndex)` mapping exactly),
  falling back to `String(i + 1)` for a server line past the authored doc. Null ⇒ renders `doc.paylines`
  with a muted "couldn't reach the RGS" note. The sparse `paylineColors` swatch stays editable + saving.
  Reel-strips `<section>` + the dead `stripText` helper + the strip-only `frequencies`/`symbolFrequencies`
  derived/import + strip-only CSS all removed. `inPlay` KEPT (Symbols in-play badges); `gameTypes` KEPT
  (`gridMismatch`).
- **Verified:** `pnpm --filter launcher-api build` (green — a bundle check, not types). A node harness
  mounting BOTH mocks in-process and calling the helper's core logic returned **10 lines** from the book
  mock (`availablePayLines`), **5** from the lines mock (`paylines`), and **`null`** for an unreachable
  host — exactly as intended.

## Paytable import from the game server (2026-09-28)

The Symbols panel's **Import paytable from server** button reads the paytable the project's
published game server DECLARES and offers it as a reviewed edit. Built on the boot cross-check
(#799): that one only WARNS when the info page and the server disagree; this is the deliberate
authoring action that fixes it. It never saves and the game never adopts a server paytable at
runtime. Fixture-verified + build-green; the dialog itself is owner-verify-owed in a browser.

- **Server read.** `GET /api/game-config/server-paytable?project=[&game=]`
  (`routes/api/game-config/server-paytable/+server.ts`), same session gate as `/api/game-config`
  (now shared: `$lib/server/gameConfigAccess.ts`). Finds the project's test-server game keys
  (`projectServerGameKeys` in `rgsConfig.ts`: the Game Maker's own `key = projectKey` first, then
  any key the manifest pins to the project or the games table says it owns), posts an empty-body
  heartbeat with a fresh sid and a 10 s timeout (`fetchServerBootConfig`, now also behind the
  Paylines preview), maps names with the vocabulary-picked mapping, and returns
  `{ gameKey, gameKeys, mapping, mappingDetected, serverSymbols, serverNames, lines, scatter,
skipped }`. Failures are `json({ error }, { status })` — 404 "publish it first", 502 unreachable /
  bad answer (the cause is named), 422 no paytable declared.
- **One reading of the wire.** `pickMappingForConfig` moved from `engineFacade.ts` into
  `gameMappings.ts`, and the facade's scatter-symbol + name-mapping read became
  `readMappedPaytable` in `paytable.ts` (new `rgs-translator-eagaming/paytable` export) — the facade
  and the launcher now make the same call, no behaviour change in the facade.
- **Stored shape.** `toImportedPaytable` + `planPaytableImport` in `game-config/serverPaytable.ts`:
  line rows as `doc.symbols[name].paytable` (single-key rows, ascending, zero pays dropped). Scatter
  rows were information only here; since 2026-09-29 they are imported onto the scatter symbol's own
  paytable (see the next section). The plan updates dictionary symbols only — server symbols with no
  entry are `skipped`, authored rows the server does not price are `undeclared` and left alone.
- **Page.** The review is the canonical `ConfirmDialog` with a `body` snippet (not another hand-rolled
  `.modal-backdrop`): per symbol `now → server` or _unchanged_, the skipped/left-as-authored lists,
  one scatter information line, and **Apply N changes** (locked when nothing differs). The plan is
  made against the page's LIVE doc, so unsaved edits count; Apply writes only changed rows and the
  page goes dirty. Disabled with "Publish the game first" when the project has no server.
- **Verified:** `node scripts/verify-server-paytable-import.mts` (31 checks — both real wire shapes,
  engine names, stored shape, zero dropping, scatter apart, the plan, and "after Apply the boot
  cross-check finds no line drift"); `verify-server-paytable.mts` still 21/21; svelte-check clean on
  every touched file; `pnpm --filter launcher-api build` green. Live read of
  `games.invisiblewall.org/api/bookofborutremake` through the same helpers: book mapping detected,
  nine line symbols in engine names, scatter `3:2 4:20 5:200` matching the shown row; planned against
  the lines template it lists 9 changes, and 9/9 unchanged after applying. **Not verified:** the
  endpoint against the live DB/manifest, and the dialog in a browser.
- ~~**Duplicate on purpose:** `SHOWN_SCATTER_ROWS`~~ — gone 2026-09-29: the game and the tool now
  share `shownPaytable` (next section).

## Scatter pays, pasted partner captures, the paytable gate, RTP + max win (2026-09-29)

Four gaps around the paytable, closed together because they share one comparison.

- **Scatter pays are authorable.** A `scatter` symbol's own `paytable` in the dictionary IS its
  scatter pay (× total bet, anywhere) — never a line row. Unauthored it pays
  `DEFAULT_SCATTER_PAYTABLE` (`3:2 4:20 5:200`), the row the info page hard-coded before, so every
  existing project shows exactly what it showed. `shownPaytable(symbols, inPlay)`
  (`game-config/serverPaytable.ts`) is now the ONE statement of what the info page shows: in-play
  line rows in dictionary order, then the first in-play scatter's row. `apps/lines/src/game/paytable.ts`
  is a thin sort over it (the `[2, 20, 200]` literal and `SHOWN_SCATTER_ROWS` are gone). The
  import plans scatter rows too (`mode: 'scatter'`, planned against the shown row, default
  included); a server scatter row naming a non-scatter symbol is `skipped`, never priced as a line.
  The Symbols table's placeholder for a scatter says the default. Two readers of the scatter row
  were made NOT to follow it: the anticipation tease's trigger count is `SCATTER_TRIGGER_COUNT` (3,
  what it always was), not the row's lowest count — a row paying from 2 must not tease at 2 — and
  the land-sound picture/royal median (`landSlotForSymbol`) leaves scatters out, so authoring a 200×
  scatter pay does not turn a picture into a royal. A read-only scan of R2 on 2026-09-29 found 8
  authored configs, every scatter named `S` and none with a paytable, so no live project's info page
  changes on merge.
- **The lines mock pays and declares an authored scatter row.** `mockContract.projectScatterPaytable`
  → manifest `grid.scatterPaytable` → test-server `validGrid` → `createMockRgs({ scatterPaytable })`,
  which pays it and adds a `SCAT` row to the declared paytable. Unauthored ⇒ nothing is sent and the
  mock keeps its placeholder table, paid but undeclared — byte-identical. The book mock is unchanged.
- **Import from a pasted capture.** The Play4Fun edge challenges server-side fetches, so the launcher
  cannot read a partner's `config` itself. **Import from a pasted capture** (Symbols panel) takes the
  text someone copied in a browser on the partner's game. `findCapturedConfig`
  (`rgs-translator-eagaming/paytable`) finds the config inside a bare context, the event, a whole
  response, a list of them, or a `console-sniffer.js` dump (JSON-string bodies included), in the
  BROWSER — only the config is posted, to the new `POST /api/game-config/server-paytable`, which
  answers the same review shape as the GET plus `declared` / `dealt`. The same `ConfirmDialog`
  reviews it; Apply writes the changed rows AND stores `doc.partnerPaytable`
  (`{ capturedAt, source, entries, dealt? }`, engine names, normalized by
  `normalizePartnerPaytable`) — even with zero changes ("Keep as reference"). It never ships:
  `withoutPartnerPaytable` strips it from the online runtime bundle and from the bake's
  `/api/game-config/doc` answer (the partner's table and a free-text source have no business in a
  public bundle).
- **Drift is an authoring banner and a ship gate, not only a console line.** `partnerPaytableDrift`
  compares `shownPaytable` with the stored reference (`comparePaytables`, so `differs` / `unshown` /
  `undeclared` mean what the boot check means). `/config` shows it live against unsaved edits (a
  red box above the panels, plus a "Partner reference … matches / N rows differ · Forget it" line in
  Symbols). The online **Publish** refuses with a `paytable-drift` `PublishBlockedError`
  (`$lib/server/paytableDrift.ts`), overridable by the admin role only (`OWNER_ROLE`) — same model as
  `invalid-flow`; the Game Maker page asks. The desktop half: `GET /api/game-config/doc` answers 409
  `{ reason: 'paytable-drift', details }` and `bake-editor-doc.mjs` bails listing the rows unless
  run with `--allow-paytable-drift` (env `ALLOW_PAYTABLE_DRIFT=1`) — it used to treat any non-200
  there as "bake without a config", which here would have shipped the template's prices.
  `publish-symbol-defaults.mjs` reads that doc for its symbol gate only, so it passes the override.
  **No reference ⇒ no gate**: a project that never pasted a capture is never blocked.
- **RTP + max win on the info page.** `infoPageFigures(doc, displayRTP, formatNumber)`
  (`game-config/infoFigures.ts`) → `resolveGameInfo` (`game-config/gameInfo.ts`). A rule may
  carry a `figure` printed BESIDE its heading: MAX WIN reads **"MAX WIN — 5,000× BET"** (the base
  bet mode's `max_win`, in the game's i18n number format), and an **RTP** rule — "RTP — 96.50%" plus
  one new body sentence — appears ONLY when `jurisdiction.displayRTP`, which the facade sets from the
  operator's `showTheoreticalPayback` and is false wherever nobody said otherwise (figure: the
  config's `rtp`, else the base mode's). **Why beside the heading:** the first cut rewrote the MAX
  WIN body as an ICU template (`{maxWin}`), and the pre-merge boot rendered "The maximum win is ×
  the total bet" — Lingui compiles a message with no values by BLANKING its placeholders. The review
  then pointed out a new body would also put an English paragraph into every localized game until
  translated. The figure uses only strings every game already translates (`MAX WIN`, `BET`), keeps
  the body untouched, and no rules string carries a `{…}` (the fixture asserts it). Unstated figures
  leave the page exactly as it was. **Note:** every game's rules now state its config's base-mode
  `max_win` — a partner-math game must author the real cap in Bet modes.
- **Verified:** `pnpm check:paytable` (import fixture 31 → 51: scatter planning, a pasted capture in
  six shapes, the partner reference + drift, what the page shows; `verify-server-paytable.mts`
  21/21), `pnpm check:info-figures` (new, 18 — incl. "no placeholder in any rules string"), both now
  a CI step in `lint.yml`; `sounds.fixture.ts` gained the scatter-excluded split (fails without the
  fix); `pnpm check:rgs` with the
  new `check:lines-scatter-paytable` (placeholder unchanged + undeclared, authored paid + declared,
  malformed ignored); svelte-check on `apps/lines` and the launcher — no error in any touched file;
  `pnpm --filter launcher-api build` green. **Booted the Book of Borut remake from this branch**
  (its live authored runtime through a local proxy, the book mock): no stale fallback, no drift
  warning, the paytable byte-identical to before (nine line rows + `S` 3:2 4:20 5:200 `feature`),
  rules page showing "MAX WIN — 5,000× BET" and, with `displayRTP` on, "RTP — 97.00%". Reviewed by
  the `code-reviewer` agent; every blocking and should-fix item addressed except two recorded
  below (a transient R2 error at the gate fails the publish, like its neighbours; a partner scatter
  under a different name than the project's cannot be imported).
  **Not verified:** the `/config` capture dialog and banner in a browser (needs a launcher login —
  owner-verify, below).

## Sounds — authored in Invisible Sound

The `sounds` block still lives on `GameConfigDoc` (`packages/game-config/src/sounds.ts`: slot
catalogue, resolver, departure-only normalizer, `sounds.fixture.ts`), but it is authored in
[Invisible Sound](sound.md); `/config`'s **Sounds** section is only a pointer. The slot model and
its inverted default are in [sound.md](sound.md) and [engine.md](engine.md) (2026-08-25).

## Hold and Win block + three presets (2026-09-30, Hold and Win Phase 2)

Plan: [hold-and-win.md](../design/hold-and-win.md) §1.3/§5; hub: [hold-and-win.md](hold-and-win.md).

- **`packages/game-config/src/holdAndWin.ts`** — `doc.holdAndWin?: HoldAndWin`, the whole §1.3
  option space: `trigger` (`count` {min, roles} · `pattern` [{reel, roles, min}] · `buy` [{mode,
  guaranteed, boostedSpecials}] · `randomMetre` {name} · `luckySpin`), `stickiness` (`allCoins` |
  `collectorsOnly`), `respins` {start, reset `anyCoin`|`anySpecial`, cap?}, `boardEnd` (`none` |
  `fullBoardJackpot` {jackpot, roles} | `columnLetters` {letters, jackpot, clearOnComplete}), `coins`
  (cash × TB with decimals, or a jackpot label; weight; reels?), `jackpots` [{name, multiplier × TB,
  fixed}], `specials` {collector, multiplier, payer, mystery — each optional, each with its own
  table, reels?, base-game flags; multiplier `leaveBehind` none | becomesCoin + table; mystery
  reveals coin | jackpot | special + `unlocksInactive`}, `applyOrder`, `activeModifiers` {atEntry,
  fromTriggeringSpecials}, `meters?` [{id, symbol, maxLevel, sizeStages, activates}], `wheel?`
  {prizes: coinBoost | extraCollect | jackpot}. `normalizeHoldAndWin` (structural; the block's
  presence IS the kind, so any object normalizes to a full block with defaults) and
  `validateHoldAndWin` (folded into `validateGameConfigDoc`, paths `holdAndWin.…`).
- **Roles live in the dictionary, tables in the block.** A symbol's Hold and Win role is a
  `special_properties` value: `coin`, `jackpot`, `collector`, `coinMultiplier`, `payer`, `mystery`,
  `meterSpecial`, `blank`. Specials never name their symbol; a meter does (three meters, three
  symbols). **`coinMultiplier`, not `multiplier`:** the lines family already reads `multiplier`
  (the mock contract deals multiplier cells for it — `mockContract.ts` `projectMultiplierSymbol`).
- **A buy tier's price is its bet mode's `cost`** — the block stores the mode key, never a price.
- **Validator catches** a pattern on a reel that doesn't exist or where none of its roles can land,
  more required symbols than rows/cells, `collectorsOnly` with no collector, unknown jackpot names
  (coins, mystery, wheel, board end), letters ≠ reel count, a buy on a missing / non-buy mode, a
  configured special with no tagged symbol (and the reverse, as a warning), apply order missing a
  special, a meter activating an unconfigured special or a size stage past its max, a wheel
  extra-collect past the collector's max, a Hold and Win game whose win model isn't `lines`, and a
  Hold and Win symbol carrying a line paytable (warning).
- **Presets** — `src/holdAndWinPresets.ts` (`pots` = 3 Pots of Egypt, `classic` = Grand,
  `collector` = Super Hotfire Diamonds), raw configs the generator normalizes into
  `data/gameConfig/holdAndWin.<preset>.json`. The generator gained a PRESET source path beside the
  `apps/<type>/config.ts` one (no fake apps); a preset authors its own `winLevels` (the §1.2 big-win
  thresholds), so the `winLevelMap` lookup is skipped for it. `gameConfigDefaultFor('holdAndWin')`
  → `pots`; `gameConfigPresetsFor('holdAndWin')` → all three for `/config`'s "Reset to preset".
  Line pays, draw weights, the payer's and leave-behind coin's steps are placeholders (the design
  records only the ranges).
- **`/config`** — a Hold and Win section (gated on the project kind until Phase 1's
  `kindCapabilities()` lands), preset picker, paytable shows coin rows as a value table, win-model
  picker locked to lines. Guide: [game-config.md](../tools/game-config.md#bonus-modes).
- **Game Maker profile** — `gameProfile.ts` `FEATURE_DETECTORS` +10 (`respin`, `jackpots`,
  `collector`, `boost`, `payer`, `mystery`, `pots`, `luckySpin`, `columnLetters`, `wheel`), all read
  `config.holdAndWin`.
- **Tests:** `packages/game-config/holdAndWin.fixture.ts` (discovered by `check:all`): each preset is
  a normalize fixed point with zero issues, the block round-trips byte-for-byte, a config without it
  gets no key, shorthand/garbage handling, and 19 impossible configs each named by path.
  `check:game-config-defaults` covers the three new JSONs.
- **Not in this phase:** nothing reads the block at runtime yet (Phase 4), the mock doesn't generate
  from it (Phase 3), and the symbol roles aren't offered in `/symbols` (Phase 7).

## The Book-of kind is removed (book-feature Phase 7, merged 2026-12-17, #2140)

A Book-of game is a **lines** game with `freeSpins.expandingSymbol`; there is no `bookOf` kind, no
`book` mock protocol on the Invisible Test Server and no kind half in `bookReveal`
([book-feature.md](../design/book-feature.md) §5, §7 Phase 7). The Phase 6 migration (`/admin` dry
run and apply, PR #1132) moved every project; Phase 7 removes it with the kind and keeps only its
census:

- `/admin` → Projects → **Book-of census** (`$lib/server/bookOfCensus.ts`, read-only): `bookOf`
  project rows, manifest entries on `protocol: 'book'`, `_shared/editor-templates/bookOf.json`, and
  republishes the migration left pending (`_shared/migrations/book-of/`). **Clear** was the merge
  condition for Phase 7; it read clear on 2026-12-17, once `borut-pots-sample`'s leftover entry was
  removed (#2142). Gate: `check:book-of-census`.
- `/config` no longer special-cases a Book-of kind (fixed book trigger, +10 retrigger default): a
  migrated project states its +10 retrigger in its config, and the expanding symbol panel is offered
  on every lines win model. `freeSpinsDefaultsFor` / `BOOK_FREE_SPINS_DEFAULTS` are gone. A Book-of
  game may now take a spins mode and be imported as one (the lines mock deals both), and the Hold
  and Win buy rule for a Book-of host (`BOOK_BASE`, "sells only its own buy") is gone with the kind.
- The mock contract has no `book` branch; the test server no longer mounts the book mock. The book
  mock (`scripts/mock-rgs-server-book.mjs`) stays the partner-dialect fixture, its Phase 1 free-spin
  options kept because `check:freespins` (`check-book-freespin-protocol.mjs`) exercises them.
- The flow-v2 vocabulary id `bookOf` stays: it is the starter flow of every lines project
  (`RESOLVES_TO`). The Book-of scene set is the reference set `bookOfBorut` (`gameType: 'lines'`,
  `BOOK_OF_REFERENCE_SET`), which the Book of Thermopylae preset scaffolds from.
- A stray `bookOf` row reads as a custom kind: lines everywhere, the lines mock, no book reveal
  unless its config has the block. `POST /api/launcher/projects` refuses `bookOf` only when it would
  CREATE the project; an update ignores the kind, so a desktop ⬆ Setup whose publish block still
  says `book` keeps working.

## Open items / next

1. **Validate against the RGS** (design doc open decision 3) — compare the config's symbol set to
   the first `reveal` and warn on a mismatch. `warnOnGameConfigIssues()` is the natural home; it
   would have caught the wild on the first spin. (The PAYTABLE half is done: the boot cross-check
   warns, and **Import paytable from server** fixes it — see above.)
2. **Owner-verify the paytable import dialog** in a browser on a published project (Book of Borut
   remake should show nine _unchanged_ rows now that its config was authored from the server) —
   and the **pasted-capture** path: paste a partner `config` response, Keep as reference, Save, see
   the "matches" line; edit one price, see the red banner, and see Publish refuse (admin: publish
   anyway). Also click-test a config restore from **History…** (the flow restore was tested; same
   modal).
3. _Closed 2026-10-07:_ the Book-of trigger rate on the lines mock now matches the book mock (see
   Recent changes).
4. **An authored `minReels` reaches only a lines-vocabulary server.** The facade applies the
   `__IE_EXPAND_MIN_REELS__` bridge only while its active mapping is `linesMapping` (our lines mock,
   which deals the authored thresholds); a book-vocabulary server — the book mock, the partner —
   keeps the captured rule (`PIC1` from 2 reels, else 3) on both sides, whatever the config says. So
   a partner game's authored thresholds never act: its server decides.
5. **Scatter math the mocks still disagree on (owner decision).** The lines mock's placeholder pays
   `3:2 4:10 5:100` while the info page's default shows `3:2 4:20 5:200` — undeclared, so no check
   sees it; authoring the scatter row fixes it per project. The book mock DECLARES `3:2 4:20 5:200`
   but pays 0 (its scatter only triggers the feature). Neither is changed here: both are payouts on
   live test games.
6. **Max win from the server.** The book wire declares `maxWinMp: [10000]`; the info page states the
   config's base-mode `max_win` (the remake: 5,000). Since 2026-09-30 the boot compares
   `maxWinMp[0]` with it and warns (never adopts) — so the remake warns until one side changes; what
   later entries cap is still unknown. RTP per bet mode is shown when the operator asks
   (`showBuyBonusPayback` / `showHighChancePayback`) — see [engine.md](engine.md), 2026-09-30.
7. **A partner scatter under another name.** The mapping names a partner's scatter `S`; a project
   whose scatter is called something else gets it `skipped` on import and a permanent
   `undeclared`/`unshown` pair in the drift check. Every live config names it `S` today.

8. **Free-spins presentation that still assumes the scatter** (from the 2026-10-07 switch). The
   trigger HIGHLIGHT follows a custom trigger symbol since 2026-10-08 (the facade reads
   `spinTrigger.trigger.of` and lights its cells on the triggering board). Left: the "N Scatters
   award N Free Spins" toasts (`flowEffects.ts`, `bookEventHandlerMap.ts`) still say "Scatters" —
   the count is right, the noun is not, and naming the symbol needs a player-facing label for it
   (and its localization), which is not a small change; `builtinGameModes` still lists the
   `freeSpins` mode on a game with free spins off (the Game modes section shows it).
   Partner servers ignore the block by design; the book mock honours it since 2026-10-07 (below).
9. _Closed 2026-12-01:_ the rules page states the free-spins award and retrigger — the coded
   `InfoOverlay` renders `resolveGameInfo`'s pages (game-info-pages Phase 2,
   [engine.md](engine.md) Recent changes).
10. _Closed 2026-10-08:_ a pot routed to free spins while free spins are off is refused by the
    validator and by both mock hosts (see Recent changes).
11. **No max-win cap on either mock.** Neither the lines mock nor the book mock caps a round at the
    config's `max_win` (the book mock only declares `maxWinMp`; the lines mock sends `maxWinCap: 0`),
    so an Invisible Test Server round total — a long Book-of feature especially — is uncapped and
    must not be read as what a capped real server would pay.
12. _Closed by Phase 7:_ `POST /api/launcher/projects` refuses `bookOf` like every unknown kind
    when it creates a project, and ignores the kind on an update, as it always did.

**Not a gap:** the `new-game.mjs` scaffold copies `src/` from an existing game (now `apps/lines`,
with the accessor-based files), so a new game inherits the authored-config wiring automatically.

## Blocked (owner / external)

_None._ The desktop launcher claims table-capable on `register-game` itself since v1.0.69
(2026-12-17), so a desktop build is no longer stamped by hand after each ☁ Publish.

## Recent changes

- 2026-12-17 — **Phase 7: the Book-of kind is removed** (the section above), rebuilt on today's
  `main` from the October draft (#1140). `GAME_KINDS`, `kindStorage`'s built-ins,
  `RETIRED_GAME_KINDS`, `protocolFor`'s `bookOf → book`, the mock contract's `book` branch, `book`
  in both `MOCK_PROTOCOLS`, the test server's book mock and its Dockerfile `COPY`, `bookReveal`'s
  kind half, the `bookOf` slot template, the `/config` kind shims, `NO_SPINS_GAMES_KINDS`' Book-of
  row and the Hold and Win `BOOK_BASE` buy rule all go. The migration's apply path goes with it; its
  census stays, read-only. The publish scripts and the profile seeder default to `lines`; the
  current-games harness and the info shots fold `bookOf` into `lines` (the `expanding` and `pots`
  scenarios, `cg-book` / `cg-book-pots`). The gates that held a Book-of KIND shape now hold the
  same game as a lines project on the Book of Thermopylae preset, re-pinned with digests measured
  on `main` 12263a5. Merged 2026-12-17 (#2140) once the census read clear: `bookofborut` was
  removed from the test server (#2139) and the leftover entry of the deleted `borut-pots-sample`
  project too (#2142).
- 2026-12-07 — **Feature pictures after review: what changed in `/config`** (the whole entry is
  in [status/game-maker](game-maker.md) "Recent changes"). ⏳ Fixture-checked only.
  - **Publish capture is off by default** (`INFO_SHOT_PUBLISH_CAPTURE`), so until it is turned on
    the **Capture feature pictures** button here is the only way to take them.
  - **An engine release no longer makes the pictures stale** (the basis is the symbols doc, the
    main layout, the grid and the art manifests). Pictures captured before this read as _older
    than the game's art_ once.
  - **An uploaded JPEG is stored without its EXIF, XMP, IPTC and comment segments**
    (`stripImageMetadata` in `infoShotImage.ts`): a segment walk, so nothing is re-encoded; an
    orientation other than upright is written back as the only EXIF entry. PNG and WebP are
    stored as uploaded (their metadata chunks are not stripped).
  - **A corrupt `info-shots/index.json` is no longer replaced by an empty one.** The next upload
    or capture rebuilds it from the image files in the folder (sizes from their bytes; a captured
    picture comes back without its rule until it is captured again), keeps the unreadable text as
    `info-shots/index.corrupt.json` and logs both. A failed upload deletes its file only when the
    index does not list it.
  - **A capture whose report names no picture** fails with _the capture service is probably an
    old build_ instead of reading _Up to date_.
  - `{#each}` blocks keyed on display text (`InfoShotCapture`, `FeaturePicturesLine`, the
    picker's refusals) are keyed by index: two identical lines threw `each_key_duplicate`.
  - **Engine (`game-config`, `apps/lines`):** `resolveGameInfo`'s no-picture fast path looks at
    whether any feature shot exists, not at the map being present; `boardRectOnPage()` answers
    `undefined` instead of throwing when the stage is mid-teardown. Neither has a fixture of its
    own. Runtime bytes re-recorded.
  - **Verified:** `check:game-info-shots` (140: the strip on a real EXIF + GPS JPEG, sideways and
    upright, the scan bytes and decoded pixels unchanged; the rebuild; the rollback),
    `check:info-shot-jobs` (156, twin and Postgres). **Not verified:** the signed-in page.

- 2026-12-07 — **Game info pages Phase 6C: Publish captures the feature pictures** — built in
  Game Maker; the whole entry is in [status/game-maker](game-maker.md) "Recent changes". What
  changed here:
  - **The row says the count once.** After a capture it read _5 captured_ beside the tick box and
    again beside the button. The button's result is now _Up to date_ (or _Up to date, 1
    skipped_, with **Why**); the count stays beside the tick box.
  - **The row shows a Publish capture too**, as it shows its own: a project has one capture at a
    time, whoever started it. `GET /api/game-config/info-shots/capture` now answers through
    `readInfoShotCapture`, shared with Game Maker's status route, and `InfoShotCapture.svelte`
    polls through `InfoShotCaptureWatch`, shared with Game Maker's line.
  - **Verified:** `check:info-shot-jobs` (the wording, 132 checks) and the row in a throwaway
    harness (Chromium): idle, capturing, done, done with a skip, stale — the count shown once in
    each. **Not verified:** the signed-in `/config` page on the deployed launcher.

- 2026-12-07 — **Game info pages Phase 6B, the job half: Capture feature pictures in `/config`**
  (`docs/design/game-info-pages.md` §8.2 "6B job half — built" for what differs from the plan;
  same branch). How to use it: [tools/game-config](../tools/game-config.md) "Game info",
  **Capture feature pictures**. ⏳ Built, fixture-checked and played end to end locally; not yet
  run against the deployed draft player or real R2 (see _Not verified_). Publish does not call it
  yet (§8.3, Phase 6C).
  - **Table** `info_shot_jobs` (migration `0055_info_shot_jobs`): job ref, client, project,
    source (`project` or `snapshot` + its id), reason (`manual` | `publish`), who asked, state,
    basis, draft id, slot count, the result (`taken` / `unchanged` counts and each skipped slot's
    reason), an error text, created / updated / finished times and the settle's claim.
    `info_shot_jobs_project_idx` serves "the project's latest job"; `info_shot_jobs_active_idx`
    (unique, partial) allows one active job per project.
  - **Module** `src/lib/server/infoShotJobs.ts` (its statements: `infoShotJobsStore.ts`; the
    states, the route's answer and the page's wording: `$lib/infoShotCapture.ts`). What Phase 6C
    calls: `requestInfoShotCapture(scope, { source, reason, userId })`,
    `infoShotCaptureStatus(scope)` (missing = `captured === 0`, or `stale`), `latestInfoShotJob`
    and, to drive a job whose callback was lost, `resumeInfoShotCapture(scope)`.
  - **Routes:** `GET` / `POST /api/game-config/info-shots/capture?project=` (the `/config` tool
    gate, then the project scope) and `POST …/capture/callback?job=` (no session; the bearer token
    and `X-Draft-Signature`, as Director's play callback).
  - **`/config`:** `InfoShotCapture.svelte` in `GameInfoSection`'s `captureControls` seam;
    `IconButton` gained a `capture` icon. It polls every 4 s only while a job is active and reads
    the image list again when one lands.
  - **Guard:** `check:info-shot-jobs` (125 checks, chained from the root `check:game-info`, found
    by `check:all`): the real module, the real `infoShotPlay.ts` and the three route handlers over
    an in-memory R2 and a signature-verifying stand-in for the player. The table is an in-memory
    twin of the store, or the real statements when `INFO_SHOT_JOBS_DATABASE_URL` names a migrated
    Postgres. `check:launcher-gates` lists the new session route among those that take a project.
  - **Verified:** that gate on both stores (Postgres 16 in the sandbox); 20 planted mutants
    (signature or token not checked, expiry or the one-job rule dropped, a gate swallowed, stale
    judged wrongly…) each fail it; migration 0055 applied by the boot migrator to a database at
    0054; `pnpm check:game-info`; `check:svelte` at the launcher's baseline (44); the build;
    `check:launcher-gates`; `check:undefined-names`; eslint and prettier on the changed files.
    **A local round trip:** the real `services/draft-player` service on a port, the real headless
    shell, the `cg-lines` stand-in game on the working-tree runtime: the start answered in 36 ms,
    the play ran 20 s, the signed callback reached the real route over http, and the job ended
    `applied` with five 595 × 378 WebPs indexed at its basis and no staging left; a change of the
    symbols doc then read as stale. **The button** in a throwaway harness (Chromium): every
    state, no poll while idle, about one every 4 s while capturing, none after leaving the page
    or after the job ended, one read of the image list when it landed and the pictures on their
    rules without a reload.
  - **Not verified:** the deployed draft player (it must be redeployed with `scripts/info-shots/`
    first, `docs/INFRA.md`), real R2 presigned URLs, and the callback over the public internet;
    the real draft freeze inside a capture (the round trip wrote the stand-in game in its place;
    the freeze is the one Director's `request_draft` uses); migration 0055 on production; the
    signed-in `/config` page against the live routes (the harness stubbed them; the handlers were
    driven by the gate and the round trip); a real play of any kind but lines through the job.
  - **Republish:** no — launcher only. No runtime file changed.

- 2026-12-07 — **Game info pages Phase 6B, the applying half: a captured feature picture is its
  rule's default** (`docs/design/game-info-pages.md` §8.2 "Applying" / "Keys"; same branch). How to
  use it: [tools/game-config](../tools/game-config.md) "Game info", **Use captured pictures**.
  The capture job, its button and the Publish wiring are a separate pass. ⏳ Built and
  fixture-checked with hand-made index entries; no real capture has written one yet (see _Not
  verified_).
  - **Schema** (`packages/game-config/src/gameInfo.ts`): `infoShotAutoSlug` / `infoShotAutoKey` /
    `INFO_SHOT_AUTO_PREFIX` / `isInfoShotAutoKey` (the key a capture writes);
    `GameInfoContext.featureShots` (`{ [blockId]: key }`); `info.autoShots` (stored only when
    `false`); `featureShotsFromIndex(shots)`, the one maker of that map. The default is applied in
    one place (`withFeatureShot`, before the author's overrides), so a pick or "no picture" wins.
    `gameInfoImageRefs` and `gameInfoPictureSymbols` take the same shots; `gameInfoArtRefs` does
    not (art is always the author's own pick). `withoutInfoOverrides(doc)` is the "generated"
    view every caller uses: it drops `info` but keeps the switch.
  - **How the game learns the map.** The shipped index: the exporter writes `block` on a captured
    entry of `deploy/info-shots/index.json`, the bake and the runtime bundle carry the index
    verbatim as before, and `infoManifest.ts` runs `featureShotsFromIndex(bakedInfoShots())`. No
    new bundle field and no second file, and the game can only default to an image it was
    shipped. A bundle without `block` draws as before; an older runtime ignores `block`.
  - **Who passes the shots to `resolveGameInfo`.** Yes: the game (`infoManifest.ts`), the
    exporter (`infoShotsExport.ts`, through `gameInfoImageRefs`), the delete guard
    (`infoShotsStorage.ts`), the stock-asset rules (`stockAssets.ts`, through
    `gameInfoPictureSymbols`), and `/config` (rows, preview, ship list, every picture setter).
    No, on purpose: the Localization harvest (text only: a shot moves no string), the art
    exporter (`gameInfoArtRefs`), the Scene Editor's sample rule list (it draws no symbol or
    image picture), and `unknownInfoImages` (stored pictures only).
  - **Exporter** (`infoShotsExport.ts`): ships a captured shot a shown rule defaults to, like any
    image a rule names. Nothing is written for a game with no image at all. A hidden rule, a rule
    with another picture or none, and `autoShots: false` ship no shot.
  - **Stock assets** (`stockAssets.ts`, `stockAssetData.ts`): the reachability walk reads the
    feature-shot map from the bundle's `infoShots`, at boot and at build alike, so a symbol only
    a replaced default pictured is skipped, and kept again once the default is the symbol.
    `infoShots` joined `STOCK_DATA_READ_ELSEWHERE` (its keys are not asset names).
  - **`/config`** (`GameInfoSection.svelte`, `InfoImagePicker.svelte`, `gameInfoDoc.ts`,
    `infoPictures.ts`): the row and the preview resolve with the project's captures; a defaulted
    rule is tagged _default_ + _captured_; reset returns to the capture, the bin stores
    `{ kind: 'none' }`; the Images tab tags captures; the card has the **Use captured pictures**
    switch (`setInfoAutoShots`) with its tooltip and a count. Every setter takes the shots and
    reads the generator off plain copies, never the live `$state` doc.
  - **Delete rule:** `DELETE /api/game-config/info-shots` also answers 409 `in_use` for a
    captured shot a shown rule of the saved config defaults to, and the picker offers no bin on
    it.
  - **Seam for the capture button:** `GameInfoSection`'s optional `captureControls` snippet,
    rendered at the end of the switch row. `/config`'s `+page.svelte` passes none today.
  - **Guards:** `scripts/verify-game-info.mts` section 10; `check:game-info-shots` section 8 (the
    exporter and the game derive the same map; 119 checks); `check:game-info-config` sections
    9–11 (the live Hold and Win doc with a live `$state` image list; every exported setter
    listed); `check:game-info-harvest` (a shot on every rule moves no string);
    `stockAssets.fixture.ts`. Reverting the switch, the `source` test, the exporter's `block` or
    the delete rule each fails one of them.
  - **Verified:** those gates and `pnpm check:info-figures`; with no feature shots the resolver
    answers as it did before, compared against the previous `gameInfo.ts` over 60 config and
    context cases; `check:svelte` at its baselines (`apps/lines` 145, `apps/launcher-api` 44);
    the Game info card in a throwaway harness (Chromium, a Hold and Win doc, two captures and one
    upload: tags, bin, reset, the switch off and on, the Images tab); and the dev game booted on
    a bundle whose index names a captured shot for SCATTER and FREE SPINS AWARD: both draw it
    large and above, the two files are fetched only when the page opens, and an author's pick,
    `autoShots: false`, an index with no `block` and no index each draw the symbols with no
    image request.
  - **Not verified:** a real capture writing the index; the signed-in `/config` against real R2;
    a real Publish → bake → pull with a `block`-carrying index, online or desktop; an authored
    info screen (`infoRuleBlock`) showing a defaulted shot.
  - **Republish:** yes, runtime — `infoManifest.ts`, `stockAssets.ts` and `stockAssetData.ts`
    changed; the runtime-bytes manifests are re-recorded in the same branch.

- 2026-12-07 — **Game info pages Phase 6A, the launcher half: a rule's picture can be an image
  file** (`docs/design/game-info-pages.md` §8.1; same branch; the schema is `game-config`'s
  `{ kind: 'image', key }`, the runtime half is [engine.md](engine.md)). How to use it:
  [tools/game-config](../tools/game-config.md) "Game info", the **Images** tab. ⏳ Built and
  fixture-checked; not run against real R2 or in a published game (see _Not verified_).
  - **Storage** (`infoShotsStorage.ts`, `projectPaths.ts`): `<client>/<project>/info-shots/<key>`
    and `…/info-shots/index.json` = `{ version: 1, shots: { [key]: { w, h, bytes, source, … } } }`.
    The index is shared, so every write is an ETag compare-and-swap, re-read and retried
    (`updateInfoShots`); a missing index is created and a corrupt one replaced, on opposite
    preconditions. `source` is `upload` here; `capture` and its `block` / `scenario` / `screen` /
    `capturedAt` / `basis` are read and kept for Phase 6B, which writes them.
  - **Upload checks** (`infoShotImage.ts`, pure): the type is the file's magic bytes, never its
    name or the browser's type; the pixel size is read off the header (PNG `IHDR`, JPEG `SOFn`
    with the EXIF quarter-turn applied, WebP `VP8 ` / `VP8L` / `VP8X`). Refused with a reason:
    empty, over `INFO_IMAGE_MAX_BYTES`, not PNG / WebP / JPEG, animated (APNG, animated WebP),
    longer edge over `INFO_IMAGE_MAX_EDGE`, a 25th image. The key is made on the server from the
    file name's stem and the detected type, numbered past a taken one, written create-only;
    `auto-` is kept for 6B's captures, so an upload never takes a key a capture rewrites.
  - **Endpoints** (session + Game Config access + project scope, all `no-store`):
    `GET / POST / DELETE /api/game-config/info-shots?project=` (POST is multipart `file`; DELETE
    takes `&key=`) and `GET /api/game-config/info-shots/file?project=&key=` for the thumbnails.
    A refusal is `{ error, message }` at 400 / 404 / 409 / 413 / 415; a lost index race is the
    JSON 409 of `conflictResponse`. **Delete is refused (409 `in_use`) while a rule the SAVED game
    info shows pictures the key** (`gameInfoImageRefs`); a hidden rule does not hold it.
  - **Ship chain (rule 8):** exporter `infoShots` (`infoShotsExport.ts`, last in `EXPORTERS`)
    copies only the images the saved game info's SHOWN rules use to `deploy/info-shots/<key>` and
    writes `deploy/info-shots/index.json` = `{ [key]: { w, h } }`; with no image picture it writes
    nothing and prunes the subtree. `bakeExports.mjs` (policy `optional`) and
    `bake-editor-doc.mjs` embed the index as the bundle's `infoShots`; `RuntimeBundle.infoShots`
    carries the same for an online game; both omit the field when empty, so a game with no image
    picture is byte-identical. `info-shots` joined `GENERATED_SUBTREES`, so the version snapshot
    and the pull carry the files. An image the saved config names but the project lacks is a
    warning on the export and on the bake, never a failure.
  - **`/config`** (`InfoImagePicker.svelte`, `GameInfoSection.svelte`, `InfoPicture.svelte`,
    `infoPictures.ts`): the picker's third tab; the page load reads the image list beside its
    other reads (`null` when unreadable — the tab then says so and offers a re-read, and no
    missing-image warning is raised on a list nobody read). `pageIssues` adds
    `unknownInfoImages`, so a rule naming an image the project lacks warns in its card and on
    the server load. The preview sizes an image with the game's own `infoImageBox` /
    `fitInfoImage` on the layout picked under it (`infoImagePreviewSize`).
  - **Fix found on the way:** `setBlockPictureLayout` compared a new size / side against the
    symbol defaults whatever the picture, so _Medium_ or _Left_ could never be stored for an
    image (they read as "the default" and were dropped, leaving _Large_ / _Above_). It now asks
    `infoPictureLayout` with the block's picture.
  - **Guards:** new `check:game-info-shots` (104 checks over an in-memory R2 with ETags: header
    parsing against `sharp`'s own reading of generated files, each refusal, key derivation, two
    uploads racing on the index, a corrupt index, the 24 limit, delete rules, the export with
    and without image pictures, `versionFiles`); `check:game-info-config` §9–§11 (the tab's
    wiring, the setters on a live doc, the missing-image warning, the preview's sizes);
    `check:exporter-registry` §7 (route → deploy → bundle → bake); the two routes in
    `check:launcher-gates`. All chained from `pnpm check:game-info`.
  - **Verified:** those gates; `check:svelte` at its baseline (44); and the Game info card in
    Chromium through a throwaway harness with the endpoints mocked by the real checks
    (`checkInfoShot`, `infoShotKeyFor`): two uploads, pick one, the preview on Desktop / Portrait
    and at Medium / Left, delete an unused image (confirm, then gone), an oversized file refused
    by name with the server's reason, a delete refused, a missing image's dashed box and amber
    warning, an unread list.
  - **Not verified:** the signed-in page against real R2 (a real multipart upload through
    `adapter-node`, the thumbnail route, a real delete); a real Publish → bake → pull carrying
    the files; the game drawing the image (the runtime half). Owner check: upload a screenshot
    on a project, give a rule that picture, Save, Publish, open INFO in the game.
  - **Open:** (a) a `setup` duplicate of a project (`projectDuplicate.ts` `SETUP_SUBFOLDERS`)
    copies its config but not `info-shots/` (a `full` one copies both), so a copied rule's image
    warns "not found" until one is uploaded — right for a reskin, whose screenshots are of the
    old art, but not decided; (b) the preview repeats two
    shares the coded page states inline in `InfoOverlay.svelte` (the list's top, 15%, and the
    rules column, 80%) — they move to `engine-layout` when that page next changes; (c)
    `buildBreakdown` counts `info-shots` under _other_; (d) `IconButton` has no upload glyph, so
    the upload is the **+** icon.

- 2026-12-07 — **Partner RGS card, read-only.** `/config` shows the project's partner launch (profile,
  partner game ID, delivery alias, player) from `projects.partner_launch`, plus the
  `partnerRgsRefusal` reason for a game that cannot launch there, with a link to Game Maker, which
  stays its only editor. It answers "does editing it in Game Maker reach the config?": it is not in
  the config at all, and is read at every ▶ Partner click (no Publish). `PartnerRgsSection.svelte`;
  data from `+page.server.ts` (`ConfigPartnerView`).
- 2026-12-07 — **Fix: on a game with a Hold and Win bonus, the Game info picture bin (and size,
  side, reword, reorder, add rule, rename page) did nothing** (owner-reported; same branch;
  launcher only, no republish). The section draws from `$state.snapshot(doc)`, but the setters in
  `gameInfoDoc.ts` are handed the live `$state` proxy and read the generator off it
  (`generatedBlock`, `infoPageRows`). With a pots overlay the generator reaches
  `structuredClone` (`coinOverlay.ts` `triggerHalfFor`), which throws `DataCloneError` on a
  proxy, so the click handler died: on EVERY rule of that game, not only the Hold and Win one.
  The select still showed the new size because the browser had changed it; nothing was stored.
  - **Fix:** no setter hands `doc` to the generator: they read through `rowsOf` (a plain copy
    into `infoPageRows`) or `generatedBlock` (a plain copy into `resolveGameInfo`). `game-config`
    is unchanged (the runtime passes plain docs).
  - **Guard:** `check-game-info-config.ts` section 10 runs every exported setter on a live doc of
    the Book of Thermopylae preset + `addHoldAndWinBonus(…, 'pots')`, each asserting no throw, the
    row it changed and a save-stable doc; it asserts first that the generator does throw on that
    proxy, and last that no exported setter was left out (a new setter fails the gate until it
    joins). Run against the unfixed file it fails on the first `setBlockPicture`. 101 checks.
  - **Elsewhere in `/config`:** every other call of a `game-config` function that clones
    (`addRespinMode`, `removePotsOverlay`, `symbolUses`, `zeroPotsRefusal`, `validateGameConfigDoc`
    through `pageIssues`, …) already takes the page's `snapshot`; none passes the live doc.
  - **Verified:** the fixture; and real clicks in Chromium through the throwaway harness on that
    doc: with the unfixed setters the bin, the size menu and Reword stored nothing and raised
    `DataCloneError`; with the fix the size is stored, the bin stores `{ kind: 'none' }` and the
    row reads "No picture", reset brings the default back, the reword is stored with its basis,
    and a rule can be added. ⏳ Not verified on the owner's project (signed-in page).

- 2026-12-07 — **`/config` Game info: a Page right field per layout** (same branch; launcher only,
  no republish; the schema is the entry below). How to use it:
  [tools/game-config](../tools/game-config.md) "Game info".
  - **Row** (`GameInfoSection.svelte`): Page bottom and Page right are two rows of ONE list
    (`PAGE_EDGES`: label, `info.theme` key, defaults, limit, clamp, setter, InfoTip text), so the
    two cannot drift: grey placeholder = the layout's default, drafted while typed, clamped on
    commit, reset icon when filled, focusing a field picks that layout in the frame. Each row's
    validator issues (`info.theme.bottom.*` / `info.theme.right.*`) show under its own row; the
    opacity issue shows under the colours.
  - **Setter** (`gameInfoDoc.ts`): `setInfoPageRight(doc, kind, value)`, sharing `setPageEdge`
    with `setInfoPageBottom` — a value equal to the layout's default stores nothing; 0 on
    landscape (default 227) is an authored value, "no right edge". `InfoThemeKey` excludes `right`.
  - **Helpers** (`infoPictures.ts`): `infoPageRightLimit` / `clampInfoPageRight` over
    `infoPageRightMax`; `infoPageFrame` returns `right` and `sideShare` beside `bottom` and
    `hudShare`; `infoPageFrameCaption` is the frame's one line ("Stops 297 px above the bottom and
    227 px left of the right edge of 1920 × 1080"; the right edge is named only when > 0).
  - **Preview**: the frame draws a second dashed strip on the right when the layout has a right
    edge, and the preview pane's page (its dim and its scroll) stops at the same share of its
    width for the layout tab selected.
  - **Verified:** `check:game-info-config` (67 checks; new: the setter, the limit and clamp, the
    frame and caption, a pasted over-limit value reported and not rewritten, the row's wiring;
    four of them mutation-tested), `pnpm check:game-info`, `check:game-config-family`,
    `check:svelte --only apps/launcher-api` at 44, `check:undefined-names`, eslint + prettier,
    launcher build. In Chromium through the throwaway harness (Book of Thermopylae preset):
    placeholders 0 / 227 / 0 / 0 and limits 768 / 768 / 768 / 432; Landscape default draws the
    page 282 of 320 px wide and a side strip in the frame; 480 typed is stored and drawn; 227
    typed stores nothing; 5000 becomes 768 (432 on portrait); 0 on landscape is stored and
    removes the strip; a pasted 900 is reported under the Page right row and left as stored.
    ⏳ Not verified: the signed-in page and a save; a game with a custom layout profile (the
    frame and the limits use the default reference boxes, as the validator does).

- 2026-12-07 — **`info.theme.right`: the info page stops left of a side HUD column** (`gameInfo.ts`;
  branch `claude/fervent-feynman-frak4r`; `docs/design/game-info-pages.md` §7, §7.1 "Theme, the
  right edge"; runtime half in [engine.md](engine.md)). Schema twin of `info.theme.bottom`:
  `right?: Partial<Record<InfoLayoutKind, number>>`, design px in from the right edge of the
  layout's box where the page, its dim and its controls stop; 0 = no right edge.
  - **Default** `INFO_PAGE_DEFAULT_RIGHT` = **0 / 227 / 0 / 0** (desktop / landscape / tablet /
    portrait) = `INFO_STOCK_HUD_SIDE` (0 / 203 / 0 / 0) + `INFO_PAGE_HUD_MARGIN` (24) where there is
    a column. Measured as the tops were (lines dev game, stock config, drawn bounds): the landscape
    AUTO SPIN / BET / TURBO column's left edge is 202.5 design px in from the standard box's right
    edge at 844×390, 932×380, 640×470 and 740×480 alike — the column lives in the standard box,
    centred across the window as the page's box is, so the figure does not move with the aspect.
  - **Limit** `infoPageRightMax(kind, width?)`: the page keeps 60% of the layout's width
    (`INFO_PAGE_MIN_WIDTH_SHARE`) — 768 on the 1920-wide boxes, 432 on portrait
    (`INFO_LAYOUT_WIDTH`). `infoPageRight(right, kind, width?)` clamps into 0 – limit; the
    validator errors above it at `info.theme.right.<kind>`; the normalizer keeps a non-negative
    number per known layout, as for `bottom`. `scripts/verify-game-info.mts` pins all of it.
  - `/config`'s field for it is the entry above.

- 2026-12-04 — **The default page bottom clears the whole stock HUD** (`gameInfo.ts`; same branch;
  `docs/design/game-info-pages.md` §7, §7.1 "Theme"; runtime half in [engine.md](engine.md)).
  `INFO_PAGE_DEFAULT_BOTTOM` was the coded bar height + 24 (159 / 189 / 204 / 222), which stopped
  the page above the button row and left the Balance / Win / Bet readouts under the dim. It is now
  `INFO_STOCK_HUD_TOP` + `INFO_PAGE_HUD_MARGIN` (24): **278 / 297 / 362 / 714** for desktop /
  landscape / tablet / portrait, each inside `infoPageBottomMax(kind)` (540 / 540 / 900 / 900).
  - **The tops are measured, not derived** (254 / 273 / 338 / 690): `game-config` cannot import the
    HUD, and its geometry is inline in `components-ui-pixi`'s four `Layout*.svelte`. Measured on the
    lines dev game, stock config: the drawn bounds of every HUD element, the highest edge in design
    px up from the standard layout's foot — the readout boxes on desktop (253.5) and tablet (337.5),
    the MENU / BUY BONUS / − / + row on landscape (272.5), the Win readout on portrait (690).
    `scripts/verify-game-info.mts` pins the tops, the margin and the four defaults; ⏳ nothing ties
    them to the layout files, so a moved coded HUD means re-measuring.
  - **Landscape's AUTO SPIN / BET / TURBO column** beside the board reaches 740 design px, past the
    540 a landscape bottom may be, so no bottom clears it (cleared 2026-12-07 above by a right
    edge instead).
  - **One source still.** `/config` reads the constant symbolically — the field's placeholder, the
    "engine default" label, `setInfoPageBottom` dropping a typed default, the preview's HUD share —
    so it shows the new figures with no change (`check:game-info-config` re-run, green). A doc that
    stored the OLD default as a figure (e.g. `desktop: 159`) keeps it: it is an authored value now.

- 2026-12-04 — **Game info schema, review fixes** (`gameInfo.ts`; same branch; runtime half and the
  round lock in [engine.md](engine.md); `docs/design/game-info-pages.md` §7.1).
  - **Default pictures.** When the scatter is the free spins trigger, only SCATTER pictures it;
    AWARD and RETRIGGER carry none (they repeated the same symbol). The free spins trigger,
    expanding / growing wild and POTS pictures no longer need the symbol in the in-play set (as
    their `icon` before pictures): a pot token is on no strip, and the set is narrower than the
    config under a spins mode or a server declaration. WILD, SCATTER, EXPANDING SYMBOL and the Hold
    and Win coin are still pictured only when dealt.
  - **Page bottom limit per layout.** `infoPageBottomMax(kind, height?)`: the page keeps half of the
    layout's height (`INFO_PAGE_MIN_SHARE`) and none goes past `INFO_PAGE_BOTTOM_MAX` (900) — 540 on
    desktop / landscape, 900 on tablet / portrait (`INFO_LAYOUT_HEIGHT` mirrors the default
    profile's boxes). The validator errors above it, and `infoPageBottom(bottom, kind, height?)`
    clamps the value every surface reads into 0 – that limit (`/config`'s
    `infoPageBottomLimit(kind)` reads it too).
  - **Normalizer.** `backgroundAlpha` is clamped into 0–1 (the validator's range error now only
    fires on a doc that was never normalized, e.g. the unsaved one a setter just wrote); a stored
    picture that is unusable (unknown kind, empty id / key) falls back to the old `icon`.
  - **Only what is shown ships.** `gameInfoArtRefs(doc)` and `gameInfoPictureSymbols(doc)` read the
    pages resolved under `HARVEST_INFO_CTX` and take the whole doc: a hidden block's or hidden
    page's picture and an override no generated block answers are left out. The unknown-symbol
    warning uses an own-property check (`toString` is not a symbol).
  - **Guard:** `scripts/verify-game-info.mts` (135 checks), `stockAssets.fixture.ts`.

- 2026-12-04 — **Game info `/config` half, review follow-up** (same branch; launcher only, no
  republish).
  - **Rig stills** (`RigStills.svelte`, `SymbolRigPreview.svelte`): a preview's callbacks are tied
    to the rig it was mounted for (a keyed block, not a read of "the next rig" at call time), and a
    still is decided once, so a late answer from a preview that outlived its turn can neither be
    read off the next rig's canvas nor blank a rig already drawn. `SymbolRigPreview` drops (and
    disposes) a load that finishes after it was destroyed. The 20 s give-up clock stops while the
    tab is hidden and starts over when it is shown: a background tab gets no animation frames, and
    that used to time every rig out into an id chip for good.
  - **Frame index** (`GameInfoSection.svelte`): `Promise.allSettled` over the sheets, so one
    unreadable sheet no longer leaves every thumbnail loading; the index is built from the sheets
    that did load.
  - **Opacity**: the slider drafts while dragged (the preview and the frame follow the draft) and
    writes the doc once on `change`, like the text fields — not once per pixel of drag.
  - **A default stores nothing, here too**: `setInfoBackgroundAlpha` and `setInfoPageBottom` drop a
    value equal to the engine's (0.92; the layout's own `INFO_PAGE_DEFAULT_BOTTOM`).
  - **Page bottom**: a typed figure is clamped on commit (`infoPictures.ts` `clampInfoPageBottom`,
    0 to `infoPageBottomLimit(kind)`, which is `game-config`'s per-layout `infoPageBottomMax(kind)`:
    540 on desktop and landscape, 900 on tablet and portrait). A stored value over the limit (a pasted config)
    is reported, never rewritten.
  - **`symbolArt`** (`+page.server.ts`): the symbols doc and the published defaults are read beside
    the page's other listings (chained off the config read, slots only), not after them.
  - **`/symbols`** builds its frame index with `spriteIndexOf`; its
    `svelte/prefer-svelte-reactivity` count in the root `eslint-suppressions.json` dropped 4 → 2.
  - **Verified:** `check:game-info-config` (57 checks; new: a default opacity / bottom stores
    nothing, the clamp, no doc write on input, `allSettled`, `/symbols` on `spriteIndexOf`; the
    out-of-range opacity check now passes whether the schema reports it or clamps it), the
    gates of the entry below, and the same throwaway harness in Chromium: the card re-rendered; a
    slider drag moves the readout, the preview and the frame with nothing stored until `change`;
    92% and a layout's own bottom store nothing; 950 typed becomes 900 and -20 becomes 0; with one
    project sheet's read aborted the other thumbnails still draw; with the tab reported hidden and
    a rig read left hanging, the rig is still loading after 23 s, is given up on 20 s after the
    tab is shown, and the next rig is then drawn. ⏳ Not exercised: a late callback from a preview
    that outlived its turn, and a load finishing after destroy (neither can be staged reliably;
    both are guards read off the code), and a real background tab (`document.hidden` was faked).
- 2026-12-04 — **Game info pages Phase 5, the `/config` half: a picture per rule, the page look,
  the page bottom** (`docs/design/game-info-pages.md` §3, §7; branch
  `claude/fervent-feynman-frak4r`). How to use it: [tools/game-config](../tools/game-config.md)
  "Game info". Launcher only — the runtime half is the entry below and [engine.md](engine.md); no
  republish for this half.
  - **Picture per rule** (`GameInfoSection.svelte`, generated and author rules): the symbol-id
    dropdown is a picture row — a button with the picture's thumbnail and name (_default_ tag for
    the generated one, _No picture_), size and side menus while the rule has a picture, a bin
    (`{ kind: 'none' }`) and a reset (shown when a default exists and is not showing). The button
    opens a picker with two sources: **Symbols** (every dictionary symbol as a thumbnail) and
    **Art** (the shared `RegionPicker`, `scoped`, over `data.pickSheets` — the list `/config`
    already loads for card graphics; its × is the default).
  - **Thumbnails** (`InfoPicture.svelte`): an art picture or a sprite symbol goes through Invisible
    Symbols' `SymbolSpritePreview` over a frame index of the project's sheets, then the engine's
    built-in ones, read when the card's body is on screen (a folded card reads nothing). A rig
    symbol is a still: `RigStills.svelte` draws each wanted (bundle, animation) once through ONE
    hidden `SymbolRigPreview` and keeps the image, so the picker never opens a WebGL context per
    tile (the ~16-context cap); `SymbolRigPreview` gained an optional `onFailed`. A symbol with no
    static art, a flipbook static (the game's `infoManifest` draws only a sprite or a rig) or a
    rig that cannot be read shows its id in a dashed box.
  - **Symbol art** (`+page.server.ts` `symbolArt`, slots only — two more reads: the symbols doc and
    the published symbol defaults, a failed read ⇒ ids): `infoPictures.ts` `infoSymbolArt` = the
    symbols doc's `static` cell over the published defaults, else the kind's committed ones, a
    default rig by its `previewKey` — the rule `/symbols` `effectiveCell` and the Scene Editor's
    reel preview follow.
  - **Page look**: the theme row has Heading and Background colours beside Title / Text / Accent
    (each shows the colour the game falls back to; opening a picker and closing it unchanged stores
    nothing) and an Opacity slider (0–100%). A second row, **Page bottom**, has one number field
    per `INFO_LAYOUT_KINDS` entry (placeholder `INFO_PAGE_DEFAULT_BOTTOM`, reset icon, InfoTip),
    buffered like the text fields. `info.theme` issues (opacity range, a bottom over 900) show
    under the rows; a rule's picture issues show on its card — an author rule's too
    (`infoCustomBlockIssues`: the validator names it by its `custom` index).
  - **Preview**: pictures at their size and side (`infoPictureBox`, `INFO_PICTURE_SCALE`), heading
    colour, the background colour and opacity over a chequered stand-in for the game
    (`infoDimCss`), and under it a frame of one layout's default reference screen
    (`DEFAULT_LAYOUT_PROFILE`) with the page above the HUD strip (`infoPageFrame`); the layout is
    picked on the frame or by focusing a bottom field.
  - **`symbols/spriteIndex.ts`** `spriteIndexOf` — the frame index as a pure function (first sheet
    wins; manifest-scoped, source-scoped, bare and unique-stem keys). `/symbols/+page.svelte`
    builds its index with it too (review follow-up below).
  - **Verified:** `check:game-info-config` (51 checks; new: symbol art, rig refs, picture state and
    name, picture boxes, an author rule's issues, colours, dim, opacity, page frame, the frame
    index, wiring), `pnpm check:game-info`, `check:game-config-family` (580),
    `check:svelte --only apps/launcher-api` at baseline 44, `check:undefined-names`, eslint +
    prettier on changed files, `pnpm --filter launcher-api build`. In Chromium (DPR 2) through a throwaway Vite harness
    mounting the real `GameInfoSection` on the Book of Thermopylae preset — not the signed-in page,
    which needs a DB; the project's two atlases were MOCKED from the engine's vendored sheets and
    one symbol's static was pointed at the vendored `reelhouse` rig: pick a symbol, pick an atlas
    region, size / side, remove, reset, a rule with no default, an author rule, heading and
    background colours, opacity, page bottoms, the four validation messages, read-only; no console
    error. The signed-in page, a real project's atlases and rigs, and a save are owner-verify-owed.
  - **Gaps:** rig thumbnails need `/api/editor/rig`, which is gated to the Editor tool only (every
    role with Game Config has it today; a user granted Game Config alone sees ids). A rig whose
    static animation is invisible at its first frame gives an empty still. The frame uses the
    default reference screens, not a project's authored layout profile.

- 2026-12-04 — **Game info pages Phase 5 schema: pictures, page height, colours**
  (`docs/design/game-info-pages.md` §7.1; branch `claude/fervent-feynman-frak4r`; runtime half in
  [engine.md](engine.md)).
  - **`gameInfo.ts`:** a block's `icon` (symbol id) is now `picture` — `{ kind: 'symbol', id }` |
    `{ kind: 'art', key: '<manifest>::<region>' }`, and `{ kind: 'none' }` on an override to remove
    a default — with `pictureSize` (small / medium / large) and `pictureSide` (left / right /
    above) on overrides and author blocks. An old doc's `icon: 'S'` normalizes to the symbol
    picture. Generated blocks get default pictures (wild, scatter, the trigger on FREE SPINS /
    AWARD / RETRIGGER, the expanding symbol or the book, expanding / growing wild, a coin on Hold
    and Win, the pot's symbol; which of them need the symbol dealt: the review-fix entry above). `info.theme` gains `headingColor`,
    `backgroundColor`, `backgroundAlpha` and `bottom` per coded layout kind (`INFO_LAYOUT_KINDS`;
    defaults `INFO_PAGE_DEFAULT_BOTTOM`). Validator: alpha outside 0–1, a bottom over the layout's limit, an art
    key that names no manifest (errors); a symbol picture naming no symbol (warning). Helpers:
    `infoPictureLayout`, `infoPageBottom`, `parseInfoArtKey`, `gameInfoArtRefs`.
  - **`/config` (`gameInfoDoc.ts`):** `setBlockIcon` → `setBlockPicture` + `setBlockPictureLayout`;
    new `setInfoBackgroundAlpha`, `setInfoPageBottom`; `setInfoTheme` takes `headingColor` /
    `backgroundColor`; `InfoBlockRow` has `picture` / `generatedPicture` / `pictureSize` /
    `pictureSide`. The UI for all of it is the entry above.
  - Gates: `check:game-info` §8 (pictures, theme, validator, migration), `check:game-info-config`
    (the new setters), `check:game-info-art` (rule 8 through the real exporter); harvest unchanged
    (pictures carry no text).

- 2026-12-01 — **Game info pages: code-review fixes** (`docs/design/game-info-pages.md`; branch
  `claude/fervent-feynman-frak4r`). Ships in the runtime (engine status has the runtime half).
  - **`gameInfo.ts`:** default page order paytable → rules → author pages → paylines (INFO opens on
    the rules again). WILD keeps the legacy "…winning lines" copy on a lines game and says
    "…winning combinations" (`WILD_COMBINATIONS_BODY`) on ways / cluster / scatter / match3. The
    retrigger sentence is left out when the free spins draw an expanding symbol and no retrigger
    table is authored: that may be an un-migrated Book-of game (+10, `BOOK_FREE_SPINS_DEFAULTS`)
    and the kind is not in the doc; the migration writes the table, so a migrated game states it.
    `ctx.waysCount` (the runtime's reconciled count) beats the doc's `numRows`. Jackpots: all fixed
    `MINI 15×, MAJOR 50× the total bet.`; mixed `MINI 15× the total bet, GRAND progressive.`; all
    progressive `Progressive jackpots: MINI, GRAND.` A `collectorsOnly` Hold and Win says only
    collectors stay and the rest clears each respin. New exports `lineWinsCopy`,
    `gameInfoLineCounts`, `WILD_COMBINATIONS_BODY`.
  - **Harvest:** `harvestGameInfoText` adds the LINE WINS sentence for every line count the config
    can show (base + each lines spins mode). A count only the server declares cannot be harvested.
  - **`/config` Game info:** text fields keep a local draft and write on change (blur / Enter), so
    clearing a reword no longer snaps it back or closes it mid-edit; a block's issues match its own
    path only (`infoBlockIssues` — `freeSpins` no longer shows `freeSpins.award`'s); an override on
    a block the game no longer generates is listed as an **orphaned override** with a Remove
    (`InfoPageRow.orphans`, `removeBlockOverride`).
  - **Gates:** `check:game-info` (order, custom page placement, wild copy per kind, ways ctx, line
    counts, Book-of retrigger, jackpot and stickiness sentences; parity as fixed expected blocks),
    `check:game-info-harvest` (spins-mode line count), `check:game-info-config` (order, orphans,
    dotted ids, buffered fields).

- 2026-12-01 — **Game info pages, Phase 3: the Game info card in `/config`**
  (`docs/design/game-info-pages.md` §3). How to use it: [tools/game-config](../tools/game-config.md)
  "Game info". Launcher only — no runtime change, no republish.
  - **`config/GameInfoSection.svelte`** (slots: shown where `paylines` is) — a `SectionCard` in the
    `EditorPreviewLayout` arrangement (inventory §22): the page list (drag or ↑/↓ → `info.order`,
    hide, ＋ rules page), the selected page (rename, hide, delete an author page; the math pages
    rename/hide/reorder only), one card per rule from `resolveGameInfo(doc, HARVEST_INFO_CTX)` with
    hidden pages and blocks still listed in place (tags operator / custom / hidden / stale; generated
    text read-only; Reword opens heading/body; Accept new text / Revert on a stale wording; hide,
    disabled with an InfoTip for `REQUIRED_INFO_BLOCKS`; icon from the symbol dictionary by id — the
    page has no symbol-art helper; drag or ↑/↓ → `blockOrder`; ＋ Rule / bin), the theme row (font,
    three `ColorField`s with a reset) and a live preview through the real resolver (every operator
    figure on). Validator issues under `info` show on their rule, their page, or above the list.
  - **`config/gameInfoDoc.ts`** — the pure view (`infoPageRows`: generated text, reword, hidden,
    required, operator = absent under an all-gates-off context, stale = `basis` ≠
    `gameInfoBasis(generated)`) and setters. Every setter edits a JSON copy of `doc.info` and stores
    `normalizeGameInfoConfig` of it (deleting `info` when empty), so a default order, an unchanged
    title or wording, a cleared colour store nothing. A reword's first edit records `basis`; later
    edits keep it, so only Accept moves it. A blank author-rule body or page title is not written
    (the normalizer would drop the block or page).
  - **Fonts:** `+page.server.ts` lists the renderable catalog's **web** fonts by CSS family
    (`loadRenderableFonts`, the list `fontExport` ships) — the coded overlay draws `<Text>`, which a
    bitmap font cannot; no new endpoint (`/api/editor/fonts` is editor-gated).
  - `IconButton` gains `translate` (the header's link to `/localization?project=`, a full
    navigation so the unsaved-work guard asks).
  - **Verified:** new `check:game-info-config` (26 checks, setters on a live `$state` doc, run by
    the root `pnpm check:game-info`), `check:game-info` green, `check:svelte --only
apps/launcher-api` at baseline 44, eslint + prettier on changed files, `pnpm --filter
launcher-api build`. In Chromium through a Vite harness mounting the real `GameInfoSection` on
    the Book of Thermopylae preset (not the signed-in page — the launcher needs a DB session):
    reword → figure moved → stale → Accept new text, hide (MAX WIN's hide disabled), ↑/↓ and drag
    reorder, custom rule with an icon, font, custom page, paytable page; no console error. The
    signed-in `/config` page and a real save are owner-verify-owed.
- 2026-12-01 — **Game info pages, Phase 1: the content model, generated from the config**
  (`docs/design/game-info-pages.md`; owner: the rules page must describe the game it is on, be
  editable in `/config` and reach `/localization`). Nothing a player sees changes yet — the runtime,
  `infoManifest` and `/config` UI are untouched; runtime bytes verified unchanged
  (`check:runtime-bytes --only lines`).
  - **`game-config` `src/gameInfo.ts`** (node-loadable, exported from the index):
    `resolveGameInfo(doc, ctx)` → `{ sections, theme }` — pages `paytable`, `paylines` (lines with
    paylines), `rules`, then the author's pages. The rules blocks, each only when the config has the
    feature: `wild`, `expandingWilds`, `growingWild` (pattern + 1-based reels, free-spin reels when
    they differ), `scatter`, `freeSpins` (a departing trigger, as today), `freeSpins.award`,
    `freeSpins.retrigger` (from `describeFreeSpinsAwards`, random ranges), `expandingSymbol`,
    `expandingSymbol.minReels`, `cascade`, `holdAndWin.<mode>` (trigger count / pattern / random
    start, respins and reset, cap, stickiness, board end, jackpots), `pots` (`resolveMeters`),
    `buyFeature` (not under `disabledBuyFeature`), `ante`, `howWinsPay` (lines keeps PAYLINES & BET
    - a new `lineWins`; ways count/direction/minKind; cluster `minCluster` + adjacency; scatter
      `minCount`; match-3 `minRun`), `betting` (non-lines), `maxWin` (when `max_win > 0`), `rtp`,
      `buyRtp`, `anteRtp`, `betRange`, `creditValue` (operator gates via `infoPageFigures`, as today),
      `malfunction` (always, last). Arcade and card docs get only the figures and malfunction.
      `ctx` = operator gates + `formatNumber` + formatted bet range / credit value + the server's
      in-play set; `HARVEST_INFO_CTX` is the most permissive one.
  - **Parity:** the copy of the blocks the page already had is `LEGACY_INFO_COPY`, a literal copy of
    `engine-layout`'s `UI_INFO_RULES` & co. (engine-layout depends on game-config, so it cannot be
    imported the other way; Phase 2 flips engine-layout to import it). Those blocks keep their figure
    beside the heading (`GameInfoBlock.figure`), so their translations still match; new blocks inline
    their figures as plain digits (a locale-formatted number would be a key no catalog holds). A
    lines doc with no `info` resolves to today's `infoRulesWithFigures` page — same headings, bodies,
    figures and order — plus `freeSpins.award`, `freeSpins.retrigger`, `lineWins` and `malfunction`
    (the Book of Thermopylae preset also gains `expandingSymbol.minReels` and `buyFeature`). Two
    deliberate departures, for docs no current game is: no SCATTER block when no scatter is dealt,
    and no MAX WIN block when the base mode states no cap.
  - **`GameConfigDoc.info`** (`GameInfoConfig`, sparse): page `order`, per page `hidden` / `title`,
    and on rules pages per-block `hidden` / `heading` / `body` / `icon` / `basis`, `blockOrder`,
    `custom` blocks; `customSections`; `theme` (font, three hex colours). `normalizeGameInfoConfig`
    drops junk, keeps copy exact (source-as-key), gives the math pages only `hidden`/`title`, and
    keeps `basis` only beside a reword. **Carried past the core normalizer** (`withGameInfo` in the
    launcher's `withStoredBlocks`, the Testing precedent) and validated in `prepareGameConfigDoc`
    (`validateGameInfo`), because `normalizeGameConfigDoc`/`validateGameConfigDoc` ship in every
    runtime; Phase 2 moves them in. The validator refuses hiding `maxWin`, `rtp`, `malfunction` or
    the rules page (the resolver shows them anyway), and warns on a stale override (`basis` ≠ the
    block's regenerated `gameInfoBasis`), an override of a block the game does not generate, and a
    page it does not have.
  - **Localization:** `harvestGameInfoText(doc)` (`localizationHarvest.ts`, section "Game info", id
    `__gameInfo`, origin `gameConfig`), wired into `harvestProjectSections` after the card text and
    before `harvestUiText` — so rows it shares with the coded rules copy keep the `uiText` origin
    (reconcile stamps the last section listing a key). Every project now lists its generated rules,
    since the resolved config falls back to the template default.
  - **Not derivable from the config** (not generated): a spins bonus mode's rules (no copy model for
    `spins` modes yet), Hold and Win specials (collector / multiplier / payer / mystery / add-respins
    / upgrade) and coin values, the Book-of retrigger default for an un-migrated `bookOf` project
    (the doc does not carry its kind; migrated docs store +10), and the bet-per-way stake of a ways
    game (the BET block only states the total bet).
  - **Verified:** new gate `pnpm check:game-info` (in Lint beside `check:info-figures`):
    `scripts/verify-game-info.mts` (90 checks — legacy copy equality, parity under every option and
    operator gate, each kind's and feature's block, overrides, normalizer, stale, required) +
    `apps/launcher-api/scripts/check-game-info-harvest.ts` (11). Green: `check:info-figures`,
    `check:freespins`, `check:expanding-symbol`, `game-config-spike doc`, `check:card-family`,
    `localizationHarvest.fixture.ts`, `check:svelte --only apps/launcher-api` (baseline 44),
    `check:undefined-names`, `check:runtime-bytes --only lines`, eslint + prettier on changed files.
    No runtime republish needed.
- 2026-11-30 — **Win chance adds line wins, not bonus triggers** (owner: with the boost on, a game
  hit its collector bonus all the time and barely ever a line). The first cut kept the first redeal
  that paid ANYTHING, a feature trigger included, so every extra deal was another try at the bonus
  and the trigger rate rose with N (lines 2.2% → 10% at ×10; scatter 2.2% → 16.8%, which was most of
  its "gain"). Now (`boostedBase` in `mock-rgs-server.mjs`, `boostedDeal` in the book mock) the spin's
  own deal is kept when it pays or triggers, and a redeal is accepted only when it pays a win and does
  NOT trigger; none ⇒ the spin's own deal. Lines at ×10: line wins 12% → 74%, trigger 2.2% → 2.0%.
  `check:win-boost` now measures paying spins and asserts the trigger rate holds (≤ +2 points).
- 2026-11-30 — **Testing: Win chance for the Invisible Test Server** (owner: published slot games on
  the Test Server should win more often while testing, set online only; branch
  `claude/keen-carson-pvlzpf`). Off by default; every project without it is byte-identical.
  - **The field:** `GameConfigDoc.testing.winBoost` (`./testing.ts`: `normalizeWinBoost` rounds and
    clamps to 1..10, `normalizeTesting` stores the block only above 1, `resolveWinBoost`). Nothing in
    the game, the bake, the in-play gate, contract math or RTP reads it; it rides the bundle inertly
    and is read only by the mock contract. **Not in `normalizeGameConfigDoc` or `CONFIG_SECTIONS`**,
    which every runtime bundles (`check:runtime-bytes` caught a first cut that put it there): the
    launcher carries it past the normalizer with `withTesting` (in `withStoredBlocks`, like the 3D
    blocks, and on the snapshot in `mockContractOfBundle`), and the `/config` Testing section shows
    where Paylines shows (slots only).
  - **The chain:** `projectGrid` (`mockContract.ts`) adds `grid.winBoost` last and only when > 1
    (lines/ways/cluster/scatter and book; a book project with only a boost now gets a grid; not the
    Hold and Win engine). It reaches the published contract through the snapshot's config, so players get it on Publish and authoring links on Save. The test server's `validGrid`
    keeps an integer 2..10 and drops anything else; the lines mock gets it through the grid spread,
    the book mock through `makeBookMock`'s opts.
  - **The mocks:** `winBoostOf` / `MAX_WIN_BOOST` in `mock-rgs-server.mjs`. A base spin whose dealt
    board neither pays (`evaluatePayWins`, `evaluateScatters`) nor reaches the trigger count is
    redealt, up to `winBoost` deals; the first paying board is kept, else the last. Not on a bought,
    pots-bought, `FORCE_TRIGGER`, host-feature or `WIN_X` round (book: nor `BIG_WIN`), nor on a free
    spin. The tumble starts from the kept board. ×1 makes no extra draw, so the seeded stream is
    unchanged.
  - **Verified:** new root gate `check:win-boost` (in `check:rgs`): ×1 deals the same answers as no
    option for lines/ways/cluster/scatter/tumbling cluster/book; ×5 raises the seeded base hit rate
    (lines 17.0% → 54.3%, ways 36.0% → 91.3%, cluster 9.7% → 36.0%, scatter 5.7% → 16.0%, book
    42.3% → 95.7%); forced, `WIN_X` and bought rounds deal identically; `validGrid` bounds; `makeMock`
    forwards it for lines and book. `check:mock-contract` (field last, only when on, clamped, book
    alone makes a grid), `check:game-config-family` (580, the Testing heading), `check:rgs`,
    `check:deal-parity`, `check:family-defaults-identity`, `check:bonus-authoring`,
    `check:spins-modes-contract`, `check:game-config-defaults`, `check:card-family`,
    `check:family-tools`, the game-config spike, the test-server fixtures all green; svelte-check for
    launcher-api at baseline (44). **Not verified:** the section in a browser and a boosted game played
    on the hosted Test Server.

- 2026-11-27 — **Symbols named by what the server pays (H / M / L)** (owner: "change the name of our
  symbols to reflect what the server is paying out … dynamic once we read the server"; branch
  `claude/upbeat-rubin-sczhre`). Prompted by Getting Hot, whose shared names read backwards: `L1` paid
  like `H4`, `H5` like the lows, and there was no `L4`. Opt-in per project; every project without it
  maps exactly as before.
  - **The rule** (`tierSymbolNames` in `rgs-translator-eagaming/gameMappings.ts`, one rule for the
    import and the facade): by each line symbol's pay at its longest run, `H` ≥ 40% of the top symbol,
    `M` ≥ 15%, `L` the rest (`PAY_TIER_SHARES`), numbered by pay within a tier, ties in server order.
    Getting Hot: `PIC1–3` → `H1–H3`, `PIC4–5` → `M1–M2`, `PIC6–9` → `L1–L4`.
  - **The field:** `GameConfigDoc.serverSymbolNames` (our name → server name, `./serverSymbolNames.ts`:
    normalize keeps one claim per server name; validate warns on a name with no symbol). It ships in
    the bundle; `engine-game` publishes it as `__IE_SERVER_SYMBOL_NAMES__` before the game
    authenticates (`publishServerSymbolNamesToFacade`), and the facade maps the wire through
    `withServerSymbolNames(detected mapping, names)` instead of the shared table (`activeBase` keeps
    the vocabulary check for the expanding-symbol thresholds). The lines mock contract uses the same
    mapping (`projectLinesMapping` in `mockContract.ts`), so it deals and prices the same symbols.
  - **`/config`:** the server/capture import review has **Name symbols by what the server pays**
    (on, and locked on, once a project has names): server symbol, top pay, a tier picker (H / M / L,
    a hand override renumbers the tier) and `now → new`. Apply renames the symbols everywhere in the
    doc in one pass (`renameSymbols`: keys and exact string values, so a swap cannot chain; refused
    when a new name is a symbol that stays), stores the names, then writes the pay rows. Art already
    in Invisible Symbols under an old name is listed (the endpoint returns `withArt`): it is not moved.
  - **Verified:** `check:paytable` §9 (18 checks: the Getting Hot tiers, override, the project
    mapping, the one-pass rename, normalize), `check:mock-contract` (a renamed lines project deals and
    prices the same server pool), `check:rgs`, `check:mock-wire`, `check:holdandwin(-partner)`,
    `check:resume`, `check:pots-overlay`, `check:wild-rewrite`, `check:match3-wire` green; svelte-check
    at baseline for launcher-api, apps/lines, engine-game. **Not verified:** the dialog in a browser,
    and Getting Hot renamed and played (owed: open `/config` on `getting-hot`, **Import paytable from
    server**, tick the box, Apply, Save, publish, spin).

- 2026-11-26 — **Zone art takes a prop component** (agent `arcade-games`; branch
  `claude/bold-cannon-3a8unw`, in review; prop components P6,
  [arcade-prop-components](../design/arcade-prop-components.md) §6).
  - **`zoneArt.ts`.** `ZoneArtComponent` `{ kind: 'component', component, version }`: a zone
    family's only picture, never a variant or scenery (the validator says so). Also
    `zoneArtPropKind` and `zoneArtComponentRoots`. `zoneArtStamps` stamps no component.
  - **`onlineProps.ts`.** `withProps(doc, raw)`, the launcher's carry, now in
    `gameConfigStorage.ts` `withStoredBlocks` and in `pageDoc.ts` `applyPasted`.
  - **The save compiles** each component's collider at its pin (`zoneArtProps.ts`
    `compileZoneArtProps`, in `saveGameConfigDoc`) into `arcade.online.props`. It warns of a
    missing or wrong-kind component, a newer version, and a pasted collider no component draws.
  - **The card.** Zone art's **Component** choice: the project's props of the family's kind, the
    pin, **Use vN**, **Open**, and the compiled **Collider**. The page sends `props`.
  - **Gates:** `check:zone-art` 147, `check:game-config-family` 580. The detail is in
    [status/salmons](salmons.md).

- 2026-11-26 — **`arcade.online.props`: a prop's collider, carried** (agent `arcade-games`; branch
  `claude/bold-cannon-3a8unw`, in review; prop components P2,
  [arcade-prop-components](../design/arcade-prop-components.md) §3). New `src/onlineProps.ts`:
  `normalizeOnlineProps` / `normalizePropShape` (defaults, bad fields, unstamped entries and keys
  that are not zone families are dropped). The lists and defaults are mirrored as
  `ONLINE_PROP_*`, and `check:prop-shape` holds them equal to `engine-mechanics` `propShape.js`'s.
  Importing them made the slot runtime keep `PROP_SHAPE_DEFAULTS`' `Object.freeze` (+71 B gzip,
  measured), so they are not imported, `onlinePropsOf(rawDoc)` and `withOnlineProps(game, rawDoc)`. `shapedOnlineGame` applies
  it, so the room and the device get `online.props` with no new call. `ArcadeOnline.props` and
  `ResolvedArcadeOnline.props` are typed. `normalizeGameConfigDoc` drops the block, as it drops
  the levels' shape, so non-arcade runtimes stay the same bytes. **Not yet:** the launcher's
  load, save and paste do not carry it back (`withProps` beside `withLevelsShape` in
  `gameConfigStorage.ts` and `pageDoc.ts`). P6 adds it with the compile on save. Gates and the
  rules side: [status/salmons](salmons.md).

- 2026-11-27 — **Zone art: ＋ Variant, Scale and the bin did nothing once a family had art**
  (owner report; branch `claude/youthful-mccarthy-bweigw`). `config/zoneArtDoc.ts` copied the map
  with `structuredClone`, which throws a DataCloneError on the page's `$state` proxy, so every edit
  of an existing entry failed silently (only the first pick, on an empty map, landed). It now copies
  with a JSON round trip. `check:zone-art` §10b runs the edits on a real `$state` doc
  (`scripts/lib/liveState.ts`).
- 2026-11-26 — **Zone art: a rig as a family's picture** (owner: "add rig as a zone art source";
  agent `arcade-games`; branch `claude/wizardly-galileo-kjszii`, in review). **Drawn with** has a
  third choice, **Rig**: one of the project's rigs and one of its animations, looped or played
  once. How to use it: [tools/game-config](../tools/game-config.md) "Zone art"; plan and the trees
  decision: [design/zone-art](../design/zone-art.md) §1, §3; the runtime's side:
  [status/salmons](salmons.md).
  - **Schema** (`game-config` `zoneArt.ts`): `{ kind: 'rig', rig, animation, loop?: false }` as a
    source and as a variant. Both names are needed, or the picture is dropped and the save warns
    (`validateZoneArt`, now called for any arcade config, so a pasted rig with no animation is
    warned of even when it was the only picture). `zoneArtTakesRig`: a scenery key (`@trees`)
    never takes a rig, so the normalizer drops one there and the save warns. `zoneArtPhaseFor`
    picks where each zone's rig starts (FNV-1a and murmur3's finalizer). `zoneArtRigRoots`, and
    `zoneArtArtNames` now lists the rigs after the frames. Carried as before: the normalizer every
    runtime carries still drops the field.
  - **The card** (`ZoneArtSection.svelte`, edits in `zoneArtDoc.ts`): **Rig** in the one
    `picture` snippet, greyed out with a title when the project has no rigs, and always on the
    Trees row. It reuses Invisible Characters' `RigSelect` over the page's own rig listing
    (`listProjectAssets` `spines`, the same `listRigs` the character sheet lists), and reads each
    rig's animations once through the page's existing `/api/editor/rig/meta` cache
    (`readRigAnimations`, shared with the card-param rig dropdowns; the Game Config grant reads
    it). A rig picked keeps the animation when the new rig has it (`rigPicked`), else the row asks
    for one before storing anything. **Loop** stores `loop: false` only when off (`rigLooped`). A
    family drawn with a rig on more than 100 zones of the level shown gets an amber note
    (`rigCrowdWarning`; Salmons' 318 sandbanks). No preview: the character sheet's rig preview is
    a Pixi application per sheet and reads rigs through the Characters grant.
  - **Ships (rule 8)** as a character sheet's rig does: `editorArtExport` adds each zone-art rig to
    `rigNames` (skeleton and atlas under `deploy/editor-art/<name>/`, pages in `deploy/_pages/`),
    and `characterArt` names it so the boot keeps it loaded.
  - **Gates:** `check:zone-art` 130 (was 96: the schema, phases spread, the rig stamp and its node,
    the validator, the card's rig edits and its 100-zone note, the real exporter shipping a rig named only by zone art
    and not one nothing names or one named for the trees, §11 scenery never a rig, §12 the rig
    drawing over a real `engine-rig` skeleton), `check:game-config-family` 580 (was 573: the page
    server-rendered with and without rigs: Rig greyed with its title, a rig row's picker,
    animation and Loop, the frame and clip rows as before, the Trees row's refusal, the 318
    sandbanks' note), `check:salmons-export` 39, `check:flipbook-characters` 254, svelte-check at
    baseline (launcher-api 44, lines 145, engine-layout 290).
- 2026-11-26 — **Zone art: Scenery → Trees** (agent `arcade-games`; branch
  `claude/wizardly-galileo-kjszii`, in review). A Salmons project chooses what its forest and bank
  trees are drawn with, as a zone family's art. How to use it:
  [tools/game-config](../tools/game-config.md) "Zone art"; plan:
  [design/zone-art](../design/zone-art.md) §1 "Scenery keys"; the river's side:
  [status/salmons](salmons.md).
  - **The key** `@trees` in the same `arcade.zoneArt` map (`game-config` `ZONE_ART_SCENERY`,
    `isZoneArtScenery`, `sceneryArtSourceFor`). Normalized, carried, saved and pasted as any entry.
    `validateZoneArt` never warns of it as "no zone of this family". In a game with no generator
    it warns that nothing draws it. `zoneArtStamps` stamps no zone of a scenery family, and
    `familyDoc.ts` `setZoneField` refuses an `@` in a zone id.
  - **The card:** `zoneArtDoc.ts` `zoneArtRows` leaves scenery out, and `zoneArtSceneryRows` gives
    the Scenery rows: Trees for a Salmons generator, and for any other game only a stale row where
    an entry was left. In `ZoneArtSection.svelte` the zone rows and the Trees row render one
    `artCells` snippet (picture, variants, scale, bin). The Scenery sub-heading's text is an
    `InfoTip`. The Default line and the six `tree_N` thumbnails come from `zoneArtBuiltIn.ts`
    `'@trees'`.
  - **Ships with no new pipeline code:** `zoneArtStillRoots`, `zoneArtArtNames` and
    `zoneArtClipRoots` read every entry, scenery's too.
  - **Gates:** `check:zone-art` 96 (§10 new; §5 and §8 carry `@trees`), `check:salmons-art` 39,
    `check:game-config-family` 573 (a Salmons page server-rendered: the Trees row under Scenery,
    "Built-in trees, 6 kinds" and 6 thumbnail slots; set, its variant, scale and bin; no Scenery on
    a game without a generator). Bundles and plays: [status/salmons](salmons.md).
- 2026-11-26 — **Zone art Default, clearer** (owner: some rows showed no art). A rule-only family's
  Default reads "Invisible (rules only)", and bridges, sea and source (drawn in code, no sheet) show
  a swatch in `river.ts`' colours (`zoneArtBuiltIn.ts` `drawn`). Trees are scenery, not a zone: the
  guide says to edit `tree_0`–`tree_5` in `salmons_props`. `check:zone-art` 72.
- 2026-11-25 — **Zone art shows what a family draws now** (owner: "instead of 'not drawn', a preview
  of what is currently used"). The first picture's choice is **Default**, not "Not drawn", and the
  row shows what that is: for a Salmons generator the built-in art's line and its pictures as
  thumbnails from the project's copy of the sheet (`zoneArtBuiltIn.ts` `SALMONS_BUILT_IN_ZONE_ART`,
  `zoneArtDoc.ts` `zoneArtDefault`: 9 rocks, the whirlpool's first frame, the waterfall's lip, splash, face and
  cliff, the sand tile; bridges, source and sea are drawn in code, so a line only); for any other
  game "Nothing drawn". A project without the sheet keeps the line, no thumbnail. `check:salmons-art`
  holds every name to `SALMONS_REGIONS` and the families to `SALMONS_DRAWN_ZONE_FAMILIES` (the table
  is import-free so the gate reads it without a launcher file reaching `salmonsArt/`, which only
  `online.ts` may); `check:zone-art` (70) holds `zoneArtDefault`.
- 2026-11-25 — **Zone art** (merged as #1910; owner on Salmons'
  Zones: "nowhere to set their art"; agent `arcade-games`). How to use it:
  [tools/game-config](../tools/game-config.md) "Zone art"; plan:
  [design/zone-art](../design/zone-art.md); Salmons' side: [status/salmons](salmons.md).
  - **The field** `arcade.zoneArt` (`game-config` `zoneArt.ts`). It is **carried**: the normalizer
    drops it, `prepareGameConfigDoc` (`withStoredBlocks`) and Raw JSON's Apply (`pageDoc.ts`
    `applyPasted`) put it back normalized, and the save and the page warn of a family no stored
    zone has (`validateZoneArt`, in `savedIssues`). `ArcadeBlock.zoneArt` is typed for it.
  - **The card** `config/ZoneArtSection.svelte` (pure half `config/zoneArtDoc.ts`): a
    `SectionCard` after Arcade, shown when the config has zones (its own or the shown level's) or
    zone art. It reuses `RegionPicker` (scoped refs), `CardArt` (the thumbnail) and a clip
    `<select>` as `/symbols` has. The page's load lists the project's clips for an arcade config
    only (`listClips`, slimmed to id, name, sheet and first frame). `FamilySection` takes
    `pickSheets` and `clips` (both optional, default empty). Its own issue list leaves the
    `arcade.zoneArt` issues to the card.
  - **`zones.ts` `idPattern` is gone:** `zoneGroups` groups by `game-config` `zoneFamilyOf`, the
    key zone art uses.
  - **Ships:** `editorArtExport` (`zoneArtStillRoots`, `characterArt` += `zoneArtArtNames`) and
    `clipReachability` (`zoneArtClipRoots`).
  - **Gates:** `check:zone-art` (new, 67), `check:game-config-family` (569; `Zone art` is a known
    heading of the arcade section), `check:art-scope`, `check:salmons-export`.

- 2026-11-24 — **Zones and zone rules: a zone map, a generated game's level, paged tables** (branch
  `claude/affectionate-bell-mwyn5r`, in review; owner on Salmons: "what are they, why are they
  there, they load super slow, I have no idea how to edit them"). How to use it:
  [tools/game-config](../tools/game-config.md) "Zones", "Zone rules", "A field per room".
  - **Why it was slow.** Salmons' config stores one level's 1,307 zones and 1,293 zone rules, and
    each rule row held a `<select>` of every zone id: 1,691,373 `<option>`s. Server render 5.3 s and
    98 MB of HTML; in Chromium (the two sections mounted alone) 13.2 s to mount, 27.9 s to first
    paint, 1.73 M nodes. Now 0.1 s and 215 KB on the server; 0.17 s to mount and 0.18 s to paint
    in Chromium, 3,505 nodes (1,307 of them the map's zones). A hand-built config with the same
    1,307 zones (no generator) paints in 0.18 s.
  - **Why it said nothing.** Salmons names a generator (`salmonsMap`): each room makes its own
    field, zones and rules from its seed, so the stored rows are a level no room plays. For a
    generator game the two areas are now a line each (what the generator makes, how many the shown
    level has, a link to the Scene Editor's level overlays), chips grouping them (zones by id with
    the numbers out, rules by what they do), and the **zone map** of the level a room with the
    shown seed plays: the room's own generator (`engine-mechanics` `ONLINE_GENERATORS`) with the
    config's level overlays, first pinned seed else 1, a seed box and a ⟳ (`IconButton` `reroll`,
    new). A stored snapshot is one line and **Show the snapshot**, read-only and paged, rendered
    only when opened. A config with no zones stored (the re-exported Salmons) looks the same, less
    that line; neither shows a table or an add button.
  - **The zone map** (`config/ZoneMap.svelte`, pure half `config/zones.ts`): every zone a rect
    coloured by its strongest rule (goal, solid, one-way, push, kind, none; an offline game's
    forces), legend with counts, `<title>` per zone, zoom by resizing the pane (`clampZoom`), click
    for an inspector. A hand-built game edits on it: `BoundsBox` handles on the selected zone
    (`setZoneRect`, whole px by edges), a drag on the empty field (Shift: over zones) draws one
    (`addZone(doc, rect)` answers its index), the inspector types id / x / y / w / h or deletes.
  - **Tables** (hand-built games): 50 rows, then a filter and **Show 50 more** / **Show all N**
    (`config/PagedRows.svelte`). A rule's zone is an `<input list>` on ONE `<datalist>`, as is
    **Add zone rule** (enabled on a known id). **Solid** (— / every side / from below, above, left,
    right) and **Kind** (shown with a rules module, or a rule that has one) are editable:
    `setZoneRuleField` takes `solid` / `kind`, refuses an edit that leaves a rule doing nothing
    (`zones.ts` `zoneRuleActs`: push, goal, solid or kind) and answers whether it was taken; the
    page puts the control back and says why. The `generated()` note left the zone rules (3 notes,
    the spawns, remain).
  - **Invisible Characters → Zone forces** lists only zones with a force, plus a picker
    (`<input list>`) and **Add a force** (`characterEdit.ts` `zoneForcesOf(doc, adding)`,
    `zonesWithoutForce`): Salmons' 70 zones, or 1,300, render no row.
  - **Not changed:** `game-config`, `engine-mechanics`, the export, the game server, R2. The
    validator still warns "A room runs at most 256 zone rules" of a stored snapshot (it goes with
    the snapshot); it raises nothing for a generator game with no zones.
  - **Review fixes (#1897).** (1) The first entry of an empty list never reached the save: a
    setter pushed into what `list ??= []` evaluates to, the RAW array behind the page's `$state`
    proxy (its `length` signal is made when the proxy wraps it). Fixed by assigning, then reading
    back through the parent, in `familyDoc.ts` (zones, bodies, goals), `onlineDoc.ts` (zone
    rules, abilities, the round), `characterEdit.ts` (characters, abilities, forces, a state's
    params, anim inputs), `GameModesSection.svelte` (modes) and `HoldAndWinRules.svelte` (row
    jackpots); gated on a real proxy (`scripts/lib/liveState.ts`, `check:game-config-family` §9,
    `check:characters-tool` §6), which fail on the old setters. (2) A zone dragged past the field,
    zoomed in, ran away from the pointer (the area grew mid-drag and moved the pane's origin):
    the map holds its area from pointer down to up (Chromium: −931 before, −400 as the pointer
    said after). (3) The filter applies only while the table pages, and goes when the list is back
    to 50; a row just added is shown past the page. (4, 5) A rule's zone must be one the field
    has; each refusal says its own reason (`setZoneRuleField` / `addZoneRule` answer it, `null`
    when taken) and the next edit taken clears it. Also: one generator answer (`zoneGenerator`,
    passed down as the level), the seed bounds imported from `generatedLevelCore.ts` (no
    re-export), the snapshot fold a chevron `IconButton`.
  - Proof: `check:game-config-family` 544 (was 501: the Salmons render both ways, a 120-zone
    hand-built render, the setters, §8 the zones view incl. the preview = `generatedOnlineGame`'s
    room), `check:config-character-sheets` 305, `check:characters-tool` 1288. In Chromium, through
    a harness mounting the real `FamilySection` (not the signed-in page): click, seed, reroll,
    zoom, the folds, filter, Show all; draw, move, resize, inspector, delete, Solid / Kind, a
    refused edit, Add zone rule, Shift-draw; no console error. Launcher only: no runtime release.

- 2026-11-21 — **The Mouse and touch card edits touch schemes** (branch `claude/touch-controls`,
  in review; [design/arcade-touch-controls](../design/arcade-touch-controls.md)). How to use it:
  [tools/game-config](../tools/game-config.md) "Touch schemes".
  - The card lists the project's schemes (`arcade.online.touch`): add one from a built-in preset,
    rename, duplicate, delete, one control per field; the character table gains a **Touch
    scheme** select (`$lib/touch/TouchSchemeSelect.svelte`, also on Invisible Characters' Online
    class card). Setters in `config/touchDoc.ts` store only what `touchOf` reads back.
  - The block is carried past the normalizer on load and save (`withTouchSchemes`,
    `gameConfigStorage.ts`), as the character sheets are; a config with no scheme is stored byte
    for byte as before. Its warnings (`validateTouchSchemes`) never stop a save.
  - Proof: `check:game-config-family` 501, `check:config-character-sheets` 301,
    `check:characters-tool` 1244.
- 2026-11-21 — **The Online section: a room size, bots by shares, a test size** (branch
  `claude/salmons-room-size-bots`, in review; owner 2026-11-20). How to use it:
  [tools/game-config](../tools/game-config.md) "Online room" and "Bots".
  - **Room size** is the old "Players a room holds" (`arcade.online.maxPlayers`), with a tip.
  - **Bots → By shares** (`onlineDoc.ts` `setBotsByShares`). Ticked, each bot row has a
    **Share**; the table shows its percentage of the room and its places at the room size and
    at 10, 20 and 50 where a test room could be that size; **Fill room to** gives way to "Room
    kept full: N"; a share class's **Most** in the Characters table is shown derived and
    disabled. Ticking converts: one row per class, its share its **Most** when every bot class
    has one, else how many rows named it; `fillTo` and those classes' `max` are removed.
    Unticking writes the places back as each class's **Most** and `fillTo` as the room size. By
    shares, a second row for a class is refused, and a new bot takes the others' average share.
  - **Test size** shows the launch parameter (`room_size=<n>`, held to the game's test range)
    with **Copy**. It is not stored in the config.
  - **Stored.** `share` on `arcade.online.bots.characters[]` (a positive number, else dropped).
    A config by count is stored byte for byte as before. The validator's errors and warnings on
    shares show in the Bots card and the Online room (their text: [status/salmons](salmons.md),
    Recent changes).
  - Proof: `check:game-config-family` (the rounding at every size, the conversions both ways,
    the stored form, the section's server render by count and by shares). Not run against R2.
- 2026-11-20 — **The Online section's Sheet tip names the three sources** (character pipeline
  C6b, in review; [status/game-families](game-families.md)): frame clips, a rig or still images.
  No other change to `/config`. `check:config-character-sheets` 174 (was 161). The three
  confirmations (reset, family switch, Online off) were seen in a browser through a fixture
  harness, naming the sheets and class links they remove.
- 2026-11-20 — **`/config` and the character sheet (character pipeline C2b).** The page does not
  edit a sheet (a character's `view` / `source` / `draw` / `actions`, an online class's `sheet`);
  it now says what a save says of one and never loses one silently.
  - **Issues are the save's.** `config/pageDoc.ts` `pageIssues` is the one composition
    (`sheetAwareIssues([...validateGameConfigDoc, ...validateCharacterSheets])`, then the bonus
    warnings), called by the load and by the live doc. It also passes the screens' projection
    (`screensProjection` over the layout doc, one extra R2 read, arcade configs only), so the page
    shows view-against-screen warnings the save does not return. Not shown: a 3D world's own
    errors (`gameConfig3dErrors` is server-only), as before.
  - **Where they show.** `arcade.characters[i].…` under the Arcade card (already took `arcade.*`).
    The Online room now lists every `arcade.online.characters[i]…` issue under its Characters
    table (`onlineDoc.ts` `onlineClassIssues`); before, a class's indexed issues (body, speed,
    spawns) showed in the page summary only, because the panel's list matches `prefix` or
    `prefix.` and never `prefix[`.
  - **Edits.** No setter rebuilt a character or a class, so none dropped a sheet; the gate now
    names every export of `onlineDoc.ts` and `familyDoc.ts` and fails on one it does not know. The
    one change: a class's new **Body** removes a `sheet` whose character is drawn as another
    component and the panel says so (`setOnlineCharacterField` answers a `SheetUnlinked`). A sheet
    naming no character is left (the validator warns of it).
  - **Read-only Sheet column** on a class's row, linked to `/characters?character=<id>&project=<key>`,
    which opens that character (`/characters` reads `?character=` and `&card=`); the existing
    "Edit in Invisible Characters" link now carries `?project=` too.
  - **Resets replace the sheets, and say so.** `sheetsHeld` / `sheetsRemovedNote` put the counts in
    Reset to preset's confirmation; Reset to template default, which never asked, asks when the
    config holds a sheet; so does leaving the arcade family, and turning online off counts the
    class links (`sheetLinksRemovedNote`). Kept was rejected: no template or preset has
    characters, and carrying four fields onto a replaced entry would be a half-merge.
  - Gates: new `check:config-character-sheets` (159; discovered by `check:all`), and an SSR check
    in `check:game-config-family` §3 for the row's link and the panel's warning. The confirmations
    and the page itself were not run in a browser.
- 2026-11-20 — **Spawn x / y and Field width / height are stored once both boxes are typed.**
  Each box's change read the other side from the doc, which holds nothing of a pair half typed,
  so typing one box then the other from empty showed both and stored neither (a new arcade
  project has neither pair). A change now reads both boxes, as the nearby pairs do (#1823);
  `typed` moved to `config/bonusLabels.ts`, beside `num`. No other pair in `/config` is wired
  that way. Run in Chromium on the real `FamilySection` and `OnlineSection` over the arcade
  default: before, both boxes filled and nothing stored; after, either order stores and clearing
  a side removes the pair. Not run on the signed-in page. Launcher only.

- 2026-11-19 — **Raw JSON Apply and the two resets keep a 3D game's blocks.** They replaced the
  live doc through the client normalizer or a template, which drops `arcade.world3d` and `models`
  (#1763 carried them on the server only), so the next Save stored the config without them. Now
  `config/pageDoc.ts` `applyPasted` keeps the pasted blocks (one deleted from the text is deleted)
  and `resetTo` keeps the live doc's; Reset to preset's confirmation says so when the config holds
  one. Gate: `check:game-config-3d` part 4. Not run in a browser.

- 2026-11-12 — **Field help is tooltips too.** New `config/InfoTip.svelte` (ⓘ + optional short
  label, explanation on hover/focus). 16 descriptive help paragraphs became InfoTips (stepped
  boards, alignment, server/pasted paytable import, tumble, win models, free-spins timing and
  partner games, expanding symbol, swap in place / styles / clearing, line colours, big-win seed,
  coin-overlay token timing and full pots); the wilds sections' descriptions moved into their
  section tooltip. Kept inline as live status: the free-spins summary, "cannot use" notes, the
  Hold and Win lines note, "couldn't reach the RGS", managed win bands, Online's "add X first".

- 2026-11-12 — **Section descriptions are tooltips.** Each section's intro paragraph moved into
  `ConfigSection`'s `info` snippet, shown on hovering the title or ⓘ (always in the DOM, so SSR and
  the fixtures still see it). Live-status paragraphs stay inline (Expanding symbol / wilds "cannot
  use", Sounds' "Moved"). ~15 field-level help paragraphs inside sections (stepped grid, tumble,
  expanding symbol, paylines…) are still inline — next pass. New pipeline rule: CLAUDE.md hard rule 10.

- 2026-11-12 — **No "Reset to template default" on a Hold and Win project.** It restored the legacy
  Pots default (a duplicate of Reset to preset → Pots) and confused authors; the presets cover it.

- 2026-11-12 — **Every panel is a foldable card.** `config/ConfigSection.svelte` wraps each of the
  25 sections (page + Bonus/Coin overlay/Coin board/Family/Game modes/Online/Wilds) in a bordered
  card with a chevron header; folding unmounts the body and is remembered in `localStorage`
  (`iw-config-collapsed-sections`, restored after mount since the page is SSR'd). Header text
  buttons became icons (`ConfigIconButton.svelte`: chevron / bin) — respin and spins mode cards
  (spins modes now fold too) and Pots and drops. The banner's stray gap before "." is fixed.

- 2026-11-10 — **Hold and Win rules → Respins: The server draws enhancements**
  (`holdAndWin.enhancements: true`, sparse, presentation only) — the marker that gives a project
  the Enhancements screen, its banners and a 5-row reserve; and **Reset to preset → Collector +
  enhancements**. Detail: [status/hold-and-win.md](hold-and-win.md) (Recent changes, 2026-11-10).

- 2026-10-28 — **Fairy Clover, a second lines preset** (branch `lines/fairys-charm-preset`).
  `fairyCloverPreset()` (`packages/game-config/src/fairyCloverPreset.ts`) → generated
  `lines.fairyClover.json`, from Slotmotion's _Fairy's Charm_ (`docs/reference/fairys-charm-capture.json`):
  5×4, its 50 lines, its paytable in our ids (H1–H5, L1–L5), `W` (fairy) and `CL` (clover) wilds with
  no paytable, `S` paying `{2: 1}` × total bet, free spins on 2 `S` → 10, +10 on 2 more (≈ +0.20 spins
  per spin on its freegame strips), one base mode (cost 1, no buy), the lines win levels. Strips:
  the boot-config base set as `basegame` (the reference draws one of five weighted sets) and its
  free-spin set as `freegame`, so **RTP 0.96 and max win 5000 are placeholders** until the maths is
  tuned. Registered as lines preset `fairyClover` ("Fairy Clover"): `/config`'s Reset to preset and
  Game Maker's Preset picker, scaffolded from the **lines** scene set (its board sizes from the
  config; the Book-of set carries a 5×3 reel-grid node). **Gates:** `check:fairy-clover-preset`
  (in `check:rgs`: preset vs capture through `symbolMap`, committed JSON vs preset),
  `check:lines-presets`, `check:project-scaffold`, `check:family-defaults-identity`,
  `check:game-config-defaults`. **Test server:** a trigger below 3 now sends its places on the strips
  (`freeSpinsTriggerStrips`, game-config → mock contract → `validGrid` → the lines mock's
  `spinTriggerStrips`): each reel stops at a random cell of its `basegame` / `freegame` strip, the
  trigger lands where that window holds it, every other cell is the usual draw with the trigger
  redrawn. Only a count below 3 sends it, so every existing game's deal is byte-identical
  (`check:deal-parity`, `check:lines-parity`). Before it the mock dealt SCAT on 4% of cells: the
  feature opened on one 5×4 spin in five and most features ran to `MAX_ROUND_FREE_SPINS`; now it
  opens on ~3.7% of base spins and retriggers on ~2% of free spins (`check:freespins` §16, 1500
  rounds, longest feature 50; §17 keeps the flat-rate path and the cap). **Known gaps:** `CL` has no
  stock art: a scaffolded project draws nothing in a `CL` cell (one console warning, "rendering
  nothing for it") until art is bound in `/symbols`; the lines reference frame is a fixed 3-row
  height (`FRAME_HEIGHT` in `referenceLayouts/lines.ts`), so the 5×4 board overhangs it top and
  bottom until the frame is resized in the Scene Editor (seen in the playtest); scatter anticipation never arms
  (`anticipation.ts` waits for `SCATTER_TRIGGER_COUNT`, 3). **Wilds** (after #1444 merged): the
  preset carries `expandingWilds { symbols: ['W'] }` (the fairy, reels 2–4 from its strips, drawn
  `onWin`) and `growingWild { symbol: 'CL', reels: [2], freeSpinReels: [1, 2, 3] }` (a plus). The
  test server lands them through `mock-wild-rewrite.mjs` at the reference game's observed rates
  (`EXPAND_RATE` 3% per reel, `GROW_RATE` 12% per spin): a fairy on ~8.5% of spins, a clover on
  ~12%, unforced (`check:freespins` §16 holds the reels: fairy 2–4, clover 3 / 2–4 in free spins).
  The boot-config strips alone would land a fairy on 39% and a clover on 34% of base spins: that set
  is the richest of the reference's five, so the mock keeps the reference's rates.
- 2026-10-28 — **The free-spin trigger floor is measured on the freegame strips** (branch
  `lines/fairys-charm-preset`). A trigger count of 3 or more validates exactly as before. Below 3,
  `retriggerSpinsPerSpin` computes, exactly, the spins a retrigger adds per free spin played: per reel
  over every stop of the circular `freegame` strip and that reel's visible rows
  (`triggerCountDistribution`), convolved across reels, times the retrigger row's award (the top of a
  random range). It is an error at `MAX_RETRIGGER_SPINS_PER_SPIN` (0.5: a round then averages twice its
  award) or with no `freegame` strip for every reel (the old floor). The 2026-10-07 note below chose
  not to measure strips because the lines mock did not deal from them; for a count below 3 it now
  deals the trigger from them (see the Fairy Clover entry above), and the cap still ends any round.
  `/config`'s How many now allows 1. **Verified:** `check:freespins` — `freeSpins.fixture.ts` (exact
  distribution, the 0.5 line at +40/+60, unmeasured strips keep the floor, 3+ is never measured) and
  `check-freespin-protocol.mjs` §16 (a 2-SCAT trigger opens exactly at 2+, every retrigger lands 2+ and
  adds 10, rounds close under the cap).
- 2026-10-28 — **Expanding wilds and the growing wild: two optional lines blocks**
  (`expandingWilds`, `growingWild`; plan `docs/design/expanding-and-growing-wilds.md`, branch
  `lines/expanding-growing-wilds`). Absent ⇒ every config normalizes, deals and renders as before.
  - `src/expandingWilds.ts` / `src/growingWild.ts`: normalize (presence is the feature; only
    departures stored), one resolver each (`resolveExpandingWilds` adds the reels the base strips
    deal each wild on and `show`, when the client draws an expansion — `onWin` by default, the
    reference game, or `always`; `resolveGrowingWild` defaults to the centre reel, free spins = base,
    `plus`), validate (a dealt, non-scatter, non-Hold-and-Win wild; lines win model; no tumble; no
    base-game Hold and Win; reels on the grid; a wild expands or grows, not both; a warning when
    the strips never deal the growing wild on its reels). `growCells` is the pattern, mirrored by
    the mock and held equal by `check:wild-rewrite`.
  - `/config`: an "Expanding wilds" and a "Growing wild" section (`WildsSections.svelte`,
    setters in `wildsDoc.ts`), on lines games that do not tumble and are not Book-of or Hold and
    Win; a stored block where it cannot play shows as a removal stub. Gate:
    `check:game-config-family`.
  - The mock contract carries both blocks in server names (`W` → `WILD`, any other wild by its own
    name, which the facade passes through): `projectWildRewrite` in `mockContract.ts`, validated
    by the test server's `validGrid`. Gate: `check:mock-contract`.
  - Fixture: `packages/game-config/expandingWilds.fixture.ts` (in `check:wild-rewrite`).

- 2026-10-23 — **Game families in the config: `family`, `outcome` and the `match3` / `arcade`
  blocks** (P10.1 of [game-families.md](../design/game-families.md)). All optional, defaults never
  stored. A slot config normalizes, validates and renders on `/config` exactly as before. That is
  checked against `main` over 28 shipped configs, and gated by `check:family-defaults-identity`.
  - The validator follows one section table, `configSectionsFor` (`src/familySections.ts`), so a
    check runs only where its section shows.
  - A project of a non-slot kind, or a config that names a family, gets the **Game family**
    picker and the **Match-3** / **Arcade** section; the other sections are not rendered.
  - Publish and the bake refuse a non-slot config until the runtime can play one.
  - Detail, gates and decisions: [status/game-families.md](game-families.md). Guide:
    [tools/game-config.md](../tools/game-config.md) (_Game family_).

- 2026-10-14 — **The `coinBoard` block and `/config`'s Coin board section** (Hold and Win Phase 13a
  of [hold-and-win-coin-board.md](../design/hold-and-win-coin-board.md), PR #1200): a Hold and Win
  with no line game, its base game on the respin board. Detail and gates:
  [status/hold-and-win.md](hold-and-win.md). Guide: [tools/game-config.md](../tools/game-config.md)
  (_Coin board_).

- 2026-10-08 — **`/config` gets Bonus modes and Coin overlay sections and writes the split form**
  (Phase 5a of [bonus-games.md](../design/bonus-games.md), PR #1136). Detail and gates:
  [status/bonus-games.md](bonus-games.md). Guide: [tools/game-config.md](../tools/game-config.md).
  - **Coin overlay** replaces the Add-ons section (`CoinOverlaySection.svelte`). It edits the style,
    the pots and drops, the base-game coin values and special flags, and the triggers and meters,
    each with a "starts →" mode picker.
  - **Bonus modes** (`BonusModesSection.svelte`) gives each respin mode its own rules editor
    (`HoldAndWinRules.svelte`, the old Hold and Win section pointed at `modes[i].holdAndWin`). It
    adds a respin mode from a preset or empty, renames it and removes it. Game modes keeps the
    respin modes' presentation fields only.
  - The page holds and PUTs `splitFormOf(doc)`, so neither legacy key is ever sent; the save
    regenerates the mirror.
    Superseded by bonus-games Phase 7b (#1158): the mirror and `splitFormOf` are gone, and the page
    opens a legacy doc through `migrateLegacyBonus`.
  - New in `game-config`: `splitFormOf`, `addRespinMode` / `renameRespinMode` /
    `removeRespinMode` (`src/bonusModes.ts`) and `retargetRoutes`. Every respin mode's rules are
    validated under `modes.<id>.holdAndWin`.
  - Gates: `bonusModes.fixture.ts` and `check:config-bonus-modes`.

- 2026-10-08 — **The table-capable stamp is a `/admin` control** (Phase 6, §6 step 5): runbook step
  1 needs no command line. Detail in [launcher.md](launcher.md); the dry run's blocker now points
  at it.
- 2026-10-08 — **The schema splits bonuses: a coin overlay and declared bonus modes** (Phase 1 of
  [bonus-games.md](../design/bonus-games.md), PR #1133). Detail and gates:
  [status/bonus-games.md](bonus-games.md).
  - **New keys:**
    - `coinOverlay` holds the legacy `potsOverlay` block plus the trigger half of `holdAndWin`.
      Every route names the mode it starts.
    - `GameModeDecl.holdAndWin` holds a respin mode's rules.
  - `normalize` migrates a legacy `holdAndWin` / `potsOverlay` into the split form and declares
    the `holdAndWin` mode. It also keeps both legacy keys as a compat mirror until the readers
    move (design §3 Phases 2–7). Superseded by bonus-games Phase 7b (#1158): a normalized doc no
    longer carries the mirror; see [status/bonus-games.md](bonus-games.md).
  - `builtinGameModes()` no longer lists `holdAndWin`.
  - The committed Hold and Win defaults gain the split keys. Their legacy blocks are unchanged.

- 2026-10-08 — **Book-of migration review fixes** (PR #1132; the section above is current). The
  plan runs the publish gates against the config it would save and blocks on a refusal, so a
  refused republish no longer leaves a game half-migrated; a republish that fails after the kind
  moved is remembered by a pending marker and retried by the next run; errors are per project, and
  "run again" is said only when a re-run lists the project; the kind moves only from `bookOf`; free
  spins off and no scatter are blockers (the buy is never deleted); a desktop card under its own
  project key is a desktop build; `/admin` applies one project per request. The table-capable stamp
  follows each registration both ways (`register-game` only on `tableCapable: true`;
  `publish-game-bundle.mjs` and the new `publish-game-via-portal.mjs --table-capable` from the
  flag). `check:book-of-migration` now runs the real `publishGame` and covers the refusing gate, a
  publish failure retried, free spins off, kept author blocks, a kind changed meanwhile and the
  rebuilt desktop build.
- 2026-10-08 — **Book-of migration tooling** ([book-feature.md](../design/book-feature.md) Phase 6;
  see "Book-of migration" above for what it does and the owner runbook). New
  `apps/launcher-api/src/lib/server/bookOfMigration.ts` (`migrateBookOfConfig` pure and idempotent,
  `bookOfCensus`, `planBookOfMigration`, `applyBookOfMigration`), the `/admin` actions
  `bookOfDryRun` / `bookOfApply` (admin-only, confirm box, the caller's session so their own tabs
  never block it), and `check:book-of-migration`: over an in-memory estate (the remake with a
  stamped desktop build, an un-authored project, a pots project whose republish is refused, the
  partner game, an unstamped desktop build, a leased project, a Lines control) it pins that the dry
  run writes nothing, apply migrates and backs up each doc, republishes test-server cards only,
  leaves blocked projects byte-identical, survives a lost race, and is a no-op on a second run; and
  that the migrated remake, the preset and the partner config derive exactly the Book of
  Thermopylae lines grid `check:expanding-symbol` plays against the book mock (the Phase 3
  equivalence). Not run against real data.
- 2026-10-08 — **Phase 5 review fixes** (PR #1126). **Weights:** an empty `freeSpins.expandingSymbol.weights`
  is now KEPT by `normalizeExpandingSymbol` — it means "no symbol weighted" (nothing drawn, the
  validator's "weight at least one" error), where an absent map still means "every eligible symbol,
  equally"; `/config` writes the empty map when the last weight goes to 0 (it used to drop it and
  turn every symbol back on), drops the map when every weight is back at 1, rebuilds it from the
  eligible rows only, and offers **Remove** on a weight left on a symbol that can no longer be the
  special. **Remove control:** a stored block the panel does not offer (another win model, a
  Book-of kind, a game without the Free spins section) gets an _Expanding symbol_ section with
  **Remove the expanding symbol**, so its error can always be cleared. **Pickers:** the admin and
  Game Maker kind lists come from `offeredGameKinds` (server-side). **Create:** a lines preset sent
  for anything but a Lines game (the default kind included in "Lines") is refused. **API:**
  `POST /api/launcher/projects` keeps accepting `bookOf` on purpose (open item 12). Gate:
  `expandingSymbol.fixture.ts` (the empty map kept, draws nothing, is the error). Not
  browser-verified.

- 2026-10-08 — **The rules page states the expanding symbol** (Phase 5d of
  [book-feature.md](../design/book-feature.md)): an EXPANDING SYMBOL rule for a game with
  `freeSpins.expandingSymbol`, harvested for `/localization`; every other game's rules are unchanged.
  Engine detail: [engine.md](engine.md). Runtime release on merge.

- 2026-10-08 — **The tools follow the expanding-symbol add-on** (Phase 5b of
  [book-feature.md](../design/book-feature.md)). Already wired by Phase 2 (`projectAddOns` reports
  `expandingSymbol`; `bookReveal = kind === 'bookOf' || block`), now pinned and documented:
  `/symbols` (book columns), `/win-text` (the expanded-win line) and the Game Maker **expanding book
  symbol** chip follow the config's block on any kind. The kind half of the OR is the Phase 7 shim, so
  an un-migrated Book-of project keeps its columns and chip. **Gates:** `gameProfileChips.fixture.ts`
  §4 (lines with / without the block, a Book-of kind); `check:symbols-kind-gating` (unchanged).
  Guides: `symbols-state-machine.md`, `win-text.md`.

- 2026-10-08 — **The Expanding symbol panel and the Book of Thermopylae preset** (Phase 5a of
  [book-feature.md](../design/book-feature.md)). **`/config`:** on a lines win model with free spins
  on (not a Book-of KIND, whose book mock deals its own special), the Free spins section ends with an
  **Expanding symbol** on/off and, on, a row per symbol that can be the special (the resolver's own
  eligibility, read by resolving the block as `{}`): **Weight** (0 leaves it out; the first edit
  writes every row's so the rest keep 1), **Chance**, **Expands from** (reels; the default 3 is not
  stored), the rule in words, and the block's issues inline (shown in the section list while the
  panel is hidden). **Preset:** `lines.bookOfThermopylae.json` is generated from
  `bookOfThermopylaePreset()` through the generator's preset path and offered by
  `gameConfigPresetsFor('lines')`, so every lines project's banner gains _Reset to preset → Book of
  Thermopylae_ (the confirm now names free spins). `gameConfigSeedFor('lines', 'bookOfThermopylae')`
  seeds it (5c); `gameConfigSeedFor('lines')` is still `null`. **Gates:** `check:lines-presets` (new);
  `expandingSymbol.fixture.ts` (the six pinned defaults unchanged; the preset file deals the preset's
  special); `check:game-config-defaults`. Not browser-verified.

- 2026-10-08 — **The pots overlay over the lines mock** (Phase 4 of
  [book-feature.md](../design/book-feature.md)). **Mock** (`scripts/mock-rgs-server.mjs`): the host
  seam the book mock gives `withPotsOverlay` — an `overlay` option called once with the board and a
  `startFreeSpins` hook, then `refuse` / `beginPlay` / `playOwned` / `takeOver` / `endPlay` /
  `configContext` / `inBonus` at the same points of the round, the same per-session pin
  (`session.potsOverlay`) and stale-tab rule. `startFreeSpins` is the lines trigger's own entry,
  lifted out: it draws the expanding special when the game has one (Phase 3's weighted pick), and a
  pot's imported reels mode deals its spins from its own strips (repeated to the board's width) at
  its own prices, retriggering +5 up to `MAX_STRIPS_ROUND_SPINS` (now exported from the lines mock and
  imported by the book mock). A stepped board refuses the overlay. **Contract:** the lines branch
  sends `potsOverlay` last (`inServerNames` through `linesMapping`); the test server composes
  `withPotsOverlay(createLinesMock, …)` as `makeBookMock` does, falling back to the plain game with a
  one-time warning. **Free spins off + a pot to free spins** (open item 10): `validatePotsOverlay`
  errors at `potsOverlay.pots.N.bonus.mode`, and `createPotsOverlay` refuses to build on either host
  (`host.freeSpinsOn`), so the test server deals the plain game. **Trigger highlight:**
  `freeSpinTrigger.positions` follow a non-scatter trigger symbol (open item 8, half). **Gates:**
  `check:pots-overlay` runs `check-pots-overlay-protocol.mjs` over both hosts (`--host lines`, with
  the Thermopylae special), book digests unmoved; the lines run adds the test server dealing a lines
  overlay game; `check:freespins` §15 (fails on main); `potsOverlay.fixture.ts` (the off route);
  `check:mock-contract` (the lines overlay field); `check:unused-symbols-in-game` (the 3 Pots game
  dealt by the lines host); `check:freespins`' book section now expects the off route refused at
  build; `check:lines-parity` and every book digest unchanged.

- 2026-10-07 — **The lines mock deals the expanding symbol** (Phase 3 of
  [book-feature.md](../design/book-feature.md)). **Mock** (`scripts/mock-rgs-server.mjs`): two new
  options. `expandingSymbol: { candidates: [{ symbol, weight, minReels }] }` (server names) draws the
  special by weight when free spins start (scatter trigger, forced, bought), names it as `state` in
  the bonus snapshots and announces it with `pickRandomly` straight after `enterBonus`, in the book
  mock's shape (`prob` = the authored weight); on each free spin, covering `minReels` reels, it pays
  `row[reels] × baseTotal` (`mode: 'scatter'`, every cell of the covered reels), then the other
  symbols pay their lines on the expanded board without it; `spinStart.symbolsPay.scatter` gains it.
  Only candidates the game deals are kept; a lines win model only; it never retriggers.
  `scatterWild: true` makes `SCAT` substitute on lines, leading books included (decision 2), never
  paying a line of its own, and declares it in `wildSymbols`. **Resume:** a session with an open
  round now gets `actions` + `resume: true` on its boot `config` (the stored envelopes), so a
  reloading client replays the round instead of abandoning it — every lines game, not only Book-of;
  a `config` action is no longer stored over a played position. **Contract** (`mockContract.ts`):
  the lines branch appends `expandingSymbol` (`resolveExpandingSymbol` through `linesMapping`; an
  unnamed candidate is dropped and said once) and `scatterWild` (the in-play scatter is also wild),
  both last and only for a `lines` win model; `projectWild` skips a scatter, so a book no longer
  makes the mock deal a separate `WILD`. The book contract is unchanged. **Test server:** `validGrid`
  forwards both, the table validated whole (a `minReels` past the reels drops it). **Engine:** see
  [engine.md](engine.md) (the `__IE_EXPAND_MIN_REELS__` bridge, `PIC8–10` lines markers); runtime
  release on merge. **Gates:** `pnpm check:lines-parity` (new, in `check:rgs`) — ten lines-mock
  configurations' seeded responses pinned to origin/main's digests (ebc2197); `pnpm
check:expanding-symbol` (new, in `check:rgs`) — the pickRandomly shape, the expansion pay and the
  line pass on 3,640 free spins, buy/forced, in-play candidates only, the scatter-wild rule, the
  facade's engine-event grammar against the book mock's, the morph gate and the bridge, the test
  server forwarding, and the distributions side by side; `check:resume` §7 (fails with the resume
  removed); `check:mock-contract` (the preset's contract is pinned as
  `scripts/lib/book-of-thermopylae-lines-grid.json`, which `check:expanding-symbol` deals). Book
  parity digests unchanged.
  **Dealt like the book mock** (coordinator decision: with `scatterWild` the book is dealt at the
  book mock's 5% a cell, not the lines mock's 4%, and a forced or bought board carries four books;
  no other game's deal moves). The preset on the lines mock vs the book mock, 2,000 forced features
  each: the special's draw matches the captured weights on both (worst 1.45 points); it expands on
  16.81% vs 17.22% of free spins over 3.0 reels, paying 7.97× vs 8.42× the bet per free spin; books
  retrigger on 3.41% vs 3.44% of free spins and a feature lasts 15.2 vs 15.2 spins; the base game
  triggers on 3.71% vs 3.65% of 20,000 spins (3.62% expected at 5% a cell). **Where they still
  differ:** the book's scatter row pays (decision 1; the book mock pays 0), so every forced or
  bought round's four books pay 20× the bet; books substitute on lines (decision 2);
  `betOptionsName` is declared, lines are 0-based, no `maxWinMp`; the RNG streams differ, so seeded
  boards do.
  **Review of #1120:** the facade reads the `minReels` bridge only on a lines-vocabulary server, so
  `expandingSymbol: {}` (which publishes every candidate at 3) no longer hides a paid 2-reel PIC1
  expansion on the book mock or the partner (`check:expanding-symbol` §7, fails on 47dfc1db). The
  special is priced per line × every payline (`payoutBaseFor` × lines, the book mock's
  `betPerLine × NUM_LINES`), not on the staked total, so a line-config game staked on fewer lines
  than it pays is not underpaid (§3). The test server bounds the draw table (≤ 32 candidates, weight
  ≤ 1,000,000; §9). `check:resume` §8 resumes a ways feature and a cascade base win on the lines
  mock; `check:paytable` pins `PIC8`–`PIC10` as lines markers.

- 2026-10-07 — **The expanding symbol as config** (Phase 2 of
  [book-feature.md](../design/book-feature.md)). **Schema:** `freeSpins.expandingSymbol`
  (`ExpandingSymbolConfig` — `weights?`, `minReels?`; `src/expandingSymbol.ts`): presence is the
  feature (`{}` kept), bad weights / thresholds dropped, kept while free spins are off, last in the
  block. `resolveExpandingSymbol` is the one reader: undefined without the block or with free spins
  off, else the eligible symbols (dealt, a line paytable, not scatter / wild / Hold and Win role /
  token) in dictionary order, weight 1 each unless `weights` names them, threshold
  `DEFAULT_EXPAND_MIN_REELS` (3) unless stated. **Validator** (§3.2): not `lines`, a base-game Hold
  and Win block, a weight on an ineligible / undealt / unknown symbol, nothing left to draw, a
  threshold above the reel count ⇒ errors; a threshold on a symbol never drawn, a candidate with no
  pay at its threshold, the block while free spins are off ⇒ warnings; and two symbols that are both
  scatter and wild ⇒ an error at `symbols` (one book). **Preset:** `bookOfThermopylaePreset()`
  (`src/bookOfPresets.ts`) — the captured numbers in client names, the book as scatter + wild paying
  `3:2 4:20 5:200` (decision 1), +10 retrigger, the captured weights and `minReels: { H1: 2 }`; the
  book mock exports its constants as `BOOK_OF_THERMOPYLAE` (no behaviour change) and
  `pnpm check:book-preset` (in `check:rgs`) holds the two equal through `bookMapping`. Not offered
  anywhere yet (Phase 5a/5c), so no committed JSON. **Capabilities:** `KindCapabilityConfig.expandingSymbol`;
  `bookReveal = kind === 'bookOf' || block` (the transition shim, removed in Phase 7);
  `projectAddOns` reports it, so `/symbols` (book columns), `/win-text` (expanded line) and the
  Game Maker chip follow the block; `sceneSetOptionsFor` passes the same options as before.
  `/config`'s read-only Book-of trigger now keys on the KIND, not the capability. **No UI** for the
  block yet (Phase 5a); raw JSON sets it. **Byte-identity, pinned:** `expandingSymbol.fixture.ts` —
  every committed default's normalized digest equals origin/main's; `check:symbols-kind-gating` —
  every kind's capabilities without the block unchanged, with it only `bookReveal` moves;
  `check:mock-contract` — the block changes no lines or book contract (the mocks deal it in Phase 3).

- 2026-10-07 — **Every free-spins round ends** (review of #1114). An authorable trigger count let a
  retrigger add, on average, more spins than the spin used (two books with +10 ≈ 1.7 per spin), and
  neither mock capped a round, so a feature could never close. **Mocks:** one per-round cap,
  `MAX_ROUND_FREE_SPINS = 200` (exported by `scripts/mock-rgs-server.mjs`, used by the book mock too):
  a retrigger that would take the round past it awards nothing, and award rows are held to it. An
  imported reels mode keeps its stricter 50 (`MAX_STRIPS_ROUND_SPINS`). 200 because a default Book-of
  round reaches 60 in the parity transcripts — a cap of 50 changed four of them. **Validator:** a
  trigger count below `MIN_FREE_SPINS_TRIGGER_COUNT` (3) is an error, for any trigger symbol (any
  symbol lands at least as often as a scatter); `/config`'s How many has `min="3"` (superseded
  2026-10-28, see above). A strip-based
  estimate of retrigger growth was not used: the mocks do not deal from the strips, so it would
  measure a different game than the one dealt. **Bounds:** an award row (or its To) above
  `MAX_FREE_SPINS_PER_ROUND` (200, held equal to the mocks' by `check:freespins`) and a table with
  more rows than the board has cells are errors; the normalizer KEEPS such a row so the server
  refuses the save rather than dropping it; the test server's `validGrid` drops such tables. **Book
  trigger symbol:** `/config` ignores a stored one on a Book-of game (no issue, stripped on save), so
  it can never block Save. **Partner note:** the Free spins section says, on every project, that a
  partner-served game is dealt by the partner's math, not these settings (a reliable "partner-served"
  fact is not available to the page). **Verified:** `check:freespins` — book §9 (two-book trigger:
  12/12 rounds close, none past 200, 8/12 reach it) and lines §14 (one-scatter trigger, 12/12 close)
  each FAIL with the cap removed (6/12 and 12/12 open); book §1's six digests unchanged against
  origin/main; nine lines-mock configurations byte-identical to origin/main (see the PR);
  `freeSpins.fixture.ts` (+10 bound/floor cases).

- 2026-10-07 — **Free spins for Book-of games** (Phase 1 of
  [book-feature.md](../design/book-feature.md)). The **Free spins** section now shows for every
  kind but Hold and Win (`/config` `offersFreeSpins = capabilities.freeSpins`), and the **book mock**
  deals what it says. **Per-kind defaults:** `freeSpinsDefaultsFor(kind)` — `bookOf` 10 / **+10**
  on a retrigger (the captured Book of Thermopylae rule the Book of Borut remake is dealt), every other kind 10 / +5 (`FREE_SPINS_DEFAULTS`,
  `BOOK_FREE_SPINS_DEFAULTS`); `resolveFreeSpins` and `freeSpinsAwardsAreDefault` take them as an
  optional second argument, so every lines caller is unchanged. **Normalizer change:** a retrigger
  table is now kept whatever it awards (its default depends on the kind, which the doc does not
  carry, so a Book-of `+5` must survive); `/config` deletes a table edited back to its KIND's
  default instead. No stored doc changes (none held a default table). **Trigger symbol:** fixed to
  the book on a Book-of game (decision 9) — `/config` shows _the book — S_ read-only; the count,
  on/off, awards and random amounts are authorable. **Contract:** `projectBookFreeSpins` adds
  `freeSpins: false`, `freeSpinsTrigger: { symbol: 'SCAT', count }` (count departures only; an
  authored trigger symbol is ignored and warned once) and `freeSpinsAwards` (departures from the
  BOOK defaults) to the `book` grid, last; a book project departing in nothing else now gets a grid
  for them. **Test server:** `makeBookMock` passes the three fields, through `withPotsOverlay` too.
  **Book mock:** off ⇒ no base trigger, `FORCE_TRIGGER` inert, the boot `config` declares
  `betOptions [10]` so the buy leaves the menu and `bet [1, M]` is refused (errorCode 101, nothing
  charged); a count ⇒ books qualify from it (no top), forced boards hold `max(4, count)`, retrigger
  needs it; awards through the lines mock's `awardTableOf` / `drawAwardFrom` (hoisted to module
  scope, lines deal unchanged); a pot's bonus naming no count is awarded by the host's table.
  **Verified:** new `scripts/check-book-freespin-protocol.mjs` (in `pnpm check:freespins`): §1 six
  seeded transcripts — plain, forced, bought, a narrow pool + authored table, the pots overlay to
  free spins with a pot forced, 3 Pots with a forced trigger — byte-identical to origin/main's book
  mock (digests pinned, taken with `--print --mock` on main's copy); §2–§8 off, count, the +10
  default, tables, random, retrigger table, the overlay composition. `check:mock-contract` (+4),
  `freeSpins.fixture.ts` (+8), `check:rgs`, related `check:all` ids, svelte-check at baseline.
  Not browser-tested. Expanding symbol, scatter pay and books-as-wilds are later phases.

- 2026-10-07 — **A symbol this page marks unused never reaches the game we host.** The lines mock
  already dealt only the in-play pool; three paths did not. The **book mock** owned its ten symbols
  outright, so a Book-of project's unused symbol still landed, could become the expanding special,
  and was declared in the boot `config` (the client builds its spinning reels from that list): the
  contract now states the book pool when it leaves a symbol out (`projectLineSymbols` takes the
  protocol's mapping), the test server passes `grid.symbols` to `createBookMock`, and the mock deals,
  picks and declares only it — byte-identical, over 1,200 seeded rounds, when every symbol is in
  play. The lines mock's **stacked-pictures test deal** put a WILD column on every board whatever the
  config said; it now uses WILD only when a wild is dealt, else the top stacking symbol. The **Hold
  and Win mock** dealt every role symbol (coin, special, meter, unlock) from the block, strips or not;
  `holdAndWinMockInputs` now passes only role symbols a strip deals, and a forced meter whose symbol
  is unused is refused. The validator now refuses a Hold and Win config with no coin or jackpot
  symbol on a strip, or with cash coins and no coin symbol on one (they would land as the jackpot
  symbol, worth nothing in the game). The never-saved banner now says the game plays the built-in
  lines config until the first save, and whether that is the template it shows (it is for lines,
  cluster, Book-of and custom kinds; `templateIsBuiltIn`). Gate: `check:unused-symbols-in-game`
  (each kind's mock, from `mockContractOfBundle`, over base, forced feature, forced meter, forced
  win and big-win rounds; non-vacuous only on a symbol a BOARD lands; the client's mapping read over
  every boot declaration; then the real test server, local mode, dealing every case from the same
  contracts; red on each old path). Client surfaces: [status/engine](engine.md).
  **Deploy note:** the test server works the contract out on demand, from a published snapshot too,
  so on deploy every live Book-of or Hold and Win project whose strips leave a symbol out changes its
  deal with no republish — e.g. a Book-of project with `S` off its strips stops triggering free spins
  naturally (buys and forced triggers still work), and a Hold and Win game's special or meter symbol
  off its strips stops landing. Intended; check live Book-of and Hold and Win projects' strips. The
  one exception: a Hold and Win config with no coin symbol on a strip (now refused at save) keeps
  dealing its coin and jackpot symbols as before, so it does not lose its coins on deploy.
  Not covered: our test server deals a lines-family or Book-of game only the engine's own symbol
  names, so a project with none of them in play is dealt its default set, as before.
- 2026-10-07 — **A pots overlay's coins get a section of their own, Coins, with no badge.** They
  were listed in the Symbols table badged **unused** (or, briefly on this branch, **token**), but a
  coin (a pot's token) is never on a strip and whether it is used is the overlay's call, so
  **Coins** lists each with the pot(s) it fills and its special properties, and nothing offers to
  put it on the reels (a validator error). The Symbols table keeps its **in play** / **unused**
  badges, and Invisible Symbols lists exactly the symbols it does not badge unused, the coins as a
  group of their own, for every kind, saved or not (`symbolUses` in `src/symbolUse.ts`). Detail:
  [status/symbols](symbols.md).
- 2026-10-07 — **Free spins: an on/off switch and a configurable trigger.** A user could not make a
  game without free spins: the lines-family mock (`scripts/mock-rgs-server.mjs`, also serving ways /
  cluster / scatter / custom kinds) hardcoded 3+ SCAT, and removing the Flow's free-spin chain only
  hid the presentation. **Schema:** an optional `doc.freeSpins` block — `enabled?: false`,
  `triggerSymbol?`, `triggerCount?` (`packages/game-config/src/freeSpins.ts`) — departure-only like
  `cascade`: absent ⇒ on, 3+ of the in-play scatter; `normalizeFreeSpins` keeps only departures (trigger fields survive
  `enabled: false`), so every committed default and every authored doc is byte-identical. Read through
  `resolveFreeSpins` / `freeSpinsTriggerIsDefault`; `DEFAULT_FREE_SPINS_TRIGGER_COUNT` (=
  `SCATTER_TRIGGER_COUNT`). "Which symbol is the scatter" is now one helper, `inPlayScatterSymbol`
  (`serverPaytable.ts`), used by `shownPaytable`, the mock contract's scatter pays and the trigger
  default. **Validator:** off + a buy mode (`buyBonus` or presentation kind `buy`) with no
  `holdAndWin`/`potsOverlay` block ⇒ error at `freeSpins` naming the modes (the stock lines / ways /
  scatter templates ship a `bonus` buy, so turning free spins off blocks save until it is removed);
  while on: a trigger symbol outside the dictionary or off the strips ⇒ error, a count above the
  board's cells ⇒ error, no trigger symbol and no in-play scatter ⇒ warning (both exempt beside a
  Hold and Win / pots block). **Mock contract:** the lines-family grid carries `freeSpins: false`, or
  `freeSpinsTrigger: { symbol, count }` in SERVER names via `linesMapping` — only on a departure, last,
  so an un-authored grid is byte-identical; a trigger symbol with no server name is omitted with a
  once-per-project warning (the mock then keeps 3+ SCAT). `testServerManifest.ts` types both; the test
  server's `validGrid` forwards them shape-checked. **Mock:** off ⇒ no base spin, `FORCE_TRIGGER` or
  bought round enters the feature, a bought option is refused at `bet` (errorCode 101, nothing
  charged), scatters still land and pay; the trigger is counted on its own symbol (base + retrigger),
  apart from the SCAT pay; a forced trigger places `count` copies (wrapping past the reel count) and
  never writes a symbol the instance does not deal; `spinTrigger` / bonus snapshots name the real
  trigger. Seeded responses are byte-identical to the old mock for every un-authored configuration
  (default, forced, `WIN_X`, restricted pool, table + buy, ways, stepped, cascade). **`/config`:** a
  **Free spins** section under _How wins are decided_ (lines-family kinds only: not Hold and Win, not
  Book-of) — on/off, **Trigger symbol**, **How many**, the live rule as a hint, its issues inline, and
  a one-line reminder in Bet modes while off. **Rules page** (`engine-layout` `infoRulesWithFigures`'s
  new optional `InfoRuleOptions`, fed from `apps/lines` `infoManifest.ts`): default output unchanged;
  off ⇒ the SCATTER body becomes `UI_INFO_SCATTER_PAYS_ONLY_BODY`; a departing trigger also adds a
  FREE SPINS rule whose figure carries the count and symbol (`4+ SCATTER`, `4+ H1`); both new strings
  are harvested for `/localization` (appended; the heading reuses `UI_TEXT.freeSpins`). **Ships:** the
  rules copy is engine code in the shared runtime, so online games get it only through a **runtime
  release**; the mock/contract side needs the launcher and the test server deployed. **Verified:**
  `pnpm check:freespins` (protocol §6–§9 new, plus `freeSpins.fixture.ts`), `check:info-figures`,
  `check:mock-contract` (+4), `check:rgs`, the game-config fixtures, svelte-check at baseline for
  launcher-api, lines and engine-layout. Not browser-tested. Follow-ups: open item 6.
  **Same day, follow-up — the award is authorable too:** `FreeSpinsConfig` gains `awards` and
  `retriggerAwards` (rows of `{ count, spins, maxSpins? }`, a row awarding for its count and up to
  the next row's) and `randomAwards: true` (each row awards a uniform whole number from `spins` to
  `maxSpins`). Defaults `DEFAULT_FREE_SPINS_AWARD` (10) and `DEFAULT_RETRIGGER_AWARD` (5), the mock's
  `TOTAL_FS` / `RETRIGGER_FS`. `resolveFreeSpins` returns both tables (default ⇒ one row at the
  trigger count) and `randomAwards`; `freeSpinsAwardFor(table, landed, random)` → `{ min, max }` is
  the one lookup (the hint's `describeFreeSpinsAwards` reads through it; the plain-Node mock mirrors
  it and `check:freespins` holds every award the mock deals to it). `normalizeAwardTable` keeps only
  a departure (a table where every row awards the default with no range is not stored; `maxSpins`
  kept only as a real range above `spins`), sorts rows by count, and **keeps duplicate counts**: the
  page validates the doc as edited and Save stays off on an error, and the server rejects the
  normalized doc on the same error, so a duplicate is shown, never silently dropped. Validator, while
  on: a table starting above the trigger count ⇒ error; a row superseded below it ⇒ warning; a
  duplicate count or a `maxSpins` below `spins` ⇒ error; random on with no range ⇒ warning.
  **Contract:** `freeSpinsAwards: { awards, retrigger, random }` (resolved tables), only on a
  departure (`freeSpinsAwardsAreDefault`), appended last; the test server's `validGrid` shape-checks
  it whole. **Mock:** the entry award is the row for the count on the board as dealt (forced and
  bought boards included), the retrigger award the row for what landed during the free spin; the RNG
  is drawn only for a real range with random on, so seeded responses stay byte-identical to `main`'s
  mock in all nine configurations. **`/config`:** **Random amount** switch, **Free spins awarded**
  and **Retrigger adds** tables (index-keyed rows edited in place, sorted at save, duplicate counts
  inline), the hint states the live rule. Verified: `check:freespins` (protocol §10–§13 new, fixture
  extended), `check:mock-contract` (+1), svelte-check at baseline. Follow-up: open item 7.

- 2026-10-03 — **Imported reels modes** (pots overlay open item 00): `importBonus` takes a source's
  free spins / `reels` mode as a new mode of the project's own (id and game type `_2`-renamed,
  identical symbols shared); `potsOverlayMockInputs.modes` carries its strips and pays. Detail:
  [status/pots-overlay](pots-overlay.md).
- 2026-10-03 — **Imported bonuses** (Pots overlay Phase 7, #1022): an optional `imports` block
  (`{mode, importedFrom {project, mode, at}, symbols}`, `src/bonusImports.ts`) and the pure
  `importBonus` / `resyncBonus` / `importableFeatures` (`src/imports.ts`). `holdAndWinBonus` is now
  `holdAndWinBonusFrom` over any config; `removePotsOverlay` shares `takeOutHoldAndWinBonus`. A
  config without an import is byte-identical. Detail: [status/pots-overlay](pots-overlay.md).
- 2026-10-03 — **Pot count 0–5** (pots overlay): the Add-ons section's **How many** picker (also
  offered when adding the overlay) sets 0 to 5 pots through `setOverlayPotCount`; 0 follows the
  coins-only rule. The validator caps an overlay at 5 pots. Detail:
  [status/pots-overlay](pots-overlay.md).
- 2026-10-02 — **Add-ons section** (Pots overlay Phase 5a): a kind-independent section that adds,
  edits and removes the pots overlay and adds a Hold and Win bonus, through the pure merge helpers in
  `packages/game-config/src/addOns.ts` (never a whole-doc reset; clashing names renamed). The page
  passes `{holdAndWin, potsOverlay}` presence into `kindCapabilities` and leaves the win model free
  when the block is the overlay's bonus. Detail: [status/pots-overlay](pots-overlay.md).

- 2026-10-02 — **Hold and Win specials `addRespins` and `upgrade`** (Phase 11a, #995): roles + config blocks (`AddRespinsSpecial`, `UpgradeSpecial`, `UPGRADE_TARGETS`, `jackpotLadder`), validator rules, `/config` editors, and the test fixture `HOLD_AND_WIN_TEST_FIXTURES['pots-extra']`. No preset gains either. Detail: [status/hold-and-win](hold-and-win.md).

- 2026-10-01 — **Game modes registry** (Hold and Win Phase 4M, part 1; design
  [hold-and-win §4.5](../design/hold-and-win.md)). New optional `doc.modes` (`packages/game-config/src/modes.ts`):
  a mode is `{ id, board: reels|respinBoard|wheel|none, gameType?, hud?, music?, counter?, values?, label? }`.
  The built-ins come from `builtinGameModes`: `basegame`, `freeSpins` (game type `freegame`, so every
  mock, facade and padding strip keeps its name), and `holdAndWin` (respin board, game type `respin`)
  when the config has a `holdAndWin` block. `doc.modes` stores only overrides of a built-in and the
  project's own modes; `normalizeGameModes` drops restatements, so every committed default normalizes
  with no block. Read through `resolveGameModes` / `gameModeById` / `gameTypeForMode` /
  `modeIdForGameType`. The validator refuses a base game off the reels and warns on a project reels mode
  with no padding strips. `/config` gains a **Game modes** section (`GameModesSection.svelte`: built-in rows
  with greyed defaults and a Reset, own modes added by id). The Scene Editor gains the screen role
  **game mode** + a mode id (`Scene.modeId`, kept by `normalizeScene` only on that role). Nothing in the
  game reads either yet; the engine mode stack (part 2) mounts mode screens and uses the game types.
  Verified: `packages/game-config/modes.fixture.ts` and `pnpm --filter launcher-api check:scene-mode-role`.

- 2026-09-30 — **Hold and Win block + three presets** (Hold and Win Phase 2). New `doc.holdAndWin`
  (the full option space of the three reference games), `pots` / `classic` / `collector` committed
  defaults generated from `packages/game-config/src/holdAndWinPresets.ts`, `/config` Hold and Win
  section + "Reset to preset", ten Game Maker profile detectors. Dead `listGameConfigTemplates()`
  removed (no caller). Detail: _Hold and Win block + three presets_ above.

- 2026-09-30 (follow-up) — **A History… restore no longer raises "Leave site?".** The restore reloads the page, and with unsaved edits the leave guard added on 2026-09-29 (#869) fired the browser prompt over a restore the server had already applied (cancelling it left a pre-restore doc on a stale ETag). The history dialog already warns that restoring discards unsaved edits, so the restore now marks the doc settled before reloading.
- 2026-09-29 — **Leaving with unsaved config edits now asks first.** The page tracked a dirty state but
  registered no leave guard, so a tool-bar switch, Back, a reload or a tab close discarded unsaved
  edits silently. It now calls the shared `guardUnsavedWork` (`src/lib/unsavedGuard.ts`) — the
  in-app confirm for a client-side navigation, the browser's own "Leave site?" for a real unload.
  See the launcher status entry of the same date for the guard change.
- 2026-09-29 (follow-up, review of #870) — **`/config`'s own server reads ask the authoring mock.** The Paylines preview and "Import from server" (`rgsConfig.ts` `fetchServerBootConfig`) probed `/api/<key>/rgs/engine` — the PLAYER mock, which #870 moved to the published contract. So an author saw their published paylines as "the server's", and an import offered the published prices as changes over unpublished edits (Apply would revert them). Both now probe `/api/<key>/authoring/rgs/engine` (a desktop build's single mock answers that path too). Also: the published derivation now runs the snapshot's config through `normalizeGameConfigDoc`, as the live read and the client do, so a future `normalize.ts` migration reaches the mock and the game alike; and the test server's `refreshContract` re-reads its registry entry after the fetch, so a `/refresh` landing mid-fetch no longer leaves the twin one spin on the published board or resurrects a dropped game. Tests: `check:mock-contract` +1 (drives the real `fetchServerBootConfig`), `verify-test-server-project-pin` 21 → 23, and its register-game guard re-pointed at `testServerRefresh.ts`, where #868 moved the refresh POST (it had been red on `main` since).

- 2026-09-29 (fix) — **The mock deals the board its CLIENT boots: published for players, live for authoring.** Published runtime snapshots (#841) made player boots read the Game Config frozen at Publish, but `/api/game-config/mock` kept serving the LIVE config — so after an unpublished grid/paylines/pool change the mock dealt the NEW board into the players' OLD client (the exact split the endpoint was built to prevent). **Contract now:** `GET /api/game-config/mock?…&source=published|live` (default `published`). `published` reads the snapshot through the same pointer/bundle caches as the player boot (`currentPointer`/`readSnapshotBundle`), including the symbols half (stacked mode, multiplier art from the bundle's baked symbols); a game with no snapshot answers from live and says `source: 'live-fallback'`, like `/api/editor/runtime`; an R2 failure is a 502, never a silent live answer. `live` is the authoring data. Publish's manifest copy is now derived from the bundle it freezes (`mockContractOfBundle`), not a live read. **Test server:** a runtime game gets an authoring TWIN mock at `/api/<key>/authoring/…` that follows `live`; the player mock follows `published`; a standalone build's single mock keeps following `live` (its config is baked from live data). Each channel has its own fingerprint and poll clock. **Launcher:** Live ↗ (Game Maker) and the home game cards build authoring links via `asAuthoringLaunch()` (`$lib/gameLaunch.ts`), which sets `ie_authoring=1` and moves `rgs_url` from `<host>/api/<key>` to `<host>/api/<key>/authoring` — only for the test server's own shape (partner/other RGS untouched). No engine change: the facade uses `rgs_url` as its base and the mock matches routes by suffix. **Tests:** new `pnpm --filter launcher-api check:mock-contract` (16 checks over the real `mockContract`/`publishedRuntime`/route, in-memory R2); `scripts/verify-test-server-project-pin.mjs` 16 → 21 (source per channel, twin swap, separate clocks). **Known seam:** an old test server (before this deploys) asks without `source` and so gets `published` for desktop titles too, until it redeploys.

- 2026-09-29 — **Version history.** Every config save backs up the version it replaces
  (`config/backups/`, newest 20, at most one every 5 minutes; a restore or an overwrite always
  backs up) — server side in [launcher.md](launcher.md) 2026-09-29. `/config` has a
  **History…** button (shared `$lib/DocHistoryModal.svelte`) that lists them and restores one through
  `POST /api/game-config/backups?project=` with this tab's ETag, then reloads. Build + checks green;
  Live (#847): the button renders and `GET /api/game-config/backups?project=test2` answers 200 (empty —
  no config save since deploy). ⏳ A config restore not click-tested (the flow restore was; same modal).
- 2026-09-29 — **Scatter pays authorable, import from a pasted partner capture, a paytable drift
  banner + publish/deliver gate, RTP + max win on the info page.** Full write-up: _Scatter pays,
  pasted partner captures, the paytable gate, RTP + max win_ above. New: `shownPaytable`,
  `DEFAULT_SCATTER_PAYTABLE`, `partnerPaytableDrift`, `doc.partnerPaytable`,
  `POST /api/game-config/server-paytable`, `paytable-drift` publish refusal, `--allow-paytable-drift`,
  `infoPageFigures`, rule `figure`s, `SCATTER_TRIGGER_COUNT`. Engine change ⇒ a runtime release.

- 2026-09-28 (security) — **`/api/game-config` and `server-paytable` now refuse a project the
  caller cannot access.** Both resolved whatever `?project=` they were handed once the ROLE had the
  `gameConfig` tool, so any Game Config user could read — and, through `PUT`, overwrite in R2 —
  another client's math contract by editing one query param. `gameConfigScope` is gone; the routes
  call the launcher-wide `requireProjectScope(user, project)` (`toolScope.ts`) after
  `requireGameConfigAccess`, which now returns the user. The rule is the selector's own
  `canAccessProject`; an inaccessible or unknown key is a **403** (never a 404, so the endpoint is
  no oracle for which keys exist). The no-`?project=` default (`cloud`) is checked like any other
  key: every user is granted it, so it is refused only when its row is gone, and then there is
  nothing to write. The `/config` page always sends `?project=` from its loader, so an author on a
  project they can reach sees no change. Shared with win-text, symbols, sounds, the component
  routes and publish — the whole story, the checks and what is still owed are in
  [launcher.md](launcher.md) Recent changes.

- 2026-09-28 — **Import paytable from server.** A reviewed, never-auto-saved way to author the
  paytable a published game's server declares: button in the Symbols panel → `ConfirmDialog` with
  `now → server` per symbol → Apply writes the changed rows → Save as usual. New endpoint
  `GET /api/game-config/server-paytable`; `pickMappingForConfig` and `readMappedPaytable` moved into
  `rgs-translator-eagaming` so the facade and the launcher share one reading of the wire; the
  `/api/game-config` gate extracted to `gameConfigAccess.ts`. Full write-up: _Paytable import from
  the game server_ above. Fixture `scripts/verify-server-paytable-import.mts` (31).

- 2026-09-10 (follow-up) — **The desktop publish path pins itself, with no desktop-launcher change.** The desktop launcher's `publish_game()` writes `test_server/games.json` itself and REPLACES the entry, so every desktop publish shipped unpinned and wiped any pin a CLI run had set. `POST /api/launcher/register-game`, which that launcher calls right after, already carries a validated `project`, so it re-stamps the pointer via `pinTestServerGameToProject()` (same If-Match + retry CAS as `upsertTestServerGame`) — idempotent on every publish. Four rules, each with a failing-without-it test in `verify-test-server-project-pin.mjs` (14 checks): it PATCHES and never CREATES (`no-entry` is reported instead); it spreads the existing entry; it writes nothing when the pin is already right (the `/refresh` it triggers re-hydrates every bundle); and it is non-fatal (`pin` rides back in the response). Seam: `/refresh` coalesces, so a pin written mid-refresh lands on the server's next hydrate. **Lesson:** scope a mutation test to the function under test — an unscoped `replace(…, 1)` mutated the sibling writer and the suite "passed" on the wrong code.

- 2026-09-10 (fix) — **The live contract pull asked for the GAME key where it needed the PROJECT key, so every desktop-published game ignored its config.** `refreshContract` requested `project=<gameKey>`, right only because online publishes use `key = projectKey`; a desktop title (`waysofwavesbuild` → project `test6`) got a 401 and fell back to the mock's built-in 5×3 Hot Fruits default while its client drew the authored stepped `ways` board. Symptoms looked purely presentational: an undeclared `L5` (from `PIC7`) drawn as a flat sprite, and the bottom row never exploding because the client's last visible row was the facade's padding. **Fix:** `TestServerGameEntry.projectKey`, written by `publishGame.ts` and `publish-game-bundle.mjs` (`--project` / `--launcher` / `--read-token`); `refreshContract` reads `meta.projectKey ?? key`. The CLI publisher now spreads the previous entry and accepts `--protocol ways|cluster|scatter`; a game with no pointer logs one line on its first spin. **Lesson:** a synchronous `check()` over async assertions printed ✓ unconditionally — make one async check fail on purpose before trusting a green run.

- 2026-08-27 (fix) — **Emerge: refills overlapped survivors, and un-authored intros paid the long cap.** (1) `tumbleBoardAppear` now runs in two phases — survivors vacate (awaited), then arrivals surface — because a refill's seat is often the seat a survivor is still leaving; the survivors' `land` beat runs alongside the arrivals, not before them. (2) `INTRO_BEAT_CAP_MS` (2000 ms) is paid only when `hasAuthoredSymbolState` says the intro is authored; an inherited `land`/`static` gets `TRANSIT_BEAT_CAP_MS`, so an un-authored emerge costs exactly what the slide costs (1500 ms/step, asserted as that equality). `verify-swap-in-place-mode.mjs` asserts both on the virtual clock. **Lesson:** a presentation fixture needs at least one assertion denominated in milliseconds — every earlier assertion was about order and content, and both defects were about time.

- 2026-08-27 — **Emerge governs a cascade WIN too, asymmetrically.** `bookEventHandlerMap.tumbleBoard` picks its arrival from the same `swapStyle` as the reveal. A cascade has two populations: refills APPEAR (`duration: 0`, `intro`, emerge cue) while survivors still SLIDE (200 ms, `land`), identified by object identity against `stateTumble.adding`. Filling holes in place instead would produce a board different from the one the server scored — refills stay stacked above survivors (`combineTumbleReel`'s gravity model). Known seam: a flow-v2 doc that owns `tumbleBoard` bypasses this branch and must author `tumbleBoardAppear` itself.

- 2026-08-27 — **Third swap style `emerge`: the board surfaces in place, nothing travels.** `SWAP_STYLES` gained `'emerge'`; `emergeRevealBoard` is the column cascade's skeleton with both motions removed, and a new `tumbleBoardAppear` cue places each symbol at `duration: 0` playing a new authored `intro` state. Decisions: a cue of its own rather than a zero-duration slide (a slide keeps its tween-then-`land` contract); the intro state is set BEFORE placement, or the resting art pops for one frame; default stagger `0` (an emerge "appears", a cascade is sequential). `normalizeReelBehaviour` is written against `SWAP_STYLES` — a per-literal check silently dropped `'emerge'` on save. `swapStyleUsesColumnStagger` is the one home for which styles spend the stagger.

- 2026-08-21 — **The clear step works under a column cascade, per column.** `clearBoard` needs only `swapInPlace` now: under `dropIn` it clears the whole board before the drop, under `columnCascade` it REPLACES that column's drain (`clearOutgoingSymbols(reelIndex?)`; resolved flag `boardClearsOutgoing`). The cascade reads the flag once before the sweep. **Load-bearing:** `tumbleBoardRemoveExploded` takes an optional `reelIndex`, because concurrently staggered columns would otherwise remove a neighbour's mid-explosion symbols; absent ⇒ every column (parity).

- 2026-08-21 — **Reel behaviour moved from the Scene Editor into this config.** `swapInPlace` / `swapStyle` / `columnStaggerMs` lived on the per-`layoutType` `reelGrid` node, so one game could roll in portrait and swap in landscape. They moved verbatim into a `reelBehaviour` block (`packages/game-config/src/reelBehaviour.ts`, **Reel behaviour** panel), plus `clearBoard`. Dependencies live in `resolveReelBehaviour`, never re-gated at a call site; a stored value survives its preconditions being switched off (panel + validator say it is inert). The engine reads it through `deps.reelBehaviour` on `createGameState`, passed as an accessor so the live runtime bundle isn't frozen out. Fixtures: `reelBehaviour.fixture.ts`, `verify-swap-in-place-mode.mjs`.

- 2026-08-21 — **A `ways` game's grid never reached the mock at all** (#432, follow-up to the entry below). Probing the newly-live contract endpoint for `test3` returned `{"protocol":"ways","cascade":true}` — **no `grid`**. `projectGrid` derived a board for `lines`/`cluster`/`scatter` and returned `undefined` for everything else, on the written reasoning that "`ways` needs nothing beyond the board". That is backwards: for the lines mock **the board IS the grid**, so every ways project has silently fallen back to the shared `apps/lines` 5×3 no matter what it authored — which is the whole of the reported 8×4-vs-5×3 mismatch, and was invisible while the contract only ever moved at publish time. Now only `book` is exempt (it runs `createBookMock`, which owns its own board and is handed no grid).

  A ways/cluster/scatter config legitimately carries **no paylines**; the payline requirement already applied only to `lines`, and the mock generates a full-coverage set from the dimensions for its reveal shape (the ways evaluator ignores it). Also removed a stale "Lines protocol only" claim on an orphaned doc comment that described `projectGrid` but sat above `projectCascade`.

  **Verified live** — `GET /api/game-config/mock?project=test3` now answers `grid: { reels: 8, rows: 4, paylines: [], symbols: [PIC1…PIC6, SCAT] }`. **Note the general lesson:** making the pipe live is what proved the pipe was empty. The endpoint is now the cheapest way to ask "what math is this project actually dealt?" — worth reaching for before a network-probe session.

- 2026-08-21 — **The mock RGS now FOLLOWS the config instead of being pushed a copy of it — no republish.** Owner hit `[game-config] error: the RGS deals a 5×3 board but this game draws 8×4` on the live `test3` and asked the right question: _"I want the RGS to always work with whatever I set in the project config — why do we always have to update the server manually?"_ The answer was that the mock's whole math contract (grid, paylines, in-play symbol pool, wild, cluster/scatter shape, `cascade`, protocol) travelled ONLY at publish time, frozen into `test_server/games.json`, while the client reads `/config` LIVE. Two sources for one fact, one of them a snapshot — so drift wasn't a bug in the sync, it was the design. The 2026-08-20 mismatch check below made the drift visible; this removes it.

  **The mock PULLS.** `publishGame` stamps `docBase` + `readToken` into the manifest entry — a pointer, not a copy — and `services/test-server/server.mjs` re-reads `GET <docBase>/api/game-config/mock?project=…&k=…` (TTL ~10s per game, awaited on the RGS path so a change lands on the very next spin, not the one after) and rebuilds that game's mock the moment the answer's fingerprint changes. Player **balances carry across** the swap; open rounds are dropped (a round dealt on the old grid cannot settle on the new one) and `configSent` resets, so the client's next `config` event describes the board actually being dealt.

  **One derivation, two paths.** All of `projectGrid`/`projectWild`/`projectLineSymbols`/`projectSymbolPaytable`/`projectCascade`/`protocolFor` moved out of `publishGame.ts` into `mockContract.ts` behind `resolveMockContract(projectKey)`; publish snapshots what it returns and the new endpoint serves it verbatim. The snapshot can therefore only ever be an OLDER copy of the live answer, never a different one — which is the property that makes the fallback safe. The endpoint is gated by `projectAllowsRead` (the same public read token the running game already uses; the test server needs no secret of its own) and the live answer goes through the same defensive `validGrid` the external manifest does.

  **Best-effort by construction:** no pointer (an entry published before this, or by the standalone/desktop script — neither can mint a read token), an unreachable launcher, or a malformed answer all leave the running mock untouched, and a failure is cached for the same TTL so a down launcher is asked once per window. Verified end to end offline — a fake launcher + the real server in `TEST_SERVER_LOCAL` mode: a published 5×3 snapshot deals 5×3, the "author" edits to 8×4 with no publish and no `/refresh`, the very next spin's `config` event declares **8×4**, and killing the launcher entirely keeps it dealing 8×4 rather than breaking play.

  **What did NOT change, deliberately:** a real RGS stays authoritative. That direction is a certification requirement, and `__IE_SERVER_CONFIG__` still outranks the local config. This only makes OUR mock — which has no math of its own to defend — derive its answer from the project instead of from a stale copy of it. `warnOnServerGridMismatch` stays for exactly the cases where the server genuinely isn't following (no pointer, launcher unreachable, real RGS) and its message now says so instead of "re-publish the game". Tool guides updated ([game-config](../tools/game-config.md) _Reaching the server_, [test-server](../tools/test-server.md)).

- 2026-08-21 — **A scatter math verifier — and it says the live `test5` pays 413x per spin.** `waysmath` measures a ways doc; `scattermath` is its sibling for the model that pays by COUNT ANYWHERE, with the two things that model needs and a per-line tool cannot express.

  **A threshold has to be read against the BOARD.** `minCount` only means anything if it sits meaningfully above the average number of a symbol on a board; below that, paying is the DEFAULT state and not paying is the rare event — a different game from the one the config appears to describe, and invisible in every number a per-line tool prints. So the headline is not the RTP, it is `expected` vs `minCount` per symbol. The RTP follows from it.

  **And the cascade is part of the measurement.** A scatter game tumbles, so its return is chain-dependent and a single-board RTP understates it by whatever the chain multiplies. `docs/design/game-type-templates.md` recorded that as the reason the ways verifier does not cover cascade RTP; this closes it. Each spin is played to the end of its chain, refilling from the same strips, and the tool reports how often the chain hits the mock's 12-step cap — a chain that keeps hitting it is a game that never settles.

  **What it says about `test5`** (8x8, 64 cells, `minCount: 9`): four of eight symbols average AT OR ABOVE the threshold (H4 11.4, L2 11.7, H2 9.9, L3 9.0 per board), so H4 pays on 80% of dealt boards and L2 on 81%. Hit rate **100.00%**, average chain **12.00** tumbles, **99.8%** of spins hit the cap, RTP **41,355%**. That is the measured form of the owner's report that the win frames looked wrong — the board comes to rest still paying because the cascade is cut off, every spin. A `--min-count` sweep (the flag exists so a threshold can be TRIED before it is authored) puts the knee around 16-20: 14 → 8,029% / 71% hit / 2.7% capped; 16 → 1,082% / 33%; 18 → 233% / 12%; 20 → 51% / 3.2%.

  **`scattercrosscheck` holds the doc-scorer against the mock's `evaluateScatterPays`** over 80,000 random boards, in four configurations — with and without a wild, against a SPARSE table (whose gaps are where a threshold lookup and an exact-match lookup diverge — the mock shipped that bug once) and a DENSE one that makes every board pay so the agreement is not mostly-empty. The dense case earned its place immediately: the first version used a low `minCount` against the sparse table and produced identical win counts at 8 and 2, because a count below the table's floor finds no row to price it — agreement about nothing, which the numbers made obvious.

  Scope is stated in the output and is narrower than it looks: base-game symbol pays only, no free-spin feature (its award structure is not in the config), and no multiplier COLLECT — which symbol carries a multiplier and what values it takes are invented by the test server, not declared. Lives in `tools/game-config-spike` beside the ways arm. eslint clean.

- 2026-08-21 — **`cascade`: the first BOARD MECHANIC the config states, and it defaults off the win model.** Owner's live `test5` scatter game was not tumbling, and asked for the switch to live in the pipeline UI — "but I also think it should be automatic, since we already set the game's type". Both, and in that order: `cascadeDefaultFor(type)` says `cluster`/`scatter` tumble and `lines`/`ways` do not, and `doc.cascade` overrides it when a project disagrees. Read through `resolveCascade`, never off the field, for the same reason `resolveWinModel` exists — otherwise "absent means it depends on the type" gets re-implemented at each site and eventually mis-implemented at one.

  **Deliberately NOT a field inside `winModel`.** A cascade is a board mechanic rather than a template ([game-type-templates.md](../design/game-type-templates.md) Phase F), so a lines game is allowed to tumble and a cluster game is allowed not to. Folding it into the model would have made those two states unsayable.

  **The storage rule is the whole risk.** `normalizeCascade` keeps the field ONLY when it departs from the type's default, so a cluster game that simply tumbles stores nothing and every doc authored before this is byte-identical — the same invariant `normalizeWinModel` holds by dropping `lines`. `/config`'s setter mirrors it exactly (choosing the default DELETES the field), because a page that writes the agreeing value back makes the doc look dirty, save, and come back changed. 26 assertions in `packages/game-config/cascade.fixture.ts` pin both halves; `check:game-config-defaults` confirms all three committed templates unmoved.

  **Reaching the game:** `publishGame` syncs an explicit departure into the test-server manifest entry (`cascade`), where it outranks the protocol default. Also fixed on the way past: the panel's hint still said a non-lines model "plays as lines regardless of what is saved here", which stopped being true when the ways, cluster and scatter evaluators landed — it now says the model is honoured end to end and that changing it needs a republish. Tool guide updated ([docs/tools/game-config.md](../tools/game-config.md), _Tumbling (cascade)_).

- 2026-08-20 — **A client/server board mismatch is no longer silent: the game says so at boot.** `test4` (a cluster project) "stopped working" the moment its grid went to 6×6. It was not the grid: `boardDimensions()` sizes the board off the authored `numReels`/`numRows`, which an online project fetches LIVE, while the mock RGS sizes ITS board off the copy of that grid synced into the test-server manifest (`test_server/games.json`, field `grid`) at PUBLISH time. `test4`'s entry carried no valid grid, so `makeMock` fell back to the shared `linesGrid` default — the client drew 6×6 cluster while the server dealt `apps/lines`' 5×3, 20-payline, PIC/SCAT board. Diagnosing that took a network-probe session, because **both numbers were already in the client and nothing compared them**: the server overlay only ever consumed `window` to size the cosmetic spin blur (`serverPaddingReels`).

  **The check is `warnOnServerGridMismatch()` in `engine-game`'s `gameConfig.ts`**, and it is fired from BOTH ends because neither alone is sound. `Game.svelte` calls it at boot — deterministic today, since `<Authenticate>` gates the game's mount on the very request whose `config` event publishes `__IE_SERVER_CONFIG__`, so the declared window is already in. `serverConfig()` calls it too, so a host that mounts the game first and authenticates after still gets the check on the next accessor read instead of silently never. It latches on the first config that actually declares a `window`, so it costs one comparison rather than one per render, and `resetGameConfigCache()` releases the latch — a verdict reached before the live runtime bundle landed was reached against the COMPILED template's board, not the authored one.

  **`console.error`, not `warn`**, matching this file's existing rule: an error is for a config that cannot render what it claims. Every cell outside the server's board stays empty and wins are scored on a grid nobody is looking at, which is not a cosmetic drift. A config with no `window` decides nothing, so a host that omits it (plain `rgs-requests`, the real engine RGS) is byte-identical to before.

  Verified live, both directions, against `apps/lines` on the Play4Fun facade + the standalone mock: `REELS=7 ROWS=7 node scripts/mock-rgs-server.mjs` → `[game-config] error: the RGS deals a 7×7 board but this game draws 5×3 …`, exactly once despite the dev double-mount that prints the neighbouring `symbols.W` warning twice; the same mock at its default 5×3 → silent. `tsc --noEmit` on `engine-game` shows the same three pre-existing errors as `origin/main` and no new ones; eslint + prettier clean.

- 2026-08-20 — **Docs that already hold an un-scopeable atlas ref are repaired on the ship path — the layout doc and component defs join the clips and card params.** The picker no longer writes these refs, but every doc authored before that still carries them. **What this restores is the atlas PIN, not missing art:** since `parseScopedFrameRef` degrades an un-scopeable prefix to the bare frame name, the art already renders — what it loses is the scoping, so two sheets packing the same frame name collide in the flat texture cache and the last-loaded one wins. That is the silent wrong-art-in-game failure the scoping was introduced to end, and it is what this closes.

  **One new repair, wired at the seams that already existed.** `repairLayoutDocAtlasRefs` runs inside `editorStorage.loadDoc` — the ship-path loader every downstream reader goes through (the runtime bundle, the editor-art export, the bake's `/api/editor/doc`) — while the editor's own `loadDocWithEtag` stays untouched, because it backs the compare-and-swap and a save must round-trip what it loaded. It covers a sprite's `assetKey` (a WHOLE atlas ref, unlike every other field) and its `region`, plus `componentInstance` param values. Component defs need a second entry point: `loadComponent` has no client key, so `repairComponentDefsAtlasRefs` runs where the defs are resolved and the client key is in hand — beside `resolveRigKeysForComponentDefs`, the post-resolve fixup it is the atlas twin of.

  **A false alarm found while wiring it:** `collectArtRefs` added a sprite's `region` to `usedRegions` RAW, but a region can itself be a scoped ref (what an image-kind param binding stores). The dangling guard then compared `<assetKey>::<frame>` against bare region names and reported a perfectly good frame as "in NO shipped atlas". It now parses the region the same way `LayoutNodeView` does, and adds the pinned manifest to the export set.

  **The candidate test is deliberately loose**, matching the clip and card-param repairs: `needsAtlasRefRepair` accepts any path-shaped prefix, so a non-art param value containing `::` IS offered to the resolver. That is safe — a repair can only make a ref MORE specific, so an unresolvable prefix comes back untouched — and costs one cached R2 listing. The fixture pins it rather than pretending otherwise, because the alternative (tightening by param KIND) needs the component defs at `loadDoc` time, which it cannot see.

  Verified: new `apps/launcher-api/atlasRefRepair.fixture.ts` (18 assertions, bundled with the esbuild recipe in `apps/launcher-api/CLAUDE.md`) drives the walk with a STUB resolver, so what is under test is which fields carry an atlas ref and — the half that matters more — what is left strictly alone: prose, a rig bundle name shaped like a scoped ref, a `spine`-kind param default, a text node, a non-string param, and a correct ref. The stubbed resolver is also how the loose-candidate behaviour got caught: the first run showed a prose value being offered to it, and the assertion now states that contract instead of a wrong one. `launcher-api` builds clean; eslint clean on the changed files.

- 2026-08-20 — **The region picker now stores a scopeable atlas key — the root cause behind the missing card art, fixed at the source.** The earlier fix repaired `/config`'s refs on the way out; this stops them being written wrong. `RegionPicker` scopes a pick by its `sheets[].key`, and for a Sheet-Maker sheet that key came from `listSheets`, which reports the R2 output PREFIX (`…/sheets/S_Gem/`). The editor-art export registers a sheet's textures under its MANIFEST key, so every scoped pick from a sheet named a namespace nothing registers — silently, in all four tools that write scoped refs (`/editor`, `/components`, `/symbols`, `/config`), not just the config.

  **`SheetAsset` gains `manifestKey`; `key` is untouched.** Changing `key` is the tempting one-liner and is wrong — that field is the R2 prefix the FTP browser and the sheet tool address a sheet by. The new field is resolved in `listSheets` from ONE recursive listing of the sheets root rather than a `resolveManifestKey` round trip per sheet: this runs on ordinary page loads, and N sequential R2 listings is the sort of cost that quietly makes a tool slow to open. Only files DIRECTLY in a sheet folder count — not a shortcut, but a match for what `resolveManifestKey`'s delimited listing can see, since counting a nested JSON here would let the picker name a manifest the repair pass would never resolve to.

  **All four picker lists were the SAME hand-copied derivation**, which is how they could have drifted apart without anyone noticing. They now share `pickSheetsFrom` (`$lib/pickSheets.ts`), and `pickManifestKey` — "which of a folder's JSONs IS the manifest" — has one implementation used by both the picker's listing and `resolveManifestKey`. A disagreement between those two is precisely the bug, so they no longer get to disagree. A sheet with no resolvable manifest is still listed under its prefix: its frames stay pickable, and a ref scoped by it degrades to the bare frame name rather than vanishing.

  Verified: new `node apps/launcher-api/pickSheets.fixture.ts` (12 assertions, runs directly because `$lib/pickSheets.ts` is dependency-free by design) pins the manifest choice, the folder attribution including the nested-JSON trap and a JSON-less sheet, and — the regression itself — that a sheet WITH a manifest can never yield its output prefix. `launcher-api` builds clean; eslint clean on the changed files.

- 2026-08-20 — **`/config`'s Identity section is gone — three of its four fields were write-only.** Owner: "I want you to do that only if they are used, otherwise I want them removed". They are not used. A whole-repo search for `providerName` / `gameName` / `gameID` found **no reader**: only the `GameConfigDoc` type requiring them, the six `apps/*/game/config.ts` samples declaring them, the committed defaults, and fixtures setting them to satisfy the type. The section's own hint claimed they were "shown on the info page and used in the RGS handshake" — neither is true here: the info page renders from `infoManifest`, the RGS handshake goes through the Play4Fun facade which sends none of them, and the on-screen title comes from the launcher's project name via `applyHudGameNameDefault`. The only `gameID` in the RGS code is a COMMENT in `Authenticate.svelte` showing what a Stake RGS sends BACK. So the fields asked an author to invent values that changed nothing, which is why every project still read `sample_provider` / `0_0_lines` — there was never a reason to edit them. **`rtp` stays** (it is read — `gameProfile.ts` renders the "97% RTP" line), so the section is now "Return to player" with that one field. **The doc fields stay in `GameConfigDoc`**: that shape mirrors the upstream Stake config and is the contract if this ever talks to a Stake RGS directly, and removing them would churn six app configs, three committed defaults, the normalizer and every fixture for no gain. A comment at the old site records what happened and the condition for giving them a UI again — something reads them, and then seeded from the project's client + name rather than typed. This supersedes the previous suggestion to seed them from the project: seeding a field nobody reads is still a field nobody reads. Doc (rule 9): `docs/tools/game-config.md`'s panel list now describes a **Return to player** panel and records why the Identity trio went.

- 2026-08-20 — **The lines template advertised a payout no player could win.** Owner's `/config` on `test4` showed `symbols.W.paytable — W pays in the paytable but appears on no reel strip`. It is not a `test4` problem: the committed **`lines.json` template** carried it (`W` = `{3:5, 4:10, 5:20}`, on no strip), so EVERY project seeded from lines inherited an unwinnable advertised payout — `ways` and `scatter` were already clean. `validateGameConfigDoc` has flagged exactly this for a while ("the `W` bug, generalized"), so the warning was correct and simply unactioned. **Behaviour-neutral to remove:** `projectWild` (publishGame) gates the mock's wild on the SAME `symbolsInPlay` set — "a wild that merely sits in the dictionary with a paytable but is never dealt stays wild-less" — so nothing read the row except the INFO PAGE, which showed three payouts a player cannot collect. Fixed at source (`apps/lines/src/game/config.ts` → `paytable: null`) and regenerated. **The alternative fix was deliberately NOT taken:** putting `W` on the strips would make the wild actually deal, which changes hit frequencies and starts feeding the mock a wild — that is game MATH and belongs with a math export, not a lint fix. The residual warning is now the milder branch of the same rule (`W is in the dictionary but appears on no reel strip`), which is the honest state: the sample declares a wild it does not deal. **Existing projects keep the old row** — their authored config lives in R2, so `test4` needs "Reset to template default" or W's paytable cleared by hand to clear the warning there. Also: the bet-mode **RTP** input gained the `min`/`max` bounds the identity RTP already had (both were already `type="number"` — an earlier claim that RTP was free text was wrong). Both apps build; eslint clean.

- 2026-08-20 — **A ways math VERIFIER — so an arriving math export can be checked instead of trusted.** `apps/ways` ships cosmetic padding reels and says so in `config.ts` ("inventing those here would be fabricating game math"); `apps/lines` ships real 217-cell strips that came from the math SDK export. The export itself has to come from a math engine, so the gap that COULD be closed here is the check that receives one. `pnpm --filter game-config-spike run waysmath` reads any Game Config doc, deals boards off its strips (independent uniform stop per reel, `numRows` consecutive cells with wraparound — the property a uniform strip set does not have), scores them with the ways rule priced per WAY (`totalBet / waysCount`, #357), and reports RTP, hit rate, best spin, scatter-trigger rate and per-symbol contribution. Everything is read from the doc — paying symbols, wilds, scatters, board shape — so it verifies any project, not just `apps/ways`. **What it says about the current placeholder:** 0.13% RTP against a declared `rtp: 0.97`, a 3+ scatter board **1 spin in 6** (lines, for contrast: 1 in 1,190), and a declared wild `W` that appears on no strip and therefore can never land. **Two guards against the tool itself lying.** `waysCrosscheck` holds the doc-scorer against `mock-rgs-server`'s `evaluateWays` over 40,000 random boards — symbol, run length, ways count AND pay amount, with and without wild substitution — because a second implementation of one rule is how a measurement quietly stops describing the game; the mock evaluator can't just be imported, being bound to its own PIC/SCAT vocabulary and hardcoded paytable. And the tool REFUSES to print an RTP for a non-`ways` doc (it would understate the return by the ratio of the two divisors and still read like a measurement) — it prints the strip diagnostic and stops. It also prints its own scope every run: base-game symbol pays only, no free-spin feature (the award structure isn't declared in the config, so no total RTP is computable), and the reminder that the client never computes wins — the RGS does, and in production it is external. Lives in `tools/game-config-spike` rather than a new workspace package, deliberately: adding one churned `pnpm-lock.yaml` with unrelated lingui peer re-resolution, which CI's `--frozen-lockfile` would have had to swallow. Verification tooling only — no engine or runtime change.
- 2026-08-19 — **Per-type committed defaults: `scatter` ships its own, and a silently-dropped tier set was repaired.** `gameConfigDefaults` had exactly one template (`lines`) and fell back to it for every other type, so a project marked anything else inherited the lines dictionary and its 20 paylines. `scatter.json` now ships with `winModel: {type:'scatter', minCount:8}`, the minimum **derived from the game's own paytable** rather than written down (a game whose smallest paying row is 8 has `minCount: 8` by definition; hard-coding it would let the model drift from the payouts). Measured: ways 3, cluster 5, scatter 8. **⚠️ Regression found + fixed here:** the generator reads `winLevelMap.ts` as a sibling of the config, and Phase A moved `apps/lines`' copy into `engine-game` — the surrounding `try/catch` cannot tell "this game has no tiers" from "the file moved", so regenerating silently dropped **all 10 win tiers** (112 lines) from the lines default while still validating clean. Now tries sibling → `engine-game`, and **warns loudly** when neither is found. **`ways`/`cluster` are deliberately unregistered:** their upstream sample configs ship `paddingReels: { basegame: '', … }` — empty-string placeholders, and the strips are the in-play gate, so such a default would seed a blank board. Closing it needs real strips authored in those configs; synthesizing them is game math, not packaging. `--check` stays green and usable as a CI gate.

- 2026-08-19 — **`winModel` on `GameConfigDoc`** — `lines` | `ways` | `cluster` | `scatter`. The
  `lines` arm carries no payline data and `normalizeWinModel` DROPS it, so every older doc is
  byte-identical; read it via `resolveWinModel()`, never `doc.winModel`. A non-lines doc skips the
  payline checks and gets its own bounds check.

- 2026-08-07 — **Payline coverage-regeneration + per-project wild on the mock RGS.** Two follow-ups to
  the per-project grid (#259): (a) the lines mock now regenerates a full-coverage payline set
  (`standardPaylines`/`coversAllRows` in `scripts/mock-rgs-server.mjs`) when a game's authored lines
  don't touch every row of its (resized) grid — fixes "nothing pays on the bottom row" on a board that
  outgrew its 5×3 lines; (b) when a wild symbol is IN PLAY (on the strips) with a paytable, the mock
  declares/deals/pays `WILD` with left-align substitution (facade maps `WILD → W`), so an in-play `W`
  finally pays. Chain: `publishGame.projectGrid` adds `wild` (via `symbolsInPlay` + the symbol's
  `special_properties`) to the manifest `grid`; `testServerManifest` carries `grid.wild`; the test
  server's `validGrid` passes it through to the lines mock. Wild keys off the SAME in-play gate as the
  paytable, the roll and `/symbols` — a dictionary-only paytable stays dead everywhere. No snapshot /
  no in-play wild ⇒ committed default ⇒ Hot Fruits / Book of Borut byte-identical. Verified offline
  (`node` fixture, 20 assertions: default parity, 5×5 coverage, wild-substitution math).
- 2026-07-27 — **Per-payline colours.** Optional `paylineColors: Record<lineId, '#rrggbb'>`
  (not part of a math export); `paylineColor(lineIndex)` feeds all three `winLineShow` sites, and
  `WinLine.svelte` publishes the colour as `stateGame.winLineColor` — the hook any component can
  read to tint itself to the winning line.

- 2026-07-27 — **Fix: online reel stopped rolling.** The grid-dimensions `rebuildBoard()` reassigned
  `stateGame.board = buildBoard()`, orphaning the `enhancedBoard` (createEnhanceBoard) that closes
  over the board array at module init and drives every preSpin/spin/settle — so online (the only path
  that calls `rebuildBoard`, after the live bundle lands) the rendered reels were static while spin
  animated the old detached reels. Fixed by rebuilding IN PLACE (`stateGame.board.splice(0, len,
...buildBoard())`) so render + enhancedBoard stay on the same reels. Also repointed the dangling
  `boardRaw()` `board` reference (left undeclared when #97 removed `const board`) to `stateGame.board`.
  Ships to online games via a Runtime release.
- 2026-07-24 — Phase 5: `publish-symbol-defaults.mjs` now gates its symbol set on the AUTHORED game
  config (fetched from `GET /api/game-config/doc`) when a project has one, falling back to the
  compiled module — so the Symbols grid mirrors what actually ships. Fixed a self-inflicted
  regression: `constants.ts` (imported standalone by that script) must not pull in
  `gameConfig`→`editor-scenes`, so the `paddingReels()` accessor moved to `gameConfig.ts` and its
  consumers import it there.
