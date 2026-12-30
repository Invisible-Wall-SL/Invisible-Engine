# Engine & games — status

> Design: [flow-driven-game](../design/flow-driven-game.md) · [live-assets](../design/live-assets.md) · [games-deploy](../design/games-deploy.md) · [delivery-builds](../design/delivery-builds.md) · Agent: `.claude/agents/engine-pixi-svelte.md` · Older entries + build records: [engine-history.md](engine-history.md)

**One-line state:** Shipped — the shared runtime (`runtime:lines`, built from `apps/lines` + `packages/*`) carries every scoped feature on `main`; the `apps/{lines,cluster,ways,scatter,number-picker,price}` are dev/reference games, and `lines`/`bookOf`/`ways` have rich (art-bearing) reference scene sets.

## Current state

What runs on `main` today (this is the ENGINE side — the runtime + reference games, not a launcher tool). Online games run the SHARED `_runtime/lines` bundle; `apps/lines` is its source.

- **Symbol sizing** — sprites are plain `contain`-fit to the cell by their native art aspect; RIG symbols contain-fit the rig's authored box (`skeleton.{x,y,width,height}` — the Rigger's Bounds frame), CENTRED on that box via `<RigProvider anchor={0.5}>` (2026-09-02, as `centreBox` until 2026-10-20), to `SYMBOL_SIZE × SYMBOL_RIG_FILL` (rig-only shrink constant, `apps/lines/src/game/constants.ts`, started 0.5). The old `sizeRatios` param + the Scene Editor "Symbol size (× cell)" control were removed from the render equation (size comes from the ART, not a number; oversize rigs are fixed by tightening the rig bounds in the Rigger). Cross-origin alpha-trim of sprite textures was tried and reverted (tainted `getImageData` — don't retry).
- **A rig's `anchor` is a point of its Bounds frame** — `<RigProvider anchor>` lands that point of the authored box (`skeleton.{x,y,width,height}`, the Rigger's Bounds frame) on (x, y), read y-down like a sprite's anchor (`0` the top-left, `0.5` the centre), in the rig's own load-scaled units whatever the size fit (`rigFramePivot` in `pixi-svelte/src/lib/rigBox.ts`). No anchor ⇒ the skeleton ORIGIN on (x, y), which placed scene rigs (the Scene Editor's convention), cinematic actors and the stock coded rigs rely on — several have setup boxes far off their origin (`mm_bigwin` centred at (600, 600), `transition` at (-45, 1428)), so centring is never the default. A rig with no header box anchors on its live bounds (`BaseRigProvider`). A cover rig passes no anchor: its node anchor is the cover ALIGNMENT, applied by `bgRigOffset`. Fixture: `packages/pixi-svelte/fixtures/rigBox.fixture.ts`.
- **Persistent background scene (coded path only)** — without a screen-driving flow, a `space:'background'` scene renders behind the game for the whole session (`engine-layout/backgroundScenes.ts`), cover-fit as one group so multi-part backgrounds keep their real size + animate (`ComponentInstance` cover path). Under a v2 flow that drives the screens it is an ordinary container the flow shows/hides — the space is only the coordinate frame (2026-09-02, see [flow history](flow-history.md)).
- **Per-node cover-fit (`node.coverFit`)** — a cover-capable node in a normal `canvas`-space (FLOW-GATED) scene can opt into true cover-fit to the window via a `coverFit` boolean on `BaseNode` (`engine-layout/types.ts`), reusing the exact `background` cover math (`coverTransform` + `backgroundCoverScale`/`backgroundFit`/`scale` stretch) WITHOUT the always-on persistent mounting of `space:'background'` — so a free-spin intro screen can host a full-screen stretched animation the flow still shows/hides. **Which kinds cover is ONE exported list, not a condition repeated at each gate:** `isCoverFitKind` (sprite / rig / flipbook) and its texture-measured subset `isCoverArtKind` (sprite / flipbook) in `coverTransform.ts` — every gate below reads them, because when the list was spelled out per-gate the `flipbook` kind reached none of them. Runtime gate `isCanvasCoverFit`/`isCover` in `LayoutNodeView.svelte` (a `coverFit` rig is force-CENTRED on the canvas via `rigCoverCenter`, matching the sprite cover + the editor — it ignores authored x/y, since a flow screen places it anywhere); editor previews it WYSIWYG (`EditorCanvas.nodeTransform` + `isBackgroundCover`, `EditorRigLayer` `coverFit` target, `+page.svelte` `isBackgroundCoverSelected`); authored via a "Cover / full-screen fill" toggle in `EditorProperties.svelte` (canvas-space cover-capable kinds only) that reveals the existing cover-scale/fit/stretch controls. Additive — `coverFit` unset is byte-identical, `background` scenes unchanged. Verify offline: `node packages/engine-layout/scripts/test-cover-fit.mjs`. Persistence: node fields pass through `editorStorage.normalizeNode` + `identityComponentRoot`'s child-preserving copy untouched (no allowlist), and `markDirty` always bumps the canvas redraw nonce, so no whitelist change was needed. Reaching a live game needs a runtime release + reconcile.
- **Bitmap-font layout text** — `LayoutNodeView` renders `<BitmapText>` for authored bitmap fonts via `registerFontCatalog`; coded HUD/label text honors authored bitmap fonts through the shared `engine-layout/CatalogText` component (one source, canvas `<Text>` + `<BitmapText>` can't drift). `pixi-svelte`'s `<BitmapText>` applies three font guards before pixi sees the text (`sanitizeBitmapText.ts`): a synthesised space glyph + unbaked-glyph sanitisation (the two black-screen guards) and `normalizeBitmapFontMetrics`, which corrects a descriptor that under-reports its glyph box so `fontSize` means the same thing for every font (the bundled `silver` declares 97 for 199px glyphs). The launcher's `EditorTextLayer` calls the same normaliser so the editor canvas can't drift from the game.
- **Component value/defaults + HUD readouts (B1–B4)** — the component value/defaults system + the live Balance/Win/Bet readouts now render as `hudReadout` component INSTANCES in `apps/lines` (B4.1–B4.4 flip, shipped 2026-06-08: `readoutNode()` emits `componentInstance` nodes, `LayoutEditable` mounts them + suppresses the coded snippets via `coveredSources`; `hudScenes({readouts:true})` is on for lines, off → coded `UiLabel*` binds for Borut/editor-picker = parity). Remaining tail: owner live-verify.
- **Default-HUD fallback (Phase 1, 2026-08-06)** — a project seeded with the legacy CODED `hudBar` (`UiLabel*`/`UiButton*` `bind` nodes) rendered BLANK under a flow-v2-driven game: those names aren't registered bound components (only the coded `<UI>` drew them, from the scene positions), and `de772aec` suppresses the coded `<UI>` under `flowV2DrivesScreens` so `<FlowV2Mount>` mounts them as empty containers. Fix: `normalizeHudScenes(doc)` (engine-layout) rewrites each legacy `hudBar` node → its parametric `componentInstance` (`hudReadout`/`button`) at doc load (`loadEditorScenes`), preserving the transform byte-for-byte via `labelBindToInstance`/`buttonBindToInstance`; the parametric HUD renders through the generic mounter in BOTH paths. Runs in memory (no re-save) so every old project self-heals; strict no-op for docs already parametric or with no `hudBar` (`scripts/verify-hud-fallback.mts` = 14/14). The parametric HUD is the go-forward default; the coded `<UI>` HUD is slated for retirement. Phase 1 shipped to `main` + runtime-released 2026-08-06 (PR #252), verified live on `test2` (bottom bar back). **Phase 2 (corners) — on `main`:** `HudGameName`/`HudLogo` are now REGISTERED bound components (`components-ui-pixi`), so under a flow-v2-driven game `<FlowV2Mount>` mounts the reserved `hudCorners` scene and `LayoutNodeView` resolves those binds (they mounted as EMPTY containers before — the logo/game-name twin of the Phase-1 blank bar, the open item from the 2026-07-24 double-mount fix in [engine-history](engine-history.md)). The coded `<UI>` `gameName`/`logo` snippets now render through the SAME two components (one home, no drift); `hudCorners` is a RESERVED scene so no double-mount in the coded path. Phase 2 SHIPPED + runtime-released (PR #255), verified live on `test2` (clock + game name + logo back). **Phase 2b — on `main`:** the persist + reset half, in the launcher/editor. (a) `editorStorage.normalizeDoc` now runs `normalizeHudScenes` — same migrate-on-read shape as `backfillAlwaysOnTop` — so the editor SHOWS the flow-v2-safe parametric HUD and the next save PERSISTS the migrated doc (and `/api/editor/doc` serves it migrated to the runtime too, before `applyHudGameNameDefault`). (b) the editor "↻ Refresh HUD layer" action → "↻ Reset HUD to default", now emitting `hudScenes({ readouts: true, buttons: true })` (was `readouts` only, which re-seeded coded `UiButton*` binds that go blank under flow-v2). Verified: `launcher-api` build green. Remaining: Phase 3 = client-scoped default HUD layer.
- **Per-sheet editor-art namespacing** — editor-art regions are scoped `<assetKey>::<region>` so a new sheet no longer shadows an older same-named region.
- **Generic doc-driven scene mounting (Editor §20.1)** — an author's new Scene Editor screen (custom id, non-background space) ships in the game without being hardcoded in `Game.svelte`: `engine-layout/genericMountScenes.ts` `extraMountScenes(scenes, reservedIds)` renders them in doc order behind a parity-gated `{#each}` (empty reserved-set ⇒ byte-identical). FlowDoc-authored screens are folded into the reserved set to avoid double-mount.
- **Buy-feature (Select-Feature) screen — authored, data-driven** — the buy-bonus SELECT menu can render in-canvas from config instead of the HTML modal. A `featureCard` builtin component (`engine-layout/builtinComponents.ts`) is the per-card prefab (panel + icon + title/description/price/button, with the variable parts as `engineProvided` params + a `select` signal). A new `repeater` layout node (`engine-layout/types.ts` `RepeaterNode` + `Repeater.svelte`) stamps one component instance per item of a named data source, resolved through `registerRepeaterSources` (the list sibling of `registerComponentValues`), laid out row/grid; its `componentId` rides the bake/pull chain via `collectComponentIds`. `apps/lines` registers the `featureCards` source from `stateMeta.betModeMeta` (non-`default` bet modes), feeding each card its values + an `onSelect` that preserves the coded HTML `BonusCards` press contract (`stateBonus.selectedBetModeKey` + `buyBonusConfirm`). **Authorable online:** the Scene Editor has a Repeater palette element, an inspector (data source / component / row·grid·gap·columns) and a labelled canvas placeholder, round-tripped via `editorStorage`'s `NODE_KINDS`. **It is now the DEFAULT buy-bonus SELECT surface for every game — no flag, and the HTML select modal is DELETED** (`ModalBuyBonus`/`BonusCards`/`BonusCard` + the orphaned `BonusContentWrap*` are gone from `components-ui-html`; only the HTML CONFIRM step `ModalBuyBonusConfirm` remains, pending Phase 2). The shared, state-agnostic `<BuyFeatureScreen>` (`engine-layout/BuyFeatureScreen.svelte`; props `open`/`onDismiss`/`zIndex`/`scene`) mounts the scene as a canvas takeover; `defaultBuyFeatureScene()` (`engine-layout/buyFeatureScene.ts`) is the code-fallback, seeded into every reference layout (lines, `engineSkeleton` for ways/cluster/scatter, bookof), so a fresh project of any type ships an authorable page. The state wiring is `registerBuyFeature()` in `components-ui-html` (the home of `stateBonus`; `engine-layout` never imports `state-shared`) — it registers the `featureCard` def + the `featureCards` source; each app calls it once and mounts `<BuyFeatureScreen open={stateModal.modal?.name === 'buyBonus'} …>`, keying visibility DIRECTLY on the modal state (no redirect effect). A card press advances to `buyBonusConfirm`, a backdrop tap clears the modal. Card COUNT = number of non-default bet modes; per-card icon is the bet mode's editor-art key. **The CONFIRM step is also in-canvas now (Phase 2 done):** a generic, reusable `confirmDialog` component (`builtinComponents.ts` — panel + title + message + confirm/cancel buttons, all `engineProvided`; `confirm`/`cancel` signals) rendered by a shared state-agnostic `<ConfirmDialog>` (twin of `<BuyFeatureScreen>`), seeded as the `buyConfirm` scene. Two-button routing added `BaseNode.pressAction` + a component-press context (`componentActionsContext`) so N named buttons route to N callbacks — the generalization of Phase 1's single `onSelect`; a mount injects per-instance values + actions via `instanceBindingContext` (single-instance sibling of `<Repeater>`'s per-item props). `<BuyBonusConfirm>` (`components-ui-html`) supplies the buy wiring, preserving the deleted `ModalBuyBonusConfirm` contract exactly (`activeBetModeKey` → `bet` for buy / infinity limits for activate → close; cancel/backdrop → back to select). The HTML `ModalBuyBonusConfirm` is DELETED — the buy flow is fully in-canvas. **Deferred:** a bet-mode/dialog image URL doesn't preload/paint in pixi yet (binding is correct); Phase 3 = author the select→confirm→buy/cancel flow in the Flow editor (reusable for any confirm-gated action). Slices: #207 (repeater+card) + #208 (editor authoring + scene) + #214 (default/delete-HTML select) + Phase 2 (ConfirmDialog / delete-HTML confirm). **Per-card param overrides (on `main`):** the config can now vary ANY param of the SHARED card component PER bet mode — `BetModePresentation.cardParams` (a generic `Record<string, string|number|boolean>`) rides `resolveBetModes` → `BetModeData.cardParams` → the repeater item's `values`. The core engine change is in `ComponentInstance.svelte`: the per-item value resolver's gate dropped from `param.engineProvided` to `param.key in engineValues`, so a per-card `panelImage`/`spineKey`/`buttonImage`/tint wins over the component's authored default while a param absent from the map keeps it (parity; the `<ConfirmDialog>` binding is unchanged since only its own engineProvided keys are `in` the map). Art/rig keys named in `cardParams` ride the ship chain via `betModeCardParamRefs` + `editorArtExport` (classified by the resolved card def's param kind; default `featureCard` seeded when a mode overrides without a custom card). `/config` gained a per-mode "Card graphics" editor (typed inputs for the card's authorable params). So one `featureCard` renders visually-distinct cards without a component per card. Verified: game-config typecheck, engine-layout/lines/launcher-api/cluster builds, an offline fixture (normalize round-trip + resolver precedence). **Buy-feature/confirm SCENE ROLES (on `main`):** `Scene.role` gained `'buyFeature'`/`'buyConfirm'` (`sceneRole.ts` + `buyFeatureSceneId`/`buyConfirmSceneId` helpers), so an owner can TAG any authored scene as the buy SELECT / CONFIRM screen — the old lookup was hardcoded id `buyFeature`/`buyConfirm`, which existing projects (editor mints random ids; those scenes are seeded only into fresh docs) never had, so a tagged feature-select scene fell through to role `basegame` and rendered as an always-on base-game overlay. `Game.svelte` now resolves the buy scenes ROLE→id→seeded-fallback (parity) and adds the role-resolved ids to `reservedSceneIds`, so a role-tagged scene mounts ONLY via its `<BuyFeatureScreen>`/`<BuyBonusConfirm>` takeover (gated on the buy modal) — never double-mounted by the generic overlay path. Editor Role dropdown + the `editorStorage` save whitelist gained both roles (the whitelist is load-bearing — without it the role is silently dropped on save). A `standard`-space role-tagged buy scene renders correctly (`<LayoutScene>` wraps it in `<MainContainer standard>`). Verified: engine-layout/lines/cluster/launcher-api builds + an 11-assertion offline fixture (role→id→default precedence + role-tagged scenes excluded from generic mount over the real modules). A project uses it by tagging its scene's Role in the Scene Editor.
- **Buy charge = the card's price** — the menu is SERVER-AUTHORITATIVE when the server declares a `betOptions` table (`betModeMeta.ts` `mergeServerOptions`: one card per option, priced `betAmount × betOptions[x]/betOptions[0]`, authored art matched by name then cost), and the facade sends `bet [x, M]` with x the OPTION INDEX (`betOptionIndexFor`, the partner's `betOptions` semantics — docs/reference/play4fun-protocol.md). The book mock (`scripts/mock-rgs-server-book.mjs`, served by `services/test-server`) declares `betOptions: [10, 1000]` and charges `betOptions[x] × M`, refusing an index outside its table; a bought feature pays at the BASE stake. A mode the table cannot name is **refused by the facade before anything is sent** (`refuseUnexpressibleMode`, `ERR_GE`); there is no fallback encoding against a server with a table. Where the authored menu and the table disagree (a card with no option, or a name-matched card at a different price), `betModeMeta.ts` `warnOnBetModePriceDrift` says so once in the console. The lines-family mock (`scripts/mock-rgs-server.mjs`, lines/ways/cluster/scatter) is a table game only when the project authors an ante or a buy AND the game is served from the shared runtime or is a desktop build stamped table-capable (a desktop bundle may predate table support; `sellableGrid`, `tableCapable` in the manifest, stamped by `register-game` only on a registration claiming `tableCapable: true`, by `publish-game-bundle.mjs` / `publish-game-via-portal.mjs --table-capable` and by the `/admin` stamp control, and cleared by a registration that does not claim it). A table game sends its config only when a client asks (`config`), and refuses a bet from a session that never asked. Each session is priced by the table it was told about (`tableFor`), which survives a contract swap (`carrySession`) and a `/refresh` (`carryPins`) until a reload asks again: the launcher's mock contract carries the authored modes (`mockContract.ts` `projectBetModes` → `grid.betModes`, base first), the test server validates them whole (`validBetModes`), and the mock declares `betOptions` = `unit × cost` (unit = the line count, 1 for a model with no lines), prices and refuses the same way, enters the feature on a bought option and prices every win off the base stake. A project that sells nothing stays a line-config game, as Hot Fruits is: no table, the authored menu, and `[lineCount, betPerLine]`. Guarded by `pnpm check:buy-cost` (in `check:rgs`, so CI and the runtime release run it): every published card is debited its displayed price on the book mock and on all four lines-family models, a bought option enters the feature and pays exactly like a forced trigger, and an unnameable mode sends nothing. History: 2026-09-29 entries below.
- **Win-line renderer in the SHARED engine** — ported from the standalone Book of Borut into `apps/lines` (`806d6cf`): `WinLine.svelte` (Graphics polyline, optional layered-stroke glow, optional `svelte/motion` animated draw, bitmap win-amount text), resolved from the sparse `bundle.symbols.winLine` (`bakedWinLineConfig()`/`bakedWinLineEnabled()`, runtime→baked precedence). Default-ON, so every `runtime:lines` game draws it unless disabled in `/symbols`. **Winning SYMBOLS keep animating on the resting board** (`apps/lines/src/game/winSymbolCycle.ts`, default ON): once a round's book is fully presented the game re-lights that spin's winning cells through the same `animateSymbols` leaf the round used, until the next bet stops it, stepping through the paying lines; with `winCycle.showLine` (on unless set false) each step redraws that line and its amount, off ⇒ symbols only. Authored via the doc-level `winCycle` in `/symbols` (its own section, independent of the win-line toggle; also `showText` / `showMessage` / `dimNonWinning` / `holdAfterBigWin` — see [symbols.md](symbols.md)).
- **SPIN HOLD — a mid-round pause the spin button releases** (2026-08-17, off by default). New shared primitive in `state-shared` (`stateUi.spinHoldActive` + `armSpinHold`/`releaseSpinHold`/`cancelSpinHold`, read as `hasSpinHold()`): the INVERSE of `celebrationLock`/`unskippablePresentationActive`, which make the button inert — this makes it LIVE mid-round, keys it `spin_default`, and routes its press to release the hold instead of betting or slamming. All four decisions stay in the one chokepoint `utils-shared/spinStop` (`getSpinButtonKey` / `getSpinPressSound` — a hold-releasing press gets the bet whoosh, not the stop cue / `runSpinOrSlamStop` / the new `isSpinButtonSpinning`, which also DE-DUPLICATES the rolling-frame derivation that `ButtonBetProvider` and Game.svelte's parametric `spin` action had each written separately), so the Space hotkey, the flow `spin` action and an invoked intent inherit it for free. Its first consumer is the free-spin between-spins hold (`apps/lines/src/game/freeSpinHold.ts`, `winCycle.holdAfterBigWin` — **detail in `docs/status/symbols.md`**), but the primitive is game-agnostic: any presentation that wants to park a book on a player press can arm it. `playBet`'s `finally` cancels a stranded hold alongside the other belt-and-braces latch resets.
- **Book-of scatter is a pure trigger (no pay)** — the scatter/book match now ONLY triggers the free-spins feature; it no longer pays out (`cf1db93`). This is BOOK-OF-ONLY: the change lives in the book mock RGS (`scripts/mock-rgs-server-book.mjs`, which `services/test-server` imports), which emits the scatter win with `pay: 0` (kept as a zero-pay win so the scatter symbols still glow and the trigger count/positions still reach the client; `SCATTER_PAY` is now only the qualifying-count gate 3/4/5). Covers the buy-bonus first spin and natural base-game triggers; the retrigger path never credited the scatter pay. The plain `lines` mock (`scripts/mock-rgs-server.mjs`) is untouched and still pays scatters anywhere — it has no free-spin trigger. Paired info-bar note: on `freeSpinTrigger` the engine shows **"N Scatters award N Free Spins"** (count from `bookEvent.positions`, award from `bookEvent.totalFs`; `apps/lines/src/game/bookEventHandlerMap.ts`, `showMessage` info line). That handler is shared `apps/lines` code, so a hypothetical non-book game that emitted `freeSpinTrigger` would also show the message (harmless/accurate) — but the no-pay behaviour is strictly the book mock's. Verified locally by driving a buy round against the mock (scatter `pay=0`, `spinTrigger`/`enterBonus` still fire). Reaching the online Borut remake needs a runtime release + a `services/test-server` deploy.
- **Full-screen camera effects** — `shake` / `flash` / `zoomPunch` / `chromaticWobble`, authored from Flow as ONE `cameraEffect` action with a `kind` dropdown (adding a flourish must not grow the palette an entry each). Implemented engine-side in `pixi-svelte/src/lib/cameraEffects.ts` against the **`Application.stage`** — `<App>`'s children are flat z-banded siblings, so the stage is the only transform that moves board + HUD + overlays together (it moves `<DebugStage>` too; accepted). Effects **compose**: each contributes a per-frame sample and one compositor applies the sum, so overlapping effects can't fight over `stage.position`; the resting transform is captured up front and restored exactly when the last effect drains, and the ticker callback is removed at rest (zero idle cost). `intensity` is a **multiplier of a per-kind reference** (24px / 8% / 0.85 alpha / 12px), not pixels — capped at 4. `blocking` (default false) picks whether the interpreter awaits it. Kinds live in `constants-shared/camera` and are read by BOTH the vocab enum and the implementation, so the editor can't offer a kind the game would no-op. Off unless authored (no FlowDoc references it yet ⇒ byte-parity).
- **Free-spin sequential reel stop** — a timing-only `sequential` spin mode (reels settle consecutively in free spins, no anticipation glow/SFX). Off by default (byte-parity when unused); Flow-toggleable via `enableSequentialReelStop`/`disableSequentialReelStop` effects with per-reel `gaps`/`speeds` (`list<float>`). Engine plumbing added a `'sequential'` `SpinType` member across `utils-slots`. **TURBO WINS over it** (`createEnhanceBoardSpin`): sequential stop is pacing the feature imposes, turbo is the player asking for pacing to be dropped, so a held turbo takes the reel back to the global `fast` spin type instead of the free-spin mode silently overriding it.
- **Reel anticipation — client-computed MODE (Phase 2 of `docs/design/reel-anticipation.md`)** — the server-driven `anticipation[]` path is DELETED (the field on every game's `BookEventReveal`, the facade's `anticipation: reels.map(()=>0)` emit, the `createEnhanceBoardSpin` read, and the `Anticipation(s).svelte` server overlays + their `Game.svelte` mounts across `lines/ways/scatter/price/cluster`; story fixtures stripped of `anticipation:[…]`). Replaced by a CLIENT calculator: `createEnhanceBoardSpin.spin` takes an optional `computeArming(reelIndex) → {level, tier}|null`; armed reels drive the MIGRATED HOLD (the `anticipated` spinType → `reelPaddingMultiplierAnticipated`, unchanged) and set new `reelState.anticipationLevel`/`anticipationTier` (replacing `anticipating`; inert on cascading reels). `apps/lines/src/game/anticipation.ts` builds a `createLinesReach` from the FINAL board + config (paylines/paytable/wild/scatter/`numLines`, feature-trigger count from the scatter row's `occurs`, big thresholds via `gameConfig.activeBigTierThresholds()`) and arms on `stateGame.anticipationMode` (default OFF) with `anticipationConfidence` (`possible`=max bound / `guaranteed`=min) + `minAnticipateReel` (2). **OFF by default ⇒ byte-parity** (no policy ⇒ the whole block is skipped; the spin decision is identical to the old server-zero case — proven by a node reasoning check). **Sequential-reel-stop preserved**: with the server flag gone the sequential path's `!isAnticipated` is now `!isArmed`, which is `true` for every reel when the mode is off, so shipped sequential behaviour is byte-identical (turbo still wins). **SHIPPED 2026-08-05** (PR #229 → `main`, runtime-released to `_runtime/lines`; release.json `commit` = `94a35ce8`, `status: released`). Full stack landed: Phase 3 presentation (`Anticipation.svelte` per-reel overlay rig stack + `Anticipations.svelte` grey-out dim rects + `AnticipationCamera.svelte` zoom, escalating by `AnticipationTier` big→mega→massive via `anticipationPresentation.ts`); Phase 4 Flow authoring (`enableAnticipationMode`/`disableAnticipationMode` effects + `/flow-v2` palette in `bookOf.ts`, payload `confidence`/`minAnticipateReel`/`greyOut`/`zoom`, per-screen swappable); Phase 5 `/symbols` "Reel anticipation" panel authoring the per-tier FX + overlay rig through the full export→bake→pull→register chain, with the coded `ANTICIPATION_TIER_FX` kept as the un-authored fallback (`resolveTierFx`/`resolveAnticipationRigKey` — the single choke point). Still OFF by default ⇒ byte-parity. Verified: builds green, reachability fixture + schema round-trip pass, code-reviewer clean, playtester confirmed arming math + overlay/grey-out mount in the Pixi scene graph — the animated hold (reels holding + zoom easing) still needs a foreground tab to eyeball (rAF frozen headless). The remake rides the shared runtime. Design + full plan: `docs/design/reel-anticipation.md`. **Dynamic tiers (on `main`):** the hardcoded big/mega/massive tier triple is now GENERIC — the tiers MIRROR the config's big-win tiers. `AnticipationTier`/`ReelAnticipationArming.tier` widened to an opaque `string` alias; `gameConfig.activeBigTiers()` is the source (`winLevels` `type==='big'`, ascending, `{alias,name,threshold}`); arming stamps the reached tier's ALIAS; `ANTICIPATION_TIER_FX`+`tierForLevel`+`TIER_RANK` replaced by a coded RAMP `codedTierFx(rank,count)` interpolated across the configured big tiers; `resolveTierFx(alias)` merges the alias-keyed authored override over the ramp; `activeMaxTier()` returns the highest active reel's alias. Baked/schema `anticipation.tiers` is now an alias-keyed record; the `/symbols` panel renders one FX column per config big tier (via `bigTiersOf()` in `symbolsPageConfig.ts`). See `docs/status/symbols.md`.
- **Stacked-picture reel mode (LINES, visuals-only)** — the KA-Gaming "tall symbol" look: a contiguous vertical run of the same eligible symbol on a settled reel draws ONE tall picture (the symbol's new `stacked` state art, sprite/rig/flipbook) over the run, cropped to the top `runLength ÷ naturalHeight` and top-aligned. Per-symbol natural heights + eligible set in `constants.ts#STACKED_PICTURE` (H1=2…W=5). Client-inferred from the board (no protocol change). `stackedPictureRuns()`/`stackedCoverage()` `$derived` scans on `stateGame.svelte.ts`; `StackedPicture(s).svelte` render + rect-mask crop, mounted in the resting board container; `ReelSymbol` hides covered cells (no doubling). New `stacked` member in `engine-layout` `SYMBOL_STATES` (+ `LINES_SYMBOL_STATES` gates the `/symbols` column to lines); `getSymbolInfo` falls `stacked`→`static` unauthored. Flow-toggled via `enableStackedPictures`/`disableStackedPictures` (payload `symbols`/`highPayOnly`/`minRun`; `bookOf.ts` vocab). **OFF by default ⇒ byte-parity.** Test data: `scripts/mock-rgs-server.mjs` `STACKED=1` deal (high-symbol runs + full 5-tall WILD) + `WILD→'W'` in the lines facade. Verified: Node scan fixture 12/12 (owner example 3/4, WILD 3/5 & 5/5, 3×3/10×10 scale) + live Pixi scene structure (Container + stretched Sprite + rect mask). Follow-ups: real tall art + `/symbols` `stacked` authoring, wild-substitution runs, win-math, a real RGS emitting stacked boards. Design: `docs/design/stacked-picture-mode.md`.
- **Three-knob reel grid** — the conflated `reelPadding` was split into three orthogonal `ReelGridNode` knobs, all default-to-identity (byte-parity): reel/row **LEAD** (`reelPadding`/`rowPadding`, seats the cluster), seat **ALIGNMENT** (`symbolAlignX/Y`, art within its cell), board **NUDGE** (`boardNudgeX/Y`, px offset). Editor `drawReelGrid` mirrors the game math exactly (editor↔game < 1e-12 px).
- **Slam stop (mid-spin quick stop)** — ALWAYS ON, no config toggle. A press while a round runs snaps the reels to the already-resolved result AND fast-forwards the post-reveal presentation (count-ups jump to the final total, win lines draw complete, player-gated holds release) so the machine returns to idle promptly. The token is scoped to the **SPIN**: in `apps/lines` the re-arm hangs off `updateFreeSpin`, the FIRST event of every free spin (not the `reveal` — the counter update leads the spin it labels, so re-arming at the reveal left the next spin's counter presented under the previous spin's tripped token), so a press slams only the spin that is rolling and the feature then resumes at full pace — normal roll, normal anticipation, normal count-up — until the next press. (Base-game rounds have a single reveal, never re-arm, and keep the round-scoped behaviour. The other five dev games are still round-scoped: their bonus mechanics are cascades, and the owner's direction was about the Book-of feature.) During **autoplay** the first press slams the current spin only; a **second** press cancels the remaining sequence (autoplay is therefore always cancellable, in at most two presses). Built on a new `utils-shared/skipToken` primitive + the shared `utils-shared/spinStop` press/key helper (which de-duplicates the spin/stop logic that was copied verbatim into `ButtonBetProvider` and `Game.svelte`). Skipping never DROPS a beat: every book event still runs, fully awaited, and applies its effect at final value — only the time is removed. **Two presentations are carved out as UNSKIPPABLE** (`apps/lines/src/game/unskippablePresentation.ts`): the book / expanding-symbol reveal (`setExpandingSymbol`) and the free-spin intro (`freeSpinTrigger`) run to completion, because their visual is a rig/`.irig` timeline that a released wait leaves playing detached over the next spin. Their player-gated tap holds still release on a slam (a slam makes the spin button inert, and it swallows the tap). **A slam is not a blank:** a slammed spin that WON keeps a minimum win display — the lit win symbols and the per-win info message, ~600ms each — while the win line and the amount count-up stay fully skipped. **A slam NEVER skips a CELEBRATION** (owner direction 2026-07-30): the big-win overlay (`setWin` at a `big` win level), the free-spin **outro** (`freeSpinEnd`) and the **retrigger** flourish (`freeSpinRetrigger`) must play in full — a slam snaps the reels, it does not fast-forward the show. These are NOT added to the UNSKIPPABLE set (that keeps the token TRIPPED and only stretches cues, so it can't protect the outro's player-gated count-up or a `showContainer{awaitComplete}` hold, both released-on-skip to dodge the slam hang). Instead the slam token is **RE-ARMED right before a celebration** (`startsCelebration` in `unskippablePresentation.ts`, applied by `runBookEventPresentation` on the same seam as the per-spin re-arm), so it presents on a FRESH token — byte-identical to a round nobody slammed (cues wait in full, player-gated holds wait for the real tap, nothing can hang because the hang only exists while the token is tripped). ORDINARY wins keep fast-forwarding — only a `big`-level `setWin` re-arms, small/medium wins still slam. Covers coded, v1-flow and v2-flow (the seam wraps all three), so the flow-v2 Borut remake gets it too after a `runtime:lines` release. **The INTRO's scatter-match gap** (owner report 2026-07-30): the free-spin intro's scatter-symbols match animation plays at the START of `freeSpinTrigger`, BEFORE the intro screen mounts, so the screen-driven celebration lock is still open and the button is a live STOP — a slam there tripped the token and collapsed the intro's player-gated `freeSpinIntroUpdate` hold. Fixed two ways: (a) `freeSpinTrigger` was added to `startsCelebration` so the re-arm clears an UPSTREAM reel-roll slam; (b) `runBookEventPresentation` now mirrors its unskippable `depth` (0↔1 edges) into `stateUi.unskippablePresentationActive`, and `spinStop.isCelebrationLocked()` ORs `hasUnskippablePresentation()` — so the button is inert for the WHOLE unskippable window (scatter match + intro + book reveal), stopping a slam WITHIN the window. `playBet`'s `finally` force-clears the flag (belt-and-braces vs a stuck lock). Verified at token/flag/button level (game-playtester): re-arm clears an upstream trip, window-lock suppresses `roundSkip.skip()` while true, nested resume-path replay doesn't clear the outer window early, ordinary wins unaffected, idle flag false after round. **The press has its own SOUND:** a mid-round press broadcasts `soundPressStop` (`sfx_btn_stop`) instead of the bet whoosh — its own authored cue since 2026-09-28 (`scripts/author-sfx-btn-stop.mjs`). **Celebration lock:** during a non-skippable celebration — free-spin **intro**, free-spin **outro**, or the **win panel** (WinGate = big-win presentation) — the spin button goes fully inert (it can't slam-skip the celebration); it renders as a greyed STOP. Read at the single chokepoint `utils-shared/spinStop` via `hasCelebrationOverlay()` (`getSpinButtonKey` → `stop_disabled` key; `runSpinOrSlamStop` early-returns as belt-and-braces for the flow `spin` action / Space hotkey / intent callers; `isSpinButtonDisabled` helper de-dupes the disabled check across `ButtonBetProvider`, the authored HUD `spin` action + Space hotkey in `Game.svelte`). ⚠️ **Signal source matters (learned the hard way, live-debugged on the remake):** the lock does NOT read the `stateUi.*Show` flags, and does NOT subscribe to the `*Show` EMITTER cues either. A **flow-v2** authored game (the Book-of-Borut remake) mounts its intro/outro via `showContainer` and NEVER broadcasts `freeSpinIntroShow`/`winShow` — confirmed by driving the live game: the intro screen was up for its full duration with every `*Show` flag false and no cue logged, so both a flag-read AND a cue-subscription were dead there. The lock is instead driven off the flow's **ACTIVE SCREENS**: `apps/lines` Game.svelte runs an `$effect` setting `stateUi.celebrationLock.{intro,outro,win}` from `activeScreenIds ⊇ {freeSpinIntro, freeSpinOutro, bigWin}` (the engine's canonical flow screen ids; `freeSpinIntro`/`freeSpinOutro` confirmed present live for the whole celebration). `hasCelebrationOverlay()` reads that latch. At the `spinStop` chokepoint the lock is `isCelebrationLocked() = hasCelebrationOverlay() || hasContinuePress()` — the `hasContinuePress()` term catches a big win presented as a HUD count-up + tap (no `bigWin` screen mounted on the remake), so its tap-to-continue phase also locks. The disabled button's canvas rect still swallows a tap in its footprint (Pixi `eventMode` stays `static`) — accepted small dead-zone. ⏳ Residual: a big-win **count-up before its tap** (no screen, `continuePress` not yet armed) is not celebration-locked on a game with no `bigWin` screen (`overlay-buffaloduel`, `commonoverlayproject`: `isCelebrationLocked()` false), so the spin BUTTON still slams it there. Space no longer does where the count-up takes taps: its `CountUpInteraction` is the newest hotkey and owns the press, so Space only skips the count, as a screen tap does (2026-11-12). The lock itself is unchanged (not an owner decision yet).
- **One key press, one action; hold-to-spin reads the press** (2026-11-12). `EnableHotkey` keeps
  the key presses in progress, one record per press (`components-shared/src/hotkeyPress.ts`),
  opened before the key-down goes out and handed to each hotkey event. A press belongs to ONE
  hotkey: the newest listening `OnHotkey` with an `onpress` that would act on it, decided at the
  key-down before any acts, so Space does what a tap does (`ContinuePressMask` runs the newest
  surface too). A hotkey with no `onpress` (hold-to-spin) sees every press; a `bet` while Space is
  down marks the press, and `EnableSpaceHold`'s `continueFromIdle` starts the next round only for
  a marked press. Recent changes, 2026-11-12 ("One key press is one action", "One Space on a
  start screen").
- **Signal-subscription re-entrancy loop (fixed)** — a slammed free-spin **outro** could crash the reactive cycle with `effect_update_depth_exceeded` (Svelte 5), which aborts the update pass so downstream nodes freeze and the screen reads as broken. Root cause: `ComponentInstance.svelte`'s signal-subscription `$effect` subscribes to registered signal sources, and a source may EMIT SYNCHRONOUSLY on subscribe — the seed-on-subscribe latch (`freeSpinOutroCountUpComplete` fires `run()` immediately when `freeSpinOutroState.countUpComplete` is already true, the fix for the instant-count-up race). That emission runs the callback INSIDE the subscription effect, and `fireComponentSignal` READS + WRITES `firedSignals[key]` → the read leaks as a dependency, the write re-invalidates the effect, it re-subscribes/re-seeds/re-writes → infinite loop. It only surfaced on a SLAM, where the outro count-up completes in the SAME tick the outro-visual instance (tap armed on `freeSpinOutroCountUpComplete`) mounts + subscribes, so the latch is already set. Fix: wrap the subscription SETUP in `untrack(...)` (the effect has no legitimate reactive deps — `signalToTargets`/`gateSignals`/the registry are init-stable — so it should subscribe exactly once; mirrors `LayoutScene`'s tap-portal guard). Untrack suppresses dependency TRACKING, never the writes/notifications, so later emissions still fire cues + update `hiddenUntilSignal`/`tapArmed`. Reproduced deterministically headless (forced trigger + retrigger via the book mock, then Space-spam to slam the outro) and confirmed gone across 600+ slams / 24 free-spin rounds. Guard: `node packages/engine-layout/scripts/test-signal-subscribe-untrack.mjs`. Reaching the online Borut remake needs a `runtime:lines` release.
- **Live-asset pipeline** — a game asset only ships when it travels the full chain **export → `deploy/` → bake (embed index in bundle) → pull (mirror into `static/assets/`) → runtime register** (CLAUDE.md rule 8; `docs/design/live-assets.md`). Exported sheets are content-versioned (`sheetVersion` hashes region geometry + source-page ETag) so a re-packed atlas busts the cache automatically; exporters emit a `missing[]` dangling-binding guard. "Shows in the editor" ≠ "ships" — the editor reads R2 directly.
- **How the runtime ships** — an engine/runtime change reaches online games ONLY via a runtime-bundle publish, and **a merge to `main` IS that publish**: the `Runtime release` GitHub Action (`.github/workflows/runtime-release.yml`) runs automatically on every push to `main` that touches `apps/lines/**` or `packages/**`, and re-points EVERY online game on the `lines` runtime within minutes. It can also be run by hand (`workflow_dispatch` — "Run workflow", or `gh workflow run runtime-release.yml -f runtime=lines`). The R2 keys live in GitHub Actions secrets, so a release needs no keys on a dev machine. **Gated and verified (2026-09-28):** before anything is stamped or uploaded it runs `check:undefined-names` (now `.ts` AND `.svelte`), `check:engine-game`, `check:rgs` and the build; after the upload it POSTs `/refresh` and polls a game on the runtime until the served `index.html` names the `bundle.<hash>.js` it just built, re-POSTing `/refresh` with backoff, and goes RED if that never happens within 15 min (`apps/launcher-api/scripts/verify-runtime-live.mjs`). See "Rollback" below. Game Maker's Publish CANNOT do it: `publishGame` only points a game's manifest at the prebuilt `_runtime/<id>` and "never rebuilds". The equivalent manual chain: rebuild the `engine-layout` **dist** first (stale-dist trap), then `PUBLIC_RGS_TRANSPORT=play4fun pnpm --filter lines build`, then `node apps/launcher-api/scripts/publish-runtime-bundle.mjs lines apps/lines/build`, then `POST https://games.invisiblewall.org/refresh`. Standalone games (desktop-launcher builds) get it from the `engine` submodule, which the launcher's publish advances to `origin/main` before every build — and since 2026-09-17 that covers the **whole** engine, `apps/lines/src` included, because a game repo no longer carries application source at all (2026-09-17 entry in [engine-history](engine-history.md)). There is nothing to mirror into a game repo any more.

- **Rollback — a pointer flip, no rebuild (versioned releases, 2026-09-29).** Each release lands in its own immutable `test_server/_runtime/lines@<version>/` and goes live by ONE write of `_runtime/lines/current.json`; the test server resolves that pointer on every hydrate. Layout, canary and retention: "Runtime releases" in [games-deploy](../design/games-deploy.md#runtime-releases-the-online-games-engine).
  1. **Take the bad release back:** GitHub → Actions → **Runtime rollback** → Run workflow → action `rollback`, version empty (= the next older release that was ever live) or a version / commit; or `gh workflow run runtime-rollback.yml -f action=rollback`. The run flips the pointer, POSTs `/refresh` and stays running until a game serves the chosen release (`bundle.<hash>.js` + the `X-Runtime-Release` header), so green = live. `action=list` shows what can be picked.
  2. **Then fix `main`:** `git revert <bad-sha>` → PR → merge. `main` still holds the bad commit after a rollback, and the next engine merge would release it again. Roll forward with action `promote` (empty = newest release) once a good release exists.
  3. **Confirm by hand if needed:** `curl -sI "https://games.invisiblewall.org/bookofborutremake/index.html?cb=$RANDOM" | grep -i x-runtime-release` names the release; `https://games.invisiblewall.org/healthz` lists the pointer version per runtime and every pinned game. Never fetch the bare `_app/immutable/bundle.<hash>.js` URL to check — an early 404 carries no cache headers and can stick in a browser or proxy cache.
  - A release that fails after its `building` stamp (gates, build, upload, served check) now puts the stamp back to the live release and records `lastFailure`; the launcher reads "Engine deployed · <commit> · last release failed" instead of "Releasing engine…" for 30 min.
  - **Still open:** `Lint` is still not a required check on PRs (branch protection needs a paid plan), so the release gates are the backstop, not the first line. An auto-release on merge always promotes; the canary path (release unpromoted → pin a test game → promote) is manual.

⏳ Live-verify caveats still open: `SYMBOL_RIG_FILL`'s live size judgement (0.5 tunable); the z-order of author extra-scenes (currently above the HUD) is a live tuning call; the win-line line-draw and sequential-stop timing were shipped + reachability-verified but not auto-verified in a live spin (owner confirms by forcing the win / triggering free spins).

- **Delivery profile — a build hosted by someone else (Phase 1 of [delivery-builds](../design/delivery-builds.md), 2026-09-14)** — `packages/delivery-profile` carries the two facts a build cannot know about itself when a partner/client/aggregator serves it from their own domain: which RGS it talks to, and how their page hands over a session. Resolution is later-wins: `DEFAULT_DELIVERY_PROFILE` (restates the pre-profile behaviour) ← the profile baked by `PUBLIC_DELIVERY_PROFILE` (injected as `__IE_DELIVERY_PROFILE__` by the SHARED `packages/config-vite`, so a game repo with the engine as a submodule inherits it) ← `config.json` served next to `index.html` ← URL params, and only while `rgs.allowUrlOverride`. Read by `stateUrlDerived.rgsUrl()`/`sessionID()` and by the Play4Fun transport (endpoint path + credentials mode); **awaited in `components-shared/Authenticate.svelte`**, not in an app's `+layout.ts`, because every app mounts `<Authenticate>` while only `apps/lines` has a layout `load` — a game repo scaffolded by `new-game.mjs` has none, so a delivery cut from one would have baked a profile whose `config.json` was never applied. **Inert without a baked profile** — no fetch, no log, no behaviour change — which is the parity guarantee for every game already live. Two decisions carry the weight: `rgs.withCredentials: false` for a delivery, because the `sid` is the credential and credentialed CORS forbids the wildcard origin that is the only answer scaling to an open-ended set of hosting domains; and `session.required`, which turns a missing token into an `ERR_NO_SESSION` modal instead of the minted `demo-<uuid>` — a phantom wallet taking real spins is worse than a game that plainly refuses to start. A broken profile fails the BUILD (`config-vite` shape-checks the baked JSON and throws) — the opposite posture from the runtime merge, which degrades, because nothing is running yet and a profile that merged down to internal defaults would ship a delivery pointing at no RGS. `config.json` may **repoint the build but not re-police it**: host/endpoint/session-param are overridable, the three security fields are bake-only. Verified: an offline fixture of 8 claims (`profile.fixture.ts`), a typo'd profile failing the build with a named field, and — served from a plain static host — a real delivery build resolving baked ← `config.json`, refusing a re-policing override, ignoring `?rgs_url=`, refusing to boot with no token (zero RGS calls), then authenticating on `?sid=`; plus the no-profile build re-checked in the same harness with **no `[delivery]` output, no `config.json` fetch** and `?sessionID=`/`?rgs_url=` behaving exactly as before.

- **Determinism mode — test-only, for the current-games harness (2026-10-04, [ADR-0004](../director/DECISIONS/0004-current-games-regression-harness.md))** — `?ie_determinism=<seed>` makes two renders of the same game and forced book pixel-identical. It lives in `apps/lines/src/game/determinism.ts`, installed from `apps/lines/src/hooks.client.ts` before any game module runs. A game repo gets the same hook through `config-svelte`'s `kit.files.hooks.client`.
  - **Without the flag nothing changes.** `installDeterminism()` returns after reading the query, `registerDeterminismProbe()` returns a no-op, and no global is replaced.
  - **It ships in the player bundle,** because the harness has to test the artifact that ships. A player who adds the flag only freezes their own page. Nothing reaches the server beyond what their clicks send. In an embed delivery the flag is read from the partner page's URL.
  - **Clock.** `requestAnimationFrame`, `setTimeout`/`setInterval`, `performance.now` and `Date` all read one virtual clock. It moves only when the harness steps it, 1/60 s per frame, and `Date` starts at 2026-01-01 12:00 UTC. That covers the Pixi ticker, and so rig and the particle emitters on `Ticker.shared`, plus Svelte `Tween`/`raf` and the HUD clock. CSS and Web Animations, including Svelte transitions, are paused, seeked to the clock and finished at their end. The runtime ships no GSAP; if it ever does, GSAP rides the same rAF and clock.
  - **Randomness.** `Math.random` is a seeded PRNG (mulberry32 of the seed text). Only cosmetic code reads it: reel padding, tumble patterns, particles, FX behaviours. The outcome comes from the RGS book, and no RGS or book code is touched.
  - **I/O.** A frame does not start while a fetch, XHR, `<img>`, external `<script>` or stylesheet `<link>`, `createImageBitmap`, worker job, `FontFace.load()` or web font is in flight. How fast the network answers therefore never changes which frame a load lands on. Every declared web font (`document.fonts`) is loaded as soon as it is declared, so a text never meets its font half-loaded: Pixi rasterizes a text once, and keeps whichever face was ready then. A frame that waits over 30 s real time goes ahead, counts a `stall` and forgets the count, so one load that never ends costs one wait and not one per frame. A harness should fail a run whose `stalls` is not 0.
  - **Ready signal.** `window.__IE_DETERMINISM__` provides:
    - `step(n, { draw })`
    - `waitFor({ screen, inSet, idle, loaded, playerIn, winLevel, maxFrames, draw })`
    - `state()`, which returns `frame`, `now`, `pendingIo`, `stalls`, `errors`, and the probe `Game.svelte` registers: the active screen set, machine idle, assets loaded, player in, the win tier on show, and the round's win.
  - **Drawing.** `draw: 'last'` runs the frames without the WebGL draw and draws once at the end. Under software GL, a draw is about 99.8 % of a frame: 30 frames took 5.4 s with the draw and 10 ms without it. Both sides of a comparison must use the same mode. Nothing in the runtime renders to a texture; code that did would read blank under `last`.
  - **Time zone and locale** are the browser's. The HUD clock formats the virtual `Date` with them, so a harness pins both (the proof sets UTC and en-US over CDP).
  - **Proof.** `scripts/playtest/determinism-proof.mjs` serves the built runtime, starts a fresh seeded mock for each run (the book mock, or the Hold and Win mock behind a local `/api/editor/runtime` stub), and drives the game over CDP. It then compares runs pixel by pixel. Two runs gave 20 of 20 byte-identical 1280×720 captures across base spin, line win, big win (`max`, mid count-up, coin fountain) and Hold and Win Classic (`trigger`). `--flag off` checks that the hook is absent and the game boots and spins on the real clock.
  - **Chrome's own virtual time is not enough.** CDP `Emulation.setVirtualTimePolicy` with a seeded `Math.random` still differed by 0.5–24.6 % of pixels between two runs of the same `main` build. That is why the hook sits inside the page.
- **GPU warm-up + render quality** (2026-10-27; measured quality since 2026-11-10) — the asset
  loader ends by uploading every texture it loaded (kept resident: Pixi's GC would otherwise drop an
  image page a minute after it was last drawn and stall on the re-upload; a device reporting
  ≤ 4 GB leaves them to the GC, `textureResidency.ts`) and compiling every program the game can
  draw with: each authored Element FX with its own params, the camera chroma split, the rig dark
  tint (`pixi-svelte` `gpuWarmup.ts`; the game's scan is `apps/lines/src/game/authoredFxUses.ts`).
  Spread across frames behind the loading bar, each frame at most 8 ms, 8 MB of texture data or one
  program (`warmupSchedule.ts`; a page over 8 MB alone), and it fills the bar's last 15%; the boot
  splash prepares under the bar too, and so do the flow screens the start screen's tap shows,
  mounted hidden and dormant, one a warm-up step, and started in place at their show (2026-11-12
  below, "the start screen's tap"), and then a reel game's base game and board with the reels'
  filler views, unless the tap turns the anticipation mode on (2026-11-13 below, "the base game
  and its board"). Every device starts at full quality (pixel ratio up to 2, MSAA); the game lowers it
  only when frames measurably fall behind while a round plays, never from device memory
  (`renderQuality.ts`, 2026-11-10 below). **The ladder** (2026-11-27): 2, 1.75, 1.5, 1.5 without
  MSAA, 1.25, 1, then 1 with the effects lowered (stage post FX left out, particle budget capped at
  0.5), each step a trial kept only if the slow share halves or frames get 20% shorter. **The
  second chance** after a step that did not help: four slow windows start a walk two levels down
  (past the one that did not help), then one level at a time, kept at the first level that helps
  and back to its start when none does; 15 windows in a row under 1% slow while it waits give it
  back unused. After the second chance, a step down that did not help sends the next slow spell
  straight to the effects level; only that level not helping stops stepping down. **A step up
  that went slow** is stepped back and tried again after twice the last wait (30, then 60, 120
  good windows), at most twice; a level's failure count never goes down. Worst case, a device
  always too slow one level up flaps twice more, after 2 and 4 minutes of good round play.
  **The switch budget:** up and down spend one refilling budget, 12 to start with and at most,
  one back after each 150 measured windows with no switch (~5 minutes of play), so at most about
  12 + play-minutes / 5 switches. Every step is judged; when none fits, the device waits for a
  refill. Until the second chance is taken 2 switches are held for it, and every ordinary step
  that could leave the device above the effects level keeps 2 more for a judged trip there, so a
  device slow at every resolution always has a way to the effects level (THE SWITCH BUDGET in
  `renderQuality.ts`). `engine-3d` (no second chance): 6 switches, never refilled, and a failed
  step up is never retried, as before. The `?perf=1` HUD's quality line shows post FX, the
  particle cap, the second chance, `effects next`, the budget (`budget 9/12 (+1 in 40 windows)`)
  and a failed step up's retry wait.
  `?render=full` pins full, `?render=reduced` pins resolution ≤ 1.5 without MSAA (`renderTier.ts`). A warm-up that throws
  never holds the load, and a hidden tab (no frames) finishes it on a 50 ms timeout per frame: verified with
  rAF frozen for 70 s, all 28 uploads done by 11.9 s. Making an FX pass draws its seed, so the warm-up makes them with
  `Math.random` answering a constant: otherwise a seeded run (`?ie_determinism`, current-games) drew
  every later number shifted (`commonoverlayproject` 14/17 screens changed; fixed: 0 px vs main).
- **Partner captures owed by the mock audit** (2026-11-12, table in
  `reference/play4fun-protocol.md` "Mock audit"). Each one: a real browser tab on the partner's
  game page (Cloudflare blocks server-side fetches), DevTools network filtered on `engine` with
  "Preserve log", then save every request body and answer of the rounds named. Add what it shows to
  the reference and make the mock and the gate (`check:mock-wire`) match.
  - **Free-spin retrigger.** A partner free-spins game (Book of Thermopylae again, or any partner
    title with scatter free spins): buy or play until a free spin retriggers. Record that free
    spin's whole answer. It settles whether the server sends a `retrigger` event on free spins at
    all, and its fields. It also settles where the retrigger's `spinTrigger` sits against
    `playedSpin` and `playedBonusSpin`, and which `bonus` key it names. Until then the mocks send
    both, and the facade celebrates once (`freeSpinRetriggerAt`).
  - **Ways and cluster wins.** If the partner has a ways game and a cluster game, record one paying
    base spin of each. It settles the `spinWin` `mode` (their client knows `line`, `scatter` and
    `consecutive`, a cell list), what `occurs` counts, and the `context` shape. Our `ways` and
    `cluster` modes are invented.
  - **Cascades and board multipliers.** If the partner has a tumble game, record a losing spin, a
    one-step tumble win, a chain of three or more, and a spin where a multiplier is collected. If
    they have none, ask whether they plan one. `tumbleStep`, `multiplierCollect` and `MULT:<v>` are
    ours.
  - **Wilds that change the board.** If a partner game has expanding or growing wilds, record a
    spin where one expands. Ours copies Slotmotion's _Fairy's Charm_ (`expandedWild`,
    `growingWild`, `symbolSetInMatrix`).
- **The facade reads a spin's events in one pass; the partner's client reads them in two.** The
  partner's client takes `bet` and `playedSpin` first, so a server may send `spinWin` after the
  board. Our facade drops a win that comes after its `playedSpin`: `check:mock-wire` fails when the
  lines mock is changed to send wins after the board. Every capture so far sends wins first, so
  nothing breaks today. Making the facade read `bet` and `playedSpin` first, like their client,
  would remove the risk for every new partner game. That is a runtime change to every game's book,
  so it needs its own branch and the current-games check.

- **Phone or desktop, and the screen's real pixels** (2026-11-12; a desktop's art 2026-11-29) —
  `pixi-svelte` `deviceClass.ts` is the one place that decides, once at boot: a **phone** (every
  phone and tablet, a phone in Desktop site mode included) loads the KTX2 art; a **desktop or
  laptop** loads it too when its GPU takes the twins as BC7 or ASTC (`textureTier`), while an
  **arcade cabinet** (a touch-first desktop), a desktop without BC7/ASTC and a software renderer
  load the uncompressed pages. The rule is in [gpu-compressed-textures](../design/gpu-compressed-textures.md)
  "Adaptive quality tier"; a screen without touch, or with a mouse or touchpad as its primary
  pointer, never reaches the GPU-name part of the class rule. The renderer's resolution and the
  art tier use the screen's pixel ratio: the DPR times the zoom-out of a page zoomed out at boot,
  read once, clamped to [1, 2] as before. `?perf=1` reports the class and the signal that decided
  it (`device`, `perf: 6`) and why the art is what it is (`device.textures`). Guards:
  `apps/lines/src/game/deviceClass.fixture.ts`, `scripts/playtest/device-class-probe.mjs`.
- **Reel motion drawn in the frame it is sampled for, carried through lap ends, cells placed
  without Svelte + `?perf=1`** (2026-11-09; the frame-timestamp sampling since 2026-11-08) — a
  reel's strip is a `FrameTween` (`pixi-svelte/frameClock`, reactive shell `frameTween.svelte.ts`)
  with two values:
  - **Logic** is Svelte's own `Tween`, sampled at the frame's timestamp
    (`document.timeline.currentTime`): `current`, the promises, when a slide ends, `readyToSpin`,
    the `preSpinPadding` yields and every `Math.random` the reel draws are exactly as before.
  - **Drawing** is a `FrameMotion` beside it, stepped at the frame's timestamp by one rAF callback
    that the Pixi tick requests, so it runs right before the next Pixi tick whatever order the
    page's other callbacks run in (`frameClockPre`). Each frame draws its own sample; the board
    used to draw the previous frame's wherever Svelte's callback ran after the Pixi tick, which
    varies by game and even by moment (measured: the reference game and the stand-ins always,
    `test1` in its free spins, `commonoverlayproject` at mixed frame lengths). A lap or the
    cruise (`runOn`) is drawn
    past its end on its last frame and the next segment carries on from there, so no frame stalls
    at a handover. A segment cut off mid-way (the spin taking over a lap) carries on too. A slide
    that comes to rest on its seat (the last one before a bounce) hands over exactly as the tween
    does.
  - **Cells are placed by a direct pass.** On a flat board each layer's `ReelStripView`
    (`apps/lines/src/game/reelStripView.svelte.ts`, plain half `reelStrip.ts`) is told every drawn
    value. It writes the cell containers' `y` itself (`StripSeat.svelte` hands it each
    `SymbolWrap` container) and turns the position into index thresholds: in the window, held,
    and entered for the filler pool. They are `SymbolWrap`'s and `ReelPaddingPool`'s own tests,
    evaluated per index. Each `SymbolWrap` watches its own cell (`StripCuller`, since 2026-11-11):
    its in-the-window and held answers are its own `$state`, written only when that cell crosses an
    edge, so a crossing re-checks nothing in the cells that did not cross. `symbolY()` reads the
    drawn value reactively for the other readers (stacked pictures, the respin board, Book VFX),
    and perspective boards and cascade seats keep that reactive path: the same frames, without the
    CPU saving.
  - **Cells are drawn through views that outlive them** (2026-11-11, flat boards;
    `apps/lines/src/game/reelViewPool.ts`). A board cell keeps one `ReelSymbol` view for as long
    as it is in its reel's strip (through the roll, the landing, every win and a cascade), and the
    views a board leaves draw the next board; a roll's filler goes through `rows + 2` views a reel
    (`ReelPaddingPool`), built once and kept, vacant at rest. A Hold and Win respin cell's shown
    strip symbols go through views too (`RespinCell`, at most two a cell), each entry its paint
    order. The respin board itself is kept from its first feature on, hidden between features,
    its cells keeping their views and each held seat drawn through a view of its own
    (`respinBoardKeep.ts`, 2026-11-12). A view keeps its container, its `Symbol` with the Element
    FX container (there whether or not the symbol has Element FX) and the band containers, and
    one sprite of its own from the first sprite it draws, hidden while it draws other art or
    nothing. Each time a view starts drawing a cell (a board cell entering the window, a filler
    cell handed over, a respin symbol shown, a coin held at a seat) is an entry: the sprite is
    handed the new texture and reports as a new sprite would, and everything else (rigs and their
    rigged effects, flipbooks, placeholders, layers, Element FX and their beat gate, labels, the
    rider's art) starts again on the frame and in the order a new mount did. Perspective boards
    keep a component per cell. A view list is handed back unchanged while every view in it is
    (`keepList`, 2026-11-12), so a strip change runs only its own reel's `{#each}`.
  - **The Pixi tree is a tree in the page** (2026-11-12). Svelte leaves a comment or text anchor
    for every block; `pixi-svelte`'s `Container` keeps its children's inside a hidden `<div>` of its
    own, so a parent holds a few dozen. WebKit walks a parent's children to the nearest element on
    every node it inserts, removes or moves, and with all of them in one run beside the canvas
    (~5–11k) that walk was most of Svelte's WebKit-only cost (Recent changes, 2026-11-12).
  - Determinism mode answers the timeline from its virtual clock. What may differ from before, by
    owner decision (2026-11-09 below): mid-motion captures, by drawing a frame earlier; and on the
    four overlay-template games, particle randomness.
  - **`?perf=1`** shows an on-device frame-time readout (top-left, tap to open; `PerfHud.svelte`,
    numbers in `perfStats.ts`): display refresh estimate, fps, frame-interval p50/p95/max and
    hitches over 33/50/100 ms for idle and spinning, the reel step error in px (each drawn step
    against the frame's interval × the speed), a 30 fps cap flag (Low Power Mode), and Copy (one
    JSON line: UA, DPR, the device class and why, the render-quality mode and level, canvas size,
    the numbers) and Reset.
    Without the flag its chunk is never loaded and the frame clock has no probe. Since 2026-11-09
    it also reads the GPU side: see the next bullet.
- **Renderer setup for tiled GPUs, the `?perf=1` GPU readout and the render test switches**
  (2026-11-09) — how the context and the frame are set up is decided once, before the WebGL context
  exists (`pixi-svelte` `renderOptions.ts`, applied by `InitialiseApplication.svelte`):
  - **Back buffer:** still on for every game. The game declares whether its authored content can
    draw a backdrop-reading blend (`apps/lines/src/game/renderNeeds.ts` scans every `blendMode` in
    the bundle; of the live games only `test6` does, with `lighten` and `overlay`). Leaving it out
    for the others waits on the owner: the canvas's own MSAA moves antialiased edges by 1–2 levels
    (Recent changes, 2026-11-09).
  - **One back-buffer resolve a frame, no depth/stencil store** (`backBufferPasses.ts`): Pixi
    resolved the whole multisampled back buffer after every filter draw
    (`FilterSystem._setupBindGroupsAndRender` ends in `finishRenderPass()`); it is now resolved
    once, when the frame is presented. And the back buffer's multisampled depth/stencil (there once
    a mask used the stencil) is invalidated just before that resolve, so a tiled GPU may drop its
    store: the next frame clears it before reading it. Both byte-identical.
  - **Opaque canvas:** on when the content has no backdrop blend and the page behind the canvas is
    one solid colour, checked at boot (the canvas's ancestors' backgrounds, and
    `elementsFromPoint` under the canvas finds only its ancestors), cleared to that colour. An embed
    over a partner's page, or any game with a backdrop blend, stays transparent. Byte-identical.
  - **`?perf=1`** adds the GPU (`WEBGL_debug_renderer_info`), the WebGL version, the context
    attributes, back buffer on/off and MSAA, the compressed formats the context offers, the loaded
    textures by GPU format (count, MB), why each setup choice was made, and per frame (mean / max,
    idle and spinning): draws, vertices, render passes, target switches, MSAA resolves,
    invalidations, filter passes and filtered nodes, backdrop copies, texture uploads, buffer bytes,
    GL round trips, program switches, GL calls, and the CPU ms of the render and of the whole Pixi
    tick (`glCounters.ts`; every count exists only under the flag). `?perfgpu=1` also waits for the
    GPU after each frame (a 1-pixel `readPixels`) and reports that wait: it stalls the pipeline, so
    read its GPU number alone, never its fps. `window.__IE_PERF__()` returns the Copy JSON (every
    frame up to the call; `'take'` reads, then resets). Since 2026-11-10 each frame also reports
    its particles, rigs, shader compiles, upload bytes and JS, and every spike is recorded with a
    likely cause. Since 2026-11-11 each frame reports what it built and threw away (display
    objects by kind, rigs, text renders, Svelte's DOM anchors; `pixi-svelte` `churnProbe.ts`),
    frames are read in three phases (idle, spinning, and `round`: a round's frames with the reels
    at rest), and a spike can read `churn` (`perf: 5`; Recent changes, 2026-11-11).
  - **Test switches**, each changing one thing: `?backbuffer=0|1`, `?aa=0|1` (MSAA),
    `?opaque=0|1`, `?fx=0` (Element FX filter passes off, their motion kept), `?lazyresolve=0`
    (Pixi's per-filter resolves back), `?invalidate=0` (the depth/stencil stored again),
    `?particles=off` (every emitter and baked effect off, 2026-11-10), with the existing
    `?render=reduced|full`, `?quality=high|low` and `?particles=0.25..1`.
    `?render=reduced&aa=1` changes only the resolution (1.5). How to use them on a phone: Open
    items, "iPhone frame time".

## Open items / next

- **Phone or desktop — the owner's reading on a real phone** (2026-11-12 change, below). Owed: the
  same `?perf=1` Copy as the 2026-11-12 report, from the Galaxy S25 in Chrome with Desktop site on,
  on the release that carries it. Expect `perf: 6`, `device.class` `phone` with `reason`
  `zoomed-out`, `resolution` ≈ 1.102, `canvas` ≈ 1080×1951 and the KTX2 pages as
  `astc-4x4-unorm` in `textures`. Then, if one is at hand, an Android tablet in landscape (expect
  `reason` `phone-gpu` and its GPU's name) and a touch cabinet (expect `desktop`, unchanged). The
  boot splash (`components-shared` `LoaderRig.svelte`, its own short-lived Pixi app) still draws at
  the raw DPR, uncapped (2.8125 on that phone); giving it `screenPixelRatio` needs a
  `components-shared` → `pixi-svelte` dependency it does not have yet.

- **Render quality thresholds — the iPhone 13 Pro reading is still owed** (2026-11-10 changes,
  below). Read on the released build (`cbbb3b7`): the S25 Ultra and the Pixel 9 Pro in Brave stayed
  at the top level with no switch; the Nothing Phone (1) stepped to 1.75 at 13% slow (17.8 ms) and
  kept it while its frames got no shorter, which the stricter trial now reverts. Still to read: a
  `?perf=1` Copy (`perf: 3`, its `quality.trials`) after ~20 spins on the iPhone 13 Pro (14 fps
  spinning on 2026-11-09), which should step down and keep a step only if its slow share halves or
  its frames get 20% shorter; and the Nothing Phone (1) again, which should now revert to full.
  Since 2026-11-27 also owed: a reading on BUG-20's Mali-G57 MC2 phone (28.5 fps spinning), whose
  quality line should show the walk to `L6` with `post FX off`, and the Nothing Phone (1) again,
  which should stop above `L6` with `post FX on` or end at `L0` with `no more steps down`.

- **Render quality: a failed effects-level trial stops stepping down for the session — owner's
  call** (2026-11-27, follow-up to BUG-20). `downStopped` is set once the effects level was tried
  and did not help, and never expires: a device whose effects level failed in one spell (say a
  CPU-bound moment) cannot step down in a later, GPU-bound one. Letting it expire (like the
  waiting second chance, after a run of good windows, or after a refill) was out of scope for
  #1960; the 1,400-session adversarial harness ends 516 sessions above the effects level this
  way.

- **iPhone frame time — needs the owner's readings with the new `?perf=1`** (2026-11-09 change,
  below; spike records 2026-11-10). The iPhone 13 Pro read 23.6 fps idle and 14.1 spinning on
  `overlay-buffaloduel` while the S25 Ultra drew 5× the pixels at 60. The iPhone 17 (Chrome on
  iOS, `perf: 4`) read 37 fps idle and 34 spinning with ~10 ms of JS before each spinning frame's
  Pixi tick (`lateMs` 9.8, idle 0.1): Svelte mounting symbol components as cells scrolled, which
  2026-11-11 removes (Recent changes). Read both phones again on the release that carries it: the
  spinning `lateMs` and `jsMs` should fall toward the idle ones. Headless Chromium shows no
  pathological GL work at base-game idle (43 draws, one scene pass, its resolve and copy, no
  uploads, no round trips, ~2.75× screen coverage), so what costs on the iPhone has to be read
  there. The Copy must read `perf: 5` or later (`perf: 7`, 2026-11-12, also lists every texture
  and every KTX2 fallback): it then carries `spikes` (the last 30 long
  frames, each with its frame and the one before, and a likely cause, `churn` among them) and
  `spikeCauses` (every spike since Reset, by cause, idle, spinning and round), and per phase what
  the frames built and threw away. Paste the whole Copy; the spikes are what says JS or not. What to expect, and which
  moments churn most in WebKit: the ranked list in Recent changes, 2026-11-11 ("Churn sweep").
  Procedure, Low Power Mode off, the game opened on its own (not inside the launcher), each URL with
  `&perf=1`: wait ~20 s idle, tap the readout open, Reset, wait 20 s, then spin ~10 times (and one
  big win if the game gives one), Copy.
  1. As it is. The `spikes` line and `spikeCauses` say what the long frames were: mostly
     `outside the game` (the JS took under 40% of the interval) means the GPU, the compositor or
     the browser; `particles`, `rigs`, `game code` or `page JS` name the JS. The `tick ms (CPU)` and
     `frame JS ms` rows say whether the CPU is the limit on ordinary frames.
  2. `&perfgpu=1` (read only its `GPU wait ms`): a wait near the interval is GPU-bound.
  3. `&particles=off`: the same spins with no particles at all. If the spikes and fps move, the
     particles cost (their JS shows in `particle ms`; their GPU fill does not, so this is the test).
  4. One switch at a time: `&backbuffer=0`, `&aa=0`, `&opaque=0`, `&fx=0`, `&lazyresolve=0`,
     `&invalidate=0`,
     `&render=reduced&aa=1` (fewer pixels only), `&quality=high` (uncompressed textures instead of
     ASTC), `&particles=0.25`. The one that moves fps is the cost; the GPU rows show what changed.
  5. Check the textures line reads `astc-4x4-unorm` for the KTX2 pages. If `backbuffer=0` is the
     big one, the owner decides whether its edge pixels are acceptable (Recent changes); if fewer
     pixels is, the cost is fill or bandwidth (overdraw, MSAA); if none moves it, look at the page
     compositor.

- **A game build's own `assets/` are re-downloaded on every visit** (from the 2026-11-03 shell +
  bundle change, below). The code is now a ~4 KB `no-store` shell over immutable `_app/immutable/`
  chunks, but the build's `assets/` (the boot splash, sound banks, reference art; stable names) are
  `no-store` on the test server, as a republish must not serve stale art. Next: content-versioned
  names, or `no-cache` + ETag so a repeat visit revalidates instead of re-downloading. Editor art
  loaded from the launcher (`?runtime=1`) is not covered by this and was not measured.
- **`overlay-buffaloduel` texture memory — owner content left** (2026-11-03 audit; engine part
  in Recent changes). A desktop with BC7 now loads the KTX2 twins (2026-11-29), a quarter of the memory; smaller or
  fewer pages still help every tier.
  **Republish this game** (☁ Publish): the export now records sheet frame names, and with them the
  runtime leaves test6's 4096² `S_UI` page unloaded (67 MB; `R_SpinButtonNew`, 27 MB, needs only
  the runtime release). **Fix the shared `hudReadout` def's default** (Component Editor, v10): its
  frame defaults to test6's `UI_0005_WidgetBig`, so a project placing it without a frame of its
  own draws test6 art from a 4096² page — `commonoverlayproject` does. The symbol art is eight
  sheets at 1300² and four at 2048 wide (`H1`–`H3`, 14–17 MB each, 26–63% drawn). Stock art the
  project still reaches: `reels_frame` 13.7 MB (the `freeSpinCounter` instance stays mounted
  hidden; pick an own `frameImage` or drop the counter and the flow's `showContainer`),
  `symbols3` 10 MB (the `BONUS`/`JACKPOT`/`MULTI` explosion state bound to stock `explosion`),
  `SD2_Coin` 8.7 MB (the big win's coins; `showCoins` off or own art), `transition` 5.1 MB (a
  `Transition` node in `basegameOverlays` nothing fires; kept because an awaited show of that
  screen measures it), `anticipation` 4.7 MB (no authored anticipation `spineKey`). `sounds.mp3` (4.9 MB) stays: the coded game plays stock names (`sfx_btn_spin`,
  `sfx_reel_stop_*`) the project's 17 sounds do not replace.

- **Why an iPhone loads most KTX2 twins as WebP — needs the owner's `perf: 7` Copy** (2026-11-12
  change, below). An iPhone reading of `overlay-buffaloduel` held 7 ASTC textures where Chromium,
  WebKitGTK and an Android phone hold 24; its numbers fit 17 twins falling back to their WebP. The
  Copy's `ktx2Fallbacks` names each fallback and its error, and `textureList` every texture. Open
  the game with `&perf=1` on the iPhone, let it load, Copy. Then republish the three games so the
  font twins and the pages under 1 Mpix get theirs (an assemble after the launcher deploy).

- **KTX2 transcoder follow-ups** (2026-11-03 change, below). (1) Serve one copy of
  `libktx.<hash>.*` from a shared path (e.g. `/_shared/`) so a phone moving between games reuses
  one cached transcoder; today every game key caches its own. (2) `check:ktx2-transcoder` is
  local only: running it in the release job needs Chromium installed there. (3) Confirm the
  first `.ktx2` load and the fallback on a real iPhone/Android (`?quality=low`, then block
  `libktx` in remote DevTools). (4) **Owner:** confirm the desktop launcher's uploader
  (`Invisible_Launcher.py`, not in this repo) uploads `_app/immutable/assets/` with the rest of
  `build/` (every in-repo publish path does); without it a desktop-published game falls back to
  uncompressed pages on phones. Since the shell + bundle change (2026-11-03) `_app/` holds the
  game's code itself, so without it a desktop-published game does not boot at all.

- **Truly same-frame drawing — confirmed on four real phones, the iPhone 17 still to read**
  (2026-11-09 change, below). Reel step error max on the new builds (`?perf=1`, 2026-11-10):
  S25 Ultra 1.2 px, Nothing Phone (1) 2.1 px, Pixel 9 Pro 1.1 px, iPhone 13 Pro p95 0 — mean and
  p95 0 on every Android, from 4.0–10.1 px mean and 30.5–43 px p95 before (table below). What drawing
  still cannot remove: a dropped frame is still a double-length step (correct for its interval,
  but visible); the first frame of a motion from rest draws its start value (nothing has asked
  for the clock yet); a carried lap runs at most one frame's time slower over its length (≤ ~7%
  on a 250 ms lap, uniform within the lap); a speed change the spin options author (a slower
  last stretch, a bounce) is drawn as authored. Perspective boards draw the same motion through
  `symbolY()`, so they get the same frames but none of the CPU saving.

- **Mobile frame budget after the warm-up — next steps.** Moving cells no longer go through Svelte
  every frame (2026-11-09), and since 2026-11-11 a spin mounts no symbol component per scrolled
  cell on a flat board: cells are drawn through kept views, a sprite is rebound, and a crossing
  re-checks only the cells that cross (Recent changes). Since the second 2026-11-11 change a Hold
  and Win respin cell draws through views too, and a view keeps its `Symbol`'s containers and one
  sprite whatever it draws (ranked churners 2 and 3). What a rolling frame still pays before the
  Pixi tick: art that must start again per cell to keep its timing and its `Math.random` draws.
  Since 2026-11-12 a view keeps its rig art, flipbook art and win frame and starts them again in
  place (Recent changes, "the board idle after a win"): no new `RigView` or component, the restart
  itself instead, plus a rig's rigged effects (mounted per beat), Element FX and a coin label. That
  is the per-view form of the `RigView` pool measured in 2026-11-11 ("rig started again": a start
  ~1.8 ms of WebKitGTK, the `RigView` ~0.7 of it).
  **Step 4 works from the ranked churn list** (Recent changes, 2026-11-11, "Churn sweep"): in
  WebKit the Hold and Win bonus (28–44 s of main thread over idle per bonus on the overlay
  games), a free-spins feature (36 s on `bookofborutremake`), big and line wins (2–10 s) and every
  spin (22–33% of spinning frames over 33 ms). The three largest WebKit-only Svelte costs of the
  per-component profile (`BoardBase`'s effects, `Symbol`'s teardown, `Container`'s runs and
  teardowns) were one cause, DOM work over a flat run of ~5–11k anchors, fixed 2026-11-12 (Recent
  changes): Svelte time per book free spin 2.7 s → 0.55 s and per `overlay-buffaloduel` spin
  2.7 s → 0.7 s in WebKitGTK. What Svelte's time goes to now, in that order: deriveds checked or
  run outside effects (timeline samples, the reel views' `shown`), the flush's own work outside
  effects (~0.2–0.35 ms a flush in WebKitGTK, ~85 ms a free spin), and the rig path
  (`BaseRigProvider`'s mount and prop sync, ~100 ms a free spin). Of the churn, ranked churners
  2–4 are done. The Hold and Win respin board is kept from its first feature on (Recent changes,
  2026-11-12, "the respin board is kept"). What a bonus still builds and destroys per feature: its
  flow screens (`FlowV2Mount`; ~140 objects at the show and ~460 at the end on
  `overlay-buffaloduel`), each coin's rig-bound effects per play (most of a bonus's 2–9k
  particles), and a new `RigView` each time a view's rig changes skeleton (most of the ~400 rigs
  of an `overlay-buffaloduel` bonus). The win presentation no longer remounts per line cycle
  (Recent changes, 2026-11-12, "the board idle after a win"): idle
  after a win, `overlay-buffaloduel` builds nothing and starts no rig; a pass still mounts a rig's
  bound effect per beat (`RiggedEffect`'s emitters, on `bookofborutremake`) and the info-bar win
  toast. A spin still flushes every frame because each reel's
  `Tween.current` changes and `readyToSpinEffect` reads it. Also open: rig ticks (rigs keep
  ticking when hidden; `syncDisplay` alone was ~2.5 s of a ~120 s book feature in WebKitGTK, more
  than building and destroying its `RigView`s), idle particle layers updating every frame, and
  `propsSyncEffect`'s key list per run.
  **Boot** (Recent changes, 2026-11-12, "the loading bar keeps moving"): the warm-up's uploads and
  compiles and the splash's context, program and page now land under the bar, and so do the flow
  screens the start screen's tap shows (Recent changes, 2026-11-12, "the start screen's tap"): the
  tap's mount work fell 63% on `overlay-buffaloduel` and 53% on `bookofborutremake`, its freeze
  in WebKitGTK from 0.54–0.69 s to 0.30–0.39 s on the first; and so do the base game and its board
  (Recent changes, 2026-11-13, "the base game and its board"): the tap's DOM inserts on
  `overlay-buffaloduel` are now 518 (1,457 before). Left: (1) **the wake**: at the show every
  effect on what was mounted ahead that reads whether it has shown runs again, and what starts a
  clock of its own (emitters, rig-bound effects, coded parts, Element FX) mounts then; on
  `overlay-buffaloduel` the base game's below- and above-reel layers are also remounted by
  `basegame_intro`'s drive key. (2) **A base game whose tap turns the anticipation mode on**
  (`bookofborutremake`) still mounts at the tap: the mode moves the reel stack into
  `<AnticipationCamera>`'s branch; keeping the camera mounted would change what a mid-game mode
  change does, an owner call. (3) **The first spin**: a reel view's `Symbol` and its kept rig are
  built on its first draw (the filler views themselves are built ahead now); next, a per-skeleton
  `RigView` stock under the bar, and the symbols ahead once the one-level difference they left on
  `bookofborutremake` is explained (Recent changes). A step under the bar that mounts one screen
  ahead ran up to ~80 ms in Chromium; a phone may show it as one slow bar frame. (4) A page
  over 8 MB still uploads in one frame under the bar (`bookofborutremake`'s uncompressed
  4096×6000 page, 94 MB, 0.2–0.3 s in WebKitGTK): WebGL2 sub-rectangle uploads could split it.
  (5) The splash's teardown (`loseContext()`) waits for the GPU process: 1.9–6.5 s in Chromium
  software GL, nothing in WebKitGTK, no spike on the Android phone.
  Next: the owner's `?perf=1` Copy (`perf: 5` or later) on an iPhone with #1601, the churn
  counters and this change released. The stock WebP/PNG sheets that made most of
  `commonoverlayproject`'s resident textures have KTX2 twins since 2026-11-12 (Recent changes,
  "the compressed tier loads every page compressed").

- **Lines-family table games: gaps left by the 2026-09-29 buy fix** (from its `code-reviewer` pass).
  - **Engine-side, need a runtime release:**
    - **Card and charge differ at some bet levels.** On a table game, `multiplierForAmount` rounds M to a whole number of units, so a level the line count does not divide is charged more than the card says. Measured on the 20-line default template: BONUS reads $10 but charges $20 at $0.10, and reads $50 but charges $60 at $0.50. The old line path at least warned; the table path does not. Fix the placeholder ladder to multiples of `betOptions[0]`, or warn.
    - **Card order no longer moves the cards of a table game.** `mergeServerOptions` orders the menu by option index, and the table follows the math's key order, so reordering cards in `/config` does nothing for a game that sells an ante or a buy. It either needs a presentation order on top of the index, or the `/config` UI should say so.
  - **Test-server-side:**
    - **A tab the browser DUPLICATES (or a game tab opens by script) still shares its session.** Demo sessions are per tab since 2026-09-29 (`sessionStorage`), but such a tab copies `sessionStorage`, so it keeps the original's id, pin, open round and `seq`. A tab opened any other way gets its own session.
    - **A game that loses its only ante or buy and then restarts** comes back as a line-config game, which sends config on a first call, so the new session pins to line-config and an old table tab's `[0, M]` is read as a 5-line bet (5× on ways). A possible fix: the test server tells a RUNTIME line-config game to send config only when asked too, since the runtime always asks.
    - **Sessions accumulate between restarts.** `carryPins` keeps runtime sessions across every `/refresh`, including one per `/config` read (`cfg-read-*`), where a refresh used to clear them. They are small and a restart clears them, but nothing prunes them. Demo sessions are per TAB since the per-tab fix, so they now grow once per tab opened, not once per browser.
    - **A buy on a game with no scatter in play** enters the feature with `positions: []`, and the coded trigger text reads "0 Scatters award 10 Free Spins".
    - **A contract swap mid-feature** drops the open round, as it always has for a triggered round. A bought one costs 100×, so losing it costs more.

0. **Game-type templates — SHIPPED and live** (#355, #357; runtime `1f1639e`). A game type is now
   data + a shared runtime rather than an app fork. `packages/engine-game` holds the extracted
   engine layer (context / board state / config resolution inverted behind factories);
   `GameConfigDoc.winModel` (lines · ways · cluster · scatter) states how a game pays and is
   authored in `/config`; the engine reads it through `activeWinModel()` and adapts — payline
   colour and the payline diagram stand down off-lines, the paytable divisor follows the model
   (ways = the WAYS count, 243 on a 5×3), and anticipation stands down because its reachability is
   per-payline. `ways` ships a config default and a mock RGS protocol (a `winModel` option on the
   lines mock, not a fork).

   **Every game type shares ONE runtime bundle** (id `lines` — historical, it means "the shared
   engine runtime"). A per-type bundle would be built from `apps/<id>`, which are vanilla upstream
   and cannot consume a runtime bundle at all, so it would break the very project it was meant to
   serve. Revisit only for a type needing bespoke COMPILED code — `cluster`s tumble board is the
   first real candidate. Harnesses: `pnpm check:ways`, `game-config-spike run doc` / `run winmodel`,
   `pnpm check:path-imports`.

   **⚠️ Open:**

   1. **The client evaluates no win by design — the RGS decides and the engine presents.** All four
      models are now honoured end to end (#392 removed the boot warning that claimed otherwise; the
      stale "not honoured yet" wording that survived here until 2026-08-21 was wrong on both counts).
      What this costs is that the mock's evaluator must MIRROR the client's `payoutDivisor()`, and
      nothing checked it — see `pnpm check:rgs`, which is that check. Ways (`test6`), cascade
      (`test4`) and scatter (`test5`) projects have been played live against the test server, and
      the fixes from those sessions are below and in
      [engine-history.md](engine-history.md). A scripted ways pass exists too
      ([playtest/ways.md](../playtest/ways.md), `WIN_MODEL=ways` on the mock CLI) — note its
      warning that a purely local boot is a ways SERVER against a lines CLIENT (no ways config
      reaches `apps/lines` without `?runtime=1`).
   2. `apps/ways` strips are **cosmetic, evenly weighted — NOT a math export**. Fine as a client
      default; not fine shipped for money.
   3. `cluster` still has empty-placeholder `paddingReels`, so it ships no config default.
   4. A game only ever ships an **authored** config, so setting a project game type without
      pressing Save in `/config` leaves it playing as lines. See [tools/game-config](../tools/game-config.md).

1. ✅ **Game-type templates — Phase A extraction is COMPLETE (A0–A7, 2026-09-28), and Phase B's
   book-event half is declared.** Plan:
   [design/game-type-templates.md](../design/game-type-templates.md).
   `packages/engine-game` now holds the whole type-agnostic engine layer — 7 leaf modules, the
   context (inverted, not moved), `createGameState()`, `createGameConfig()`, `createSymbolMap()` /
   `createSymbolInfo()` + the symbol-state rule, the `constants` split, 10 components, **the
   book-event contract and the play pipeline (`createPlayBook()`)**. What stays in `apps/lines` is
   composition roots (`stateGame.svelte.ts`, `gameConfig.ts`, `symbolMap.ts`, and `utils.ts` — now
   a list of this game's presentation hooks handed to the two factories it builds) plus the
   mechanic, with every call site untouched. `getPaylines`/`getNumLines`/`paylineColor` moved across
   unchanged so the relocation stayed provable, and Phase C/D then turned them into the win-model
   arms they were left in place for (item 0 above; Phase D is closed).

   **What remains in the app is the mechanic, by design** — ~13 lines/book mechanic components, the
   coded `bookEventHandlerMap`, and the presentation modules the pipeline calls (`flowEffects`,
   `winSymbolCycle`, `freeSpinHold`, `unskippablePresentation`, `soundBindings`, the flow holders).
   A raw file count overstates the remainder. Reference scene sets for a type other than
   `lines`/`bookOf` are Phase E (a game type as an authoring KIND), not Phase A — they belong to
   [status/editor](editor.md) and [status/flow](flow.md). **Phase B's one named mechanic
   interface** landed with the second mechanic (game-families P10.5): `engine-game`
   `mechanicFor(config)` → `GameMechanic`, which every family branch reads
   ([status/game-families](game-families.md)); arcade (P10.8) is its third mechanic,
   `ARCADE_RULES_MECHANIC`, whose `playField` mounts `<ArcadeStage />` in the reel stack's place and
   whose loop is `engine-game` `arcadeLoop.ts` over `engine-mechanics` `motion.js`; the registries (`GameContext`, `BookEventRegistry`)
   and the per-factory `deps` stay the state-and-events half.

   **The gate, and what it cost to build.** The fingerprint is exact only for **type-only** slices
   (a real file move reorders rollup's graph and reshuffles minified names), so relocation slices
   are verified with **`scripts/bundle-modules.mjs`** (sourcemap build → compare the module set +
   per-module content hashes); a string-literal comparison **cannot** work on this bundle (lodash
   regexes containing quotes desync any scanner, template literals embed renamed identifiers) —
   that was tried and deleted. A2 set the precedent that a slice changing runtime **wiring** (not
   just relocating code) gets booted against the mock RGS, not just module-set-checked. Two gotchas
   worth not rediscovering: a dependency scan pattern of `[a-zA-Z.]*` **silently excludes digits**,
   hiding every `flowV2*` import; and `sed -i` over a glob rewrites line endings in ALL matched
   files, which git normalizes away but the **sourcemap-based module check does not** — it reported
   27 phantom changed modules until the untouched files were restored.

   **Per-slice detail worth keeping.** **A1** — recomputed from the real import graph, `utils.ts`
   and `symbolMap.ts` are NOT leaves (they reach `bookEventHandlerMap`, `flowEffects`,
   `../editor-scenes`) and `constants.ts` was mixed, so all three needed splitting or a later slice.
   **A2** — the context could NOT be relocated, because four things in it are app-bound
   (`eventEmitter` is typed by a union assembled from the COMPONENTS, mechanic events included, and
   components rely on that precise typing; `stateApp` from this game's assets + baked editor art;
   `stateLayout` from this game's ratios/sizes; plus `stateGame`/`i18nDerived`). The keystone is a
   dependency **inversion** — `createGameContext()` owns the wiring, `apps/lines/src/game/context.ts`
   is a thin composition root — which is **Phase B's mechanic contract arriving early**, for state
   and events rather than the win model; Phase A therefore cannot fully precede Phase B, and the
   owner approved pulling B forward. **A3** — `getGameContext()` is typed by declaration merging
   (the app declares `interface GameContext extends LinesContext`, the only direction available
   since a package must never import from an app). Only **10** components moved, not the planned 44:
   that number counted whether a component mentions the MECHANIC and ignored what each IMPORTS, the
   set must be closed under sibling imports (`Win` looks clean but pulls `WinGate`/`WinVisual`), and
   `BoardFrame`/`Effects` import `../editor-scenes` while `TapToContinue` imports
   `flowV2InterpreterHolder`. **A3.5** — engine feel knobs (`SYMBOL_SIZE`, `SYMBOL_RIG_FILL`,
   `REEL_PADDING`, `SYMBOL_DIM_TINT`, `INITIAL_SYMBOL_STATE`, `SPIN_OPTIONS_DEFAULT`/`FAST`) →
   package; this game's `STACKED_PICTURE` / `SYMBOL_INFO_MAP` / `SCATTER_LAND_SOUND_MAP` stay. The
   halves had no cross-references, so the cut was clean. **Hard constraint to preserve:** the app's
   `constants.ts` now has ZERO imports and must keep it that way —
   `apps/launcher-api/scripts/publish-symbol-defaults.mjs` imports it STANDALONE under Node
   type-stripping to read `SYMBOL_INFO_MAP`, and the `engine-game` barrel re-exports `.svelte`
   components that type-stripping cannot parse, so a value import from there would silently break
   the publish. Seven dead exports were deleted rather than moved (moving them would have created
   dead API in a new package): `MOTION_BLUR_VELOCITY`, `zIndexes`, `BACKGROUND_RATIO`,
   `PORTRAIT_BACKGROUND_RATIO`, the three `*_MAIN_SIZES` — note `FreeSpinAnimation.svelte` has a
   LOCAL `BACKGROUND_RATIO` with a different value, and the main sizes are duplicated as literals
   inside `stateLayout.ts`, which is what actually feeds the layout. **A4** — the board/reel
   machinery (lattice, spin profiles, anticipation, stacked runs, win-dim) is in the package; this
   game's grid/layout/sounds are injected as `deps`. **Correction worth keeping:** the earlier "~95%
   generic" figure counted MECHANIC mentions and does not predict extractability — the real coupling
   was six app deps plus `onSymbolLand`, which hardcodes this game's `'S'`/`'W'` ids and cue names
   (it stayed in the app). It did NOT unblock the component queue: of the 11 component importers,
   six import only `stateGame` itself, which package components already reach via `getGameContext()`,
   and most of those are book/expanding mechanic components that **stay in the app by design**. The
   reason to do it is that the board machinery is what a `ways`/`cluster` build would otherwise fork.
   Two implementation notes: types that depend on factory internals (`Reel`, `ReelSymbol`,
   `MultiplierSymbol`, `StackedPictureRun`) are **derived from the factory's return type** rather
   than re-declared, so they cannot drift from `buildBoard`; and the real risk was array identity,
   not typing — `enhancedBoard` closes over `stateGame.board` at module init and `rebuildBoard`
   splices rather than reassigns, so the factory must be called exactly once at app module scope.
   **A5** — the `runtime → baked → compiled` resolution, its memo, the win-tier ladder, the board
   grid and the config warnings all moved to `createGameConfig()`; only the two SOURCES are injected
   (`bakedGameConfig()` and the compiled `./config`). App file: 462 → 45 lines, 23 functions
   re-exported, 21 consumers untouched. Cleanest seam in Phase A — the file was already type-agnostic
   apart from its two inputs, and the `__IE_SERVER_CONFIG__`/`__IE_WIN_LEVELS__` globals needed
   nothing because they are deliberately decoupled bridges to the Play4Fun facade.
   **A6 — the symbol layer** (`symbolMap` + the symbol half of `utils`). **The blocker this slice
   was carrying was overstated, and measuring it is what made the slice small.** The plan said both
   modules needed `editor-scenes` AND `assets` seams; in fact neither imports `assets` at all, and
   of `editor-scenes`' 52 exports the symbol layer reads exactly ONE (`bakedSymbolMap`). So the seam
   is a single injected getter (`SymbolMapDeps.bakedMap`) beside the coded map A3.5 left in the app —
   not an inversion of `editor-scenes`, which would have coupled the engine to a game's baked bundle
   for nothing. Package-side: `createSymbolMap()` (the coded ⊕ baked merge, its memo, the generation
   counter, `resolveSymbolSizeRatios`), `createSymbolInfo()` (`getSymbolInfo` + its identity memo,
   `hasAuthoredSymbolState`, the two missing-art guards), `symbolCell.ts` moved across BYTE-IDENTICAL,
   and `hexToTintNumber` as a plain export. App-side: `symbolMap.ts` builds the map instance and
   `utils.ts` builds the resolver ON it — the resolver is constructed in `utils.ts` rather than next
   to the map precisely so the ten components importing `getSymbolInfo` from `../game/utils` keep the
   import they have. **Exactly ONE call site changed** (`SymbolWinFrame.svelte` now takes
   `hexToTintNumber` from `engine-game`, because re-exporting a pure function through the app would
   have been the compat shim the A1 rule forbids); the other twelve importers are untouched. Two
   dead things were deleted rather than moved: `getEmptyBoard` (no importer anywhere in the repo) and
   a `lodash` default import `utils.ts` had stopped using. **What the split risked, and what now
   guards it:** the map's merge memo and the resolver's cell memo used to be module-level state in
   two files that shared one generation counter — the thing that stops an online game rendering the
   coded template art forever after the runtime bundle lands. Across a package seam that coupling is
   now the `symbolMap` API object passed into `createSymbolInfo`, and it is asserted at RUNTIME by
   `packages/engine-game/src/game/symbolInfo.fixture.ts` (27 assertions, tsx — the reset case, memo
   identity, both missing-art fallbacks, the ratio precedence, and that two instances never share
   state). `constants.ts` still has ZERO imports (the A3.5 constraint holds — the cast that
   `SYMBOL_INFO_MAP` needs lives at the composition root, where it also closed a pre-existing
   `svelte-check` error: 194 → 193). Gate: 1730 → 1733 bundle modules, `symbolCell.ts` the same
   content hash at its new path, 4 modules rewritten, **1725 of 1730 byte-identical**.
   **A7 — the book-event contract + the play pipeline (2026-09-28).** The reason A6 held it back
   was real — TypeScript does not narrow a TYPE PARAMETER by `bookEvent.type`, so a factory generic
   over the game's union reads `winInfo.totalWin` through a cast — and the way out was the seam A3
   already used. `engine-game/bookEvents.ts` DECLARES the arms the engine reads
   (`EngineBookEventFields`: `winInfo.totalWin`, `setWin.{amount,winLevel}`,
   `freeSpinRetrigger.extraFs`, `freeSpinTrigger.totalFs`, and `createBonusSnapshot`, which the
   engine builds on resume), and the app registers its union by declaration merging
   (`interface BookEventRegistry { bookEvent: ImplementsEngineBookEvents<BookEvent> }` in
   `typesBookEvent.ts`). Registered, `GameBookEvent` is a CONCRETE union inside the package and
   narrows exactly as it does in the app: **zero new casts**. `ImplementsEngineBookEvents` admits
   the union only if it carries every contract arm; mutation-tested by deleting `extraFs` from the
   app's retrigger arm, which fails `svelte-check` with the arm's own name in the error text
   (`missingEngineBookEvents: "freeSpinRetrigger"`) rather than a bare type mismatch. `createPlayBook(deps)`
   takes the 21 presentation hooks the round seam calls, named exactly as the game names them and
   typed by what the seam consumes (`bakedWinLineConfig: () => { line: { allAtOnce: boolean } }`,
   not the editor bundle's type), and DESTRUCTURES them at the top — so every function body is
   byte-identical to the old `utils.ts` apart from one tab of indent, which is what kept the three
   source-text harnesses re-pointable instead of re-expressible (`verify-win-explode-pop` 178,
   `check:clear-reel` 111, `check:big-win-cue` 18 — all green, no check added or dropped; beyond the path and slice markers,
   the three "exactly one caller/broadcaster" checks now scan BOTH `playBook.ts` and the app's
   `utils.ts`, so a call re-added at the composition root is still caught).
   **Boot-order risk checked, not assumed:** a factory reads its deps EAGERLY at module init where
   the old functions read their imports lazily, so a dep on an import cycle through `utils.ts`
   would TDZ at boot. The only cycle is `bookEventHandlerMap` ↔ `utils`, which `createPlayBookUtils`
   already read eagerly before this change. Gate: `svelte-check` 193 → 193 (same set; only
   union-member order inside messages moved); bundle **1743 → 1744 modules, 1742 byte-identical**
   (`playBook.ts` new, `utils.ts` rewritten); booted against the book mock and played two forced
   big-win base rounds and a forced 20-spin bonus to completion — balances, running win meter,
   resting replay and spin re-arm all correct, no console errors. The
   `packages/engine-game/fixtures/winTapLand.fixture.ts` failure seen on `main` then was a stale
   source marker left by #692, unrelated to this slice — fixed 2026-09-28 (see Recent changes).

2. ✅ ~~**B4 — HUD migration**~~ — **DONE for `apps/lines` (shipped 2026-06-08).** Live Balance/Win/Bet readouts render as `hudReadout` component instances behind the parity gate. Remaining: owner live-verify.
3. ✅ ~~**Three-knob reel grid publish**~~ — long since in the shared runtime: every engine merge auto-releases it, and the stepped-grid and perspective work (2026-08) builds on these knobs.
4. **Author the sequential-reel-stop / flow effect nodes** into a target game's FlowDoc online — the mode is capability-only until authored.
5. ✅ ~~**Author the REAL `sfx_btn_stop` slam sound**~~ — **DONE 2026-09-28.** A purpose-made 300 ms cue now sits in its own region `[407000, 300]` of all five audio apps' audiosprite; see Recent changes.
6. **Camera effects — author + tune live.** The four kinds are capability-only until a FlowDoc drops a `cameraEffect` node (a win/free-spin trigger is the obvious first beat). The reference strengths were picked by eye, not on a real game: the numeric verification proves the mechanic, NOT that a 24px shake or an 8% punch feels right — expect one tuning pass. Needs a runtime publish to reach online games.
7. **Perspective board mode — SHIPPED** (build-plan steps 0–6 on `main` and in the shared runtime; plan: [perspective-board-mode](../design/perspective-board-mode.md)). A converging board whose symbols swap in place (`dropIn` / `columnCascade` / `emerge`) with lattice ground tiles; off unless a project authors it (`test6` does). Two rules to keep: every per-cell call site asks the ONE seat, `getSymbolSeat(reel, row)`, and the board's BEHAVIOUR (`swapInPlace`, `swapStyle`, `columnStaggerMs`) lives in the Game Config's `reelBehaviour`, never on the per-layout `reelGrid` node, which carries shape only. Guards (offline, mutation-tested): `scripts/verify-symbol-seat.mjs`, `verify-swap-in-place-mode.mjs`, `verify-reel-grid-geometry.mjs`, `verify-board-tiles.mjs`, `verify-reelgrid-perspective-roundtrip.mjs` — they test event ORDER, never timing. The seven traps and the full build record: [engine-history.md](engine-history.md#perspective-board-mode--build-record). **Open for the owner:** (1) per-`layoutType` perspective overrides (today a plain node-level block, like `spin`/`anticipation`; retrofitting after tiles are stamped is the expensive version); (2) `symbolAlignY = 1` (feet-on-tile) moves the TILE with the character, because the seat folds the alignment — a separate tile knob would be a second, independent control.
8. **Stepped grids — SHIPPED** (#445, 2026-08-24, runtime-released; plan: [stepped-grid](../design/stepped-grid.md)). Columns of different heights (`3/4/5/4/3` diamond, `2/3/4/5/6` ramp) are drawn, dealt and scored against the same per-reel `numRows`: `resolveGrid` (`packages/game-config/src/grid.ts`) is the ONE resolver both halves read, and `stepped === false` returns every consumer's EXISTING path, byte-identical (the same seed dealt as `rows: 3` and `rows: [3,3,3,3,3]` gives identical responses). Composes with the cascade and with perspective through ONE compound mask, the union of per-column windows sampled at every row boundary. Anything that slices the reveal must slice by `grid.rowsForReel(reel)`, not the bounding box — the ways-anticipation bug that taught it is in the build record. Guards: `scripts/verify-stepped-grid.mjs`, the stepped section of `verify-symbol-seat.mjs`, `packages/rgs-translator-eagaming/cascadeBoard.fixture.ts`, `packages/utils-slots/anticipationWaysReach.fixture.ts`. Traps + full record: [engine-history.md](engine-history.md#stepped-grids--build-record). **Open:** no full stepped ROUND has been driven by automation in a browser; the stepped-vs-perspective conflict is checked in `reelGridWarnings`, not the config validator (perspective lives on the node).

## Blocked (owner / external)

- **Partner-node replay checks** — that their server replays a re-posted `bet`/`collect` under its `gid` (incl. into a closed round) and names an open round on the `[]`/`config` probe. Read off their client and proven on our mocks; the 5-step, one-stake-each procedure is in `docs/reference/play4fun-protocol.md` § "Checks owed on the live node".
- **Live-verify of shipped runtime changes** — win-line draw, sequential stop timing, rig symbol size, and author extra-scene z-order need an in-browser confirmation the headless build can't give.

## Recent changes
- 2026-12-30 — **A start-up picture stays in the portrait column on a wide window** (owner, on
  `getting-hot`, after the entry below; branch `claude/project-thread-u1l3f7`; a runtime release on
  merge). Its splash is a sprite on a `background` screen, and a cover fit always filled the window,
  so a wide one showed only the middle of the picture; its loading screen is the bar alone, already
  in the column. Now a START-UP screen's cover art fills `anchorFrame()` (`<LayoutScene startup>`,
  `coverFrameContext.ts`), with black strips over the rest (`outsideFrame`); taps still take the whole
  window. Start-up screens: the ones the flow's start-up chains both show and hide
  (`startupOnlyContainers`), and the boot takeover when no flow drives the screens. Game backdrops
  still fill the window. Sample game rendered against `main`: phone and the usual layouts identical
  to the pixel. Guards: `check:canvas-window-scale` §7, `check:startup-tap-surface`. Not covered: a
  splash hidden only inside a shared flow function still fills the window.
- 2026-12-30 — **The win lines hold a place in the Screens order** (owner report: they drew over the
  open buy menu; then: over the reel foreground, under the big win and the free-spin transitions,
  and the author decides). `<WinLine>` and the amount it stamps mounted at
  `LAYER_BAND_WIN_PRESENTATION` (8000), above every screen. They now mount at
  `winLineZIndex(scenes)` (`engine-layout` `winLineLayer.ts`), between two list screens: by default
  right after the base game's screen, else where the Scene Editor's **Win lines** row was dragged,
  stored as `Scene.winLines: 'above' | 'below'` on the neighbouring screen. This reverses the
  2026-07-20 "win presentation layers as HUD" decision for the line; the split win visual keeps the
  band. A game whose reel foreground is a separate screen after the base game needs its row dragged
  below that screen. Seen on `apps/lines` with `?flowV2=lines`, a line up and `buyFeature` shown.
  Gates: `winLineLayer.fixture.ts`, `basegameAhead.fixture.ts`.
- 2026-12-30 — **A portrait layout on a wide window keeps its edge items in the portrait column**
  (owner, on `getting-hot`: Portrait's max ratio cleared, so every window shows Portrait; branch
  `claude/project-thread-u1l3f7`; a runtime release on merge). The board and HUD sat in the centred
  column while `canvas` screens still took their edges from the window, so the arch, both speaker
  stacks, the game name and the logo spread out. New `stateLayoutDerived.anchorFrame()`
  (`anchorFrameOf` in `constants-shared/layoutProfile.ts`): the window, except when the layout in
  force is portrait and the window's ratio is 0.8 or more, where it is the bucket's design box as
  fitted, the frame the Scene Editor shows. Read by `canvas` screens (`framedPosition`), the HUD
  corners, `<MainContainer>` alignment and the big-win amount's width. Dims, tap areas and cover fits
  still fill the window. Any other layout, and an upright phone or tablet, is as before (rendered
  against `main`: 0.02–0.04% of pixels, noise). Guard: `check:canvas-window-scale` §6. Not covered: a
  component whose own root node carries a screen anchor still reads the window's size.
- 2026-12-24 — **The engine mark plays a whole loop, no black before the game's bar, and a bar long
  enough to read** (owner, on `getting-hot`'s hosted build; branch `claude/project-thread-qqbuug`;
  a runtime release on merge, every online game). Measured in Chrome before: the mark was cut
  20–70 ms after it started, then ~6 s of black, then the bar for ~2 s.
  - **The black gap.** `bootAssetKeys` never matched an exported sheet: those register as
    `editorArt/<file>` with the manifest as `namespace`, while the screens name the manifest. The
    bar's art therefore came with everything else, but the bar reported itself drawn as soon as it
    mounted, which ended the mark. The boot read now matches `namespace` and reads the project's
    param defaults, and `LoadingBar` reports itself only once some of its art is in.
  - **The mark** (`LoaderRig` `loop` / `hold`, replacing `cut`): one whole clip (2 s at least, 6 s
    at most), then it loops until the loading screen is drawn, 12 s at most. An error popup ends
    the hold.
  - **The bar** (`pixi-svelte` `loadingPace.ts`, `stateApp.loadingBarMinMs`, 1500 in
    `Game.svelte`): it takes at least 1.5 s to fill, from when the mark leaves; `loaded` waits for
    the mark and the bar, 10 s at most. A slower load is not held back.
  - Off under the determinism flag, as the rest of the boot order. Fixtures:
    `bootAssets.fixture.ts` claim 5, `loadingPace.fixture.ts`.
  - **Verified:** local production build on the book mock with a runtime bundle whose bar art is an
    exported sheet, headless Chromium: fast load, 5 s-delayed art, and no engine mark; none shows
    black. **Not verified:** a published game on this change.

- 2026-12-19 — **A round that stops moving reaches the player** (stability audit R7). After R1
  (a step that throws) and R6 (the three waits with no cap) a round could still stop for good on
  any awaited step that never settles, with the spin button locked and nothing on screen. A
  handler on every uncaught error or rejection is not that signal (see R7 in the R4 + R5 entry
  below), so "stuck" is defined narrowly and watched where the round is awaited.
  - **The definition** (`utils-shared/roundWatchdog`). One step of a round's presentation — one
    book event, with the holds around it — has stayed open for `ROUND_STEP_LIMIT_MS` (3 minutes)
    of presented time, during which the game was never waiting for the player. Presented time is
    `frameWait`'s clock, so a hidden tab counts for nothing. The count is held at zero while a
    press-to-continue is up, a between-spins hold is standing, a celebration screen is shown (its
    count-up included: it ends on a tap and its waits have their own guards), or a modal or the
    menu is open. A round whose book player reports no steps is never judged.
  - **Where.** `playGame` (`utils-xstate` `createPrimaryMachines`) watches `onPlayGame` only, not
    the wait for an interactive round's moves. The shared book player (`engine-game`
    `playBookEvents`) reports each event as a step.
  - **What the player gets.** The error modal ("The game has stopped responding. Please reload it
    to continue."), once per round; autoplay and hold-to-spin stop; the step is reported to error
    tracking tagged `round-stuck` with the book event's type. Nothing is ended: the step is still
    awaited, and a reload resumes the round from the server.
  - **What it does not cover.** A step stuck under a celebration screen or behind a tap that
    cannot be given; the bet and end-round requests (the fetcher has its own timeout); arcade and
    card games (no bet machine); a match-3 move's presentation.
  - Gates: `packages/utils-shared/roundWatchdog.fixture.mts` (24 checks) and
    `packages/utils-xstate/roundStuck.fixture.mjs` (9 checks, the real bet machine), both under
    `check:all`. **Not played** in a browser: no round was seen to stick, and 3 minutes is chosen
    from the reference win ladder (longest count-up 32 s, guarded at 42 s), not measured on an
    authored game.
- 2026-12-19 — **The three presentation waits that had no cap have a runaway guard** (stability
  audit R6). The win count-up (`WinGate`), the free-spin outro count-up (`FreeSpinOutroDriver`) and
  the transition wipe (`engine-game` `Transition`) each held the round on a completion that may
  never come: a count-up that never mounts (no win level wired, the overlay not shown) and a
  `transition` rig that is not loaded or has no `animation` clip. Outside an unskippable
  presentation a slam ended the wait; inside one, and on an autoplay run, nothing did.
  - **The clock.** `utils-shared/frameWait` counts presented time: it moves on animation frames
    only, and a frame longer than 100 ms counts as 100 ms, the rule Pixi's ticker applies to the
    time it hands a rig. It stands still in a hidden tab, as the count-up tween and the rig do, so
    it cannot end a presentation the player has not been shown, which is why a timer cap was left
    out of #2160.
  - **The durations.** Each guard is sized off its own wait: the win level's `presentDuration` for
    the two count-ups (hold-to-speed-up and a tier step only shorten a count), and the `transition`
    clip's length read from the loaded skeleton. The guard is that length × 1.25 + 2 s of drawn
    frames. `WinGate`'s guard ends when the count lands, since everything after it already has a
    cap (outro 4 s, dismiss 10 s, park 5 min). While the transition skeleton cannot be measured
    nothing can play, so the wait gets 2 s; if the skeleton arrives in that time the clip's own
    guard starts from there.
  - **On a runaway** the wait is released with a `console.warn`, and the count-up's completion is
    latched and broadcast (`winCountUpComplete` / `freeSpinOutroCountUpComplete`), so an authored
    tap that arms on it still arms. A `winUpdate` with no win level (the cascade meter updates,
    which nobody awaits) is released without a warning and changes no state.
  - A transition bound on a screen that is not shown when the cue fires (its rig is put away) is
    now released after the clip's guard instead of holding the round.
  - Gate: `packages/utils-shared/frameWait.fixture.mts` (26 checks: the clock, every ladder
    duration and the reference transition clip inside its guard down to one frame a second, the
    late skeleton, and the three components read from source).
  - **Not played** in a browser: no wait was seen to strand before or after, and the hidden-tab
    behaviour is proven on the clock, not on a device.

- 2026-12-19 — **A presentation step that throws no longer stops the game** (stability audit R1).
  A book-event handler, flow effect or component subscriber that threw mid-round errored the round
  machine and, with no `onError` anywhere, the whole game actor: controls dead, a feature round's
  end round never sent, no message, reload only. `playGame` (`utils-xstate`
  `createPrimaryMachines`) now catches it — error modal, `captureError` tagged `presentation`,
  autoplay and hold-to-spin stopped — and the round ends as any other, so `endGame` still runs. An
  interactive (match-3) round is the exception to "ends": its presentation and its wait for the
  player's moves are caught apart, so a bet book that throws after the board opened still waits for
  the round to end before the collect (a collect before `match3End` is refused, and the round
  would stay open on the server). The `bet` / `resumeBet` / `autoBet` machines and the game actor
  also carry their own `onError`, so a rejecting round actor from any caller returns to `idle`.
  Gate: `packages/utils-xstate/presentationFailure.fixture.mjs` (16 checks, under `check:all`). Not
  played in a browser: what the board looks like behind the modal after a mid-round throw is
  whatever the handler left (`playBet`'s `finally` re-enables the controls).
- 2026-12-19 — **The stake shown is the stake charged, and a round answered without a balance
  settles on none** (stability audit R4 + R5; `rgs-translator-eagaming`, Play4Fun transport only).
  - **R4, legacy lines encoding** (a server with no `betOptions` table). `betPerLine` is whole
    credits, so a stake the line count does not divide was charged as the nearest one that it does
    and the HUD kept showing the stake asked for: "$0.10" over 20 lines was debited as $0.20, with a
    `console.warn` as the only sign. Two halves. The placeholder ladder is now made of what is
    charged (`wholeCreditLadder(ladder, lineCount)`, through the one `lineStake` the bet itself is
    built from): over 20 lines it reads 0.20 · 0.60 · 1 · 2 · 5 · 10 · 50 · 100 (0.10 and 0.20 were
    both charged 0.20, 0.50 was charged 0.60), and no rung's CHARGE changed. A line count that
    divides every rung (5, 10) keeps the ladder as it was; a coin board whose player picks the
    lines keeps its per-line rungs. And a bet whose stake the lines do not divide is refused before
    anything is sent (`refuseIndivisibleStake`, the error modal, as `refuseUnpricedBet`), where it
    used to go out rounded. The ladder cannot reach that refusal; a stake off the ladder can — the
    balance clamp (`correctBetAmount`) hands a player who steps the bet past their balance the
    whole balance as the stake (0.37 over 5 lines went out as 0.35; it is now refused with "choose
    another bet"). `warnOnStakeRounding` is gone. Gates: `check:stake` (20 new checks over 5, 20
    and 3 lines; 11 fail without the fix), `coinBoard.fixture.ts` (a three-line fixed board and a
    player board defaulting to three lines; 3 fail without it).
  - **R5.** `settleRound` read a success answer with no `platform.balance` as a balance of 0: the
    HUD showed 0 (or minus the win), and on an auto-collecting server the 0 was held as the round's
    final and applied after the count-up. It now settles on no balance: nothing is shown, no final
    is held (an earlier round's included), and `requestEndRound` reads the wallet with its
    heartbeat. An answer with no `platform` block at all threw in `translateBetResponse`; it is read
    the same way. A reload that resumes such a round boots on the balance its own probe was told.
    Gate: `check:connection` §13 (10 checks; 6 fail without the fix).
  - **R7 left out, on purpose.** The reporting half already exists: `error-tracking` keeps
    Sentry's default `GlobalHandlers`, so an uncaught error or rejection is reported whenever the
    SDK is on. The modal half cannot be made safe from the code: the runtime fires some fifty
    promises it never awaits (flow effects, cosmetic FX, sound fades, the win cycle), and
    `Game.svelte`'s boundary logs a component error and plays on, so a modal on every uncaught
    rejection would interrupt rounds that today continue.
  - **R6 left out, on purpose.** No cap is provably above the wait it guards. `WinGate`'s inner
    waits are already capped (outro 4 s, dismiss 10 s, an authored park 5 min); what is left open
    there, in `FreeSpinOutroDriver` and in `Transition` is a count-up of an authored
    `presentDuration` or a rig clip of authored length, both driven by animation frames, which stop
    in a hidden tab while a timer cap keeps running. A cap would need each wait's real duration
    and a frame-based clock. Still unproven that any of them strands.
  - **Not played** in a browser or against the partner's server.

- 2026-12-18 — **A boot answered by a page is a failed boot.** `requestAuthenticate` did not call
  `httpFailure`, so an edge's 403 or challenge page at boot came back as a session with balance 0
  and the placeholder bet ladder, with no error shown. It now returns the engine's error shape (the
  error modal, through `Authenticate.svelte`), as a bet and an end of round already did. Gate:
  `check:connection` §11, three new checks. Found by the runtime and publish-chain stability audit,
  whose other findings (two rated high, neither gated) are open:
  [report](../reports/2026-12-18-runtime-and-publish-stability.md).

- 2026-12-19 — **A failed end of round reaches the player** (stability audit R2). The end round is
  what credits the win (the `collect`), and `handleRequestEndRound` (`utils-xstate`
  `createPrimaryMachines`) only logged a failure: the win counted up, the balance stayed at the
  interim figure and the next bet went out over a round the server still held (on our mock that
  bet was taken and charged). Now: the error modal, autoplay and hold-to-spin stopped, the
  balance left alone, and the round machine still completes. In the facade, a `collect` that
  `requestEndRound` has refused, or that a page or a 4xx answered, is no longer `SUCCESS` (it was
  for every kind but match-3) nor an error to carry on from: the session is given up
  (`fetcher.abandon`), so the player gets the reload overlay, no bet can follow, and the boot's
  resume collects the round. An answer that merely carries no balance is still reported and not
  shown. Gates: `packages/utils-xstate/collectFailure.fixture.mjs` (11 checks, under `check:all`),
  `check:connection` §10c and §11, `match3.fixture.ts` §6b. Not played in a browser, and not
  checked on the partner's node: a server that keeps refusing the `collect` of a round it also
  resumes would ask for a reload after each resume.
- 2026-12-17 — **Phase 7 of [book-feature.md](../design/book-feature.md): the `bookOf` kind is
  gone** — merges only once the `/admin` Book-of census is clear
  ([status/game-config](game-config.md)). `engine-layout`: `kindCapabilities().bookReveal` is the
  config's expanding symbol alone; the `bookOf` slot template is removed (slots are editor hints the
  runtime never reads); the Book-of scene set is the reference set `bookOfBorut`
  (`BOOK_OF_REFERENCE_SET`, its doc `gameType: 'lines'`), not a kind: `listFullSceneSets` lists
  kinds only, `listImportableKinds` every filled set, `referenceLoadsAs(setId)` its doc's kind.
  `test-hold-and-win-template.mjs` repins its digest (only `gameType` moved). Test server: no `book`
  protocol, no book mock in the image; `openRounds.fixture.mjs` plays a Book-of feature on the lines
  mock. Runtime: comment edits only (`flowEffects.ts`, `gameState.svelte.ts`), so the runtime
  release this triggers ships the same game.
- 2026-12-10 — **The engine mark ends as soon as the engine is up** (owner: "the engine bar should
  disappear as soon as the engine is loaded, so you should then see the game bar right away"; a
  desktop build from `main` after #2118 still showed no game bar). The engine mark held its clip
  (2 s at least, up to 6 s) while the game loaded under it, and a desktop build loads from local
  files fast enough to finish before the mark ended, so the bar had already hidden. Now
  `BootSplashSequence` takes `engineReady` (`+layout.svelte`: `stateApp.loadingBarShown ||
  stateApp.loaded`) and cuts the engine tier (`LoaderRig`'s new `cut`): it fades out at once, or
  skips its turn if it has not started, and the shell then hands over as with no mark. Unchanged
  under the determinism flag (the marks still wait for `loaded` there). Verified locally with a
  stand-in `boot.json`: the game's bar is up from 0% to 100%, and the game mark plays at `loaded`;
  the cut itself is not exercised by that run, whose engine boot (~3.6 s, SwiftShader) outlasted
  the stand-in mark.

- 2026-12-10 — **Three loading stages, each with its own screen** (owner: the Invisible Wall bar
  is for the R2 connection only, the engine mark for the engine's start, and the game's own
  loading bar, authored per game, for everything the game loads; the owner picked "move the engine
  mark earlier" over a separate engine bar; branch `claude/project-thread-1t5nkt`; a runtime
  release on merge). Boot now runs: Invisible Wall bar → engine mark → the game's loading screen
  and bar → game mark → game.
  - **Invisible Wall bar** (`app.html`): no longer mirrors the game's progress (`progress()` and
    `whenDone()` are gone, and the percentage with them); its phase reads `Starting…` once the
    runtime bundle is in. It leaves when the engine mark starts.
  - **Engine mark** (`BootSplashSequence.svelte`, `LoaderRig.svelte`'s new `onstart`): plays as
    soon as it has drawn, once the layout mounts (R2 done), and lifts the shell as it does. The
    game boots and loads under it. The game mark waits for `gameReady` (`stateApp.loaded`, passed
    by `+layout.svelte`); hosts without it (the dev games) default to ready, as before. Under the
    determinism flag both marks still wait for `loaded`, as on `main`, so current-games compares
    every screen after the boot (the first run of this branch saw the marks' new timing in 15
    games' early screens).
  - **Game bar from the start** (`AssetsLoader.svelte`, `App.svelte`'s `loading` snippet,
    `game/bootAssets.ts`): the loader waits until `Game.svelte` names the boot screens' assets
    (`stateApp.bootAssetKeys`: null while choosing, undefined for none, a 10 s cap), loads those
    first and draws the boot screens (`bootView`: background scenes, the coded loading takeover,
    the Flow v2 containers shown at `load`) while the rest loads. At `preLoaded` the full tree
    replaces it, so a loading screen's rigs restart once. `bootAssetKeys` reads every string in
    the boot scenes and the component defs they place; a key it misses draws empty until the
    preloads are in. Fixture: `game/bootAssets.fixture.ts`. Off under the determinism flag
    (`__IE_DETERMINISM__`): the earlier boot screens shift the seeded randomness and frames, and
    current-games then saw every later screen differ (140 screens, 15 games).
  - **No press before loaded** (`Game.svelte`): with the shell gone early, the game canvas takes
    no pointer until `loaded`. Without an engine mark the shell keeps the 12-09 hand-over
    (`reveal()` at the game's bar, `done()` at `loaded`).
  - **Verified:** local production build (`PUBLIC_RGS_TRANSPORT=play4fun`) against the mock RGS,
    headless Chromium. No `_boot/boot.json`: shell up to the game's bar, bar to 100%, shell gone at
    `loaded`. With a stand-in `boot.json`: shell gone at 0.6 s as the engine mark starts, engine
    mark to ~5 s while the game loads under it, the game's bar ~5–8.5 s, game mark at `loaded`,
    then the game. Canvas `pointer-events: none` until `loaded`. `check:svelte` at baseline for
    `apps/lines`, `pixi-svelte`, `components-shared`. **Not verified:** a published game with its
    own loading screen and real marks (the container cannot reach `games.invisiblewall.org`).

- 2026-12-09 — **The game's own loading bar is seen, and counts the whole load** (owner: "I never
  see that loading bar in any game"; branch `claude/project-thread-1t5nkt`; a runtime release on
  merge). Measured before: the `app.html` cover stayed up until `stateApp.loaded`, the moment the
  bound `LoadingBar` hides (`{#if !loaded}`) and a `completeOnLoaded` screen swaps, so the bar
  drew only under the cover; and `AssetsLoader` counted only the second wave, so the bar sat at 0%
  through the preloads (every authored sheet, font, rig, symbol): ~5 s of a ~6 s load on
  `getting-hot`. The GPU warm-up itself already ran under the bar, before `loaded`.
  - **Progress** (`AssetsLoader.svelte`): both waves count, by asset, into the asset share (85%);
    the warm-up keeps the last 15%.
  - **Hand-over** (`LoadingBar.svelte`, `Game.svelte`, `app.html`): the bar sets
    `stateApp.loadingBarShown` two frames after it mounts; while the loading screen is the top
    screen that calls the shell's new `reveal()`, which makes the cover see-through but keeps it
    taking the pointer. `done()` still waits for `loaded`, so `whenDone` (the boot-splash marks)
    is unchanged. A game with no bar on its loading screen keeps the cover until `loaded`.
  - **No early continue** (`TapToContinue.svelte`): a tap or Space before `loaded` does nothing and
    the prompt waits for `loaded`; the cover used to make this impossible.
  - **Verified:** a local production build (`PUBLIC_RGS_TRANSPORT=play4fun`) against
    `scripts/mock-rgs-server.mjs`, headless Chromium (SwiftShader): cover see-through at 15%, the
    game's bar on screen 17% → 100% for ~2.5 s (warm-up ~1.5 s), cover removed at `loaded`.
    `check:svelte` at baseline for the three packages. **Not verified:** a published game's own
    loading screen (the container cannot reach `games.invisiblewall.org`); the no-doc sample draws
    its bar at the top-left corner over the base game, a sample-only layout left as it is.

- 2026-12-09 — **current-games: the harness taps a feature intro the game's Flow holds for a tap.**
  From the first 2026-12-09 republish on, `getting-hot` failed `current-games` on `main` and on
  every PR (#2108, #2110: `line-win: step 5 (spinUntilWin): not reached`, `featureIntro` on top,
  `idle: false`). The game's contract and seeded deal had not changed. The partner mock's deal
  reads only the seed, and the third seeded spin triggers the feature, on 12-04's snapshot too. That
  republish (snapshot `20261209T151127Z-9706`, and both after it) added a `featureIntro` and a
  `featureOutro` to the Hold and Win mode's Flow as `showContainer{awaitComplete}`, which only a tap
  releases. `spinUntilWin` tapped once per spin, so `line-win` waited 3600 frames behind the
  intro. `hold-and-win` and `jackpot` "passed" while capturing the intro on every screen and
  ran 7200 frames to their fallback (545 s and 333 s, from 45 s and 92 s).
  The harness now reads the snapshot's tap-held containers (`tapHeldScreens`, every graph's
  `showContainer{awaitComplete}` refs, as `awaitCompleteContainerIds`) and taps one as a player
  does. `spinUntilWin` always taps, and `step` / `until` tap with `tapHeld: true`, which the
  `holdAndWin` feature waits carry. Each screen is tapped once, at the 10-frame check after it
  shows. A game whose Flow holds nothing steps as before.
  - Played locally (this checkout's runtime on both sides, the two snapshots served as local
    fixtures): before the fix, 12-04's `line-win` captured the first collect on the respins board
    at frame 2000, and 12-09's stalled at frame 3980 behind `featureIntro`, as on CI. With the fix,
    12-09's `line-win` reaches the same collect at frame 1992. `hold-and-win` captures the intro as
    `hw-trigger`, then the respins board, and reaches its `superwin` total with no fallback.
    `jackpot` captures the `jackpotWin` banner on the respins board and reaches `epic`.
  - Guard: `play.fixture.mjs` (an intro tapped once and the win behind it reached, a stall without
    the hold known, a screen the Flow does not hold never tapped, `step` keeping its frame count,
    a Flow that holds nothing stepping in one call); planted mutations caught.
  - Harness only: no runtime change, no release. This PR's own `current-games` verdict fails by
    rule, because it edits the harness. `main` passes once it merges.
- 2026-12-07 — **Info pages Phase 6B, engine half: a captured feature picture is its rule's
  default** (same branch; a runtime release on merge). `infoManifest.ts` gives `resolveGameInfo`
  the feature-shot map it derives from the shipped info-shots index
  (`featureShotsFromIndex(bakedInfoShots())`), and the stock-asset walk (`stockAssets.ts`,
  `stockAssetData.ts`) reads the same map from the bundle. A bundle with no captured shot draws
  and loads as before. The whole story, what was run and what is not verified:
  [game-config.md](game-config.md), the 2026-12-07 Phase 6B entry.
- 2026-12-07 — **Info pages Phase 6A, engine half: a rule's picture can be an image file the game
  ships** (`{ kind: 'image', key }`; owner: screenshots of a feature beside its rule; branch
  `claude/fervent-feynman-frak4r`; a runtime release on merge). Plan, box numbers and the load
  rule: `docs/design/game-info-pages.md` §8.1. The launcher half (storage, upload, the `infoShots`
  exporter, bake, the `/config` picker) is in [game-config.md](game-config.md).
  - **Schema** (`game-config/src/gameInfo.ts`): the picture kind, `INFO_IMAGE_KEY` /
    `isInfoImageKey`, the limits (24 images, 1 MB, 1600 px), `gameInfoImageRefs` (shown blocks
    only), `unknownInfoImages(doc, keys)` and `InfoShotsIndex` / `normalizeInfoShotsIndex`.
    `infoPictureLayout` now reads the picture kind — an image with no stored size or side is large,
    above; symbol, art and no picture are medium, left as before.
  - **Ship chain, runtime end** (rule 8): `BakedBundle.infoShots` → `bakedInfoShots()` →
    `registerInfoShots(index, infoShotSrc)` (`apps/lines` `editor-scenes.ts`,
    `game/infoScreens.svelte.ts` `bindInfoShots`; registry `engine-layout/infoShots.ts`). A file's
    URL is `info-shots/<key>` under `srcBase()` — the runtime bundle's `assetBase`, else the
    build's own `assets/` — the base every shipped asset already resolves against.
  - **Load and draw.** Not in the boot load: `bindInfoShots` watches the info page on screen and
    requests its images once (`engine-layout/infoShotsLoad.ts`, mipmapped). From the end of the
    boot load each registered image has an empty `loadedAssets` texture of the file's size, so the
    coded page's and the card's `<Sprite contain>` hold the picture's room before the file lands.
    The coded `InfoOverlay` fits an image in `infoImageBox`; the built-in `infoRuleBlock` card is
    **unchanged** — an image is its symbol-key sprite's texture and `infoRuleBlockLayout` sizes the
    card's square box to the fitted image. A key the index lacks draws nothing and takes no room.
  - **A game with no image ships no index:** `bindInfoShots` then registers nothing and starts no
    effect. The stock-asset filter leaves an image's key out of its name walk (`w.png` or
    `freespins.png` is the project's own file, not the stock frame).
  - **Verified:** the lines dev game in runtime mode (the bundle and `info-shots/*` answered by
    the browser driver, the files held back until released), a 1280×720 PNG and a 400×300 WebP on
    two rules plus one key missing from the index, large/above (default), medium/left and
    small/right, at 1280×720, 844×390 and 412×860 (DPR 2), coded page; and the seeded authored
    rules screen at 1280×720. Every case: no `info-shots/` request before the page opened, both
    files requested on open and none on re-open; the slot empty at its size while the files were
    held; no heading or body pixel moved when they landed; the list scrolled to MALFUNCTION; the
    page's foot and landscape's right edge kept. A file that 404s: one console warning, its room
    left empty. A bundle with no `infoShots`: no request, the symbol picture as before. The baked
    path, by hand (a baked bundle carrying the index, the files under `static/assets/info-shots/`):
    both files answered from `assets/info-shots/` on open only.
    `check:info-figures` (whole chain), svelte-check at baseline, the stock-asset, hold-and-win
    template, republish and engine-game gates, `build --filter=lines...`, `check:runtime-bytes`.
  - **Not verified:** a real publish end to end (exporter → `deploy/info-shots/` → bundle → game)
    and a desktop build's own `pull` into `static/assets/info-shots/` — both need the launcher half
    live;
    a device; tablet by play; an authored screen on landscape / portrait by play (fixtures only);
    a hand-edited `infoRuleBlock` a project ships (it draws an image through the same `iconKey`,
    not played).

- 2026-12-07 — **The info page stops left of the landscape HUD's side column** (`info.theme.right`;
  owner: "make the landscape side column visible too"; branch `claude/fervent-feynman-frak4r`; a
  runtime release on merge — every game's LANDSCAPE info page gets narrower, the other three layouts
  draw what they drew). The AUTO SPIN / BET / TURBO column beside the board was under the page's
  92% dim. Figures, limit and how they were measured: [game-config.md](game-config.md) (default
  right 0 / 227 / 0 / 0); the rule: `docs/design/game-info-pages.md` §7.1 "The page's right edge".
  - **Coded `InfoOverlay`.** Lays out inside `[0, width − right]` of its box: title and page line
    centred on the page, rules list + scrollbar, paytable and paylines grids, close and ‹ ›; the
    dim ends at `infoPageEdgeX` (`engine-layout/infoPages.ts`). Positions and widths follow the
    page, type and button sizes stay the layout's. With right = 0 the edge is the window's own
    width and every expression reduces to what it was.
  - **Authored screens.** `<InfoScreens right>` (the game passes `infoManifest.theme.right`) clips
    a screen at the same edge — unless one of its controls is right of it
    (`infoScreenClearsRight`, `engine-layout/infoScreens.ts`): a landscape screen seeded before
    this has close and › at the window's right, so it is left whole and the column stays under it
    until it is re-seeded. New seeds centre title / page line / list on the page and hang close and
    › from the window's centre at the page's edge; the Scene Editor's seed call passes
    `info.theme.right`.
  - **Round lock unchanged.** Under an open page the column's AUTO SPIN and BET draw disabled and
    start nothing; TURBO toggles.
  - **Not covered:** an authored `hud_*` / flow HUD of another shape needs its own
    `info.theme.right` (and `bottom`); `/config` has no field for `right` yet (⏳ follow-up, another
    agent — a doc edited by hand or pasted is honoured meanwhile); a hand-authored screen whose art
    (not its controls) crosses the edge is cut there.
  - **Verified:** played on the dev game, stock config, at 844×390, 932×380 and 640×470: every
    drawn element of the column is right of the page's edge (8–9 px on screen = the 24 margin), the
    strip right of the edge is the same picture open as closed apart from the two disabled
    buttons, nothing the page adds reaches past the edge; › and close pressed with the mouse;
    rules scrolled to MALFUNCTION; paytable and paylines inside the page. AUTO SPIN / BET / TURBO
    pressed under the page: 0 bets, TURBO toggles; BET after close: 1 bet. Desktop 1280×720 against
    the 2026-12-04 screenshots: the page is the same (the clock and the background's sparkles
    differ). Seeded authored screens on 844×390: a new seed is clipped at the edge with the column
    clear, an old-style seed (controls at the window's right) is whole and closes.
    `check:info-figures`, svelte-check at baseline, `build --filter=lines...`,
    `check:runtime-bytes`. Not checked on a device, nor on tablet / portrait by play (right = 0
    there; covered by the fixtures and the desktop comparison).

- 2026-12-04 — **The info page's default foot is above the whole stock HUD** (owner: "make sure the
  bottom UI HUD is visible during these screens"; same branch; a runtime release on merge — every
  game without an authored `info.theme.bottom` gets a shorter info page). The default stopped the
  page above the button row, so the Balance / Win / Bet readouts sat under the 92% dim. Figures and
  how they were measured: [game-config.md](game-config.md) (278 / 297 / 362 / 714).
  - **Content gap.** `engine-layout` `infoListFootInset(height)` is now a 1% breathing gap for
    every layout (it was 9.5% / 5% stacked, to keep a rules list off the readouts and the top button
    row that rose into the page — nothing of the HUD does any more). The coded `InfoOverlay`'s
    grids and its rules list share one `contentBottom`; the seeds' lists use the same gap.
  - **Coded pages at the new foot.** Paytable and paylines scale into the room (with the dev game's ten
    symbols the paytable text is ~15% smaller on desktop and landscape and ~30% on portrait, the
    same on tablet); the rules list scrolls, its last block
    reached on every layout.
  - **Authored screens.** New seeds lay out against the new foot. A screen seeded at the old
    default is clipped at the new one live (`<InfoScreens>`): its list ends at the foot and still
    scrolls to the last rule, its title and buttons are above it (re-seed to lay the list out for
    the new height).
  - **Not covered:** landscape's AUTO SPIN / BET / TURBO column beside the board (no page bottom
    can clear it — closed 2026-12-07 above, by a right edge). On a window taller than the layout box the page stops
    higher than needed (the HUD is aligned to the window's foot, the page's box is centred):
    412×860 leaves ~73 px between the foot and the Win readout.
  - **Verified:** played on the dev game, stock config, the four layouts (1280×720, 844×390,
    1024×1024, 412×860 and 412×732): no HUD element along the bottom above the foot; rules scrolled
    to MALFUNCTION; no page text under the foot on paytable / paylines. The same with seeded
    authored screens, new seeds and seeds made at the old default. `check:info-figures`, svelte-check
    at baseline, `build --filter=lines...`, `check:runtime-bytes`. Not checked on a device.

- 2026-12-04 — **Info pages Phase 5, review fixes: no paid round starts under an info page; the
  HUD is not re-layered; default pictures and the bottom limit** (`docs/design/game-info-pages.md`
  §7.1, §7.2; same branch; a runtime release on merge). An independent review found the round lock
  only greyed buttons: rounds still started through autoplay, hold-to-spin, a parked respin's tap
  and three unguarded starters, and the guard regex-matched source so it could not see any of it.
  - **The lock is where rounds start** (§7.2). `utils-xstate`: the game actor refuses `BET` /
    `AUTO_BET` from idle while `isInfoOpen()`; `checkAutoSpinsCounter` ends a run under a page;
    `checkSpaceHold` chains no round under one. `utils-shared` `startSpinHold` refuses (no forced
    turbo, no zeroed counter). `state-shared`: `openInfoModal(name)` is the one body that opens
    PAYTABLE / INFO (coded `ButtonPayTable` / `ButtonGameRules`, the registered actions, a flow
    intent, the screenshot hook) and it ENDS a running auto spin — the round rolling finishes, none
    follows, none resumes on close; `armAutoSpins()` returns false and arms nothing under a page
    (its three callers — `AutoSpinsStartButton`, `registerHudMenus` `autoSpinStart`, the flow's
    `startAutoSpins` — broadcast nothing; `autoSpinStart` also reads disabled).
    `components-ui-html` `commitSelectedBetMode(broadcast)` is now the ONE buy commit
    (`BuyBonusConfirm` and the flow's `commitBuyBonus` had two copies) and arms no stake under a
    page. `apps/lines` `infoRoundLock.ts`: `infoLocksIntent` (the `wager` gate's rule) and
    `tapReleasesParkedRespin` — a parked Manual respin's tap-anywhere `<PressToContinue>` is not
    mounted under a page, so the respin stays parked and the page takes its taps. A round already
    paid for plays on (free spins, respins, STOP).
  - **Guard:** `packages/utils-xstate/infoRoundLock.fixture.mjs` replaces
    `scripts/verify-info-round-lock.mts` (`pnpm check:info-round-lock`, chained from
    `check:game-info`; also discovered by `check:all`). 18 checks through the real game actor,
    machines, spin press, hold, autoplay arming, buy commit and intent lock, counting bet requests.
    Each guard was removed in turn and the fixture failed every time.
  - **The HUD is not lifted any more.** An authored screen is clipped at the page's foot (the entry
    below), so the bar under it is visible and pressable as it stands; the lift over
    `LAYER_BAND_TOP` covered only the coded `<UI>` (not authored `hud_*` screens or a flow's HUD
    containers) and painted the corners and the menu drawer over the screen's title and ‹ / ›.
    `hudZIndexEffective` is back to its menu-drawer lift alone. Open: the drawer opened while a page
    is up is under the page above the foot — as it always was under the coded page.
  - **`game-config` `gameInfo.ts`:** when the scatter is the trigger only SCATTER pictures it
    (AWARD / RETRIGGER repeated it); the free spins trigger, expanding / growing wild and POTS
    pictures no longer depend on the in-play set (a pot token is on no strip, and the set is narrower
    under a spins mode or a server declaration — their `icon` was unconditional before pictures).
    The bottom limit is per layout (`infoPageBottomMax`: half the box, at most 900 ⇒ 540 on desktop
    / landscape) and `infoPageBottom(bottom, kind, height?)` clamps what every surface reads; the
    normalizer clamps `backgroundAlpha` 0–1 (the seed too); an unusable stored picture falls back
    to the old `icon`; `gameInfoArtRefs` / `gameInfoPictureSymbols` list only pictures the pages
    show (not a hidden block's or page's, nor an override no block answers) and now take the whole
    doc; the unknown-symbol warning uses an own-property check.
  - **The built-in defs import their own package only, again.** The first Phase 5 pass gave
    `engine-layout` `infoPages.ts` a value import of `game-config`, and `builtinComponents.ts` reads
    the `infoRuleBlock` card's geometry from that file, so the current-games harness could no longer
    read this engine's built-ins from a bare checkout of its commit (`republish.fixture.mjs`: "Cannot
    find package 'game-config'") — every game published on it would have been an error in the
    republish plan. The geometry constants moved to the leaf `infoRuleCard.ts` (no imports), which
    `builtinComponents.ts` imports; `infoPages.ts` re-exports it. It was missed because the first
    pass did not run `check:all`; `republish.fixture.mjs` is the guard.
  - **Verified:** `check:info-figures` (whole chain), `check:engine-game`, stock-asset coverage +
    fixture, `test-hold-and-win-template`, svelte-check at baseline (components-ui-html,
    components-ui-pixi — one error fewer, baseline lowered —, engine-layout, apps/lines,
    launcher-api), `build --filter=lines...`. `check:all`: 865 of 870 before the built-ins fix; the
    republish fixture passes with it, and the other four (`tools/fx-spike` `baked-runtime` and
    `nine-slice-parity`, `tools/rigger-spike` `rig-3d-stage-browser` and
    `rig-control-shapes-browser`) fail the same way on a clean checkout of `origin/main` in the
    agent sandbox (headless Chrome rendering), so they are not this branch's. Played
    on the dev game (book mock, temporary config with a raised bottom and authored info screens;
    desktop 1280×720, portrait 412×860) on three HUD paths — coded, an authored `hud_main`, and the
    reference flow driving the HUD (`?flowV2=lines`): every HUD button under the foot is hit by its
    own press and none by the screen's; Space, a held Space and each bar button under a page placed
    0 bets; a held Space chained 2 rounds and stopped at the page; one Space after close placed 1.
    Autoplay started from the menu, a page opened after 2 rounds: 0 further rounds in 15 s and 0
    after close. Not checked on a device; a Manual respin parked under a page was not played (the
    fixture covers the rule, not the mount).

- 2026-12-04 — **Authored info screens stop at the page's foot, live** (game-info-pages Phase 5
  follow-up, `docs/design/game-info-pages.md` §7.1 "Runtime"; same branch; a runtime release on
  merge). The first pass applied `info.theme.bottom` only in the seed, and pinned the seed's dim to
  the WINDOW's foot, so a rule straddled the page's edge and ran under the HUD band, and on a phone
  taller than the layout box the dim sat lower than the coded page's.
  - **One foot line.** `engine-layout` `infoPages.ts` `infoPageFootY(canvasHeight, standard,
    bottom)` is the window y where the page stops (the standard box is centred in the window, so it
    is not the window's foot); the coded `InfoOverlay` and `<InfoScreens>` both read it.
    `<InfoScreens bottom>` (the game passes `infoManifest.theme.bottom`, read only while a screen is
    up) masks the screen there on the current `layoutKind()` — dim, cards, buttons, and presses —
    whatever height the screen was authored for.
  - **A scroll list ends at the foot.** `<InfoScreens>` hands the line down as a floor
    (`viewFloorContext.ts`); a `<Repeater>` scroll viewport that would cross it ends there
    (`clampRepeaterView`: mask, scroll surface, range and thumb), keeping its place and top, so the
    last item is reached. It reads its room off the live transform (`ViewFloorProbe.svelte`, one
    matrix read a frame, only under a floor). No floor ⇒ the repeater is as it was.
  - **A viewport per layout.** A layout's `overrides[layout].width` / `height` on a repeater are its
    scroll viewport's on that layout (`repeaterViewportSize`, read by `<Repeater>` and the editor
    canvas); none ⇒ `scroll`'s own, as before.
  - **Seeds from the foot, per layout.** `defaultInfoPageScene(section, theme, profile)` lays each
    layout of the project's profile out between the top of its box and the page's foot there: title,
    page line and list hang from the top, and the list (hung by its top) ends above the foot by the
    coded rules page's inset (`infoListFootInset`, shared with `InfoOverlay`). A stacked layout's
    ‹ / › are a row above the list, either side of the page line (they were under it, where a
    raised foot hid them); the others keep them at the window's edges, level with the list. The dim
    covers the window and the clip cuts it. So only the list reaches the foot, and a foot raised
    after seeding shortens the list and hides nothing else.
  - **Heading colour.** `infoPageColours(theme)` (title ⇒ the accent, heading ⇒ the title) is read
    by `InfoOverlay`, the `infoBlocks:*` feed, the seeds' title and the editor's sample list, so the
    `infoRuleBlock` card's headings follow `titleColor` (then `accentColor`) when the config sets no
    `headingColor`, as the coded page's always did.
  - **A hand-picked symbol picture survives stock pruning.** `game-config`
    `gameInfoPictureSymbols(doc)` lists the symbols `info` names as pictures; `stockAssets.ts`
    `collectSymbolNames` keeps the `static` art of one the board never deals (the art the info page
    draws). Fixture: `stockAssets.fixture.ts` §11.
  - **CI:** the round-lock guard left `engine-game/fixtures/` — the package has no Node types and
    svelte-check reads its fixtures, so its `node:` imports had put `packages/engine-game` three
    errors over the baseline. (Where it lives now: the review-fix entry above.)
  - **Verified:** `check:info-figures` (incl. `check:info-screens`: the foot, the clamp, the seeds on
    every default layout with default and raised bottoms, a custom profile), `check:engine-game`,
    stock-asset coverage + fixture, `test-hold-and-win-template`, svelte-check at baseline
    (engine-layout, components-ui-pixi, engine-game, apps/lines, launcher-api), `build
    --filter=lines...`. Rendered on the dev game (book mock, temporary config with raised bottoms and
    authored screens, desktop 1280×720 and portrait 412×860): screens seeded BEFORE the bottom was
    raised and seeded after — in both the screen stops at the coded page's line, nothing draws or
    takes a press under it, and the last rule, payline and paytable row scroll fully into view; the
    coded page with the same config draws where it did. Not checked on a device.
  - **Open:** a foot LOWERED after seeding leaves the seeded list at its old, shorter height (the
    author re-seeds; Properties has no control for a scroll viewport); a foot raised past a
    non-stacked layout's ‹ / › (mid-list at the window's edges) clips them; the editor canvas shows
    the dim over the whole frame, with no line for the page's foot; landscape and tablet are
    covered by the fixture only.
- 2026-12-04 — **Game info pages Phase 5, engine half: pictures per rule, authored page height
  with the HUD visible and round starts locked, authored colours** (`docs/design/game-info-pages.md`
  §7; branch `claude/fervent-feynman-frak4r`; a runtime release on merge). Schema in
  [game-config.md](game-config.md).
  - **Coded `InfoOverlay`:** stops at `infoPageBottom(theme.bottom, layoutKind())` (a doc
    without it takes `game-config` `INFO_PAGE_DEFAULT_BOTTOM` — at first the old `BAR_BASE` + 24,
    since raised above the whole HUD, the entry at the top), dims in `theme.backgroundColor` / `backgroundAlpha`, draws rule headings in
    `headingColor` (else the title colour), and draws each block's picture — a symbol's static art
    (sprite or rig, the old icon path) or an atlas region (`<Sprite key=<manifest>::<region>
    fallbackKey=<region>>`, the editor-art lookup) — at small / medium / large, left / right / above.
    Paytable and paylines unchanged. Generated blocks now carry default pictures (intended).
  - **Round starts locked while an info page is open, and the HUD under an authored screen:**
    both reworked in the review-fix entry above (`docs/design/game-info-pages.md` §7.2).
  - **Seeds and the card:** `defaultInfoPageScene` draws its backdrop in the theme's background
    colour / opacity (its place and the page's foot: the follow-up above).
    `infoRuleBlock` now draws a medium picture on the LEFT (it was a right-hand column) and moves it
    per block through value bindings on `pictureX` / `pictureY` / `pictureScale` / `textX` /
    `textY` and a new `style.wordWrapWidth` param binding (`LayoutNodeView` + the editor's
    `EditorTextLayer`; absent ⇒ unchanged); `pictureFrame` binds the sprite's `region` for an atlas
    picture. `infoBlockItems` computes them (`infoRuleBlockLayout`) and passes the theme's heading
    colour.
  - **Rule 8:** `editorArtExport` ships the sheet of every `art` picture (`gameInfoArtRefs`);
    `check:game-info-art` (chained into `check:game-info`) runs the real exporter over an in-memory
    R2; `stockAssets.fixture.ts` pins that the boot keeps the sheet a config picture names.
  - Gates: `check:info-figures` (game-info + info-screens + harvest + config + art),
    `check-stock-asset-coverage`, `test-hold-and-win-template`, `check:engine-game` 13/13,
    `check:svelte` at baseline for engine-layout / components-ui-pixi / lines / launcher-api.

- 2026-12-04 — **current-games: "Re-run failed jobs" no longer renders from the aborted plan.**
  Run 47296821982 attempt 2 (PR #2059): `build` had failed in attempt 1 and still uploaded its
  ~1.9 KB aborted plan (`{ aborted, games: [] }`, no `units`); the re-run's build uploaded a second
  `current-games-plan` beside it, `download-artifact` by name took the stale one, and every shard
  died on `TypeError: units is not iterable` (`unitsForShard`). Every upload a re-run can repeat
  (`current-games-runtimes`, `-plan`, `-gates`, `-part-<n>`; prepare and the reports already did)
  now sets `overwrite: true`, so a run holds one artifact per name, the latest attempt's. Not a
  per-attempt name: a re-run of only the failed renders must still find the plan an earlier
  attempt's successful build made. `run.mjs` `readPlan()` stops a render handed a plan without a
  `units` array with the reason (the aborted plan's own, or "no render units … re-run the whole
  workflow"); the compare still reports an aborted plan as before. Guard:
  `scripts/current-games/artifacts.fixture.mjs` (every upload overwrites; both stale-plan cases).
  Proved on CI, run 47305068623 (a temporary commit, since reverted, aborted the plan on attempt 1
  only): attempt 1 left the aborted 1,900-byte plan; "Re-run failed jobs" replaced it, every shard
  downloaded attempt 2's 31,755-byte plan, all 10 rendered and the report passed.
  Harness only: no runtime change, no release; this PR's own `current-games` verdict fails by rule
  (it edits the harness).
- 2026-12-04 — **Force outcome: symbol wins, big wins, search, foldable groups.** New mock token
  `symbol:<S>:<n>` (lines / ways / cluster / scatter and book mocks, `scripts/mock-force.mjs`): the
  base spin pays symbol S for n of a kind — along the first payline, one per reel for ways, a snake
  of n connected cells for cluster, n anywhere for pay-anywhere — every other S, wild and trigger
  replaced first (`boardWithSymbolWin`). The menu offers each paying count of each symbol in the
  game's paytable (cluster and pay-anywhere from their minimum size; `symbolWinEntries`). The window
  adds a **Big wins** group from the game's own big-win tiers (`activeBigTiers`, as `win:<threshold>`),
  names symbols the way `/config` does (`serverSymbolNames`), and has a search box (every word must
  match a chip's label, token or group) and a fold per group (remembered per browser).
  `check:debug-force`: every slot model deals the symbol win it was asked for, an authored sparse
  cluster table on a stepped board included.
- 2026-12-04 — **The "Force outcome" window in every online game, for authors** (branch
  `claude/dreamy-bohr-yam4em`). Online games run the shared runtime, which is a player build, so
  the window was compiled out of all of them. Each runtime release now also carries its **debug
  twin** (the same commit built with `PUBLIC_IE_DEBUG=1`) as `_debug/`, and the test server sends
  an authoring boot (`ie_authoring=1`, every launcher link) there; players load the release's own
  files, unchanged (`check:runtime-bytes`). Serving and release detail: [infra](infra.md). The
  window itself is now see-through (blurred, translucent backdrop, shadowed text so it reads over
  any art) and folds to its title bar with the chevron (remembered per browser); `` ` `` still
  shows and hides it.
- 2026-12-03 — **In-game "Force outcome" debug window** (branch `claude/dreamy-bohr-yam4em`). A
  debug build of `apps/lines` (dev, or a `PUBLIC_IE_DEBUG=1` publish) toggles it with the key left
  of 1 (`` ` `` on US, `\` on IT), or from the DEBUG menu (RGS → Force outcome). It lists every win
  and bonus the game's mock can deal, grouped (Wins / Bonus / Jackpots / Specials / Board / Wheel /
  Overlay); chips combine, a free-text box takes raw tokens, and **Arm** holds the force for the
  session's next round (**Arm & spin** also starts it). The list comes from the mock, so the window
  knows no grammar of its own.
  - **Mock side** (`scripts/mock-force.mjs`): every mock answers `GET …/forces?sid=` (the menu +
    what is held) and `POST …/force?sid=&beat=<spec>` (held for the next round, `beat=` clears). New
    grammar on the lines / ways / cluster / scatter and book mocks: `win:<x>` (base spin pays ≥ x ×
    stake), `feature`, `retrigger`, `wilds`, `bigwin` (book). Match-3 holds `<multiple>`; Hold and
    Win, the partner wire and the pots overlay list the forces they already took
    (`forceMenu()`, candidates kept where their `parseForce` accepts them). The pots overlay splits
    a held beat between itself and its host.
  - **Safety:** the window is compiled out of a player build (`__IE_DEBUG__`), and a mock honours a
    force only with `allowForce` — the test server sets it on the authoring twin and standalone
    builds, never on a runtime game's player channel (`makeMock.mjs`; it now also passes it to the
    plain lines and book mocks). A real RGS has no `…/forces` route: the window says so.
  - `rgsLocation.ts` (new, debug-only): `rgsSiblingUrl`, the routes beside `…/rgs/engine`, found
    the way the facade's private `rgsLocation` finds the endpoint. Deliberately not shared with
    the facade: moving its helpers out changed every runtime's bytes for no change in behaviour.
    The runtimes stay byte-identical (`check:runtime-bytes`), so this needs no runtime release.
  - **Not covered:** the platform jackpot's forced hit (`play.context`), and an "Arm & spin" on a
    kind with no spin (match-3 swaps, arcade): arm there, then play.
  - **Verified:** `check:debug-force` (new, 97 checks across every mock kind, the player-channel
    refusal and the overlay split); `check:freespins`, `holdandwin*`, `pots-overlay`, `match3-wire`,
    `lines-parity`, `wild-rewrite`, `resume`, `connection`, `win-x`, `win-boost`, `mock-wire`, `rgs`,
    `bonus-modes`, `spins-modes`, `respin-modes`, `ways`/`cluster`/`scatter`, `stake`, `buy-cost`,
    `book-preset`, `undefined-names`, `test-server-caching` green; `check:svelte --only apps/lines`
    at baseline; the lines dev game against the local mock in Chromium: `` ` `` opens the window,
    `Win ≥ 120×` dealt a 120× MAX WIN, `Free spins` entered the feature.

- 2026-12-01 — **Game info pages: code-review fixes** (branch `claude/fervent-feynman-frak4r`;
  [design](../design/game-info-pages.md)). A **runtime change** (runtime bytes re-recorded).
  - **INFO opens on GAME RULES `1 / 2` again.** `resolveGameInfo`'s default page order is paytable →
    rules → the author's rules pages → paylines (it was paytable → paylines → rules, so INFO opened
    on `2 / 2`). `infoStartPage` is gone: each button opens on its first page. `clampInfoPage` /
    `infoPageAt` are the one clamped cursor, read by `InfoOverlay` (page, indicator, arrows) and
    `Game.svelte`'s authored-screen pick, which had no fallback. `scripts/screenshot-info.mjs`
    (wrong since before Phase 2: `paylines` at page 0) shoots rules at 0, paylines at 1.
  - **`apps/lines` `infoManifest.ts`** passes `waysCount: activeWaysCount()`, so WAYS states the
    RGS-reconciled grid's count, as the paytable's per-way stake does.
  - **Dead code:** `infoRulesWithFigures`, `InfoRuleOptions`, `InfoFreeSpinsTrigger`,
    `InfoRuleFigures` and `freeSpinsFigure` deleted from `uiText.ts`; `check:info-figures` §3 and
    `check:game-info` §2 now assert the legacy copy blocks on a lines doc through `resolveGameInfo`
    (fixed expected blocks, cross-checked once against the deleted function's output).
  - **Existing components unchanged again:** `infoPageIndicator` left `ENGINE_PARAM_CATALOG` for its
    own `INFO_PAGE_PARAM_CATALOG` (it had appended an option to `hudReadout` / `textBox` /
    `freeSpinCounter` / `infoBar`'s `source`); the three info cards are `capability: 'board'`;
    `PART_NEEDS.PaylineGrid: none`. `test-hold-and-win-template.mjs` and
    `check-stock-asset-coverage.mjs` green (detail in [editor.md](editor.md)).
  - `<InfoScreens>`' `zIndex` doc says what it is (a sibling z inside the overlay's
    `LAYER_BAND_TOP` container, after the overlay). `Repeater.svelte`'s `measured` is `$derived`.
  - **Verified:** `pnpm check:info-figures` (chains `check:game-info`, `check:info-screens`, the
    launcher's `check:game-info-harvest` / `check:game-info-config`), `check:svelte --only` launcher,
    lines, engine-layout, components-ui-pixi at baseline, eslint + prettier on the changed files,
    `pnpm build --filter=lines...`; the lines dev game's INFO page shot at 1280×720 and 412×860.

- 2026-12-01 — **Authored info page screens** (game-info-pages Phase 4,
  [design §4](../design/game-info-pages.md#4-scene-editor--info-screens); branch
  `claude/fervent-feynman-frak4r`). A **runtime change** (runtime bytes re-recorded).
  - **One page sequencing.** `engine-layout` `infoPages.ts` (`infoModalOf`, `infoPagesFor`,
    `infoStartPage` — replaced by `clampInfoPage` / `infoPageAt` in the review fixes above —,
    `stepInfoPage`, `infoBlockHeading`) is what `InfoOverlay` now pages with, and
    what the game reads. The overlay takes `bind:page` and `authored` (page ids drawn by a screen; it
    fades out on those only). `apps/lines` `infoScreens.svelte.ts` holds the one cursor
    (`infoPager`); the `infoPrev` / `infoNext` actions step it; `close` is `registerHudMenus`'.
  - **`<InfoScreens>`** (top band, after the overlay) mounts the `infoPage` screen of the page on
    screen, keyed by screen; `Game.svelte` reserves every `infoPage` screen from the generic mount.
    With none authored `infoScreen` is never computed and `authored` is empty: the overlay runs as
    before.
  - **Sources and cards.** `registerInfoScreenSources` registers `infoPaytable`, `infoPaylines`, the
    `infoBlocks:<page>` family (`registerRepeaterSourceFamily`, new in `registerRepeaterSources.ts`;
    an exact name wins) and `infoPageIndicator`, all from `infoManifest`, translated and bet-reactive,
    and the three cards as built-ins (also in `RUNTIME_BUILTIN_COMPONENTS`). The `PaylineGrid` bound
    part (`PaylineGridPart.svelte`, `paylineGrid.ts`) draws a line fitted to its box.
  - **Repeater** gains `scroll` (mask, wheel / drag surface behind the items, thumb; an item with no
    press is inert inside it so the wheel reaches the surface — found in the render check: a card's
    whole-instance press target ate the wheel) and `layout.measure` (column stacked by `MeasuredBox`
    heights). Both absent ⇒ the unchanged render path.
  - **Verified:** `check:game-info` (with `check:info-screens`), `check:info-figures`,
    `check:svelte --only` engine-layout / components-ui-pixi / components-ui-html / apps/lines at
    baseline, `pnpm build --filter=lines...`, launcher build. Lines dev game on the book mock, 1280×720
    and 412×860 at DPR 2, with a temporary doc of the three seeds (serif font, teal titles, project
    defaults recolouring the cards): PAYTABLE and INFO open their screens, ‹ / › step pages (greyed at
    the ends), ✕ closes, the rules list scrolls by wheel and drag with a thumb, the MAX WIN figure is
    appended to its heading. The fixture was reverted.
  - **Left:** an author cannot set `scroll` / `measure` from Properties yet; the cards don't take
    the theme font automatically (design §4 "Seeds").
- 2026-12-01 — **The coded info screen renders the generated info pages** (game-info-pages Phase 2,
  [game-info-pages](../design/game-info-pages.md); branch `claude/fervent-feynman-frak4r`). A
  **runtime change**: runtime bytes move, and every online game gets it from the release on merge.
  - **Storage in the core.** `normalizeGameConfigDoc` keeps `GameConfigDoc.info`
    (`normalizeGameInfoConfig`) and `validateGameConfigDoc` includes `validateGameInfo`, so the
    runtime reads the author's overrides and a hidden required rule is a save error through the
    ordinary `gameConfigErrors`. The launcher-only carry (`withGameInfo`) is gone;
    `gameConfigStorage.ts` is back to its pre-Phase-1 shape. `bookOfMigration.ts` carries `info`
    (via the normalizer) and the Testing block (`withTesting`) through a migration — it dropped both
    before (`check:book-of-migration` pins it).
  - **One copy of the old rules text.** `engine-layout` `uiText.ts` builds `UI_INFO_RULES` and its
    siblings from `game-config`'s `LEGACY_INFO_COPY`; `collectUiTextStrings` output is unchanged
    (`verify-bet-mode-localization`, `check:info-figures` green). The gate's copy-equality pairs
    went with the duplicate; the page titles and BET unit stay pinned to `UI_TEXT`.
    `infoRulesWithFigures` is no longer called by the runtime (deleted by the review fixes above;
    the parity gate pins fixed expected blocks).
  - **`apps/lines` `infoManifest.ts`** builds `sections` and `theme` from
    `resolveGameInfo(doc, ctx)` with the real gates (`jurisdiction.displayRTP` /
    `disabledBuyFeature`, `stateOperator.show*`, the operator bet range and credit value, the i18n
    number formatter), the symbols the board deals (`activePaytableInputs`, so a spins bonus mode
    and the server's declared set count) and the paylines it plays (`getPaylines()`, so LINE WINS
    states the server's line count). `symbols` adds every block `icon` and skips a symbol with no
    static sprite or rig. `InfoManifest.rules` is replaced by `sections`
    (`InfoSection` / `InfoBlock`, `components-ui-pixi` `types.ts`).
  - **`InfoOverlay.svelte`.** Pages are the sections in their resolved order: PAYTABLE opens the
    paytable page(s), INFO every other page (this entry's order put PAYLINES before the rules, so
    INFO opened on "2 / 2"; the review fixes above restored GAME RULES first, `1 / 2`). A button whose pages are all hidden opens the other's. A non-lines game no longer gets
    an empty PAYLINES page. The rules page lays blocks top to bottom at a fixed size from the page
    width (never the block count), wraps them and positions each from its Text's measured height
    (`onresize`), draws a block's `icon` (the paytable's static icon) at its left, and scrolls when
    it overflows — mouse wheel, drag/touch, a mask over the content box, a scrollbar thumb. The
    scroll surface is interactive only while the page overflows. The viewport stops above the
    bar's readouts (landscape) and its top button row (stacked). `info.theme` sets font and
    colours. `?screenshotLines=1` adds `__info.scroll(y)` / `__info.scrollMax()`. Paytable and
    paylines pages are drawn as before.
  - **Verified:** `check:game-info`, `check:info-figures`, `check:book-of-migration`,
    `check:engine-game`, every `game-config` fixture, `check:undefined-names`,
    `check:svelte --only packages/components-ui-pixi,apps/lines,packages/engine-layout` at baseline,
    eslint (the overlay's `require-each-key` suppression goes 4 → 3), `pnpm build --filter=lines...`.
    Booted the lines dev game on the book mock at 1280×720 and 412×860 (DPR 2): the default config,
    a long one (free-spins award table, buy, ante, every operator figure through `?host=`, a reworded
    wild, an icon on MALFUNCTION, a custom ABOUT block with an icon, a blue theme), and the same
    config as ways and as cluster. Wheel and drag both scroll, and the mask clips at the viewport.
  - **Left:** an INFO press while a `tapToContinue` mask is up cannot reach the scroll surface (the
    mask sits above the top band; it cannot be opened then anyway). The cluster rules showed no
    TUMBLE block for a cluster config with no `cascade` set; that is the Phase 1 generator's call
    (`resolveCascade`), not checked here.

- 2026-11-29 — **KTX2 twins of shared pages are padded, not floored, and big pages ship at full
  size** (owner: "Pad pages"; [salmons-performance](../design/salmons-performance.md) §5; branch
  `claude/ktx2-pad-pages`). Measured why project art looked worse than stock art when compressed:
  the UASTC q1 encode costs 41–44 dB on its own (a higher level buys ~0.5 dB, rejected), but 22 of
  `test6`'s 47 shared pages were floored by 1–3 px to whole 4×4 blocks with every descriptor
  rescaled onto them, i.e. resampled, and its 4096² page was downscaled to 3316² for the encoder's
  ~12 Mpix cap. Now (`KTX2_ENCODER_REVISION` 4):
  - `ktx2Dimensions.ts` `targetSize` pads every page to whole blocks and downscales only a side
    over 4096. The padding repeats the last column and row (`ktx2Encode.ts` `decodeToTarget`), so a
    frame flush with the edge, drawn upscaled, blends with its own edge as the WebP clamps.
  - A page over the cap is encoded in bands of block rows (`encodeBands`) and `ktx2Stitch.ts` joins
    the bands' UASTC blocks into one KTX2 (blocks byte-identical to a whole encode, measured). One
    texture, so no consumer's frame lookup changes; splitting into textures would break any frame
    across the seam, a standalone image and a font page. 4096² page: 6.1 s, 593 MB peak RSS, 1.9 MB
    (was 4.4 s, 567 MB, 1.3 MB at 3316²).
  - `SharedPage`/`TierPage` carry the twin's content size (`ktx2ContentWidth/Height`, `ktx2Scale`).
    Sheet twins (`sheetOnPage`), rig `.ktx2.atlas` files (`rewriteAtlasForKtx2`, both the store
    and per-bundle paths), tier sheets and atlases keep source coords and declare the padded size;
    only a downscaled content rescales. A standalone image records `ktx2Frame` (and `ktx2Resolution`
    whenever it was downscaled, no longer only once a tier knew the source); the runtime frames the
    twin's texture to it (`editor-scenes.ts` `imageSrc` → `pixi-svelte` `Asset.frame` →
    `assetLoad.ts`).
  - Twins are named `<hash>.r4.pm.ktx2` (`ktx2Alpha.ts` `twinFileName`): a twin descriptor keeps its
    name across a revision and `deploy/` is cached a minute, so an old descriptor could otherwise
    meet a new texture (on the 4096² page, wholly wrong art); now it meets its own twin or a 404 and
    the WebP fallback.
  - Fonts use `noDownscale` (was `pad`); stock twins re-written (`check-stock-ktx2.mjs --write`):
    16 of 23 byte-identical, 7 differ only in their edge-repeat padding.

  **Measured** texel for texel (each page's shipped WebP encoded with `main`'s encoder, which
  reproduces the shipped twin, and with this one; transcoded with Pixi's libktx to BC7 and ASTC
  4×4, uploaded compressed in headless Chromium, drawn source-sized as a frame samples it, LINEAR,
  against the WebP premultiplied; PSNR over premultiplied RGBA, worst channel, pixels over 20/255):

  | pages | BC7 before → after: PSNR min / median, worst, max % > 20 | ASTC after |
  | --- | --- | --- |
  | `test6`, 4 largest + 4 floored | 32.8 / 43.0 dB, 170, 3.67 % → 38.9 / 44.7 dB, 86, 0.49 % | 39.0 / 44.9 dB, 86, 0.47 % |
  | Salmons, 7 pages | 31.7 / 42.1 dB, 188, 4.07 % → 41.5 / 42.5 dB, 77, 0.39 % | 41.8 / 42.7 dB, 76, 0.36 % |
  | stock, 23 pages (already padded) | 36.8 / 45.4 dB, 157, 1.04 % (unchanged) | 36.2 / 44.7 dB |

  Per page (BC7): `test6` 4096² 36.7 → 46.2, 4096×2048 44.0 (same twin), 3250×2048 42.6 → 45.9,
  2048² 43.3 (same), 1934×1612 43.7 → 45.3, 1903×1470 32.8 → 38.9, 1984×959 39.9 → 41.1, 1903×768
  46.7 → 47.2; Salmons 1882×1027 31.7 → 41.5, 1938×386 32.8 → 42.5, 772×138 40.4 → 41.8, the four
  exact-size pages unchanged (42.1–48.3). ASTC is within 0.4 dB of BC7 on every page. `test6`'s
  1903×1470 page is the one under the 42–44 dB target: what remains is the UASTC q1 encode itself
  at the page's own size. **In game:** `test6`'s published snapshot with its twins rebuilt by this
  encoder (the real `sheetOnPage` and the same atlas rewrite), `sample-play.mjs` at 1280×720, the
  compressed tier against the RGBA tier: 32.5–33.5 dB, worst 129–142, 2.2–3.1 % over 20 →
  41.0–42.0 dB, worst 52–64, 0.05 %; money and HUD checks pass, no errors. The RGBA tier is
  byte-identical to `main` on every screen (the WebP pages are unchanged).
  Guards: `pnpm --filter launcher-api check:ktx2-padded-pages` (new: the real `PageStore`, rig
  export and encoder over an in-memory R2; the twin read back through the runtime's own libktx:
  an odd-sized page's texels, last column and padding, its sheet, atlas and image; a two-band
  4096×2800 page on both sides of the seam; a downscaled wide page and a tall image),
  `check:ktx2-alignment` (36: padding, a 14,000-case sweep, the bands and the join),
  `check:ktx2-premultiplied`, `check:stock-ktx2`, `sheetOnPage.fixture.ts`,
  `pixi-svelte` `assetLoad.fixture.ts` (new), `check:resolution-tiers`, `check:font-ktx2`.
  **Rollout:** every project re-encodes its twins at its next assemble (authoring boot, bake or ☁
  Publish); like the revision 3 bump, a big project's first assemble outruns the client's budget
  (`test6`: 47 pages at 1–6 s each), so re-bake the active projects right after the launcher
  deploys. A published snapshot keeps its revision 3 twins until it is republished. Needs a
  **runtime release** (automatic on merge) for `ktx2Frame`; a game on an older runtime draws a
  padded image twin up to 3 px larger (its repeated edge).

- 2026-11-29 — **A desktop whose GPU takes BC7 or ASTC loads the KTX2 art** (owner: "Compressed
  textures on desktop next"; [salmons-performance](../design/salmons-performance.md) §5; branch
  `claude/desktop-ktx2-bc7`). `pixi-svelte` `deviceClass.ts` `textureTier` decides the art once,
  after the class: `?quality=` pin, then a phone or ≤ 4 GB (KTX2, unchanged), then a touch-first
  desktop (an arcade cabinet by the 2026-11-12 rule: uncompressed, unchanged), then the GPU from
  one shared 1×1 context (`gpuSupport`): ASTC on an Apple GPU or without BC7, else BC7 → KTX2; a
  software renderer (SwiftShader, llvmpipe), no BC7/ASTC (a D3D10-class GPU: UASTC → BC3 would
  band at the same 8 bpp) or no WebGL → uncompressed. `?perf=1`'s device block names the reason
  (`textures`). `ktx2TranscodeTarget.ts` keeps BC7 on a `desktop-bc7` page that also reports
  ASTC (a driver may only emulate it), and on a desktop tier whose Pixi format list (WebGL ∩
  WebGPU) holds neither BC7 nor ASTC it fails the `.ktx2` loads before the transcoder is fetched, so
  each loads its WebP/PNG twin (`ktx2Fallbacks` names why) rather than transcoding to ETC2/RGBA8.
  **Why desktop had been excluded:** quality, not memory or platform — the original tier kept
  desktop/arcade on the "best quality" pages, and the 2026-11-03 audit (below) measured the UASTC
  q1 twins at PSNR 34–38 dB against the WebP. The owner took that trade for the memory; cabinets
  keep the pristine pages, and the lever if a desktop shows the loss is the encoder
  (`uastcLDRQualityLevel`, then `KTX2_ENCODER_REVISION`). **Measured** (headless Chromium,
  SwiftShader, ASTC hidden so it transcodes to BC7 as an Intel/NVIDIA/AMD desktop does; RGBA = the
  same build at its default):
  - GPU texture memory at idle: `cg-lines` 119.6 MB `bgra8` → 28.9 MB `bc7` + 4.4 MB `bgra8`
    (−72 %); `cg-match3` 95.9 → 23.1 + 3.7 MB (−72 %); no fallbacks. Salmons' seven published
    pages: 23.1 MB RGBA → 5.8 MB BC7.
  - Cost: the transcoder, once (48 KB gz JS + 319 KB gz wasm), and a worker transcode: 14–18 stock
    pages in 2.0–2.3 s of worker time; Salmons' pages 8–135 ms each. First frame unchanged (2.4–2.6 s
    both); boot to loaded 7.8 → 5.6 s and 6.8 → 5.4 s here, because SwiftShader uploads RGBA on the
    CPU — **not** a real-GPU figure: capture one on a desktop (`?perf=1` Copy, `network.bootMs`,
    `textures`, `device.textures`; then `&quality=high` for the before).
  - Looks, RGBA vs BC7 at 1280×720 (main vs main is byte-identical in this harness, so every
    difference is the art): stock art (`cg-lines`, `cg-bookof`, `cg-match3`, `cg-arcade`, 43
    screens) PSNR 44.0–56.9 dB, worst 65/255, ≤ 0.07 % of pixels over 20/255; the published
    `test6` slot PSNR 30.3–35.1 dB, worst 128–170/255, 1.3–5.8 % over 20/255 on hard edges (the
    same order as the 2026-11-03 audit; near-identical at 2× zoom); `test-card` identical (no twin
    on its screens); Salmons' pages texel-for-texel (BC7 upload vs WebP, premultiplied) PSNR
    41.6–48.1 dB, worst opaque 44/255 on the unresized pages, 37.9–41.4 dB on the three the
    encoder floored to 4×4 blocks (part of that is the reference's resample).
  Phones: the same art and the same ASTC-over-BC7 rule; an Android tablet decided by its GPU now
  makes one throwaway context instead of two. Every runtime re-recorded (`check:runtime-bytes`).
  Guards: `deviceClass.fixture.ts` (desktop with BC7 → KTX2, without → uncompressed, a phone and
  every non-BC7 row exactly as the rule it replaces, the stubbed browser's one context),
  `device-class-probe.mjs` `desktop-bc7` / `desktop-no-bc7`. **Not measured here:** a real desktop
  GPU (SwiftShader is software); the Intel Arc reading (117–144 MB `bgra8`) should fall by roughly
  three quarters of its page memory. Needs a **runtime release** (automatic on merge); no republish.

- 2026-11-27 — **Render quality: the second chance walks down instead of jumping to the effects
  level** (follow-up to #1930, BUG-20, branch `bug-20-ladder-review-fixes`). #1930 gave
  `pixi-svelte` `renderQuality.ts` steps to 1.25 and 1 and a last level with the stage post FX
  left out and the particle budget capped at 0.5, plus a second chance after a step down that did
  not help, which jumped straight to that last level and waited forever. Review: a phone just over
  the line (the Nothing Phone (1), 13% slow, no gain at 1.75) would reach the effects level in
  ~8 s, where nearly any device reads as helped, and stay there; a heavy bonus 20 minutes later
  jumped there too. Now the second chance (four slow windows after the revert) starts two levels
  down, past the level that did not help (on a DPR-1 screen that is the effects level), and walks
  on one level at a time while a level does not help (each judged against those four windows;
  such a level's verdict reads `stepped on`), keeping the first that does; at the last level that
  does not help it goes back to its start and stepping down stops. A device slow at every
  resolution (BUG-20's Mali-G57) still reaches the effects level. `QUALITY_RULES.retryGoodWindows`
  (15) windows in a row under 1% slow give a waiting second chance back as `unused`, so a later
  slow spell starts from a first step. **The cap:** still 12 switches, but until the second chance
  is taken the last 2 are held for it: ordinary steps down and steps up only start while their
  revert fits outside those 2; a walk step that would leave less than its own revert plus one more
  goes straight to the effects level; and when no ordinary step fits, four slow windows take the
  second chance at once, to the effects level. So however earlier slow spells and recoveries spent
  the switches, a device slow at every resolution reaches the effects level, unless its second
  chance was already taken. A full walk on a DPR-3 phone with nothing spent costs 8 switches
  (`0→1`, `1→0`, the walk `0→2 … 5→6`, its revert). Also: `configureParticleBudget` run again keeps
  the ladder's cap (`particleBudget.ts`), and the `?perf=1` HUD's quality line shows
  `post FX on|off`, `particle cap <n>` and `second chance <state>`, so L5 and L6 read apart.
  Guard: `renderQuality.fixture.ts` (just over the line keeps its effects at 1.25; slow at every
  resolution walks to the effects level, also after 3 and 5 earlier spells spent 6 and 10
  switches; expiry after 15 windows; the DPR-1 start; the 90%-late 45 ms feed and an exact trial
  count restored; the effects wiring of `installRenderQuality` on a stand-in app, lowered and
  given back only on a change, on the climb from the last level and on teardown),
  `particleBudget.fixture.ts`; every rule mutated in turn fails it. **Not verified:** any real
  phone; a Profiler reading on the BUG-20 phone is still owed. Lesson:
  `docs/knowledge/lessons/engine.md`.
  **Same PR, a failed step up is no longer permanent** (#1930's review finding 1, the `upFailed`
  pin): one slow window in the L6 → L5 climb added L5 to `upFailed` and kept the game at the
  effects level for the session; the review's fuzz found about 40% of random sessions stuck at
  L6 after a full recovery. The game's controller now counts failed tries per level
  (`upFailures`) and tries a level again after `goodWindows × 2^failures` windows under 1% slow
  in a row (60, then 120), at most `QUALITY_RULES.upRetries` (2) times; the count never goes
  down, so a later climb waits the doubled time again. Worst-case flap for a device always too
  slow one level up: two more 1–2 window visits, after 2 and then 4 minutes of good round play
  (a window is 2 s of round frames at 60 fps). `engine-3d`'s single-try controller is
  unchanged: never again (`stepUp.never`).
  **Then the effects level stays reachable, as an invariant** (re-review: the retries could spend
  the last switches and leave a slow-everywhere device at L4 with effects on and no way down; the
  fuzz had ~140/400 such sessions). Up and down share the 12 switches. Until the second chance
  is taken, 2 are held for it. Every ordinary step down or step up that could leave the device
  above the effects level (itself or its revert) keeps 1 more for a later drop there; a step up
  from the effects level and a step to it need none, since a failed step to it stops stepping
  down. Past that, a slow spell steps down unjudged (`no room`): one level while a switch is
  still left after it, else straight to the effects level. After the second chance, a step down
  that did not help sets `effectsNext`: the next 4 slow windows go straight to the effects level
  (`effects`), instead of stopping stepping down for the session; only the effects level not
  helping stops it. So above the effects level a switch is always left, unless that level was
  tried and did not help. Snapshot: `stepUp` is JSON-safe (`never: true`, or `never: false` with
  `goodWindows`), `effectsNext` is new. **Measured** with the reviewer's scratch harnesses: the
  `mali2` session now ends `…6->5 headroom, 5->6 slow` at L6 with post FX off (11 switches); the
  400-session fuzz has 0 sessions ending above the effects level while slow everywhere (was ~140)
  and 127 that end at L6 after the long cool spell (was 152; before the backoff 155), all with
  10–12 switches spent: the cap, not a rule, ends their climb. Guard:
  `renderQuality.fixture.ts` (the `mali2` session; 300 seeded random sessions, each slow at every
  level but the last at the end, all end there within the cap; a warm spell's failed climb, then
  cool, ends above L6 with post FX on; always slow one level up: 1 + 2 tries, gaps ≥ 1.8× the
  last; the exact 60-window wait; after the second chance a failed step goes to the effects
  level; engine-3d never retries), each red under its mutant (no switch held for the drop, for
  steps down or up alone; no unjudged drop; a one-level-only drop; a failed step stopping after
  the second chance; no effects jump; unbounded retries; never retried; no backoff).
  **Then a refilling switch budget replaces the lifetime cap** (re-review of the invariant: once
  the 12 were spent, the unjudged `no room` drop took a slightly slow device's effects for the
  session, the review's `mild` session 5 ending `0->1 no room, 1->6 no room` at L6; any lifetime
  cap forces that trade, and the same cap made 127/400 fuzz sessions end at L6 after cooling).
  `QUALITY_RULES.switchBurst` (12) and `refillWindows` (150): one switch back after each 150
  measured windows with no switch, up to the burst; every room check (`room`, the reserve,
  `stepRoom`, `chanceStep`) counts against the budget left. `no room` is gone: every step keeps
  its verdict, and when none fits the device waits for a refill. The trip to the effects level a
  step that could leave the device above it holds back is now 2 switches (a judged trip: the
  step and its revert), and with no room for an ordinary step a slow spell (4 windows) takes the
  unused second chance or, once taken, a judged trip straight to the effects level (`effects`),
  rather than waiting. `upFailures`/`upRetries` are never reset by a refill; the second chance
  stays one a session. `engine-3d`'s budget never refills (`switchBurstSingleTry`, 6), so it
  behaves exactly as before. Snapshot: `budget` (`left`, `burst`, `refillIn`); the readout's
  `stepUp` is computed once. **Worst case:** after an unusually busy session a step that does not
  fit waits for refills, ~5 minutes of play each (a climb back may wait more than one); the trip
  to the effects level is what the held switches are for. Long-run bound about 12 +
  play-minutes / 5 switches. **Measured** (reviewer's scratch harnesses, this controller
  copied in): `mild.ts 5` ends `…0->1 slow, 1->2 second chance, …, 4->6 second chance, 6->1 no
  gain` at L1 with post FX on (b06fb17: L1 post FX on; e4fbf84: L6 post FX off); `mali2.ts 1`
  ends at L6 post FX off; `fuzz.ts` (400 sessions) has 0 sessions slow everywhere but not at the
  effects level (b06fb17: 316, e4fbf84: 0) and 0 stranded at L6 after the long cool spell
  (b06fb17: 79, e4fbf84: 127); after cooling this controller ends at a lower quality level than
  e4fbf84 in 0 sessions (higher in 357) and than b06fb17 in 131 (higher in 192); `adv.ts`
  (1,400 adversarial sessions): 0 left above the effects level with no way down (516 end above
  it with `downStopped`, the effects level tried and not helping; with the effects level always
  light, 1,400/1,400 end there). Guard: `renderQuality.fixture.ts` (a busy spell spends the
  budget and a refill lets the blocked step up climb; on a spent budget an effects level that
  does not help reverts; `mild`; a judged trip to the effects level on a budget too low for an
  ordinary step, kept for BUG-20's phone and given back at 13%; `mali2`; 50 seeded sessions and
  50 adversarial ones, `--fuzz=300` for more; about 1 s), red under each mutant: no refill;
  budget counted as a lifetime cap; refill not waiting for windows with no switch; the early
  trip unjudged; no early trip; no early second chance; held switches removed or cut to 1, for
  steps down or up alone; no reserve.
  **Then the held trip covers a step up from the effects level too** (re-review of 45d4133):
  `stepRoom` exempted any step from the effects level, so a kept step up from L6 could leave the
  device at L5 with 1 switch, and a later trip back waited for a refill (about half of the
  reviewer's adv2 sessions, `… 6->5 headroom [1]`). Only a step down to the effects level is
  exempt now; a step up from it needs the step, its revert and one more (kept, the trip needs 2;
  reverted, it lands on L6): `room(3 + reserve())`. The early `effects` trip now waits for 4 slow
  windows like the other non-ordinary steps (it took 2). The docblock says windows read as a
  browser's 30 fps cap count toward the refill. `engine-3d`'s snapshot gains the `budget` key;
  its behaviour is unchanged (the reviewer's 300-session differential against 048aba9: 0
  differences). Guard: a per-switch property in every sim of `renderQuality.fixture.ts` (with
  the second chance, above the effects level and not stopped, at least 2 switches are left after
  every switch), checked on the seeded and adversarial sessions and the whole fixture, red under
  45d4133's `stepRoom`; the low-budget trip case checks its 4 windows. Restoring e4fbf84's
  `no room` branch (made to throw) is reached under 45d4133's `stepRoom` but in no session now
  (`--fuzz=300` and 2 × 1,400 adv.ts sessions): reaching it needs fewer than 2 switches above
  the effects level, which the property rules out, and the budget only grows between switches.

- 2026-11-26 — **The page shell is pinned, so iOS Safari cannot slide a game off the screen**
  (#1937 and its follow-up). On a BrowserStack iPhone 16 Pro Max / iOS 27 Salmons sat about 60 px
  too high: title cut, a black strip over Safari's toolbar, the profiler readout off the top. iOS
  scrolls a body that only has `overflow: hidden`. `apps/lines/src/app.html` (every runtime's shell)
  now pins `html`/`body` (`position: fixed; inset: 0`, `overscroll-behavior: none`,
  `touch-action: manipulation`) and the viewport tag has `initial-scale=1`; `PerfHud` follows
  `visualViewport`. An embed delivery has no shell of ours, so `scripts/build-embed.mjs`'s `game.js`
  pins only the `#game` container (never the partner's page or body), and `EMBED.md` says so. #1937
  re-recorded all five runtimes in `scripts/runtime-bytes/`; the follow-up re-recorded the two arcade ones. Checked in Chromium at 430 × 739 (no
  scroll, canvas fills, readout shown); **not yet checked on a real iPhone** (Chromium does not
  scroll like Safari). Lesson: `docs/knowledge/lessons/engine-shell.md`.
  **Accepted trade-off (owner, 2026-11-26):** with the page pinned, iOS Safari's toolbar no longer
  folds away on a swipe, so every game keeps the toolbar's height in portrait and landscape.

- 2026-11-19 — **Runtime builds no longer depend on the checkout's folder** (#1728). Svelte names a
  component from `rootDir`, by default the build's cwd (`apps/lines`), so a component under
  `packages/*` kept its absolute path and its `svelte-<hash>` class hashed it: one commit built in
  two folders gave a different CSS file, bundle and chunks in every runtime, and engine PRs had to
  record `scripts/runtime-bytes/*.json` at CI's own path. `config-svelte` now sets
  `compilerOptions.rootDir` to the engine root (with a trailing separator). Every runtime built with
  `check:runtime-bytes --out` in two checkouts at different paths gives identical manifests; guard
  `pnpm check:build-paths` (also fails if an app or package `svelte.config.js` overrides the shared
  config). **One-time byte change, no visual change:** the 25 scoped classes got new hashes, so
  every runtime's bytes moved once and the manifests were re-recorded outside CI's path.
  `--update` on any Linux checkout now records CI's bytes (Windows still differs, `autocrlf`).
  Limit: in a standalone game repo only files under `engine/` are named relatively; SvelteKit's own
  components and `.svelte-kit/generated/root.svelte` keep absolute names, harmless while none of
  them has a `<style>`. Dev-only: `$.FILENAME` / `__svelte_meta` paths are now engine-relative.

- 2026-11-18 — **`arcade3d` plays online 3D rooms** (3D runtime step 4; detail in [3d](3d.md)).
  Only the `arcade3d` seam changes (`game/online3d.ts`, `ArcadeStage3D.svelte`, `engine-3d`
  `createRoomView3d`); the 2D online client and the four 2D runtimes are untouched.
- 2026-11-17 — **The `arcade3d` play field plays in 3D** (3D Phase 1a; detail in
  [3d](3d.md)). Only the `arcade3d` runtime changes: its seam reserves the world canvas before the
  Pixi context (auto-opaque stays transparent over the world), hides the coded background band while
  the 3D field is mounted, and drives a `motion3d` player on a placeholder arena with a camera rig,
  picking and a 3D pixel ratio below the HUD's. `lines`, `match3`, `arcade` and `card` compile
  none of it (`check:runtime-bytes`).

- 2026-11-17 — **`runtime-bytes` manifests depend on the checkout path, not only the OS** (found
  on #1710, a launcher-only PR that `main`'s stale manifests failed; #1712 then re-recorded them).
  Svelte's scoped-class hashes (`svelte-xxxx`) come from each component's file path, so one tree
  built in two directories differs in the CSS, the bundle and every chunk that imports them; with
  those hashes normalised the two builds are identical. Built at CI's path
  (`/home/runner/work/Invisible-Engine/Invisible-Engine`), a Linux container reproduces CI's file
  names exactly and a second build checks `runtime bytes ok`, so the gate is deterministic on CI.
  (Its cause is fixed by the 2026-11-19 entry above: `--update` now works in any Linux folder.)

- 2026-11-17 — **Reproducible runtime builds, a byte gate, and unchanged runtimes are no longer
  released** (3D Phase 0a, PR 1 of 2; [3d-games](../design/3d-games.md)). `IE_REPRODUCIBLE=1` pins
  what made two builds of one commit differ — `__IE_BUILD__`'s `builtAt`, `sha`, `engineSha`,
  `gameSha`, `lockfileSha256` (`config-vite` `provenance.js`) and SvelteKit's `kit.version.name`
  (`config-svelte`); unset, a build is as before. `pnpm check:runtime-bytes` builds every runtime that
  way and compares each file under `_app/immutable/` + `index.html` (sha256 + gzip -6) with
  `scripts/runtime-bytes/<id>.json`; `--update` re-records, and the `runtime-bytes` workflow runs it
  on any change under `apps/lines/`, `packages/` or the lockfile, uploading Linux's manifests on a
  failure. The release job builds the same reproducible twin first and, on a push, ends green as
  "unchanged" without moving the pointer when the live release recorded the same whole-build hash
  (`releases.json` `reproducible`), so a merge that does not reach a runtime costs its players no
  re-download. **What an engine PR now owes:** if it changes a runtime's bytes, commit the new
  manifests (download the failing run's `runtime-bytes` artifact into `scripts/runtime-bytes/`).
  The manifests are Linux's: a Windows checkout (`autocrlf`) builds other bytes (CSS +264 B, bundle
  ~+450 B, `libktx.js` −12 B gz vs Linux), so `--update` on Windows records the wrong thing. Proven:
  two Windows builds of one tree identical file for file (4 runtimes, 316 s); a planted one-byte
  mutant fails (`bundle` +1 B and three renamed lazy chunks).

- 2026-11-13 — **The stock-folder sweep keeps a folder whole when it cannot read a kept file's
  pages.** Follow-up to #1651's review: the sweep deleted every stock-folder file no kept descriptor
  named *as `namedFiles` parsed it*, so a kept key whose descriptor named its pages in another form
  drew blank in a desktop or standalone build. `stockAssetPrune.js` now (1) reads Pixi's
  multi-texture sheet (`textures[].image`), a font quoting `file='…'`, and matches pages without
  case (a Windows exe loads `Page.png` from `page.png`); (2) skips the sweep of a stock folder whose
  kept atlas, sheet or font named no page, and of every folder when that descriptor sits outside
  them or a kept file outside them cannot be read (`artKeptAllBecause` now also stops the sweep);
  the skipped-key prune still runs. A font naming fewer pages than its `common pages=` declares
  counts as unread, and an unread descriptor reaching `../` out of its folder stops every folder;
  (3) `namedBy` also matches through `%XX`, backslashes and any case. `stock.json` gains
  `sweepKeptBecause`. The shared runtime is not pruned, so online games are untouched. Gate:
  `check-stock-asset-prune.mts` §8 (10 checks, each failing on the code before it).
- 2026-11-13 — **current-games: 10 render shards, 60-minute limit, and a fresh `costs.json`.**
  Run 43370261063 lost `render (1)` at 45 minutes on a runner twice as slow (every unit 2x: test6/base
  309 s against 156 s) and the report failed with no screen changed. The balancing was already
  longest-first by `costs.json`, but the table dated from 2026-10-05: it held 42 s for
  `bookofborutpartner/base` (188 s now), so the split was 30 min on its heaviest shard against a
  21 min mean (run 43354641488: 41 min on shard 2). The table is now the lower of two normal runs
  (a runner only adds time; the same unit differed up to 2x between runs) and drops the games that
  are gone. Replayed on the 2026-11-13 runs: 8 shards put 19.8 min on the heaviest against a 19.3
  mean (28.2 with the old table); 10 shards 17.4 against 15.4, so 35 min at twice the time, 58% of
  the new 60-minute limit (8 shards at twice the time would not fit 45).
  `shards.fixture.mjs` pins the balance, the 2x margin, the default weights and that the workflow's
  matrix matches `SHARDS`. Harness only; the verdict, "not rendered" rules and report are unchanged.
- 2026-11-13 — **The base game and its board are mounted under the loading bar too, dormant, and
  start in place at the start screen's tap; the reels' filler views are built with them** (branch
  `engine-board-ahead`, on `main` at `aca60cdb`, after #1637; owner decision: "do the board and the
  first spin next").
  - **What was left at the tap after #1637:** the base game the game mounts itself (its below- and
    above-reel layers, the board and its reels, the win line). On `bookofborutremake` the reel stack
    was then built a second time: its tap chain turns the anticipation mode on, which moves the reel
    stack from the bare `{#if}` branch into `<AnticipationCamera>`'s.
  - **What the first spin built** (Chromium profiles and DOM inserts by component, spin 1 vs spin
    2): the reels' filler views (`ReelSymbol`, `SymbolWrap`, then their `Symbol`), built the first
    time a view is handed a cell, so on the first roll; and each view's first draw of a rig (its
    kept `RigView`, `RigProvider`, bound effects), the "7 rigs" of the phone's report.
  - **What changed:**
    1. **Mounted ahead** (`Game.svelte`): when a start-up chain shows the base game of a reel
       game, the last warm-up step mounts the whole base-game block, without a random draw, inside
       `<Dormant shown={() => isBasegameActive}>` (`pixi-svelte`): dormant and hidden until the
       show, kept then; hidden again later, it is unmounted and a later show mounts it as before.
       The board's `MainContainer` and the win line are hidden, and the reels' Element FX wait,
       until it is up. Only a reel board (`mechanic.id === 'reels'`): a play field, a card table
       and a match-3 board start their loop, match or session as they mount.
    2. **Dormant all the way down:** `<Dormant>` hands down a dormant scope
       (`setContextDormantScope`) and a restart key its show changes. A `<LayoutScene>` inside
       sleeps with it, and a restart key of its own changes at the show too; a start-up screen
       given `dormant` itself (#1637) keeps its own key as is. A kept rig (a reel view's,
       `<RigProvider parked>`) is put away while dormant and its show is a new play, so it starts as
       a rig mounted at the tap would.
    3. **Filler views ahead:** on a board mounted ahead, `ReelPaddingPool` hands its pool a seed
       (`createPoolViews(…, seed)`), so every filler view (`ReelSymbol`, `SymbolWrap`) is built
       with the board, vacant. A view's `Symbol` and its rig are still built on its first draw.
    4. **Not when the tap turns the anticipation mode on** (`chainCallsAction('tapToStart',
       'enableAnticipationMode')`, e.g. `bookofborutremake`): mounted ahead, that reel stack would
       be built again in the camera's branch at the tap, so that base game mounts at its show as
       before. `<AnticipationCamera>` is unchanged.
  - **Tried and dropped:**
    - *The camera mounted with every board* (identity unless armed): the book's board could then
      go ahead too (its tap DOM inserts 667 → 36, its frames identical then), but a flow turning
      the mode on while the board is up would no longer rebuild the reel stack, as `main` does.
      A behaviour change for the owner to decide, not part of this change.
    - *The symbols ahead* (a view's content mounted before it draws): the book's first-spin DOM
      inserts 1,224 → 355, but 40 pixels one level off in 3 of 442 frames (`a228`, `b066`, `b228`,
      while the anticipating reel rolls); cause not found.
    - *Clocks paused in place* (a flipbook's, a placeholder's, a layer's, a sprite's completion,
      `<EffectPlayer>`'s emission, gated on dormancy): not needed. Gating the `<Flipbook>`
      primitive itself changed `test6`'s board from the first frame after the tap (its soft edge
      drew hard).
    - *Leaving perspective boards out:* `test6`'s board differed from 1 s after the tap, and
      looked like a perspective, camera or clock problem. It was item 2's composed restart key,
      which first also reached #1637's start-up screens, so each restarted at its show; it did so
      with the board not ahead at all. Composed only under `<Dormant>`, `test6`'s board goes ahead
      and is identical. Found by a build that differed from `main` by ONE change; the earlier
      bisects, "everything but X", each still carried it.
  - **Before / after** (`main` `5b1557b7` vs the branch, minified, both games, both tiers, two
    boots a side, the tap then two spins; a boot's spins land on a book the test server picks, so
    the spins' counts vary with the outcome; load 1–4; taken before the reel-board test of item 1,
    which changes nothing on a reel game):

    | WebKitGTK 400×230 | tap: frame spanning it (ms) | tap DOM inserts | 1st spin: longest frame (ms) / DOM inserts |
    |---|---|---|---|
    | duel low | 298, 191 → 220, 212 | 1,457, 1,464 → 518, 518 | 681/1,986, 231/1,946 → 168/1,960, 148/2,121 |
    | duel high | 196, 262 → 171, 159 | 1,457, 1,464 → 518, 518 | 350/1,983, 168/2,105 → 244/1,908, 743/1,663 |
    | book low | 147, 179 → 151, 158 | 667 → 668 | 202/1,269, 55/1,266 → 190/1,263, 177/1,295 |
    | book high | 158, 198 → 160, 174 | 667 → 668 | 136/1,245, 178/1,302 → 154/1,277, 52/1,250 |

    | Chromium 734×421 | tap: `pointerup` script (ms) | tap DOM inserts | 1st spin: longest script (ms) / DOM inserts | JS heap after GC, before the tap / after the spins (MB) |
    |---|---|---|---|---|
    | duel low | 187, 191 → 110, 123 | 1,457 → 518 | 32/2,085, 33/2,113 → 9/1,915, 37/2,039 | 27.1, 27.0 / 42.2, 41.9 → 30.5, 30.5 / 42.1, 42.3 |
    | duel high | 150, 169 → 144, 112 | 1,464 → 518 | 36/2,024, 34/2,033 → 24/1,997, 23/1,837 | 27.1, 27.1 / 41.8, 42.6 → 30.6, 30.5 / 42.3, 41.8 |
    | book low | 113, 60 → 99, 75 | 667 → 668 | 26/1,226, 45/1,252 → 24/1,233, 31/1,229 | 18.2 / 30.8–31.0 → 18.2–18.3 / 30.7–30.8 |
    | book high | 95, 112 → 127, 106 | 667 → 668 | 18/1,250, 59/1,266 → 34/1,267, 27/1,270 | 18.2–18.3 / 30.8 → 18.3 / 30.7–31.3 |

    - **The tap**, `overlay-buffaloduel`: 64% fewer DOM inserts (1,457 → 518), its `pointerup`
      script in Chromium 150–191 → 110–144 ms, the frame spanning it in WebKitGTK 191–298 →
      159–220 ms. `bookofborutremake`: unchanged (item 4). Rechecked on `aca60cdb` (Chromium, one
      boot a side): the duel's tap DOM inserts 1,464 → 511, the book's 667 → 668.
    - **The first spin:** no clear change at this sample (the duel's DOM inserts 1,946–2,113 →
      1,663–2,121): the shells built ahead are a small share of it; each view's `Symbol` and rig,
      built on its first draw, are the bulk, and stay (below).
    - **Memory:** the JS heap before the tap +3.4 MB on `overlay-buffaloduel` (the base game is
      held from the bar), the same after the spins; the book's unchanged. GPU: the same texture
      data uploaded to the tap and over the run on both sides (91 / 281 MB duel low / high, 96 /
      460 MB book); what is mounted ahead uploads nothing until it shows.
  - **Frame by frame** (determinism mode, minified, every 3rd frame, sha-256, `main` `aca60cdb` vs
    the branch): through the tap (61 frames), the first spin (80) and the second (80) on
    `overlay-buffaloduel` and `test6` (both boards mounted ahead) and `bookofborutremake` (not):
    663 of 663 byte-identical. What is woken starts as a fresh mount would.
  - **Current-games harness** (determinism, `main` `aca60cdb` vs the branch, game by game on the 17
    games of the local list; the full listing needs `PIPELINE_GAMES_URL` / `PIPELINE_CI_TOKEN`):
    the base scenario 14 pass · 0 fail · 3 not rendered · 0 changed screen(s), and every lines
    scenario of the two heavy games (`line-win`, `free-spins`, `big-wins`, `fs-transition`,
    `big-win-intro`) 2 pass · 0 changed. Not rendered on either side: `cloud` (its screen script
    stops at step 9), and `salmons` and `test-card`, which the slot runtime refuses; on their own
    arcade and card runtimes `salmons` needs a rooms server and `test-card` stops at step 9.
  - **Verified here:** `basegameAhead.fixture.ts` (the seeded pool, the wiring in `Game.svelte`,
    `<Dormant>`, `<LayoutScene>`, the kept rig, the seeded filler pool; 23 planted mutations
    caught, among them a key composed for a screen given `dormant` and a play field, card table or
    match-3 board mounted ahead); `rigKeep.fixture.ts` and
    `check-canvas-window-scale` updated. Gates, on `main` at `aca60cdb`: `check:svelte`
    `apps/lines` 145, `packages/pixi-svelte` 14, `packages/engine-layout` 290 (all at baseline);
    `check-all` on `pixi-svelte`, `apps/lines`, `engine-layout`, `components-shared`, every check
    that reads a changed file and the spikes (`check:element-fx` among them) 167/167;
    `check:agents-knowledge`; ESLint and Prettier on the changed files.
  - **Not verified:** a real phone (the owner's `?perf=1`: the tap and the first round's `bet`
    frame); WebKitGTK memory; the harness's full CI listing. The arcade and card games
    (`salmons`, `test-card`) render on neither side here (no rooms server; the screen script
    stops at step 9), so they are kept off the ahead path by the mechanic test, not by a render.
  - **Next:** the book's board (the camera question in "Tried and dropped"); a view's `Symbol` and
    kept rig ahead (a per-skeleton `RigView` stock under the bar), once the one-level difference
    the symbols ahead left on `bookofborutremake` is explained.
- 2026-11-12 — **A desktop build and a delivery ship only what the game loads: the build also leaves
  out the art the boot skips and the sample folders' dead files.** The owner's ☁ Publish of
  `overlay_buffaloduel` (v12, engine `248b7157`) shipped 337 files, 53.5 MB, with 38 files of
  "Coded game art" and 23 "same bytes twice". Reproduced here as a game repo would build it (this
  engine as `engine/`, `deploy/` mirrored from R2 through the REAL `pull-project-assets.mjs` with
  🗜 Optimize, the newest published `runtime.json` with `deploy/`'s export indexes as the bake):
  same 337 files and every category's count, 53.9 MB (the launcher's PNG→WebP re-encode, 0.35 MB,
  is not reproduced). One difference: this checkout's seeded stock files match the engine's bytes,
  so `stockTwinShip` ships 16 stock KTX2 twins (4.6 MB) the owner's older seed did not get; the
  numbers below leave them out.
  - **The prune (`config-vite` `stockAssetPrune.js`, plan in `game/stockAssetBuild.ts`)** now also
    removes (1) the project's exported art the walk names nowhere but a component default every
    placement overrides (`editorArtUnused`, which the boot already takes off the asset table), with
    its pages and twins unless another kept descriptor names a page: here test6's 4096² `S_UI` page
    (a shared `hudReadout` default), `R_SpinButtonNew` and `S_BigWin` (its page is shared with
    `R_Bigwin`, so it stays), 11 files, 6.3 MB; (2) every file in a stock folder no kept key loads
    (`plan.folders`, the audio sprite's aside): the seven `index.ts` manifests and the fonts' `.json`
    twins (the table loads a font by its `.xml`), unless the bundle or the built code names the file.
    A kept or other descriptor that cannot be read keeps every art file; the stock prune still runs.
    `stock.json` gains `art: { skipped, keptAllBecause, removed }`.
  - **Measured** (owner-equivalent, before → after): 337 → 272 files, 53.9 → 47.4 MB. Atlas pages
    95 / 37.71 → 59 / 31.45 MB; Coded game art 38 / 3.44 → 19 / 3.43 MB (clips are Game data now
    and the favicon Other); Fonts 31 → 19; Scene art 91 → 84; Loading screen 7 / 0.29 → 4 / 0.15 MB.
    Checks: never loaded 1 → 0, same bytes twice 23 → 1, never named 8 → 0. `bookofborutremake`
    244 → 212 files, `overlay_wishworld` 287 → 243 (neither has art the boot skips).
  - **What still ships in Coded game art, and why** (none of it drawn in any harness scenario but
    `goldFont`, drawn by the big win): `H5`, `M`, `W`, `explosion` (2.4 MB: the build keeps every
    symbol either map draws, since a Play4Fun server declares the set; the mock boot never requests
    `H5`/`M`/`W`); `explosion` is registered and loaded (the authored `BONUS`/`JACKPOT`/`MULTI`
    `explosion` state names it); `transition` (an awaited show measures its clip, so dropping it
    would change flow timing); `reelsFrame` + `goldFont` (the `freeSpinCounter` instance stays
    mounted hidden behind `visibleSource: freeSpinCounterShow`, and a hidden sprite still logs a
    missing key); `pressToContinueText`, `progressBar` (always kept: drawn by the coded press and
    the loading bar). Owner content would clear `explosion`, `reelsFrame`: own art for the
    `explosion` state, no free-spin counter in a game with free spins off.
  - **Played:** both builds of `overlay_buffaloduel` in every `bookOf` harness scenario (determinism
    mode, the real test server and mock, a logging proxy, a probe on `renderer.texture.bind` and on
    every rig view's render): 17 of 17 screens byte-identical, the same 139 requests and no failed
    one, the same console warnings; `?quality=low` (KTX2 tier) 8 of 8 identical, no failed request.
    `bookofborutremake` (`bookOf` script): 15 of 15 identical (its `pots` scenario cannot run: its
    contract has no pots overlay, on both sides). `overlay_wishworld` (`lines` script): 17 of 17
    identical. Both: no failed request, the same warnings. Measured on the owner's engine
    (`248b7157`); the branch was then rebased on `e6ffe7fb` (#1640, #1647) and its gates re-run.
  - Gates: `check-stock-asset-prune.mts` (sections 4 and 6), `check-pull-reachability.mjs`,
    `check-build-breakdown-desktop.mjs`; 20 planted mutants, each caught.
- 2026-11-12 — **Sentry still collects nothing after 11.11.** `@sentry/core` 11.11 added `mcp`, and
  `graphQL`, `genAI`, `databaseQueryData` and `queues` were never set, so all of them defaulted ON.
  `PRIVATE_DATA_COLLECTION` (`packages/error-tracking/src/scrub.ts`) now sets every category off.
  `frameContextLines` (source lines, not personal data) is set to Sentry's default of 5. The object
  is checked with `satisfies Required<…>`, so a category added by a later Sentry bump fails
  `pnpm --filter error-tracking typecheck` (a Lint-workflow step for it ships in its own PR, since
  a workflow edit opts a PR out of the current-games verdict). The check is shallow,
  so a new sub-key inside `graphQL`, `genAI` or `mcp` is not caught. It only works because the
  package's tsconfig now sets `preserveSymlinks: false`. Before, `@sentry/core` did not resolve and
  every Sentry type was `any`. Consumers still inherit `preserveSymlinks: true`, so their own checks
  see `any` here. `check:scrub` asserts every other leaf is off and that none uses `deny`. This is a
  runtime release.

- 2026-11-12 — **Mock audit: every event the test RGS sends, against the partner's wire.** The
  table is in `reference/play4fun-protocol.md` ("Mock audit"). It lists each event as captured,
  read by the partner's client, from another provider, or ours.
  - **A free-spin retrigger now speaks the partner's wire.** Their client reads a retrigger only off
    a `spinTrigger` during free spins and has no `retrigger` case. The lines and book mocks now send
    that `spinTrigger` before our `retrigger`. The facade (`freeSpinRetriggerAt`) celebrates a
    retrigger from the `spinTrigger` alone, once, and the `retrigger` that may follow adds nothing.
    Before this, a partner free-spins game would have added its spins with no celebration. This is
    a runtime release.
  - **The parity digests moved for that one event.** `check:lines-parity`, `check:freespins` (book),
    `check:pots-overlay` and launcher `check:deal-parity` (two cases) were re-pinned. With the new
    `spinTrigger` removed, every answer is byte-identical to the old digests (checked before
    re-pinning).
  - **New gate `check:mock-wire`** (`rgs-translator-eagaming/mockWire.fixture.ts`, in `check:rgs`).
    It plays losing, line-win, collect, trigger, retrigger and buy rounds of the lines, book and
    collector mocks through the real facade. Each `spinWin` must land as a `winInfo` on its own board.
    Proven against three planted mutants: #1634 reverted, wins sent after the board, and the
    facade's `spinTrigger` retrigger removed.
  - The captures still owed are under "Open items" above, and Getting Hot's is Hold and Win item 16.
- 2026-11-12 — **The start screen's tap no longer mounts the screens it shows: they are mounted
  under the loading bar, hidden and dormant, and start in place at their show** (branch
  `worktree-agent-abbfabf18782b2a57`, on top of the loading-bar change below (#1628), rebased on
  `main` at `b6e28c9d`; owner decision: "no freeze visible").
  - **What the tap mounted:** every container the flow shows from a start-up chain (`load`,
    `tapToStart`, `complete:<id>`), in the `pointerup` task: on `overlay-buffaloduel` `basegame`,
    `pots`, `jackpotBar`, `hudBar`, then `hudCorners` and `freeSpinCounter`; on
    `bookofborutremake` `basegame` and ten HUD and overlay screens, one of which
    (`s_2zp2uatd`) it hides again after a delay.
  - **What changed:**
    1. **Mounted ahead** (`apps/lines` `startupAhead.ts`, `Game.svelte`): each of those screens
       is a warm-up step under the bar, one screen a step, except the base game (the game mounts
       it with its board) and a screen a timeline remounts at its show (one hosted by a baked
       cinematic and not driven in place). `<FlowV2Mount ahead>` keeps the mount when the flow
       shows the screen and unmounts it when the flow hides it; once shown, a screen is never
       mounted ahead again (`engine-layout` `aheadMounts.ts`).
    2. **Dormant until the show** (`<LayoutScene dormant>`, `setContextDormant`): the screen is
       hidden; its rigs are put away (`rigKeep.ts`, as a kept rig is); its machines, `enter`
       cues and signal subscriptions do not start; content that starts a clock of its own
       (`<Restartable>`: emitters, rig-bound effects and clips), coded parts and Element FX are
       not mounted. The show changes the screen's restart key, so it starts as a mount at that
       moment would: the rig is brought back where a new view registers its update and sized,
       skinned and pivoted again, the rest mounts or subscribes then.
    3. **No random draw ahead:** a component state machine draws each layer's random start as it
       is made, so the mount ahead runs with `Math.random` answering 0
       (`mountWithoutRandomDraws`), and the machine reads `Math.random` at each draw rather than
       the one of the moment it was made. Without this the seeded sequence ran 3 draws ahead and
       the frames after the tap changed from 2 s on.
  - **Before / after** (the loading-bar change vs this, minified, both games, both tiers, two
    boots a side, base and head interleaved; this machine at load 7–11):
    - **The tap's mount work** (Svelte's DOM inserts in the `pointerup` task, the same every
      boot): `overlay-buffaloduel` 3935 → 1457 (−63%), `bookofborutremake` 1412 → 667 (−53%);
      under the bar +2574 and +756.
    - **WebKitGTK, the frame that spans the tap** (400×230): `overlay-buffaloduel` low 606, 544 →
      390, 327 ms; high 549, 691 → 301, 317; `bookofborutremake` low 286, 340 → 338, 293; high
      303, 450 → 272, 202.
    - **Chromium, the `pointerup` script** (734×421, software GL, long-animation-frame timing):
      `overlay-buffaloduel` low 818, 321 → 408, 213 ms; high 378, 463 → 355, 286;
      `bookofborutremake` low 214, 128 → 102, 202; high 150, 180 → 99, 277. Noisy at this
      load; the DOM count above is the firm read.
    - **What is left at the tap** (Chromium profiles): on `overlay-buffaloduel` the base game's
      board (~15%), the wake (effects that read the show running again) and the content mounted
      at the show; on `bookofborutremake` about half is the board. Open item "Mobile frame
      budget", "Boot".
    - **Memory:** the JS heap after a GC (Chromium) holds the screens ahead from the bar instead
      of from the tap: before the tap 17.5 → 29 MB on `overlay-buffaloduel` and 14.6 → 18 MB on
      `bookofborutremake`; 12 s after it the same on both sides (35.4 vs 35.1–35.8 MB, 21.2 vs
      21.6 MB). GPU: the same texture data uploaded on both sides (122 / 286 MB and 106 /
      460 MB, low / high); a screen ahead uploads nothing until it shows. 62 and 16 more DOM
      anchors after the tap: the blocks that hold content back while dormant.
    - **The bar:** a step that mounts one screen ran 1–79 ms in Chromium; the bar's longest
      frames in WebKitGTK were 161–561 ms before and 217–436 ms after (software GL). Each screen
      ahead takes a frame of the warm-up: the bar ended 0.33 s later on average in WebKitGTK
      (`bookofborutremake`, ten screens ahead, +1.1 s; `overlay-buffaloduel` −0.4 s), where a
      frame under the bar is 0.15–0.4 s, and 0.2 s earlier in Chromium (noise); at 60 Hz the
      frames are ~17 ms each.
  - **Frame by frame after the tap** (determinism mode, the minified builds, every 3rd frame for
    3 s after the tap, sha-256 of each capture): `overlay-buffaloduel` 61 of 61 and
    `bookofborutremake` 61 of 61 byte-identical, each of the 61 a different picture; again on
    `main` at `b6e28c9d` (#1627–#1633), `main` vs the rebased branch: 61 of 61 on both.
  - **Current-games harness, determinism mode, the loading-bar change vs this** (local minified
    builds; the `base` scenario of the 17 games R2 lists, every lines scenario of the two heavy
    games): 14 pass · 0 fail · 0 changed screen(s), 81 screens byte-identical (55 `base`, and
    `line-win`, `free-spins`, `big-wins`, `fs-transition`, `big-win-intro` on
    `bookofborutremake` and `overlay-buffaloduel`, 26). Stopping at the same step on both sides
    with the same captures, as before: `cloud`, and `test-card` on its card runtime (`main` vs
    this); `salmons` does not render here (no room server). The first `bookofborutremake` run
    hung after its spin: the machine's memory limit killed its page (shared machine, `dmesg`); its
    re-run passed.
  - **The timings above** were taken before the rebase, on the loading-bar branch; the rebase
    brought in no change to the files this touches.
  - **Verified here:** `startupAhead.fixture.ts` (which screens, no draw, mounted ahead and kept
    at the show, unmounted when hidden and never ahead again; 19 planted mutations caught);
    `rigKeep.fixture.ts`, `check:element-fx`, `check-screen-timeline-mounts` and
    `check-canvas-window-scale` updated for the dormant screen. Gates, after the rebase:
    `check:svelte` `apps/lines` 145 (baseline 145), `packages/pixi-svelte` 14 (14),
    `packages/engine-layout` 290 (290), `packages/components-shared` 10 (10); `check-all`
    on `pixi-svelte`, `apps/lines`, `engine-layout`, `components-shared` and the two source
    checks 71/71; `check:element-fx`; `check:agents-knowledge`; Prettier and ESLint on the
    changed files. Before it, every source check and spike package that reads a changed file
    (123; `fx-playback-page` failed once at load 20+ and passed alone).
  - **Not verified:** a real phone (the owner's `?perf=1` boot: the spike at the tap should fall,
    and no new one appear under the bar); WebKitGTK memory; the per-frame JS heap peak
    (`performance.memory` is coarse here, so the heap was read after a GC). A start-up chain can
    end in `complete:<id>` (`test1`, `cloud`: `freeSpinIntro`, `freeSpinOutro`): those screens
    stay mounted and dormant from the bar until the feature shows them.

- 2026-11-12 — **The compressed tier loads every page compressed: the stock art gets KTX2 twins,
  the page floor drops to 256×256, bitmap fonts get twins, and `?perf=1` names every texture**
  (worktree branch `worktree-agent-a26762441350cb273`, not pushed; held for the owner's look at the
  phone captures). Design: [gpu-compressed-textures](../design/gpu-compressed-textures.md)
  "Coverage". The tier choice (`preferCompressedTextures`) is unchanged; only what that tier loads.
  - **Why:** the owner's iPhone `?perf=1` reading of `overlay-buffaloduel` (on `a7a4ae73`) held 63
    BGRA8 textures (238 MB) and 7 ASTC (14.2 MB).
  - **That reading against the inventory below.** Headless Chromium as that iPhone holds, at the
    same 780×1398 canvas, 39 BGRA8 (64.9 MB) and 24 ASTC (57.3 MB) after a spin. Every 7 of those
    24 ASTC pages that read 14.2 MB (2,535 such sets) leaves 17 pages, and those 17 loaded as their
    WebP instead cost 237.1–237.4 MB of BGRA8 with the rest: the iPhone's 238 MB. Count: 39 + 17 = 56
    against its 63, the 7 more being text and pooled textures, which vary by moment (~0.1 MB each).
    So on the iPhone 17 of the 24 twins fell back to their WebP, and the stock art (42 MB here) was
    uncompressed besides. Headless Chromium and WebKitGTK (MiniBrowser, `?quality=low`, the iPhone
    UA) both load all 24 twins as ASTC, as the Nothing Phone (1) did on 2026-11-10 (24 ASTC, 57 MB).
    Why iOS fell back is not known, and which 17 cannot be told from counts; `?perf=1` now records
    each fallback and its error (below). One suspect, measured but not proven on a device: Pixi
    8.22's KTX2 worker never frees a `ktxTexture`, so its wasm heap holds every twin it transcoded
    for the session: 97 MB after this game's 26 twins in Node, 33 MB when each is freed.
  - **Inventory** (headless Chromium as an iPhone: its UA, 390×699, DPR 3, `?quality=low`; the
    live snapshots `…131516Z-d775`, `…131141Z-0ae6`, `…130958Z-afdf` through the harness's servers;
    every texture in `renderer.texture.managedTextures` at each capture, classified by its URL
    against the snapshot and the runtime build). At each game's peak capture, MB of GPU memory:

    | Why uncompressed | `overlay-buffaloduel` | `commonoverlayproject` | `bookofborutremake` |
    |---|---|---|---|
    | already compressed (KTX2 twin) | 57.3 (24) | 18.9 (7) | 81.3 (13) |
    | stock coded sheet, no twin exists | 42.0 (7) | 67.4 (11) | 13.6 (4) |
    | project page under 1 Mpix, no twin made | 9.3 (6) | 2.5 (1) | 0.4 (2) |
    | bitmap-font page, fonts get no twin | 7.2 (4) | 4.5 (3) | 3.8 (4) |
    | render target (cannot be compressed) | 4.8 (6) | 4.8 (5) | 8.9 (8) |
    | text / canvas texture (cannot be compressed) | 1.8 (16) | 2.0 (16) | 0.7 (14) |
    | twin made but not registered | 0 | 0 | 0 |
    | **peak total** | **122.5** | **100.1** | **108.7** |

    No twin was ever left unregistered: every page with a `.pm.ktx2` beside it loaded it.
  - **What changed:**
    - **Stock twins.** `scripts/check-stock-ktx2.mjs --write` encodes every stock page over the
      floor with the launcher's encoder (`encodePageToKtx2`, premultiplied `.pm.ktx2`), PADDED to
      whole 4×4 blocks so no coordinate moves, writes a twin descriptor beside each descriptor
      (`x.ktx2.atlas` / `.ktx2.json` / `.ktx2.xml`, `ktx2Descriptors.ts`) and the hashes of what each
      was made from in `apps/lines/src/game/stockTwins.json`: 23 descriptors, 13.4 MB of twins in
      `apps/lines/static/assets/`. `payFrame` (a 1001×996 standalone image) gets none: padding it
      would draw it larger. On the compressed tier `stockAssetsOnTier` (`stockTwins.ts`, applied in
      `stateApp.ts`) points each shipped twin's entry at it, the original as its `fallback`; the
      boot's stock skip compares against the same table (it compared the coded one, and would
      have skipped nothing twinned).
    - **Every build ships the twins its own art matches.** `config-vite` `stockTwins.js` names the
      shipped twins in `__IE_STOCK_TWINS__`, decided from the build's `static/assets/`: only a
      descriptor whose file and pages are the engine's bytes. For a game repo it copies the twin
      files its `static/` lacks into the build (a repo seeded before today has none) and skips any
      stock file the game replaced; the engine's own apps carry all of them. The stock prune takes
      a left-out key's twins with it (`withStockTwinFiles`).
    - **The page floor is 256×256** (`MIN_ENCODE_PIXELS` 1 Mpix → 65,536 px). A twin-less page is
      re-tried on every assemble, so the next assemble or Publish encodes them; no revision bump.
    - **Bitmap fonts get twins.** `fontExport.ts` encodes each page padded, writes
      `<descriptor>.ktx2.<ext>` beside it, content-cached by the page's ETag + size and the encoder
      revision (`<page>.meta.json`), records `FontEntry.ktx2DescriptorFile`; `bakedFontAssets(…,
      compressed)` loads it with the plain descriptor as fallback. Chain: export → `deploy/
      editor-fonts/` (export-generated, so the pull mirrors it and a version freezes it) → bake
      embeds the catalog → register. Gated by `KTX2_ENCODE`, as every twin is.
    - **`?perf=1` Copy is `perf: 7`** (main's `perf: 6` plus): `textureList` (every texture: source file, kind, size,
      format, MB) and `ktx2Fallbacks` (every `.ktx2` that fell back to its WebP/PNG, with the
      error), so the next iPhone reading says which pages it held uncompressed and why. Every URL
      in either is cut to its last two path segments: a deploy URL carries the read token.
      Checked in the browser: a stock twin removed from the build fell back to its WebP, and the
      Copy listed it with Pixi's error.
  - **GPU memory on the phone tier** (MB; headless Chromium as the iPhone above; the same seeded
    rounds and snapshots on each side; "republish" is each snapshot as this branch's launcher would
    republish it, made locally with its own encoder and sheet code: small pages and fonts twinned).
    Uncompressed MB in brackets:

    | Screen | before | after the runtime release | after a republish |
    |---|---|---|---|
    | `overlay-buffaloduel` base game | 122.2 (64.9) | 90.7 (22.9) | 78.3 (6.4) |
    | `overlay-buffaloduel` big win | 122.1 (64.9) | 90.6 (22.8) | 78.3 (6.3) |
    | `overlay-buffaloduel` free spins | 122.0 (64.7) | 90.5 (22.7) | 78.1 (6.2) |
    | `commonoverlayproject` base game | 100.1 (81.2) | 49.6 (13.8) | 44.3 (6.8) |
    | `commonoverlayproject` big win | 100.1 (81.2) | 49.6 (13.8) | 44.3 (6.8) |
    | `commonoverlayproject` free spins | 99.9 (81.1) | 49.4 (13.7) | 44.2 (6.7) |
    | `bookofborutremake` base game (a line win) | 107.1 (25.8) | 96.9 (12.2) | 94.1 (8.4) |
    | `bookofborutremake` big win | 108.7 (27.4) | 98.5 (13.8) | 95.7 (10.0) |
    | `bookofborutremake` free spins | 106.6 (25.3) | 96.4 (11.7) | 93.6 (7.9) |

    What stays uncompressed after a republish is what cannot be compressed: render targets (the
    780×1398 back buffer and filter targets, ~5–9 MB) and text textures (~1–2 MB), plus a rig page
    under the floor (`bookofborutremake`'s 223×68, 0.06 MB). (The local republish left that game's
    990×96 rig text page, 0.4 MB, untwinned; a real one twins it.) On the iPhone, if its 17 fallbacks
    persist, the stock twins go through the same transcoder and may fall back too: the `perf: 7`
    Copy says.
  - **What phones would see** (each side against "before", the same frame): after the runtime
    release, 6 of the 9 screens are pixel-identical (most twinned stock pages are loaded but not on
    screen there); the two overlay games' big-win coins (`SD2_Coin`) differ at coin edges only (at
    most 63/255, 0.1–0.7% of pixels over 8/255, PSNR 46–55 dB) and the book line win at a few
    pixels (0.003%). After a republish, bitmap-font text and FX differ by at most 18–50/255 (PSNR
    54–60 dB), except `commonoverlayproject`'s board: its symbols come from the shared
    `symbolsStatic` sheet (386×1645), now over the floor, whose twin the launcher floors to 384×1644
    and whose frames it rescales (`sheetOnPage`), so symbol edges move by under a pixel (4.3% of
    pixels over 8/255, at most 169/255 on edges, PSNR 34.8 dB). Every floored twin already does
    this; on a small page the ≤3 px is a larger share. Padding instead of flooring, as the stock
    twins do, would avoid it, but every consumer of a shared page would have to stop rescaling and
    a standalone image would draw larger, so it is left as a follow-up for the owner to weigh.
    The side-by-side images and 2× crops are in the hand-off for the owner's call.
  - **Gates** (rebased on `main` `b6e28c9d`): `check:stock-ktx2` (23 descriptors; 5 planted
    mutations each caught: a hand-edited twin descriptor, a changed stock page, a missing twin, a
    descriptor left out, a stale encoder revision), `scripts/check-stock-twins.mts` (5 rules, each
    against a planted mutation), `packages/engine-layout/bakedFonts.fixture.ts` (3 rules, each
    against a planted mutation), `check:font-ktx2` (15), `check:ktx2-alignment` (33),
    `check:ktx2-premultiplied` (37), `check:page-store` (24), `check:build-breakdown` (40),
    `scripts/check-stock-asset-prune.mts`; `node scripts/check-all.mjs --only apps/lines,
    packages/pixi-svelte,packages/engine-layout,packages/config-vite,ktx2,stock,font,page-store,
    build-breakdown` 84/84; `pnpm check:svelte --only apps/lines,packages/pixi-svelte,
    packages/engine-layout,apps/launcher-api` at baseline (145, 14, 290, 44); `check:element-fx`,
    `check:agents-knowledge`, `check:undefined-names`; Prettier and ESLint on the changed files.
    Current-games harness (`e9fd75f8` against this branch, the 34 games of the live list as read
    at 11:53, snapshots pinned at 15:31), run a game at a time (the shared disk could not hold every
    unit's screens at once; each game's both sides rendered, compared and reported by the harness):
    **13 pass, 0 changed screens** (`overlay-buffaloduel`, `commonoverlayproject`,
    `bookofborutremake`, `overlay-wallstreet`, `overlay-wallstreet2`, `overlay-wishworld`,
    `getting-hot`, `particlespin`, `holdandwintestsolo`, `borut-pots-sample`, `test6`, `test2`,
    `test1`); not rendered: `salmons` (main's runtime refuses it: no `rooms_url`), `test-card`
    (main's runtime cannot play it either), 9 desktop builds, 7 unpublished, 1 global; two error
    rows that name main's own failure, identical on both sides: `hw-3pots-sample` (its big-wins
    round never pays: step 7) and `cloud` (base step 9 never reached): main's runtime fails them
    the same way, so this branch is not what fails them; the expected "12 pass · 0 fail · 9 not
    rendered" line was read on an older `main` and game list. Three units hung with the page idle
    under the shared machine's load and passed when re-run; one hit ENOSPC on the shared disk and
    passed when re-run. The branch build predates the last change (`ktx2Fallbacks` cutting URLs to
    their tail), which runs only when a `.ktx2` fails, so never on the tier the harness renders.
    `main` then moved to `b6e28c9d` (#1628, #1632, #1633); the branch was rebased and the gates
    above re-run, the harness not.
  - **Not verified:** a real iPhone or Android phone (the owner's `perf: 7` Copy is the test, and
    the only way to learn why the iPhone's twins fell back); the font twins and the lower floor
    on a real assemble (they run at the next Publish; here a local copy of each snapshot was given
    them with the launcher's own encoder and sheet code); `?quality=low` on a desktop-built game
    repo build (the copy step is covered by `check-stock-twins.mts` only).

- 2026-11-12 — **The loading bar keeps moving while the GPU warm-up runs, and the engine splash is
  ready before it shows** (branch `worktree-agent-abbfabf18782b2a57`, from `main` at `b7701125`;
  owner decision: "the initial loading should be handled by the loading bar, so no freeze is
  visible").
  - **The owner's boot, traced** (`?perf=1` on `c26b7e3c`, Android, Adreno 830, desktop-site mode
    so uncompressed art). Each spike was matched to the same moment on `overlay-buffaloduel` and
    `bookofborutremake` in WebKitGTK and headless Chromium (published snapshots, the real test
    server, `?quality=low|high`), with a probe in the page shell that records every frame, every
    texture upload and program link with its WebGL context and texture, and which overlay covers
    the canvas:

    | at        | ms    | on screen                                          | cause                                                                                                                                                                                                                                                                                               |
    | --------- | ----- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | 5.0–6.2 s | 50–67 | the loading bar                                    | the warm-up (`gpuWarmup.ts`): its 8 ms budget counted main-thread time, which an upload or a link uses little of, and its frame wait gave up after 50 ms, so a slow frame took the next steps too: 15–44 MB and up to 8 compiles a frame (up to 38 MB a frame in Chromium)                          |
    | 6.4 s     | 100   | the loading bar, its last frame                    | the warm-up's last programs (12 compiles), then `loaded`: the in-canvas loading bar unmounts                                                                                                                                                                                                        |
    | 7.4 s     | 67    | the engine splash, appearing as the bar fades      | `LoaderRig` built its own WebGL context, loaded and parsed its rig, compiled its program and uploaded its 1600×1800 page on its first visible frames (Chromium software GL: the context 0.55 s, the link 0.35 s)                                                                                    |
    | 11.5 s    | 183   | the game's first appearance (the start-screen tap) | the tap's `pointerup` handler mounts every screen the flow shows at `tapToStart` (`basegame`, `pots`, `jackpotBar`, `hudBar`) in one task outside any frame callback, hence `late 185` and `js 13.7`; the next frame draws 12–15 new text textures. Not a GPU first use: no program, no page upload |

    The tap, profiled in Chromium: `LayoutNodeView` / `ComponentInstance` ~62% of it, the board ~7%,
    DOM inserts ~8%; 0.5–1 s there, 1–2.2 s in WebKitGTK. Not on the phone's list: the splash's
    teardown (`loseContext()`) waits for the GPU process to drain, 1.9–6.5 s in Chromium software GL,
    nothing in WebKitGTK; the phone showed no spike there, so it is unchanged.

  - **What changed:**
    1. **The warm-up is budgeted per frame by time, bytes and programs** (`pixi-svelte`
       `warmupSchedule.ts`, run by `gpuWarmup.ts`): a frame stops at 8 ms, 8 MB of texture data
       (a compressed page counts its levels) or one program; a texture over 8 MB runs alone in its
       frame. The frame wait gives up after 50 ms only while no frame comes (a hidden tab, an
       offscreen iframe); once one has come, even after its wait gave up, it waits up to 1 s for
       the frame instead of packing it.
    2. **The bar keeps moving through it:** the asset loads fill `loadingProgress` to 85%, the
       warm-up the last 15% (`AssetsLoader.svelte`). It used to sit at 100% for the whole warm-up.
    3. **The boot splash prepares under the bar** (`components-shared` `LoaderRig.svelte`'s
       `play`, `BootSplashSequence.svelte`): every tier mounts, hidden, as soon as `_boot/boot.json`
       is read, and builds its context, rig and one drawn frame (its program and page reach the
       GPU). When the bar is done, the clip starts from its first frame. Before, all of that ran on
       the splash's first visible frames, after its two files had downloaded.
    4. **Determinism mode keeps the warm-up in one frame** (`setWarmupFrameBudget`,
       `apps/lines` `determinism.ts`): its clock never fills a frame's time, so every build ran the
       warm-up in one frame there. The new budgets alone moved `loaded` 41 frames later on
       `overlay-buffaloduel`, and with it every animation and seeded draw: 3 of its 4 base
       captures changed until this was added.
  - **Before / after** (`main` `b7701125` vs the branch, minified, both games, both tiers, two
    boots a side in WebKitGTK at 400×230 and in Chromium at 734×421, the probe above plus
    `?perf=1`; this machine ran at load 13–18 under four other agents' browsers, so frame times
    are software GL and noisy and the first uses are the firm read):
    - **After the bar, no first use left:** every `main` boot linked the splash's program and
      uploaded its 11 MB page after the bar (and built its context there); every branch boot did
      neither, in both browsers. The game's own first uses after the bar are the same on both
      sides: none until the tap, then 12–15 small text textures (0.2–0.4 MB).
    - **Under the bar:** at most one program link a frame (`main`: 2–4 in WebKitGTK); the largest
      upload in one frame is the largest single page (`overlay-buffaloduel` uncompressed: 42–51 →
      16 MB in Chromium, 22.4 → 16 MB in WebKitGTK; `bookofborutremake` uncompressed keeps its
      94 MB 4096×6000 page). The worst of the bar's last three frames before it fades, per boot,
      WebKitGTK: `main` 53–217 ms, the branch 27–58 ms.
    - **How much longer the bar stays up:** in WebKitGTK it ended at 9.09 s on average on `main`
      and 9.25 s on the branch (+0.16 s; each pair −0.6 to +1.6 s). In Chromium +2.7 s on average
      (14.6 → 17.3 s), because there every frame of the canvas under the bar costs 0.1–0.6 s of
      software GL and the warm-up now takes ~20–60 more frames; at 60 Hz those frames are ~0.3–1 s.
      The work under the bar is the same; it is spread thinner. The 8 MB budget is the knob.
    - **GPU memory:** flat. Both sides upload the same pages (`overlay-buffaloduel` 122 / 285 MB,
      `bookofborutremake` 105 / 460 MB low / high, the splash's 11 MB included); the splash's page
      and context now exist from the boot instead of from the bar's end, beside the same resident
      set, so the peak is unchanged and only starts earlier.
  - **What is left after the bar:** the tap's mount, a page over 8 MB under the bar, the splash
    teardown (open item "Mobile frame budget", "Boot").
  - **Current-games harness, determinism mode, `main` vs the branch** (local, minified, the 17
    games R2 lists, the `base` scenario of each, every lines scenario of the two heavy games, and
    the arcade and card games on their own family runtimes): 8 pass · 7 fail · 2 not rendered ·
    15 changed screen(s). Every changed screen is the boot splash, which covers the game in the
    `loaded`, `idle` and, on `test6`, `spin` captures, drawn one frame of its clip ahead: on
    `main` its own setup ran after the bar and, on `test1`, `test2`, `test6`, `getting-hot`,
    `holdandwintestsolo`, `hw-3pots-sample` and `test-card`, cost it one stepped frame. Proved
    timing only: on each of the first six, the branch's frame N at `loaded`+25…35 is
    byte-identical to `main`'s N+1, ten or eleven frames running (a temporary scenario capturing
    every frame there). Byte-identical: `bookofborutremake`, `commonoverlayproject`,
    `overlay-wallstreet`, `overlay-wallstreet2`, `overlay-wishworld`, `overlay-buffaloduel`,
    `particlespin`, `borut-pots-sample`, and on the two heavy games the line-win, free-spins,
    big-wins, fs-transition and big-win-intro scenarios too (26 more screens). Not rendered on
    either side: `cloud` (stops at the same step on both), `salmons` (no room server here).
    These 15 screens need the owner's approval as a timing change of the splash.
  - **Verified here:** `warmupSchedule.fixture.ts` (time, byte and program budgets, the frame wait,
    progress, the lifted budget; 19 planted mutations caught). Gates: `check:svelte` `apps/lines`
    145 (baseline 145), `packages/pixi-svelte` 14 (14), `packages/components-shared` 10 (10);
    `check-all --only pixi-svelte` 19/19, `--only apps/lines` 17/17; `check:element-fx`;
    `check:agents-knowledge`; Prettier and ESLint on the changed files.
  - **Not verified:** a real phone or GPU (the owner's `?perf=1` boot is the test: no `first use`
    or `outside the game` spike from the splash appearing, the bar's frames under ~42 ms except
    one per page over 8 MB); the harness's full list of 21 games (it needs the pipeline token).

- 2026-11-12 — **A phone or tablet showing the desktop site gets the phone treatment: KTX2 art, a
  canvas no bigger than its screen, and the `half` art tier where half covers** (worktree branch
  `worktree-agent-a7b82e521caada923`, on `b7701125`). Owner's rule: "a touch device should default
  to phone, unless it is an arcade."
  - **Why** (the owner's `?perf=1` Copy on `main` `c26b7e3c`): a Galaxy S25 in Chrome with Desktop
    site on sent `X11; Linux x86_64` (Adreno 830, DPR 2.8125, viewport 980×1770: Chrome lays the
    page out 980 px wide, ignoring its `width=device-width`, and zooms it out onto the 384 px wide
    screen). `preferCompressedTextures` read the UA, so it loaded 73 BGRA8 textures (332.9 MB); the
    renderer drew at min(DPR, 2) = 2, a 1960×3540 canvas for a screen 1080 px wide (~3.3× its
    pixels); a 4K game would have loaded `full`. Chrome shows the desktop site by default on
    Android tablets and foldables.
  - **The rule** (`pixi-svelte` `deviceClass.ts`, now the one home; spelled out in
    [gpu-compressed-textures](../design/gpu-compressed-textures.md) "Adaptive quality tier"): the UA
    or a touch Mac, as before; no touch, or a mouse or touchpad as the primary pointer, is a desktop
    without reading anything else; a touch screen with a finger as its primary pointer is a phone
    when its page was zoomed out to fit, else when the GPU's name is a phone family (Adreno, Mali,
    Immortalis, PowerVR, Apple, Xclipse, Maleoon) not on Direct3D; anything else stays a desktop
    (a desktop GPU, a masked name such as Brave's, no WebGL). `?quality=high|low` still pin the
    format, and a pinned page never reads the GPU.
  - **Why those signals.** Touch points and a coarse pointer alone also describe a touch cabinet
    with no mouse attached, so they only open the question. The zoom-out costs nothing and is
    decisive: a desktop browser never zooms a page out at load, and the page asks for
    `width=device-width`, so a page zoomed out at boot is a phone browser that ignored it. It cannot
    cover a tablet in landscape (wide enough that nothing is zoomed), so the GPU decides there. The
    renderer does not exist when the art is registered (`stateApp` builds the asset table at
    import; a `?runtime=1` boot right after its bundle arrives), so the name comes from a throwaway
    context: 1×1, no antialias or depth, lost at once, and made only for a touch-first device whose
    UA says desktop and whose page was not zoomed out. Every screen without touch, every
    mouse-or-touchpad laptop and every phone whose UA admits it never makes one; iOS never does (its
    desktop mode is a touch Mac), so Safari's context limit is not touched. Direct3D in the name is
    a Windows PC whoever made the chip, so a Snapdragon Surface in tablet mode stays a desktop.
  - **The screen's real pixels.** `screenPixelRatio` = DPR × the visual viewport's zoom-out at boot.
    Chrome's `devicePixelRatio` carries the browser's own page zoom but never the visual viewport's
    (the report itself: DPR 2.8125 at a 980 px viewport; Chromium's mobile emulation the same), so
    nothing counts twice; a zoom-in counts as 1. Read once, the first time anything asks, so a later
    pinch never re-resolutions the game; in Chromium the zoom is already in place at the page's
    first script, so a baked build that asks at import reads the same value. `canvasResolution`
    clamps it to [1, cap] as before, and the art tier uses the same function, so the canvas and the
    tier agree. A scale within 1e-6 over a tier's still counts as covered: a 1080 px wide phone
    shows a 2160 px wide box at exactly half, and in single precision the Pixel 8's zoom lands
    5e-9 over it (it would have picked `full`).
  - **What each device gets now** (`deviceClass.fixture.ts`; art tier for a 4K game, before → now):
    - Galaxy S25, Desktop site: WebP, res 2, 1960×3540, `full` → phone (`zoomed-out`), KTX2,
      res 1.102, 1080×1951, `half`. Pixel 8, Desktop site: the same, 1080×2126.
    - Galaxy S24 (Exynos), Samsung Internet, Desktop site, landscape: WebP → KTX2; res 2, `half`
      unchanged.
    - Galaxy Tab S9, portrait: WebP, res 2 → KTX2, res 1.633 (1600×2423), `full` both. Landscape,
      not zoomed out: WebP → KTX2 by its GPU (`phone-gpu`); res 2, `full` unchanged. Pixel Tablet
      (Mali) the same.
    - Galaxy Z Fold6 inner screen: WebP, res 2, `full` → KTX2, res 1.894 (1856×2013), `half`.
    - Budget phone (DPR 2, 360 px), Desktop site: res 2 (1960×4050), `full` → res 1 (980×2025,
      the 1:1 floor), `half`; KTX2 both (4 GB).
    - iPhone on an operator page with no viewport meta (Safari zooms it out): res 2 → res 1.194
      (1170×1993), KTX2 and `full` unchanged.
    - ARM Chromebook with touch (Snapdragon 7c), tablet mode: WebP → KTX2 (`phone-gpu`); as a
      laptop (touchpad): unchanged.
    - Unchanged, by the fixture's literal copy of the old rule: iPad in desktop mode, iPhone,
      Pixel 9 Pro, Windows touch laptop (touchpad, and folded into a tablet: `windows-gpu`),
      Snapdragon Surface, 4K touch cabinets on Linux (`desktop-gpu`, the S25's very UA) and on
      Windows, 1080p touch cabinet, Brave tablet with a masked GPU, a touch kiosk without WebGL,
      every screen without touch (Windows, Mac, a 4 GB laptop, the current-games harness).
  - **`?perf=1`**: the Copy is `perf: 6` with `device` (class, reason, the GPU when it was read,
    touch points, coarse pointer, zoom, screen, screen pixel ratio, KTX2 or not, art tier); the
    HUD has a `device` line.
  - **Verified here:**
    - `apps/lines/src/game/deviceClass.fixture.ts` (new, in `check:all`): 380 checks over 26 real
      device signatures and 16 GPU names; every row's class, reason, GPU read, format, resolution,
      canvas and 4K tier, `same` rows equal to the old rule, phones checked against their own
      screen's pixels, the pins, and a stubbed browser (signals read once; one 1×1 context, lost;
      none without touch or under a pin). 22 planted mutations, each caught (each gate, each GPU
      family list, Direct3D, the zoom, the zoom-in, the floor, the pin order, the memo, the probe's
      size and loss, the art tier's ratio, the slack and a slack too wide).
    - Chromium emulation (`scripts/playtest/device-class-probe.mjs`, the harness's base and head
      `lines` runtimes; the S25 as Chrome's desktop UA, 5 touch points, coarse pointer, DPR 2.8125,
      a 384 px screen, the viewport meta dropped so the page lays out 980 wide at zoom 0.392, and
      the Adreno 830's name): before, `image.webp` + `page.webp` and a 1960×3544 canvas at res 2;
      now `image@half.ktx2` + `page@half.ktx2` (transcoded to `astc-4x4-unorm`), 1080×1953 at
      res 1.102, `device` `phone`/`zoomed-out`; with `?quality=high` the `@half.webp` files. A
      1280 px tablet at zoom 1 with the Adreno 740's name: `phone-gpu`, the full `.ktx2` files;
      with SwiftShader's own name: `desktop-gpu`, the same WebP files and canvas as before. The
      same desktop UA without touch at DPR 1 and 2: the same files and canvas on both builds.
    - The current-games harness's browser reports 0 touch points, `pointer: none`, DPR 1 and
      zoom 1: `no-touch`, no GPU read, resolution 1, as before. Current-games harness, local,
      determinism mode, `b7701125` vs this branch (release builds; the game list rebuilt from R2,
      as this machine has no `PIPELINE_GAMES_URL`, so 34 rows where CI lists 21): the `base`
      scenario of every live game, `14 pass · 1 fail · 19 not rendered · 0 changed screen(s)`,
      56 of 56 screens the same. The fail is `cloud`: main's runtime stalls at the same step on
      both sides (0 of 2 screens changed). Not rendered: 9 desktop builds, 7 unpublished, 1 global,
      `salmons` (main refuses it: no `?rooms_url=`), `test-card` (main stalls). Every scenario of
      `overlay-buffaloduel` (17/17) and `holdandwintestsolo` (11/11): `2 pass · 0 fail · 0 not
      rendered · 0 changed screen(s)`. The rest ran `base` only: the change acts at boot (the
      class, the canvas resolution, which art registers), and every scenario of every game was
      ~6 h on this shared machine; CI's run on the PR plays them all. One unit (`test1` on main)
      hung when its browser stopped answering; it was rendered again from the same frozen plan.
    - `check:svelte` at baseline (pixi-svelte 14, lines 145); `check:all --only packages/pixi-svelte`
      18/18, `--only apps/lines` 18/18, `--only art-tier` 1/1; `check:element-fx`,
      `check:agents-knowledge` pass; Prettier and ESLint clean on the changed files.
  - **Not verified:** a real phone, tablet or cabinet (Open items: the owner's S25 reading); the
    exact float Chrome reports for the zoom; the desktop-mode UAs of Samsung Internet and Firefox
    (the rule does not read them past "not iOS/Android"); how a tablet wider than 980 px lays out
    in Desktop site mode (the fixture takes it as not zoomed out, so its GPU decides).

- 2026-11-12 — **One key press is one action: a press belongs to the newest hotkey listening for it,
  so Space does what a tap does** (branched from `main` at `1f481967`; owner-approved, "also do the
  tap screen fix", for the two doubles the "One Space on a start screen" entry below found).
  - **What was double** (traced on trace copies of `1f481967`'s runtime):
    1. **A free-spin big win** (`bookofborutremake`): `WinGate`'s post-count-up dismiss and the
       authored `bigWin` screen's tap are both up (`continuePressCount` 2), and one Space ran both
       (`dismissNow` and the screen's complete). A pointer tap runs only the newest
       (`ContinuePressMask`), whose `releaseWinDismissHold` also lets the gate go.
    2. **`overlay-buffaloduel`'s big-win count-up**: no celebration lock covers it
       (`isCelebrationLocked()` false), so one Space slammed the round (the spin hotkey) and stepped
       the count-up (`CountUpInteraction`) at once. A tap on the screen only steps the count.
    3. Behind both: every `OnHotkey` heard every press and decided alone, so only each one's
       `disabled` read kept a surface heard first from handing the key-down to one heard after it.
  - **What changed** (`components-shared`; the ledger and the hold rule stay as the entry below
    left them):
    1. **`EnableHotkey`** hands each hotkey event its press, still opened before the key-down goes
       out (`HotkeyPress.owner`).
    2. **`OnHotkey`**: a hotkey with an `onpress` takes the press it acts on. At the key-down,
       before any hotkey acts, the press goes to the newest listening one that would act on it
       (enabled, its key, not a repeat it ignores; `hotkeyPress.ts` `join`/`owns`); the others let
       the whole press pass, key-up included. Newest is the surface in front, the mask's pick. A
       hotkey with no `onpress` (hold-to-spin) takes nothing and sees every press. Its listen filter
       moved verbatim to `listensTo` (`pressAfterArm.fixture.ts` pins it there).
  - **What a player sees change** (approved): Space during a big-win count-up that no celebration
    lock covers (`overlay-buffaloduel`, `commonoverlayproject`) only steps the count on (a tier,
    or to the total), as a screen tap does; the win then waits for a dismiss press instead of the
    round ending at once. Two
    continue surfaces up together take one Space each, the newest first, as taps. The celebration
    lock is unchanged (the owner was not asked).
  - **Before / after** (unminified trace copies of `1f481967`'s runtime and the branch, published
    snapshot + the real test server, real clock, a Space every ~1.6 s):

    | presses that did two things                           | base    | branch  |
    | ----------------------------------------------------- | ------- | ------- |
    | `bookofborutremake`, forced free-spin round, Chromium | 1 of 39 | 0 of 39 |
    | `overlay-buffaloduel`, three 40× wins, Chromium       | 1 of 29 | 0 of 29 |
    | `overlay-buffaloduel`, three 40× wins, WebKitGTK      | —       | 0 of 18 |

    The start screen stays fixed (5 runs a side each, WebKitGTK 300 ms, Chromium held 700 ms,
    `overlay-buffaloduel` in WebKitGTK at 300 ms: 0 bets on both sides, every press continued).
    At the free-spin overlap the branch's Space ran only the authored tap, and the round went on
    through the same sequence. On `overlay-buffaloduel` each of the branch's Spaces during the
    count-up went to `CountUpInteraction` alone and stepped the count (`stepOrSkip`, as a screen
    tap does; two presses in Chromium, three in WebKitGTK), then one dismissed the win; base's one
    Space slammed the round and stepped the count together.

  - **Single-action Space behaviours on the branch** (trace copies, both browsers): the start
    screen continues with no bet; a press at idle bets once; a press 400 ms later slams; an 8 s
    hold bets and chains the next round; a press after it bets once. In Chromium, with turbo on,
    of ten 700 ms holds from idle three had the press's own round end before the hold registered
    and `continueFromIdle` start the next one, and one landed on a big win with two continue
    surfaces up: the authored tap took it alone and the hold into idle bet nothing.
  - **Current-games harness** (local, determinism mode, base `1da1ac1e`, whose runtime is
    `1f481967`'s, vs the branch, unminified): `bookofborutremake` 17/17, `holdandwintestsolo`
    11/11, `getting-hot` 11/11, `test1` 17/17, stand-in `cg-lines` 17/17 byte-identical on the
    same frames;
    `overlay-buffaloduel`, `commonoverlayproject` and `overlay-wallstreet` 14/17 each: their
    `big-wins` `bigwin-x40`, `x70` and `x120` changed (9 screens), the other 14 identical.
    - **What the changed captures show: the same screen, reached later.** The scenario's `settle`
      presses Space every 600 frames until the game is idle. On base the first press during the
      big-win count-up slammed the round and stepped the count, so the round ended; on the branch
      it only steps the count and the next press, 600 frames later, dismisses the win. So each
      later win lands +601 or +602 frames later per settle (`overlay-buffaloduel` x40 +601, x70 and
      x120 +1,203; `commonoverlayproject` +602 each; `overlay-wallstreet` +602, +1,204, +1,806).
      The captures show the same tier banner, amount, balance, win and board; what differs is
      what runs on the absolute clock: the spin button's turning ring, the pot crowns' glow, the
      coins at the pots and the coin fountain, a banner's sheen, a symbol's loop and the HUD clock
      (12:02 against 12:03). On `overlay-wallstreet`, whose big-win count is still running at
      capture, the count reads a few frames apart too (x70 $14.14 against $14.28, x120 $14.80
      against $14.81): the capture is anchored by an `until winAbove` step that polls in 10-frame
      batches, so a 602-frame shift moves it a few frames within the count.
    - **The harness is not changed.** It already presses the way a player now must: it keeps
      pressing until the game is idle. A frame-exact anchor would still leave every looping
      animation and the clock at another phase, so the screens would still differ; a pointer tap
      instead of Space would hide the keyboard change; and a PR that edits `scripts/current-games/`
      fails its own `current-games` verdict by rule (`verdict.mjs` `HARNESS_SOURCES`).
    - **CI will read red**: a row with a changed screen fails. Of the games rendered here that is
      3 fail and 9 changed screens. The live lines games not cached here (`overlay-wallstreet2`,
      `overlay-wishworld`, `particlespin`) run the same `big-wins` scenario; the overlay copies
      among them likely add 3 changed screens each, so expect about "… · 5 fail · … · 15 changed
      screen(s)". The changes are the approved behaviour, shown later in time; the owner approves
      the screens.
  - **Gates:** `onePress.fixture.mjs` (52 checks: the entry below's start screen, plus a continue
    heard first, two continue surfaces and a count-up beside a live spin hotkey, each reproducing
    the double under the shipped rule and acting once under the fixed one; the one-action presses;
    the listen filter; the ledger and its owners; the wiring in source). 29 of 29 mutations (the
    ledger, the owner rule, the listen filter, `OnHotkey`, `EnableHotkey`, `EnableSpaceHold`) each
    fail it, and so do the components as `main` has them (6 pins). `check:all` for
    `components-shared` (1), `utils-shared` (1), `engine-game` (17), `apps/lines` (17);
    `check:svelte --only` at baseline for `packages/components-shared` (10), `apps/lines` (145)
    and `packages/engine-game` (36); `check:agents-knowledge`; Prettier and ESLint, from the repo
    root, clean on the changed files.
  - **Not verified:** a real iPhone; the minified build; the live games not cached here
    (`overlay-wallstreet2`, `overlay-wishworld`, `particlespin`, `test6`, `test2`,
    `hw-3pots-sample`, `borut-pots-sample`; CI renders them); the dev games
    (`apps/{cluster,ways,scatter,price}`), whose own `PressToContinue`s now also take a press one at
    a time, the newest first.

- 2026-11-12 — **The Hold and Win respin board is kept from its first feature on: hidden between
  features instead of destroyed, its cells and a view per held seat kept, every view vacant and its
  art put away** (on `main` at `6817f942`; the last ranked churner of the iPhone plan, churner
  2's "bonus board mounting and unmounting whole").
  - **Why it was built and destroyed whole:** `RespinBoard.svelte` drew its `BoardContainer` inside
    `{#if board}`, with `board = stateRespinBoard.shown ? currentRespinBoard() : null`, and
    `showRespinBoard()` / `hideRespinBoard()` (`stateRespinBoard.svelte.ts`) flip `shown` at each
    feature's trigger and end. Every feature mounted the board: its five layers, a `RespinCell` and
    its mask per open cell, then the cells' views and `Symbol`s as the first respin rolled. Its
    end destroyed all of it, with every held coin (`{#each stateRespinBoard.held}`: a
    `RespinHeldSymbol`, its `Symbol`, its rig and its label each). Chromium, determinism mode,
    `overlay-buffaloduel` `pot:red`, frame by frame: the show frame built 189 objects, 46 of them
    the board's; the first respin built ~250 more in its cells; the end frame destroyed 1,185, 727
    of them the board's. The rest of those two frames is the feature's flow screens (below).
  - **Where kept ends, and why:**
    - **Kept:** the board's container and its layers; the cells (the component, its mask, its
      views with their `Symbol` containers, kept sprite, and parked rig, flipbook and win frame);
      the held coins, one view per seat (`createSeatViews`).
    - **Still mounted per feature:** the tiles, the locked cells, the counter, the dials, and each
      coin's rig-bound effects. An authored Cell Tile is a component instance with clocks of its
      own, which would keep running hidden, and no current game authors one. Locked cells are a
      sprite, or a panel and a text, on expanding boards only. The counter and dials carry a
      mount timer and pulses each. A coin's bound effects are let go while its rig is parked, as an
      unmount lets them go (2026-11-12, below). The flow screens are mounted per show by
      `FlowV2Mount`, for every game (not this change).
    - **Mounted at the first feature, then kept; not pre-mounted at boot.** The cells are built
      for the feature's respin mode (`ensureBoard`: its reels, rows and strips) only when a feature
      shows the board, and a game can have several modes. Pre-mounting would build a board for a
      mode no feature has asked for. Kept from the first feature on, the board holds only what that
      feature built: no texture, rig data or sheet that was not already resident, and no emitter.
      Resident textures after two features (`?perf=1`) are the same on both sides (below).
  - **What a kept part does at each feature, so it draws what a fresh board would**
    (`apps/lines/src/game/respinBoardKeep.ts`):
    - **Hidden, the board neither updates nor draws.** `BoardContainer` is hidden (its new
      optional `visible`). Each cell is `away`: its window shows nothing, so every view is vacant,
      its art put away (a rig off the ticker, a flipbook stopped, the sprite hidden, labels,
      layers and bound effects let go). The held layer draws no seat.
    - **A cell keeps its component** across features (the same board's cells). Shown again, the
      symbols its window shows start through entries, as a new mount's would, which is how a view
      already starts each symbol it is handed within a feature. Its paint order is the order a
      board mounted for this feature appends the cells in: those open at the show in list order,
      then each cell that opens later (`createVisitOrder`, as the cell's `zIndex`). A kept cell
      sits wherever an earlier feature appended it, so an expanding board shown with more rows
      than the last feature ended on would otherwise paint its new rows last.
    - **A held coin is a view of its seat.** A coin coming to a seat is an entry (its art, rig at
      t=0, label, Element FX and beat gate start as a mounted coin's did); a seat left empty is
      vacant; a coin whose symbol changes in place (an upgrade, a mystery) keeps its entry, as it
      kept its component. Views run in the held order, the empty seats last, so coins start in
      the order their components mounted. The label pops a mount started (`coinStick`, a count
      landing, an enhancement readout) start at each entry and never while the seat is empty.
  - **Before / after, exact** (`6817f942` vs the branch, unminified; Chromium, determinism mode,
    1280×720, the same deal and frames on both sides, every frame counted by a probe on
    `Container`'s constructor and `destroy`; two features of one session each; particles left
    out, as they are the same on both sides; the show and end frames hold the flow screens too):

    | per feature, without particles             | built / destroyed             | `RigView`s built | show frame built | end frame destroyed | kept, hidden after |
    | ------------------------------------------ | ----------------------------- | ---------------- | ---------------- | ------------------- | ------------------ |
    | `overlay-buffaloduel` `pot:red`, 1st       | 5,867 / 5,340 → 5,867 / 4,673 | 594 → 594        | 189 → 189        | 1,185 → 528         | 637                |
    | `overlay-buffaloduel` `pot:red`, 2nd       | 2,106 / 2,006 → 1,849 / 1,743 | 194 → 186        | 176 → 130        | 746 → 405           | 637                |
    | `holdandwintestsolo` `trigger`, 1st        | 2,980 / 1,515 → 2,980 / 587   | 49 → 49          | 209 → 209        | 899 → 179           | 812                |
    | `holdandwintestsolo` `trigger`, 2nd        | 2,791 / 2,123 → 2,167 / 780   | 46 → 35          | 158 → 90         | 1,144 → 217         | 1,357              |
    | `getting-hot` `trigger,jackpot:GRAND`, 1st | 3,775 / 2,557 → 3,481 / 945   | 91 → 86          | 215 → 215        | 937 → 93            | 940                |
    | `getting-hot` `superBonus` (5 rows), 2nd   | 3,050 / 2,504 → 2,090 / 1,036 | 72 → 53          | 260 → 208        | 909 → 82            | 1,181              |

    The first feature still mounts the board, so it builds what it did; a seat reused within a
    feature already saves (`getting-hot`, whose collector bonus lets coins go and holds new
    ones). The second builds 12–32% fewer objects and destroys 13–63% fewer, and its end frame
    destroys 46–91% fewer. What the kept board holds hidden grows from one feature to the next
    while its views first draw another kind of art, and is bounded: two views a cell at most, one
    a seat, each keeping at most one sprite, one rig, one flipbook and one win frame. Eight
    features of one `holdandwintestsolo` session (branch, the same probe, a capture every 30th
    frame): 812, 1,358, 1,404, 1,458, 1,504, 1,565, 1,574 and 1,657 objects kept after each,
    1,203 of the last a rig's meshes. Its cells reached 30 views (two each) and its seats 15 (all
    of them), and no cell's view held more than one rig.

  - **WebKitGTK, real clock** (the churn sweep's method: published snapshot + test server,
    `?perf=1`, 400×230 over its own `WebKitWebDriver`; base and branch interleaved, four runs a
    side on `overlay-buffaloduel`, two on the others; each session two or three forced features,
    then 12 s idle and four spins; counts per feature without particles; emitters are
    `ParticleEmitter` and `BakedEffect` mounts in an instrumented copy; "largest drop" is the most
    objects one second destroyed, the board coming down):

    | per feature, WebKitGTK                | built / destroyed             | rigs started | emitters  | excess s    | largest drop |
    | ------------------------------------- | ----------------------------- | ------------ | --------- | ----------- | ------------ |
    | `overlay-buffaloduel` `pot:red`, 1st  | 4,844 / 3,180 → 4,701 / 2,404 | 339 → 323    | 296 → 283 | 13.9 → 11.9 | 1,009 → 392  |
    | `overlay-buffaloduel` `pot:red`, 2nd  | 4,437 / 4,005 → 4,087 / 3,563 | 443 → 426    | 297 → 302 | 14.8 → 12.1 | 861 → 353    |
    | `commonoverlayproject` `pot:red`, 1st | 4,594 / 2,834 → 4,769 / 2,310 | 239 → 241    | 676 → 747 | 12.0 → 13.4 | 836 → 399    |
    | `commonoverlayproject` `pot:red`, 2nd | 2,640 / 2,120 → 2,484 / 1,753 | 151 → 141    | 463 → 502 | 8.9 → 6.7   | 573 → 275    |
    | `holdandwintestsolo` `trigger`, 1st   | 2,927 / 1,500 → 3,091 / 549   | 44 → 41      | 12 → 12   | 2.9 → 2.6   | 915 → 177    |
    | `holdandwintestsolo` `trigger`, 2nd   | 2,095 / 1,443 → 2,008 / 603   | 32 → 35      | 11 → 11   | 2.0 → 1.7   | 796 → 169    |

    Machine load stayed at 11–29 on 4 cores throughout (other agents' builds and browsers), so
    a feature's excess swings by ±40% between runs of one build (`overlay-buffaloduel`'s second
    feature: 11.9–17.4 s on the base, 7.4–16.7 s on the branch). The counts are the measure. A
    real-clock count also follows the frames drawn: rolling art starts per frame drawn, so a run
    that drew more frames built more, which is why the exact counts above are read in determinism
    mode. The end-of-feature destroy falls 52–81% and stays a fraction of a feature's churn: a
    feature is mostly its respins (a new `RigView` when a view changes skeleton, 30–55 a second
    of respins on `overlay-buffaloduel`) and its particles (20–67% of what it builds). Emitters
    and particles are unchanged; they follow the frames drawn.

  - **The hidden board adds nothing per frame:**
    - In the base game after the features, the branch ticks the same rigs (66, 65, 2), issues the
      same draw calls (27.6, 37.7, 22.5) and runs the same emitters (18, 18, 0) as the base, in
      every WebKitGTK and Chromium run.
    - In a profiled copy (instrument-prof2, Chromium), the board's components ran no effect and
      read no derived over the 12 s idle and the four spins after the features.
    - Per frame, WebKitGTK idle JS−render + after the tick was 12.2 → 9.9 ms
      (`overlay-buffaloduel`), 8.5 → 9.4 (`commonoverlayproject`) and 2.3 → 2.2
      (`holdandwintestsolo`). A spin's JS−render / after was 17.3 / 25.7 → 16.0 / 20.6,
      11.7 / 11.1 → 11.4 / 10.4 and 2.3 / 5.1 → 2.2 / 4.7. All of these are within the noise.
  - **Resident memory:** textures are the same on both sides after the features (WebKitGTK
    289.3, 174.8 and 225.7 MB; Chromium 290.8 and 226.1). The JS heap after two forced garbage
    collections (Chromium, `--enable-precise-memory-info`, one run a side) is 53.2 → 57.0 MB on
    `overlay-buffaloduel` and 50.5 → 57.3 MB on `holdandwintestsolo`: the kept board's components
    and display objects (640–1,360 objects after two features, up to ~1,660 after eight, above).
    Chromium real clock, one run a
    side: no page errors, the same counts within the frames drawn, and the same per-frame rigs,
    draws and emitters. Its times ran at 5–8 fps under the load and are not comparable.
  - **Parity:**
    - **The current-games harness**, local, determinism mode, base (`6817f942`) vs the branch,
      unminified, every scenario: every capture byte-identical and on the same frame.
      `overlay-buffaloduel` 17/17, `commonoverlayproject` 17/17, `holdandwintestsolo` 11/11,
      `getting-hot` 11/11 (its published snapshot of 2026-11-12, through the partner-wire mock),
      `bookofborutremake` 17/17, stand-in `cg-lines` 17/17 (90 of 90).
    - **Two features of one session, frame by frame.** The harness plays one feature a session,
      so the kept board is never shown again in it. The captures used determinism mode, 1280×720,
      the harness's serve, browser and play libraries, every 3rd frame and the sha-256 of each
      capture, with the counting probe on both sides. Each run went from the trigger through the
      respin landings, the held layer, the counter and the end tally, back to the base game and
      idle, and a tap 300 frames after the board came down where the game held for one. Every
      capture was byte-identical and on the same frame:
      - `overlay-buffaloduel` `pot:red`, tapped past its intro: 1,160/1,160. The first feature had
        519 captures with the board up, the second (the kept board) 109.
      - `holdandwintestsolo` `trigger`: 1,191/1,191, 314 and 497 with the board up.
      - `getting-hot`, `trigger,jackpot:GRAND` then `superBonus`: 1,474/1,474, 510 and 624 with
        the board up. The second is a Force 5 super bonus, opening five rows on the kept board
        (the first feature's cells kept, new ones for the rows it adds), its locked cells and
        dials mounted again. The first holds a GRAND jackpot coin and shows its jackpot win.
      - 3,825 captures in all, 1,230 of them on a kept board.
  - **Gates:**
    - `respinBoardKeep.fixture.ts` (new). The cells' paint order is checked against a freshly
      mounted board over 400 random runs (24,000 steps): features shown with some rows open, rows
      unlocking and closing, the board put away, another mode's board. The seats are checked
      against a component keyed by seat over 400 runs (20,000 steps, 6,341 coins held, 1,935
      changed in place). Source pins cover `RespinBoard`, `RespinCell`, `RespinHeldSymbol` and
      `BoardContainer`. Each of 29 mutations of the helpers and the wiring fails it.
    - `check:all`: `apps/lines` (18) and `pixi-svelte` (18).
    - `check:svelte --only` at baseline: `apps/lines` 145, `packages/pixi-svelte` 14,
      `packages/engine-game` 36.
    - `check:engine-game` and `check:element-fx`.
    - `verify-pot-meter-mount`, `verify-board-paint-order`, `verify-swap-in-place-mode`,
      `verify-symbol-wrap-context`, `verify-symbol-seat`, `verify-stepped-grid`,
      `verify-tumble-pattern`, `verify-win-explode-pop`, `verify-symbol-overflow`,
      `verify-board-tiles` and `verify-win-beat-budget`.
    - The launcher's `check:respin-land`, `check:jackpot-coin-art`, `check:symbol-layers`,
      `check:clear-reel`, `check:symbol-fx`, `check:coin-label` and `check:respin-counter-text`.
    - Prettier and ESLint clean.
  - **Found, not fixed:**
    - **A feature's flow screens still mount and unmount per feature.** `FlowV2Mount` mounts
      `respinBackground`, `respinBoard`, `respinCounter`, `totalWinBar`, `letters` and the pots
      overlay's screen at each show and destroys them at each hide. That is the show frame's other
      ~140 objects and the end frame's other ~460 on `overlay-buffaloduel`. Keeping a flow screen
      would mean putting it away hidden (its rigs, effects and timelines stopped) and starting it
      again in place at the next show. `screenSlots` restarts a screen in place, but does not put
      it away. It is a change for every game's screens, with its own parity work.
    - **A coin's rig-bound effects still mount per play**, so emitters and particles per feature
      are unchanged (the 2026-11-12 entry below, "found").
    - **A view whose rig changes skeleton builds a new `RigView`** (`RigProvider`'s
      `{#key rigData}`). Most of an `overlay-buffaloduel` feature's ~420 rigs come from this, as
      the cells roll from one coin to another.
    - **The kept board's memory:** 640–1,660 display objects (most of them kept rigs' meshes) and
      ~4–7 MB of JS heap between features, no texture. The same Copy on a 4 GB phone would say
      whether that matters.
    - **In WebKitGTK, one Space on `holdandwintestsolo`'s start screen can also spin**, as found on
      `bookofborutremake` (2026-11-12, below). In the first WebKitGTK pass the base session lost
      its first Space to the start screen and the branch's spun, so the sessions are compared by
      feature, not by spin.
  - **Not verified:**
    - A real iPhone. The owner's `perf: 5` Copy is the test.
    - The minified build.
    - Per-frame times on a quiet machine.
    - A coin board (`isCoinBoard`: never hidden, its held layer emptied between rounds). The
      fixture's seat model covers it; no current game is one.
    - A project with a Cell Tile component (the tiles are mounted per feature, as before) or with
      several respin modes (another mode's board builds new cells; the fixture models it).
    - A resize or a locale change while the board is hidden.

- 2026-11-12 — **One Space on a start screen continues and no longer also bets a spin: hold-to-spin
  continues from idle only for a press a round started during** (branched from `main` at
  `6817f942`; the owner asked for this fix of the "found, not fixed" in the 2026-11-12
  `churn-hotspots` entry below).
  - **The traced cause, not the recorded guess.** Traced in WebKitGTK and Chromium on an
    instrumented copy (each hotkey's reading of each event, the actor's states, each
    `runSpinOrSlamStop` with its stack), on `6817f942` and on `f536cf85`, the build the "found"
    note measured:
    1. The spin hotkey (`Game.svelte`'s) read `disabled: true` and did nothing. In every traced
       run it subscribed before the start screen's, and the screen completes asynchronously, so
       the guessed order (the continue first, its completion re-enabling spin) never happened.
    2. The press went to the start screen's tap (`TapToContinue` → `PressToContinue`) and to
       `EnableSpaceHold`, whose `OnHotkey` starts a 400 ms hold timer on every press.
    3. Dismissing the screen mounts the base game and blocks the page: the key-up was handled
       0.4–1.8 s after the key-down, and the 400 ms timer ran first (the hold at 0.48–1.24 s).
       WebKit runs a due timer before the queued key-up; Chromium usually does not, but did on
       this loaded machine, and a Space really held past 400 ms reaches the same path anywhere.
    4. The player is in, so `ResumeBet` (`ready={isPlayerIn}`, `Game.svelte:2320`) broadcasts
       `resumeBet`, and the actor's resume check leaves idle for 3–72 ms with nothing to resume.
    5. `EnableSpaceHold` stamped `roundStartedAt` whenever the game was not idle
       (`EnableSpaceHold.svelte:33–35`), so `continueFromIdle` (`:43`) took the resume check for a
       round this press started and bet one. Before the 2026-10-01 resume gate that check ran at
       boot, before any press; since then the 2026-09-28 rule ("a Space held through the loading
       tap … places no bet") did not hold.
  - **What changed** (`components-shared`, one commit; every game that boots the runtime gets it,
    as the authored-HUD path (`Game.svelte`) and the coded HUD (`UIDefault`) mount the same
    `EnableSpaceHold`):
    1. **`src/hotkeyPress.ts`** (new): the key presses in progress, one record per press (OS
       auto-repeats included), per event emitter. `EnableHotkey` opens a press before it
       broadcasts the key-down, so whatever the key-down sets off finds it, and closes it with the
       key-up or when focus leaves the page. The hotkey event is unchanged.
    2. **`EnableSpaceHold`**: a `bet` while Space is down marks that press, and `continueFromIdle`
       starts the next round only for a marked press, whatever started it. The idle `$effect`,
       `pressStartedAt`, the `onpress`/`onpressend` and the blur handler are gone.
  - **Before / after** (unminified builds of `6817f942` and the branch, the published snapshot and
    the real test server as the current-games harness serves them, real clock, base and branch
    interleaved; WebKitGTK 400×230 as MiniBrowser over `WebKitWebDriver` on Xvfb, headless
    Chromium; key presses through WebDriver / Playwright key actions unless noted; "both" = the
    press dismissed the start screen and a bet left the page; in every run of both sides the
    screen was up and the press dismissed it, and no page errors):

    | one Space on the start screen                                   | base `6817f942` | branch |
    | --------------------------------------------------------------- | --------------- | ------ |
    | WebKitGTK, `bookofborutremake`, a 300 ms press                  | 9/10            | 0/10   |
    | WebKitGTK, `bookofborutremake`, the churn sweep's press (\*)    | 3/10            | 0/10   |
    | WebKitGTK, `overlay-buffaloduel`, 300 ms, 15 s after the screen | 10/10           | 0/10   |
    | Chromium, `bookofborutremake`, a 300 ms press                   | 5/10            | 0/10   |
    | Chromium, `bookofborutremake`, held 700 ms                      | 6/10            | 0/10   |
    | Chromium, `overlay-buffaloduel`, held 700 ms, 15 s after        | 10/10           | 0/10   |

    An earlier pass of the same six series (base against the one-owner build, below) read base 8,
    8, 10, 7, 6 and 10 of 10, its branch 0 in each: base's rate moves with the machine's load. On
    `f536cf85` the traced copy reproduced it 2 of 2 with the churn sweep's press.

    (\*) a synthetic 80 ms key-down/key-up 30 s after navigation, `?perf=1`, `FORCE_TRIGGER=1`: on
    base each one paid a whole forced free-spin round. A miss on base is a press made while the
    game still loaded, so the player got in after the hold. The machine was shared (load 13–27 on
    4 cores), which is why Chromium shows it on a 300 ms press here and did not in the earlier 2
    runs.

  - **Single-action Space behaviours on the branch** (trace copies, both browsers, the same on
    base): the start screen continues with no bet; a press at idle bets once; a press 400 ms later
    slams; an 8 s hold bets and chains the next round (`continueFromIdle` saw the press's round
    still running and left it to `checkSpaceHold`); a press after it bets once. In Chromium, the
    free-spin intro/outro and big-win taps continue through a forced free-spin round as on base,
    and with turbo on, of eight 700 ms holds from idle, once the press's own round ended before the
    hold registered and `continueFromIdle` started the next one (the 2026-09-28 path); a hold over
    a round still running only slammed it.
  - **Parity:** current-games harness, local, determinism mode, base `6817f942` vs the commit,
    unminified, every scenario, every capture byte-identical and on the same frame:
    `bookofborutremake` 17/17, `overlay-buffaloduel` 17/17, `holdandwintestsolo` 11/11, stand-in
    `cg-lines` 17/17 (62 of 62). The harness's Space is a 2-frame tap, so it never reaches the
    400 ms hold this changes.
  - **Gates:** `onePress.fixture.mjs` (new, 27 checks: the start-screen press reproduces under the
    shipped hold rule and continues only under the fixed one; a round another input starts while
    Space is down still counts; the one-action presses; a key held across focus loss; the ledger;
    the wiring in source). 12 of 12 mutations (each line of the ledger, `EnableHotkey` opening the
    press after its key-down or never closing it, `EnableSpaceHold`'s rule and mark, the idle
    stamp put back) each fail it, and so do the components as they were on `main` (6 pins).
    `check:all` for `components-shared` (1), `apps/lines` (17), `engine-game` (17), `utils-shared`
    (1); `check:svelte --only packages/components-shared` at baseline (10);
    `check:agents-knowledge`; Prettier and ESLint clean on the changed code.
  - **Found, not fixed:**
    - **One Space still ran two surfaces in two places** (a free-spin big win's gate dismiss and
      authored tap; `overlay-buffaloduel`'s big-win count-up, slam and skip): fixed the same day,
      one owner per press, owner-approved ("One key press is one action", the entry above).
    - **The hold still registers for a press a continue screen took**: continuous play on and
      turbo forced while it is held. At idle nothing follows (no round runs); mid-round the next
      round chains at the round's end. That is the 2026-09-28 open product call 1, unchanged.
    - **`ResumeBet`'s check leaves idle after every start-screen tap**, for a few ms with nothing
      to resume. Only `EnableSpaceHold` read "left idle" as "a round started"; anything new that
      does would trip on it.
    - **A blocked page can run a due timer before a queued key-up.** `CountUpInteraction` tells a
      tap from a hold by a 300 ms timer, so a quick tap on a blocked page could read as a hold
      (speed-up, no skip). Not seen.
  - **Not verified:** a real iPhone; the minified build; a Hold and Win respin park or a buy flow
    under Space; the dev games (`apps/{cluster,ways,scatter,price}`), which mount the same
    `EnableSpaceHold` through `UIDefault`.

- 2026-11-12 — **The board idle after a win no longer rebuilds the win presentation: a reel view
  keeps its rig art, flipbook art and win frame between plays and starts them again in place, a rig
  keeps its bound clip across beats, and the win line keeps its stroke and stamp** (branch
  `engine/win-presentation-kept-views`, on `claude/nice-albattani-a03tcm` at `06132fd9`; the last
  item of the iPhone plan's step 4, ranked churner 4 of the 2026-11-11 churn sweep).
  - **Why it rebuilt, per pass of the resting win cycle** (`winSymbolCycle.ts` sets each paying
    cell to `win`, then `postWinStatic`, and shows and hides that win's line):
    1. `Symbol.svelte`'s frame band (`{#key restartWhen(showWinFrame || multiplier)}`, then
       `{#if showWinFrame}`): the win frame (`SymbolWinFrame`, a rig with its bound clip) mounted
       as the cell turned `win` and was destroyed at `postWinStatic`.
    2. A rig symbol's win draws on the animating layer (`ReelSymbol.svelte` `animating`,
       `SymbolWrap.svelte` `show`), so the view there started a new entry (`createEntries`) and
       `Symbol`'s `{#key artKey}` mounted its `SymbolRigMain` again, with its rigged effects.
    3. The same art band mounted a view's flipbook win art (`SymbolFlipbook`) per play.
    4. `RiggedFlipbook.svelte`'s `{#key runId}` mounted the frame's bound clip again on every
       beat: each lap of a looping frame.
    5. `WinLine.svelte`'s `{#if lines.length || cue}` and `{#each lines (entry.id)}` mounted the
       container, stroke and stamp per line and destroyed them at each hide.
  - **What changed** (two commits):
    1. **A view keeps its rig art and its win frame** (`<RigProvider parked restart>`,
       `pixi-svelte/src/lib/rigKeep.ts`). A play is what a mount was (`createEntries` over the rig
       arm; `createWinFrames` for the frame, decided once per visit, and not kept when a visit
       starts under a multiplier stamp, which a mounted frame paints over). Between plays the rig
       is put away: off the ticker, hidden, its rigged effects and clips let go (the parked
       context). Each play starts it again where and when its mount ran, in pre-effects at its
       place in the tree: its update registered again at the end of the ticker (rig events start
       effects whose emitters draw `Math.random`, in the order rigs update), the setup pose with
       no track, and what `BaseRigProvider` measured at mount (size, and a box-less rig's pivot,
       from the first pose; skin; locale, which the setup pose undoes) measured again after the
       track's first pose, as at a mount. A rig with no authored box restarts in place too
       (Rigger imports such as `overlay-buffaloduel`'s `R_WinEffect` frame have none). Symbols
       that are not views mount as before.
    2. **A view keeps its flipbook art the same way** (`SymbolFlipbook`'s `parked`/`restart`:
       hidden, stopped and silent away, its clip from frame 0 and its beat timed again at each
       play); **`RiggedFlipbook` keeps its clip** from its first beat, started again from frame 0
       per beat and hidden and stopped while taken down; **`WinLine` keeps its container, stroke
       and stamp** one line at a time with no big-win run-up (the list path, all lines at once or
       the run-up, is as before), drawing the stroke again per line and reporting the stamp's size
       to each line it is handed.
  - **Before / after** (`06132fd9` vs both commits, unminified; the churn sweep's method: published
    snapshot + test server, `WIN_X=5,5,5`, `?perf=1`, real clock, each "idle after a win" window
    15 s after a paying spin's round ends; WebKitGTK 400×230 over its own `WebKitWebDriver`, two
    interleaved runs a side, 4 windows each; Chromium 734×321, one run a side):

    | per 15 s idle after a line win, WebKitGTK    | `overlay-buffaloduel`           | `bookofborutremake`                     |
    | -------------------------------------------- | ------------------------------- | --------------------------------------- |
    | objects built / destroyed                    | 238 / 217 → 0 / 0               | 562 / 540 → 302 / 299                   |
    | rigs started                                 | 28 → 0                          | 29 → 0                                  |
    | component mounts (instrumented copy)         | 355 → 0                         | 351 → 155                               |
    | DOM nodes added + removed                    | 2,578 → 452                     | 3,038 → 1,577                           |
    | Svelte, total (instrumented copy)            | 1,499 → 1,148 ms                | 405 → 321 ms                            |
    | Svelte, the win presentation's components    | 140 → 32 ms                     | 210 → 118 ms                            |
    | JS−render / after the tick, ms a frame       | 5.0 / 5.9 → 4.8 / 5.5           | 0.8 / 2.5 → 0.9 / 2.3                   |
    | fps / frames over 33 ms                      | 38.7 / 14% → 44.3 / 8%          | 48.2 / 6% → 49.4 / 5%                   |
    | a line-win spin: built / destroyed, rigs     | 1,008 / 782, 70 → 576 / 237, 28 | 3,514 / 3,380, 200 → 2,682 / 2,111, 119 |
    | Chromium, idle 15 s: built / destroyed, rigs | 227 / 197, 25 → 0 / 0, 0        | 385 / 379, 22 → 250 / 247, 0            |
    | Chromium, JS−render / after, ms a frame      | 7.8 / 9.2 → 7.0 / 7.7           | 1.0 / 3.3 → 1.0 / 2.8                   |

    What `bookofborutremake` still builds idle is its win rig's bound effect, started per beat
    (`RiggedEffect`: ~213 particles and the effect's containers per 15 s, unchanged), and the
    info-bar win toast it re-shows each pass. Chromium's no-win spin on `overlay-buffaloduel` (4
    spins a side): 573 / 432 → 530 / 319 objects, 35 → 26 rigs, JS−render / after / late
    11.6 / 11.8 / 13.1 → 10.0 / 10.2 / 12.8 ms a frame; no page errors either side. The machine
    ran the parity harness and the frame captures alongside (load average ~10 on 4 cores, Chromium
    at ~17 fps), so a frame time moves by tens of percent between runs: read the counts. In the
    instrumented copy most of `overlay-buffaloduel`'s idle Svelte time is not the win presentation
    but the flush outside effects and the pots overlay's timeline samples (~1.1 s of 1.15), which
    this does not touch.

  - **Parity:** current-games harness, local, determinism mode, base (`06132fd9`) vs both commits,
    unminified, every scenario, every capture byte-identical and on the same frame:
    `overlay-buffaloduel` 17/17, `bookofborutremake` 17/17, `commonoverlayproject` 17/17,
    `holdandwintestsolo` 11/11 (Hold and Win, jackpot), stand-ins `cg-lines` 17/17 and
    `cg-cluster` 14/14 (93 of 93). The harness captures a line win once, so the win cycle was also
    captured frame by frame (determinism mode, 1280×720, the harness's serve and play libraries,
    sha-256 of each capture, `WIN_X=2`, from the first frame of the seed's first winning spin):
    `overlay-buffaloduel` every frame for 1,500 frames, through the round's own narration of its
    ten wins, 1,500/1,500 identical on the same frames (1,500 distinct pictures), on commit 1
    alone too; then every 2nd frame from frame 1,500 for 2,000 frames into the resting cycle,
    1,000/1,000 (1,000 distinct, the game idle and the cycle replaying in every one);
    `bookofborutremake` every frame for 1,500 frames, the round's five wins and then 823 frames of
    the resting cycle, 1,500/1,500 (1,500 distinct). Hold and Win respin cells are views too, so
    their coin rigs are kept: the respins frame by frame (the 2026-11-11 method, every 3rd frame),
    `overlay-buffaloduel`'s `pot:red` bonus, tapped past its intro, 650/650 identical on the same
    frames (519 with the respin board up, 650 distinct pictures), `holdandwintestsolo`'s forced
    trigger 450/450 (314 with the board up).
  - **Gates:** `rigKeep.fixture.ts` (new: against real `RigView`s on a shared ticker, seven rig
    cases — the win frame twice, a symbol rig with an event twice, one whose state mixes, one with
    no authored box, one with physics — every frame of a play after a play and a stretch away is
    a new view's: pose, events, slot meshes; put away it is off the ticker and moves nothing; the
    ticker order of a play; source pins for the five components), `reelViewPool.fixture.ts` (+ the
    kept rig, flipbook and frame against their keyed bands over 6,000 random steps of entries,
    vacancies, art kinds, wins and stamps, the frame's paint order against the stamp, source
    pins), `winLineKeep.fixture.ts` (new, source pins); 31 mutations (each line of `rigKeep.ts`,
    each component rule, the frame decision, the `Symbol` and `WinLine` wiring) each fail one of
    them. `check:all` for `apps/lines` (17) and `pixi-svelte` (18), `verify-swap-in-place-mode`,
    `verify-board-paint-order`, `verify-symbol-wrap-context`, `verify-symbol-seat`,
    `verify-stepped-grid`, `verify-tumble-pattern`, `verify-win-explode-pop`,
    `verify-symbol-overflow`, `verify-board-tiles`, `verify-win-beat-budget`,
    `verify-pot-meter-mount`, the launcher's `check:symbol-layers`, `check:clear-reel`,
    `check:respin-land`, `check:jackpot-coin-art`, `check:symbol-fx`; `check:element-fx`;
    `check:svelte --only` at baseline for `apps/lines` (145) and `pixi-svelte` (14); Prettier and
    ESLint clean.
  - **Found, not fixed:**
    - **A rig's bound effect still mounts per beat** (`RiggedEffect.svelte`'s `{#key runId}`:
      its `EffectPlayer`, emitters and `RigBoneAttach`; ~15 a 15 s idle window and ~213 particles
      on `bookofborutremake`). Unlike the clip, an emitter started again is not a new one: its
      particles, pool and `Math.random` draws carry over, so keeping it needs its own parity work.
    - **The info-bar win toast re-mounts its text per pass** where a project shows the message
      in the cycle (`bookofborutremake`: `TextBox`, `CatalogText`, `MessageSymbol` with its
      `Symbol` and sprite, ~5 a window). A text component keyed on its message, outside the reel
      views.
    - **`overlay-buffaloduel`'s idle Svelte time is the pots overlay**: ~1.1 s of every 15 s in
      the instrumented WebKitGTK copy goes to the flush outside effects and the timeline samples
      of nodes a timeline plays (`drive.sample()`, `foldBoundTransform`, ~43,000 evaluations
      each a window), not to the win presentation. The largest idle cost left; not looked into
      here.
    - **Empty keyed blocks still re-key** (`Symbol`'s `{#key props.state}` and `{#key artKey}`
      with nothing in them): ~450 DOM nodes a 15 s window, no objects. Cheap since the anchors sit
      in their container's element.
    - `bookofborutremake`'s board glow (`BoardFrame`) still remounts each loop (out of scope: it
      changes pixels).
  - **Not verified:** a real iPhone (the owner's `perf: 5` Copy is the test); the minified build;
    the per-frame times on a quiet machine; the games the local parity runs did not cover (CI's
    current-games run covers every live game); a project that tints its frame per line
    (`tintMode: winLine`) or stamps a multiplier on a winning symbol, which the fixtures model but
    no captured game exercises.

- 2026-11-12 — **WebKit walked every anchor of the Pixi tree on each DOM change; a `Container` now
  keeps its children's anchors in an element of its own, the reel views hand back an unchanged
  list, and a `Symbol` with Element FX keeps its gate connected** (branch `churn-hotspots`, on
  `claude/nice-albattani-a03tcm` at `b027048c`; step 4 of the iPhone plan, "fix the worst
  churners", targets 1–3 of the per-component profile in the 2026-11-11 prop-sync entry below).
  - **One cause behind the three largest WebKit-only costs.** Svelte leaves a comment or text
    node in the page for every block, and `pixi-svelte` renders no element, so every anchor of the
    Pixi tree was a sibling in one run beside the canvas: 10,842 nodes on `overlay-buffaloduel` at
    rest, 4,970 on `bookofborutremake`, the canvas the only element. On every node WebKit inserts,
    removes or moves, it walks the parent's children to the nearest element on each side, so each
    of those costs the length of the run. Measured on `about:blank` (comment siblings, µs an
    operation):

    | siblings                       | WebKitGTK move / insert + remove | Chromium move / insert + remove |
    | ------------------------------ | -------------------------------- | ------------------------------- |
    | 100                            | 1.5 / 1.0                        | 0.25 / 0.35                     |
    | 1,000                          | 12 / 11.5                        | 0.25 / 0.35                     |
    | 5,000                          | 52 / 59                          | 0.4 / 0.35                      |
    | 20,000                         | 347 / 609                        | 0.7 / 0.45                      |
    | 10,000, an element every 100   | 1.5 / 1.5                        | —                               |
    | 10,000, an element every 1,000 | 9 / 10.5                         | —                               |

    The same with a subtree `MutationObserver`, under `display: none`, `display: contents`,
    detached, or in a `<template>` (96–125 µs at 10,000): the walk is in WebKit's core DOM code,
    which iOS Safari shares. So the 2026-11-11 profile's three largest items were DOM work. In a
    book feature, `BoardBase`'s 2,294 effect runs at ~4 ms were mostly a keyed `{#each}`'s moves:
    each time a new board takes the views the last one left, strip order puts their items first
    and Svelte moves each one's ~54 anchors, ~0.2 ms a node. `Symbol`'s ~12 ms teardowns (18 ms
    here) were the removal of its anchors, and `Container`'s destroys and much of its runs were
    the removals and inserts of the blocks under it. The earlier note that the anchors cost
    nothing (detached, nothing moved) was measuring the wrong thing: detaching does not shorten
    the run.

  - **What changed** (three commits, each byte-identical):
    1. **`Container` renders its children inside a hidden `<div>` of its own**, so the page holds
       the Pixi tree as a tree (longest run of anchors 427 on `overlay-buffaloduel`, 84 on
       `bookofborutremake`). It never draws; the canvas host held no other element and nothing
       reads its children. `?perf=1`'s DOM counter counts each node a mutation adds or removes
       with every node under it, so a container mounted with its children still counts them all
       (`churnProbe.ts` `nodesIn`; each `Container` adds one node).
    2. **The reel views hand back the same list while every view in it is the same**
       (`reelViewPool.ts` `keepList`, in `createBoardViews`, `createPoolViews` and
       `createShownViews`). A new array runs a keyed `{#each}` again even when every item is
       kept: a strip change on one reel ran all five reels' board `{#each}`. Book free spins: the
       board's inner `{#each}` runs fall from 5 to under 1 per strip change (3,010 → 560 for ~600
       changes); the filler's only ~14%, as nearly every crossing hands a view a new cell.
    3. **A `Symbol` with Element FX reads its `gate` in a pre-effect.** Its art reports through
       `gate` from Pixi's ticker (a rig's `complete`, every frame for a looping still), outside any
       reaction, and Svelte 5.57 runs an unconnected derived's inputs again on every read once
       anything they read has changed, even to the same value (its version moves only with its
       value). Connected, `ownArt` and `waitsForFx` run only when an input changes; the gate is
       made from the same inputs, in the flush rather than at its next read (`stateFxGate` makes
       an object and nothing else). Four warm book spins: 19,631 runs of the two → 5,199.
  - **Per-component profile, before / after** (the instrumented copy of the 2026-11-11 entry,
    extended to frame Svelte's DOM insert (`append`), removal (`remove_effect_dom`), keyed
    `move` and each derived's evaluation; exclusive ms in WebKitGTK; base `b027048c` vs commits
    1–2, interleaved; book per free spin, as base's warm moments held 20 and the branch's 25):

    | per unit, WebKitGTK                  | book free spins (per free spin) | `overlay-buffaloduel` spins (per spin) |
    | ------------------------------------ | ------------------------------- | -------------------------------------- |
    | Svelte, total                        | 2,748 → 549 ms                  | 2,697 → 718 ms                         |
    | `BoardBase` (all its effects)        | 1,181 → 11 ms                   | 12 → 7 ms                              |
    | `Container` (runs, mounts, destroys) | 846 → 71 ms                     | 1,629 → 86 ms                          |
    | `Symbol` (its own)                   | 0.3 → 0.4 ms                    | 194 → 1.2 ms (14 teardowns a spin)     |
    | DOM insert / remove / keyed move     | 500 / 473 / 1,197 → 9 / 7 / 1.5 | 1,069 / 832 / 153 → 11 / 3 / 0         |
    | the flush outside effects            | 81 → 85 ms                      | 181 → 233 ms                           |
    | deriveds checked outside effects     | 110 → 104 ms                    | 173 → 197 ms                           |

    The runs did not fall (book: `Container` 4,693 → 5,797 runs a free spin, the branch's
    features drew more rigs; buffaloduel: 5,465 → 6,559 a spin over more frames): each run and
    teardown got cheaper. What is left is the flush's own work outside effects (the
    effect tree walk and the batch bookkeeping, ~0.2–0.35 ms a flush in WebKitGTK), deriveds
    checked or run outside effects (the timeline samples of the pots overlay, the reel views'
    `shown`) and the rig path (`BaseRigProvider`, ~100 ms a free spin).

  - **The sweep, before / after** (base `b027048c` vs all three commits, unminified, the churn
    sweep's method: snapshot + test server with its forcing, `?perf=1`, real clock, warm moments;
    built / destroyed, rigs and DOM nodes per moment; late / JS−render / after are ms a spinning
    or round frame; excess is that JS and after-tick time over the idle frame's, summed; WebKitGTK
    400×230 over its own `WebKitWebDriver`, headless Chromium 734×321):

    | moment (game)                           | built / destroyed             | rigs      | DOM nodes       | WebKit late / JS−r / after           | fps         | > 33 ms   | excess s    | Chromium JS−r / after     |
    | --------------------------------------- | ----------------------------- | --------- | --------------- | ------------------------------------ | ----------- | --------- | ----------- | ------------------------- |
    | no-win spin (buffaloduel)               | 599 / 506 → 676 / 579         | 28 → 37   | 4,362 → 4,789   | 13.6 / 26.5 / 36.6 → 2.2 / 7.5 / 8.1 | 16.1 → 30.5 | 48% → 28% | 3.3 → 1.0   | 15.9 / 19.1 → 12.0 / 10.9 |
    | line win (buffaloduel)                  | 787 / 654 → 931 / 714         | 59 → 69   | 10,574 → 9,578  | 1.8 / 7.3 / 16.7 → 0.5 / 4.7 / 6.4   | 24.9 → 31.9 | 29% → 20% | 8.9 → 3.9   | —                         |
    | idle after a win, 15 s (buffaloduel)    | 235 / 239 → 217 / 197         | 17 → 22   | 2,698 → 2,370   | JS−r / after 4.6 / 7.5 → 4.2 / 5.9   | 33.0 → 36.4 | 19% → 17% | 2.8 → 2.1   | —                         |
    | free spins, per free spin (bookofborut) | 1,139 / 1,137 → 1,360 / 1,326 | 82 → 88   | 10,563 → 10,888 | 1.9 / 3.2 / 8.4 → 0.7 / 1.4 / 1.9    | 32.6 → 55.3 | 28% → 2%  | 1.6* → 0.36 | 4.3 / 7.4 → 4.7 / 6.1     |
    | Hold and Win, pots (buffaloduel)        | 5,355 / 5,080 → 7,457 / 7,170 | 318 → 630 | 41,534 → 58,448 | 7.7 / 14.1 / 26.8 → 1.1 / 6.1 / 7.2  | 22.0 → 31.7 | 27% → 24% | 48.0 → 14.6 | —                         |

    The machine ran the parity and frame-by-frame runs alongside (load average 10–16 on 4 cores),
    so a frame time swings by ±40%; read the size of the change, not the last digit. Counts
    follow the frames drawn on the real clock: the branch drew more (a spin's active frames 53 →
    89, the bonus's 1,375 → 1,963) and some art starts per frame drawn, so it built more; in
    determinism mode every frame is the same (Parity). Book: base's warm moments held 20 free
    spins and the branch's 25 (base used its first feature on the start screen: one Space there
    both continued and bet, fixed the same day, "One Space on a start screen" above), so
    per free spin; `*` is the branch's idle frame (base had none clean). The DOM counter now
    counts nodes under a mutated one too, and each `Container` adds one, so DOM nodes stay
    comparable (Chromium no-win spin 4,505 → 4,447).

  - **Parity:** current-games harness, local, determinism mode, base (`b027048c`) vs all three
    commits, unminified, every scenario, every capture byte-identical and on the same frame:
    `overlay-buffaloduel` 17/17, `commonoverlayproject` 17/17, `bookofborutremake` 17/17,
    `holdandwintestsolo` 11/11, stand-ins `cg-lines` 17/17 and `cg-cluster` 14/14 (93 of 93);
    `overlay-buffaloduel` 17/17 on commit 1 alone too. The respins frame by frame (the 2026-11-11
    method, 1280×720, every 3rd frame, sha-256 of each capture): `overlay-buffaloduel`'s `pot:red`
    bonus 650/650 identical on the same frames (519 with the respin board up, 650 distinct
    pictures), `holdandwintestsolo`'s forced trigger 450/450 (314 with the board up).
  - **Gates:** `containerAnchors.fixture.mjs` (new; six mutations of `Container`'s markup each fail
    it), `churnProbe.fixture.ts` (+7 checks: `nodesIn` and `observeDomChurn` through a stand-in
    `MutationObserver`; six mutations), `reelViewPool.fixture.ts` (144 checks, 20 new: a list
    kept exactly while its views are, through whole rolls and respins, and a shorter filler list;
    eight mutations, and the earlier seventeen still fail it), `symbolGate.fixture.mjs` (new; in
    Svelte's client runtime ten reads from outside a reaction re-run the inputs 20 times
    unconnected, 0 connected, with the same gates and reports; four mutations). `check:all` for
    `apps/lines` (16) and `pixi-svelte` (17) with `verify-swap-in-place-mode`,
    `verify-board-paint-order`, `verify-symbol-wrap-context`, `verify-symbol-seat`,
    `verify-stepped-grid`, `verify-tumble-pattern`, `verify-win-explode-pop`,
    `verify-symbol-overflow`, `verify-board-tiles` and the launcher's `check:symbol-layers`,
    `check:jackpot-coin-art`, `check:symbol-fx`, `check:respin-land`, `check:clear-reel` (47 of
    47); `check:svelte --only` at baseline for `apps/lines` (145) and `pixi-svelte` (14);
    `tools/fx-spike` `element-fx` (imports `Container` and pins `Symbol`);
    `check:agents-knowledge`; Prettier and ESLint clean.
  - **Found, not fixed:**
    - **The win presentation remounting per line cycle** (ranked churner 4): its DOM share is gone
      with fix 1; its rigs and display objects are not (the sweep's idle after a win: ~217
      objects and 22 rigs every 15 s, JS−render 4.2 ms a frame). Keeping the frames and labels
      mounted per presentation is the remaining fix, medium risk (rig restarts).
    - **The flush's own cost** (above) and `propsSyncEffect` walking every key per run (a
      `Container` run, the blocks of its children included, is ~10 µs in WebKitGTK now; all of
      `Container` is 71–86 ms of a free spin or a spin): no byte-identical fix found worth it; a
      per-key sync would change the order props are written in.
    - `bookofborutremake`'s board glow (`BoardFrame`) still remounts each loop (out of scope: it
      changes pixels); its DOM share fell 130 → under 8 ms a free spin with fix 1.
  - **Not verified:** a real iPhone (the owner's `perf: 5` Copy is the test); the minified build;
    the per-frame times on a quiet machine (the parity runs shared it).

- 2026-11-11 — **A Hold and Win respin cell draws its symbols through kept views, and a view keeps
  its `Symbol`'s containers and one sprite whatever it draws** (branch `churn-symbol-bands`, on
  `claude/nice-albattani-a03tcm` at `a80a6f58`; step 4 of the iPhone plan, ranked churners 2 and 3
  of the churn sweep below).
  - **What changed** (`apps/lines/src/game/reelViewPool.ts`, Current state):
    - **`Symbol`'s Element FX container is unconditional.** With no Element FX authored it is a
      plain container (no filter, no transform), so it draws the same pixels. It used to exist only
      `{#if symbolFx}`, so a view drawing an FX symbol after a plain one (and back) destroyed and
      rebuilt every band. It is now keyed by `createFxKey`: a symbol whose own cell turns between
      the two within one entry (a wild rewrite, a special expanding, `frozen` turning) still starts
      every band again, exactly as the `{#if}` did; a view's entry does not, because each band that
      draws already starts again on the entry.
    - **A view keeps one sprite of its own** (`artDraw`): mounted the first time the view draws a
      bound sprite, hidden (`visible` on `SymbolSprite`) while the view draws a rig, a flipbook, a
      placeholder or nothing, and handed each sprite cell after. Hidden, Pixi neither draws nor
      measures it. A view moving between rigs and sprites used to mount a sprite per entry. The
      `keepSprite` prop is gone (the sprite hides itself, so the rider's view keeps one too).
    - **`RespinCell` draws its shown strip symbols through views** (`createShownViews`, built on
      `createBoardViews` with every symbol taking a view, and `createEntries` with one counter per
      cell). A symbol keeps one view while it is shown and the views it leaves draw the next; a
      cell builds as many as its one-row window ever shows at once (two). Each entry starts the
      symbol's art as a new mount did, and is the view's `zIndex`, so where two symbols overlap
      in the window the newer one paints over the older, as an appended mount did. A vacant view
      is hidden and not placed. The held layer (`RespinHeldSymbol`) is unchanged.
  - **Before / after** (`a80a6f58` → this branch, both unminified, the churn sweep's method below:
    snapshot + test server with its forcing, `?perf=1`, real clock; warm moments, per moment;
    containers and sprites are built + destroyed; late / JS−render / after are ms a spinning or
    round frame in WebKitGTK; excess is that JS and after-tick time over the idle frame's, summed):

    | moment (game)                       | built / destroyed               | containers    | sprites   | rigs      | DOM nodes         | WebKit late / JS−r / after               | excess s    | Chromium JS−r / after     |
    | ----------------------------------- | ------------------------------- | ------------- | --------- | --------- | ----------------- | ---------------------------------------- | ----------- | ------------------------- |
    | no-win spin (buffaloduel)           | 579 / 483 → 494 / 399           | 498 → 415     | 43 → 26   | 20 → 21   | 4,792 → 4,072     | 36.5 / 72.1 / 120.9 → 26.6 / 58.4 / 88.2 | 5.7 → 4.4   | 12.4 / 13.1 → 9.9 / 10.2  |
    | no-win spin (bookofborut)           | 1,415 / 1,334 → 1,325 / 1,248   | 112 → 111     | 137 → 10  | 76 → 74   | 6,040 → 5,186     | 7.3 / 8.4 / 7.8 → 12.3 / 13.2 / 10.3     | 1.5 → 1.9   | 5.2 / 4.5 → 4.9 / 3.9     |
    | line win (buffaloduel)              | 902 / 788 → 881 / 702           | 828 → 774     | 308 → 216 | 60 → 58   | 11,488 → 9,085    | 7.6 / 18.9 / 43.5 → 3.7 / 16.0 / 37.6    | 11.2 → 7.6  | 10.3 / 11.5 → 8.6 / 9.5   |
    | free spins (bookofborut, a feature) | 9,850 / 9,813 → 10,293 / 10,252 | 310 → 331     | 649 → 10  | 707 → 755 | 103,820 → 103,142 | 3.1 / 5.1 / 17.7 → 3.0 / 5.1 / 17.9      | 43.6 → 44.0 | 3.7 / 5.7 → 3.0 / 4.5     |
    | Hold and Win, pots (buffaloduel)    | 7,674 / 7,303 → 5,559 / 5,278   | 7,157 → 3,062 | 589 → 507 | 376 → 335 | 70,392 → 41,597   | 28.8 / 41.9 / 54.8 → 9.2 / 17.7 / 33.0   | 82.6 → 41.7 | 10.5 / 11.0 → 10.0 / 10.5 |
    | Hold and Win, pots (commonoverlay)  | 7,207 / 7,017 → 6,327 / 6,154   | 3,668 → 2,372 | 72 → 54   | 143 → 155 | 38,478 → 30,715   | 6.0 / 12.8 / 16.9 → 3.4 / 9.8 / 12.6     | 28.9 → 22.0 | 10.8 / 9.3 → 10.6 / 9.2   |

    Each moment ran base then branch back to back (WebKitGTK 400×230 over its own
    `WebKitWebDriver`, headless Chromium 734×321), on a machine shared with another agent's runs
    and a stray WebKit page at ~85% CPU (load average 7–20): the per-frame times are noisy and the
    idle frame itself cost ~2× the churn sweep's, so the counts are the measure. The sprites fall
    95–99% where rigs and sprites alternate (book free spins 649 → 10, Chromium 1,485 → 43), the
    containers about halve in a Hold and Win bonus (Chromium 7,418 → 3,645 and 6,689 → 3,904) and
    the DOM nodes fall 14–41%. Rigs are unchanged by this work (fix 1 of the ranked list); a
    free-spins feature's totals follow how many rigs its spins drew on the real clock (707 → 755
    here), which hides its saving in everything but the sprites.

  - **Parity:** current-games harness, local, determinism mode, `a80a6f58` vs this branch,
    unminified, every scenario, every capture byte-identical and on the same frame:
    `overlay-buffaloduel` 17/17, `commonoverlayproject` 17/17, `bookofborutremake` 17/17,
    `holdandwintestsolo` 11/11 (Hold and Win, jackpot), stand-ins `cg-lines` 17/17 and `cg-cluster`
    14/14 (93 of 93). The harness has no pots scenario for a lines game and its Hold and Win
    captures are a few frames apart, so the respins were also captured frame by frame (determinism
    mode, 1280×720, the harness's serve and play libraries, every 3rd frame, sha-256 of each
    capture): `overlay-buffaloduel`'s `pot:red` bonus, tapped past its intro, 650/650 identical on
    the same frames (518 with the respin board up, 650 distinct pictures); `holdandwintestsolo`'s
    forced trigger 450/450 (314 with the board up).
  - **Gates:** `reelViewPool.fixture.ts` (124 checks; new: the base-art rule, the FX key, shared
    entries, each view building its sprite at most once through whole rolls, and a respin model
    run through the views beside a component per shown symbol, five speeds, frame by frame:
    starts, stops and paint order); 17 rule mutations (respin entries numbered per view, filler
    left out, a view's sprite drawn in the keyed band or while vacant, the FX key moving at an
    entry or never, the source pins on `Symbol`, `SymbolSprite` and `RespinCell`) each fail it.
    `check:all` for `apps/lines` (15) and `pixi-svelte` (16), `check:svelte --only apps/lines` at
    its baseline (145), `tools/fx-spike` `element-fx` (its pin moves with the container),
    `verify-swap-in-place-mode`, `verify-win-explode-pop`, `verify-symbol-wrap-context`,
    `verify-symbol-seat`, `verify-board-paint-order`, `verify-symbol-overflow`,
    `verify-stepped-grid`, `verify-board-tiles`, `verify-tumble-pattern`, the launcher's
    `check:clear-reel`, `check:symbol-layers`, `check:respin-land`, `check:jackpot-coin-art`,
    `check:symbol-fx`; Prettier and ESLint clean.
  - **`commonoverlayproject`'s idle particles are a pool that levels off, not a leak.**
    `@barvynkoa/particle-emitter` builds a particle only when its pool is empty and returns a dead
    one to the pool, destroying it only with its emitter; Pixi's ticker caps a frame's delta at
    100 ms, so an emitter's peak is bounded. Four minutes idle after the start screen, base build:
    WebKitGTK built 10 particles and destroyed none (live 250–630 over the idle cycle, 30
    emitters); Chromium built none (live ~162, 18 emitters). The sweep's ~195 a 15 s idle window
    was the pools still filling to their peak after the game's first mount. Nothing to fix.
  - **Not verified:** a real iPhone (the owner's `perf: 5` Copy is the test); the minified
    build; the per-frame times on a quiet machine (the WebKit times above ran under load); the
    games the local parity runs did not cover (CI's current-games run covers every live game).

- 2026-11-11 — **A layout node a timeline plays no longer re-runs its view's prop sync every
  frame; a rig started again costs ~1.8 ms in WebKitGTK, not ~20, so the `RigView` pool is not
  done** (branch `churn-rig-reuse`, on `claude/nice-albattani-a03tcm` at `a80a6f58`; step 4 of the
  iPhone plan, churner 1).
  - **What a rig start costs, measured in place** (an unminified copy of the build with timers
    around `RigView`'s constructor, `destroy` and `syncDisplay`, and around the rig components;
    WebKitGTK; `bookofborutremake` free spins, ~1,230–1,280 rig starts a session): the `RigView`
    0.52–0.67 ms to build (a new `Skeleton` and `AnimationState` 0.08–0.09, ~12 slot meshes at
    ~0.02 each, the rest its container, its measuring `Graphics` and its first mesh build) and
    0.12–0.16 ms to destroy; the Svelte around it (`RigProvider`, `BaseRigProvider`, `RigTrack`,
    `RiggedEffect`: their mount, their effects' runs, their teardown) ~1.1 ms more. About 1.8 ms a
    start, ~2.3 s of a ~120 s session that spends ~27 s in Svelte. On `overlay-buffaloduel`'s
    spins, building and destroying `RigView`s took 71 ms of six spins (107 rigs) against 12 s of
    Svelte flushes. The churn sweep's ~20 ms a rig (below) was a regression over 1 s windows: a rig
    start comes with the rest of its symbol's state change (bands, sprites, flipbooks, effects),
    and the regression gave that to the rig.
  - **The `RigView` pool is not done.** A perfect pool saves the `RigView` part, at most ~0.7 ms
    of WebKitGTK a start: ≤0.5 s of a 106 s book feature (~1–2% of its main-thread excess), ~0.04 ms
    a start on an iPhone 17 at the 18× ratio. Its risk is medium (a reused view must be a new one in
    every field, its update must land where a new one's would on the shared ticker, its rigged
    effects must draw `Math.random` in the same order) and it needs its own parity campaign. In
    headless Chromium the share is larger (`BaseRigProvider`'s mount was ~16% of a book feature's
    Svelte time, against ~2.5% in WebKitGTK): if Android ever needs it, the low-risk form is to
    pool only the slot meshes (a new `RigView` per mount keeps its ticker place, container state
    and child order by construction, and `syncDisplay` rewrites every field a mesh draws with),
    which saves ~0.3 ms of the 0.7.
  - **Where Svelte's time goes in WebKitGTK** (a second instrumented copy: each component's
    synchronous mount, and each effect's runs and teardown attributed to the component whose code
    created it, exclusive of what nests inside):

    | moment (game)                    | Svelte s | largest                                                                                                                                                       |
    | -------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | at rest, 15 s (buffaloduel)      | 1.73     | `BaseRigProvider` prop sync 0.82 (40,014 runs: 57 rigs every frame), flush 0.80, `LayoutNodeView` 0.10                                                        |
    | six spins (buffaloduel)          | 22.0     | `Container` 9.6 (destroy 3.8, run 3.7, mount 2.0), `BaseRigProvider` 3.7 (3.55 the per-frame prop sync), `Symbol` 3.6 (destroy 2.1: 172 at ~12 ms), flush 3.4 |
    | free spins, ~120 s (bookofborut) | 27.1     | `Container` 11.3 (run 6.2 over 77k, destroy 4.6 over 14k), `BoardBase` 9.3 (its effects: 2,294 runs at ~4 ms; ~0.15 ms in Chromium), flush 1.8, rig path 2.2  |

    The machine was shared and loaded (load average 10–13 on 4 cores) during these runs, so read
    the shares, not the seconds.

  - **The fix — the rig path's largest cost was not its starts but a per-frame rerun.**
    `<LayoutNodeView>`'s `transform` was a new object each time its fold re-ran, and a node a
    timeline plays (the pots overlay's rigs) samples every frame, so every frame each such rig's
    `BaseRigProvider` prop sync re-ran, with the rig block around it, writing the values already
    there. `stableTransform` (`resolveTransform.ts`) keeps the previous object while every field
    reads the same (a primitive by `Object.is`, a point by its coordinates). Pinned by
    `engine-layout/stableTransform.fixture.mjs`: each field in turn, points, added and dropped
    fields, `0`/`-0`, `NaN`, and the derived → effect behaviour in Svelte's client runtime; every
    one of seven mutations of the helper fails it.
  - **Measured.** Instrumented, WebKitGTK, `overlay-buffaloduel`: at rest 1.73 → 0.63 s of Svelte
    per 15 s (the prop-sync and rig-block runs gone, 40,014 → 0); six spins 22.0 → 17.6 s
    (160,518 prop-sync runs → 0). The sweep, base (`a80a6f58`) against this branch, in interleaved
    pairs (ms a frame over the moment's active frames; built / destroyed, rigs and DOM nodes are
    unchanged, as the change removes reruns, not mounts):

    | moment (game)                    | WebKitGTK JS−render / after | Chromium JS−render / after |
    | -------------------------------- | --------------------------- | -------------------------- |
    | at rest (buffaloduel)            | 4.6 / 5.5 → 3.4 / 3.9       | 14.7 / 17.5 → 9.1 / 11.9   |
    | at rest (commonoverlay)          | —                           | 12.0 / 14.3 → 6.2 / 7.0    |
    | at rest (bookofborut)            | —                           | 0.5 / 6.3 → 0.6 / 2.8      |
    | no-win spin (buffaloduel)        | 28.1 / 31.7 → 22.1 / 28.1   | 21.7 / 25.4 → 16.7 / 19.9  |
    | line win (buffaloduel)           | 8.6 / 15.0 → 12.1 / 31.8    | 13.7 / 16.1 → 9.8 / 11.5   |
    | big win (commonoverlay)          | 9.3 / 17.6 → 7.9 / 14.5     | 16.8 / 21.3 → 12.1 / 14.6  |
    | free spins (bookofborut)         | 5.8 / 21.6 → 4.9 / 13.7     | not comparable             |
    | Hold and Win, pots (buffaloduel) | 22.9 / 34.2 → 42.3 / 62.4   | 14.2 / 15.0 → 12.3 / 13.8  |

    WebKitGTK's no-win spin also read late 16.7 → 13.5 ms and frames over 33 ms 36% → 24%. The
    machine was shared and loaded (load average 10–18 on 4 cores, another session's WebKit page
    left running), so one run of a moment swings by ±40%. The book rows show it: nothing here
    touches that game (its runtime doc has no timeline), its JS−render at rest is unchanged, yet
    its time after the tick fell by 37–55%; the WebKit line win and Hold and Win read worse. Read
    the counts above and the JS−render of the overlay games at rest and spinning, not single
    moments.

  - **Byte-identical:** current-games harness, local, determinism mode, base (`a80a6f58`) vs this
    branch, unminified, every scenario, every capture byte-identical: `overlay-buffaloduel` 17/17,
    `commonoverlayproject` 17/17, `bookofborutremake` 17/17, `holdandwintestsolo` 11/11, stand-ins
    `cg-lines` 17/17 and `cg-cluster` 14/14 (93 of 93).
  - **`bookofborutremake`'s board glow, found, not fixed** (ranked list, 7). Its authored glow
    names one animation, `animation`, for start, idle and exit, and `BoardFrame.svelte`'s
    `complete` listener tells the phases apart by name: a finished start is also read as a finished
    exit, so the glow unmounts, the effect sees the feature still on and mounts it again — 129
    mounts in ~80 s of one feature, one per ~0.5 s loop. The fix is to track the phase, not the
    name. It changes pixels (one looping glow instead of a new one from t=0 each loop, with the end
    pose held for a frame), so it is the owner's call.
  - **Not verified:** a real iPhone; the minified build; the per-moment figures on an idle machine.

- 2026-11-11 — **`?perf=1` counts what each frame builds and throws away; the churn sweep ranks
  which moments build and destroy the most in WebKit** (branch `worktree-agent-a6cd0c31d3d039fde`,
  on top of `claude/nice-albattani-a03tcm` / #1601; steps 2 and 3 of the iPhone plan).
  - **Why:** the iPhone 17 (WebKit) paid ~10 ms of JS before each spinning frame's tick to Svelte
    mounting symbol trees, and JavaScriptCore pays ~25–80× V8 for that churn. #1601 removed the
    per-cell mounts on flat boards; nothing said what else churns, or where.
  - **The counters** (Current state; `pixi-svelte` `churnProbe.ts`, only with the probe on):
    display objects built and destroyed per frame by kind (containers, sprites, emitter particles,
    texts incl. `BitmapText` / `HTMLText`, `Graphics`, meshes, other views) and `RigView`s as rigs;
    canvas `Text` / `HTMLText` texture renders and their ms; and the nodes Svelte inserts into and
    removes from the canvas's host `<div>`. Building is counted by a `uid` setter on
    `Container.prototype` (Pixi's constructor assigns `this.uid` first; the setter makes the same
    own property), destroying by wrapping `Container.prototype.destroy`; both come off with the
    probe. The `MutationObserver`'s callback is a microtask after the frame callback's timing
    microtask, so it is outside `jsMs`. A frame's churn is keyed like `jsMs` (its first frame
    callback to the next frame's), so the Svelte flush before its tick is its own. Frames are read
    in three phases: idle, spinning and `round` (a round's frames with the reels at rest, which
    `idle` used to absorb). The Copy is `perf: 5`; `__IE_PERF__('take')` reads, then resets.
    **Probe cost** in WebKitGTK on the booted game: ~1–2 µs per object built, ~0.1 µs per one
    destroyed, ~1 µs per DOM node op for the observer, against the ~260 µs each object costs.
  - **The churn cause** (`classifySpike`): when the frame's JS made the spike (≥ 60% of it) and
    particles or rigs do not lead it, `churn` when it built and destroyed ≥ 60 display objects or
    inserted and removed ≥ 300 DOM nodes (Svelte blocks, which leave anchors). Why those numbers:
    idle frames build none; a flat-board spinning frame after #1601 averages ~8–27 objects and
    ~10–160 nodes in Chromium (35–60 fps), so 60 / 300 mark a mount burst (a landing, a win cycle,
    a screen), and the sweep reads 2–5 DOM nodes per object, so the two thresholds are about the
    same volume. Cost: in WebKitGTK each object is ~0.26 ms and each rig ~20 ms of main thread; with
    the iPhone 17 running the same flush ~18× faster (10 vs 181 ms, 2026-11-11 below), 60 objects
    with a few rigs is ~4 ms there, half a 120 Hz frame by itself. In the sweep's WebKit runs
    `churn` named 431 of 1,142 spinning spikes, the largest single cause.
  - **Page errors fixed:** every `?perf=1` session logged
    `Cannot read properties of null (reading 'format')` every 2 s. Pixi 8.22's
    `GCManagedHash.remove` leaves `null` in `renderer.texture.managedTextures` where a texture was
    unloaded or destroyed, and the readout's `textureFormats` (`glCounters.ts`, the HUD's textures
    line, read every 4th refresh) read `.format` off each entry. It now skips them. The same
    70 s session (boot, four spins) on the base build logs 11 of them, on this branch none; none
    of the sweep's 44 runs logged a page error.
  - **Churn sweep, how:** each game's published snapshot (cached by the current-games harness)
    served locally the way the harness serves it, with the real test server and its forcing
    (`WIN_X` for line and big wins, `FORCE_TRIGGER` for free spins, `pot:red` for a pots-overlay
    Hold and Win bonus, `trigger` on `holdandwintestsolo`), booted with `?perf=1` on the real clock
    (unminified build of this branch), and read with `__IE_PERF__('take')` every second. WebKitGTK
    (MiniBrowser over WebKitWebDriver, JavaScriptCore, software GL) at 400×230; headless Chromium
    (SwiftShader) at 734×321 alongside. Moments are pooled over the warm ones (the first of each in
    a session also uploads and compiles). WebKitGTK's render is software GL and swings 8–600 ms a
    frame, so the cost read here is **JS outside Pixi's render plus the time after the tick**, and
    "excess" is that time over the idle frame's, summed over the moment. Who mounts what: an
    instrumented copy of the build counting component mounts and Svelte effects, with stacks.
    The scripts are not in the repo (session scratchpad, `churn/tools/sweep.mjs`, `report.mjs`,
    `stacks.mjs`).
  - **Per moment, WebKitGTK** (counts per moment; late / JS−render / after: ms a frame over the
    moment's spinning and round frames; Chromium's JS−render / after alongside):

    | moment (game)                          | built / destroyed | rigs | text renders (ms) | DOM nodes | late / JS−render / after | > 33 ms | excess s | Chromium JS−r / after |
    | -------------------------------------- | ----------------- | ---- | ----------------- | --------- | ------------------------ | ------- | -------- | --------------------- |
    | idle (buffaloduel)                     | 0 / 0             | 0    | 0                 | 0         | 0.1 / 3.8 / 3.8          | 1%      | 0        | 4.2 / 4.5             |
    | no-win spin (buffaloduel)              | 695 / 630         | 29   | 1                 | 5,409     | 12.3 / 23.0 / 31.8       | 22%     | 3.0      | 6.0 / 5.8             |
    | no-win spin (commonoverlay)            | 1,292 / 1,131     | 30   | 7 (8)             | 5,742     | 11.7 / 25.2 / 24.9       | 33%     | 3.6      | 5.8 / 5.2             |
    | no-win spin (bookofborut)              | 1,360 / 1,330     | 75   | 1                 | 5,668     | 10.4 / 11.2 / 11.2       | 32%     | 1.2      | 2.3 / 2.3             |
    | no-win spin (cg-cluster)               | 635 / 576         | 27   | 0                 | 1,833     | 2.2 / 2.6 / 2.3          | 2%      | 0.4      | 1.1 / 1.3             |
    | line win (buffaloduel, 15 s)           | 1,168 / 998       | 65   | 107 (121)         | 11,692    | 2.5 / 8.0 / 13.4         | 9%      | 6.4      | 4.5 / 4.8             |
    | line win (bookofborut, 11 s)           | 1,892 / 1,816     | 110  | 3                 | 6,643     | 2.2 / 2.8 / 3.4          | 7%      | 1.7      | 1.5 / 2.0             |
    | idle after a win (buffaloduel, 15 s)   | 319 / 328         | 36   | 0                 | 3,598     | 0.1 / 4.1 / 4.9          | 3%      | 1.1      | 5.8 / 6.2             |
    | big win (commonoverlay, 33 s)          | 8,357 / 7,993     | 194  | 311 (253)         | 18,082    | 1.3 / 7.0 / 9.9          | 5%      | 10.0     | 5.3 / 5.4             |
    | big win (buffaloduel, 23 s)            | 1,170 / 907       | 76   | 149 (156)         | 12,546    | 0.7 / 5.3 / 8.9          | 5%      | 6.3      | 4.9 / 5.1             |
    | big win (bookofborut, 52 s)            | 4,335 / 4,114     | 242  | 23 (34)           | 18,683    | 0.6 / 1.4 / 2.8          | 4%      | 6.9      | 1.1 / 1.8             |
    | cascade win (cg-cluster, 20 s)         | 1,340 / 1,531     | 45   | 30 (42)           | 6,076     | 0.3 / 1.5 / 2.3          | 0%      | 2.3      | 0.7 / 1.1             |
    | free spins (bookofborut, 106 s)        | 11,496 / 11,466   | 743  | 6 (20)            | 108,691   | 1.5 / 2.8 / 6.1          | 6%      | 36.5     | 1.4 / 2.2             |
    | free spins (cg-cluster, 43 s)          | 8,385 / 8,049     | 316  | 87 (110)          | 77,461    | 1.4 / 2.5 / 4.7          | 2%      | 12.0     | 1.6 / 2.4             |
    | Hold and Win, pots (buffaloduel, 60 s) | 7,170 / 6,983     | 309  | 79 (211)          | 62,131    | 6.6 / 12.2 / 20.1        | 7%      | 44.1     | 6.8 / 6.9             |
    | Hold and Win, pots (commonoverlay)     | 8,778 / 8,838     | 152  | 119 (251)         | 39,116    | 4.8 / 11.4 / 13.4        | 6%      | 28.2     | 7.3 / 6.7             |
    | Hold and Win (holdandwintestsolo)      | 6,359 / 6,214     | 109  | 71 (94)           | 21,537    | 2.0 / 3.0 / 2.9          | 5%      | 5.5      | 1.1 / 1.4             |
    | the game's first mount (overlay games) | ~1,200 in 1 frame | 64   | 0–2               | ~10,000   | that frame 0.7–3.2 s     | —       | —        | 1,333 built           |

    Mostly meshes means rigs: a `RigView` builds a mesh per drawn slot (~36 on
    `commonoverlayproject`'s symbols). The first of a moment in a session costs more (uploads,
    compiles, pools filling): the first Hold and Win on `overlay-buffaloduel` drew 706 ms of text
    and held one 1.8 s frame; leaving the bonus destroyed up to 2,440 objects and removed 4,382
    DOM nodes in one frame, then ~2 s after the tick. Spike causes over all WebKit runs, spinning:
    `churn` 431, `page JS` 224, `outside the game` 221, `game code` 154 (the software render),
    `mixed` 110. Svelte effects, from the instrumented copy only (Svelte has no public hook for
    them, so they are no product counter): ~3–5k created a warm no-win spin on
    `overlay-buffaloduel`, 5–12k a line win, ~50k a Hold and Win bonus, 52–83k a book free-spins
    feature.

  - **Ranked churners (WebKit cost), their source, the fix, and whether it can stay
    byte-identical in the determinism-mode harness:**
    1. **Rigs started again** — every rig symbol per cell entry and per state, every win frame
       per line cycle, every Hold and Win coin: `Symbol.svelte` `{#key artKey}` → `SymbolRigMain`
       → `RigProvider` / `BaseRigProvider` (`new RigView`, its slot meshes) + `RigTrack` +
       `RiggedEffect`s; `SymbolWinFrame` is itself a rig (`RigProvider ← SymbolWinFrame`) with a
       `RiggedFlipbook`. 15–75 a spin, 65–110 a line win, 76–242 a big win, 743 a book free-spins
       feature (1,098 `RigProvider ← SymbolRigMain` mounts in one), 109–309 a Hold and Win.
       **Measured in place (2026-11-11, the entry above): ~1.8 ms a start in WebKitGTK, not ~20**
       (the `RigView` ~0.7 of it), ~8% of a book feature's Svelte time; a `RigView` pool would save
       ≤0.7 ms a start and is not done. The rig path's larger cost was a per-frame prop-sync rerun
       on the rigs a timeline plays, fixed there.
    2. **Hold and Win respin cells mount a `Symbol` per scrolled strip cell** — `RespinCell.svelte`
       `{#each shown}` is the per-cell mount #1601 removed from flat boards
       (`Symbol ← RespinCell` 266 times and ~1,300 of their band containers in one buffaloduel
       bonus), plus rig-bound coin effects mounting emitters each time
       (`RiggedEffect → RigBoneAttach → EffectPlayer → EffectLayer → ParticleEmitter` or
       `BakedEffect`: 525–689 emitters in one `commonoverlayproject` bonus), and the bonus board
       mounting (~470 objects in one frame) and unmounting (1,000–2,400) whole. **Fix:** draw
       respin cells through kept views (`reelViewPool.ts`'s `createBoardViews`, a few per cell);
       pre-mount the bonus board once behind the loading bar, hidden and paused, and keep it.
       **Risk: low–medium** for the views (#1601 was byte-identical on flat boards, 244/244
       frames; respin landings and the held layer need their own parity); **medium** for the
       pre-mount — a hidden board must neither update nor draw, and what starts at mount (rig
       t=0, emitter spawns) must start when it shows, as a mount does now. **The views are done**
       (the entry above, `createShownViews`, byte-identical); the coin effects' emitters (they
       start again with their rig, fix 1) and the bonus board pre-mount are still open.
    3. **`Symbol`'s bands remount inside kept views** — `Symbol.svelte` wraps its bands in an
       Element FX container only `{#if symbolFx}`, so a view that draws an FX symbol after a
       non-FX one (or turns `frozen`) remounts every band (~190–270 containers a spin on
       `overlay-buffaloduel`), and the art band mounts a sprite again after a rig (20–90 a spin;
       878 `SymbolSprite`s in a book feature). **Fix:** the FX container unconditional, and one
       bound sprite per view whatever drew before it. **Risk: low** — a transform-free container
       draws the same pixels; the sprite rebind is pinned (`spriteRebind.fixture.ts`). **Done**
       (the entry above, byte-identical).
    4. **The win presentation remounts per line cycle, and keeps cycling while idle** — per cycle
       the highlighted cells' `SymbolWinFrame` (a rig, a `RiggedFlipbook`, its `Flipbook`s), the
       win-state flipbooks (`SymbolFlipbook → Flipbook → AnimatedSprite`) and the `WinLine`
       labels mount again: 110–170 flipbooks a line win, and after any win ~320 objects, 36 rigs
       and 3,600 DOM nodes every 15 s while the player waits. **Fix:** keep the frames and labels
       mounted for the presentation and restart them per cycle (the rig half is fix 1).
       **Risk: medium** (rig restarts as in 1; labels and flipbook frames are low).
    5. **Screen mounts** — the game's first mount after the start screen (~1,200 objects, 64
       rigs and ~10k DOM nodes in one frame, 0.7–3.2 s in WebKitGTK with its render; the first
       round frame after it runs ~5 s of first uploads in software GL), the bonus enter / exit
       above, big-win and feature screens.
       **Fix:** pre-mount behind the loading bar, hidden and paused. **Risk: medium**, as in 2.
    6. **Counter text renders** — canvas `Text` textures for the win counters, labels and HUD:
       149–311 renders, 156–253 ms of WebKitGTK per big win. **Fix:** `BitmapText` for counters.
       **Risk: not byte-identical** — glyphs rasterise differently; a visible change for the
       owner to approve. Small either way.
    7. **Observed, to check in step 4:** `bookofborutremake`'s free-spin board glow
       (`BoardFrame.svelte`, mounted once) mounted its `RigProvider` 155 times in one feature
       (cause found 2026-11-11, the entry above: one animation name for all three phases; the fix
       changes pixels);
       `commonoverlayproject` builds ~195 particle sprites per 15 s idle and destroys none (an
       emitter pool growing).
  - **Svelte's anchors out of the live DOM — measured, no gain.** An experiment build rendered the
    Pixi tree's anchors into a `<div>` that was (a) left in the page, (b) detached, (c)
    `display: none`; WebKitGTK, `overlay-buffaloduel`, six warm spins, two runs each. Spinning,
    ms a frame: late 66–74 / 54–71 / 61–65, JS 87–126 / 81–117 / 87–103, after the tick 81–91 /
    80–102 / 89–93, 7.6–8.4 / 7.8–9.3 / 7.1–8.1 fps — inside run-to-run noise; a Hold and Win
    bonus, in the page vs detached: after 212 vs 213 ms, late 135 vs 145. A microbenchmark on the
    booted page: inserting and removing an anchor Svelte's way costs ~0.9 µs a node op, live or
    detached. The nodes track the cost because they count the mounts (2–5 per object), not because
    the DOM is live. Not worth doing.
  - **Byte-identical:** the probe is off without `?perf=1`, which `?ie_determinism` never passes.
    Current-games harness, local, determinism mode, base (`b913d77`) vs this branch, unminified,
    every scenario, every capture byte-identical: `overlay-buffaloduel` 17/17,
    `commonoverlayproject` 17/17, `bookofborutremake` 17/17, `holdandwintestsolo` 11/11, stand-ins
    `cg-lines` 17/17 and `cg-cluster` 14/14 (93 of 93).
  - **Not verified:** a real iPhone (the owner's `perf: 5` Copy is the test; WebKitGTK is
    JavaScriptCore, not iOS's GPU, compositor or tiers); the minified build.

- 2026-11-11 — **Reel cells are drawn through views that outlive them, and a crossing re-checks
  only the cells that cross** (branch `claude/nice-albattani-a03tcm`, from `main` at `05954f7`;
  ports the idea of the shelved `claude/reel-view-recycling` onto today's strip).
  - **Why, a real device:** the owner's iPhone 17 (Chrome on iOS, so WebKit) on
    `overlay-buffaloduel`, `?perf=1` `perf: 4`: 34 fps spinning, 37 idle; the Pixi tick ~2.3 ms a
    frame, particles 0.2 ms, rigs ~1 ms; but `lateMs` (frame timestamp to the Pixi tick) 9.8 ms
    spinning against 0.1 idle, and `jsMs` 14.1 against the tick's 2.3: ~10 ms of JS ran before the
    tick, only while reels moved. A per-callback timer on the live page put it in the microtasks
    after `frameClockPre`: Svelte's flush when the frame clock steps the reels and the strip view's
    thresholds change. ~6.5 ms a call in headless Chromium, ~156 ms in WebKitGTK (JavaScriptCore,
    Safari's engine), none at idle.
  - **Measured cause** (unminified `main` build served under the live game URL, headless Chromium,
    734×321, CPU profile over the spins, mounts counted in an instrumented copy): 92% of that flush
    is Svelte building and destroying symbol component trees. Per spin, both board layers: 60
    `ReelSymbol` + `SymbolWrap` (the filler pool's views, mounted when a slot got a cell and
    destroyed when it went vacant), 86–95 `Symbol`, ~143 sprite symbols (`SymbolSprite` → `Sprite`
    → `BaseSprite` → a new `PIXI.Sprite`) and 24–36 rig symbols (`RigView` + `RigTrack` + ~2
    `RiggedEffect`s each); ~9.4k Svelte effects created and ~6.5k destroyed, ~250 created in each
    flush that mounted anything. By origin: the filler pool mounting a view 13% of the flush, its
    art bands remounting per handed cell 13%, board cells mounting their `Symbol` as they enter the
    window 9%, the rider and cover blocks 8%; effect creation ~44% overall, destruction ~19%, and
    ~11% inserting Svelte's comment and text anchors into the page (they live in the live DOM, in
    the `<div>` that holds the canvas).
  - **What changed** (see Current state): board cells go through `createBoardViews` (a view
    follows its cell for its life in the strip; the views a board leaves draw the next one), the
    filler pool's views are built once and kept, vacant at rest, and a view keeps its
    `SymbolWrap` container, `Symbol`, band containers and a bound sprite. Each time a view starts
    drawing a cell is an entry (`createEntries`): a sprite is handed the new texture and reports
    as a new one would (`SymbolSprite`'s `restart`), everything else starts again on the frame and
    in the order a new mount did (`bandKey`, `artKept`, `artRestart`). The rider's `Symbol` is kept
    the same way. Two more things were needed before it paid:
    - **Each `SymbolWrap` watches its own cell** (`StripCuller` in `reelStrip.ts`, `StripCull`
      `$state` in `reelStripView.svelte.ts`). With every view reading the strip's shared `lo`/`hi`,
      a crossing marked the derived chain of every view of that reel (now longer: in the window →
      drawn → entry → the `Symbol`'s keys), and the flush cost did not fall (`mark_reactions` 0.05 →
      0.36 ms a call, `is_dirty` 0.54 → 1.37). The old branch hit the same trap.
    - **A hidden view is not placed.** Pixi updates a hidden container's transform and every
      renderable under it when its `y` changes (`updateTransformAndChildren` checks no
      visibility), and the strip wrote `y` every frame for views whose cells were in the strip but
      out of the window. A view is attached to the strip only while it is shown, and attaching
      places it at once. Before this, WebKitGTK's spinning render rose from ~104 to ~350 ms a frame.
  - Perspective boards keep a component per board cell (their filler goes through the kept pool
    views too).
  - **Before / after** (`main` `05954f7` against this branch, both unminified, the frameClockPre
    microtasks timed with the per-callback timer, `lateMs` / `jsMs` from the `?perf=1` Copy while
    spinning; both builds replayed the same recorded RGS rounds through a local same-origin proxy):

    | spinning, same rounds                       | Chromium `main`  | branch           | WebKitGTK `main` | branch     |
    | ------------------------------------------- | ---------------- | ---------------- | ---------------- | ---------- |
    | frameClockPre microtasks, ms a call         | 2.23 (1.96–2.42) | 1.68 (1.54–1.75) | 181 (168–194)    | 73 (65–81) |
    | …summed over the session, ms                | 836              | 647              | 11,444           | 7,643      |
    | `lateMs` (idle)                             | 10.5 (7.9)       | 9.7 (7.9)        | 180 (0.2)        | 71 (0.1)   |
    | `jsMs`                                      | 9.7              | 8.7              | 202              | 101        |
    | `afterMs` (main thread busy after the tick) | 6.3              | 6.1              | 296              | 111        |
    | fps                                         | 31.1             | 32.6             | 2.3              | 5.3        |
    | nodes added to the page during the spins    |                  |                  | 61,349           | 18,889     |

    Chromium: headless, 734×321 at DPR 1 on SwiftShader, three alternating runs a side (its idle
    `lateMs` of ~8 ms is headless frame scheduling, not JS). WebKitGTK (MiniBrowser over
    `WebKitWebDriver`, JavaScriptCore): 400×230, software GL, two runs a side, the same 11 RGS
    requests on both; its frames are so slow that one flush covers several crossings, so the
    microtask total over the session (with ~1.7× more frames on the branch) is the like-for-like
    figure. Spinning render CPU is equal: 2.4 ms in Chromium, and in WebKitGTK 17.5 → 17.9 ms in a
    pair with `?perfgpu=1` (GPU wait 0.5 ms on both), which waits for the GPU after each frame;
    without it the render there absorbs the previous frame's in-process software GL and read
    14.7 → 23 ms. The DOM count is a `MutationObserver` on `<body>` in a separate pair of runs:
    Svelte's anchors, ~7.7k inserted into the live page per spin on `main`.

  - **Steady-state counts** (instrumented builds, Chromium, the same recorded rounds, per spin in
    that flush, eight spins a side): effects created 8.9–9.8k → 2.1–3.6k (~250 → ~85 in each flush
    that creates any), destroyed 6.1–6.9k → 1.6–2.3k; `ReelSymbol` and `SymbolWrap` 60 → 0,
    `Symbol` 86–95 → 0 (a few in the first spins, as views are first drawn on a layer); sprite
    symbols 142–143 → 19–26 (a sprite drawn after a rig in the same view mounts again); rig symbols
    24–36 → 22–42 (they start again, on purpose).
    The Svelte flush after the Pixi tick also creates fewer (1.5–3.1k → 1.1–2.1k a spin): a board's
    cells no longer get a `ReelSymbol` each at the handover.
  - **Parity, `main` (`05954f7`) vs this branch, unminified builds, local current-games runs
    (`scripts/current-games/run.mjs`, determinism mode, every scenario), every capture
    byte-identical and on the same frame:** live snapshots `overlay-buffaloduel` 17/17,
    `commonoverlayproject` 17/17, `overlay-wallstreet` 17/17, `bookofborutremake` 17/17, `test1`
    17/17, `holdandwintestsolo` 11/11 (Hold and Win); stand-ins `cg-lines` 17/17, `cg-cluster`
    14/14 (cascading), `cg-ways` 14/14, `cg-hw-classic` 12/12. 153 of 153. Frame by frame (a capture
    every 2nd frame through three whole spins, determinism mode, 1280×720): `overlay-buffaloduel`
    with its RGS answers recorded once and replayed on both sides 244/244, and the reference
    `lines` game on the seeded book mock 244/244; each spin settles on the same frame.
  - **Gates:** `reelViewPool.fixture.ts` (new, 73 checks: board views over spins and a cascade
    step, entries, whole rolls of board cells and filler through the views against a component per
    cell: every art kind that starts at mount starts on the same frames and in the same order and
    stops on the same frames; a sprite view mounts its sprite once; source pins on `Symbol.svelte`,
    `SymbolSprite.svelte`, `SymbolWrap.svelte`; eight rule mutations each fail it),
    `reelStrip.fixture.ts` (+ the culler: it answers every watched cell as its own test does, at
    once on watch and after a renumbering, and writes only what changed; four mutations fail it),
    `pixi-svelte` `spriteRebind.fixture.ts` (ported: a kept sprite handed another texture and box
    lands where a new one does). `verify-swap-in-place-mode` pins the flat branch keyed by views
    that follow their cells. Run on the final code: `check:all` for `apps/lines` (15) and
    `pixi-svelte` (15), `verify-swap-in-place-mode`, `verify-win-explode-pop`,
    `verify-tumble-pattern`, `verify-board-tiles`, `verify-stepped-grid`, `verify-symbol-seat`,
    `verify-board-paint-order`, `verify-symbol-overflow`, `verify-symbol-wrap-context`, the
    launcher's `check-clear-reel-and-win-explode`, `check-jackpot-coin-art`, `check-respin-land`,
    `check-symbol-fx`, `check-symbol-layers`, `symbolCell.fixture`; `check:svelte` at baseline
    (`pixi-svelte` 14, `apps/lines` 145); Prettier and ESLint clean.
  - **Not verified:** a real iPhone (the owner's `?perf=1` Copy on the released build is the
    test), the minified release build (both sides here are unminified), and the games the local
    parity runs did not cover (CI's current-games run covers every live game).

- 2026-11-11 — **A standalone build leaves out the stock sample art its project never draws**
  (branch `claude/stock-asset-build-prune`). A game repo carries the upstream sample game's files in
  `static/assets/{spines,sprites,fonts}` (seeded by `new-game.mjs`) and SvelteKit copied all of them
  into every build — `overlay-buffaloduel` v9: 104 files, 11.4 MB of "Coded game art" — although the
  boot already takes the keys it can never draw off the asset table (2026-10-16, below). A standalone
  build bakes the data that decision reads, so it is now also taken at build time:
  `game/stockAssetBuild.ts` runs the same `analyseStockAssets` walk on `baked-editor-bundle.json`,
  and `config-vite` `stockAssetPrune.js` deletes the skipped keys' files (each rig's atlas + skeleton,
  a sheet's or font's descriptor, the pages they name with their WebP/KTX2 twins, a folder's leftover
  `index.ts`) from SvelteKit's client output after the server pass and before the adapter copies it
  to `build/`. `static/` is never touched, so the repo stays clean and every build decides afresh.
  A file a kept key also loads stays (the `symbols` atlas while one of `H1`–`L4` is kept). What a
  boot takes from live state gets the value that keeps the most: the registry is seeded as
  `Game.svelte` seeds it (its built-in map moved to `game/builtinDefs.ts` so both read one list, then
  the bundle's pinned versions, defs and defaults); every part with a stock rule counts as
  registered; the symbols in play are the config's AND every symbol the coded or authored map draws,
  because a Play4Fun RGS declares the symbol set at boot. Doubt keeps everything: no bundle or doc,
  any throw, a plan that cannot load, a kept key's file that cannot be read. Only a build run from
  outside the engine (a game repo) is pruned — the engine's own apps and the shared runtime online
  games boot are byte-identical; `IE_STOCK_PRUNE=0` turns it off. The build writes `stock.json` to
  `IE_BUILD_REPORT_DIR`, which `build-breakdown` shows under "What the build left out" as "Stock
  sample art the game never draws". `game/stockAssetData.ts` is the boot's `bootStockAssetData`
  body, shared. Measured on `overlay-buffaloduel` (its baked bundle of 2026-11-11, a real game-repo
  build with this engine as the submodule, Play4Fun transport): 29 of 40 keys left out, 67 files
  (13 of them folder indexes), 8.78 MB — "Coded game art" went from 104 files / 11.4 MB to 44 / 4.09 MB; the build
  then booted with the boot skipping 32 keys (the 29 plus `H5`, `M`, `W`, which the build keeps for a
  server-declared symbol set) and no asset 404. Gates: `scripts/check-stock-asset-prune.mts` (doubt,
  the build keeps what a boot keeps for every symbol set a server may declare, registry seeding and
  pins, the prune with shared atlases and twins, the standalone gate; 8 planted mutants each caught)
  and `check-build-breakdown-desktop.mjs` (the new step). **Not covered:** a desktop build opened
  with `?runtime=1` boots a live doc the build never saw, so a stock key that doc reaches could be
  missing there; player builds never take that path.

- 2026-11-10 — **`?perf=1` records every frame-rate spike with what its frames did and a likely
  cause; `?particles=off` turns every particle off** (branch `claude/nice-albattani-a03tcm`, from
  `main` at 33dde20).
  - **Why** (owner): single long frames (50–150 ms) still hit at some moments; particles are the
    suspect, but the readout only gave aggregates (fps, p95, each counter's max over the session),
    so nobody could say. iPhones run worse than Androids for reasons not yet known, and iPhone
    Safari has no long-task or heap API: the record has to come from our own counters, read off
    the Copy JSON that real phones paste back.
  - **What each frame now reports** (all only under `?perf=1`; per-frame rows in the readout's
    table too): particle `emitter.update` ms, live particles, active emitters (emitting or holding
    particles), emitters started, baked effects playing (`pixi-svelte` `perfProbe.ts`); rig update
    ms and count, and the ms rebuilding drawn rigs' meshes (`engine-rig` `RigView.probe`, a static
    hook left unset without the flag); `compiles` (`compileShader` + `linkProgram`) and
    `uploadBytes` (texture data, from each upload call's data size or source pixels × 4) in
    `glCounters.ts`; `lateMs` (frame timestamp to tick start), `afterMs` (tick end to the main
    thread next free: a message posted at the tick's end), `jsMs` (every animation-frame callback
    with the microtasks it queued, so Svelte's tweens and effects: `requestAnimationFrame` is
    wrapped while the readout runs); Chrome's JS heap. A frame's work is now handed over as the next
    tick starts, so what runs after the tick (the rigs' own ticker, Svelte's effects) is its.
  - **Found while building it:** rig updates were never in `tick ms (CPU)`: every `RigView` runs on
    Pixi's shared ticker, a separate frame callback. And busy is not JS: headless Chrome (drawing on
    the CPU) is busy ~140 ms after every tick with ~1 ms of JS, and under `?perfgpu=1` that time
    moves into the GPU wait, so it is the frame's commit waiting on the GPU. A rule that read the
    busy time called it page work; the rules read the JS.
  - **A spike** (`apps/lines/src/game/perfSpikes.ts`, fed by `perfStats.ts`) is a frame whose
    interval is over max(33 ms, 2.5 display frames): 41.7 ms at 60 Hz, 33 at 120, 83 under the
    30 fps cap. The display's period is the refresh estimate taken as at least 60 Hz, since a
    device that cannot keep up makes the estimate read its own slow rate. The last 30 are kept:
    `at` (s since Reset), `ms`, `spin`, `state` (the game's state machine), `cause`, `why` (the
    numbers it was read from), `prev` and `cur` (the frame before the interval and the frame
    itself: `late`, `tick`, `render`, `after`, `js`, `gpuWait`, `particleMs`, `particles`,
    `emitters`, `starts`, `baked`, `rigMs`, `rigSyncMs`, `rigs`, `compiles`, `uploadKb`, `draws`;
    ms to 0.1, zero fields left out), and in Chrome `longtask` (long tasks overlapping the
    interval, ms) and `heapDropMb`. `spikeCauses` counts every spike since Reset by cause, idle and
    spinning; `spikeOverMs` is the threshold, `spikeApis` says whether long tasks and the heap
    were readable. The HUD has a `spikes` line (count by cause) and its head names the most common
    cause. Reset clears them. The Copy is `perf: 4`; with 30 spikes it is ~16 KB.
  - **Reading one.** The interval runs back to `prev`'s timestamp, so `prev`'s work is what ran
    inside it (`cur` arrives a frame later). `js` against `ms` says whether our JS made it;
    `late` + `tick` + `after` − `js` is the main thread busy outside our JS. Forced in the built
    runtime by burning 60 ms in a live emitter's update:
    `{"at":9.7,"ms":83.4,"state":"bet","cause":"particles","why":"JS 75% of it, particles 96% of that","prev":{"late":11.1,"tick":61.7,"render":1.2,"after":22.4,"js":62.8,"particleMs":60.3,"particles":2,"emitters":1,"rigMs":0.5,"rigSyncMs":0.4,"rigs":13,"draws":51},"cur":{…},"longtask":72.3}`.
  - **The cause** (`classifySpike`, in order): `first use` (`prev` or `cur` compiled a shader or
    uploaded over ~1 MB); then, when `prev`'s JS took ≥ 60% of the interval, its largest part:
    `particles` or `rigs` (when also ≥ 40% of the JS), `page JS` (more JS outside the Pixi tick,
    Svelte's effects and tweens, than the tick's own code and render), else `game code` (the
    reason gives the tick code's and the render's ms); `GC (likely)` (the heap fell > 5 MB);
    `outside the game` (JS under 40% of the interval: the GPU, the compositor, the browser's layout,
    paint or commit, another task; the reason gives the main thread's busy time outside the JS when
    large); else `mixed`. **Limits:** Safari reports no long tasks and no heap, so there
    `outside the game` cannot be split into GPU, compositor, browser or a collection
    (`?perfgpu=1` and the switches do that); the heap is precise only in desktop Chrome (a phone's
    Chrome rounds it and refreshes it rarely, so GC never shows there); a particle's GPU fill is
    not JS and reads as `outside the game`: `?particles=off` is the test for it. `late` assumes the
    browser's frame timestamp is the frame's start, which Chrome and the HTML spec give; not
    checked on Safari.
  - **`?particles=off`** (`particleBudget.ts` `particlesOff`, set when the game configures the
    budget, so the tools never see it): no `<ParticleEmitter>` is updated (none spawns or draws, a
    material layer mounts no mesh) and no `<BakedEffect>` makes its sprites (a bake is its effect's
    particles, drawn); everything else plays. `?particles=<number>` still clamps to 0.25..1. The
    HUD head shows `particles off`.
  - **Zero cost without `?perf=1`:** the readout's chunk never loads, so no counter, listener, wrap
    or allocation exists; an emitter and a baked effect pay one `perfProbe.on` check a frame and a
    rig one `RigView.probe` check. `?ie_determinism` renders never pass the flag.
  - **Verified here:** `perfSpikes.fixture.ts` (38 checks: the threshold at 60 / 120 Hz, the cap and
    a slow device; every cause; the previous-frame attribution; busy-not-JS read as outside; the
    30-record cap with every spike counted; Reset; rounding; long tasks and heap; mutating the rules
    one at a time fails it), `particleBudget.fixture.ts` (13: `off`, the numeric pins, no switch,
    tools unaffected), `perfStats.fixture.ts`. The built runtime (unminified) in headless Chromium:
    burning 60 ms in a live emitter's update gave three `particles` records ("JS 75% of it,
    particles 96% of that"), 60 ms in a live rig's animation update three `rigs` records; the boot
    shows `first use` (8 compiles, 19.6 MB); ordinary frames read `outside the game` (SwiftShader).
    With `?particles=off` no particle is on the stage and every particle count is 0; without
    `?perf=1` `requestAnimationFrame` is the browser's own and particles draw as before.
    `check:svelte` at baseline (pixi-svelte 14, lines 145).
  - **Not verified:** any real phone; Safari's frame timestamps for `late`.

- 2026-11-10 — **Render quality keeps a step only if it measurably helped** (ladder and the
  no-gain stop superseded on 2026-11-27, Recent changes) (branch
  `claude/nice-albattani-a03tcm`, restarted from `main` after #1581). Read on the released build:
  the Nothing Phone (1) stepped from 2 to 1.75 at 21.9 s (13% slow, 17.8 ms mean) and kept it,
  then spun at 54.3 fps (18.4 ms) with 1.3% of spin frames over 33 ms, the same as at full quality
  the day before: the trial had passed on "the slow share fell under 10%", which a device just over
  the 10% line meets by chance. `renderQuality.ts` now keeps a step only when the slow share halves
  or the mean frame interval falls by 20% or more. Each trial's verdict (`quality.trials`: the level
  tried, up or down, the slow share and frame time before and after, kept or reverted) is in the
  `?perf=1` Copy, and the HUD's quality line shows the last one, so a reading says why a level
  stayed. Same day, same build: the S25 Ultra (Chrome, Desktop site on) and the Pixel 9 Pro in
  Brave stayed at the top level with no switch (Brave at full quality now: 71.7 fps spinning at
  120 Hz, reel max 0.8 px). Guard: `renderQuality.fixture.ts` (54 checks; the Nothing Phone's case,
  15% → 9% slow with frames 5% shorter, reverts, and both verdicts are read back).

- 2026-11-10 — **Render quality follows measured frame times, not device memory** (its four-level
  ladder, the stop after one step that did not help and the 6-switch cap are superseded: 2026-11-27,
  Recent changes) (branch
  `claude/nice-albattani-a03tcm`, restarted from `main` after #1578; it replaces that branch's
  Brave guard). Every device starts at full quality, the pixel ratio up to 2 with MSAA, as every
  device drew before #1410. `pixi-svelte` `renderQuality.ts` lowers it only on a device that cannot
  hold 60 fps while a round plays, one level at a time, switched only while no reel rolls:
  resolution 2, 1.75, 1.5, then 1.5 without MSAA; never below 1, and a level the pixel ratio makes
  equal to the one above is dropped (a pixel ratio of 1.5 has two levels). A level is applied by
  setting `renderer.resolution` (the backing store changes, the CSS size does not) and by dropping
  the back buffer's texture, which Pixi rebuilds with the new MSAA on the next frame.
  - **Why**, owner-measured on `overlay-buffaloduel` (`?perf=1`): the Pixel 9 Pro (16 GB, 120 Hz,
    viewport 426×804, Mali-G715) drew tier `reduced` in Brave (resolution 1.5, no MSAA, GPU name
    masked as `Brave`) and `full` in Chrome on the same build minutes later. Brave alters
    `deviceMemory` against fingerprinting; Safari and Firefox report none. The owner's rule: never
    lower quality on a device that can keep up; lower it only when the device measurably cannot
    hold its frame rate, and only as far as needed (the model: Babylon's SceneOptimizer, drei's
    PerformanceMonitor).
  - **Rules** (`QUALITY_RULES`). Frames count only while a round plays (`isPlaying()`: not the
    boot's `rendering` state, not idle), the page is visible, and 30 frames have passed since it
    was shown or the level changed; intervals over 250 ms are skipped. 120 counted frames make a
    window. A frame over 21 ms is slow (1.25× a 60 Hz frame, so a 120 Hz phone at 60 is fine); a
    window more than 10% slow is slow. A window at a 30 fps rhythm (p10 ≥ 30 ms and p50 ≤ 36 ms,
    as `perfStats.ts` `capped30` reads it) is a browser cap (iOS Low Power Mode) and is ignored,
    unless the browser drew any frame, idle ones included, under 25 ms in the last 30 s: Low Power
    Mode caps every frame, so a device that idles at 60 and plays its rounds at 30 is judged. A
    slower device (14 fps) or a jittery one (25–45 ms) is always judged. Only a device at a steady
    ~30 fps even while idle reads as the cap and is not judged. Two slow windows step down at
    the next 20 quiet frames: idle in manual play; in autoplay (`autoBet`, one long state that is
    never idle) the frames of a round with no reel rolling (`Game.svelte`). After two windows the
    step is kept if the slow share halved, or the mean frame interval fell by 20% or more
    (14 → 30 fps keeps a step though every frame is still slow; the same day's follow-up, above,
    dropped "or fell under 10%"); otherwise it is
    reverted and stepping down stops for the session. Thirty windows under 1% slow try one level
    up; slow within two windows, it steps back and that level is not tried again (since
    2026-11-27 retried after a doubling wait, Recent changes). At most 6
    switches, and a step that starts a trial is taken only while its revert still fits.
  - **What memory still decides:** only texture residency (`textureResidency.ts`
    `lowMemoryDevice`). A device reporting ≤ 4 GB leaves its textures to Pixi's GC rather than
    pinning every page, which could get the tab killed. That changes no pixel: a wrong figure costs
    a re-upload stall (Brave on a big phone) or memory (no figure on a small one).
    `?render=reduced` no longer changes residency. `editor-scenes.ts` `preferCompressedTextures`
    still reads `deviceMemory` ≤ 4 for KTX2 on a desktop (every phone already gets KTX2).
  - **Never adapts:** the tools (they never configure it), `?ie_determinism` (not even installed,
    so the current-games renders are unchanged), `?render=full|reduced` (pins). The particle
    budget's 0.5 ceiling is now `?render=reduced` only. The art tier reads the full cap (2).
  - **Reading it:** the `?perf=1` Copy is `perf: 3`; `tier` is now the mode (`adaptive`, `full`,
    `reduced`) and `quality` holds the level (index, resolution, MSAA), the number of levels, each
    switch (`at` seconds, `from`, `to`, `reason`, `slowShare`, `frameMs`) and `downStopped`. The HUD has a
    `quality` line, and its head shows `· quality L<n>` once below the top level.
  - **Verified here:** `packages/pixi-svelte/fixtures/renderQuality.fixture.ts` (52 checks; each
    rule mutated in turn fails it, the old no-frame-under-28-ms cap rule included, and rounds at 30
    on a device that idles at 60 fail the rhythm-only cap rule), `renderTier.fixture.ts` (21 checks; it does not load on the old
    module), `scripts/pixi-back-buffer.fixture.mjs` (+3 checks: the Pixi 8.22 behaviour the switch
    relies on). The built runtime against the book mock in headless Chromium (SwiftShader, 160×284):
    at DPR 1.5 it dropped MSAA after two windows 39% slow (mean 23.3 ms); the trial read 22% and
    20.3 ms, neither half the share nor 20% shorter, so MSAA came back at the next idle stretch and
    it never stepped down again; at DPR 3 it stepped 2 → 1.75 → 2 the same way. Each switch deleted the old back buffer's GL texture, framebuffers and
    renderbuffers; the canvas CSS size, `renderer.screen` and pointer mapping did not change.
    `?render=full`, `?render=reduced` and `?ie_determinism` add no ticker listener.
  - **Not verified:** real devices (Open items).
  - Device readings of the #1578 build on the same day, for the record:
    - **S25 Ultra** (Adreno 830; the phone recorded on 2026-11-09 as the S24 Ultra), Chrome with
      Desktop site on (UA `X11; Linux x86_64`, so desktop textures: 73 BGRA8, 333 MB; canvas
      1960×3540): idle 59.9 fps, spinning 60.1 fps with no frame over 16.8 ms, tick 3.2 ms a frame.
    - **Nothing Phone (1)** (Adreno 642L, 60 Hz): idle 60.2 fps; spinning 56.6 fps, p95 25 ms,
      10 of 754 frames over 33 ms, while the tick never passed 11.8 ms, so the late frames are GPU
      or browser, not the game's work. Textures: 24 ASTC (57 MB) + 38 BGRA8 (66 MB).
    - **Pixel 9 Pro**, same build: in Chrome (full tier, canvas 852×1608) idle 58.6 fps, spinning
      72.3 fps (p50 16.6 ms, p95 20.8, max 33.3, 1 of 696 frames over 33 ms; reel max 1.3 px), so at
      full quality it spins mostly at 60 Hz with some 120 Hz frames, the tick 4.4 ms a frame; in
      Brave (reduced tier) idle 75.6, spinning 81.3 fps (p50 8.4 ms, p95 16.7, max 25).
    - One resolve and one invalidation a frame on every full-tier device, as #1578 intended.

- 2026-11-10 — **A one-screen build ships one art tier** ([arcade-4k-builds](../design/arcade-4k-builds.md)
  "One-screen builds"). `IE_ART_TIER=full|half` is compiled in by `config-vite` (`artTierPin.js` →
  `__IE_ART_TIER__`) and `chooseArtTier` obeys it over the screen rule and `?tier=`; the asset pull
  leaves the other tier out (see [launcher](launcher.md)); `build-delivery.mjs --art-tier`. Unset
  changes nothing. Guards: `check-art-tier-pin.mjs`, `artTier.fixture.ts` §7,
  `art-tier-probe.mjs --pinned-build`.
- 2026-11-09 — **Flow v1 retired from the runtime: the default boot is a direct loading → basegame
  switch** (branch `engine-retire-flow-v1`). `apps/lines/src/game/bootScreens.ts` replaces the v1
  interpreter `createLinesFlow` built over a synthesized `loading → basegame` doc; `engine-game`
  `PlayBookDeps` loses `getFlowInterpreter` (no v2 ownership ⇒ the coded map), and
  `packages/engine-flow` is deleted. Same scene mount order, same trigger out of loading (a tap or
  `completeOnLoaded`), same coded dispatch — proved against the real v1 interpreter before it was
  deleted. Detail in [flow.md](flow.md) Recent changes (same date). A runtime release on merge.

- 2026-11-09 — **4K builds Phase 5 closed: video and FX need no tier of their own**
  ([arcade-4k-builds](../design/arcade-4k-builds.md)). Video never ships (a render becomes a sheet
  and a clip); clips and FX particles take their textures from the sheets' `loadedAssets` keys, so
  they draw from whichever tier the sheet loaded. `art-tier-probe.mjs` now plays a flipbook clip
  over a tiered sheet: half and full draw it the same size (whole frame 0.35% apart). Bitmap-font
  pages and the boot splash stay untiered on purpose.
- 2026-11-09 — **One book-event dispatch path: a game with no flow keeps its win cycle, meter and
  big-win run-up** (branch `engine-playbook-single-dispatch`). `engine-game` `playBook.ts`
  `playBookEvents` ran a second loop when neither a v1 nor a v2 flow existed (a layout without
  loading/basegame scenes, so `createLinesFlow` builds none). That loop called the coded handler
  map directly, skipping `runBookEventPresentation` (the slam/unskippable carve-out and per-spin
  re-arm) and all of `dispatchBookEvent`: the win-cycle record, the running win meter, the cascade
  sound step, the all-at-once win lines, the big-win run-up and the retrigger's `freeSpinsAdded`.
  Now there is one loop and every event goes through `playBookEvent`; with no flow,
  `dispatchBookEvent` falls through to the coded map, and `aroundPresentation` still wraps each
  event once. Games with a flow are unchanged. Guard: `pnpm check:play-book-dispatch` drives the
  real `createPlayBook` with no flow, a v1 flow and a v2 flow and requires the same seam calls in
  the same order (11 of its 17 checks fail on the old two-loop body). `verify-win-explode-pop.mjs`
  and the launcher's `check:clear-reel` were updated to the single loop.

- 2026-11-09 — **iPhone rendering costs: one back-buffer resolve a frame, an opaque canvas, a GPU
  readout under `?perf=1`, and render test switches** (branch `claude/nice-albattani-a03tcm`,
  restarted from `main` after #1557; owner-approved task: make the shared runtime fast on iPhones
  without lowering quality, the reduced render tier rejected).
  - **Why, real device** (`?perf=1`, build `f65001e`, `overlay-buffaloduel`): iPhone 13 Pro (A15,
    Safari, DPR 3, tier `full`, resolution 2, canvas 780×1398) idle 23.6 fps (p50 42 ms, 1314 of 1344
    frames over 33 ms), spinning 14.1 fps (p95 165 ms, 52 frames over 100 ms), reel step error p95
    0; the S25 Ultra drew 1960×3540 at 59.5 fps. Not reel motion: GPU, compositor or something else
    outside the reels, even at idle.
  - **Measured here** (`overlay-buffaloduel`'s live snapshot booted through the harness's own
    servers in headless Chromium at 390×699, DPR 3, the iPhone's UA, so the KTX2/ASTC path; GL
    counted per frame from outside the page on `main`, and with the new readout on the branch):
    - **Base-game idle** is light: 43 draws, ~4,450 vertices, one multisampled scene pass, its
      resolve and the full-screen copy onto the canvas, 0 texture or buffer uploads, 0 filter
      passes, 0 GL round trips; the drawn leaves cover ~2.75× the screen (bounds), mostly one
      full-screen 1920×1088 ASTC background and two 2048² ASTC layers; textures: 24 ASTC 4×4 pages
      (57 MB) and 39 uncompressed BGRA8 sheets (65 MB). Nothing in that stream explains 42 ms on an
      A15, so what costs there has to be read on the phone (Open items).
    - **Spinning, as on `main`** (the branch with `?lazyresolve=0&opaque=0`, which is `main`'s GPU
      work, read by the new readout; mean / max a frame): 31 draws, 4.5 / 16 render passes, 9.2 /
      32 target switches, **2.3 / 8 full-screen MSAA resolves**, 1.3 / 7 filter passes. `main`
      itself, counted from outside over other spins: 1.6 / 6 resolves.
  - **Finding 1, fixed (byte-identical):** Pixi resolves the whole multisampled back buffer after
    EVERY filter draw (`FilterSystem._setupBindGroupsAndRender` ends in
    `renderTarget.finishRenderPass()`, a `blitFramebuffer` of the full 780×1398 target), traced
    frame by frame: one resolve per Element FX pass plus the present's. Only the present and a
    backdrop copy read the resolved texture, and both resolve again first, so the others are thrown
    away; on a tiled GPU each also stores and reloads four samples a pixel around the blit.
    `backBufferPasses.ts` skips the back buffer's resolve inside a filter draw (any other
    multisampled target still resolves). Spinning: resolves 2.3 → 1 a frame (max 8 → 1), target
    switches 9.2 → 6.7 (max 32 → 18). `?lazyresolve=0` restores Pixi's.
  - **Finding 1b, fixed (byte-identical):** once a mask (the reel window) has used the stencil, the
    back buffer carries a 4× depth/stencil renderbuffer (780×1398×4 samples×4 bytes, ~17 MB) that
    the pass ending at the present stores, every frame, idle included, though the next frame clears
    it (`CLEAR.ALL`; Pixi never narrows `stencilMask`) before anything reads it. It is now
    invalidated (`invalidateFramebuffer`) at the present, before the resolve ends the pass, so a
    tiled GPU's driver may store nothing; mid-frame passes keep it (later masks need it). Measured:
    1 invalidation a frame, idle and spinning; `?invalidate=0` restores the store. What it saves
    on Apple's driver is not measurable here (Chromium's software GL gains nothing from it).
    Guards: `packages/pixi-svelte/fixtures/backBufferPasses.fixture.ts` (both halves on a
    stand-in renderer: only the back buffer, the invalidation only at the present, each switch only
    its half) and `scripts/pixi-back-buffer.fixture.mjs` (the installed pixi.js still has every hook
    point and the frame-start `CLEAR.ALL`, and narrows no stencil mask, so an upgrade cannot
    silently undo either half or make the invalidation unsafe).
  - **Finding 2, fixed (byte-identical):** the canvas was transparent (`backgroundAlpha: 0`) over a
    black page, so the page compositor blended the whole layer every frame. It is now opaque,
    cleared to the page's colour, when the content has no backdrop blend (whose filter reads the
    backdrop's alpha) and the page behind is provably one solid colour: the canvas's ancestors'
    backgrounds (no image, no translucent colour), and `elementsFromPoint` at nine points finding
    only its ancestors under it (an embed over a partner's page stays transparent). Context
    `alpha: false` verified; what it saves on iOS is not measurable here. `?opaque=0` restores it.
  - **Finding 3, measured, NOT shipped (owner decision):** the back buffer exists only for the
    backdrop-reading blends (`overlay`, `lighten`); of the live games only `test6` authors one.
    Without it the frame skips its resolve and full-screen copy (base-game idle: passes 2 → 1,
    target switches 4 → 0, resolves 1 → 0; spinning: passes 4.5 → 3.4, target switches 6.7 → 2.5,
    no resolve of ours). But the canvas's own MSAA rasterises in the other vertical orientation
    from the back buffer, so the 4× sample pattern falls differently on every antialiased edge, the
    internal edges of rig meshes included. `overlay-buffaloduel`, main vs a build that leaves the
    back buffer out by default, harness captures at 1280×720 — `idle`,
    `loaded`, `spin` byte-identical; `settled` 57,607 px differ (6.25%: 57,156 by 1–2 levels, 214 by
    3–8, 220 by 9–32, 17 above 32, max 61), `line-win` 61,225 px (6.6%: 60,019 by 1–2, max 61); the
    larger ones are single-pixel rows along horizontal edges and a few particle specks. Kept behind
    `?backbuffer=0`; `AUTO_BACK_BUFFER` in `renderOptions.ts` turns it on for every game whose
    content is known clean once approved.
  - **Not changed, with reasons:** Element FX filters are attached only while an effect plays (the
    runtime removes them when it ends) and Pixi never draws an invisible node, so idle and finished
    effects already cost nothing; there are 0 filter passes at idle here and ~1.3 a spin frame.
    Skipping a pass while the effect is at rest mid-loop, or caching it, would change pixels: the
    pass draws the node through a non-multisampled texture, so its edges differ from the node drawn
    straight into the multisampled target. A pass at alpha 0 cannot be skipped either: a pass may
    draw from a transparent input. An off-screen filtered node still runs its pass (Element FX
    passes are not clipped to the viewport, by design); none was seen in the measured frames.
    `elementFx/shaders.ts` declares `highp`: on Apple GPUs `mediump` is fp16 and would change their
    pixels. Uploads during play: 0 at idle, 0.2 a spin frame. Round trips: 0 a frame.
  - **Texture format:** the iPhone UA takes the KTX2 path, and `preferAstcForKtx2` transcodes to
    ASTC 4×4 wherever WebGL offers it (headless Chromium with SwiftShader too: 24 pages
    `astc-4x4-unorm`). On the device the readout's textures line now shows it.
  - **Diagnostics** (Current state): the GPU and setup lines, the per-frame GPU rows, `?perfgpu=1`,
    and the switches. Fixtures: `packages/pixi-svelte/fixtures/renderOptions.fixture.ts` (switches,
    the content scan incl. a cinematic track's animation `blend`, which is not a render blend, the
    back-buffer and opaque decisions, the backdrop), `perfStats.fixture.ts` (the work buckets).
  - **Parity, `main` (`e89334f`) vs this branch, default flags.** Every live game on its R2
    snapshot through the current-games harness (local, 1280×720, its own scenarios), and every
    capture compared byte for byte, not only under the harness's pixelmatch threshold (which lets
    1–2-level differences through):
    - Byte-identical: `bookofborutremake` 15/15, `borut-pots-sample` 17/17,
      `commonoverlayproject` 17/17, `holdandwintestsolo` 11/11, `hw-3pots-sample` 12/12,
      `overlay-buffaloduel` 17/17, `overlay-wallstreet` 17/17, `overlay-wallstreet2` 17/17,
      `overlay-wishworld` 17/17, `particlespin` 17/17, `test1` 17/17, `test2` 17/17, `test6`
      14/14 (the one game with a backdrop blend: back buffer and transparent canvas kept, resolve
      deferred). The last two edits (the backdrop check moved into `renderOptions.ts`, and run only
      where an opaque canvas can apply) were re-run on `overlay-buffaloduel` and `test6`: 31/31.
      The depth/stencil invalidation (Finding 1b), added after the full run, on the final code:
      `overlay-buffaloduel` 17/17, `test1` 17/17, `test6` 14/14, `holdandwintestsolo` 11/11,
      `bookofborutremake` 15/15.
    - The same on both sides, nothing to compare: `cloud` (main's runtime refuses its snapshot; its
      2 boot captures identical), `salmons` (needs a rooms server the harness does not give),
      `test-card` (the slot screen script stalls at the same step on both sides; 2 captures
      identical).
    - Controls: main vs main on `overlay-buffaloduel` 17/17; `scripts/playtest/determinism-proof.mjs`
      (book base, line win, big win, Hold and Win Classic) main vs branch 20/20, and the branch's own
      two runs 20/20, on the final code. Web fonts fell back on both sides alike (no Typekit mirror in R2, Adobe not
      reachable from the container).
  - **Gates.** `apps/launcher-api/scripts/check-symbol-layers.ts` asserted the source line
    `useBackBuffer: true`; it now checks that the renderer takes `renderOptions.ts`'s decision and
    that a node in each advanced mode the editor offers keeps the back buffer, even with it left out
    by default elsewhere (behaviour, per mode). `pnpm check:all` 638/638 on the final tree, rebased
    onto #1577 (card games; it touches no file of this change), which also fixed main's own red
    `collectorRespin.fixture.ts` at `e89334f`. `pnpm lint` clean; `check:svelte` at baseline for
    `pixi-svelte`, `lines` and every package that imports `pixi-svelte`;
    `check:vendored-bundles`, `check:agents-knowledge`, `check:undefined-names`, `check:rgs` and
    `check:engine-game` pass.
  - **Not verified:** anything on a real iPhone. Headless Chromium cannot reproduce Apple GPU or
    Safari compositor costs, and no WebKit build exists in this container. What the fixes buy there,
    and where the idle 42 ms goes, is the owner's next `?perf=1` reading (Open items).

- 2026-11-09 — **The RGS facade: a 2xx without a protocol body is an error, and an unpriced bet is
  refused** (`packages/rgs-translator-eagaming`, branch `rgs-facade-non-json-and-line-fallback`).
  - **Body-less 2xx.** The fetcher parses an answer to `null` when it is not JSON. An empty 200 is
    resent (the partner's rule) and never reaches the facade, but a 200 PAGE (an edge's challenge,
    a proxy's HTML) did. `httpFailure` only failed a body-less answer outside 2xx, so a bet answered
    by a page went on to `translateBetResponse` and threw a `TypeError`. It is now an error at any
    status: `ERR_HTTP_BAD_BODY`, "The game server answered HTTP 200 without a protocol body", in the
    engine's error shape, for the bet, the collect, the end-of-round heartbeat and the match-3 move.
    Rounds driven inside a feature and resumes log the same reason. `seq` was already safe: the
    fetcher advances only on an accepted answer, so the next request goes where the page answered.
    Unchanged: the background balance poll (a body-less answer leaves the HUD balance alone, as
    before) and `requestAuthenticate`, which never used `httpFailure` and still boots with no balance
    on a body-less or 4xx/5xx answer. The first bet then fails, or is refused (below), before
    anything is charged.
  - **No 5-line guess.** `betLineCount` returned 5 (Hot Fruits' count) when the server declared no
    payline set. Every mock declares one and the partner's client cannot boot without its `config`,
    so the guess only happened when the boot config never arrived. In that case a server with an
    option table would have read the 5 as an option index. Such a bet is now refused before anything
    is sent (`refuseUnpricedBet`, `ERR_GE`); `buildBetActions` takes a required `lineCount`. Games
    with an option table and coin boards are unaffected.
  - **Guards:** `check:connection` §2b (transport: a 200 page is not resent and moves nothing,
    opening bet and mid-round), §11 (facade: legit heartbeat/poll/boot still answer; page on the
    bet, heartbeat and collect → `ERR_HTTP_BAD_BODY`, nothing charged, the next bet at 0 and the next
    collect at 2), §12 (no declared paylines → `ERR_GE`, nothing sent; a reload told its four lines
    bets `[4, 25]`). Both fixes were checked against planted mutants (the old 2xx pass-through
    crashes §11; the old `?? 5` fails §12 four times). Needs a **runtime release** (automatic on merge).

- 2026-11-09 — **Dead helpers and components deleted; `utils-bet` and `utils-fetcher` folded in**
  (branch `cleanup-dead-code-sweep`). Gone, each with no importer: `UiDoublePress`, `LoaderBase` (+
  its only child `LoaderImage`), `AmountFadeProvider`, `ResponsiveText`, pixi-svelte `detectWebGL` /
  `MIN_CLICKABLE_SIZE`, the launcher's `atlasManifestCheck.ts`, and `rgs-translator-eagaming`'s root
  `.` entry (`engine-facade`, `game-mappings`, `paytable` stay). state-shared's `BaseBet` is now
  `BetType<object>` in `rgs-requests` (no `any`); `rgs-fetcher` carries its own `fetch` wrapper. The
  translator imports `API_AMOUNT_MULTIPLIER` / `BOOK_AMOUNT_MULTIPLIER` from `constants-shared/bet`
  instead of restating them. Kept on purpose: utils-xstate's own `BetType<any>` (with `object`, every
  reference app's `createIntermediateMachines(primaryMachines)` fails on the actors' contravariant
  input), and `Authenticate.svelte`'s two `@ts-ignore`s (they hide a real gap: the RGS round has every
  field optional and `state: unknown[]`, and `/bet/replay/…` is missing from `schema.ts`). Not done:
  `components-storybook` as a devDependency of `components-shared` (it depends on components-shared,
  and turbo refuses the cycle); the win-model lists in the mocks (each is the reel-dealable subset,
  not `WIN_MODEL_TYPES`, and the test-server image cannot load game-config's TS).
- 2026-11-09 — **Reels draw in the frame they are sampled for, carry through lap ends, and place
  their cells without Svelte** (branch `claude/nice-albattani-a03tcm`, restarted from `main`; the
  recycled-views attempt is shelved on `claude/reel-view-recycling`, not merged). Owner-approved task:
  make spins smooth on fast phones.
  - **Why, real devices** (`?perf=1`, build `aec1ea1`, which has #1527):

    |                                  | Nothing Phone (1)  | Pixel 9 Pro                            | S25 Ultra          |
    | -------------------------------- | ------------------ | -------------------------------------- | ------------------ |
    | Refresh                          | 60 Hz              | 120 Hz adaptive (8.3 + 16.6 ms frames) | steady 60 Hz       |
    | Spin p95 frame interval          | 25 ms              | 16.8 ms                                | 16.7 ms            |
    | Spinning frames over 33 ms       | 1.5%               | 0.3%                                   | 0.8%               |
    | Reel step error mean / p95 / max | 10.1 / 43 / 120 px | 6.8 / 30.5 / 60 px                     | 4.0 / 39.6 / 79 px |

    The Pixel has almost no late frames: its error is the one-frame drawing lag with mixed frame
    lengths. The S25's frames are steady: its p95 is the stall at each lap's end. #1527 kept both on
    purpose. The recycling attempt's profile (`commonoverlayproject`, CPU 4×) put Svelte
    re-checking the moving cells at ~42% of a flush (prop sync ~10%), Pixi's render ~24% of spin
    JS, rig ticks ~10%.

  - **What changed** (see Current state): the drawn value is a `FrameMotion` stepped before the Pixi
    tick (from `3f72424`, #1527's first version); laps and the cruise run on and the next segment
    carries; the logic stays on the `Tween`; a flat board's cells are placed and culled by
    `ReelStripView` instead of a per-cell reactive `y`. After the first CI run, the carry was
    narrowed to segments that run on or are cut off: a landing slide had carried its bounce from
    the slide's exact end, which made the bounce's first step bigger than main's (CI:
    `bookofborutremake` `fs-trigger`, 1,359 px in one column). Now the bounce is the tween's own.
  - **Owner decision on parity (2026-11-09), recorded here:** two kinds of difference are approved.
    **(a)** Mid-motion captures of any game may differ, but only by reel position consistent with
    drawing one frame earlier: the branch's reel area at frame N equals main's at frame N+1, or the
    equivalent for carry-over. (Where a board did not draw late on `main`, the equivalent is main's
    same frame.) **(b)** The
    four overlay-template games (`commonoverlayproject`, `overlay-wallstreet`,
    `overlay-wallstreet2`, `overlay-wishworld`) may differ in particle randomness only: a pots
    rider's rig-event sparkle starts at cell mount, which now happens before the Pixi tick instead
    of after it, and every later particle seed shifts. Every other difference blocks merging.
  - **Parity, `main` (`13dec6e`) vs this branch.** Every capture landed on the same frame on both
    sides unless noted.
    - CI current-games on the final code (`473b66a`, run 42641977188), every live game on its R2
      snapshot: identical
      `bookofborutpartner` 17/17, `bookofborutremake` 17/17, `lines` 17/17, `overlay-buffaloduel`
      17/17, `particlespin` 17/17, `test6` 14/14. `test1` 16/17: `fs-spin` differs in one column,
      the one reel still rolling in that free spin, drawn a frame earlier (a). Frame by frame there
      (probe builds, positions read every frame), each reel sits exactly where main's sits one
      frame later; the free-spin board's background animates on the clock, so around the symbols
      the column matches main's same frame. The overlay template's four games change 14/17 each
      (particles, (b); unpinned, some big-win captures land a frame apart).
    - **(b), particle randomness pinned** (a test-only patch on both sides, not committed: every
      particle emitter draws from its own fixed stream instead of `Math.random`; the emitter's
      prototype methods swap `Math.random` for the call), live snapshots, local runs:
      `commonoverlayproject` 17/17, `overlay-wallstreet` 17/17, `overlay-wallstreet2` 17/17,
      `overlay-wishworld` 17/17 byte-identical, every capture on the same frame, settled, win and
      big-win screens included.
    - Local, live snapshots: `holdandwintestsolo` (Hold and Win) 11/11; a main-vs-main control on
      `commonoverlayproject` 17/17. Neighbour frames (each mid-motion capture plus the frames either
      side): `bookofborutremake` 20/20; `test1` differs only in rolling columns.
    - Stand-ins (`cg-lines`, `cg-ways`, `cg-cluster`, `cg-hw-classic`, `cg-bookof-pots`, local,
      reference layouts): 63 of 74 screens byte-identical; the 11 that differ are
      all mid-motion (each base `spin`, one rolling column in a free spin, one Hold and Win respin
      cell, one pot-bonus spot). Each is main's picture moved down by less than a frame's step:
      fitted per column, `cg-lines` `spin` is main's next frame moved 3.4–4.8 px (the carried
      amount the frame-by-frame probe measures at that frame of the spin, × the 0.906 board scale);
      the others are main's same frame moved 3.4–24 px (boards that draw without lag there).
    - Determinism proof (reference `lines` game, book and Hold and Win mocks): 19/20 byte-identical,
      all 20 on the same frame; the one that differs is the mid-spin capture, inside a carry-over
      window (below).
    - **(a), frame by frame** (probe builds, one spin captured on every frame for 90 frames, every
      reel cell's position read each frame): on the reference `lines` game, every frame before a
      lap's end has the branch's reels exactly where main's are one frame later, with every board
      pixel equal to main's next frame (or main's same frame, for the board frame's own
      clock-driven shimmer around the reels). After each lap's end the branch leads by the carried
      amount, at most one frame's step (worst 35.9 px against a 40 px step), falling linearly to 0
      by the end of the carried segment. `commonoverlayproject` and `test1`'s base spin draw no
      later than they are sampled on `main` (86 of 89 frames equal main's same frame), so there
      only carry-over frames differ.
  - **Measured** (headless Chromium; probe builds of both sides: unminified, release env, reel cells
    labelled; each reel cell container's `y` read after every Pixi render; error is a drawn step
    against that interval × the local speed (distance over time of the steps around it), mean /
    p95 / max px; `?perf=1` is the HUD's own number).
    - **Virtual clock** (determinism mode, one run a side is exact; 6 spins; "handover" is the two
      frames around each lap's end):

      | Run                                                            | Main                  | Branch              | Main `?perf=1`  | Branch `?perf=1` |
      | -------------------------------------------------------------- | --------------------- | ------------------- | --------------- | ---------------- |
      | reference `lines`, steady 60 Hz                                | 0.52 / 2.42 / 5.61    | 0.16 / 0.60 / 2.42  | 0.5 / 0 / 36.1  | 0 / 0 / 0        |
      | …at lap handovers                                              | 3.27 / 5.61 / 5.61    | 0.16 / 0.19 / 0.19  |                 |                  |
      | reference `lines`, 8.3 / 16.7 ms alternating (120 Hz adaptive) | 25.96 / 30.0 / 35.6   | 0.12 / 0.77 / 2.25  | 19.8 / 20 / 20  | 0 / 0 / 0        |
      | …at lap handovers                                              | 30.08 / 35.6 / 35.6   | 0.12 / 0.19 / 0.19  |                 |                  |
      | `commonoverlayproject`, steady 60 Hz                           | 0.62 / 4.36 / 12.67   | 0.56 / 4.13 / 12.84 | 0 / 0 / 0       | 0 / 0 / 0        |
      | …at lap handovers                                              | 4.85 / 5.35 / 5.35    | 3.44 / 4.13 / 4.13  |                 |                  |
      | `commonoverlayproject`, 8.3 / 16.7 ms alternating              | 6.40 / 12.5 / 17.21   | 0.38 / 2.10 / 14.1  | 6.9 / 8.3 / 8.3 | 0 / 0 / 0        |
      | …at lap handovers                                              | 10.83 / 12.63 / 12.63 | 2.65 / 4.13 / 4.13  |                 |                  |

      `commonoverlayproject`'s remaining maxima are its authored speed changes (a slow ramp, a
      1.0 px/ms cruise into a 0.5 px/ms last stretch, a 60 px bounce), the same on both sides. At a
      steady 60 Hz its base spin already drew without lag on `main` (Svelte's callback ran before
      the Pixi tick there), so only the lap handover changes.

    - **Real clock, steady ~60 fps** (a 160×90 canvas so software GL keeps up; 4 spins a run, main
      and the branch alternated, 3 runs each, pooled):

      | Run                                         | Main                  | Branch              | Main `?perf=1` (per run)   | Branch `?perf=1` |
      | ------------------------------------------- | --------------------- | ------------------- | -------------------------- | ---------------- |
      | reference `lines` (60 fps)                  | 3.58 / 18.71 / 138.8  | 1.15 / 2.48 / 121.4 | 0.8–1.6 / 0.5–16.6 / 29–40 | 0 / 0 / ≤ 0.5    |
      | …at lap handovers                           | 20.08 / 27.67 / 28.15 | 1.43 / 1.94 / 2.14  |                            |                  |
      | `commonoverlayproject` (~44 fps, p95 33 ms) | 5.06 / 16.0 / 35.8    | 0.65 / 3.87 / 24.9  | 5.3–7.5 / 16.8 / 50        | 0 / 0 / 0        |
      | …at lap handovers                           | 7.74 / 17.66 / 21.24  | 3.99 / 7.81 / 9.92  |                            |                  |

      The single 121–139 px steps on both sides are dropped frames, which the external reference
      (the steps around them) reads as error.

    - **CPU, slowed 4×** (412×915, 6 spins a run, sampled profile over the frames the reels move,
      3 runs a side, mean [min–max]): `commonoverlayproject` JS per spin frame 66.3 [62.7–69.9] →
      62.5 [59.0–64.5] ms, Svelte's flush 28.2 → 26.2 ms (42.6% → 42.0% of JS), ~5.3 fps either
      way; reference `lines` 14.7 [9.9–21.3] → 15.2 [11.5–19.8] ms, flush 5.9 → 5.8 ms (36% either
      way): no change outside the noise. Inside the flush (one run a side, ms per spin frame):
      the effect-tree walk 18.6 → 14.1, `is_dirty` 6.1 → 4.0, `update_derived` 5.8 → 4.4, the
      re-check of the moving cells' positions that no longer runs; what remains is mounting each cell's
      components as it scrolls in (`create_effect`, `if_block`, `ReelSymbol`/`SymbolWrap`/`Symbol`,
      the props proxy's `ownKeys`), about the same on both sides, and a walk of the whole effect
      tree on every flush. A spin still flushes every frame because each reel's `Tween.current`
      changes and `readyToSpinEffect` reads it. Under 4× the reel step error stays large on both
      sides (frames of 80–300 ms); `?perf=1` reads 0–2.3 mean on the branch against 26–61 on
      main.
  - **Gates:** `pnpm check:all` 625/625 (1,219 s); `pnpm check:svelte` at baseline
    (`pixi-svelte` 14, `apps/lines` 149); `pnpm lint` clean. Fixtures:
    `packages/pixi-svelte/frameClock.fixture.ts` (27 checks: logic is `Tween`'s to the bit, the
    Pixi tick draws the frame's own sample, alternating frame lengths, lap and ramp carry-over, a
    landing that hands over as the tween does, `duration: 0`, listeners, ordering; the landing case
    fails with the old always-carry rule) and `apps/lines/src/game/reelStrip.fixture.ts` (9 checks:
    the thresholds decide 3,744,000 cell cases exactly as `SymbolWrap` / `ReelPaddingPool` did, the
    position pass, and the two together on the frame clock through three relaid laps; a threshold
    off by one comparison, or a position off by 0.001 px, fails it). The board's source gates
    (`verify-symbol-overflow`, `verify-stepped-grid`, `verify-symbol-wrap-context`,
    `verify-symbol-seat`, `verify-win-explode-pop`, `verify-swap-in-place-mode`,
    `verify-board-paint-order`, `verify-board-tiles`, `verify-tumble-pattern`) pass unchanged.
  - **Not verified:** real phones (iPhone 17, Pixel 9 Pro, S25 Ultra); the numbers above are
    headless Chromium on software GL.
- 2026-11-09 — **A game with resolution tiers loads the one its screen needs**
  ([arcade-4k-builds](../design/arcade-4k-builds.md) Phase 4). `game/artTier.ts` `chooseArtTier`
  picks `half` when the canvas shows at half its size or less (window fit × capped DPR), else
  `full`; `?tier=` forces it. `editor-scenes.ts` registers sheets, images and rigs from their tier
  entries (`sheetSrc` / `imageSrc` / `rigSrc`), and images load at their declared resolution
  through `pixi-svelte` `Asset.resolution` (a texture of their own, so a cached one made before a
  shared page's resolution was set cannot mis-size them). A downscaled full KTX2 image now keeps
  its size too. No tiers in the bundle ⇒ nothing changes. Guards: `artTier.fixture.ts`,
  `scripts/playtest/art-tier-probe.mjs` (built runtime: right files fetched per tier, half and full
  match to 0.29%, the no-resolution control differs by 16%). Shared probe code moved to
  `scripts/playtest/probe-kit.mjs`.
- 2026-11-08 — **Reels are sampled at the frame's own timestamp; `?perf=1` reads frame times on a
  device** (branch `claude/nice-albattani-a03tcm`). Owner report: spins "still not smooth" on an
  iPhone 17 (Safari, 120 Hz). **Cause, measured:** the reel strip is a Svelte `Tween`, and Svelte's
  frame callback samples it at `performance.now()`. In the reference game that callback runs last
  in each frame (`app > shared > run_tasks`, recorded), after Pixi has rendered, so each sample was
  late by that frame's render time, which changes from frame to frame. At 3–5 px/ms that is tens
  of px of difference between steps that should be equal.
  - **Fix:** `FrameTween` (`pixi-svelte/frameClock`) is that `Tween` with one change: its
    interpolator samples at `document.timeline.currentTime`, the frame's timestamp, which the
    browser fixes for the whole rendering step. Its `current`, the point in the frame it updates
    at, its promises, when a slide ends and what a cut-off one does are all `Tween`'s.
    `createReelForSpinning` builds its `reelY` from it, and nothing else in the reel changed.
    Determinism mode now answers `document.timeline.currentTime` from its virtual clock, like
    `performance.now()` (`apps/lines/src/game/determinism.ts`), so a seeded run samples exactly
    what `Tween` sampled.
  - **What current-games caught (PR #1527), and why the design is this narrow.**
    - The first version drew each reel at the frame's own sample in the same frame, through a rAF
      callback ahead of the Pixi tick. On `commonoverlayproject` and the three other
      overlay-template games, 14 of 17 screens changed, settled boards included, and big-win
      captures landed a frame apart. A `Math.random` trace (58k calls a side) found why: a rider
      token's sparkle emitter, which starts when its cell mounts (rig-event FX, `rigFx`, even
      while the cell is held), started a frame earlier, before the app ticker's particle updates
      instead of after. Every particle seed after it shifted. Whatever the reel's position
      triggers (cells mounting, held art starting) must happen when and where in the frame it
      always did.
    - A second version drew the shift for the render only, on the Pixi containers, and widened the
      rolling cull band so cells drawn ahead existed. That mounted cells earlier: the sparkle
      started 7 frames early.
    - A third sampled the tween at the Pixi ticker's `lastTime`. On `test1` Svelte's callback runs
      BEFORE the Pixi tick (the callbacks' order differs per game), so `lastTime` was still the
      previous frame's, and a free spin's skip relaid the reels a frame behind.
    - Hence the frame's timestamp from the document timeline, whatever the order, and the reel is
      drawn where `current` is, as before.
  - **Determinism and current-games:**
    Locally, main (`ef7f94d`) against this branch, with the live snapshots from R2:
    `commonoverlayproject` 17/17 screens byte-identical (it was 3/17 changed with the first
    version), `overlay-wallstreet` 9/9 (base, line-win, free-spins), `bookofborutremake` 8/8 and
    `test1` 8/8 (base, free-spins). Every capture lands on the same frame. The determinism proof
    on the reference game: 20/20, mid-spin included.
  - **Measured** (headless Chromium, unminified release-env `apps/lines`, book mock, the reel's `y`
    read at every Pixi render). Error is a drawn step minus a constant-speed step over the interval
    it was sampled across, mean / p95 / max px:

    | Run                          | Main               | Branch             |
    | ---------------------------- | ------------------ | ------------------ |
    | steady 60 fps (160×90)       | 1.13 / 4.08 / 28.7 | 0.22 / 0.67 / 4.75 |
    | ~60 fps with drops (320×180) | 7.05 / 31.9 / 56.5 | 0.83 / 3.03 / 14.8 |
    | 20–30 fps (640×360)          | 18.4 / 34.2 / 54.6 | 3.4 / 14.0 / 42.2  |
    | 4× CPU, ~13 fps              | 26.8 / 86.6 / 120  | 12.6 / 61.9 / 109  |

    Against each frame's own interval instead, steady 60 fps goes from 1.42 / 5.5 / 127 to
    0.94 / 5.8 / 22. Where frames alternate between 16.7 and 33 ms it gets a little worse
    (8.0 → 10.4 mean at 320×180): the branch draws the previous frame's sample a whole interval
    late, while main's late sample happened to land near the next frame when renders are slow.
    Lap ends are unchanged (~30 px at 60 fps).

  - **Not changed, on purpose:** where Svelte's callback runs after the Pixi tick, the board still
    draws a frame after the sample, and a lap's end still holds the strip for one frame. Removing
    those draws ahead of `current` (Open items).
  - **`?perf=1`:** see Current state. Verified at 390×844, DPR 3, iPhone UA: the panel shows,
    opens, Copy puts the JSON on the clipboard, and Reset clears. Without the flag there is no
    element and its chunk is not requested.
  - Fixtures: `packages/pixi-svelte/frameClock.fixture.ts` (against Svelte's `Tween` on one fake
    clock, with a lagging callback, and with no timeline) and
    `apps/lines/src/game/perfStats.fixture.ts`. **Not verified on a physical iPhone.**
- 2026-11-08 — **New house reel feel, measured off cabinet footage, for every game that leaves spin
  tuning blank** (branch `claude/reel-speed-video-calc-6d6cea`). The owner supplied two phone videos
  of land-based cabinets (normal and turbo, 30 fps). Each reel was tracked frame to frame by phase
  correlation; the 30 fps alias was resolved by following individual symbols. Both cabinets roll
  at 20.0 symbols/s. The normal spin starts every reel together, reaches speed in ~60 ms with no
  wind-up and stops reels ~316 ms apart. Turbo lands every reel together ~170 ms after the start.
  Both bounce 5% of a row past the seat and back in ~130 ms. `SPIN_OPTIONS_DEFAULT` /
  `SPIN_OPTIONS_FAST` (now in their own import-free `engine-game/src/game/spinOptions.ts`, which
  `constants.ts` re-exports and the Scene Editor reads for its placeholders) carry those values (2.4 px/ms on a
  120 px row, stagger 0, spin length 1.26, bounce 0.05), and `createReelForSpinning` gained the
  options the old model could not express. All are optional, and a reel that sets none behaves as
  before — that covers the dev apps' own constants:
  - `reelSpinUpDuration` — a linear ramp to full speed in place of the `backIn` wind-up
    (`reelWindUp: 1` brings the wind-up back);
  - `reelBounceOvershoot` + `reelBounceDuration` — run past the seat and back as a half-sine
    (two `sineOut`/`sineIn` tweens, since a Svelte `Tween` always ends on its target) instead of
    snapping past and easing back;
  - `reelMinSpinDuration` — the reels roll at least this long; on turbo, every reel then lands at
    once from wherever its strip is. `createEnhanceBoardSpin` skips its wait for each reel's
    pre-spin lap to come round in that case, which was what held turbo to ≥265 ms;
  - `reelPaddingMultiplierFirst` — reel 1's spin length apart from the gap between stops (house
    0), so the first stop no longer costs a whole extra gap. The cruise→before-bounce handover
    clamps to the strip, so a short first reel never slides backwards.
    Measured on the dev game on a real clock (headless shell on the GPU, 60 fps, book mock): normal
    rolls 20.0 sym/s with no wind-up, reaches speed in ~50 ms, stops 350/316/301/333 ms apart (the
    cabinet averages 316; padding rounds up to whole rows) and overshoots 6 px = 0.05 row. Turbo
    lands all five reels on the same frame 175 ms after they start (cabinet ~170). Differences that
    remain: the normal first stop is ~535 ms against the cabinet's ~490 ms, because the board still
    waits for the pre-spin lap before a normal
    spin starts its stops, and the turbo landing frame hitches ~60 ms while the result board mounts
    (it did before this change too). **Every online game picks this up on the runtime release**
    unless its reel grid authors its own spin tuning.
- 2026-11-03 — **Game builds stop lowering `#private` fields; respin cells skip symbols that draw
  nothing** (branch `claude/hold-and-win-mount-ahead`). From the 2026-11-03 audit of
  `overlay-buffaloduel`, whose Hold and Win bonus froze up to 1.5 s with the CPU slowed 4×.
  Profiled per long frame (headless shell on the GPU, `long-animation-frame`, CPU profile aligned to
  the rAF clock), the freezes were mounts plus the collector, in three groups:
  - **GC.** `config-vite` set no `build.target`, so Vite's default (`safari14`) made esbuild lower
    every `#private` class field to a WeakMap. Svelte's runtime is built on them, so every effect
    and branch paid WeakMap writes and brand checks, and the worst bonus frames were single
    1–3 s collections in the middle of a mount. Builds now keep class fields, private members and
    `#x in` checks native (`esbuild.supported`, `NATIVE_CLASSES`) — no floor raised: every game
    already calls `Array.prototype.at` unpolyfilled at boot (the mode stack). GC inside the long
    frames fell from seconds to ~76 ms (measured with an `es2022` target, which keeps the same
    private fields native). Not that target itself: once the client bundle was minified by Terser,
    the es2022 output kept the HUD clock's stale width when its string changed, moving the game name
    on some screens; the current-games harness failed 11 games on it, and a local harness run
    reproduced it and passed with the narrower list. Applies to every build through `config-vite`.
  - **Respin strips.** A respin cell mounted a whole `Symbol` for every strip symbol rolling past its
    window; two thirds of a Hold and Win strip are blanks that draw nothing (no art, no placeholder,
    label, stamp or Element FX). `RespinCell` now leaves those unmounted, rolling or at rest
    (`game/symbolDraws.ts` `symbolDrawsNothing`, which mirrors `Symbol.svelte`'s draw conditions —
    keep them in step). Such a symbol never reports completion either, so nothing waits on it.
  - **Screen timeline remounts** — not fixed; see Open items.
    Measured on the live build's own data and authoring mock, each side a local build swapped in for
    the page's document, three interleaved rounds of base + all three pots' bonuses, median:
    worst bonus frame 1,700 → 1,067 ms, frames over 250 ms 89 → 27, over 100 ms 531 → 357, bonus
    frame rate 10.7 → 16.3 fps. The remaining worst frame is the Pots screen remount. The texture
    growth the audit saw in the first bonus (74 → 89) is not art: Pixi texture-pool render targets and
    one text canvas, allocated once. Notes for re-running the probe: the profile's start trails the
    page clock by 1–2 s at 4× (fit the shift so no idle sample falls inside a long rAF gap), and other
    sessions' builds swing a run 2× (raise the headless shell to High priority, interleave rounds).
- 2026-11-03 — **A game build is a ~4 KB shell plus an immutable bundle; the only code a repeat
  visit downloads is the shell, and runtime source maps reach Sentry again** (branch
  `engine-runtime-shell-bundle`). **Why:** the runtime page is served `no-store`, and it carried the
  whole bundle inline, so every visit re-downloaded ~700 KB gz (~733 KB in production, with the
  Sentry SDK inline).
  - **Shape (all builds, `config-svelte`):** `bundleStrategy: 'single'` instead of `'inline'`. The
    `index.html` shell imports `_app/immutable/bundle.<hash>.js`, an ES module (modulepreloaded, CSS
    linked). `config-vite/lazyChunks.js` turns kit's `inlineDynamicImports` off for every client
    build but an embed, makes kit's route nodes and its fallback error page static imports (else the
    whole game would be a chunk one round trip behind the bundle, and the error page would need the
    network just when something failed; it costs ~0.6 KB gz) and sets `preserveEntrySignatures:
'allow-extension'` (else the bundle is a one-line facade over a chunk).
    `config-vite/pixiRenderers.js` `eagerPixiBoot` (client pass only) makes the two `import()`s Pixi
    makes on every boot (the WebGL renderer, `browserAll`) static: left lazy they were a ~52 KB gz
    chunk fetched one round trip after the bundle, and under the current-games harness's stepped
    clock that network wait cost each game 60–170 boot frames and changed 21 screens (verified:
    frames identical once static). So the bundle holds what the inline page held, and only optional
    code splits: the Sentry SDK (~31 KB gz, only with a DSN, only when reporting starts), Pixi's
    canvas fallback, the WebGPU stub, and on `arcade` the online code (`engine-rooms` + Colyseus,
    ~58 KB gz, fetched by every online arcade game and by no offline one). **Why ESM and not kit's
    iife:** Rollup's iife cannot split, so a lazy chunk needs ESM; the embed delivery has run the
    same code as an ES module since 2026-09, and the `bundle.<hash>.js` marker every publisher and
    verifier reads is unchanged. `config-vite/assetUrls.js` is gone: an ES chunk's asset URL is `new
URL(…, import.meta.url)`, right in every context.
  - **URLs.** Everything is relative to the file naming it (`./_app/…` from the shell,
    `import.meta.url` below it): runtime and desktop at `/<gameKey>/_app/immutable/…`, an inline
    delivery under whatever folder holds it, an embed under the CDN folder `game.js` came from. The
    embed stays ONE bundle file (dynamic imports inlined); `build-embed.mjs` now refuses a build
    with chunks.
  - **Serving.** The test server already sent `_app/immutable/*` `max-age=31536000, immutable` and
    the page `no-store`, and kept the previous runtime release's `_app/immutable/*` for one
    generation. It now does the same for a desktop-published game's own files
    (`retiredGameImmutable`: the portal relay prunes re-hashed chunks, which would 404 a lazy chunk
    for a page loaded just before a republish; held in memory, so a test-server restart in between
    drops it, as it already did for the runtime's), and answers a bare `/<gameKey>` with a 301 to
    `/<gameKey>/`, query kept (the shell's relative URLs would otherwise resolve against `/`).
    `verify-runtime-live.mjs` HEADs the bundle again (the shell loads it by URL). The build's own
    `assets/` stay `no-store` (open item).
  - **Sentry (regression fixed).** Root cause: the SvelteKit 2.17 → 2.70 bump (#929/#936,
    2026-10-01, a day after the upload shipped) made the `inline` strategy unlink the emitted bundle
    AND its `.map` after inlining; every release since printed "nothing to upload" (confirmed in the
    bfa9541 release log). Not #1510: kit is 2.70.3 at 6bd8a6f, 13c5885 and bfa9541 alike, and an
    `IE_SOURCEMAPS=hidden` build at bfa9541 leaves no map. Now each chunk gets a debug ID at build
    time (`config-vite/debugIds.js`, `renderChunk` `order: 'post'`: the `_sentryDebugIds` snippet +
    `//# debugId=` appended, so no mapping moves and the file hash covers it), and
    `sentry-sourcemaps.mjs runtime` stages every shipped chunk + its map under that ID (the
    `index.html` re-base is gone); a shipped chunk with no map is a `::warning::`, `--strict` fatal.
    Dry run on a release-shaped `lines` build: every chunk's map assembled by the real `sentry-cli`
    under its own debug ID. The release build step gets `NODE_OPTIONS=--max-old-space-size=8192`: a
    hidden-map build dies at Node's default ~2.1 GB heap on a 16 GB machine (reproduced locally on
    main and on this branch; the bfa9541 CI release got through).
  - **Gates.** `pnpm check:sentry-sourcemaps` (new, run by CI's `check:all`, ~10 s): the
    synthetic fixture plus `sentry-sourcemaps-build.fixture.mjs`, which builds a three-file kit app through `config-svelte`
    - `config-vite` with hidden maps and checks a shell, a lazy chunk, a map + debug ID per chunk,
      exactly those staged, and frames mapping back to the source line; with `bundleStrategy:
'inline'` restored it fails 5 checks. `pnpm check:test-server-caching` (new, run by
      `check:all`, seconds): the real test server in local mode, the caching headers, one generation of retired chunks after
      a runtime flip and after two desktop republishes (4 checks fail without `retiredGameImmutable`),
      and the 301. `pnpm check:runtime-shell` (new, local, Playwright, skipped by `check:all`):
      runtime and desktop on the real test server, an inline delivery in a nested folder, an embed on
      a CDN origin; cold visit boots, every `_app/immutable/` request is 200 from the build's own
      folder with immutable headers, the shell is `no-store`, the Sentry chunk is fetched after the
      bundle (and never by a delivery without `telemetry.errors`), the bundle's debug ID is
      registered, a boot loads exactly what `check:family-runtimes` counts (plus the SDK); warm visit
      fetches the shell and takes every `_app/immutable/` file from cache; an online `arcade` boot
      fetches the online chunk from the build's folder (its room server is a closed port, so the join
      fails after the import); a pointer flip and a desktop republish keep the old chunk one
      generation. 60/60. `pnpm check:ktx2-transcoder` 93/93 (builds shared:
      `scripts/lib/game-build-variants.mjs`; its inline delivery uses a gate profile `rgs_url` may
      repoint, because request interception turns the HTTP cache off). After merging main it failed
      18 checks, the same on main: #1506 skips exported art nothing names (`editorArtUnused`), and
      the probe's scene drew nothing, so `probe.ktx2`/`probe.png` were never requested. The fixture
      scene now draws the image and the sheet frame, as a game's would (fixture only).
  - **Sizes** (`check:family-runtimes --measure`, gzip -6 per file as served; the measure builds
    with a stand-in DSN like the release and checks family markers across every file). First visit =
    shell + what it loads (bundle + CSS; `scripts/lib/build-chunks.mjs`); online boot = that + the
    family's online chunk (`ONLINE_MARKERS`), what `arcade`'s budget holds; repeat-visit code = the
    shell (the build's `assets/` are `no-store` and not counted).

    | Runtime  | Before (one page, no DSN) | First visit | Online boot | Repeat-visit code |
    | -------- | ------------------------- | ----------- | ----------- | ----------------- |
    | `lines`  | 699,525                   | 696,293     | —           | 3,952             |
    | `match3` | 707,569                   | 704,471     | —           | 3,951             |
    | `arcade` | 797,911                   | 724,029     | 781,619     | 3,950             |
    | `card`   | 711,600                   | 708,430     | —           | 3,951             |

    In production (real DSN) the `lines` page was 732,541 (bfa9541 release log); its first visit is
    now 696,414 (a release-shaped build: hidden maps, debug IDs) and a repeat visit's code ~3.95 KB.
    Budgets (`family-runtime-budget.json`) are measured + 2 % (710,219 / 718,561 / 797,252 for an
    online arcade boot / 722,599) plus a `shell` budget of 5,000 (a floor: 2 % of 4 KB is noise;
    what it catches is code creeping back into the uncacheable page).

  - **Parity:** the current-games harness on the 10 stand-in games (`fixtures.mjs`, then `run.mjs
--games-file … --no-gates`, main bfa9541 vs this branch): 10 pass, 0 changed screens (run after
    the review fixes too: error page static, `eagerPixiBoot` client-only). The first run, with
    Pixi's boot imports still lazy, was 0 pass / 21 changed screens: every head boot reached the
    same states 60–170 frames later, shifting time-based animation; with `eagerPixiBoot` the
    per-screen frame numbers are identical on both sides. No harness file changed.
  - ⏳ Needs a **runtime release** (automatic on merge). A desktop build gets it on its next build;
    the desktop launcher's own uploader (`Invisible_Launcher.py`, not in this repo) must upload
    `_app/` with the rest of `build/` — now the whole game, not just the KTX2 transcoder (Open
    items, KTX2 follow-up (4), is now blocking for desktop publishes).
  - **Desktop launcher checked** (`invisible-launcher` @ b5daea6, `Invisible_Launcher.py`): both
    publish routes (`publish_game_via_portal` and direct R2) upload every file of the build, sorted,
    so `_app/` goes up before `index.html`; a delivery zips everything but OS junk; `_GAME_MIME`
    types `.wasm`. Its post-publish verify reads `bundle\.[A-Za-z0-9_-]+\.js` from the local
    `index.html`, and the shell still names `_app/immutable/bundle.<hash>.js`. Every desktop game
    needs `_app/` to boot now, and gets this shape on its next build from `origin/main`.
- 2026-11-03 — **A shared page loads once, and the stock walk drops free-spin and undealt-symbol
  art** (branch `claude/buffaloduel-texture-memory`). Audit of `overlay-buffaloduel`: 513 MB of
  resident textures on desktop (build of 2026-11-02 20:28; the owner's 2026-11-03 09:32 rebuild
  is 488.7 MB). Measured on that rebuild's baked bundle and published assets, `main` vs
  this branch built the same way (Play4Fun transport): **59 → 49 textures, 488.7 → 415.3 MB
  resident, 31.3 → 27.6 MB downloaded** at boot. Three engine changes:
  (1) `pixi-svelte` `sharedSheetPages.ts`: Pixi's spritesheet parser loads `dirname(json) +
meta.image` unnormalized and caches by that string, so a page in the shared `_pages/` store
  (`../../_pages/<hash>`) loaded once per sheet folder and once more for a rig. The parser now loads
  the joined url, the one the rig loader already used. Here: `S_StaticElements` (editor-art and
  editor-symbols copies) and the pages `S_UI_2`, `S_BigWin`, `S_FireCracker`,
  `S_HolographicBackdrop` share with rigs, 43 MB. Fixture `fixtures/sharedSheetPages.fixture.ts`.
  (2) `stockAssets.ts`: the symbols doc's `map` is read only for symbols the board can show; the
  project's entries for undealt `BOOST`/`COLLECT`/`MYSTERY` named the stock `M` and `W` rigs and
  kept `symbols2` (9.6 MB). (3) A game that can never enter free spins (rule off, no bonus route
  to `freeSpins`, no reels mode of its own, no authored doc firing a free-spin cue — all in
  `freeSpinsReachable`) keeps nothing for `FreeSpinIntroVisual`, `FreeSpinOutroVisual`,
  `FreeSpinCounter` or the coded `BoardFrame` glow, which mount nothing until a free-spin cue:
  `fsIntro`, `freeSpins`, `winSmall`, `reelhouse` (21 MB). A component instance a free-spin feed
  hides stays mounted, so its stock art is still kept. Fixture cases 9–10 in
  `stockAssets.fixture.ts`, mutation-checked against `main`. The `[Cache] already has key`
  warnings for `H1_static`… remain (both copies of `S_StaticElements` register the bare frame
  names; same texture now). Systemic, not one game's: `commonoverlayproject` (same method) goes
  34 → 27 textures, 214.7 → 176.8 MB, 16.45 → 15.08 MB downloaded (two `S_Reel` sheets and two
  sheet/rig pairs sharing a page, plus the same free-spin art). A rig page declaring `pma: true`
  keeps its own cache key (`engine-rig` `assets.ts`, `#pma`, never sent on the wire): Pixi's cache
  ignores the alpha mode a load asks for, and the page store shares one WebP between a sheet and a
  `pma` rig. A cinematic's scoped cue (`signal:boardFrameGlowShow`) counts as a free-spin switch.
  **Art only an overridden component default names stays unloaded.** The editor-art export ships
  every image/rig default a component declares, and the game loaded all of it: here test6's
  `S_UI` (67 MB, the shared `hudReadout`'s frame default) and `R_SpinButtonNew` (27 MB, a shared
  button's rig default), both overridden by every placement. The walk now also judges the
  project's exported sheets, images and rigs (`editorArtUnused`), each reached by any name the
  reachable game holds (effective params; a node's own `assetKey`/`region` only where the
  renderer reads them), by everything in a def the walk never expanded or the engine mounts from
  scenes it builds itself, and by project param defaults and shader effects. A sheet needs its
  frame names for that (frames also register bare), which the export now records
  (`editorArtExport.ts` `names`); an older bundle keeps every sheet. Measured: 415.3 → 388.7 MB on
  the published bundle, → 321.6 MB once republished (−93.7 MB); `commonoverlayproject` unchanged
  (its readouts draw the default); board, HUD and spin button identical, same console. Fixture §11.
  **Desktop stays uncompressed — measured, not assumed.** The KTX2 twins (UASTC q1) transcode to
  BC7 on a desktop GPU at ¼ of the memory, but drawn 1:1 against the WebP on `overlay-buffaloduel`'s
  4-aligned pages they move **9.8k–22.5k fully opaque pixels by more than 20/255, worst 76–107**
  (PSNR 34–38 dB) — the same order as the lossy WebP the 2026-09-23 `nearLossless` decision
  rejected for banding (51,588 px, worst 92). Phones already take that trade; a desktop default
  would show it. Residency stays too: sparing rarely-shown art from the warm-up brings back the
  0.1–1.6 s first-show uploads it removed (2026-10-27). **Page size is not the pipeline's
  problem:** every page over 1 Mpx already has a twin, floored to 4×4 blocks (`ktx2Dimensions.ts`,
  revision 2) — `3593×2573` was never barred from KTX2. What costs desktop memory is EMPTY page:
  test6's 4096² `S_UI` page (14% drawn), which both games load through the shared `hudReadout`
  def's default (open item above); the FX bake's pages are 9–15% drawn (`engine-fx` `bake.ts` packs untrimmed
  full-bounds cells). **Not verified:** a spin, since the build URL answers a fresh demo session
  with `not found` at the RGS on `main` and live too. **Owner-side content** for this game: see
  the open item below.
- 2026-11-03 — **The runtimes are ~79 KB gz smaller: no lodash, terser, no WebGPU renderer**
  (branch `engine-bundle-trim`). Three changes, sizes from `check:family-runtimes --measure`
  (release env, gzip -6), `main` 13c5885 (after the KTX2 transcoder left the page) → this branch:

  | Runtime          | Before B | After B | Δ                 |
  | ---------------- | -------- | ------- | ----------------- |
  | `lines` (`slot`) | 778,557  | 699,525 | −79,032 (−10.2 %) |
  | `match3`         | 786,791  | 707,569 | −79,222           |
  | `arcade`         | 881,386  | 797,911 | −83,475           |
  | `card`           | 791,155  | 711,600 | −79,555           |

  On the slot runtime, one change at a time (measured on 6bd8a6f, before the transcoder change):
  lodash −28,097, the WebGPU stub −15,727, terser −34,939.
  - **lodash → native.** The runtime's only uses (`_.range`, `_.flatten`, `_.findLast` in
    `engine-game`, `utils-book`, `utils-slots`, `apps/lines`; `_.merge`, `_.values`, `_.entries`
    in `utils-shared`) are `Array.from`, `.flat(2)`, `findLast`, `Object.values/entries` and a
    small deep merge in `utils-shared/i18n.ts` that keeps lodash `merge`'s rules for a messages map
    (arrays merge by index, `undefined` never overwrites; 20,000 random catalogs gave the same result
    as lodash). `_.range` rounded a fractional length up, which the reel's padding (a multiplier
    × the reel length, e.g. 1.2 × 6) relies on, so that one keeps `Math.ceil`. lodash is no longer a
    dependency of any runtime package; the reference apps (`price`, `scatter`, `ways`,
    `number-picker`, `cluster`) keep their own.
  - **Terser minifies the client bundle** (`config-vite` `terserClient`, `compress.passes: 2`,
    `terser` 5.51.2 a `config-vite` dependency, so a game repo resolves it too). The SSR pass that
    prerenders `index.html` stays unminified as on `main` — `build.minify` in the config would reach
    it, so the plugin runs after `sveltekit()` and skips a `build.ssr` pass. Nothing in the engine
    reads a function or class name, and esbuild already mangled them. Build time: the four-runtime
    `--measure` run 178 s → 250 s (one `lines` build ≈ 34 → 55 s). Hidden source maps still come
    out right: a captured terser bundle + map went through `sentry-sourcemaps.mjs runtime --dry-run`
    (one debug ID, upload OK) and a page position maps back to the right Pixi line.
  - **The WebGPU renderer is stubbed** (`config-vite/pixiRenderers.js`): only for imports from Pixi's
    `autoDetectRenderer.mjs`, `isWebGPUSupported` answers `false` and `./gpu/WebGPURenderer.mjs` is
    a module that throws if ever constructed. A device without WebGL still falls through to the canvas
    renderer. The WGSL strings filters carry for both renderers stay. `pixiRenderers.fixture.mjs`
    (in `check:all`) fails if the installed Pixi moves that file or stops making those imports, and
    the plugin fails a build in which `autoDetectRenderer` was bundled but an import was not stubbed.
  - **Budgets lowered** to these sizes + 2 % (`family-runtime-budget.json`: 713,516 / 721,721 /
    813,870 / 725,832), as the KTX2 change did.
  - **Found, not fixed here (pre-existing on `main`):** an `IE_SOURCEMAPS=hidden` build no longer
    leaves `_app/immutable/bundle.*.js` + its map in `apps/lines/build`, so `sentry-sourcemaps.mjs
runtime` printed "nothing to upload". **Fixed by the shell + bundle change (entry above).**

- 2026-11-03 — **The KTX2 transcoder is no longer inlined into every build, and a compressed texture
  that fails falls back to its WebP/PNG twin** (branch `engine-ktx2-transcoder-external`). **Why:**
  `config-vite`'s `assetsInlineLimit: Infinity` turned `libktx.{js,wasm}` (imported by `pixi-svelte`
  via `?url`) into base64, so every player, desktop included, downloaded ~520 KB gz of a transcoder
  only the compressed tier (`preferCompressedTextures`: phones, `deviceMemory` ≤ 4, `?quality=low`)
  ever runs; the comment and the design doc claiming libktx was excluded were wrong. **Now:**
  - `assetsInlineLimit` is a function that inlines everything except libktx; the two files ship as
    `_app/immutable/assets/libktx.<hash>.{js,wasm}` (immutable, content-hashed).
  - **URL.** Emitted as-is, the inline (`iife`) build resolved them with Vite's
    `document.currentScript.src || document.baseURI`, i.e. `<page>/assets/…`, a 404 only a phone
    would ever hit. `config-vite/assetUrls.js` (`enforce: 'post'`, inline builds only) wraps
    SvelteKit's `renderBuiltUrl` so a JS-hosted asset url is anchored on the chunk itself, the same
    expression SvelteKit uses for `import.meta.url`: the script's `src`, else
    `new URL('_app/immutable/bundle.<hash>.js', document.baseURI)`. Runtime (`/<gameKey>/` on the
    test server), a desktop ☁ Publish build (same `/<gameKey>/` shape, its own files) and an inline
    delivery in any folder resolve `<page dir>/_app/immutable/assets/…`; the embed (`single`, ES
    module) build is untouched and keeps `new URL(…, import.meta.url)`, i.e. the CDN folder
    `game.js` came from.
  - **Fallback.** `pixi-svelte/ktx2Transcoder.ts` fetches both files on the first `.ktx2` load (not
    at boot), refuses a non-OK answer, an HTML page or an invalid wasm, and gives Pixi's worker
    `blob:` urls of the checked bytes. Left to Pixi, a missing script is an uncaught `TypeError` in
    its message handler and a missing wasm leaves every `.ktx2` load pending forever. Each fetch
    times out after 30 s; a failed check is retried once (1 s later) inside the promise every
    concurrent load awaits, then remembered, so later loads fail at once. `editor-scenes.ts` records the WebP/PNG as the entry's
    new `Asset.fallback` wherever it picks a `ktx2Json`/`ktx2`/`ktx2Atlas` twin (editor art, symbols,
    book-VFX/transition/flight layers) and `AssetsLoader` loads it when the `.ktx2` path throws,
    with one `[ktx2] …` `console.warn` per session (a Sentry breadcrumb when reporting is on). The
    boot splash never selects a twin, so it is unaffected. Also fixed on the way: a bet-mode icon
    (`betModeMeta.ts` `artUrl`) handed its `<img>` the `.ktx2` on the compressed tier; it now uses
    the WebP/PNG.
  - **Sizes** (`check:family-runtimes --measure`, `index.html` gzip -6): lines 1,298,733 → 778,390 B,
    match3 → 786,534, arcade → 881,195, card → 790,949 (−520,343 B each; the "before" for the three
    non-slot ids is derived from that one measured delta). Budget lowered to measured + 2 %. The
    transcoder now costs a phone two extra requests (319 KB + 48 KB gz) on its first `.ktx2`.
  - **Gate:** `pnpm check:ktx2-transcoder` (local, minutes, Playwright; skipped by `check:all`):
    builds the runtime, an inline delivery (`2complex`) and an embed (`operator-embed`), serves the
    runtime from the real test server (`TEST_SERVER_LOCAL`, versioned release) and the deliveries
    from a nested host folder and a separate CDN origin, boots each with `?runtime=1&quality=low`
    against a stub `/api/editor/runtime` (one image + one sheet with `.ktx2` twins), and checks the
    transcoder comes from `_app/immutable/assets/` and the `.ktx2` loads with no twin; then with
    both transcoder files blocked, only the wasm blocked, the wasm never answering (the real 30 s
    timeout, twice) and the `.ktx2` 404ing, that the transcoder is retried once and both twins
    load with exactly one warning; and that `?quality=high` requests no transcoder at all. 93/93 pass; with the url fix reverted it fails on the inline
    build (the transcoder requested from `<page>/assets/`) while the fallback still draws the art.
  - **Release / publish / delivery:** nothing needed changing. `publish-runtime-bundle.mjs` uploads
    every file under the build (`.wasm` typed, landed count verified) and the test server hydrates
    them all and keeps the previous release's `_app/immutable/*`; `sentry-sourcemaps.mjs` strips
    only `.map` (verify passes on the new build); `publish-game-bundle.mjs` and the portal relay
    (`gameBundleRelay.ts`, wasm typed) upload every file; `build-delivery.mjs` keeps `_app/` and
    strips only `.ts`/`favicon.svg`/`loader.gif`; partner delivery upload types wasm. The desktop
    launcher's own uploader (`Invisible_Launcher.py`, not in this repo) is not verified.
  - **Parity:** the current-games harness on the 10 stand-in games (main 6bd8a6f vs this branch):
    10 pass, 0 changed screens (they render the uncompressed tier, which loads no `.ktx2`).
  - ⏳ Needs a **runtime release** (automatic on merge). Not verified on a physical phone.
- 2026-11-03 — **Low-end render tier now starts at 4 GB.** Owner call: almost no phone shipped in
  2026 reports 2 GB or less, so `renderTier.ts`'s `LOW_END_MEMORY_GB` is 4. A Chromium device
  reporting `deviceMemory` ≤ 4 now renders at resolution ≤ 1.5 with no MSAA, and its particle
  budget starts at half (`particleBudget.ts` reads the tier). Safari still reports nothing, so
  iPhones stay `full` and only the adaptive budget thins their particles. `?render=` and
  `?particles=` overrides are unchanged. Not verified on a physical 4 GB phone.
- 2026-11-03 — **A rig rebuilds its meshes once a drawn frame, and the board geometry is cached**
  (branch `claude/game-performance-audit-e0546b`). From a performance audit of
  `overlay-buffaloduel` on a real GPU (Intel Arc, D3D11) with the CPU slowed 4×: base spins 25 fps,
  each Hold and Win bonus 18–21 fps with 12–29 frames over 250 ms and freezes up to 1.55 s; desktop
  speed holds ~53 fps with bonus hitches to 480 ms. Two engine costs fixed:
  - `RigView` (`engine-rig/pixi`) rebuilt every slot mesh in `update` AND again in `onRender`, so a
    frame posed each rig twice, hidden or not. `update` now only poses the skeleton; `onRender`
    rebuilds the meshes, and skips a view under a hidden container (below its render group's
    root), which is rebuilt on the first frame it shows. Measured on the local `lines` build with
    the CPU slowed 6× (same seed both sides, 3 rounds): mesh rebuilding 123–184 → 64–116 ms per
    second of play. `tools/rig-parity/render.mjs` (plain, `--slot-objects`, `--fresh`): 44 rigs,
    188 frames, worst 0.00%; `parity.mjs` 306 skeletons, 0 failures.
  - `boardGeometry()` (`engine-game` `gameState.svelte.ts`) resolved the `reelGrid` node and its
    per-layout overrides on every call, once per cell per frame (~12% of a spin's JS on the
    audited game). It is a `$derived` now; its inputs (the stored node, the layout type) are both
    reactive. The sample game has no authored grid, so the local benchmark cannot show this one.
  - **Not changed, on purpose:** splitting `propsSyncEffect` per prop (14.8% of the bonus's JS).
    `Sprite` hands `texture` and `width`/`height` to `BaseSprite` together and Pixi's size depends on
    the texture, so a per-prop effect would change behaviour, and it adds effects to every mount —
    mounting is what the bonus freezes are made of.
  - **Still open:** the Hold and Win freezes are component MOUNTS (Svelte creating effects for the
    respin beat's screens and cells in one frame, after a flow `wait` and in the ticker frame), not
    per-frame cost. Next is staggering or pre-mounting the bonus screens. Also: 513 MB of
    uncompressed resident textures on desktop (a 4096² UI page, a 3593×2573 smoke page no KTX2 can
    take), the `S_StaticElements` and holographic pages loaded twice, and the stock `sounds.mp3` /
    `symbols2/3` / `fsIntro` / `reelhouse` kept by the stock-asset walk.
- 2026-11-02 — **A particle budget, and alpha-0 particles are no longer drawn** (branch
  `claude/particle-budget`). Owner report: `overlay-wishworld`'s particles kill performance.
  Profiled on a Pixel-sized page with the CPU slowed 4×: up to ~4,000 live particles and 7–134
  screens of additive overdraw a frame (three pot-beam emitters at 1,000 spawns/s capped at 200, a
  full 1,336×755 background frame used as a particle in the bonus); particles were over half of a
  spin frame. Two engine changes in `pixi-svelte`:
  - `particleBudget.ts`: one quality factor (0.25–1) every `<ParticleEmitter>` scales its cap and
    spawn chance by (emitters capped at 8 or fewer keep every particle). Off until a game turns it
    on (`Game.svelte` does; the tools never do). It starts at the render tier's cap (`reduced` ⇒
    0.5) and, when adaptive, steps down by 0.8 after a second of frames slower than 1.5× the
    target and back up after three faster than 1.1×. A deterministic render never adapts;
    `?particles=<0.25..1>` pins it.
  - `ParticleEmitter` marks a particle whose alpha is 0 not renderable: Pixi blends every sprite
    whatever its alpha, and the idle pot beams were 600 such particles every frame.
    Measured on `overlay-wishworld` (same scenario, adaptive): median frame idle 450 → 233 ms, spin
    450 → 267, coin drop 467 → 333, pot trigger 667 → 383 (p95 2.2 s → 1.2 s); pot peak 3,981 → 1,030
    particles, 134 → 31 screens. Seeded renders of `commonoverlayproject` match `main` exactly.
    Hidden-container emitters are NOT paused: an ambient effect on a screen shown later would start
    empty, and skipping updates shifts the seeded random sequence. Not verified on a physical phone.
- 2026-11-02 — **An author-added layout bucket no longer falls back to Stake values.** Two coded
  leftovers from the four fixed buckets: (1) a bucket with no canvas size in the doc took the coded
  fallback bucket's box (`stateLayout.ts`: Stake desktop 1422×800) ahead of its own profile box —
  `createLayout` now goes doc box → coded box for that id → profile box; (2) the coded UI compared
  the bucket id with `landscape`/`portrait`, and `UIDefault` indexed its HUD map by it, so an
  added bucket drew no coded HUD at all. New `stateLayoutDerived.layoutKind()` (`codedLayoutKind`
  in `constants-shared/layoutProfile.ts`) names the coded layout a bucket uses: a legacy id is its
  own kind, a `stacked` bucket is portrait, any other is classed by the default rules on the live
  window. Authored data (HUD positions, overrides, boxes) stays keyed by the bucket id. Identical
  for the default profile (parity grid in `test-layout-profile-parity.mjs`);
  `check:canvas-window-scale` covers the box order. A runtime release on merge.
- 2026-10-30 — **The test server prices a run of wilds by the wild that leads it** (branch
  `claude/sweet-babbage-1f324o`, found reviewing #1444). The lines mock priced every leading run of
  wilds through the `WILD` row and reported `WILD`; the contract's `projectWild` took the first
  in-play wild with a paytable, so a project whose growing wild `CL` carried a row (and `W` none)
  had a stray `W` dealt at `CL`'s prices and its `CL` lines reported as `W`. Now the contract sends
  each expanding/growing wild that travels under its own name with an authored row in a new
  `wildPaytables` grid field (and keeps it out of `wild`); `makeMock.validGrid` keeps a row only for
  a wild the grid deals; the mock's `evaluatePaylines` prices a leading run by the LEADING cell's
  wild — its own row, reported as that wild — the run continuing over any wild, and the `config`
  event declares the row. A run led by `WILD`, or by a wild with no row, is priced as before. No
  field ⇒ byte-identical (`check:lines-parity`, `check:deal-parity`, `check:mock-contract`
  unchanged). Guards: `check:wild-rewrite` §6 (mock and facade agree on `CL` money),
  `check:mock-contract` "an own-named feature wild carries its own line row". Not a runtime release
  (mock, test server and launcher contract only).
- 2026-10-29 — **A reel no longer swaps its symbols when the spin takes over from the pre-spin**
  (branch `claude/reel-handover-jump`). Owner report on `commonoverlayproject`: as each reel's
  opening acceleration ends it snaps to a different set of symbols before rolling on. Logged in
  `createReelForSpinning`: the result lands in the same frame the first pre-spin lap ends (and if
  it lands mid-lap, mid-lap), and `generalSpinWith` laid the result above `prevSymbols` — by then
  the loop's NEWEST lap, still above the window — placed as if the reel were at rest, so the strip
  on screen was replaced by that one in a single frame. It now hands over from the strip as drawn
  (`onScreenTail` in `src/stripHandover.ts`: the cells from the top resting seat down, at their
  current y), `prevSymbols` is gone, the pre-spin lap handover is synchronous, and the loop stops
  once the spin has taken over. At rest and at a lap's end the strip lands exactly where it did;
  mid-lap it starts up to half a row off the old placement, and the slide that follows spends the
  time it would have from there (`handoverShift`), so every reel still lands on the frame it always
  did: seeded renders on replayed RGS answers match `main` at rest and on the frame each spin
  settles. Fixture: `packages/utils-slots/stripHandover.fixture.ts`.
- 2026-10-28 — **Rolling symbols slide under the board edge instead of popping in and out**
  (branch `claude/trusting-bardeen-1rd4b9`). Owner report: a reel symbol only appeared once its cell
  was well into the window and snapped out the same way, leaving a visible gap at the top and bottom
  of every spinning reel. Cause: `SymbolWrap`'s in-frame cull tested the symbol's CENTRE against the
  window, so a cell was not drawn until half of it was already inside, and `BoardMask` never got
  to clip anything. Fix: while a cell's reel is ROLLING (`reelState.rolling`, passed by
  `ReelSymbol`), a symbol on the masked layer is drawn as soon as any part of its row touches the
  window and the mask clips the rest; the mask is always the tight window while a reel rolls. At
  rest, and on the unmasked animating layer, the centre test is unchanged, so a resting board draws
  exactly what it did. (A first cut applied the margin at rest too, and the current-games harness
  showed changed settled boards on `commonoverlayproject`.) Each cell still mounts once per pass, so
  the 2026-10-27 spin-CPU work is unchanged. Merged with the filler pool (`ReelPaddingPool`, entry
  below): a pooled view now takes its next cell half a row before the window edge too; a view's
  cells are `rows + 2` pitches apart and the widened window is `rows + 1`, so no view needs two.
  Drawing early must not START early: a rig or flipbook's clock runs from mount, so mounting half a
  row sooner left every animated symbol further into its loop at rest — `commonoverlayproject`'s
  settled, win and big-win screens all changed, identically with or without the margin at rest.
  A cell in the half-row band ABOVE the window (centre not yet inside) is now `held`: `Symbol` holds
  its rig / flipbook on the first frame and does not make its state's Element FX until the centre
  crosses — the frame it used to mount on. The FX matter twice: their loops' clocks start at mount,
  and each FX filter draws its seed from `Math.random` when it is made, which the harness seeds as
  one sequence for all cosmetic code (`determinism.ts`), so an early filter shifts every later draw.
  (Holding only the rig / flipbook left the harness diffs pixel-identical.)
  `check:svelte --only apps/lines` at baseline; not seen in a browser (the sandbox could not load the
  game's art), so the owner should watch a spin.
- 2026-10-28 — **Expanding and growing wilds on lines games** (branch
  `lines/expanding-growing-wilds`, plan `docs/design/expanding-and-growing-wilds.md`, reference game
  Slotmotion's _Fairy's Charm_). Runtime release: it touches `apps/lines` and
  `packages/engine-flow-v2`, but a game whose RGS never sends the new events is drawn as before.
  - Wire → book: the lines mock (`scripts/mock-wild-rewrite.mjs`) emits the reference game's
    `expandedWild` / `growingWild` + `symbolSetInMatrix`. The facade
    (`packages/rgs-translator-eagaming/src/wildRewrite.ts`) turns them into `expandWild { reel, row,
symbol, cells, paid }` and `growWild { origin, symbol, cells }`, after the `reveal` and before
    its `winInfo`. `playedSpin` stays the landed board; the wins are the final board's. A
    `symbolSetInMatrix` with no wild before it still reaches the facade's other paths.
  - Presentation: one module, `apps/lines/src/game/wildRewrite.svelte.ts`, serves the coded
    handlers and the Flow effects (both events are in the v1 and v2 lines vocabularies).
    - Expand, with stacked art covering the whole reel: the stacked picture grows from the landed
      slice to the full reel (`StackedPicture.svelte` follows the grow state).
    - Expand, otherwise: a cell-by-cell morph outwards from the origin, each beat capped at
      `TRANSIT_BEAT_CAP_MS`.
    - With `expandingWilds.show` `onWin` (the default, as the reference game draws it), an
      expansion no paying line crosses (`paid` false) is not drawn.
    - Grow: the origin bursts, then the cells morph into the wild.
    - On a slam the final board still lands at once.
  - Gates: `pnpm check:wild-rewrite` (in `check:rgs`, base spins and free spins),
    `check:lines-parity` unchanged, `check:mock-contract`, `check:game-config-family`,
    `check:flow-bonus-modes` (the new vocabulary entries are checked on their own, outside the
    pinned hashes).
  - **Played** through `scripts/playtest/wilds-screens.mjs`: the built runtime on the harness's
    `cg-lines` stand-in, `FORCE_WILDS=1`, `?ie_determinism`, both the coded path and
    `?flowV2=lines`, with no console errors. It showed four things:
    - a paid expansion fills the reel before the win line is drawn;
    - an unpaid one under `onWin` leaves the reel as it landed;
    - `always` draws it;
    - the plus-grow morphs up, down, left and right, clipped at the edge.
      A scatter on the reel stays.

    The plain vite dev game draws no board in the build container (software WebGL at about 4 fps),
    which is why the harness is used. The grow's "burst" reuses the wild's `win` state (gold frame
    included), so the origin reads as a winning cell for about half a second. It is open for a
    design look.
- 2026-10-28 — **A rolling reel's filler is drawn through a fixed pool of views per reel**
  (branch `claude/reel-view-pool`). The cells a spin streams through the window (each pre-spin
  lap's fresh strip, the slide's padding) each mounted their own `ReelSymbol` and were destroyed
  after one pass — the mount churn the 10-27 profile put at ~40% of spin CPU. `createReelForSpinning`
  now marks those cells `padding`; `BoardBase` skips them and `ReelPaddingPool` draws them through
  `rows + 2` views a reel (a cell's view = its strip ordinal mod `rows + 2`, the ordinal carried
  across the lap renumbering). A view takes its next cell on the frame that cell enters the window
  and keys everything inside on it (`instanceKey`), so the art starts as a new mount's would;
  `SymbolWrap` keeps the view mounted, hidden outside the window (`keepMounted`). Board cells,
  targets and every cascade path are drawn as before. Two traps found on the way: a reused view's
  `Symbol` re-mounts its top node when its `symbolFx` branch flips and Pixi appends it last, over
  the pots overlay's rolling token (the view's symbol now sits in its own `Container`); and handing
  the views fresh `{ cell, row }` objects every frame re-ran every prop-derived in them per frame
  (`shown` now holds the cells). Verified with seeded renders of `commonoverlayproject` against
  `main` on a replayed RGS answer: identical at idle and every 4th frame from 4 to 200 of a spin.
  Measured (4 spins, 4× CPU, alternating builds, 3 runs each): main-thread CPU 16.0 s → 14.2 s
  mean (−11%), long-task time 15.3 s → 14.1 s; noisy in this GPU-less container, ranges overlap.
  Left: `BoardBase`'s keyed `{#each}` still makes an item per filler cell each lap (cheap), and
  `addPadding` publishes the renumbered strip one flush before `placeY` moves it (a possible
  double swap per lap, pre-existing). Not verified on a physical phone.
- 2026-10-27 — **A rolling reel costs ~18% less CPU: the reel geometry and the prop sync are
  cached** (branch `claude/reel-smoothness`). Owner report on `commonoverlayproject`: reels not
  smooth on phones. Profiled an unminified runtime spinning at 4× CPU slowdown: ~40% of spin CPU was
  Svelte creating and destroying effects as cells mounted (`SymbolWrap`'s in-frame `{#if}`, and
  `preSpinPadding` making a fresh strip of cells every lap), ~8% was `symbolY` resolving the whole
  board geometry per cell per frame (through the layout bucket), ~5% `propsSyncEffect`'s
  `Object.keys` over the props proxy (a descriptor read per prop). Fixed: the layout bucket
  (`createLayout`) and the reel pitch / lead (`gameState` `buildBoard`) are `$derived` (every input
  reactive); the prop sync walks `Reflect.ownKeys` (same keys on every Svelte props proxy). Measured
  on the same data, 6 spins at 4× CPU, alternating builds: main-thread CPU 28.7 s → 23.5 s mean
  (3–4 runs each), long-task time 28.9 s → 23.0 s. **Tried and dropped:** pooling the pre-spin
  loop's cells (reuse the cells it made, keep their art mounted hidden while rolling) measured no
  better than without it (24.8 s mean): the hidden rigs it keeps ticking cost what the saved mounts
  did, so the churn is still open (see Open items). Rigs still pose twice a frame and tick while
  hidden on purpose (pausing a hidden rig would starve a `land` beat of its completion).
- 2026-10-27 — **FX no longer stall the frame they first play on; the game's art stays on the GPU;
  low-end devices draw fewer pixels** (branch `claude/nice-albattani-a03tcm`). Owner report on
  `commonoverlayproject`: reels not smooth and FX skipping frames, mainly on phones. Profiled in the
  headless shell (Pixel-sized page, CPU 1× and 4×, the authoring mock's forced drop, pot fill and
  Hold and Win): every program compiled after loading lined up with a 0.8–2.8 s frame
  (`element-fx-color-mix` and `-electrocute` on the first spin, the camera `rgb-split-filter` on the
  pot fill, `invisible-rig-dark-tint` in the bonus), and 19–35 MB of uncompressed stock sheets were
  first uploaded mid-play, each up to 1.6 s. Pixi 8.22's GC also unloads any `ImageSource` not drawn
  for 60 s, so a rarely shown sheet stalled again every time it came back. Fix: `AssetsLoader` now
  ends with `warmGpu` — uploads every loaded texture source (sliced 8 ms a frame,
  `autoGarbageCollect = false`), then runs registered warm-ups; the game registers `gameFxWarmup`,
  which walks the boot bundle for every Element FX / camera kind (layout entries, symbol states,
  Flow v1 steps, Flow v2 literal inputs) and compiles each through `prewarmElementFx` /
  `prewarmCameraEffects`; the loader compiles the rig dark tint when a rig loaded. A/B on the same
  data and forced rounds, live runtime vs this branch: programs compiled after loading 6 → 0, image
  uploads mid-play 19 MB → 0.8 MB (small text canvases only), stalls > 300 ms 17 (worst 15.4 s) → 6
  (worst 640 ms); same rounds played, same console. Owner asked that the fill-rate cuts be for
  low-end devices only: `renderTier.ts` — `reduced` (`deviceMemory` ≤ 2 GB or `?render=reduced`)
  caps resolution at 1.5 and turns MSAA off; verified 618×1373 vs 824×1830 backing store, no MSAA,
  the full play intact. Note: with `useBackBuffer` Pixi already makes the canvas context without
  antialiasing, so MSAA only ever lived on the back buffer. Fixture:
  `apps/lines/src/game/authoredFxUses.fixture.ts`. Not verified on a physical phone.
- 2026-10-26 — **The current-games harness plays published arcade games, and stops failing free-play
  games main cannot play either** (branch `claude/upbeat-hamilton-sgv1dh`). Since #1352/#1353 every
  PR read `12 pass · 2 fail`: `testarcade` (arcade) was driven with the slot `lines` script, and
  `match3test` stalled at its first `swap` on both sides. Arcade now has its own script,
  `screens/arcade.json` (6 screens: boot, falling bodies, a held ← steer, round over, again), picked by
  `scriptFor('arcade')`, with a new `hold { key, frames }` op (`play.mjs`; `browser.mjs` `key()` takes
  the arrows); the new `cg-arcade` fixture is Game Maker's arcade scaffold, and `cg-match3` now
  carries the `freePlay` contract a publish derives. The match-3 swap needed no change: a rules game
  takes input without a round (`match3TakesInput`), and the fixture plays all 5 screens under
  `freePlay`. The live stall reproduces exactly (same step, `moves 0`, `roundOpen false`,
  `movesLeft 0`) when the snapshot's flow is not match-3's, the create-only re-scaffold trap that
  broke `salmons`, so the published game likely needs a fresh scaffold (owner; this session's R2
  key could not read either snapshot). New compare rule (`assemble.mjs`, plan's `freePlay` flag): a
  free-play game's scenario main stalls in identically, the branch no worse, is a note, not a
  failure; every scenario so ⇒ `not rendered (main's runtime cannot play the game either)`. Slots
  are unchanged (never free play). Proved locally: fixtures `2 pass · 0 fail`; the two fixtures with
  each other's flow `2 pass` with the stall notes; `assemble.fixture.mjs` and `play.fixture.mjs` cover
  the rules. Harness only: no runtime change, no release; the PR's own current-games status fails by
  design (it edits the harness) and needs the owner's review.
- 2026-10-25 — **A running game's console is quiet again** (branch `claude/charming-cannon-rjv7ba`,
  in review). Owner report on `commonoverlayproject`: a 3 MB console of warnings from one session.
  Reproduced by playing the live game headless (boot, continue, one spin) and traced per line.
  **Engine fixes:** (1) the facade's opt-in `IE_DEBUG` trace (`toBookEventAmount` on every win) is
  gone; the money path it watched is pinned by `check:rgs`. (2) The version-pin warning fires once
  per `id@version` (`warnPinNotHonoured`, `registerComponents.ts`) instead of on every instance
  render; detail in [component editor status](component-editor.md). (3) A held screen timeline's
  node driver no longer reads a destroyed `<Cinematic>`'s `$derived` (Svelte `derived_inert`); see
  [cinematic status](cinematic.md). (4) `engine-rig`'s `.atlas` loader unloads each page it fetched
  through the loader, as Pixi's spritesheet does its image; it destroyed the page's
  `TextureSource` instead, which Pixi flagged ("destroyed instead of unloaded") whenever the boot
  splash released its rig. A page handed in through `images` is still disposed. (5) The stock-asset
  walk keeps no stock sheet for a frame a project SYMBOL sheet registers under the same bare name:
  the symbol export packs bare names beside the scoped ones, so a project bound to the shared
  `engine-symbols` sheet loaded the stock `symbolsStatic` too and registered all 17 frames twice
  (Pixi `[Cache] already has key`, the drawn one left to load order). The export now records each
  sheet's bare frame `names` in `symbols.index.sheets[]`; only stock FRAME sheets (`type:
'sprites'`) are skipped for them, so a stock rig or font sharing a frame's name still loads, and
  a bundle without `names` keeps the old behaviour. **Left as is, on purpose:** `totalwin.png` is packed by both stock `freeSpins` and
  `winSmall` (kept together, every game, upstream art); the remaining lines are the project's own
  data, each already saying what to fix (Flow screens missing from the layout, a dictionary symbol
  on no strip, undeclared mapping entries, `BLANK` with no art, a state machine naming a timeline
  with no actors). Verified: `test-component-closure`, `stockAssets.fixture` (four new cases),
  `check:rgs`, the symbol/component/cinematic/rig gates, svelte-check at baseline, and the new
  `packages/engine-rig/src/pixi/assets.fixture.ts` (fails on the old unload). Reaching online games needs a `runtime:lines`
  release; the closure and `names` changes ride the launcher deploy.
- 2026-10-23 — **Storybook 10.** `storybook` and every `@storybook/*` package move from 9.0.15 to
  10.6.3 (`config-storybook`, `pixi-svelte-storybook`, `components-storybook`), and
  `@chromatic-com/storybook` from 3.2.5 to 5.4.0; `@storybook/addon-svelte-csf` 5.1.5 already
  supports 10. Storybook 10 is ESM-only, so `config-storybook` is `"type": "module"` and its index
  imports carry `.ts` extensions; `preview.ts` takes its `Preview` type from the framework
  (`@storybook/sveltekit`) rather than the renderer, which drops the direct `@storybook/svelte`
  dependency. Story indexes are unchanged (27 in `pixi-svelte-storybook`, 88 in `apps/lines`).
- 2026-10-20 — **A rig's `anchor` means one thing: the point of its Bounds frame that lands on
  (x, y).** `<RigProvider>` pivoted a rig by the sprite rule, `anchor × requested width/height`: it
  assumed the art's top-left at local (0, 0) and read a DISPLAY size as a LOCAL offset, while a rig's
  local space is skeleton space (origin at the skeleton origin, y flipped, load-scaled). So
  `anchor={0.5}` with a size shifted the art up-left by ≈ scale × size/2, and callers worked around
  it (`StackedPicture`'s `anchor={0}` + `centreBox`). Now an anchor picks a point of the authored
  box (`rigFramePivot`, `pixi-svelte/src/lib/rigBox.ts`), no anchor keeps the origin, and the
  `centreBox` prop is gone — `anchor={0.5}` says it. `BaseRigProvider`'s live-bounds fallback (a rig
  with no header box) applies the same rule to its live bounds, and now reads an explicit `0` as the
  top-left rather than as "no anchor". **What moves:** the paytable's rig icons (`InfoOverlay` passed
  `anchor={0.5}` AND `centreBox`, so it was off by scale × size/2) — including the coded L5 orb
  (`M` / `low_multiplier_static`) every lines-type game shows, which now sits on its slot's centre
  like the sprite icons (measured: 3 px left before, 0 after); a Symbols-State-Machine rig LAYER
  (`SymbolLayer`, `anchor={0.5}` + a size) now centres its frame on the cell, as `/symbols` previews
  it (`SymbolRigPreview`) — for a stock rig with a centred box that is a 1–2 px correction, for a rig
  whose box sits off its origin the art moves to put the frame centre there. The current-games
  harness measured it on live test6 ("Ways on Waves", the only live game that moved): each symbol's
  shadow rig layer shifts ~28 px down-right and comes out from behind its symbol. No tool composites
  layers on the cell, so that shadow was only ever judged in the game; re-tune its `offset` in
  `/symbols` if the old look was the intended one; a placed cover rig
  (background screen or `coverFit`) no longer ALSO pivots by its node anchor × the canvas box — its
  node anchor is the cover alignment `bgRigOffset` already applies, and the editor's cover branch
  draws the origin at that aligned spot with no pivot. A cover rig spawned by the Scene Editor
  carries anchor 0.5, so before this it was drawn about half a canvas up-left of the editor's
  preview; a symbol rig with NO header box (`skeleton.width/height` 0) in `SymbolRigMain` /
  `StackedPicture` now centres on its live bounds instead of its origin — what `/symbols`'
  `measureRigBounds` fallback already showed. **What does not:** `SymbolRigMain` and `StackedPicture`
  for every rig with a header box (the same pivot, measured 0 px on a board of rig symbols including
  the off-centre `bigwin` box), and every rig mounted with no anchor —
  placed scene rigs, cinematic actors, the coded big-win / transition /
  free-spin / background rigs. The rig storybook stories dropped their `anchor: {x: 0, y: 0}` args,
  which meant "origin" under the old rule. Fixture: `packages/pixi-svelte/fixtures/rigBox.fixture.ts`
  (every frame corner lands on (x, y) at any load and display scale; centred headers stay a no-op;
  explicit 0 is 0). Before/after in the browser: the `cg-lines` stand-in snapshot with rig static
  states, rig layers, and a rig placed the way the Scene Editor drops one (anchor 0.5) on a
  background screen and as a `coverFit` node on a canvas screen, rendered by `main`'s runtime and
  this one: both cover rigs sat up-left on `main` and are centred on the window here.
- 2026-10-16 — **The runtime stops downloading stock assets a project never draws.** The shared
  runtime registers the upstream sample game's 40 assets (`apps/lines/src/game/assets.ts`) for every
  game, and the loader fetched all of them: 14.8 MB of the Borut remake's boot. `game/stockAssets.ts`
  now decides, from the data a boot holds before the loader mounts, which stock keys are reachable,
  and `Game.svelte` takes the rest off the asset table right after `registerBakedComponents()`
  (`game/stockAssetBoot.ts`, one `[stock-assets] skipped …` console line). It is a reachability walk
  that keeps on any doubt: the mounted scenes (doc + the fallback scenes the game picks, now one shared
  implementation in `game/sceneSelection.ts`) and every def they expand with each instance's EFFECTIVE
  params; the coded parts each bind falls back to (`PART_NEEDS`); the coded mounts (background, board
  glow, win frame, anticipation, bone-effect host); the symbol rigs through the renderer's own merge
  and state inheritance over the in-play set; the authored-overlay flags; and every name in the
  symbols/effects/flow/config docs. Always kept: `sound` (its names are only known from the file
  itself), `goldFont`, `pressToContinueText`, `progressBar`. No doc at boot (dev, live-doc) ⇒ all 40,
  so `apps/lines` dev is unchanged; a registered part with no rule, an unreadable def or any throw ⇒
  all 40. Over the 10 published payloads: the remake drops 35 keys (9.27 MB of the 14.85 MB stock wire
  bytes), test6 27 (7.58 MB), borut_pots_sample 31 (7.22 MB), the art-less test games 10–18. Gates:
  `stockAssets.fixture.ts` (mutation cases: each un-authored fallback brings back exactly its key) and
  `scripts/check-stock-asset-coverage.mjs` (every stock name a runtime source writes is listed in
  `STOCK_CONSUMERS` under a rule, the name tables match the asset files, and every bound part
  `Game.svelte` registers has a rule). `fallbackEditorScenes` moved to `game/fallbackLayout.ts`
  (re-exported from `editor-scenes.ts`) so the fixture reads the real one.
- 2026-10-16 — **Rig regions read clockwise packing (`rotate:270`).** Why a build had grown: the
  owner measured the Book of Borut remake's optimized build at 72.3 MB against "below 40 MB" before.
  Measured live (headless Chromium over CDP, Web Worker fetches included — DevTools counts them as
  _transferred_ but not as _resources_, the 72 / 18 MB split): 49.3 MB of texture pages, 14.8 MB of the
  stock sample game's assets, 3.6 MB of music. The art did not grow: desktop launcher v1.0.56 stopped
  🗜 Optimize re-encoding server pages as lossy q80 (it banded the art), which alone accounts for the
  jump (today's pages at q80: 48.4 → 13.4 MB). The waste underneath is rig pages: 36.9 MB of the
  48.4 MB, each a LOSSLESS copy of the lossy sheet page it was made from with the rotated regions turned
  180° (`reorientRotatedRegionsForRig`), downloaded beside that sheet page as a second texture; pixel
  check on R_Board and R_Cinematic2: visible pixels identical outside the turned regions. The turn
  existed because the reference runtime read a quarter turn on a plain region only as counter-clockwise
  while our packers rotate clockwise. `engine-rig` now reads `rotate:270` on a region attachment
  (`attachments.ts`; meshes already did) and swaps the packed size for it (`atlas.ts`). Nothing that
  loads today changes: the repo's only 270 packs (9 in `apps/price`'s `symbolsSpecial`) are drawn by
  meshes, which read neither the region path nor the swapped size. The launcher half (the export ships the sheet
  page with `rotate:270`, ~−33 MB on the remake) is a separate PR that must merge after this release is
  live, so a runtime rollback can never meet a 270 atlas. `clockwiseRegions.fixture.ts` proves both
  representations sample the same texels for every region corner and mesh vertex, trimmed and not
  (worst offset 0.0002 px, float32), and fails without the change; the Rig Viewer bundle is rebuilt;
  the 90 rig checks in `check:all` pass; `tools/rig-parity/parity.mjs` passes (204,354 checks, 0
  failures).
- 2026-10-15 — **Translucent art no longer draws dimmer on phones (compressed tier).** Owner
  report: a pink backdrop glow in `commonoverlayproject` was missing on a Pixel and present on a
  Samsung; `&quality=high` restored it on the Pixel. The Samsung was not "fine", it was loading PNGs:
  its Chrome was in Desktop-site mode (the fixed-size HUD text drew at half the size), which drops
  `Android` from the UA that `preferCompressedTextures()` reads. **Cause:** Pixi's KTX2 loader marks
  every texture `no-premultiply-alpha`, Pixi then uses its `-npm` blends, and those apply a node's
  alpha on top of the batch shader's — a layer at opacity α drew at α² on every phone (and `pma` rig
  pages, already premultiplied, were premultiplied again by the blend). **Fix:** twins are encoded
  premultiplied and named `.pm.ktx2` (`ktx2Alpha.ts`, `ktx2Encode.ts`, `pageStore.ts`, `rig.ts`;
  a `pma: true` page passes through), and `pixi-svelte` `ktx2AlphaMode.ts` marks such a texture (or
  any page its atlas declares `pma`) `premultiplied-alpha`, so it blends exactly as its PNG.
  `KTX2_ENCODER_REVISION` 2 → 3; the per-bundle rig twin cache now checks it too (it never did).
  New `pnpm check:ktx2-premultiplied` (37 checks). **Verified** in headless Chromium on pixi 8.22
  with twins from the real encoder: at opacity 0.5 the straight twin added half what the PNG did
  (`add` centre red 100 vs 150) and the `.pm.ktx2` matched the PNG within 1/255 under `add` and
  `normal`; old `.ktx2` files render unchanged. Real art encodes ~6% smaller premultiplied (8 pages
  of `apps/price`: 8.3 → 7.9 MB). Contract: [design/gpu-compressed-textures](../design/gpu-compressed-textures.md)
  § "Alpha". **Review follow-up:** an already-premultiplied source gets its own twin
  (`<hash>.srcpm.pm.ktx2`, its own cache slot and meta) so byte-identical sheet and `pma` rig pages
  cannot share one; the per-bundle rig cache is keyed on the page's `pma` too. ⏳ **Rollout:** launcher deploy + **runtime release** (both on merge). `pma` rig pages are
  corrected in live games by the release alone (their old twins were already premultiplied).
  Everything else needs a re-encode: **re-bake the active projects right after the deploy** (~9 s
  of blocking wasm per page, so a cold first assemble can outrun the 90 s budget), and players see
  it once the project is **republished**. Never roll the runtime back past this once projects have
  re-encoded (see the runbook §4).
  Not yet seen on a phone.
- 2026-10-14 — **Component nodes that ride a rig slot** (`engine-layout`). **`rigSlot`:** a node
  naming a slot of the first rig among its siblings is not drawn in place; the rig hosts it inside a
  `<RigSlot>` (`LayoutNodeView`, `rigSlotRiders.ts` `splitSlotRiders` / `groupSlotRiders`), driven
  from the slot's bone and colour each frame and shown only while the slot has an attachment, so a
  rig's pop-in and alpha keys carry the node. A timeline strip poses from the setup pose only on a
  rig with no track (`RigPoseScrub.fromSetup`, `withTimelineScrub(…, !anim)`), so a track-plus-strip
  rig layers as the editor preview does. `CinematicDoc.loopFrom`: a looping timeline wraps to that
  time instead of 0. **Determinism:** `DeterminismApi.setTurbo(on)` and `?ie_turbo=1` (only with
  `ie_determinism`); `state().holds` lists the cue / signal names with a pending hold
  (`pendingCueHolds`). Gates: `check:component-timelines`, `check:component-state-machine`.
- 2026-10-14 — **Delivery builds upload to the partner's CDN** (delivery-builds Phase 5).
  `scripts/upload-delivery.mjs <folder> --alias <gameAlias> [--version vN]` sends a
  `build-delivery.mjs` folder through the portal's `api/launcher/delivery-upload` into the
  partner's R2 bucket (their Cloudflare account, served at `https://devr2.2-complex.science`) at
  `{brand}/games/{versionPath}/{gameAlias}/`. We pick `versionPath`: the portal suggests the next
  `v<N>`. A committed version folder is sealed and never written again; every file is `immutable`.
  The commit verifies, prunes, seals, then reports whether `game.js` is served with CORS. Needs the
  `DELIVERY_R2_*` env on the launcher (`docs/INFRA.md`). The desktop 📦 Deliver uploads through
  the same endpoint automatically from launcher v1.0.57 (`invisible-launcher` #17).
- 2026-10-14 — **Two cue-anchored current-games scenarios, `fs-transition` and `big-win-intro`, in
  `screens/lines.json` and `screens/bookOf.json`** (PR #1197). `fs-transition`
  captures 60 frames after the Flow v2 `transition` cue; `bigwin-intro-12` / `bigwin-intro-48` 12
  and 48 frames after `winShow`. Harness pieces (`scripts/current-games/lib/play.mjs`): `until {
cue }` checks every 10 frames for a cue the probe records after the op starts and anchors on the
  frame the cue fired on (`state().cues[].frame`); `step { frames, from: 'cue' }` runs to anchor +
  N and fails if that frame has passed; a game that never fires the cue (the coded flow) takes the
  fallback, 900 frames after the spin starts, and each row's notes say which (`lib/render.mjs` →
  `lib/assemble.mjs`). A scenario's `query` (`flowV2=lines`) reaches only stand-in games
  (`standIn: true` from `fixtures.mjs`) and never overrides the harness's own params. The first CI
  runs searched one frame at a time, which under `draw: 'last'` drew all 900 frames on every
  coded-flow game (106–523 s per unit, the slowest shard 1,429–1,610 s against a 30-minute
  limit);
  batch-10 is 11–17 s per cue-anchored unit and 24–32 s per fallback unit on the stand-ins (from
  58–111 s and 154–166 s), with the same six captures byte for byte. `costs.json` carries seeded
  weights for the new scenarios. `play.fixture.mjs` proves the anchor rules. How it works:
  [playtest/current-games.md](../playtest/current-games.md) § "Screen scripts". Harness only: no
  runtime change, no release.
- 2026-10-14 — **Built-in timelines, `animation` strips on rig node actors, and cue holds**
  (`engine-layout`). **Built-in timelines** (`builtinTimelines.ts`, `BUILTIN_TIMELINES`) are code
  the engine's built-in components play, registered by `registerGameTimelines` before the baked
  cinematics (on a bundle-less boot too; the registry keeps one doc per id, the last registered
  winning, so a project timeline shadows a built-in). **`animation` strips on rig node actors:**
  `sampleNodeActor` samples the active strip as `animTime` in clip-local seconds
  (`CinematicStrip.clipLength` records the clip's length for loop modes; `keyedNodeChannels` /
  `nodeActorChannelsForKind` know `animTime` for `spine` nodes; `<LayoutNodeView>` feeds it to
  `<RigPose>` as a `unit: 'seconds'` scrub through `withTimelineScrub`, after the node's own 12b
  scrubs — the same array when no strip plays). **Cue holds** (`cueHolds.ts`: `holdCue` / `cueHolds`
  / `InstanceCueHolds`): an instance whose `holdsCue` timeline a signal starts registers,
  synchronously in the bus callback and only while the instance is on screen, a hold that settles
  when the player reports the timeline's end or the instance is destroyed; the v2 runtime's awaited
  `broadcast(cue)` appends `cueHolds(cue)` to the promises it already awaits — only when there are
  any, so a cue nobody holds awaits exactly what it did; `sceneAnimationDurationMs` gains
  `instanceHoldMs`, so `showContainer.durationMs` measures a held instance. The determinism probe's
  `state()` gains `cues` (every Flow cue with its frame). Gates: `check:component-timelines` +14
  (strips, `holdsOn`, the registry shadowing), `test-value-bindings.mjs` (the scrub merge). Not
  built: the `/rigger` and `/editor` sequencers have no row for a rig-node strip; `sfx:` cues on
  component timelines are still dropped.
- 2026-10-13 — **A game build whose Svelte install drifted from the engine's fails before compiling** (`packages/config-vite/svelteVersions.js`, run first by `config-vite`'s factory, so every engine app and every game repo build passes through it). Book of Borut Remake's desktop build rendered black: its root `package.json` still pinned svelte 5.35.1 / kit 2.17.3 from scaffold day while the engine builds with 5.57.1 / 2.70.3, so pnpm installed both and the bundle paired the new compiler with the old runtime (`e.exclude.includes is not a function`). Fixed in the game repos (Book-of-Borut-Remake#1, Book-of-Borut#5). The guard compares what the project root resolves (svelte, kit), the engine packages' and the compiler's svelte, and that svelte's `esrap` / `acorn` / `@sveltejs/acorn-typescript` with `apps/lines/package.json` and the engine's `pnpm-lock.yaml`. Any difference throws, naming both versions, the game repo's root `package.json` and the exact pins and overrides; `IE_ALLOW_SVELTE_MISMATCH=1` (in turbo `globalEnv`) downgrades it to a warning. `scripts/new-game.mjs` now reads the parser overrides from the lockfile (its hand-written esrap 2.0.1 / acorn 8.15.0 / acorn-typescript 1.0.5 were stale), and `verify-scaffold-template.mjs` §5 rejects a hand-written one. Fix steps: [games-deploy](../design/games-deploy.md#game-repo-dependency-pins-must-match-the-engine). Gates: `check:svelte-pins` (fake pnpm installs: match, older root svelte, kit, two copies, stale parser, escape hatch; plus the real install). Proved on a copy of the remake at its old pins: the guard fires; with the pins set, the build completes. No runtime change; the release this merge triggers is unaffected (the engine's own pins match).
- 2026-10-09 — **A `.ktx2` page transcodes to ASTC, not BC7, on a phone that offers both** (`pixi-svelte` `ktx2TranscodeTarget.ts`, installed by `InitialiseApplication`, runs inside `loadKTX2.load` before the first `.ktx2` is transcoded, so a game that loads none (every desktop, and the current-games harness) boots exactly as before). Owner-reported on `test6`: flipbook symbols and FX drew as solid black rectangles on the latest iPhones only. Pixi's KTX2 worker takes the first of `bc7 → astc-4x4 → etc2 → bc3 → rgba8` the device reports, and recent Apple GPUs expose BC7 to Safari next to their native ASTC, so the newest iPhones were the only ones transcoding to BC7: older iPhones report no BC7 and get ASTC. A device with WebGL ASTC now has the BC formats removed from Pixi's cached format list (the same array the worker is handed at its first load), so it transcodes to ASTC like every older iPhone. A desktop has no ASTC and keeps BC7 (and loads uncompressed pages anyway). Proved offline against the real pixi 8.22 modules with stubbed devices: BC7+ASTC → `astc-4x4-unorm`, ASTC only → `astc-4x4-unorm`, BC only → `bc7-rgba-unorm`. ⏳ **Not verified on a failing iPhone.** That BC7 is what renders black is inference from which devices fail. If the boxes survive the release, the cause is elsewhere; the next suspect is the backdrop-reading `lighten`/`overlay` blend filter, the only blend path limited to `sprite`/`flipbook`/`effect` nodes. Quick device check before and after: the same game URL with `&quality=high` loads the uncompressed pages; clean there means the compressed path is at fault. Needs a **runtime release** (automatic on merge).
- 2026-10-08 — **A desktop build stamped table-capable is sold its bet table** ([book-feature.md](../design/book-feature.md) Phase 6, §6 step 5). `sellableGrid` (`services/test-server/server.mjs`) used to strip the bet table from every game not served from the shared runtime, because a desktop bundle may predate `betOptions`; a migrated Book-of desktop build would have lost its buy. The manifest entry now carries `tableCapable: true`, stamped by `register-game` only when the registration claims it (`tableCapable: true` in the body; the desktop launcher does not send it yet — see Blocked in [status/game-config](game-config.md)) and by `publish-game-bundle.mjs --table-capable` / `publish-game-via-portal.mjs --table-capable`; a registration or publish without the claim clears it; the test server keys `sellableGrid` on `runtime || tableCapable`, through a swap and a `/refresh`. Unstamped desktop builds are unchanged. Gates: `check:expanding-symbol` §9 (unstamped: no `betOptions`; stamped: `[10, 1000]`), `verify-test-server-project-pin`. Test-server only: no runtime release.
- 2026-10-08 — **The rules page states the expanding symbol** ([book-feature.md](../design/book-feature.md) Phase 5d). `engine-layout` `uiText.ts`: `InfoRuleOptions.expandingSymbol` adds `UI_INFO_EXPANDING_SYMBOL_RULE` (EXPANDING SYMBOL) right after the free-spins rules — after SCATTER, or after the FREE SPINS block when the trigger departs — and never without free spins; absent or `false` leaves the page byte-identical. `apps/lines` `infoManifest.ts` sets it from `resolveExpandingSymbol(getActiveGameConfig())`, so every game without the block (a Book-of KIND included, until it is migrated) renders the rules it did. Its heading and body are appended to `collectUiTextStrings`, so `/localization` harvests them. Gate: `check:info-figures` §3d and §4. Needs a **runtime release** (automatic on merge).
- 2026-10-08 — **The free-spin trigger is lit where its symbol landed** ([book-feature.md](../design/book-feature.md) Phase 4). `freeSpinTrigger.positions` came only from a `SCAT` scatter win (`engineFacade.ts`), so a project's own trigger symbol (`freeSpins.triggerSymbol`) lit nothing. The facade now reads `spinTrigger.trigger.of` and, for a symbol other than `SCAT`, lights its cells on the triggering board (padded one row, as every win's); `SCAT` keeps its scatter-win positions, so every existing game is unchanged. The toasts still say "Scatters" (open item 8 in [status/game-config](game-config.md)). Gate: `check:freespins` §15 (fails on main). Needs a **runtime release** (automatic on merge).
- 2026-10-07 — **The facade's Book-of morph gate reads the authored threshold** (Phase 3c of [book-feature.md](../design/book-feature.md)). `engine-game` `gameConfig.ts` gains `publishExpandMinReelsToFacade()`: from `resolveExpandingSymbol` it publishes `globalThis.__IE_EXPAND_MIN_REELS__` (client symbol → the fewest reels the special covers to expand), unset without `freeSpins.expandingSymbol`; `apps/lines` `+layout.ts` calls it beside `publishWinLevelsToFacade()`, before the game authenticates. The facade's `expandBookColumns` gate (`engineFacade.ts`, `expandMinReels`) reads it by the special's client name, and only while the active mapping is `linesMapping` (a book-vocabulary server, the book mock or the partner, pays by its captured rule whatever the config says); a book server, no bridge, or no entry for that symbol (a partner drawing a symbol the config does not name), keeps today's captured rule (`PIC1` from 2 reels, else 3), so the partner game and every un-republished snapshot play as now. `pickMappingForConfig` now reads any of `PIC5`–`PIC10` as a lines server, so a lines-mock pool without `PIC5`–`PIC7` (a Book-of pool missing `L1`, `L2` and `L5`) is no longer undecidable. Gate: `check:expanding-symbol` §6–§7 (the preset's feature on the lines mock translates to the book mock's engine-event grammar, the reels that morph are the reels the server paid, and with no bridge `L1` still needs 3 reels to morph while bridged it morphs on exactly the 2-reel spins the server pays). Server side: [status/game-config](game-config.md). Needs a **runtime release** (automatic on merge).
- 2026-10-07 — **The in-canvas rules page drops its WILD rule when the game deals no wild.** The default rules (`UI_INFO_RULES`, `engine-layout` `uiText.ts`) always described a Wild, so a project whose Invisible Game Config keeps `W` in the dictionary but on no strip (the lines template) still promised one: since #1094 never dealt or drawn, the rules page was the last place it appeared. `InfoRuleOptions` (#1099's free-spins options) gains `wildInPlay?: boolean`; `false` omits the WILD rule and leaves every other rule as it was, absent or `true` keeps the page byte-identical. `apps/lines` `infoManifest.ts` sets it from `getSymbolsInPlay()` (the server's declared symbols when it is authoritative, else the strips) and each one's `special_properties` `wild` tag, the idiom the free-spins trigger role already used. Gate: `check:info-figures` § 3c (wild in play ⇒ byte-identical, also beside the free-spins options; none ⇒ only the WILD rule goes, also beside a departing trigger). A symbol the server declares that the config's dictionary lacks carries no tag, so it never counts as a wild. Reaches online games through the **runtime release** that runs automatically on merge.
- 2026-10-07 — **A symbol Invisible Game Config marks unused is never drawn by the game.** An audit of every surface that draws or lists a symbol found three that did not read the in-play gate: the Book-of **special book shuffle** cycled every key of the symbol map (coded `W` and `H5` on every trigger) and now cycles `getSymbolsInPlay()`; the **initial board** filled a reel with no strip from the first DICTIONARY symbol (`ways.json`'s unused `W`) and now takes another basegame strip's symbol, else the first in play — never a Hold and Win game's respin-only `BLANK` (`paddingReels.fixture.ts`); the debug **Symbol overlay** listed the coded map and now lists `symbolsUsed`, the rows `/symbols` lists; the **respin board** draws its empty cell with `game-config`'s `holdAndWinBlankSymbol` (the mock's own pick off the baked config: the first blank a strip deals, else `BLANK`), so an unused blank is never drawn and an overlay host's renamed blank still matches the server's. The facade's **book detection** (`pickMappingForConfig`) recognised a book server only by `ACE`/`KING`/`QUEEN` among its declared symbols, so a book project with those three off its strips would have been read as lines and drawn `JACK`/`TEN` blank; any of the five royals now marks a book, and an overlay host whose pool keeps none (only `PIC1`-`PIC4` and `SCAT`) keeps the runtime's own mapping instead of identity, which left those names unmapped (`check:paytable`, and `check:unused-symbols-in-game` reads every case's boot declaration and declared blank through it). Server side (the mocks): [status/game-config](game-config.md). Not covered, by design: a never-saved project plays the compiled lines config, and a real partner server's declared symbols are the gate. Needs a **runtime release** to reach online games.
- 2026-10-06 — **The `current-games` status is posted by a trusted verdict workflow, not by the harness** (OPEN_QUESTIONS #5). `current-games.yml` ran the PR's own tree with `statuses: write`, so a PR could post its own green. It now holds no `statuses` permission and posts nothing; `current-games-verdict.yml` (`workflow_run`, main's copy, base-repo context) posts it, after verifying the run (this repository's workflow file, same-repo open PR still at the run's head), re-deciding "can this change reach a game" with main's `touched.mjs` over fetched commit objects, and reading the attempt's jobs from the API and `report.json` / `prepare.json` as data only. Decision in `scripts/current-games/lib/verdict.mjs`, proved by `verdict.fixture.mjs`; the report job's new `Verdict` step shares it. Push runs no longer post; manual runs post `current-games/self-compare` / `current-games/manual`. Launcher contract unchanged (artifact and job names, description = summary line cut to 139, target = harness run). How it works: [playtest/current-games.md](../playtest/current-games.md) § "Who posts the status". Coordinator review hardening: the verdict answers only for a PR into `main` (and the harness only runs for those), fails a PR that edits the harness (it wrote its own report) or whose diff cannot be read, requires the report's base on `main`, and fails a cancelled run unless a newer one will post. Harness only: no runtime change, no release.
- 2026-10-05 — **The current-games harness renders each affected game "as republished" when a built-in component def changes** (Director card 1G). A published snapshot carries its own copies of the built-in defs it uses, so a change to `packages/engine-layout/src/lib/builtinComponents.ts` reaches a game only at its next publish and the as-published render shows nothing (found in 1F). Every runtime build now writes `builtins.json` beside it (`scripts/current-games/lib/runtimes.mjs`); when `touched.mjs`'s new `republish` verdict says the diff touches the bake's repo inputs (the defs file and its value-import closure) and the two builds' built-ins differ, the plan makes both sides' republished variants of each rendered game's snapshot (`lib/builtins.mjs` + `lib/republish.mjs`: baked defs equal to the built-in of the engine the game was published with — the commit its pointer records, read from a bare worktree; main's when unknown — are replaced by the side's built-in, authored ones kept, the closure re-resolved with engine-layout's own `resolveComponentClosure`) and renders a game a second time only when the variants differ. The report keeps the rows apart (`<key>@republished` in ids and files; `· N row(s) as republished` on the status line). The stand-in fixtures now bake defs like a publish (`fixtures.mjs --builtins`). The proof's measurements are in [playtest/current-games.md](../playtest/current-games.md) § "As republished, on the stand-in fixtures". Harness only: no runtime change, no release. How it works: [playtest/current-games.md](../playtest/current-games.md) § "As republished".
- 2026-10-05 — **The current-games harness skips the build and every render when the runtime is untouched.** `current-games.yml` now diffs the branch against the base it would compare with and classifies it with `scripts/current-games/lib/touched.mjs`: `apps/lines` plus every workspace package it reaches (computed from the package graph, checked against `pnpm --filter 'lines...'` by `touched.fixture.mjs`), the root build files, what the gates read (`scripts/`, `services/test-server/`, the launcher's game-config defaults) and the workflow itself are the inputs; docs never are. No input changed ⇒ the status is `success` from `prepare` alone, with no build, no secrets check and no render, which is what a launcher, atlas-tool or director-worker PR gets (#1046 and #1043 classify that way; #1044's lockfile and #1055's harness edit still render). An undecidable diff renders everything. Harness only: no runtime change, no release.
- 2026-10-04 — **Current-games regression harness** (Director PLAN 1.3–1.6, ADR-0004). It renders every live game's published snapshot with main's runtime and with the branch's, under determinism mode. It plays its game type's screen script (`scripts/current-games/screens/`, 12–14 screens) and compares each screen under `scripts/current-games/tolerance.json`. The CI workflow `current-games.yml` posts the commit status `current-games`; it needs five owner-added secrets, listed in INFRA. On local stand-in fixtures, main vs main was byte-identical on 108 of 108 screens, twice. A 1 px move of the shared free-spin counter frame flagged exactly the 6 screens that draw it, and its revert was green. The mocks gained a test-only `WIN_X` force (the n-th base spin pays ≥ N× the stake; `check:win-x`). Without it, nothing changes. How to run and read it: [playtest/current-games.md](../playtest/current-games.md). **Finding:** the engine draws two different free-spin counters. Lines, ways and bookOf reference layouts use the `freeSpinCounter` ComponentDef; cluster and scatter (`engineSkeleton`) still bind the coded `FreeSpinCounter.svelte`, so a change to one never reaches the other. No runtime release (no engine code changed).
- 2026-10-05 — **Determinism mode closes the real-time races the live games exposed** (Director card 1F, current-games calibration). Flag-on only; without the flag nothing changes.
  - **Scripts and stylesheets.** Nothing waited for an injected `<script src>` or stylesheet `<link>`. The Typekit kit (`preloadFont`, `pixi-svelte`) is both, and WebFontLoader's 3 s give-up timer runs on the virtual clock, so on a CI runner the boot finished on different frames on two runs of the same build (119–121 frames apart). A `MutationObserver` now counts each one in flight from insertion to `load`/`error`.
  - **Baked web fonts.** `registerBakedWebFonts` (`engine-layout`) awaits `face.load()` before `document.fonts.add(face)`, so the download was invisible to the font wait: frames ran on while a project's own web font arrived on real time, and a text drawn meanwhile kept the fallback. `FontFace.prototype.load` now counts as I/O in flight.
  - **Fonts before the app starts.** The boot measures and draws text in real-time continuations, outside any frame, and Pixi caches a text's measurement and font metrics on first use (`CanvasTextMetrics`). The `app.html` kit stylesheet declares five faces that finished in a different order on every run, so a text first measured mid-boot saw a different set of weights. `hooks.client.ts` now exports SvelteKit's `init` as `determinismInit()`: with the flag, every declared face is loaded before the app starts; without it, it returns `undefined`, which SvelteKit's `start()` awaits either way.
  - **Web fonts.** A face loads when something first uses it: a canvas text draw (Pixi rasterizes once, so it kept the fallback or the real face, whichever was ready) or a DOM layout, which runs on real time. The same "ADD YOUR LOGO" text came out bold on one run and regular on the other. Every declared face is now loaded as soon as it is declared, and the frame waits for it.
  - **Every draw to the screen starts from a cleared canvas.** On the live `lines` games the same frame of two renders of one build came out with the HUD texts over the transparent top of the canvas drawn once on one side and twice or more on the other: the edge pixels of one side followed `1 − (1 − a)²` of the other's, while the scene trees, textures, alphas and transforms were identical. The runtime draws through a back buffer (`useBackBuffer`, for the advanced blend modes) onto a transparent canvas (`backgroundAlpha: 0`). Pixi clears the back buffer, then blends it onto the canvas without clearing the canvas (`GlBackBufferSystem._presentBackBuffer` binds it with `clear: false`); the browser clears the canvas only once it has shown it. Every `step()` ends with a draw and a harness steps faster than the browser shows frames, so how many draws landed on one shown frame depended on real time. Reproduced on the `cg-lines` fixture with only that text left visible: two draws in one task brightened its edges exactly as predicted (66 → 115, 163 → 222, 81 → 136 of 255), and one draw after the browser had shown the frame did not. With the flag, a draw to the screen through the back buffer first clears the canvas to transparent, as the browser does (`clearCanvasBeforeDraws`); the same repro then draws byte-identically. **Players:** no realistic path. The ticker draws once per shown frame. Pixi's resize plugin draws a second time in the frame after a `resize` event, but after the ticker, and a resize that changes the canvas's pixel size resets the canvas before that draw; only a `resize` event that leaves the pixel size unchanged would show one frame with these edges drawn twice (not reproduced).
  - **A stall gives up once.** Every load in flight now holds one count that its own end releases at most once, tied to a stall generation. A stall abandons the counts of its generation and every face still loading, so one load that never ends costs one wait (before, a hung font held every later frame for 30 s, and a load that ended after a stall released a count a newer load held). `determinismInit` gives up after the same 30 s real time and counts a stall instead of holding the boot. Elements that never fire `load` are not counted (`nomodule` or non-JavaScript scripts, disabled or `href`-less stylesheets); a stylesheet removed before it loads is released; elements inside an inserted subtree are seen. `FontFace.load()` returns the face's own promise again (`face.load() === face.loaded`).
  - **Flag-off parity.** Everything new sits after `installDeterminism()`'s early return, and `determinismInit` returns `undefined` without the flag, which SvelteKit's `start()` awaits whether or not a hook is exported. Booted without the flag, the new build and the build before it leave every patched global native (only SvelteKit's own `fetch` wrapper, in both); with the flag, the new build also wraps `FontFace.prototype.load` and observes the document.
  - **A runtime release** on merge.
- 2026-10-04 — **Test-only determinism mode `?ie_determinism=<seed>`** for the current-games harness (Director PLAN 1.2, ADR-0004). Without the flag the runtime is unchanged. With it, the clock, timers, CSS animations and `Math.random` are virtual and seeded, frames wait for in-flight I/O, and `window.__IE_DETERMINISM__` lets a harness step frames and wait for a screen to be idle. Two runs of base spin, line win, big win and Hold and Win gave byte-identical captures. Detail under "Determinism mode" in Current state. **A runtime release** on merge.
- 2026-10-02 — **A win level the game's ladder lacks presents on its nearest tier instead of freezing the round** (`engine-game` `gameConfig.ts` `ladderLevel`). The follow-up to the resume fix below: that fix stopped the facade stamping off-ladder levels on a resumed round, but any other source still froze the game. A server stamping the coded ten against a shorter authored list, or a ladder changed after a book was translated, would do it.
  - **Why it froze.** `FreeSpinOutroDriver` and `WinGate` mount their count-up only `{#if winLevelData}`. A level with no tier mounted nothing, so the count text stayed at 0, the count-up-complete signal never fired, and the authored tap never armed. The round held on the outro's or big win's player-gated hold, with the button inert under the celebration lock.
  - **Now.** One resolver places a book event's `winLevel` on the active ladder (authored tiers, else the coded `winLevelMap`). A level on the ladder is itself. One off it takes the highest tier at or below it, or the first tier when it is below them all, so a win above the top tier celebrates on the top one. It warns once per level (`[game-config] win level N is not on this game's K-tier ladder…`). `activeWinLevelData`, `activeWinLevelIsBig` (the celebration re-arm and the between-spins hold) and `activeWinLevelChain` (escalation) all go through it. The big-win gate therefore agrees with the tier shown: before, `activeWinLevelIsBig` fell back to the coded table for a level the authored ladder lacked, while the data lookup returned nothing. A non-number stays unresolved.
  - **Known limit.** A level off the ladder is placed by its NUMBER, not by its win, and two ladders of different lengths do not line up. On a five-tier ladder a coded level 6 (a 10× win) presents on the top tier. On a three-tier small/medium/big ladder a coded medium level (4–5) presents as big, so the big-win gate (re-arm, between-spins hold, run-up, dim) treats it as big. That beats a freeze and is logged, and no ladder mismatch is expected now that the facade gets the ladder first. The exact placement would re-resolve an off-ladder level from the event's amount (`activeWinLevel(amount / BOOK_AMOUNT_MULTIPLIER)`), which needs the amount at every lookup.
  - **Unchanged.** A level on the ladder presents exactly as before; with no authored ladder, levels 1–10 return the coded rows themselves. Also: the `bigWin` component signal reads `winLevelData?.type`, because a cascade's `winUpdate` carries no tier and a placed `bigWin` cue threw on it.
  - **Repro.** Real clock, local `apps/lines` (`flowV2=lines`) on the book mock, a fresh forced feature with three big wins (seed `fresh-0`, 133.5×), `holdAfterBigWin` on, and the facade kept on the coded ladder (a repro-only switch).
    - On `main` with a nine-tier ladder (no level 10), every big win played, then the outro froze: count-up 0, no tier, the outro screen up.
    - On `main` with a five-tier ladder, it froze at the first big win (a 30× `setWin` with no tier).
    - On the branch, both ladders played every big win (held until SPIN), counted the outro to 133.50 on the top tier (`epic` / `mega`) and returned to idle on the server's wallet.
  - **Gates.** `engine-game` `winLadder.fixture.ts` (in `check:engine-game`) runs on the Hold and Win Pots preset's own nine-tier ladder and on the coded ladder. It checks on-ladder levels present their own tier and say nothing; 10 presents as `epic` and is big, said once; 0 presents as the first tier; and every whole level from −2 to 15 has a tier. The big-win gate matches the tier shown, escalation is unchanged, the coded rows are returned as-is, and NaN stays unresolved. Seven of its claims go red against `main`'s `gameConfig.ts`. `check:resume` § 6's old-order twin now checks that the outro was stamped off the ladder and presents on the top tier.
  - **A runtime release** on merge.
- 2026-10-02 — **Hold and Win add-respins + upgrade beats** (Phase 11a, #995): `presentRespinsAdded` (a `toCounter` flight into the new `respinCounter` anchor, the counter steps on arrival) and `presentCoinUpgrade` (an `upgradeBeam` per target, then labels count / a jackpot label steps a tier); new symbol states `respinsAdd` / `coinUpgrade`, flight kinds `toCounter` / `upgradeBeam`, an optional `label` on `flyTo`. Inert unless a `respinsAdded` / `coinUpgrade` arrives. Detail: [status/hold-and-win](hold-and-win.md). A runtime release.
- 2026-10-02 — **A resumed round is stamped on the project's own win tiers, so a resumed free-spin feature no longer freezes on "You won: $0.00"** (`apps/lines` `+layout.ts`). Reported on the live `bookofborutremake`: a round left open mid-feature (free spins retriggered to 20, $164) resumed after a reload, played every spin, credited the balance, then sat on the outro for good. Since #989 that reload is the normal recovery from a refusal mid-feature, so this was the recovery path failing.
  - **Cause.** The RGS facade stamps each `setWin` / `freeSpinEnd` `winLevel` from the ladder the game publishes to it (`__IE_WIN_LEVELS__`). `Game.svelte` published it, but `Game.svelte` mounts after `<Authenticate>`, and a resumed round is translated inside `requestAuthenticate`. So a resumed book's levels came from the facade's coded 1–10 ladder, and the engine looked them up on the authored one. When the authored ladder has no such level (164× is coded level 10, `max`; the Hold and Win presets author nine tiers), `activeWinLevelData` is undefined. The outro driver then never mounts its count-up: the text stays at 0, `freeSpinOutroCountUpComplete` never fires, the tap never arms, and the celebration lock keeps the button inert. A level the authored ladder does have was presented on the wrong tier (a 20× spin read `superwin` on a ladder whose big tier starts at 12×).
  - **Ruled out.** Not the snapshot: a free-spin resume replays the whole book from event 0, so there is no `createBonusSnapshot` and no silent mode rebuild. Not `winCycle.holdAfterBigWin`: off in the repro, and the round was parked in the outro's `freeSpinOutroCountUp`, not in a between-spins hold.
  - **Fix.** `+layout.ts` `load` publishes the ladder right after the runtime bundle (dropping the config memo first), before the page and `<Authenticate>` mount. `Game.svelte` no longer publishes. A fresh round is unchanged: nothing is translated before `Game.svelte` mounts. Coded, flow v1 and flow v2 present the same book, so all three get it. A game repo compiles these routes (`config-svelte` `kit.files`), so a standalone build gets it too.
  - **Repro** (real clock, headless shell, local `apps/lines` with `flowV2=lines` on the book mock in the partner's no-auto-collect mode, the compiled config given a nine-tier authored ladder). A bought feature (seed `retrig-15`) was left open right after its retrigger: 20 spins, $163.50. On `main`, every spin and big win played, then the outro sat with count-up 0 and no tier, the actor stuck in `resumeBet`, while the server had already paid. On the branch, the outro counts to 163.50 on `epic` and returns to idle at $5,063.50, the server's wallet. Without an authored ladder, both behave the same.
  - **Hold and Win** (`hw-3pots-sample` is the Pots preset: nine tiers, big from 15×). Checked through the facade with the preset's own ladder and the Hold and Win mock. In the old order, a resumed GRAND (2036.5×) stamped its `setWin` level 10 (no tier: the same freeze), and a 78.5× feature read `epic` instead of `mega`. In the new order they read `epic` and `mega`, the feature ends in the presented part, and the round closes on the server's wallet. Not driven live: this session's container cannot reach the hosted test server.
  - **Gate.** `check:resume` § 6 searches for a seed whose bought feature retriggers, wins big on the way (15× or more) and pays 20× or more, and leaves it open right after the retrigger. Booted with the ladder published first (the engine's own `publishWinLevelsToFacade` and `activeWinLevelData`, on a five-tier ladder), the round plays every spin. Its outro counts to exactly what the server paid, on the authored tier, which the engine can present, and so can every big win. `requestEndRound` ends on the server's wallet, and the next spin is a fresh round. The same round booted the old way has an outro stamped off the authored ladder, which shows the case still tells the two orders apart (since the ladder entry above, that outro presents on the top tier instead of freezing). A source check that `+layout.ts` publishes after the runtime bundle goes red when that publish is removed.
  - **Fresh boot unchanged** (the remake's own path, run locally with the nine-tier ladder and `holdAfterBigWin` on, `main` against the branch, same seed): a plain feature (`fresh-1`) and one with three big wins, each held until SPIN (`fresh-0`), give the same flow trace, outro and balance. The one difference is where the harness's tap landed.
  - **Closed** by the "win level the game's ladder lacks" entry above: a level the active ladder lacks no longer deadlocks `FreeSpinOutroDriver` / `WinGate`.
  - **A runtime release** on merge.
- 2026-10-02 — **A refusal mid-feature asks the player to reload instead of parking them inside it** (`rgs-translator-eagaming`). Seen in a Borut parity run on the live `bookofborutremake`: the test server lost the open round (fixed on its side, see the test-server entry the same day), and the client sat at free spin 7/20. `playOutRound` stopped at the refusal, but `requestBet` still presented the truncated book: `enterBonus` and seven spins with no `gameEnd`, so the flow waited forever. Now a refusal inside a feature gives the session up the way running out of resends does. The fetcher's new `abandon` marks the lane failed, publishes `failed` to the connection overlay ("Your game is safe. Reload to continue."), and throws `Play4FunConnectionError` with reason `refused`. Nothing more is sent from the tab, and the reload's boot resumes the round from the server's truth (or shows its balance if the server no longer holds it). A refusal outside a feature (an insufficient-balance bet), a refused closing `collect` after a feature that played to its `gameEnd` (presented, then collected by `requestEndRound`), and a resume's refusal (boot without the round) are unchanged. Guarded by `check:connection` § 10 (a third free spin refused ⇒ `refused`, overlay `failed`, no collect sent; a reload resumes, closes the round, and ends on the server's wallet). § 10b: a feature whose closing `collect` alone is refused is presented and then collected. Without the fix, the bet resolves and the collect is still sent. **A runtime release** on merge.
- 2026-10-02 — **A free-spin feature no longer dies when the test server rebuilds its mock.** Found in a Borut parity run on the live `bookofborutremake`: free spins at seq 2–8 were dealt (a retrigger at seq 5 was handled correctly), then seq 9 came back `play without bet` (code 110), two minutes later the `collect` came back `unexpected action: collect`, and the client sat at free spin 7/20. The retrigger was NOT the cause. It was the server dropping the round: every publish of ANY game and every runtime release `POST /refresh`es the test server, which rebuilds every mock (`hydrate` → `carryPins`, and `swapMock` on a contract change), and both started each session with `round: null`. So a refresh landing mid-feature took every open round with it, on every protocol (lines, ways, cluster, scatter, book, Hold and Win).
  - **Mock (`services/test-server`).** New `openRounds.mjs`: a rebuilt mock HOLDS a session whose round is still open for the instance that dealt it (`holdOpenRounds`, called from `swapMock` and `carryPins`; holds chain across repeated rebuilds). Every request for that sid (plays, resends, the boot `config` that resumes it) is answered by the old instance until the round closes. A request under the round's own `gid` still goes there after it closes, since that is a resend of the closing request (a lost `collect` answer) and only the old instance can replay it. The first request that is not, or the next rebuild, moves the session over (`mockForSession`, `holdOpenRounds`), keeping the balance the round left. A round left open for 6 h (`OPEN_ROUND_HOLD_TTL_MS`, a tab closed mid-feature) is dropped at the next rebuild, so abandoned rounds do not pin old instances in memory. The round is not copied into the new instance, because its grid or paytable may have changed. Guarded by `services/test-server/openRounds.fixture.mjs` (found by `check:all`). It boots the real server from a local manifest, buys a book feature that retriggers (a seed searched for each run), lands two `/refresh`es mid-feature (before and after the retrigger), and asserts that all 30 spins are dealt, the round collects exactly what it dealt, a resent `collect` is replayed rather than refused, and, with a third `/refresh` between the collect and the next round, the next round is dealt on the balance the feature left. Each of the three hold rules goes red when removed. Without the hold it fails exactly as live did: seq 4 is refused with `play without bet` and the `collect` with `unexpected action: collect`.
- 2026-10-02 — **A game mode the Game Config does not declare now plays on `basegame`** instead of setting `stateGame.gameType` to its id (`engine-game` `createModeGameTypeResolver`, warned once per mode). Declared modes, free spins and Hold and Win are unchanged. A runtime release on merge.
- 2026-10-02 — **Shared accessor `stateGameDerived.reelSpinProfile(which)`** (`engine-game` `gameState.svelte.ts`) — the editor's authored reel spin feel, now read through one function by the base reels (same merge as before: authored fields over `SPIN_OPTIONS_*`, nothing authored ⇒ the constants) and by the Hold and Win respin cells. Plus Hold and Win only: the banked-jackpot beat waits for the bar to land, and the multiplier beat flies a `boostBeam`. Detail: [status/hold-and-win](hold-and-win.md). A runtime release.
- 2026-10-02 — **Holding the spin button plays like holding Space** (coded `ButtonBet` and the authored HUD's `spin` button, mouse/touch/pen). Before, the button only took a click, so a held button bet once. Hold-to-spin is now ONE shared controller, `utils-shared/spinHold.ts`. Space and every spin-button surface are each a holder. While any of them holds, `stateBet.isSpaceHold` is on (the name is kept, and every reader still works) and turbo is forced on. The player's own turbo comes back when the last holder lets go. `HOLD_TO_SPIN_MS` (400) is the one threshold. `EnableSpaceHold` now uses the controller and keeps `continueFromIdle`; `OnHotkey` gained a `holdMs` prop. The press side is a generic `createPressHold` in `pixi-svelte` (`pressHold.ts`), used by the coded `Button` (new optional `hold` prop, which `ButtonBetProvider` supplies), `ButtonFrame`, and `ComponentInstance`'s art hit surface. On the authored path it reaches them through a new optional `ActionSource.hold`, which `Game.svelte`'s `spin` feed sets to `spinButtonHold`.
  - **Behaviour:**
    - A press shorter than 400 ms is the old click on release: a spin, or a slam mid-round.
    - At 400 ms the hold starts, and the button fires its OWN press then. That is the same flow-routed `firePress` / `ButtonBetProvider.onpress` a click runs, so a hold from idle bets and a hold during a round slams it first. Rounds then chain exactly as under Space, and the release makes no second click.
    - The release is read off the window. Releasing anywhere, `pointercancel`, the pointer leaving the page, a window blur or a hidden tab all end the hold, as does a surface going inert or unmounting before the threshold. A greyed (`eventMode: 'none'`) button cannot strand a hold.
    - Only a press that started on the button clicks. A second finger is ignored, and only the primary mouse button arms a hold.
    - The gates come from the shared state: `features.spaceHold` (and so a `disabledAutoplay` jurisdiction), the celebration lock, a spin-hold release, a declined round confirm and press-to-continue. One difference from Space: the hold starts even when an authored flow owns the `spin` press.
  - **Long-press on mobile:** the canvas gets `-webkit-touch-callout: none` and `user-select: none` (`InitialiseApplication`), and a press in progress blocks `contextmenu` and `selectstart`.
  - **Verified** with a real-clock headless harness (CDP pipe, 60 fps) on the local book mock, counting bets in the mock log:
    - `bookofborutremake` (authored HUD), desktop: a short click = 1 bet; a click then a short click = 1 bet plus a slam (`roundSkip` tripped). An 8 s hold from idle chained 3 bets with `isSpaceHold` and turbo on from about 410 ms, and turbo was restored on release both from off and from on. Holding Space still chains (3 bets in 8 s), and a Space tap = 1 bet.
    - Coded HUD (`apps/lines`), desktop: an 8 s hold = 8 bets (13 with turbo on before). A hold during a running spin slammed, then chained (2 bets). A held right button bet nothing. Space hold = 8 bets.
    - 375×812 touch, both HUDs:
      - A short tap = 1 bet, and a tap mid-round slams.
      - An 8 s long-press chained rounds (remake 2–3, coded 12) and ended at release.
      - A long-press during a spin slammed at about 410 ms (`roundSkip` tripped), then chained.
      - A second-finger tap while the first finger held neither slammed nor bet.
    - Not covered: a real iOS/Android device and an operator iframe.
  - **A runtime release** on merge: every online game's spin button gains hold-to-spin unless `spaceHold` is off.
  - **Now opt-in per project (follow-up, same day).** The button hold is gated on the Symbols switch `winCycle.spinButtonHold`, which is OFF by default, so the release of the follow-up turned it back off everywhere until a project turns it on. Space-hold is unchanged. Game → `setSpinButtonHoldSource(() => bakedWinCycleConfig().spinButtonHold)`; detail in [status/symbols](symbols.md).
- 2026-10-01 — **Hold and Win random metre beat + the seven undrawn Win Text lines** (counter award / reset / last, feature total / meterFull / intro / outro). Hold-and-Win-only paths plus a new flow effect (`fireRandomMetre`) and cue (`randomMetreFire`) in the generated vocabulary. Detail: [status/hold-and-win](hold-and-win.md). A runtime release on merge.
- 2026-10-01 — **Hold and Win respin board polish** (counter appears with the board, no per-respin hitch, authored respin strips, feature ends on its final board after the tally lands). Hold-and-Win-only code paths (`RespinCell`, `stateRespinBoard`, `holdAndWinPresentation`, `engine-game` `respinBoard.ts`); the one shared surface is a `boardSettle` broadcast at the Hold and Win feature end. Borut parity on a real clock. Detail: [status/hold-and-win](hold-and-win.md). A runtime release on merge.
- 2026-10-01 — **A resumed round no longer plays behind the loading screen.** `ResumeBet` (`engine-game`) broadcast `resumeBet` on mount, and in a flow-driven game it mounts under the flow's loading / tap-to-start screen, so a round left open (requests failed mid-feature) replayed its feature — intro, spins, big win — before the player tapped in; the tap that dismissed the splash could even complete the feature intro behind it. `ResumeBet` now takes `ready` (default `true`) and broadcasts once it is; `Game.svelte` passes `isPlayerIn`: the boot has settled (doc loaded, v1/v2 flow built, `load` dispatched) and, under a flow, the base game is in the active set with no loading screen stacked ABOVE the base game (v1 active-set order, v2 container `z`), so a loading screen a flow leaves mounted beneath the board can't hold a resume forever. No flow ⇒ resumes once the boot settles, as before. The bet mode is applied just before the broadcast, and while a round is still to resume `EnableGameActor` drops `bet`/`autoBet` (the actor now sits idle through the loading screen, and a Space on a self-advancing loading screen would otherwise open a new round over the open one and the late `RESUME_BET` would be dropped; `resumeGame` clears `betToResume` as it starts). **Verified** with a real-clock harness on the local mocks (CDP `Fetch` fails the mock's `play` requests mid-feature so the round stays open, then a reload; the player is held 20 s on the loading screen before tapping): `bookofborutremake` free spins and `hw-3pots-sample` Hold and Win — ungated: actor in `resumeBet` and (remake) `freeSpinIntro` shown before any tap; gated: actor idle and no book event until the tap, then the resumed feature plays to idle and the balance equals a fresh boot's (remake 5022.5, HW 162). A clean boot afterwards resumes nothing and a normal round plays. **A runtime release.**
- 2026-10-01 — **Hold and Win now writes `gameType: 'respin'`** for its feature (the `HOLD_AND_WIN_KEEPS_GAME_TYPE` flag removed, `engine-game` `modeEvents.ts`); `Background.svelte` reads it since #951. Free-spin and base-game paths unchanged; detail in [status/hold-and-win](hold-and-win.md). A runtime release on merge.
- 2026-10-01 — **Hold and Win runtime complete (Phase 4, #928–#945).** The shared runtime presents the whole Hold and Win feature for the Pots, Classic and Collector presets with coded defaults; detail and follow-ups in [status/hold-and-win](hold-and-win.md). Shared-code touch points every game now carries: the play-seam Hold and Win recording, a `Board.svelte` visibility wrapper, `ParticleEmitter` `ownerPos` (+ its ticker leak fixed), `<Anchor>` names, the flight layer at zIndex 8500, and the unskippable predicate's Lucky Spin / celebration arms — each verified inert for non-Hold-and-Win games by a real-clock Borut parity run.
- 2026-10-01 — **Hold and Win Grand + Hotfire (Phase 4 step 10; branch `engine/hold-win-4f-grand-hotfire`, no PR yet).** One change to the SHARED slam policy, a no-op without Hold and Win events: `holdAndWinWheel` joins `startsCelebration` (re-armed like the free-spin intro) but NOT the unskippable set — a press while the wheel turns lands it at once on the same rotation, and its result holds on a bare 700 ms minimum timer (THE HANG RULE holds). New mounts, zero-cost without Hold and Win: the coded wheel in the flights band (nothing mounted until a wheel is up; zIndex 1, the banner moved to 2) and the letters row inside `RespinBoard`'s container (only while the board is up on a `columnLetters` config). New flight kind `toCollector`; new value sources `collectorLevel`, `lettersLit`, visibility `letter.<reel>.lit`; `engine-game` `holdAndWinWheel.ts` (pure, fixture) + `cellWorth`. Detail: [status/hold-and-win](hold-and-win.md). A runtime release on merge.
- 2026-10-01 — **Hold and Win pots, Lucky Spin, full-board jackpot and feature-end count-up (Phase 4 steps 6–8).** Three changes to the SHARED slam policy (`apps/lines` `unskippablePresentation.ts`), each a no-op for a game that never receives a Hold and Win event: `luckySpin` joins `UNSKIPPABLE_BOOK_EVENTS` and re-arms the slam before it (the free-spin intro's reason: a press made while the round was requested must not trip the token the intro plays under); the ONE `reveal` a Lucky Spin intro armed (`luckySpin.ts`, a one-shot taken by every `presentReveal`) runs unskippable and anticipates on every reel after the first, regardless of the reach-based `anticipationMode` (the reels hold; the anticipation overlays still need the mode); `holdAndWinEnd` and a BANKED `jackpotWin` are celebrations (`startsCelebration`) that ALSO run inside the unskippable window, because their coded default has no screen for the screen-driven celebration lock to see — that window's lock keeps the button inert, and none of their waits is a player press (THE HANG RULE). The facade publishes the boot meter levels (`__IE_HOLD_AND_WIN_METERS__`, only for a `holdAndWin` wire-1 server that declares meters) and `Game.svelte` seeds them once (`seedHoldAndWinMeters`, a no-op without the global). New mounts, all zero-cost without Hold and Win: the coded pots inside `RespinBoard`'s existing container (nothing mounted without config meters; a zIndex seat over the board), the banner in the flights band (nothing mounted until a banner is up; zIndex seat over the flight layer); new value sources `meter.<id>.level` / `meter.<id>.max` (only for declared meters) and `activeModifiers`. Verified: svelte-check at baseline (apps/lines 166, engine-game 38, completed), eslint, `gen:flow-vocab:check`, `check:engine-game` 8/8, `check:holdandwin`, `check-all` 322/322; a free-spin bonus story plays with no pots, banner or lock. Detail: [status/hold-and-win](hold-and-win.md). A runtime release on merge.
- 2026-10-01 — **Flights + a moving-owner hook in `pixi-svelte` `ParticleEmitter` (Hold and Win step 9).** `ParticleEmitter` takes an optional `ownerPos?: () => {x, y}` getter: read every tick and handed to `emitter.updateOwnerPos` BEFORE `update`, and again (untracked, with `resetPositionTracking()` on the first read) right after every `init` — `init` resets the owner to the origin, so without it the first wave would spawn at 0,0. With the parent held still, new particles spawn along the path and old ones stay where they were born: a trail. `ownerPos` is in `propsSyncEffect`'s ignore list (the emitter's own `ownerPos` is a library-owned Point that the getter must not overwrite). **Byte-identical for every existing caller:** no prop ⇒ `syncOwner` returns before touching the emitter, the `init` effect's tracked reads are unchanged (`emit`, the bound config), and the per-tick order is the same `update(emitterDeltaSeconds(...))`. The one behaviour change is a fix: the ticker callback is now removed on destroy (before, every unmounted emitter kept a callback calling `update` on a destroyed emitter for the life of the app). `EffectPlayer` → `EffectLayer` forward `ownerPos` to FREE layers only (a bone layer rides its bone). Also new: `pixi-svelte` named anchors (`<Anchor name>`, `resolveAnchor`, `resolveAnchorPoint` — draw nothing, add no child) registered by `LayoutNodeView` (bind / container / componentInstance nodes, by id), the coded HUD's component instances and the win readouts (`hud-win`); `engine-layout` `LAYER_BAND_FLIGHTS` (8500); `engine-game` `flightPath.ts` (pure route planning, fixture) + `flightGlow.ts` + `FlightView.svelte`; `apps/lines` `FlightLayer` (one unconditional container at that band — idle it holds two transform-only containers and draws nothing), `flyTo`, the `flyTo` flow effect and the Hold and Win feature-end volley. A slam compresses a flight (4× clock) and never skips its arrival or `flightArrive` cue. Detail: [status/hold-and-win](hold-and-win.md). A runtime release on merge.
- 2026-10-01 — **Hold and Win specials and mystery beats (Phase 4d).** Payer / multiplier / collector / mystery / cleared cells / jackpot wins each present on the respin board, one function per beat shared by the coded handler and a new flow effect (seven effects, nine cues). Changed coin values COUNT UP through a per-cell display override on the held layer (`stateRespinBoard.heldDisplay`, a `Tween` per cell), never by writing the recorded picture; `Symbol.svelte` gains an optional `labelOverride` prop that only the held layer passes. A collect's per-coin moment is one function (`presentCollectStep`) that `flyTo` will replace. Other games: unchanged (the new prop is undefined everywhere else). Detail: [status/hold-and-win](hold-and-win.md). A runtime release on merge.
- 2026-10-01 — **Hold and Win respin board (Phase 4c).** A per-cell `RespinBoard` (one-cell `createReelForSpinning` reels from `engine-game` `createRespinBoard`, a held layer through `Symbol.svelte`, a coded respin counter) replaces the reel board for the length of a Hold and Win feature; each beat is one function shared by its coded handler and its flow effect (six effects); `respinReveal` re-arms the slam per respin; a base `reveal` always takes the respin board down. Other games: one empty container and one subscription, nothing built. Detail: [status/hold-and-win](hold-and-win.md). A runtime release on merge.

- 2026-10-01 — **Game modes: a mode stack + queue in the shared runtime** (Hold and Win Phase 4M;
  design [hold-and-win §4.5](../design/hold-and-win.md)). `engine-game` `modeStack.ts` (pure rules,
  `modeStack.fixture.ts`), `modeEvents.ts` (which events move it: `modeEnter`/`modeExit`, aliases
  `freeSpinTrigger`/`freeSpinEnd` and `holdAndWinTrigger`/`holdAndWinEnd`), `modeController.svelte.ts`
  (reactive holder), driven from `createPlayBook`'s new optional `modes` dep around every event on
  every dispatch path, reset at `playBet`, rebuilt silently from a resume snapshot.
  `apps/lines` `stateModes.svelte.ts` is the game's instance: game type per mode from Game Config,
  a mode's `music` on enter/resume, the flow's Mode triggers as presenter. `GameType` widened to any
  mode game type (the compiled `basegame`/`freegame` stay spelled out). `Game.svelte` mounts a
  `role: 'mode'` screen only while its mode is on the stack (coded path) and swaps in a mode's own HUD.
  **Parity:** the free-spin aliases keep their own game-type write; a book with no mode events moves
  nothing. Verified with a real-clock `bookofborutremake` free-spin round on the book mock, `main` vs
  branch (same holds, same flow actions in the same order, no exceptions). **A runtime release.**
- 2026-10-01 — **Hold and Win event contract in the shared runtime (Phase 4a).** Twenty Hold and Win book events are typed arms of `apps/lines`' union, their payloads in `engine-game` `holdAndWin.ts`; `RawSymbol` gains `value`/`jackpot`/`factor`; each has a state-only default handler (`stateHoldAndWin`, a pure reducer) and the resume snapshot keeps `holdAndWinState` + `meterLevels` + `holdAndWinEnd`. Inert for every existing game — none receives these events. Detail: [status/hold-and-win](hold-and-win.md). A runtime release on merge.
- 2026-09-30 — **Readable stack traces for the game, without publishing its source.** `packages/config-vite` writes a hidden map when `IE_SOURCEMAPS=hidden` (only the runtime release sets it); the release uploads it to Sentry re-based onto `index.html` under a debug ID, then strips every map before R2. The served page gains one inline debug-ID `<script>`; the bundle itself is unchanged. Detail + owner steps: [status/infra](infra.md), docs/INFRA.md "Readable stack traces — source maps".
- 2026-09-30 — **`check-balance-flow` no longer goes red one `check:all` run in ten, and now pins the free-spin balance path; the facade was right every time.** The check took a round's win from its FIRST `setTotalWin`, but a free-spin round sends one per spin as a running total, starting with the trigger spin's own pay — so on a feature round it expected the trigger's 2× while `requestEndRound` rightly credited the whole feature (that day's red: 2× expected, 23× credited).
  - **It reads the LAST `setTotalWin`:** where the engine's win meter ends the round, built from the round's last `gameEnd`, the one `settleRound` settles the balance on. Same assertion — the wallet moves by exactly that win — in integer arithmetic.
  - **The interim is anchored** to the starting wallet less exactly the stakes. Against an auto-collecting server the facade derives the interim as final − win, so the delta alone passed a final read before the credit; a mutation doing that now fails.
  - **A free-spin round on every run:** after the first paying round of the mock at `PORT`, the check starts its own seeded mock with `forceTrigger` and runs the same assertions on a feature round (82× under its seed). Spinning the plain mock until one triggers would drain the $100 demo wallet first on ~4% of seeds.
  - **`check:all` seeds each private mock RGS with the check's id** (`startMockRgs` → `SEED`), so a mock-backed check deals the same rounds every run; unseeded, the mock dealt from the clock and the red did not reproduce alone.
  - **Measured over 300 seeds:** the old read failed 30, every one a free-spin round; the new check failed none — 38 natural and 300 forced free-spin rounds, 262 base spins.
- 2026-09-30 — **Every operator host setting is honoured, and none changes a game that declares nothing.** Owner decision: any game may ship under ANY jurisdiction, so the game holds no per-market logic — each behaviour follows only what the operator's `window.params.GameSettings.config` declares, and an absent field gives the neutral default (off / not shown). Full field table, rules and what is owed to the partner: [protocol reference § Host settings](../reference/play4fun-protocol.md#host-settings--gamesettingsconfig-2026-09-30). Engine changes ⇒ a runtime release on merge. Second half: the test server plays the operator since the entry below (#885).
  - **One reader:** `delivery-profile/src/operator.ts` types every field (`operator.fixture.ts`: present ⇒ read, absent/garbage ⇒ neutral, per field); `stateOperator` (state-shared) is adopted in `Authenticate` before the RGS answers.
  - **Regulator-critical:** RTP blocks for the buy and ante modes (`showBuyBonusPayback` / `showHighChancePayback`, never while buying is forbidden), `minSpinDuration` on every spin incl. free spins, turbo and slam (`spinClock` + `presentReveal`; the reels keep rolling), `confirmGameRoundStart` before every paid round (`requestRoundStart` in `newGame` + an in-canvas `RoundStartConfirm`), `autoplayDisabled` + the operator's `autoplaySpins` / `lossLimits` / `singleWinLimits` ladders, `minNormalBet` / `maxNormalBet` clamps (credits — units owed; a clamp that would empty the ladder is refused), clock / session time / HOME / HISTORY (an `OperatorChrome` strip every game gets, which yields item by item to an authored HUD bound to the new `clock` / `sessionTime` sources, `*Show` gates and `home` / `history` actions), `currencySymbol` / `currencyFormat` (`utils-shared/money.ts`), `locale`.
  - **The rest:** `showBetRanges` / `showCreditValue` info blocks, `denom` (the credit→money scale, `rgs-translator-eagaming/src/amounts.ts`, kept out of the launcher-imported `gameMappings`), and the server config's `maxWinMp` / `symbolsPay.scatter` / `maxWays` cross-checked and warned like the paytable (`game-config/serverDeclaration.ts`). Not read, with reasons in the reference: `errorPanel`, `historyClient`, `isLockChangeCurrency` (nothing to lock), branding/jackpot/injection fields.
  - **Verified:** new fixtures — `operator`, `hostSettings` (test server), `denom`, `autoplayLadders`, `spinClock`, `newGameGate` (the real xstate machines), `operatorChrome`, `money` (324 assertions, neutral output byte-identical to the old formatter), `localeResolution`, `serverDeclaration`, plus claims added to `authenticate`, `betOptions`, `verify-info-figures`, `verify-test-server-project-pin`; `check:all` 298/298 at the time; svelte-check `apps/lines` 186 and `launcher-api` 59 errors — both the pre-branch baseline. In the real game (book mock, Play4Fun transport, real clock): no field ⇒ 7 slammed spins, 1.26–1.9 s apart, no DOM added, 0 errors; `minSpinDuration: 3000` ⇒ never under 3.6 s; confirm ⇒ 145 Space presses and no bet until CONFIRM, then one question per round (4/4); the strip, `4.998,50 €` under `de_DE` + `#,#.00 {0}`, the operator autoplay ladders and the four info blocks all on screen. Baseline of the LIVE remake before release: 9 slammed bets, median 1.5 s apart, 7 DOM elements, 0 errors.
  - **Reviewed** (code-reviewer): nothing changes with no field set. Fixed from it: the server-declaration check can no longer throw inside the game's mount; a `denom` must be whole millionths (1e-7 used to price every credit at 0); the credit value prints sub-cent denoms exactly; the placeholder ladder snaps to whole credits under a declared denom; the test server honours `?host=` only with the project's read token; the dev `?host=` also works framed; ladders are capped at 24 options.
  - **LIVE 2026-09-30** — #885 then #886 (`057c1d52`); the release is served (`X-Runtime-Release: lines@057c1d524a51`). Remake with NO operator fields, same probe as the pre-release baseline: no `window.params`, 7 DOM elements (7 before), 0 console errors; losing rounds 1243–1267 ms apart against the baseline's fastest 1261/1269 ms (every longer gap is a win presentation — the probe now records each round's outcome). Remake WITH fields through the live test server (`?host=` + its read token): the strip (clock, session time, HOME, HISTORY), `€` from `currencySymbol`, the round-start question with the stake, four bets through it, and no two bets closer than 4.8 s under `minSpinDuration: 3000`. `?host=` without the token is ignored live. The strip overlaps the remake's authored top banner on a launch that declares a clock; binding the HUD's own text box to `clock` / `sessionTime` moves them.
  - **Behaviour notes:** a result shows after the minimum PLUS the reels' landing (as on the partner's client); a bought feature is asked twice (its buy confirmation, then the round question); a slammed feature still waits out the minimum on each free spin, as the partner's does; under a pattern with fewer than two decimals a win count-up passes through cents before settling.
- 2026-09-30 — **The Invisible Test Server can play the OPERATOR** (first half of honouring every host setting; the engine behaviours follow in the next PR). A partner's embed page hands the game `window.params.GameSettings.config`; our own launches have none, so every operator-driven behaviour sits at its neutral default and could not be tried without the partner. Now `services/test-server/hostSettings.mjs` injects a real `window.params` into a game's page from its manifest entry's `hostSettings` (the Game Maker's republish keeps it — `upsertTestServerGame` carries it like a runtime pin) and, per launch, from `?host=<json>` on a link that also carries the project's read token `k`. Neither ⇒ the page is served byte-for-byte. `delivery-profile/src/operator.ts` is the typed reader for every field (absent/unreadable ⇒ neutral, `operator.fixture.ts`); a dev server reads the same `?host=`, and a production build drops that code entirely (checked in the built bundle). `scripts/playtest/host-settings-probe.mjs` boots a game in real-clock headless Chromium, slams N spins with Space and records the page, `window.params`, the DOM, the gap between bets and console errors. Verified: `hostSettings.fixture.mjs`, `operator.fixture.ts`, 5 new checks in `verify-test-server-project-pin.mjs`; a local test server serving a production build answered byte-identical without `?host=`, ignored `?host=` without the token, and injected with it.
- 2026-09-29 — **The RGS transport survives a bad connection, and cannot charge twice doing it.** `eagamingFetcher` took the `seq` position BEFORE the fetch and had no timeout, no resend and no reconnect UI: a hung request hung the spin for good, and a lost answer was a dead game. Now (detail + tables in `docs/reference/play4fun-protocol.md` § "Resending"):
  - **Resent at the SAME `seq` and `gid`** on a network error, no answer in 15 s (aborted), a 5xx/408/429 or an empty 200 — every 1 s (the partner client's pause), cut short by `online`, for up to 90 s; then the player is asked to reload. Any ANSWER is final, a refusal included. Nothing is sent while `navigator.onLine` is false.
  - **`seq` advances only when the server accepts** (`sessionState.advance`, replacing `takeSeq`), so a request it had stored comes back as a REPLAY of what it dealt. A refusal stores nothing and advances nothing.
  - **The round-opening `bet` has no `gid` and a blind resend would open a second round.** Before resending it the transport probes (`[]`, then `config`): a round the server calls `updating` (and not the one this session last saw close) ⇒ replay under its `gid`; anything else ⇒ stop and reload (the boot's resume finishes whatever is open). A first version also resent on "no round, balance unchanged"; review showed a slow server can land the bet AFTER that probe (a second stake), so it was removed and a fixture now covers the late bet.
  - **One request at a time per session**, as the partner client gates; the balance poll is one silent 5 s attempt that stands down while anything is in flight (`isSessionIdle`) or the connection was given up on, and an answer to a non-stored request never binds or closes a round (a poll answered ahead of a spin used to lend it the closed round it named).
  - **Mocks made faithful to replay:** both keep CLOSED rounds by session + `gid` (a lost `collect` is resent into a closed round), and the lines mock — which ignored `seq` entirely — now replays any request at an occupied position and names an open round on the `[]` probe.
  - **The "one live round in four sent no `collect`" item is settled: it was a losing spin.** The server closes a zero-win round in the `bet+play` answer (`gameRoundOver`), so there is nothing to collect — and the partner's own client raises its collect only when `totalPoint > 0`. Reproduced in `AUTO_COLLECT=0` mode, 12 spins through the facade: every win collected, no loss did, every round closed on the server to the cent. **Confirmed on the partner's test node** (branch build, `?rgs_profile=2complex`, 10 spins, 0 page errors): losing answers carry `gameEnd`+`gameRoundOver`, winning ones collect at `seq=2` with their `gid`. Not our bug. The node names a round on `platform.gameRound` even in the answer that closes it, so the transport ignores a probe naming the round it last saw closed.
  - **Proven by** `packages/rgs-translator-eagaming/connection.fixture.ts` — `pnpm check:connection`, added to `check:rgs` (CI): hang, 5xx, empty 200, lost answer mid-round and on a collect into a closed round, the three round-opening cases, offline→online, the bounded give-up, ordering, the facade end to end, and the missing-collect reproduction. `check:resume`'s "dropped mid-replay" now ends in the reload prompt (the connection was lost for good), with a fixture-only `setResendPolicy` to walk it in milliseconds.
  - **Verified in the real game on a real clock** (GPU headless shell, 61 fps, dev build of this branch): book mock `AUTO_COLLECT=0` behind a fault proxy — network DOWN at a spin showed "Reconnecting…", then (server provably untouched) resent the bet and played on; a bet APPLIED with its answer dropped was replayed under its `gid` and presented (one stake). Lines mock (auto-collect, what the runtime uses): a dropped answer ended in "Connection lost / Reload" with one stake taken.
  - **Found: Chromium resends a POST by itself** when a reused HTTP/1.1 keep-alive connection closes before the answer starts — measured: the bet was taken twice and `fetch` saw one clean answer. No client can stop it (`fetch` cannot send `Connection: close`); the partner's XHR is exposed identically. Recorded in the reference; only a server can make that case safe.
  - **LIVE (2026-09-29).** Merged as `f3196ea6` (#858); the auto runtime release succeeded (run 36575218825) and the test server serves `X-Runtime-Release: lines@f3196ea6090e`, nothing pinned. Verified on the published `bookofborutremake` in a GPU headless shell: against the test server (auto-collect) boot + 4 spins, and via `?rgs_profile=2complex` on the partner's test node boot + 6 rounds (losses self-closed, wins collected at `seq=2`), 0 page errors in both. Before merge, the production runtime build was also driven through a fault proxy: a bet applied with its answer lost was replayed under its `gid` (book mock, partner mode) and ended in "Connection lost / Reload" with one stake taken (lines mock).
  - **Owed, owner:** three replay behaviours on the live partner node — procedure in the reference § "Checks owed on the live node". Each failure mode is a reload, never a double charge.
- 2026-09-29 — **Player-facing RGS connection overlay** (branch `rgs/resilient-transport`, pairs with the resilient transport). The transport publishes its state on the page — `window.__IE_RGS_CONNECTION__` + an `ie-rgs-connection` window event — via the dependency-free `constants-shared/rgsConnection` (`publishRgsConnection` / `readRgsConnection` / `onRgsConnection`). `ConnectionOverlay` (`components-ui-html`) is mounted once inside `GlobalStyle`, which wraps `<Authenticate>` in all six apps, so it shows during boot/authenticate, before `<Game>`/Pixi exist. `reconnecting` shows a spinner after 400 ms of continuous reconnecting (a single fast retry never flashes); `failed` blocks with "Connection lost" + a Reload button; while shown it swallows window key events (space-to-spin). Sits at `zIndex.connection` (1 000 000): above the HTML boot splash (99999), below the debug menu. Copy lives in `UI_TEXT` (Game UI section of `/localization`); before `<LoadI18n>` activates a locale it renders the source literal, because Lingui THROWS on translate-without-locale — which first blanked the whole overlay during boot. `apps/lines` debug menu: "Connection: reconnecting" / "Connection: lost" toggles. Verified headless (desktop + 375 px): a pre-mount global is picked up, reconnecting absent at 150 ms / shown at 650 ms, a 200 ms blip never shows, failed focuses Reload.
- 2026-09-29 — **Info page: authored scatter row, RTP + max win.** Engine side of the Game Config paytable work (full write-up in [game-config.md](game-config.md), 2026-09-29; engine change ⇒ a runtime release on merge). `apps/lines/src/game/paytable.ts` builds from `game-config`'s `shownPaytable` — the scatter row is the scatter symbol's authored `paytable`, else the old `3:2 4:20 5:200`, so an unauthored game is byte-identical (no live config authors one). The anticipation trigger count is `SCATTER_TRIGGER_COUNT` (3) rather than the pay row's lowest count, and `landSlotForSymbol` leaves scatters out of the picture/royal median. The GAME RULES page's MAX WIN heading carries the base mode's cap ("MAX WIN — 5,000× BET") and, only under `jurisdiction.displayRTP` (the operator's `showTheoreticalPayback`), an RTP rule is added — as rule `figure`s beside the heading, never `{placeholders}` in the copy: Lingui blanks a placeholder it gets no value for, which is exactly what the first boot showed ("The maximum win is × the total bet"), and an unchanged body keeps its translations. Booted the Book of Borut remake from the branch: paytable unchanged, rules page correct, no drift warning, no console error.
- 2026-09-29 — **A demo session is per TAB, not per browser** (engine, so a runtime release on merge). `stateUrl.sessionID()` replaces the `?sessionID=demo` placeholder with a minted `demo-<uuid>`. That id used to live in `localStorage`, so every tab of every game in one browser used one mock session. The mock keys everything by it: the wallet, the open round, the `seq` positions and, since the lines-family buy fix (#853, below), the bet table the session was told about.
  - **Why it mattered:** #853's third review measured a second tab booting after its game gained a buy, which re-pinned the shared session. The first tab's $1 base spin was then charged 10000 as the buy and entered the feature. Two tabs sharing `seq` on the book mock could also replay each other's rounds, since an occupied position is a replay there.
  - **Now:** the id lives in `sessionStorage`. It survives a reload (the reason the id is stored at all), and each new tab starts its own session and demo wallet (QA money, reset on every publish anyway).
  - **Limits:**
    - A tab the browser duplicates, or one a game tab opens by script without `noopener`, copies `sessionStorage` and still shares. The launcher's game links use `rel="noopener"`, so they get their own session.
    - A round left open in a CLOSED tab is not resumed in a new tab. The new tab has a new session and wallet, and the old round stays on the orphaned session. Reopening the closed tab (Ctrl+Shift+T) restores its `sessionStorage` and does resume.
  - **Also in this PR:** the engine comments that still said the lines-family mock declares no table, or rejects `config`, are corrected.
  - **Verified** on the `apps/lines` play4fun build (`bundle.BoNhpJHi`) with `?sessionID=demo`:
    - tab 1 minted `demo-a233ed85…` into `sessionStorage`, with nothing in `localStorage`;
    - a reload (navigation type `reload`) sent the same id;
    - a second tab on the same URL sent `demo-f9661ddf…`;
    - `?sessionID=qa-real-token-1` passed through untouched.

    `check:undefined-names`, `check:engine-game` and `check:rgs` are green.

  - **#853 live**, for the record (merged as `2171caed`, deployed with #852):
    - Every runtime lines-family game answers a heartbeat with no config and `config` with its table: `test2`/`test3`/`test4`/`test6` `[1,100]`, `test5` `[1,200]` (its bonus is authored at 200×), `cloud` `[20,2000]` (20 lines). `lines_flowtest` sells nothing and is unchanged.
    - A real buy on `test6`'s production URL (bundled layout, live RGS, fresh session) sent `[1,100]`, was charged 10000 (the card's $100) and entered the feature, which paid 209. The HUD landed on $2.09 = 209.
- 2026-09-29 — **Versioned runtime releases (#844) are live; migration done, and a real rollback + roll-forward drilled.** All times UTC.
  - **Migration, zero downtime.** The new test server went live at 07:49:36 still serving the flat layout (`X-Runtime-Release: lines`, pointer `null`), so games were untouched. A dispatched release from `main` then created the first versioned release `lines@d00e2ff2f0f2`: 163 files / 57.8 MB, uploaded in 16 s (the old in-place upload took 2m08s). The remake served it 174 s later, which was the old per-hydrate re-download, fixed by #848.
  - **Remake verified** on the live URL with a headless real-clock run (`__IE_RUNTIME_STALE__` false, three `bet+play` spins 200, a win rendered, no console errors). Run before the migration, after it, and at the end of the drill: it boots in 4.8–4.9 s now against 12.5 s before (that first run also paid a cold load).
  - **Canary.** A release uploaded with promote unticked (`d00e2ff2f0f2-mumdxetm`) skipped the building stamp. `pin test1` put that one game on it (`/healthz` → `pinned: {test1: …}`) while every other game stayed on the pointer. Meanwhile #846 (`709f0046`, a real engine change) auto-released through the new path, concurrently with the pin, and promoted cleanly.
  - **Drill after #848**, each timed from dispatch to green, with the served check inside the run: `unpin test1` 41 s (live at the first 11 s poll); **rollback** (default target) `709f0046d609` → `d00e2ff2f0f2` **47 s** (live at 11 s), correctly skipping the never-live canary between them; **roll-forward** `promote` → `709f0046d609` **38 s** (live at 11 s). A rollback now costs about 25 s of runner setup, 3 s for the flip and ≤11 s to serve. The same pin took 166 s before #848.
  - **Still open:** a data rollback ("Make live") and an engine rollback remain separate levers by design (#849 records the engine on each published version, and does not pin it). Deleting the flat `_runtime/lines/**` leftovers (1.24 GB) is safe once the owner is satisfied the pointer is permanent; they are now only the no-pointer fallback.
- 2026-09-29 — **A test-server refresh no longer re-downloads every bundle: ~160 s → ~1.6 s.** Found in the rollback drill for #844, where a pin took 166 s to go live. The versioned release was fine; the time went on `hydrate()` re-GETting every object of every desktop-built game one at a time on every `POST /refresh` (1,863 objects / ~750 MB: bookofborut 339 MB, waysofwavesbuild 145 MB, test1build 112 MB, bookofborutremakebuild 93 MB, hotfruits 66 MB). `readFiles(key, previous)` now lists the prefix and reuses any in-memory object whose ETag is unchanged, fetching the rest 12 at a time. The same applies to the flat runtime layout; versioned releases were already reused whole. Measured locally against production R2: a cold boot takes 32.5 s, and each refresh after it takes 1.7 s and 1.5 s, with "0 of 597 file(s) downloaded" for an unchanged game. So every publish, runtime release and runtime rollback is now bounded by R2 LIST calls, not a re-download.

- 2026-09-29 — **Game dev servers boot again after #852** (#860). Vite dev SSR externalised `error-tracking` (it has no svelte dependency) and Node could not resolve its extensionless re-exports, so `pnpm --dir apps/lines dev` served an `ERR_MODULE_NOT_FOUND` overlay. `ssr.noExternal: ['error-tracking']` in the shared `packages/config-vite` fixes all six game apps; production builds and the runtime bundle were never affected.
- 2026-09-29 — **Error reporting (Sentry) in the game client — dormant until a DSN is set** (engine change ⇒ a runtime release on merge). New `packages/error-tracking` (browser reporter + scrubber, shared with the launcher). `apps/lines/src/game/errorTracking.ts` starts it first in the layout `load`; tags `runtime` (= release, the `_runtime/lines@<sha12>` prefix, from the new `__IE_BUILD__.sha` ← `PUBLIC_BUILD_SHA`), `game`, `project`, `profile`, `profile_source`. RGS failures are captured once where the engine gives up — `Authenticate.svelte` (authenticate), `createPrimaryMachines.ts` (bet, endRound) — via `captureRgsFailure` (status code + ≤200-char reason only, grouped by action+status); `haltBoot()` reports `area: boot`. The facade now returns `ERR_HTTP_<status>` for a bodiless non-2xx on bet/endRound instead of the misleading "Empty state in data.round"/"Empty amount" (it was already an error). Delivery profiles gain bake-only `telemetry.errors` (default false): **a delivery never reports unless its profile opts in**. `runtime-release.yml` passes `PUBLIC_SENTRY_DSN` (secret) / `PUBLIC_SENTRY_SAMPLE_RATE` (var). **Verified:** no-DSN build contains 0 `sentry` strings; a DSN build (+~97 KB, the bundle is single-file so no lazy chunk) booted in the browser against a local fake ingest: an unreachable RGS → one `area:rgs action:authenticate status:exception` event, an injected error → one event, `sessionID`/`sid` scrubbed, **no session (release-health) envelopes**; baked delivery without opt-in → 0 requests, with opt-in → reports; full boot + spins against the local mock RGS unaffected. Delivery-profile fixtures (new claims 7f + selection claim 6), `check:rgs`, `check:undefined-names` green; `apps/lines` svelte-check COMPLETED 189 errors, none in touched code. Not done: source-map upload; a bodiless non-2xx on Play4Fun authenticate still reads as success. Detail: docs/INFRA.md "Monitoring & error tracking".
- 2026-09-29 — **The lines-family mock sells what the project authored: a buy is debited the card's price and enters the feature.** Measured before: `scripts/mock-rgs-server.mjs` (lines/ways/cluster/scatter) declared no `betOptions` and had no buy. The facade therefore sent the legacy `[lineCount, betPerLine]`, which carries no mode, so a `BONUS` buy at $1 went out as `[5,20]`, was debited $1 and dealt a base spin with no `enterBonus`, while the card read $100. **Shape, from the partner:** their line games (Hot Fruits) declare no table and read `[lines, betPerLine]`; their games with an ante or a buy declare one (Stargate: 20 lines, `betOptions: [20, 25, 2000]`, so `betOptions[0]` is the line count). The mock now does the same, driven by the project's config.
  - **Launcher:** `mockContract.ts` `projectBetModes` puts the authored modes on the contract (`grid.betModes`, base first), only when there is an ante or a buy. Not sent for `book`, whose mock owns its table.
  - **Test server:** `validBetModes` accepts the list WHOLE or drops it. It rejects a first entry that isn't the base, a second base, a bad cost or kind, and names that collide once normalised or that the client reads as something else (`base`, `default`, `optionN`). A dropped list leaves a line-config game.
  - **Mock:** `betTable` declares `betOptions` = `unit × cost / baseCost` (unit = the line count, 1 for a model with no lines), `betOptionsName` (`0:base` always, because the machines address `BASE`, then each authored key) and `gameCost`. It prices `bet [x, M]` as `round(betOptions[x] × M)` and refuses an index outside the table (`invalid bet option`, errorCode 101).
  - **Mock, bought round:** it enters the feature like `FORCE_TRIGGER`, with scatters forced onto the dealt board unless the game has no scatter in play.
  - **Mock, win pricing:** every win, including the SCAT pay and every free spin, now prices off `round.baseTotal` rather than `round.total`. Otherwise a bought round's premium would have paid ways, cluster and scatter wins 100× over, the fault the book mock had with its special.
  - **Ante:** priced and dealt as a base spin. Its benefit to the math is not modelled.
  - **CLI:** `BUY=1` deals the default template's BONUS as a table game.
  - **Line-config default:** unchanged and byte-identical. `check:rgs` stayed green before the new checks were added.

  **A `code-reviewer` pass found two blockers. Both were clients that don't expect the table, and both are fixed before merge:**
  - **Old desktop builds.** `test1build` and `hotfruits` hardcode `[5, …]`, so a table would have refused every spin. Fixed by `sellableGrid`: only a game served from the shared runtime (`meta.runtime`), which has read `betOptions` since 09-16, gets a table. A desktop build keeps its line-config game, and `waysofwavesbuild` is unchanged.
  - **A tab open while its game gains or loses a table.** The facade keeps its first config, and `swapMock` used to re-send config, so the tab kept sending its boot shape. The reviewer measured a ways $1 base spin charged 10000 as the buy after gaining one, and 500 after losing one. Fixed by pinning each session to the table it was TOLD about (`tableFor`, set in `sendConfig`). `carrySession` keeps that pin, and keeps config as sent, for a runtime game's sessions. A reload finds no config on its balance probe and asks for `config`, which the lines mock now answers without storing it (as the partner does); answering re-pins the session. A desktop build's sessions are carried as before.
  - **A second review found the pin lost on a wipe.** `hydrate()`, run by every `/refresh` (every publish of any game) and every restart, rebuilt the mocks with fresh sessions. A stale tab's heartbeat then pinned to the new table, and its $1 base spin was charged 10000 again. Two fixes:
    - `hydrate()` now carries a runtime game's pins (`carryPins`). Wallets still reset, which is that code's point.
    - For restarts, which lose everything, a table game sends its config ONLY when asked (`config`), never on a first call or a heartbeat, and refuses a bet from a session that never asked (errorCode 110, "reload the game"). A heartbeat can no longer pin a stale tab. A fresh boot pays one extra request, because the runtime facade already asks when its probe carries no config. The launcher's `rgsConfig.ts` (the `/config` paylines preview and paytable import) asks the same way.

  **Should-fixes from the same pass, also fixed:**
  - Options follow the MATH key order, so reordering cards can't renumber the wire.
  - A second `base` mode (an unmarked ante) sends no table rather than silently repricing everything.
  - A dropped `betModes` list is logged once.
  - The table path refuses a non-positive or non-finite M, and never charges less than a cent.
  - `betOptions[0]` is the unit exactly.

  **Guard:** `check:buy-cost` Part 4, over all four models through the real facade with `base 1 / bonus 100 (buy) / ante 1.25`. It checks the declared table, the refusal of option 3, the menu `BASE,BONUS,ANTE`, and each card debited its price at $1 and $0.40. It checks that the bought BONUS enters the feature, and that a bought round's pays equal a forced trigger's to the cent with the same seed; scatter runs that check at `minCount 4`, since 8-of-a-kind seldom lands on 5×3. A project selling nothing still declares no table and prices `[5,20]` at 100. **Part 5** runs the transition through the real `carrySession`. An open tab's $1 base spin still costs $1, and buys nothing, after its ways game gains a buy, and still costs $1 after the game loses one. A reload's probe carries no config, its `config` request gets the table, and it is priced by that from then on. A desktop build's next heartbeat re-sends the config. After a restart, a stale tab that heartbeats first is refused rather than charged, and its wallet is untouched. On every table game, in every model, a heartbeat carries no config and a session that never asked is refused. **Mutations, each red:**
  - wins off `round.total`: ways/cluster/scatter pays go 100× over;
  - a buy that does not trigger: no `enterBonus`;
  - a buy charged the base stake: every BONUS/ANTE debit;
  - no pin (price by the current table), or the old carry (re-send config): the reviewer's 10000 and 500 exactly;
  - a table game's heartbeat pins again: the heartbeat and never-asked checks go red;
  - an unpinned session's bet is priced: the restart tab is charged the buy (wallet 999991049).

  **Real clock** (headless GPU shell at 60 fps, the live `Dvs5yHKW`-equivalent `apps/lines` build, the lines mock with `BUY=1`): the facade published `BASE` + `BONUS` (named, so the authored card matched by name) and the card read $100.00. BUY → confirm sent `[1,20]` (option 1, M 20 over 5 lines) and was charged 10000; the response was `spinTrigger` → `enterBonus`, followed by 10 free spins and `collect` (win 2200). The HUD landed on $4,922.00 = 492200, and the next spin sent `[0,20]` for 100. It was repeated after config-on-request, and the boot went `[]` (no config) → `config` (the table). The buy was charged 10000 and entered the feature, which collected 1700, and the HUD landed on $4,917.00 = 491700. Also verified by extracting the real code from `server.mjs`:
  - `validBetModes` on 13 cases: valid shapes kept with stray fields dropped, every malformed or colliding shape rejected;
  - `sellableGrid` on 5 cases: runtime keeps the table, desktop drops only the table, input not mutated;
  - `carryPins` on 6 cases: pins carried for runtime games with the balance reset and the round dropped; nothing carried for desktop builds.

  0 tsc errors in `mockContract.ts`/`testServerManifest.ts`/`rgsConfig.ts`. **Deploy:** a runtime game whose project authors a buy becomes a table game within one contract TTL of the launcher deploy. A tab open across a contract swap or a `/refresh` is priced by its boot shape until it reloads. A tab open across a test-server RESTART (this deploy included) that lands in a table game has its next spin refused with "reload the game" instead of charged. **Two limits, measured by the third review pass and logged under Open items:** tabs in one browser share one session, so a SECOND tab booting after the change re-pins the first; and a game that LOSES its only extra and then restarts prices the old tab's `[0, M]` as a line bet.

- 2026-09-29 — **The facade's pre-table book encoding is gone; a mode the server's table cannot name is refused before anything is sent.** Follow-up to #840 below (engine change ⇒ a runtime release on merge). `requestBet`'s book-mapping arm sent `[buyCost, betPerLine]`, with `buyCost` read from `__IE_BET_MODES__` by `betModeCostMultiplier`. Since the book mock declares `betOptions`, that arm was reached only by a mode `betOptionIndexFor` could not resolve. In the fixture the mock refused it (`invalid bet option 25`), but only because the fixture wrote the mode's 25× into `__IE_BET_MODES__`. A mode missing from that map defaulted to cost 1 and would have gone out as `[1, …]`, which the table reads as option 1, so it would have been charged the buy price. Deleted: the arm, `betModeCostMultiplier`, `BOOK_NUM_LINES` and `warnUnexpressibleMode`. **Decision:** against a server with a table, an unnameable mode gets `refuseUnexpressibleMode` (`ERR_GE`, "bet mode "X" is not one of the server's bet options, so it was not placed"), returned before `startRound()`, so no request is sent and no session state moves. There is no second encoding to fall back to, because the server reads `context[0]` as an option index. The same applies to a non-book-mapped server with a table, which used to get `[lineCount, betPerLine]` read as an option index. It stays unreachable from a menu built from the table, whose every key round-trips. Without a table, bets use the legacy lines encoding as before. **`__IE_BET_MODES__` is deleted too, because the price-drift cross-check it fed never ran.** Measured by ordering: `runConfigCrossCheck` runs once per sid inside `requestAuthenticate`, and `syncBetModeMeta` (the global's only writer) runs from `Game.svelte`, which `<Authenticate>` mounts only after `authenticated = true`. So on every server we run, all of which send config at authenticate, the check read `undefined`. **One gap:** a server that sends no config on the heartbeat and also ignores the `config` probe delivers it with the first bet, where `requestBet`'s own `runConfigCrossCheck` call used to see the global. None of ours does. On that path the menu stays the authored one, built before the table arrived, and the new report (which runs at mount) cannot see it. A mode the late table cannot name is refused there, which is safer than the old mis-encoded bet. Rebuilding the menu when a table arrives late would close it. Had it run later, it would have compared the MERGED menu (server prices) against the server, including a false `OPTION1: 100× card, no server bet option`, because `betOptionCostRatios` keys unnamed options `"1"` and the menu keys them `OPTION1`. The report moved to `betModeMeta.ts` `warnOnBetModePriceDrift`, the one place both lists are in hand. It shares one name-then-cost matcher (`presentationMatcher`) with `mergeServerOptions`, so it names exactly the cards the menu dropped. **Verified:** `pnpm check:buy-cost` now checks that the unpriced mode is refused, that no bet request is sent, that the wallet is untouched and that the next base spin on the same session is $1. Mutation (refusal disabled) turns 2 checks red; the mock-side refusal alone kept the old "refused" check green. Also green: `check:rgs`, `check:undefined-names`, the five other facade fixtures, `smoke-facade` + `check-balance-flow` on both mocks. The `rgs-translator-eagaming` tsc error set is identical to `origin/main` (327, all fixtures/`.mjs`, 0 in `src/`). `apps/lines` svelte-check COMPLETED with 189, none in touched files. The `apps/lines` play4fun build carries the refusal and the drift text and no `__IE_BET_MODES__`. **Real clock, headless GPU shell at 61 fps**, on that build against the local book mock: the menu is `BASE` 1× + `OPTION1` 100× and one BONUS card reads $100.00. BUY → confirm sent `[bet [1,10], play]`, `bet.total 10000`, ten free spins at seq 2–11 and `collect` at 12 (win 3600). The HUD showed interim $4,900.00 and landed on $4,936.00, equal to the mock's 493600. The next spin sent `[0,10]` for 100. No console errors. The drive was repeated after rebasing onto #844 (bundle `Djl8npup`): a retriggered feature, one `bet`, `collect` at seq 42, HUD $4,932.50 = 493250, next spin `[0,10]`. The drift report was driven on the dev server's real module: silent on the real table, `BONUS: 100× card, no server bet option — not offered` against an unnamed 50× option, and `BONUS: config says 100×, server charges 50×` against a named one, reported once. **Live (#846, merged as `709f0046`):** the release promoted `lines@709f0046` after 195 s, and `bookofborutremake` and `test6` serve `bundle.Dvs5yHKW.js`. That bundle carries the refusal and the drift text and no `__IE_BET_MODES__`. A real buy on the remake's production URL, played on the bundled layout (the authored one needs the read token) against its live RGS with a fresh session: `[1,10]` charged 10000, the feature collected 2200, and the HUD landed on $4,922.00 = 492200. The next spin sent `[0,10]`. No console errors.
- 2026-09-29 — **Runtime releases are versioned; a rollback is a pointer flip.** The release used to overwrite `test_server/_runtime/lines/` file by file: a hydrate mid-upload could hold a mix of two builds, there was no older copy to go back to, and a rollback meant a revert plus a full rebuild. **Measured before the change:** that flat prefix held **695 files / 1.24 GB**, because stale content-hashed chunks and renamed assets were never deleted, and the test server loaded all of it into memory on every hydrate. One real build is ~165 files / ~60 MB. **Now:** `publish-runtime-bundle.mjs` uploads to an immutable `_runtime/lines@<commit12>/`, checks the listing, records it in `releases.json`, then writes the pointer `_runtime/lines/current.json` (one write = live). The test server resolves the pointer per hydrate, reuses a release it already holds (no re-download on refresh), keeps the previous release's `_app/immutable/*` for players mid-session, falls back to the flat prefix only while no pointer exists (zero-downtime migration) and keeps the last good pointer if a read fails. It tags every runtime response `X-Runtime-Release` and lists versions and pins on `/healthz`. The new **Runtime rollback** workflow (`runtime-rollback.yml`: rollback / promote / pin / unpin / list, via `scripts/runtime-pointer.mjs`) flips the pointer and runs the same served-bundle check. Every pointer write is a compare-and-swap, so rollback sits outside the release's concurrency group, where the next merge's release could cancel a queued rollback. A games.json `runtimeVersion` pins one game to a release (canary), and the launcher's publish preserves it. The last 10 releases are kept, plus the current, previous and pinned ones. **Also fixed:** a release that failed after its `building` stamp left the launcher on "Releasing engine…" until the 30-min staleness fallback. A `failure() || cancelled()` step now restores the stamp to the live release with `lastFailure`, and the pill reads "last release failed". `runtimeBundleReleasedAt` (the Game Maker staleness badge) reads the served release's `builtAt`, so a rollback does not flag every game stale. A `code-reviewer` pass found one blocking bug and six should-fixes, all fixed before merge. The blocker: a default rollback could land every game on a never-live canary upload. The should-fixes: an unreadable pointer at boot served the frozen flat engine; a pointer to an empty release 404ed every game; a canary upload stuck the pill on "Releasing engine…"; a failure after promote was mislabelled, and prune was unguarded; the pending pill hid a rollback; and a queued rollback could be cancelled inside the shared concurrency group. Verified offline: a local test-server run (15 checks: flat fallback, pin, flip, retired chunk, rollback, corrupt pointer, missing release, boot with an unreadable pointer) and the scripts against R2 under a scratch runtime id (versioning, same-commit suffix, no-promote, rollback skipping a never-live canary, promote by full SHA, ambiguous or unknown prefix, prune, failed-stamp restore, a stale compare-and-swap refused), cleaned up afterwards. The live migration and the rollback drill are recorded in the follow-up entry.
- 2026-09-29 — **A `?runtime=1` boot whose bundle fails now STOPS on the error screen instead of
  running the engine's sample game.** `prepareRuntimeBundle` (`apps/lines/src/editor-scenes.ts`)
  calls `haltBoot`: it shows the existing "This game could not load" overlay to everyone (the
  technical reason only with `ie_authoring=1`), clears the boot splash, and never resolves
  `+layout.ts`'s `load()`, so SvelteKit never mounts the game — no sample layout, no compiled config,
  no mock spins behind the overlay. Previously the boot fell through to `/api/editor/doc` and then
  `fallbackEditorScenes`, reached only after the whole retry budget. A standalone build (baked doc)
  still falls back to its own baked snapshot. Player boots (no `ie_authoring`) now use a 45s
  attempt / 120s budget, since they read the published snapshot (see
  [game-maker.md](game-maker.md)); authoring boots keep 150s / 210s for the live assemble.
- 2026-09-29 — **A bought feature on a Book-of game debited the base bet, not the card's price.** Found by the 2026-09-28 live free-spins check: `bookofborutremake`'s Gold Rush card read $100 and the round debited $1. **Measured** on the live remake (headless real-clock drive, CDP network capture): the card and the request were both right and the mock was wrong. The menu came from the server's table (`__IE_SERVER_BET_OPTIONS__` = `BASE` 1× + `OPTION1` 100×, Gold Rush art matched by cost), so the card showed $100. The facade sent `[{bet:[1,10]},{play}]`, which is option 1 at M = 10 in the partner's `betOptions` semantics (real Book of Borut on Play4Fun buys with option index 1). The book mock still read `context[0]` as a buy COST MULTIPLIER (the pre-table encoding from the per-mode fix above) and answered `bet.total = 100`, so it charged 1×. **Fix, in the mock only (no engine change, no runtime release):** `bet [x, M]` charges `BET_OPTIONS[x] × M` and refuses an index outside the table (`invalid bet option`, errorCode 101) rather than pricing it some other way. A second fault surfaced with it: the free-spin expanding special paid `× round.total`, which is 100× too much once a buy's total carries the premium, so it now pays `× round.baseBet`. The facade already normalised wins against `betPerLine × paylines` for exactly this case. **Guard:** `scripts/verify-buy-cost.mts` rewritten around the real chain and added to `check:rgs` as `pnpm check:buy-cost`. It checks the mock's per-option price and refusal, then that every option the facade publishes to the menu is debited `betAmount × costMultiplier` at $1 and $0.40, that an authored mode the table cannot name is refused and not charged, and that a bought feature's free-spin pays equal the same feature reached by a base trigger (same seed, one that pays the special). Against the old mock 9 checks go red, including `$1 OPTION1 card $100 is debited got=100` (the live number). The special-on-total mutation goes red on its own. The old fixture passed because it priced authored modes (HIGHNOON/GOLDRUSH) through the legacy encoding, which the server-authoritative menu no longer offers. `resume.fixture.ts` now buys with `[1, 10]`. **LIVE 2026-09-29** — merged as #840 (`156e6f09`); the test server redeployed in ~5 min (the raw `bet [1,10]` probe on the remake’s RGS flipped 100 → 10000). A headless real-clock buy on `bookofborutremake`: the menu is `BASE` + `OPTION1` 100×, the $100 card sent `[1,10]` and was debited `bet.total = 10000` (500000 → 490000), the feature played out and `collect` credited 5100, and the HUD read Balance $4,951.00 / Win $51.00 (= 5000 − 100 + 51), back to idle on a $1 bet with no console errors. **Not the same cause: test6’s Buy Feature button opening nothing** (also seen 2026-09-28). test6 is a ways game on the lines-family mock, which declares no `betOptions` (its menu is the authored `BASE`/`BONUS`), and opening the menu is client-side while this bug was server-side pricing. Its published page without the read token boots the bundled fallback layout, not the authored one, so the dead button was not reproduced here. Still open; the likely lead is the pre-#833 scaffold shape (a `buyFeature` screen without `buy-feature-cards` and a starter-flow buy chain with broken edges, which existing projects did not get repaired), to be confirmed on the authored layout.

- 2026-09-28 — **A delivery refuses to package a game whose baked bundle names art that will not
  ship.** The bake reports placed regions / rigs and bound symbol frames / rigs that resolved
  to nothing, but only as warnings buried in `pnpm build` output, and a delivery is handed over
  once. `build-delivery.mjs` now reads those four lists back from the written
  `baked-editor-bundle.json` (so `--skip-build` checks the build it is actually packaging) and
  fails with each list named; `--allow-missing-assets` ships anyway with the lists printed, and
  `--json` carries them as `missingAssets` either way. Verified from a scratch game repo with
  `--skip-build`: refused with all three seeded lists named and `ok:false` in the result file;
  with the flag it warns and continues into `build-embed.mjs`. Same change, bake side: the boot
  splash (`_boot/`) now exports on the offline path too (`/api/editor/export-boot`, see
  [launcher status](./launcher.md)), so a desktop/delivery build carries the current splash.

- 2026-09-28 — **#807 (coded free-spin intro/outro/book-reveal retired) and #810 (press-after-arm, two-stage outro tap) checked live on the published runtime games.** Played on a real 60 fps clock (headless shell over a CDP pipe, `&flowlog=1`).
  - **`bookofborutremake` passes:** the intro draws, holds, and releases on a tap after its prompt arms. The book reveal runs. The outro counts up, tap 1 lands the total and still holds, tap 2 dismisses, and the game returns to idle credited.
  - **test2–test5** still bind the retired `FreeSpinIntro`/`FreeSpinOutro` composers with the old starter flow, so they get no intro/outro and no hold (seen live on test4).
  - **test6** gets no intro, and its outro flashes without holding.
  - **No engine change:** the fix is the per-project data migration. It is awaiting the owner's go-ahead and the affected-project list is in [flow.md](flow.md) (2026-09-28, "Live check of #807").
- 2026-09-28 — **Runtime release is gated and verified; the undefined-name check covers `.svelte`.** `runtime-release.yml` ran no checks and turned a failed `/refresh` into a warning on a green run (after #799 the old bundle was served 12+ min after a green release). Now: (1) `check:undefined-names`, `check:engine-game` and `check:rgs` run before the `building` stamp, and the build before the upload, so a failure publishes nothing; (2) the last step polls `games.invisiblewall.org/<a game on the runtime>/index.html` for the `bundle.<hash>.js` just built, re-POSTing `/refresh` with backoff, and FAILS the job after 15 min (`apps/launcher-api/scripts/verify-runtime-live.mjs`, the probe game read from R2 `games.json`). `scripts/check-undefined-names.mjs` now converts every component with `svelte2tsx` (script AND template expressions) and maps hits back to the `.svelte` line — both blank-board incidents were a missing import in a component (#549 in an `{#each}` key, #567 in a `<script>`), which the `.ts`-only scan could not see.
  - **Verified:** reintroducing both shapes in scratch edits reported `Cinematic.svelte(134,25) … 'rigBeatKey'` and `RiggedEffect.svelte(96,20) … 'getContextRigLoadScale'`; clean tree ✓ (1035 `.ts` + 517 `.svelte`, ~45 s). The verify script against production: a matching hash passed in 10 s, a fake hash failed red.
  - **Real hit fixed:** `pixi-svelte/InitialiseParent.svelte` used `new PIXI.Container()` with no `PIXI` import — a `ReferenceError` whenever it mounts before the Pixi app exists. One comment in `EditorElementsPalette.svelte` reworded (a literal `<style>` in a script comment stops `svelte2tsx` parsing the file).
  - **LIVE (2026-09-28), #831 `881636a4`.** Release run 36468901415 green with every new step: the three gates (undefined names over 1035 `.ts` + 517 `.svelte`), build, publish, then the served-hash check. That check waited 201 s and four `POST /refresh` calls before `games.invisiblewall.org/bookofborutremake/` served `bundle.BK3aIINJ.js` in place of `bundle.CgYmaD2u.js`, so the old step would have exited green after its first 202 while the previous engine was still served. The live game then booted with its project token and played a spin with no console errors.

- 2026-09-28 — **A Space hold starts continuous play even when the round its press started is already over.** The hold registers 400 ms into the press, and `checkSpaceHold` only chains a round still running at that point. With turbo on, a losing spin can end in about 200 ms, so the player held Space at idle and nothing more happened. When the hold registers at idle, `EnableSpaceHold` now starts the next round itself, the way the spin button does (`getSpinPressSound` + `runSpinOrSlamStop`). It still requires a bet-able game: `getSpinButtonKey` must be `spin_default` and no press-to-continue may be up. It fires only when a round started during this same press, so a Space held through the loading tap or a press-to-continue (which ran no round of its own) still places no bet (the #813 protection). The idle read comes in as a new optional `isIdle` prop, which `UIDefault` and `apps/lines` `Game.svelte` pass. `UIReplay` does not, so replay never starts a round.
  - **Verified** (real 60 fps headless shell, player turbo on): the new path fired on both HUDs, with the second bet at 406 ms (authored HUD) and 415 ms (coded HUD), then continuous play. This was confirmed with a temporary log line, removed before the commit; most rounds last past 400 ms and never reach the path. Unchanged: a Space held through the loading tap engaged the hold and placed 0 bets on both HUDs; plain holds with turbo off chained as before and left turbo off; 0 bets after any release.
  - **LIVE (2026-09-28), #829 `5c892239`.** Runtime release green (`bundle.CgYmaD2u.js`). The test server again needed about 3.5 min of repeated `POST /refresh` calls. `games.invisiblewall.org/bookofborutremake/` then served it, with the hold start calling the idle continue.

- 2026-09-28 — **Releasing a Space hold leaves the player's own turbo as they set it.** `EnableSpaceHold` turned turbo on for the hold and OFF on release (`updateIsTurbo(false, { persistent: true })`), so a player who had switched turbo on lost it after every hold. It now records the player's persistent turbo when the hold starts (`stateBetDerived.isTurboPersistent()`, new in `state-shared`) and restores that on release. Turbo is still on during the hold. The turbo buttons (coded and authored) are disabled while a hold is active, so the recorded value cannot go stale. Only the first `onhold` call records it: `OnHotkey` calls `onhold` a second time from its `isHolding` effect, and by then the hold's own turbo is set.
  - **Verified** (real 60 fps headless shell, 8 s holds, player turbo set with the same call the turbo button makes): on both HUDs, turbo was on throughout every hold, and after release it was on when the player had set it and off when they had not.
  - **Found, not changed:** with player turbo on, a losing spin can finish in about 200 ms, before the 400 ms hold threshold. The round then ends with `isSpaceHold` still false, and a held Space never starts continuous play (continuous play only chains from the end of a round). Seen once on the authored HUD: 1 bet in an 8 s hold, the game idle from about 0.3 s. This predates today's changes. Fixed the same day (the entry above).
  - **LIVE (2026-09-28), #824 `bfa4f721`.** Runtime release green (`bundle.DjekgRap.js`). The test server again served the previous bundle for about 3.5 min, until repeated `POST /refresh` calls. `games.invisiblewall.org/bookofborutremake/` then served it, with `isTurboPersistent()` in `EnableSpaceHold`'s hold start.

- 2026-09-28 — **Hold-Space continuous play works in a game with an authored HUD.** `EnableSpaceHold` (hold Space → `stateBet.isSpaceHold` → the bet machine's `checkSpaceHold` starts the next round) was mounted only inside the coded `UIDefault`/`UIReplay`. So any game whose coded `<UI>` is not mounted had none: an authored `hud_*` full-replace (`suppressCodedHud`), a v2 flow driving the screens (`flowV2DrivesScreens` — `?flowV2=lines`, the Borut remake), or a flow-managed HUD not yet shown. A held Space there bet once and stopped. The owner confirmed this was a gap, not a design choice: the editor's Game Settings `spaceHold` toggle did nothing for exactly these games.
  - **Fix** (`apps/lines` `Game.svelte`): the coded `<UI>` mount condition is now one derived, `codedHudMounted`. When it is false, the game mounts `<EnableSpaceHold />` itself, gated on `stateUi.config.features.spaceHold` the same way `UIDefault` gates it. There is exactly one binding at any time. A `disabledAutoplay` jurisdiction (`setJurisdiction` locks `spaceHold` off) and a doc's Game Settings still switch it off. Swapping between the two mounts mid-hold cannot leave the hold stuck on, because `OnHotkey`'s `onDestroy` runs `onholdend`.
  - **Verified on a real 60 fps clock**: a headless shell over a CDP pipe, a trusted Space `keyDown` with auto-repeats (first at 500 ms, then every 33 ms), bets counted from the page's bet POSTs, against the book mock.
    1. `?flowV2=lines`, 60 s hold: `isSpaceHold` rose at 584 ms, **56 bets**. It was false at release, with 0 bets after and the game idle 20 s later (a free-spin round finishing). No console errors. The same harness before the fix: 1 bet, and `isSpaceHold` never rose.
    2. Coded HUD (no `flowV2`), 60 s hold: rose at 558 ms, 51 bets, idle 1.4 s after release. Unchanged.
    3. `?flowV2=lines` with the operator embed page declaring `allowAutoplay: false` (→ `disabledAutoplay` → `spaceHold` off): 1 bet (the fresh press), and `isSpaceHold` never rose.
  - **A hold now ends when the game loses focus** (`components-shared` `OnHotkey`). Found in review, and it predates this change: a window that loses focus never gets the key's `keyUp`, so if the player alt-tabs or clicks the operator page mid-hold, `isSpaceHold` stays on. Continuous play then kept betting with nobody at the game, until the balance ran out or they came back. Reproduced on the coded HUD and the authored HUD (Space held until 3 bets, then a `blur` dispatched on the game's window and no key-up): **33 paid bets** in the next 30 s, with `isSpaceHold` still true. `OnHotkey` now ends a hold (`onholdend`) on window `blur` and on `visibilitychange` to hidden. A press that has not yet become a hold is dropped rather than completed as a release. After the fix: `isSpaceHold` false at the focus loss, 0 bets in 30 s, idle, for both `blur` and `hidden` on both HUDs. Only two callers pass `onholdend`: `EnableSpaceHold`, and `CountUpInteraction`, whose `keyCancel` just ends its speed-up. Plain holds are unchanged: 18 bets (v2) and 11 bets (coded) in 20 s, rising at about 535 ms. The `blur` and `visibilitychange` events were synthetic. The headless shell cannot move real focus off a top-level page, and an iframe host page did not get past the game's loading screen.
  - **Live behaviour change:** the runtime release gives every online game with an authored or flow-driven HUD hold-Space continuous play, unless its doc or jurisdiction switches it off. Item 2 of the entry below (each big win plays out in full under continuous play since #810) now applies to those games too. A free-spin intro still waits for a click on both HUDs, because the held Space does not dismiss it (#810).
  - **Open (product calls, same on both HUDs, not changed):**
    1. Pressing Space to dismiss a press-to-continue and holding it past 400 ms starts continuous play, so a new paid round begins as the old one ends.
    2. Releasing a hold turns turbo off (`EnableSpaceHold` calls `updateIsTurbo(false, { persistent: true })`), even if the player had switched turbo on themselves. Fixed the same day (the entry above).
  - **LIVE (2026-09-28), #820 `997e76a5`.** Runtime release green (`bundle.B4D7BN7b.js`). The test server kept serving the previous bundle after the release's refresh, and caught up about 90 s after more `POST /refresh` calls (Railway was redeploying it from the same merge). `games.invisiblewall.org/bookofborutremake/` then served that bundle, which contains `OnHotkey`'s focus-loss cancel (`onholdend` on `blur`, and on `visibilitychange` to hidden).

- 2026-09-28 — **A Space key held across a press-to-continue no longer places a bet nobody pressed for.** The spin/bet Space hotkey (`OnHotkey` in `components-ui-pixi` `ButtonBet.svelte`, and the replacement one in `apps/lines` `Game.svelte`) stands down while a press-to-continue is up (`hasContinuePress()`) or the button is locked, and `OnHotkey` forgets its press state whenever it is disabled. So when it stood back up with Space still held, the next OS auto-repeat `keyDown` looked like a fresh press → `onpress` → a new bet (a slam, mid-round).
  - **Reproduced** (`apps/lines` + book mock `BIG_WIN=1`, stepped clock, `KeyboardEvent`s with `repeat: true`, bets counted in the mock log), with hold-Space continuous play off as a `disabledAutoplay`/UK jurisdiction has it. Before #810: one fresh press held through a big win made **2 bets**, the second on the first repeat after the win's press-to-continue closed. Holding Space to dismiss the loading screen's tap-to-start placed a bet 190 ms after that press, before the player had touched the game. Control: the same press and 40 s of repeats with no overlay → 1 bet. **#810 does not cover it**: on `main` with #810 the press-to-continue ignores the held key, but it still closes (on its own, a click, or the 10 s guard), and the bet hotkey re-arms then. The held key bet **58 ms** after the big win closed, and on the first repeat after the loading tap.
  - **Fix:** both bet hotkeys opt into #810's `ignorePressInProgress`, which #810 left off them. A bet (or slam, or spin-hold release) now needs a fresh press. Because that gate drops EVERY repeat `keyDown`, this also changes one more thing: before, `OnHotkey` fired `onpress` on every repeat until its 400 ms hold timer landed, so an OS repeat delay under 400 ms (Windows allows 250 ms) slammed the spin the same held press had just started. Measured: `SLAMMED` 50 ms into a held press before; 0 `roundSkip.skip()` calls over 3 s of 40 ms repeats after.
  - **Verified on both bindings** (authored HUD → `Game.svelte`, coded HUD → `ButtonBet`): 1 bet per repro, idle afterwards with Space still held; no bet from a Space held through the loading tap. A tap still bets and a second tap still slams (`roundSkip` tripped). Hold-Space continuous play (`EnableSpaceHold` → `isSpaceHold` → `checkSpaceHold`) never used repeat `keyDown`s and is untouched by this: measured before #810, 24 bets in 80 s through `BIG_WIN` rounds with the fix, the same without.
  - **Found, not changed:**
    1. `EnableSpaceHold` is mounted only by the coded `UIDefault`/`UIReplay`, so a game with an authored HUD (`suppressCodedHud`, incl. the `?flowV2=lines` reference) has no hold-Space continuous play at all. Fixed the same day (the entry above).
    2. Since #810, a Space held for continuous play no longer taps through each big win's press-to-continue, so every big win plays out in full before the next spin starts. On the coded HUD a `BIG_WIN` round's overlay stayed up 33 s with Space held, against ~0.5 s before #810 (with or without this change). That is #810's `PressToContinue`/`CountUpInteraction` gate; the bet hotkey is disabled while any press-to-continue is up, so this change cannot affect it. Whether continuous play should fast-forward a big win is a product call.
  - **LIVE (2026-09-28), #813 `062970aa`.** Runtime release green (`bundle.BlK1AdvS.js`). The test server kept serving the previous bundle after the release's own refresh, and caught up after one more `POST /refresh`. `games.invisiblewall.org/bookofborutremake/` then served that bundle with both bindings present: `ButtonBet`'s (`hotkeyDisabled` … `ignorePressInProgress:!0`) and the `Game.svelte` replacement.

- 2026-09-28 — **Press-to-continue surfaces act only on a press that STARTED after they armed** (`ContinuePressMask`, `OnPressFullScreen`, `PressToContinue`/`CountUpInteraction` Space via `OnHotkey`'s `ignorePressInProgress`). Full write-up in [flow.md](flow.md) (2026-09-28, the two-stage outro tap).

- 2026-09-28 — **A free-spin big win's count-up that "lands but never completes" does not reproduce on a real frame clock — closed as a harness artefact, no engine change.** Reported from `apps/lines` (`?flowV2=lines&flowlog=1`, Play4Fun transport, book mock with `FORCE_TRIGGER=1`): `setWin` → `action winUpdate` stalled with `winState.countUpAmount` exactly at `amount` (1000 of 1000), `countUpComplete` false, `escalationActive`/`awaitingDismiss` false and one Svelte raf task pending. It was seen in the HIDDEN Browser pane (rAF never fires) under a driver that stepped Svelte's `raf.tasks`, `app.ticker` and Pixi's shared ticker from a 16 ms `setInterval`, with synthetic pointer events.
  - **Re-run on a real clock** (`scripts/playtest/win-countup-repro.mjs`; see `docs/playtest/lines.md` → "A real frame clock under automation"): the same URL and mock in a `visible`, focused, 60 fps page, spins by trusted CDP clicks on `BET`, and a READ-ONLY 250 ms probe of `winState` + the flow trace, with no clock touched. **20 free-spin `setWin` count-ups across `big`/`superwin`/`epic` (6/18/26 s tiers, amounts 1000–10100, seven of them exactly 1000): no stall, and neither completed run logged a console error.** Unslammed, every one reached its target within one 250 ms sample of `presentDuration`, `countUpComplete` flipped in the same sample, and the chain moved on to `winLevelSoundsStop` 0.25–0.55 s later (the gate's 300 ms settle).
    1. the reference doc as-is — 9/9;
    2. the same doc with `holdToSpeedUp` + `tapToSkip` authored on its `winUpdate` node (injected through the `__IE_FLOW_V2_DOC__` dev hook), i.e. the provider's accelerated `onSettle` path — 8/8;
    3. as 2, plus a real 1.2 s press (hold-to-speed-up → `retarget` on the speed edge) and then a tap inside each big win — 3/3 (`superwin` landed at 5.9 s instead of 18 s, `epic` at 5.8 s instead of 26 s). The probe did not record whether each tap stepped a tier (`jumpTo`) or slammed (`finishCountUp`); either way the count landed and the round moved on within 0.3 s.
  - **The report blamed a path that doesn't run there.** The reference `setWin` choreography (`engine-flow-v2` `bookOfChoreo.ts`) authors neither toggle on `winUpdate`, so `WinGate` passes `speedScale` undefined and `seekable` false. `WinCountUpProvider` then runs its ORIGINAL single-tween path, which awaits the tween's own `loop` task promise. The `onSettle` race in the provider's comments cannot occur on that path.
  - **How a stepped clock can manufacture exactly that state:** a Svelte tween's promise settles only when its finished task is REAPED, i.e. deleted from `raf.tasks` with `task.f()` called. Svelte's `run_tasks` does that in the same iteration whose final step writes the target value (`svelte/src/internal/client/loop.js`). So "count at target, its task still pending, the await unresolved" persists only if something steps `task.c` without reaping it. Which part of that session's driver did so is not known, since its code wasn't kept; the real-clock runs show the engine path is sound on both provider paths.
  - Measured on `1ef0c9ae`; `main` since (#806, #807) edits only comments along the `setWin` → `winUpdate` → `WinGate` → `WinCountUpProvider` chain.

- 2026-09-28 — **the BOOK mock RGS pays the project's authored paytable, the way the lines mock already did.** Owner's model: while a game runs on OUR mock, the mock pays exactly what `/config` sets, so the info page and the payouts cannot disagree (once the partner's server is ready, its math is authoritative and `/config`'s "Import paytable from server" pulls its prices in). `scripts/mock-rgs-server-book.mjs` always paid — and declared in its boot `config` — its hardcoded `PAY_TABLE_LINE`, and the test server handed a `book` game no project data at all.
  - **Channel — the existing live contract, not a new one.** `projectGrid` (`apps/launcher-api/src/lib/server/mockContract.ts`) no longer returns nothing for `book`: when the project authored a paytable it returns `{ reels, rows, paylines, symbolPaytable }`, the table built by the same `projectSymbolPaytable` (in-play gate, `WILD`/`SCAT` excluded) now parameterised by vocabulary — `bookMapping` (`PIC1…PIC4`, `ACE…TEN`) for book, `linesMapping` for the rest. It rides `GET /api/game-config/mock` + the publish snapshot like every other grid; `services/test-server` `makeMock` passes `grid.symbolPaytable` to `createBookMock`. No authored table ⇒ no grid ⇒ the contract is what it was. The book mock reads nothing else from the grid (it owns its 5×3 board and ten paylines).
  - **Mock.** `effectivePayTable` = the project's row per symbol, else `PAY_TABLE_LINE`'s (`payRowOf`'s rule: whole row, never merged per count). That ONE table feeds `evaluatePaylines` (× bet per line), `evaluateExpandingSpecial` (× total stake) and the declared `paytable.line`. Pays go through the lines mock's `payCents` (whole cents, one-cent floor) — inert for the integer table. `SCATTER_PAY` and the declared scatter row are unchanged. The expand gate (`specialExpandsAt`, PIC1 from 2 reels, the rest from 3) and the client's matching morph gate in `engineFacade.ts` are unchanged.
  - **Edge case, known:** if a special passes the expand gate on a reel count its authored row does not price (e.g. PIC1 on 2 reels with no `2` in its row), the mock pays no special and scores the NATURAL board — no NaN, no throw — but the client's reel-count gate still plays the `expandBookColumns` morph, so the player sees an expansion that pays nothing. Unreachable with today's tables (every special row prices its gate count); making the client gate follow the declared row is the fix if an author ever removes one.
  - **Borut parity, measured:** the live R2 config (`invisible_wall/bookofborutremake/config/config.json`, all ten symbols in play) resolves to exactly `PAY_TABLE_LINE`, and its manifest entry is pinned (`projectKey`/`docBase`/`readToken`), so it will receive the table. Over a seeded 460-round run (400 base + 60 forced features) the HEAD mock, the new mock with no table, and the new mock with Borut's table produce a byte-identical `config` + event/balance stream (sha256 `f32ac6c9…`).
  - **Verified:** new `scripts/check-book-paytable.mjs` (`pnpm check:book-paytable`, now in `pnpm check:rgs`) — no table ≡ captured table (declared + dealt); a changed table is what is declared AND what line wins and the expanding special pay; fractional multipliers pay whole cents with the floor exercised; the unpriced-special edge case degrades without a NaN. `pnpm check:rgs` green; `svelte-check` shows no errors in the touched launcher files.
  - **Ships with a `services/test-server` redeploy on Railway** (the mock is baked into its image) plus the launcher deploy from `main` (the contract). Either order is safe: until both are live, Borut keeps dealing the identical captured table. The first spin after the contract changes rebuilds the game's mock, which drops any open round (balances carry), as for every other contract change.
- 2026-09-28 — **Book of Borut remake's authored paytable now matches its server** — the Blocked item "the info page and the server disagree on nine of ten paytable rows" (raised earlier the same day) is cleared and removed: re-measured from R2, every line row in `/config` equals the server's table, so the boot warning should have nothing left to name (not re-checked in a browser).

- 2026-09-28 — **the operator's declared paytable is read at boot and compared with the one the game shows.** The info page is built from Invisible Game Config (plus a synthesized scatter row), never from the server, so a partner re-pricing their math would have left the game quoting one paytable while paying another, silently. Now:

  - **Facade:** `readDeclaredPaytable` (`rgs-translator-eagaming/src/paytable.ts`) reads the three wire shapes seen — `{line, scatter}` groups (live Book wire), symbol-keyed `{occurs, pay}` (our lines mock), a flat entry array — into the `{on:{occurs,of,mode},pay}` shape the info page uses; `publishServerConfig` adds it to `__IE_SERVER_CONFIG__` with names mapped to engine symbols. `Play4FunConfigContext.paytable` was typed as the mock's shape only; it is now `unknown`, read only through that function.
  - **Compare:** `comparePaytables` / `describePaytableDrift` (`game-config/src/serverPaytable.ts`, node-loadable) diff by symbol + mode class + count: `differs`, `unshown` (the server prices a dealt symbol the player never sees), `undeclared` (the player is quoted a row the server does not price — only when the server declared rows of that mode, so our lines mock's unannounced scatter table is not flagged on every game). A count one side pays and the other does not is a `differs`. Every mode but `scatter` is one class (the info page labels ways/cluster rows `line`); a mode-less row is `scatter` for a `symbolsPay.scatter` symbol. Malformed rows are skipped, never thrown on — this runs at boot in every online game.
  - **Warn, never fix:** `warnOnServerPaytableMismatch(paytable())` runs once per boot from `Game.svelte`, right after the grid check. A server that declares no paytable leaves it off (parity). `node scripts/verify-server-paytable.mts` — 21 checks.
  - **Verified live-locally:** `apps/lines` against `scripts/mock-rgs-server-book.mjs` boots normally and logs the nine-row warning above; the scatter row, which agrees, is not listed. Against the plain lines mock it logs 7 rows. **Local dev of the bundled template therefore always warns**, truthfully: the template quotes placeholder prices neither mock pays. Online lines-protocol test-server games stay quiet, since that mock is fed each project's own table (`symbolPaytable`); the book mock is not, which is how the Borut remake drifted.

- 2026-09-28 — **The engine-game fixtures gate CI** (`pnpm check:engine-game`, a new step in `lint.yml`). `scripts/check-engine-game-fixtures.mjs` discovers every `packages/engine-game/fixtures/*.fixture.ts` and runs each exactly as its header documents (`node --experimental-strip-types <file>`, its own process, a 120s cap), failing the job on any red one — and refusing to pass on an empty directory, which would otherwise be a silent pass. Discovered rather than listed, so a new fixture is gated without touching the workflow. Motivated by the entry below: nothing ran `winTapLand`, so a stale marker sat red on `main` for 12 days. Mutation-checked: re-breaking `Game.svelte`'s flag publication turns the gate red, naming `winTapLand.fixture.ts`. Still ungated: the 21 `verify-*` guards (see the 2026-09-18 entry in [engine-history](engine-history.md)).

- 2026-09-28 — **`winTapLand.fixture.ts` had been red on `main` since #692 — a stale source marker, not a regression.** Its "flow-holds flag is published from the shown-container ∩ awaitTargets test" check grepped `Game.svelte` for `winState.flowHoldsPresentation = flowHeld`, the local `#498` introduced. `#692` moved the celebration-lock rule into the pure `apps/lines/src/game/celebrationLock.ts` (`resolveCelebrationLock`) with the held clause copied verbatim — `flowV2DrivesScreens && activeScreenIds.some((id) => winAwaitTargets.has(id))`, still without the coded `bigWin` id — and the same `Game.svelte` effect now publishes `lock.flowHoldsPresentation`. The check now asserts both homes: the effect publishes the lock's field, and the lock computes it as the ∩ test alone. Mutation-tested each half (fold `bigWin` into the clause / publish `lock.win` / bypass `resolveCelebrationLock` ⇒ red). Fixture-only; no runtime change.

- 2026-09-28 — **The shared-engine extraction's last two modules land: every game type now plays its round through `engine-game`.** The book-event contract (`bookEvents.ts` — what the engine reads off a book, registered by the game through `BookEventRegistry`) and the play pipeline (`createPlayBook()` — `playBookEvent`/`playBookEvents`/`playBet`/`convertTorResumableBet`). `apps/lines/src/game/utils.ts` is now a composition root. Behaviour-neutral by construction and by measurement; detail and gates under Open item 1 (**A7**). **Shipped and verified live** (#802, `f6d522ac`): the auto `Runtime release` run went green and stamped `release.json` released at `f6d522a`; `bookofborutremake` served the new `bundle.B5fq7a03.js` only after one extra `POST /refresh` (the first hydrate was still running — the served index kept the previous `CMGu4klg` for ~5 min), then booted on its live mock and a spin settled correctly (balance, win meter, resting replay, spin re-arm) with no console errors.
- 2026-09-28 — **a round left open when the game starts is finished, not abandoned — the last piece of the reconnect story.** Until now the boot ignored the `resume` contract the partner's `config` event carries, so a round the previous session left open (a tab closed between `bet+play` and `collect`, or inside the ~1 s a bought feature takes to settle) was simply left there: the next spin started a fresh round beside it, the player never saw the outcome they paid for, a base win sat uncredited until someone collected it, and the HUD showed a wallet the server did not hold. Read off the partner's own client (`processResumeData` / `getResumeActions`) and built the same way — see `docs/reference/play4fun-protocol.md` § "What we built":
  - **`requestAuthenticate`** reads `resume: true` + the stored `actions` off the `config` event and the round's id off `platform.gameRound`, binds that `gid`, and re-posts the stored actions from `seq=0` in the groups they were first sent (each ending at a player-driven action). Every position is occupied, so the server REPLAYS what it dealt — no second stake, no re-dealt board. A feature cut off between free spins is then played out live and collected; the round goes to the engine as an `active` round, which the existing Stake-style `resumeBet` path presents from its first event and ends through `requestEndRound` (the base win's `collect`). Always resumed on the BASE mode, because the resume machine — unlike a fresh bet — never drops a bought mode back, and a resumed buy would otherwise re-buy on the next spin. **The replay must land in the round it was aimed at:** a response naming any other `gameRound` means the server took the re-posted `bet` as a NEW stake, and the resume stops with a `console.error` rather than present a second round. Any failure — refused step, dropped request, not replayed — abandons cleanly: no round, the `gid` released, and the balance RE-READ (an unreplayed `bet` has already moved it). A dropped request costs the resume, never the boot.
  - **`requestBet`'s round-driving is now shared** (`playOutRound` + `settleRound`) rather than copied. Deliberate differences from the old inline loop: it ends on a `gameEnd` AFTER the last `enterBonus` (so a base-spin `gameEnd` ahead of the bonus can never end the free spins early), and the round's win is its LAST `gameEnd`, as `translateBetResponse` already paid it. **A refused free spin no longer zeroes the HUD** — the error envelope (empty `platform`) used to become the round's last response, settling it on a balance of 0, and a `collect` was then posted into the refusal; now driving stops, and the round stays open for `requestEndRound` to collect.
  - **Also fixed, found by the fixture's mutation run:** the boot's response auto-bound any open round's `gid` and nothing released it, so `requestBalance` — which stands down mid-round — skipped every cashier-deposit poll until the next spin. Every boot that resumes nothing now releases it.
  - **Book mock** (`scripts/mock-rgs-server-book.mjs`): stores every action at its `seq` position, reports an open round on `config` (`actions` + `resume` + `platform.gameRound`), replays an occupied position under the round's `gid`, answers an explicit `config` action, and gains `AUTO_COLLECT=0` / `autoCollect: false` — the partner's rule that a winning base round stays open until `collect`. Default is still auto-collect, so every existing gate is unchanged; but the test server's mock now also REPORTS an open round and replays it, so a reload inside a feature's ~1 s settle window resumes there once the test server redeploys.
  - **Verified:** new `packages/rgs-translator-eagaming/resume.fixture.ts` — 5 claims / 55 checks over the real facade and the real mock, a reload simulated by a fresh facade instance, now in CI as `pnpm check:resume` (part of `check:rgs` — the first facade fixture CI runs). Mutation-tested, every guard red on its own: detection off → 18; replay as one request → 3; no round-id check → 4; no catch → 4; no final `gid` release → 8; the old refusal handling → 2. Reviewed by `code-reviewer` (no double-charge / double-collect / seq finding; its robustness items are the guards above). In the browser on `apps/lines` (`lines-sound-verify`, playtest **S7**): a base win and a 100× buy cut off after two free spins were both presented, collected, and landed on the mock's balance to the cent ($5,119.00 = 511900; $5,403.00 = 540300), wire walk `0:bet+play · 2 · 3` (replay) `· 4…11:play · 12:collect`; the next spin was a fresh $1 round. All existing facade fixtures, `verify-buy-cost`, `check-freespin-protocol`, `smoke-facade` and `check-balance-flow` (both mocks, plus the book mock in `AUTO_COLLECT=0`) green; `apps/lines` svelte-check COMPLETED with its 193 pre-existing errors, none in touched files.
  - **⚠️ Owed before a PARTNER delivery: one live check on the 2-complex node.** That a re-posted `bet` under its `gid` is REPLAYED (not charged again) is the partner client's contract, proven here only against our mock. Leave a base win open with a raw `bet+play`, reload, and confirm the balance does not move during the replay. If it does, the round-id guard catches it and reports it — but only after the stake was taken.
  - **LIVE (2026-09-28).** Runtime release for `9d147aff` succeeded, and the current R2 stamp `test_server/_runtime/lines/release.json` is `released` at `f6d522a` (#802, which contains it). The test server deployed from the same merge (`Invisible-test-Server — Success - games.invisiblewall.org`) and answers the new mock: an explicit `config` action is answered (the old mock refused it), and a round left open reports `resume: true` + `actions` on boot. End to end on `games.invisiblewall.org/bookofborutremake`, a buy left open on a throwaway session was resumed by the released runtime — boot, `[bet, play]` replayed at `seq=0` under its `gid`, free spins `2…11`, `collect` at `12` — and the server closed the round and credited the win (499900 → 523000). The on-screen presentation was not judged live: a hand-built URL has no launcher `k` token, so the game drew its bundled fallback layout; it was verified locally on `apps/lines` instead.
  - **Not built:** the full replay queue for a round that waits on player input mid-round (a pick, a gamble).

- 2026-09-28 — **The slam press has a real sound of its own.** `sfx_btn_stop` pointed at the same sprite region as `sfx_btn_general` — the ordinary UI click — since the key was introduced (2026-07-20, open item 5). It now has a purpose-made 300 ms cue: a band-limited noise click for the contact, a pitch-dropping thump (380 → 150 Hz) for the brake, and a short inharmonic latch ring (540/1240/1873/2957 Hz) 18 ms in for the catch. It is SYNTHESISED and seeded, so `scripts/author-sfx-btn-stop.mjs` is its source — no recording or licence to track (`--wav out.wav` renders it alone for audition). Levels are matched to its neighbours: peak −9.5 dBFS (`sfx_btn_general` −10.4, `sfx_btn_spin` −9.5), energy concentrated in 150 Hz–1.5 kHz so it reads on a phone speaker (the first render put nearly all of it below 150 Hz, where a phone plays nothing).
  - **The sprite was APPENDED to, not re-encoded.** Decoding the 406 s sprite and encoding it again at its own settings measured ~20 dB SNR against what shipped (ogg 19.5 dB, mp3 21.7 dB) — a generation of loss on every sound in the game to add one. The script encodes the cue alone with the sprite's exact settings (libvorbis 96k, aac 80k, libmp3lame 96k, ac3 96k) and joins it on with an ffmpeg concat STREAM COPY, then decodes the result and requires the old sprite back sample-for-sample on both channels (it does, in all four). Re-run against the stand-in files it reproduces the shipped m4a/mp3/ac3 byte-for-byte; the ogg differs only in the muxer's random stream serial and decodes identically.
  - **Two traps a stream copy hides.** (1) m4a: the concat drops the first file's 1024-sample AAC priming edit list, so the WHOLE sprite decoded 23 ms late — every region shifted. `-copyts` keeps it. (2) ogg: ffmpeg's vorbis extradata includes the comment header, so it differs on nothing but the encoder's vendor string; the guard compares the identification + setup headers, which are what the appended packets decode against.
  - **Aligned per container.** Each container shifts an appended stream by its own amount (encoder delay, priming, frame padding at the join — measured +21 to +47 ms), so the lead-in is corrected per container until the cue lands on the same sample; ac3 keeps its pre-existing +256-sample skew so it treats the new region like every other. Region `[407000, 300]` — one second past the sprite's old end, which gives ac3's overhanging last frame room.
  - **Verified in Chromium's own decoders** (`decodeAudioData`, served from `apps/lines/static`): ogg/m4a/mp3 all 408.3 s, the cue's onset 4–6 samples into its region, peak −9.4 to −10.2 dBFS, true silence either side; existing regions land on the same sample as before in every container (`sfx_btn_spin` +80, `sfx_btn_general` +34, `tumble_win_5` +3). ac3 does not decode in Chromium at all — unchanged, pre-existing. The five `Sound.svelte` comments that called the region a stand-in were corrected; no code changed.
  - **Reach:** the `lines` runtime release fires on `apps/lines/**`, so online games get the cue on merge. Standalone game repos keep the `static/` they were scaffolded with (`new-game.mjs` seeds it once and nothing re-syncs it), so an existing standalone build plays the old region until its `static/assets/audio/` is refreshed from `apps/lines`.

- 2026-09-28 — **the server's bet ladder and the operator's jurisdiction reach the player at last.** Both halves had been built — the facade has derived `betLevels`/`defaultBetLevel` from `betOptions × betMultipliers` since 2026-09-16 and read the host's jurisdiction flags since 2026-09-17 — and neither was connected. Three breaks, each silent:

  - **The facade discarded every operator flag.** `...hostJurisdiction()` was spread BEFORE the hardcoded defaults, so `disabledTurbo: false` etc. overwrote whatever the operator stated. It now comes last. `allowAutoplay` joins `enableTurbo` / `allowOutcomeBuy` / `showTheoreticalPayback`. `disabledBuyFeature` is no longer invented as `true` for a server with no bet table (both our mocks): no table declares nothing, one option declares nothing to buy.
  - **The engine read none of it.** `Authenticate` assigned `config.jurisdiction` and only `disabledFullscreen` was ever consumed; `defaultBetLevel` was never read, so every game opened on $1 whatever the operator's `initialBetMultiplierIndex`. Now: `setJurisdiction` (state-shared) merges the block onto defaults (an RGS that sent none used to leave it `undefined`) and LOCKS turbo / autoplay (+ hold-Space, which is autoplay by another input) off via `lockUiFeatures` — kept apart from `setUiFeatures` so the game's authored settings, which load AFTER authenticate, cannot lift a licence lock. `forbidTurbo` closes the back doors (hold-Space and the flow's turbo action both call `updateIsTurbo`). The opening bet is `defaultBetLevel` when it is a rung the ladder offers; a resumed round still wins.
  - **The buy feature.** `buildBetModeMeta` drops every `buy` mode (antes stay) when `disabledBuyFeature`. The buy button had no gate at all, so it would have opened an empty menu: new `stateMetaDerived.hasFeatureBetModes()` backs a `buyFeature` visibility source on `HUD_BUTTON_ACTION_MAP` (new/fallback HUDs hide it), the coded `UIDefault` wrap, and the `buyBonus` action's `disabled` (so an already-authored HUD greys it out).
  - **Parity:** with no embed page nothing restricts, the placeholder ladder's default is still $1, and the buy menu is unchanged. One visible difference on every game: a project whose menu offers only the base bet no longer shows a buy button that opened an empty modal.
  - The partner README (`build-delivery.mjs`) no longer promises `showTheoreticalPayback: true` "displays RTP" — it arrives as `displayRTP`, but there is no RTP readout to switch on. Also still open: `minNormalBet`/`maxNormalBet`, whose units are unconfirmed, so nothing clamps the ladder.
  - Verified: new `packages/rgs-translator-eagaming/authenticate.fixture.ts` (5 claims / 10 checks over the real facade; 5 go red on the old spread order) and `scripts/verify-jurisdiction-state.mjs` (4 claims / 9 checks over the REAL `.svelte.ts` modules, compiled by a load hook through `compileModule`); `verify-hud-fallback` gained the buy-bonus gate; host/profile/select/betOptions/seq fixtures, `verify-buy-cost`, `check:stake`, `check:undefined-names` green; `svelte-check apps/lines` COMPLETED with no error on any changed line. **Live** against the book mock with a same-origin operator page iframing the game: restricted → only MENU/BET/−/+, bet opens at $0.40 (10 credits × M=4), menu = BASE only while the server offers a 100× buy; unrestricted operator → BUY BONUS/AUTO SPIN/TURBO back, still $0.40; no operator page → $1.00 and every button, as before. **LIVE 2026-09-28** — merged as #798 (`75908e5a`); its runtime release succeeded and `bookofborutremake` serves the new bundle (`bundle.CTkx-L9O.js`, ~9 min after the release while the test server re-hydrated). Booted live on the shared runtime: $5,000.00 balance, $1.00 opening bet, buy bonus / auto spin / turbo all present, menu BASE + the 100× buy — unchanged, as expected with no operator page.

- 2026-09-24 — **a delivery now STRIPS what the running game never loads, instead of tolerating it.** Third pass at the same problem, and the first two are the lesson. A guard refusing `.ts` blocked a real `bookofborutremake` delivery over 28 `assets/**/index.ts` manifests; exempting `assets/` stopped the error and **left the files in the zip** — solving the error instead of the problem. The owner's rule is the right frame: _nothing that doesn't go into the final game should deliver_. So `build-delivery.mjs` removes them: `assets/**/*.ts` (R2-mirror bundle manifests the build COMPILES into `bundle.js` — a browser cannot execute a `.ts`), plus `favicon.svg` and `loader.gif`, which are reachable only from an `index.html` of ours and a delivery has none (the partner's page owns the head; the splash is `BootSplashSequence` off `deploy/_boot/`). Both were checked as **0 references in the real built bundle**, not assumed. The guard stays as a backstop and is now strict everywhere with no `assets/` exemption, since a `.ts` left anywhere after the strip is nobody's intent. Every strip is reported in the summary and listed in `--json` — a silent delete is how a file that did matter goes missing with nothing pointing back here. **Verified against a copy of the real 371-file delivery:** 371 → 341 files, 30 stripped (0.1 MB), and every runtime class identical (ktx2 22, webp 67, atlas 75, json 153, mp3 2, xml 8, png 7); the zip carries no `.ts`, `favicon.svg`, `loader.gif`, `.map` or `.env`, `embed.html` still at the root, all CRCs valid.
- 2026-09-24 — **the source guard shipped too broad and blocked a real delivery within the hour.** `build-delivery.mjs` refused `bookofborutremake` over 28 `assets/**/index.ts` files. Those are not strays: `assets/` is the R2 mirror `pull:assets` writes, every bundle in it carries an `index.ts` manifest (`createAsset({img, rawAtlas, spines})`) that the build COMPILES, and they reach the output only because `static/` is copied wholesale. **The guard had been verified against a fixture whose `assets/` held one PNG** — a synthetic tree that did not resemble a delivery, which is the whole lesson: a guard is only as good as the tree it was tested on. Now two lists — `.ts`/`.tsx`/ `.svelte` are refused OUTSIDE `assets/`, while `.map` and `.env` are refused **everywhere including** `assets/`, since neither has any business in an asset bundle and a sourcemap is the whole of our source wherever it lands. Re-verified against the REAL 370-file delivery that failed (28 manifests now exempt, nothing flagged) plus four planted cases: a manifest under `assets/` passes; a `game-config.ts` at the root, a `.map` INSIDE `assets/spines/symbols/`, and an `assets/.env` each fail by name.
- 2026-09-24 — **the Borut repo's dead scaffold `src/` is gone, and a delivery now REFUSES to carry source.** A game repo has had no application source since `config-svelte` started pointing `kit.files` at the engine's `apps/lines/src`, and the engine has been printing a NOTE on every build saying so and telling us to `git rm -r src`. Nobody had, and it was not merely untidy: the dead `src/routes/+layout.svelte` still rendered `LoaderStakeEngine` off `stake-engine-loader.gif`, which is exactly what made that gif look load-bearing when it was removed — **dead code that reads as live is worse than no code**, and it produced a wrong answer in this session. Nothing wrote to it that mattered either: `bake-editor-doc.mjs` takes only the FILE NAME from `--dest` for a standalone game and resolves the directory from `appSrcDir()`, so the baked bundle had been landing in the engine's src all along. 96 files deleted; `src/game/config.ts` kept as `docs/game-config.reference.ts` with a header saying it is frozen reference — it is the readable record of the Play4Fun captures (paytable, the ten paylines mapped to the server's `availablePayLines` indices, the two bet modes with the observed buy price), and `docs/` cannot reach a build because only `static/` is copied. The `lint` script went too: it was **already broken** (eslint 9 rejects that repo's `.eslintrc.cjs` outright) and with no source there is nothing to lint. **The general guard:** `build-delivery.mjs` now throws if the delivery folder holds `.ts`, `.tsx`, `.svelte`, `.map` or `.env`. `static/` is copied wholesale, so a stray file dropped there reaches the partner's CDN with nothing in between to notice, and `.map` is the likeliest and worst — a sourcemap is the whole of our source, disabled only for a non-dev build. Verified both ways: a clean delivery passes, and a planted `game-config.ts` plus a nested `.map` fail with both paths named and **no zip written**.
- 2026-09-24 — **the partner's `embed.html` must NOT ride in the CDN folder, and a live probe of their node settled three other things.** Shipping their template inside the delivery folder was wrong and the owner caught it: that folder is uploaded to the CDN wholesale, a CDN does not execute `<?js ?>`, and the bytes it would serve are the partner's OWN server-side source — `GsHelper.getSession`, `Redis.getObjectById('casino', …)`, `APIHelper.getGameAndCheckIfItIsEnabledForCasino` and the admin `launch` branch calling `Session.create` — publicly fetchable at a guessable URL. `zipDir` grew an `extra` option so the page rides at the ARCHIVE ROOT, outside `{alias}/`, and the unzip states the split by its shape: `embed.html` for their application server, `{alias}/` for the CDN. **The live node confirmed where it really goes:** `create_session` returns `game_url: https://gs.2-complex.science/webnode/views/eanew/embed.html?sid=…` — their app server, not the CDN — which also confirms the filename. **Two more from the same probe.** `game_api` is `/webnode/engine` with NO `.js`, so the `.js` in their written brief is only the direct G-WAN URL for hand-poking; their template's `service` (`RequestController.getBaseUrl()+'/engine'`) is what a delivery actually uses. And their `config` carries **all six** keys we read, closing the `betMultipliers` gap: `[1,2,3,…,100,200]` with `initialBetMultiplierIndex: 3` (= M 4, the rung picked earlier from the captured 0.40 stake) and `denom: 0.01`. **Stake identity verified live:** `[{bet,[0,4]},{play,null}]` → 200, `bet.context.total: 80` = `betOptions[0]` (20) × M (4), balance −80 exactly, round opened and closed with `collect`. **Two findings that are NOT packaging.** Their node declares `betOptions: [20,25,2000]` (base/ante/buy per their brief) but `betOptionsName` is **undefined**, and `betOptionIndexFor` matches BY NAME — so with no names a non-base mode returns null and falls back to the legacy encoding. Borut declares `betModes: {base, bonus}`, so **its buy bet would not resolve to option index 2** against a server that names nothing; base spins are unaffected. And game 1 is Stargate (6×5, 20 lines, `tumbleIdx` — Gates of Olympus math), so there is no Book-of game on that node to play a Borut delivery against: end-to-end play remains unproven, and only the packaging, page name, endpoint, config contract and wire format are verified. Separately, `bookofborut`'s `static/stake-engine-loader.gif` was deleted (1.27 MB of a vendor's brand, a splash players would see); its only reference is that repo's `src/routes/+layout.svelte`, which is **not compiled** — `config-svelte` points a game repo's `kit.files.routes` at the engine's `apps/lines/src/routes`, and that dead layout also imports `LoaderStakeEngine`/`LoaderExample`, neither of which the engine exports any more.
- 2026-09-24 — **a delivery ships the PARTNER'S embed page with our game swapped in for theirs, and no HTML of our own.** The zip had no `.html` at all, which was correct for the contract as written (`EMBED.md` said their page includes `game.js`) but not for what the partner wanted. Two wrong turns before the right one, both worth recording because the reasoning keeps re-surfacing: a generated standalone page named `example.html` (so a CDN could never serve it as the folder index), then the same page renamed `index.html` when the owner pointed out their server composes a path into this folder. **Both were wrong the same way — we were inventing a page the partner already has.** Emanuele then supplied the real one: a G-WAN template with `<?js ?>` blocks, Redis session lookups, `gwan.getArg`, an adapter include and a tournament bundle. A delivery now ships THAT file with our game in place of theirs, vendored at `scripts/templates/embed.html` and **copied verbatim, never generated** — every value a delivery could vary is already a server-side expression in it (`<?=baseUrl?>`, `<?=gameAlias?>`, the `config` their RGS composes), so it is byte-identical for every game and profile, and generating it could only drift from the file they run. **Three edits, each marked `INVISIBLE ENGINE:`:** a `<div id="game">` beside their `<canvas id="GameCanvas">`; `BaseGameLoader.InitGame(params, "Slot", "Hyper")` removed; and their `<script src=…/shared/play4fun-js-min.js>` replaced by `<script src="<?=baseUrl?><?=gameAlias?>/game.js">`. `diff` against their original shows nothing else moves. **The div was a live mismatch, not decoration:** `build-embed.mjs` does `getElementById('game') || document.body`, and their page has no `#game` — we would have silently mounted into `<body>`. Their `<canvas>` is left in place because the adapter and tournament scripts may reference it. **Two things their file confirmed we had right:** `GameSettings` is `{token, service, config}`, and `service` carries no leading slash (`RequestController.getBaseUrl()+'/engine'`), which `hostServicePath()` already assumed. `params` is otherwise untouched — they set twelve fields and we read one. The six `config` keys we consume moved into `EMBED.md` as a table when the generated page went away, so that knowledge did not go with it. **No `index.html` ships:** the SvelteKit shell is still deleted and nothing replaces it, since a second page setting a placeholder session was the one most likely to be served by accident. **Verified by rendering their template the way G-WAN would** (strip `<?js ?>`, substitute `<?= ?>`) and serving the real delivery folder: zero leftover server tags, our div present and 1024×700, their canvas still there, `BaseGameLoader`/`baseScriptLoaded` both gone, `params` carrying all twelve fields with `token`/`service` correct, and `/` → `game.js` → stylesheet → bundle all 200. Every 404 was one of THEIR assets the harness does not host (jquery, localize, clock, tournament bundle) — none ours.
- 2026-09-23 — **The Buy Feature button was missing on phones, and only on phones, since #179.** Found by loading the re-baked remake with `?quality=low` — the tier that exists for iPhones and therefore the one nobody looks at on a desktop. Console: `Failed to load …/editor-art/R_BuyBonus/rigtext-15193b22ae66e366.png: 404` then `Rig: key "R_BuyBonus" is not found in loadedAssets`, i.e. one missing page fails the WHOLE bundle. Same for `R_Cinematic2`. **The mechanism, which is worth knowing because it hides so well:** `rewriteAtlasForKtx2` is handed the ORIGINAL `atlasText` and swaps only the pages that earned a `.ktx2` twin; a page under `MIN_ENCODE_PIXELS` (1 Mpix) earns none and kept its ORIGINAL name — a bundle-relative filename — while `PageStore` had long since moved that page into `_pages/`. The WebP atlas rewrites EVERY page through `webpByPage`, so the uncompressed tier resolved fine and looked perfect. Proven by diffing the two variants of one rig: WebP had `../../_pages/da2df…webp` + `../../_pages/31adb…webp`; KTX2 had `../../_pages/da2df…ktx2` + a bare `rigtext-15193b22ae66e366.png`. Any rig mixing a big page with a small one was affected, and a Rigger text page (here 990×96) is the common small one. **Fixed** by giving `rewriteAtlasForKtx2` the `webpByPage` map so a twin-less page falls back to the SHARED `_pages/` ref, and only to its original name when the bundle was never deduped (no `pageStore` — `bootSplashExport`, where pages really do sit beside the atlas). Coords untouched on that path: the WebP page is full resolution, so `sx`/`sy` stay 1. Guarded as claim 8 of `pnpm check:page-store` (now 21 checks) — **verified to FAIL against the old line and pass against the new one**, rather than merely added. Note this was NOT caused by the same-day page re-encode: that commit does not touch `rig.ts`, and a pre-dedup name was equally wrong when the shared page was a `.png`. **Shipped and VERIFIED LIVE** (#778).
- 2026-09-23 — **a PNG atlas page costs ~3× its WebP for no visual gain, and ten of them were riding in the remake.** Owner reported the online build had gone 42 MB → 70 MB and asked why the `?quality` tiers downloaded the same. Both answers came from MEASURING the live remake rather than reading the pipeline, and the first theory (the new KTX2 twins) was **wrong** — worth remembering, because the measurement was non-obvious to get. In `runtime=1` mode the art is fetched **from `app.invisiblewall.org/api/deploy/f/…` inside a Web Worker**: worker fetches never appear in main-frame `performance.getEntriesByType('resource')`, and the responses are cross-origin with no `Timing-Allow-Origin`, so they report `transferSize: 0`. DevTools showed 70 MB while the page's own API showed ~5 MB; the way through was to resolve each sheet's `meta.image` / each `.atlas` page line against the deploy API and fetch them. Result: **59.6 MB of texture pages** (14 WebP = 39.3 MB, **10 PNG = 20.3 MB**) + 10.5 MB audio + a 2.9 MB single-file document. The tiers were never identical either — `quality=low` is 43.9 MB (21 `.ktx2`, transcoding to `bc7-rgba-unorm`) against 59.6 MB on high; they only looked alike because the other ~13 MB is constant. **The PNGs were the anomaly, not the quality bar** — every other page was already lossy WebP, and `PageStore` ships a page in whatever format the packer emitted (`copyObject`, verbatim). `ENV.PAGE_WEBP` (ON by default) now re-encodes non-WebP pages as they enter `_pages/`: **20.3 MB → 6.9 MB, −66%**, dimensions untouched so no atlas/sheet coordinate rescale is involved. **The encoder setting is the part to not "simplify" later:** plain lossy WebP is much smaller (q90 → 3.6 MB) and is WRONG here — on the UI sheet it moved **51,588 fully-opaque pixels by more than 20/255**, worst case 92, i.e. visible banding inside buttons and title art rather than merely softened alpha edges; and raising quality does not buy it back (q90→q98 gained 0.9 dB for 40% more bytes, because the error is structural, not quantization). `nearLossless: 40` holds the worst opaque error to **4/255** (42.6 dB) and keeps most of the win. Migration is free: the shipped name is derived from the TARGET format, so an already-deployed project's `<hash>.png` misses the content cache once, re-encodes, and the stale `.png` falls out of `written` and is pruned — but that means it needs a **re-bake + pull + republish + Reconcile**, not just a launcher deploy. Costs ~1–7 s/page once per content hash, so the first assemble after enabling pays for every page at once (`gotcha_runtime_assemble_outruns_client_timeout` — run the bake before serving). `PAGE_WEBP=0` reverts to verbatim. The boot splash keeps its own PNG on purpose — `bootSplashExport` deliberately avoids `PageStore` so `_boot/` stays outside that prune, and it is 0.06 MB. **Shipped and VERIFIED LIVE** (#775, `d3f97cef`): deployed, re-baked, and re-measured through the same endpoint as the baseline — **59.45 MB → 46.13 MB of pages, 23 WebP and zero PNG**, with the remake's total (pages + audio) going **66.30 MB → 49.55 MB**. Title screen, board, UI bar and gold gradients all render clean on the uncompressed tier with no console errors, and all KTX2 twins survived the re-export (9/9 + 14/14 + 1/1 + 14/14). The one-time encode cost behaved as predicted and then vanished: first assemble 80.6 s (HTTP 200, inside the 90 s budget), second **29.0 s**, with `art` 59661→22218 ms and `sounds` 6233→684 ms.
- 2026-09-21 — **the RGS owns the board's size; the project owns only what the RGS does not state.** Phase 7 ([invisible-game-config](../design/invisible-game-config.md)) made paylines and the in-play set server-authoritative and stopped there: the declared `window` was captured but reached only the cosmetic spin blur and a console error. So against a real RGS — authoritative by design, and never going to follow our Invisible Game Config — the client could draw one board while the math scored another, and all it could do was shout. `boardDimensions()` now follows the declared window. **The split, and why it is not "read `window` and be done":** a window may be a RECTANGLE (`{reels, rows}`), with no way to say "column 0 shows three". So the BOUNDING BOX is the server's, always; the per-column STEP is the server's `rowsPerReel` when it declares one — it is on the wire (`Play4FunConfigContext['window']`) and the facade already clamps each dealt column with it, so it is strictly better information than anything authored — and when the server declares NO step it is dealing `rows` to EVERY column, so an authored step is dropped **always**, not merely when the box disagrees. A matching box is exactly where that is easiest to miss: it looks like agreement while hiding a scored cell in every short column, which is the divergence [stepped-grid](../design/stepped-grid.md) exists to remove. Drawing the full rectangle can look wrong; hiding a paid cell IS wrong. **The window is LATCHED once at boot** (`captureServerGrid`) rather than read live: `__IE_SERVER_CONFIG__` is a plain global with no Svelte dependency, so a hot accessor reading it per call could change value with nothing invalidating the `$derived`s built on it — the mask sized for one grid while the seats used another. Latched, the grid has exactly one transition, at a moment `Game.svelte` picks, before first paint. It returns whether the shape changed and the reels are rebuilt only then — **unconditionally, on both paths**, because `stateGame.board` is BUILT once at module init and a baked bundle never enters the runtime branch that already rebuilt it. `activeWaysCount()`/`getNumRows()` moved to the resolved grid too, or they would price a spin and size the paytable against a board the game is not drawing. `warnOnServerGridMismatch` was rewritten rather than removed — under the new rule the resolved grid follows the server by construction, so the old comparison was dead; it now compares the server against what the PROJECT authored and says the board was resized. Rules extracted to `packages/game-config/src/serverGrid.ts` beside `resolveGrid`, deliberately free of value imports so `node` can load it directly. New `scripts/verify-server-grid.mjs` (27), including a 72-combination sweep asserting **every column draws exactly what it was dealt**; `verify-stepped-grid.mjs` (236) still passes and svelte-check is unchanged at 193/61. Parity: with no declared window `activeGrid()` calls `resolveGrid(config)` — the identical call it always made. **Shipped and VERIFIED LIVE** (#760, `efb5d3ca`). Note the release model: `runtime-release.yml` triggers on a `main` push touching `apps/lines/**` or `packages/**`, so the merge published the shared bundle to EVERY online game on the `lines` runtime within seconds — an engine PR IS a deploy, not a staged change awaiting one. The standing check afterwards is that the new `THE SERVER WINS` line stays quiet; it firing means a project's authored grid disagrees with what its server declares and the board just changed shape under it. Two adjacent items left undone: `makeMock` drops the `grid` for `book`-protocol games (`createBookMock({ label })`), so any book game whose config is not 5×3 silently diverges; and `/config` has no UI to author a stepped grid.

- 2026-09-21 — **paint order on the board stopped being a function of when a cell happened to mount.** Two owner-reported symptoms on the live `test6` (stepped `5×[3,4,4,4,4]`, perspective authored, cascading) were ONE defect: `pixi-svelte`'s `addToParent` does `addChild` inside `onMount` and nothing ever re-derives the order, so a component's markup order fixes the stacking only of the children that mount TOGETHER — anything that unmounts and remounts is appended to the END of its parent and paints over every sibling until the parent is rebuilt. **Its signature is worth memorising: _right when it first appears, wrong after the first spin, right again after a reset or hide/unhide._** It bit at two scales. (a) **Board cells** — a cascade splices its refills ABOVE the survivors as NEW cells (`combineTumbleReel`), so the refilled top rows drew over the board; the perspective branch in `BoardBase` exists precisely to buy back-to-front painting and survived only until the first cascade step. Proven by reading the board container's real child order off `globalThis.__PIXI_APP__` on the live game — the last five children were all top-row cells, and a second capture a few spins later drifted differently, because the stacking encodes arrival history rather than board position. (b) **Layers inside a cell** — `layers` resolve per STATE, so a spin binding different layers unmounted them and an authored shadow came back in FRONT of its character. **Fixed** with a seat-derived `zIndex` per cell (`apps/lines/src/game/paintOrder.ts` — extracted from the component so the rule is testable without a renderer) in a band `(0, 0.5]` strictly between the ground layers at 0 (`BoardMask`, `BoardTiles`) and `BookVfx`'s foreground at +1; `StackedPicture` states its own `0.75` because it had been riding mount order above the symbols. Inside a cell, one **unconditional container per band** (the device the base art already used — "UNCONDITIONAL on purpose") plus a `zIndex` within a band, because a ripple and a shadow are both _behind_ layers and a wrapper alone would still let them swap. Sorting is safe on a band container because this component owns it outright, where a cell's own parent varies by mount site. **The rank arithmetic has no upper bound on purpose, and the first version got this wrong:** a cell's row is its index in `reelState.symbols`, which mid-roll becomes `[...targetSymbols, ...paddingSymbols, ...prevSymbols]` with the padding ACCUMULATING per reel, so a plain 5×3 board runs columns 16 deep on reel 0 and 40 on reel 4 — a `rows*2+2` budget was blown on every spin and columns spilled into each other's range, ordering every board WRONG, including flat non-cascading ones. `1 - 1/(row+3)` squashes any index into `[0.5, 1)`, so `reelIndex + depthOf(row)` is column-major for any strip length. New `scripts/verify-board-paint-order.mjs` (20) drives **real PixiJS Containers** through the mount sequence a spin performs and **reproduces both bugs** on the old shape before asserting the fix; `verify-symbol-seat.mjs` (274,644) still passes and svelte-check is unchanged at 193/61. Known bound, stated in code: under perspective a reel that is actually ROLLING ranks by strip index and sorts above the settled columns (perspective boards are not meant to roll — that is `swapInPlace`). **Shipped and VERIFIED LIVE** (#759, `b3170d82`) — owner-confirmed on `test6` after the automatic runtime release that the merge triggered. One caveat for anyone re-running the child-order probe: on a board that is stepped AND perspective the correct order is row-major by SEAT ROW, so a probe comparing against an `(x, y)` sort will report `DRIFTED` while the board is right.
- 2026-09-21 — **The real cause of "my art and config never load": the assemble is slower than the
  client will wait.** The 2026-09-18 entry in [engine-history](engine-history.md) fixed a real bug but not this one — the owner still
  saw it, and the console said why: `retry 1 in 1000ms (30s of budget left)` then `gave up after
90000ms and 2 attempts — last: signal timed out`. The **first attempt burned the whole 60s cap**,
  so this was never the fast 502 of a container swap; `/api/editor/runtime` was simply answering
  slower than the cap. Measured on `test6`: **83.6s / 97.5s / 92.8s** over three consecutive
  fetches, every one a healthy 200 with a complete 193 KB bundle. The budget (90s) was smaller than
  one assemble, so the game could only ever load when it caught a cached ~21s run — which is exactly
  what made it look intermittent. Cap → **150s**, budget → **210s**, `app.html` splash net → 240s.
  These are a symptom of exporting on the read path; see game-maker open item 6, now the top
  priority, which carries the measurements.
  - **The half-state was the reason it read as "missing art" rather than "failed fetch".** When the
    bundle times out, boot falls through to `/api/editor/doc` — which is CHEAP and succeeds — so the
    game renders the project's REAL layout with none of its assets: art, component defs, symbols,
    fonts and the authored config all ship exclusively in the runtime bundle, and `Game.svelte`
    gates the asset re-merge + `resetGameConfigCache()` on `isRuntimeBundleActive()`. `test6` drew
    its real 16-scene layout while logging `Sprite: key "invisible_wall/test6/…::TitleConcept" is
not found in loadedAssets`, `no component registered for id 'c_…'`, and a `symbols.W` warning
    from the **template** config — with no stale flag and no overlay, because that branch counted as
    success. A doc is not a game: it now marks stale + shows the dead-end overlay, and logs one
    `LAYOUT-ONLY BOOT` line naming every missing class so the asset errors below it are legible as
    consequences rather than causes.
  - A retry after a TIMEOUT now says "Still loading your project…" rather than "Reconnecting to the
    launcher…" — the launcher IS answering, just slowly, and the two waits should not look alike.
  - Verified against the live launcher and the real `test6` project: the bundle lands
    (`live runtime bundle ready for "test6"`), `__IE_RUNTIME_STALE__` is unset, no overlay, the
    project's own art renders, and **neither** `not found in loadedAssets` nor `no component
registered` appears — the two errors that flooded the failing boot.
