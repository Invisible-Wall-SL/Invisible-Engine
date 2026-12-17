# Game info pages — paytable, paylines and rules from the game's own config

> Status: [docs/status/game-config.md](../status/game-config.md) (content + `/config`), [docs/status/engine.md](../status/engine.md) (runtime), [docs/status/editor.md](../status/editor.md) (screens).
> Agents: `invisible-game-config` (model, generator, `/config`), `engine-pixi-svelte` (runtime),
> `invisible-components` (Scene Editor screens, sources), `invisible-localization` (harvest).

## 1. Why

The in-game info page (PAYTABLE button + INFO button) is one coded Pixi screen,
`components-ui-pixi` `InfoOverlay.svelte`, fed by `apps/lines/src/game/infoManifest.ts`.

- The **paytable** and **paylines** pages are generated from Game Config and are correct.
- The **rules** page is four fixed English blocks (`engine-layout` `UI_INFO_RULES`: WILD, SCATTER,
  PAYLINES & BET, MAX WIN) plus a few switched blocks. It describes a lines game whatever the kind
  ("Line wins pay left to right" on a ways, cluster or scatter game), says nothing of the free-spins
  award or retrigger, tumbles, Hold and Win, pots, bonus modes, buy feature or ante, and cannot hold
  more text: it divides the screen height by the block count and does not scroll.
- Nobody can author it: no tool edits the words, adds a section or a picture, or changes the font.

Owner's direction (2026-12-01): generate the content from the config, make it **editable in
`/config`**, make the pages **authorable as their own screens in the Scene Editor** (art, layout,
font), and **record every string in `/localization`**.

## 2. Model — one resolved content doc, three surfaces

```
GameConfigDoc ──resolveGameInfo(doc, ctx)──▶ GameInfo { sections[] }
     ▲  (generated from math + features)          │
     │                                            ├─▶ coded InfoOverlay (fallback, no screens authored)
 doc.info (sparse author overrides, /config)      ├─▶ Scene Editor info screens (repeater sources)
                                                  └─▶ /localization harvest (every string)
```

### 2.1 Resolved content (`game-config/src/gameInfo.ts`, node-loadable, dependency-free)

```ts
type GameInfoSectionKind = 'paytable' | 'paylines' | 'rules';
type GameInfoBlock = {
	id: string;              // stable: generated id ('wild', 'freeSpins.award', …) or 'custom-<n>'
	heading: string;         // source-as-key copy
	body: string;            // source-as-key copy, figures already inlined
	picture?: GameInfoPictureRef; pictureSize?; pictureSide?; // §7.1 (was `icon`, a symbol id)
	figure?: { value: string; unit?: string }; // only the pre-existing blocks (MAX WIN, RTP, …)
	generated: boolean;      // false for an author block
	original?: { heading: string; body: string }; // a reworded generated block's generated text
};
type GameInfoSection = {
	id: string;              // 'paytable' | 'paylines' | 'rules' | 'features' | 'custom-<n>'
	kind: GameInfoSectionKind;
	title: string;           // 'PAYTABLE', 'PAYLINES', 'GAME RULES', … (source-as-key)
	blocks: GameInfoBlock[]; // empty for paytable/paylines — those are drawn from the math
};
type GameInfo = { sections: GameInfoSection[]; theme: GameInfoTheme };
```

`figure` exists so the blocks the rules page already had (MAX WIN `5,000× BET`, RTP, BET RANGE,
CREDIT VALUE, a departing FREE SPINS trigger) keep their copy word for word and their figure beside
the heading, exactly as the coded rules page drew them before this module; every NEW block inlines
its figures.

`resolveGameInfo(doc, ctx)` is pure. `ctx` carries what only the runtime knows (operator gates:
`displayRTP`, `showBuyBonusPayback`, `showHighChancePayback`, `disabledBuyFeature`, bet range,
credit value, a number formatter, and the board's reconciled `waysCount`) so the SAME function runs
in `/config`'s preview, the harvest (with the most-permissive ctx, so every string that can appear is
harvested) and the game.

**Page order.** The default order is paytable → rules → the author's own rules pages
(`customSections`) → paylines (a lines game). PAYTABLE opens the paytable page; INFO opens every other
page **on its first** — by default GAME RULES `1 / 2`, then PAYLINES, as the coded overlay always
did. `info.order` reorders them, and INFO then opens on whatever the author put first.

### 2.2 The generator — per kind and per feature

Each block appears only when the config has the feature (read through the existing `resolve*`
helpers, never the raw fields). The table lists them by topic; the PAGE order keeps today's lines
page order so its blocks read as before: wild, expanding/growing wild, scatter, free spins (trigger,
award, retrigger), expanding symbol (+ reels), tumble, Hold and Win, pots, buy, ante, how wins pay
(+ line wins on lines, a total-bet block on the others), max win, RTPs and operator figures,
malfunction.

| Block id | When | Reads |
|---|---|---|
| `howWinsPay` | always | `resolveWinModel` — lines (left→right, adjacent, highest per line, line count), ways (ways count — `ctx.waysCount`, the runtime's `activeWaysCount()` on the RGS-reconciled grid, else the doc's `numRows` — adjacent from leftmost), cluster (`minCluster`, adjacency), scatter-pays (count anywhere) |
| `wild` | a wild is in play | `getSymbolsInPlay` + `special_properties`; the legacy "…winning lines" copy on a lines game, "…winning combinations" on the others |
| `expandingWilds` / `growingWild` | configured | `resolveExpandingWilds`, `resolveGrowingWild` |
| `scatter` | a scatter is in play | scatter row |
| `freeSpins` | free spins on | `resolveFreeSpins` — trigger count + symbol, award table (random range), retrigger table. An un-authored retrigger is the KIND's default (+5 lines, +10 Book-of, `freeSpinsDefaultsFor`) and the kind is not in the doc, so with an expanding symbol and no authored retrigger table (possibly an un-migrated Book-of game) the retrigger is not stated |
| `expandingSymbol` | Book-of special | `resolveExpandingSymbol` (+ `minReels`) |
| `cascade` | tumbles | `resolveCascade` |
| `holdAndWin` / `pots` / bonus modes | configured | `resolveGameModes`, `resolveBonusModes`, `resolveMeters` — respins, stickiness (`allCoins`: every coin stays; `collectorsOnly`: only collectors stay, the rest clears each respin), jackpots (`MINI 15×, MAJOR 50× the total bet`; with a progressive tier each fixed tier carries its own `× the total bet`) |
| `buyFeature` / `ante` | a buy / ante bet mode, not disabled | `resolveBetModes` (+ its price) |
| `betting` | always | bet per line × lines (lines), total bet (others) |
| `maxWin` | `maxWin > 0` | base mode `max_win` |
| `rtp`, `buyRtp`, `anteRtp`, `betRange`, `creditValue` | operator gate | `infoPageFigures` + operator figures (as today) |
| `malfunction` | always | the standard "Malfunction voids all pays and plays." |

Inlined figures are plain digits (`1024 ways`, `1.25×`), never the player's number format: the source
text IS the catalog key, so a locale-formatted number would make a key no catalog holds. Only a
figure beside a heading (`figure.value`) is formatted, and it is never translated.

**Figures are inlined into the copy** (`"3 or more SCATTER award 10 free spins."`), the way
`cardText` writes card rules — no `{placeholder}` ever reaches the i18n resolver (Lingui blanks one
it gets no value for; the bug the 2026-09-29 `figure` split fixed). The harvest reads the resolved
text, so every sentence the game can show is a row. A config change that alters a figure makes a new
sentence (a new row); that is correct — the old translation stated the old number.

**Counts only the runtime knows.** The game states the line count and the ways count of the board on
screen. The harvest adds a LINE WINS sentence for every line count the config can show
(`gameInfoLineCounts`: the base game's paylines and each lines spins mode's own). A count only the
server declares (`availablePayLines` differing from the config, a ways count from an RGS-reconciled
grid) is not in the config, so it cannot be harvested; that sentence shows untranslated until the
config states the same count.

The existing `UI_INFO_RULES` copy is kept as the generator's text for those blocks, so a lines game's
existing translations keep matching.

### 2.3 Author overrides (`GameConfigDoc.info`, sparse, Invisible-Engine extension)

```ts
type GameInfoConfig = {
	order?: string[];                                   // section ids, in page order
	sections?: Record<string, {
		hidden?: true;
		title?: string;
		blocks?: Record<string, {
			hidden?: true; heading?: string; body?: string; picture?; pictureSize?; pictureSide?; // §7.1
			basis?: string;                                // the generated text the reword was written against
		}>;
		blockOrder?: string[];
		custom?: { id: string; heading: string; body: string; picture?; pictureSize?; pictureSide? }[];
	}>;
	customSections?: { id: string; title: string }[];   // extra rules pages
	theme?: { fontFamily?: string; titleColor?: string; textColor?: string; accentColor?: string /* + §7.1 */ };
};
```

- Absent ⇒ the generated pages; `resolveGameInfo` of a doc without `info` reproduces today's page for
  a lines game (parity gate).
- **Overrides never change a figure.** An author may reword a generated block, but the `/config`
  panel shows the generated text beside it and flags an override whose generated text has since
  changed (the figure moved) — "stale override", the author re-reads it. The mechanism is `basis`:
  when `/config` saves a reword it stores `gameInfoBasis(generated block)` (`heading + '\n' + body`)
  beside it; the validator re-generates the block and warns when the two differ. Generated headings
  and bodies never depend on `ctx` (only on whether a block appears), so the basis does not either.
  A `basis` with no `heading`/`body` reword is dropped by the normalizer. Locked template items win:
  the paytable and paylines pages are not text-editable at all, only hidden/reordered/retitled.
- A hidden generated block that a regulator requires (`maxWin`, `rtp` under `displayRTP`,
  `malfunction`) cannot be hidden: the validator refuses it (so is hiding the `rules` page that holds
  them), and the resolver shows them regardless.
- Page and author-block ids: author pages and blocks are `custom-<name>`; the `paytable` /
  `paylines` overrides keep only `hidden` and `title` (the normalizer drops anything else).
- **Storage.** `normalizeGameConfigDoc` keeps `info` and `validateGameConfigDoc` reports
  `validateGameInfo`'s issues (both ship in every runtime, so this landed with Phase 2, the runtime
  change; Phase 1 carried the block in the launcher). `engine-layout`'s `UI_INFO_RULES` is built
  from `game-config`'s `LEGACY_INFO_COPY`, the one copy of that text.

## 3. `/config` — Game info section

A foldable `SectionCard` (rule 10) **Game info** with: the page list (reorder, hide, rename, add a
rules page); per page its blocks (generated text read-only beside an override box, hide, reorder,
icon picker from the symbol dictionary, ＋ custom block); the coded page's font and colours
(`info.theme`, font dropdown from the project's Font Maker fonts); a live preview of the resolved text
(same `resolveGameInfo`). Saves through the existing config save (ETag-conditional; the page has
no autosave). The font dropdown lists **web** fonts only: the coded page draws `<Text>`, which a
bitmap font cannot; info screens (§4) pick any font. A text field keeps what is typed and writes it
on change (blur / Enter), so the setters' normalizing (a blank reword is the generated text) never
snaps a field back mid-edit. An override on a block the game no longer generates is listed under its
page as an **orphaned override** with a Remove button. Built (`config/GameInfoSection.svelte`,
`config/gameInfoDoc.ts`); state in the status file.

## 4. Scene Editor — info screens

Same pattern as the bet menu / auto spin (`hudMenuScenes.ts`): role-tagged `canvas`-space takeover
screens, seeded, then rebuilt by the author with their own art and fonts. Built in Phase 4; state in
[status/editor.md](../status/editor.md).

- **Role `infoPage`** with `Scene.infoSection: <section id>` (like `mode` + `modeId`;
  `SCENE_ROLE_LABELS.infoPage = 'info page'`, so the editor dropdown and the launcher's
  `normalizeScene` whitelist follow; `infoSection` is kept only on that role). One screen per page;
  Properties → Screen shows a **page** dropdown of the project's resolved sections (the editor's
  load runs `resolveGameInfo` with the harvest's most-permissive context). ＋ Add screen ▾ →
  **Info pages** seeds one per resolved section not yet covered (`missingInfoPageScenes`). The
  screen's order in the list is not the page order — the page order is `info.order`.
- **Page sequencing is one helper** (`engine-layout` `infoPages.ts`: `infoPagesFor`,
  `clampInfoPage` / `infoPageAt`, `stepInfoPage`, `infoBlockHeading`), read by the coded
  `InfoOverlay` and by the game. The cursor is one value (`apps/lines` `infoScreens.svelte.ts`
  `infoPager`): the overlay binds it (`bind:page`) and resets it to 0 on every open, `infoPrev` /
  `infoNext` step it, and both the overlay and `Game.svelte`'s screen pick read it through
  `clampInfoPage`, so they always name the same page.
- **Shown by the engine**, not by Flow: `Game.svelte` reserves every `infoPage` screen from the
  generic mount, and `<InfoScreens>` (top band, beside the overlay) mounts the screen of the page on
  screen while the PAYTABLE / INFO modal is open. The overlay takes `authored` (the page ids that have
  a screen) and fades out on those pages only, so a page without a screen keeps the coded page — an
  author can do one page at a time. No `infoPage` screen ⇒ `authored` is empty and the overlay runs
  exactly as before.
- **Repeater sources** (`REPEATER_SOURCE_CATALOG`, registered by `apps/lines`
  `registerInfoScreenSources` from the same `infoManifest` the overlay reads; item builders are pure
  in `infoPages.ts`): `infoPaytable` (per paying symbol: `symbol`, `iconKey` (sprite) or `iconRig` +
  `iconAnimation` (rig), `payouts` — the coded `x5   $1.00` lines — and `pay5`…`pay2`, at the
  current bet), `infoPaylines` (per line: `index`, `pattern` `1,0,0,0,1`, `rows`, `color` — the
  authored colour, else the theme accent), and **`infoBlocks:<sectionId>`** — a page's blocks
  (`heading` translated with the figure appended, `body` translated, the icon). A repeater is keyed
  by source name alone, so the page is part of the name: the seed of each rules page writes its own,
  and the game registers the family once (`registerRepeaterSourceFamily('infoBlocks', …)`; an exact
  registration of a full name wins). Every value is translated in the source (reactive to the locale)
  and reactive to the bet.
- **Built-in cards** (`builtinComponents.ts`, in `RUNTIME_BUILTIN_COMPONENTS`, also registered as
  built-ins by `registerInfoScreenSources`): `infoSymbolRow` (plate, icon sprite + rig, payouts
  text), `infoRuleBlock` (heading, wrapping body, icon in a right-hand column) and `paylineGrid`
  (the coded `PaylineGrid` part draws the line on a rows × reels board fitted inside its `width` ×
  `height` box, `paylineGrid.ts`). Every text binds `fontFamily` / size / colour params, so an author
  restyles the cards on the Components side (or per project through component defaults).
- **Navigation actions**: `infoPrev` / `infoNext` (disabled on the first / last page) and `close`
  (registered actions, each projecting a flow pin as usual); `infoPageIndicator` is a text source
  (`2 / 3`, empty for one page) the seeded page line binds. It lives in its own
  `INFO_PAGE_PARAM_CATALOG`, out of `ENGINE_PARAM_CATALOG` like the Hold and Win feeds, so no existing
  component's source options change; Properties offers it on an `infoPage` screen only.
- **Kind gate.** The three cards carry `capability: 'board'` (every slot kind and match-3): offered
  with the info screens, never to a boardless arcade or card project. Palette only — a seed places
  them on any kind.
- **Scrolling — never shrinking.** `RepeaterNode.scroll { height, width?, barColor? }` clips the items
  to a viewport (the footprint the anchor reads), scrolls them by wheel and drag when they overflow
  and draws a thumb; `RepeaterLayout.measure` (column only) stacks each item by the height it really
  draws (`MeasuredBox.svelte`), the design height standing in until it has drawn. Both are opt-in and
  byte-identical when absent (`repeaterScroll.ts`). In a viewport an item with no press of its own is
  inert, so the wheel reaches the scroll surface. The editor draws the viewport and clips the sample
  items to it.
- **Seeds** (`infoScreens.ts` `defaultInfoPageScene(section, theme)`): dim backdrop, the title
  (source-as-key), the page line, a scrolling list (paytable: 3-column `infoSymbolRow` grid;
  paylines: 4-column `paylineGrid` grid; rules: a measured `infoRuleBlock` column), ‹ / › / ✕
  buttons. `canvas` space with **Scale with the window**, laid out for the portrait design width. The
  screen's own text uses `info.theme.fontFamily` / `titleColor` when set; the cards keep their own
  font param (a seed cannot set a repeated card's params without shadowing the Components side's
  edit), so the theme font reaches them only through the card's default or project defaults.
- **Ship chain (rule 8).** The cards are built-ins `collectComponentIds` collects from the seeds'
  repeaters, so the bake copies them like `optionCard`; fonts picked on the screens ship through
  `fontExport` (it exports the project's whole font catalog) like any text node's. Nothing new needs
  export → bake → pull.

## 5. Localization

- **Config copy**: new `harvestGameInfoText(doc)` in `localizationHarvest.ts` (origin `gameConfig`,
  section "Game info") — every section title, block heading and body from `resolveGameInfo` with the
  most-permissive ctx, overrides and custom blocks included. Wired in `localizationSections.ts`.
- **Screen text**: an info screen's own text nodes are harvested by the existing scene walk.
  Repeater-fed values are `engineProvided` (skipped by the walk) — they come from the config harvest
  above, and the runtime renders them through `resolveLocalizedText`.
- **Runtime**: every info string renders through `translate()`; the paytable's money figures and
  counts are never translated.
- `UI_INFO_RULES` stays in `collectUiTextStrings` (the coded defaults), so existing rows keep their
  translations.

## 6. Build plan

| Phase | What | Owner agent | Gate |
|---|---|---|---|
| 1 | `gameInfo.ts` model + generator + `GameConfigDoc.info` + validator + normalizer; `harvestGameInfoText` | invisible-game-config, invisible-localization | `check:game-info` (parity for a lines doc, each feature block, overrides, stale flag, required blocks) |
| 2 | Coded `InfoOverlay` renders `GameInfo`: pages from `sections`, scrolling rules page, block icons, `info.theme` font/colours | engine-pixi-svelte | Borut remake + a ways + a cluster game booted; `check:info-figures` still green |
| 3 | `/config` Game info section + preview | invisible-game-config | browser click-through; `docs/tools/game-config.md` |
| 4 | Scene Editor: `infoPage` role, sources, built-in cards, seeds, `<InfoScreens>` takeover, nav actions — built 2026-12-01 | invisible-components, engine-pixi-svelte | `check:info-screens` (in `check:game-info`); game without info screens byte-identical |
| 5 | Owner feedback 2026-12-04 (§7): a picture per rule, authored page height per layout with the HUD visible and round-starting buttons locked, authored background / heading colours | engine-pixi-svelte, invisible-game-config | `check:game-info`, `check:info-screens`, stock-asset + runtime-bytes gates |
| 6A | Feature screenshots (§8.1): picture kind `image`, upload in `/config`, the `info-shots` ship chain, lazy load + draw in the game — built 2026-12-07 | engine-pixi-svelte, invisible-game-config | `check:game-info` (+ an info-shots chain check), stock-asset + runtime-bytes gates; a game with no image picture byte-identical |
| 6B | Automatic capture (§8.2): `scripts/info-shots/<kind>.json`, the draft-player info-shot play, the launcher job + **Capture feature pictures** in `/config` — built 2026-12-07 | infra-railway, invisible-game-config, the kind agents | job fixture (queue → callback → index), one real play per kind |
| 6C | Capture at Publish when shots are missing or stale, re-stage when they land (§8.3) — built 2026-12-07 | invisible-game-maker | publish fixture (`check:info-shot-publish`, in `check:game-info`): publish never waits; no capture loop |
| 7 | Optional: an HTML/PDF rules document export from the same `GameInfo` for certification | invisible-game-config | — |

Each phase is an engine/pipeline change: a branch, every current game builds and looks the same
when it has no `info` and no info screens (parity), runtime release on merge.

## 7. Phase 5 — pictures, page height, HUD, colours (owner feedback 2026-12-04)

After seeing the pages live the owner asked for:

1. **A picture for each explanation.** A rule block's `icon` (a symbol id) becomes a picture:
   `{ kind: 'symbol', id }` (a symbol's static art, as today) or `{ kind: 'art', key }` (any region
   from the project's atlases, picked in `/config`). Generated blocks get a **default picture** where
   the config names one (WILD → the wild symbol, SCATTER → the scatter, FREE SPINS / AWARD /
   RETRIGGER → the trigger symbol unless SCATTER already pictures it, EXPANDING SYMBOL → the
   expanding / book symbol, Hold and Win → a coin symbol, BUY FEATURE / ANTE → none). The author can replace or remove (`none`) it per block, and choose its size
   (small / medium / large) and side (left, right, above the text). Art pictures follow rule 8: every
   `art` key an `info` doc names is collected onto the export → `deploy/` → bake → pull chain beside
   the editor art, so a picture that shows in `/config` ships.
2. **Authored page height, HUD visible.** `info.theme.bottom` — per layout bucket (desktop /
   landscape / tablet / portrait), in design pixels from the bottom of the main layout — is where the
   info page and its dim stop, so the bottom HUD stays visible. Absent ⇒ a default that already
   clears the WHOLE stock HUD — its buttons and its Balance / Win / Bet readouts — so a game nobody
   has themed shows its HUD undimmed under the page (owner: "make sure the bottom UI HUD is visible
   during these screens"; the first default stopped above the button row only and left the readouts
   under the dim). An authored Scene Editor info screen **stops at the same line**: the bottom applies to
   it **live** (the owner sets it after screens may exist), so the game clips a screen at the page's
   foot for the layout on screen and ends a scroll list there, and the seeds are laid out above it
   per layout. Nothing of a page draws or takes a press under its foot, so the HUD under it —
   coded, authored or a flow's — stays visible and usable with no change to its layer.
   **`info.theme.right`** is the same rule for a HUD that stands BESIDE the board: per layout, design
   pixels in from the right edge of the main layout where the page stops — its dim, its content and
   its own controls all live left of it, and the strip to the right is undimmed and takes presses.
   Absent ⇒ 0 (no right edge) everywhere but landscape, where the default clears the stock AUTO
   SPIN / BET / TURBO column (owner: "make the landscape side column visible too"). **While any
   info page is open no paid round starts** (§7.2), while bet −/+, menu, sound and fullscreen stay
   live.
3. **Authored colours.** `info.theme` gains `backgroundColor` + `backgroundAlpha` (the dim behind the
   page) and `headingColor` (the rule headings, separate from the page title's `titleColor`);
   `accentColor` stays for buttons and the scrollbar. Absent ⇒ today's values. Authored screens feed
   the same colours into their seeds and the `infoRuleBlock` defaults.

### 7.1 Phase 5 schema and helpers (built 2026-12-04, engine half)

What `/config` edits; every field is optional and absent ⇒ today's page. All of it is
`game-config/src/gameInfo.ts`, normalized and validated with the rest of `info`.

```ts
type GameInfoPictureRef = { kind: 'symbol'; id: string } | { kind: 'art'; key: string };
type GameInfoPicture = GameInfoPictureRef | { kind: 'none' };   // stored on an override only
type GameInfoPictureLayout = { pictureSize?: 'small' | 'medium' | 'large'; pictureSide?: 'left' | 'right' | 'above' };
// info.sections[id].blocks[blockId]: GameInfoPictureLayout & { …, picture?: GameInfoPicture }
// info.sections[id].custom[i]:        GameInfoPictureLayout & { …, picture?: GameInfoPictureRef }
// info.theme: { fontFamily?, titleColor?, textColor?, accentColor?,
//               headingColor?, backgroundColor?, backgroundAlpha?: number,
//               bottom?: Partial<Record<'desktop' | 'landscape' | 'tablet' | 'portrait', number>> }
// GameInfoBlock (resolved): { …, picture?: GameInfoPictureRef, pictureSize?, pictureSide? }  — `icon` is gone
```

- **Pictures.** An `art` key is the scoped frame ref the region picker stores
  (`<manifest key>.json::<region>`, `engine-layout` `scopedFrameRef`); the validator errors on any
  other form (`parseInfoArtKey`), and warns on a symbol picture naming no dictionary symbol. An old
  doc's `icon: 'S'` (override or author block) is read as `{ kind: 'symbol', id: 'S' }` and stored
  that way on the next save. `none` removes a generated block's default picture; on an author block
  it is simply no picture. Defaults: `DEFAULT_INFO_PICTURE_SIZE = 'medium'` (the coded page's icon
  box; `INFO_PICTURE_SCALE` small 0.65 / large 1.6), `DEFAULT_INFO_PICTURE_SIDE = 'left'` (where the
  coded page always drew it); `infoPictureLayout(block)` fills them. The `infoRuleBlock` card's
  authored pose is now the same (medium, left — it was a right-hand column).
- **Default pictures.** WILD → the wild; SCATTER → the scatter (both blocks exist only for a
  symbol the board deals, `ctx.symbolsInPlay` else the strips); EXPANDING SYMBOL → its one
  candidate, else the trigger (book), and Hold and Win → the first `coin`-role symbol — each only
  when the board deals it. A block the CONFIG puts on the page pictures its symbol whatever the
  board on screen deals, as its `icon` did before pictures (the in-play set is narrower than the
  config under a spins mode or a server-declared set, and a pot token is on no strip): FREE SPINS /
  AWARD / RETRIGGER → the trigger symbol, expanding / growing wild → their symbol, POTS → the
  first meter's symbol. When the trigger IS the scatter, SCATTER alone pictures it — AWARD and
  RETRIGGER under it carry none, so one symbol is not repeated down the page. Buy, ante,
  how-wins-pay, the figures and MALFUNCTION → none. `normalizePicture` reads an old `icon` also
  when the stored picture is unusable (an unknown kind, an empty id or key).
- **Theme.** `INFO_PAGE_DEFAULT_BOTTOM` = `{ desktop: 278, landscape: 297, tablet: 362, portrait:
  714 }`: the top of the stock coded HUD (`INFO_STOCK_HUD_TOP` 254 / 273 / 338 / 690) + a 24 px
  margin (`INFO_PAGE_HUD_MARGIN`). The tops are MEASURED on the lines dev game — the highest drawn
  edge of the coded HUD along the bottom, in design px up from the standard layout's foot: the
  readout boxes on desktop (253.5) and tablet (337.5), the MENU / BUY BONUS / − / + row on
  landscape (272.5), the Win readout on portrait (690) — because `game-config` cannot import the
  HUD and its geometry is inline in `components-ui-pixi`'s four `Layout*.svelte`;
  `scripts/verify-game-info.mts` pins them, so a moved HUD layout means re-measuring. **Landscape's
  AUTO SPIN / BET / TURBO column** stands beside the board, not along the bottom (it reaches 740,
  past the 540 a landscape bottom may be), so the page stops LEFT of it instead — the right edge
  below. The HUD is aligned to the
  window's foot while the page's box is centred, so on a window taller than the box the page stops
  higher above the HUD than the margin, never lower. With the foot above the whole HUD, a page's
  content stops a breathing gap above it (`infoListFootInset(height)`, 1% of the box — it was 5–9.5%
  to keep a rules list off the readouts that used to rise into the page). The highest bottom is per layout —
  `infoPageBottomMax(kind, height?)`: the page keeps half of the layout's height
  (`INFO_PAGE_MIN_SHARE`) and no layout goes past `INFO_PAGE_BOTTOM_MAX` (900), so 540 on the
  1080-high desktop / landscape boxes and 900 on tablet / portrait (`INFO_LAYOUT_HEIGHT`, the
  default profile's boxes). The validator errors above it; `infoPageBottom(theme.bottom, kind,
  height?)` — what every surface reads — clamps a stored value into 0 – that limit, measured
  against the box on screen when the caller passes its height (the overlay, `<InfoScreens>`, the
  seeds), so a pasted config still leaves a page. The normalizer clamps `backgroundAlpha` into 0–1
  (a seed bakes it into a scene; the validator still refuses one on a doc that was never
  normalized) and drops a negative or non-numeric bottom and unknown layout keys.
- **Theme, the right edge.** `INFO_PAGE_DEFAULT_RIGHT` = `{ desktop: 0, landscape: 227, tablet: 0,
  portrait: 0 }`: `INFO_STOCK_HUD_SIDE` (0 / 203 / 0 / 0) + the same 24 px margin where there is a
  column, and no edge where there is none. The 203 is MEASURED like the tops: the column's left
  drawn edge is 202.5 design px in from the standard layout's right edge (it spans 340–740 above
  the foot) — the same at 844×390, 932×380, 640×470 and 740×480, because the column sits in the
  standard box, which is centred across the window exactly as the page's box is; one figure
  clears it at every landscape aspect, and nothing is computed live. `infoPageRightMax(kind,
  width?)` is the limit: the page keeps 60% of the layout's width (`INFO_PAGE_MIN_WIDTH_SHARE`),
  so 768 on the 1920-wide boxes and 432 on portrait (`INFO_LAYOUT_WIDTH`) — the landscape default
  uses under a third of it. `infoPageRight(theme.right, kind, width?)` clamps a stored value into
  0 – that limit, the validator errors above it (`info.theme.right.<kind>`), and the normalizer
  treats `right` as it treats `bottom`. **0 means no right edge**: the page runs to the window's
  own right edge, pixel for pixel what it drew before the field existed.
  `INFO_PAGE_DEFAULT_BACKGROUND` / `_ALPHA` (`#000000`, 0.92) are the coded page's dim;
  `headingColor` absent ⇒ `titleColor` ⇒ the accent. The layout keys are
  `constants-shared` `CodedLayoutKind` (what `stateLayoutDerived.layoutKind()` answers).
- **`/config` setters** (`config/gameInfoDoc.ts`, each stores what the normalizer keeps and a
  default stores nothing): `setBlockPicture(doc, section, block, picture | undefined)`
  (`undefined` ⇒ the generated picture / none), `setBlockPictureLayout(doc, section, block,
  'pictureSize' | 'pictureSide', value | undefined)`, `setInfoTheme(doc, key, string)` (now also
  `headingColor`, `backgroundColor`), `setInfoBackgroundAlpha(doc, number | undefined)`,
  `setInfoPageBottom(doc, kind, number | undefined)`; `InfoBlockRow` carries `picture`,
  `generatedPicture`, `pictureSize`, `pictureSide`. The current UI maps its symbol dropdown onto
  `setBlockPicture`; the art picker, size / side and the theme fields are the `/config` follow-up.
- **Ship chain.** `gameInfoArtRefs(doc)` lists every art picture the pages SHOW as `{ assetKey,
  region }` — the blocks resolved under `HARVEST_INFO_CTX`, so not a hidden block's or a hidden
  page's, nor an override no generated block answers; `editorArtExport` adds them like a zone still
  (`check:game-info-art`), and the boot keeps the sheet because the stored config names the key
  (`stockAssets.fixture.ts`).
- **Runtime.** The coded overlay reads the theme and pictures as above. Authored screens mount in
  the engine top band beside the coded overlay and are clipped at the page's foot (below), so no
  HUD is lifted or re-layered for them: the bar under the foot is the game's own, whichever path
  mounts it (coded `<UI>`, authored `hud_*` screens, a flow's containers). The HUD's corners and an
  open menu drawer above the foot are under the page, as they are under the coded page.
  `infoBlocks:*` items carry the picture (`iconKey` / `iconRig` for a symbol,
  `pictureFrame` for an atlas region), its place (`infoRuleBlockLayout`) and the theme's heading
  colour — `infoPageColours`: the title falls back to the accent, a heading to the title, one
  helper for the coded page, the cards and the seeds' title.
- **The page's foot.** `infoPageFootY(canvasHeight, standard, bottom)` is the window y where the page
  stops: `bottom` design px up from the foot of the standard box, which is centred in the window (on
  a phone taller than the box that is NOT the window's foot). The coded overlay stops its dim and
  content there. `<InfoScreens bottom={info.theme.bottom}>` masks an authored screen at the same
  line for the current layout kind — nothing of it draws or takes a press below — and hands the line
  down as a floor (`viewFloorContext.ts`): a repeater's scroll viewport that would cross it ends
  there (`clampRepeaterView`), keeping its top, so the last item is still reached.
- **The page's right edge.** `infoPageEdgeX(canvasWidth, standard, right)` is the window x where
  the page stops: `right` design px in from the right edge of the centred standard box, or the
  window's own width when `right` is 0. The coded overlay lays out inside `[0, width − right]` of
  its box — title and page line centred on it, the rules list, scrollbar, paytable and paylines
  grids, close and ‹ › — with positions and widths following the page and type and button sizes
  staying the layout's, and its dim ends at the edge. `<InfoScreens right={info.theme.right}>`
  clips an authored screen at the same edge, **unless a control of that screen lies right of it**
  (`infoScreenClearsRight`: a visible component instance with an `action`, reach = half the
  built-in button at its scale): a screen seeded before the field existed has its close and › at
  the window's right, and clipping them away would strand the player on the page — that screen is
  left whole, the column under it as before, until it is re-seeded or its controls are moved in.
  A hand-authored screen whose controls are inside but whose art crosses the edge is cut there.
- **Seeds.** `defaultInfoPageScene(section, theme, profile)` lays out every layout of the profile
  between the top of its box and its page foot: title, page line and list hang from the top; the
  list (anchored by its top, a `height` override per layout — `repeaterViewportSize`) ends above the
  foot by `infoListFootInset`, the coded page's own gap; ‹ / › are at the window's edges level
  with the list, or on a stacked layout a row above the list either side of the page line. On a
  layout with a right edge (landscape by default) the title, page line and list are centred on the
  page instead of the window (x = −right / 2), and close and › hang from the window's centre at
  the page's edge (`width / 2 − right − 110`), so they follow the standard box as the column does. The dim
  covers the window (theme colour and opacity) and the clip cuts it. Only the list reaches the
  foot, so a foot raised after seeding shortens the list and hides nothing else; a foot lowered
  later leaves the list at its seeded height until the screens are re-seeded.
- **A symbol picture ships.** `gameInfoPictureSymbols(doc)` lists every symbol the pages show as a
  picture (a default or a hand-picked one; hidden and unanswered ones are not shown); the
  stock-asset filter keeps the `static` art of one the board never deals
  (`stockAssets.fixture.ts`).

### 7.2 The round lock (owner 2026-12-04; hardened after review)

**While an info page is open (`state-shared` `isInfoOpen()`: the PAYTABLE or INFO modal, coded or
authored) no paid round starts.** One read, at every place a round can start:

- **Inputs stand down.** The spin press (`utils-shared/spinStop` `getSpinButtonKey` →
  `spin_disabled`, `runSpinOrSlamStop` — the button, Space and a flow `spin`), hold-to-spin
  (`spinHold` `startSpinHold` refuses, so no turbo is forced and no counter zeroed; the bet
  machine's `checkSpaceHold` chains no next round), starting auto spin (`armAutoSpins` arms
  nothing and its three callers broadcast nothing), a buy (`components-ui-html`
  `commitSelectedBetMode`, the one body behind the confirm dialog and a flow's `commitBuyBonus`,
  arms no stake) and the ante switch / buy menu / auto spin menu intents (`apps/lines`
  `infoLocksIntent`). The game actor itself refuses `BET` and `AUTO_BET` from idle while a page is
  open, so a sender nothing above covers still starts none.
- **A running auto spin ENDS.** `openInfoModal(name)` — the one body the coded PAYTABLE / INFO
  buttons, the registered actions and a flow intent open a page through — zeroes the auto spin
  counter: the round already rolling finishes normally, no further auto round starts, and the run
  does NOT resume when the page closes (the player restarts autoplay). The auto-bet machine reads
  `isInfoOpen()` before each round too, for a writer that sets the modal directly.
- **A round already paid for plays on.** Its free spins and respins continue under the page and a
  STOP still slams. A spin parked on SPIN (the free-spin hold, a Manual respin) stays parked: its
  SPIN press is locked, and the tap-anywhere release of a parked Manual respin stands down
  (`tapReleasesParkedRespin`), so the page takes its own taps. Because the auto spin counter is
  zeroed on open, a Manual respin mode that was running hands-off parks from then on.
- **Live:** bet −/+, the bet menu, menu, sound, fullscreen, turbo, and stopping.

Guard: `packages/utils-xstate/infoRoundLock.fixture.mjs` (`pnpm check:info-round-lock`, chained
into `check:game-info`, and discovered by `check:all`) drives the REAL game actor, machines, spin
press, hold, autoplay arming, buy commit and intent lock, and counts the bet requests placed.

## 8. Phase 6 — feature screenshots as rule pictures (owner 2026-12-07)

The owner wants the picture beside a rule to be a screenshot of that feature in play, in the game's
own art, made by the pipeline rather than by hand. A rule's picture can only be a symbol or an atlas
region today, and nothing ships a plain image file into a game.

Where a capture can run decides the design. The launcher has no browser; CI's R2 key is read-only
and its captures are 1–3 day artifacts; a launcher tab cannot read the game's canvas (cross-origin,
no extract hook). **`services/draft-player`** is the one browser in production: headless Chromium on
Railway that boots a snapshot-shaped folder on the released runtime, deals from the authoring mock
with forced beats, and PUTs PNGs to presigned R2 keys. It is only reachable through a Director run
today. Phase 6 gives it a second caller.

### 8.1 Phase 6A — the `image` picture kind (works by hand on its own)

- **Schema.** `GameInfoPictureRef` gains `{ kind: 'image', key }`. `key` is a file name in the
  project's info-shots folder: `^[a-z0-9][a-z0-9_-]{0,62}\.(png|webp|jpg)$`. Size and side work as
  for every picture; an image picture with neither stored draws **large, above** (a screenshot is
  unreadable as a thumbnail) — `infoPictureLayout` reads the picture kind, so every surface agrees.
  `gameInfoImageRefs(doc)` lists the keys the pages show. The normaliser drops a malformed key and
  the validator errors on one; "this project has no such image" is `unknownInfoImages(doc, keys)`,
  a warning the caller that knows the project's images adds (the config validator takes the doc
  alone).
- **Authoring storage.** `<C>/<P>/info-shots/<key>` and `<C>/<P>/info-shots/index.json`:
  `{ version: 1, shots: { [key]: { w, h, bytes, source: 'upload' | 'capture', block?, scenario?,
  screen?, capturedAt?, basis? } } }`. Limits: 24 images per project, 1 MB and 1600 px on the long
  edge each, PNG / WebP / JPEG. Uploads go through one endpoint that checks the type by its bytes.
- **Ship chain (rule 8).** Exporter `infoShots` in `EXPORTERS`: copies only the keys
  `gameInfoImageRefs` names to `deploy/info-shots/<key>` and writes `deploy/info-shots/index.json`
  (`{ [key]: { w, h } }`); bake embeds that index in the bundle; pull mirrors the subtree
  (`GENERATED_SUBTREES`); the runtime registers it (`bakedInfoShots()`). A key the index lacks is a
  validator warning in `/config` and draws nothing in the game.
- **Runtime.** Info images are NOT in the boot load. They load the first time an info page that
  shows one opens; until then the slot is empty at its final size (w / h come from the index, so
  the page does not jump). Coded page and the `infoRuleBlock` card both draw them, fitted inside the
  picture box, never upscaled past 1×.
  - **The box** (`engine-layout` `INFO_IMAGE_BOX_SHARE`: small 0.2, medium 0.3, large 0.45): that
    share of the rules list's height, and — beside the text — of the rules column's width; above
    the text the box is the whole column across. The card cannot see its list, so it measures
    against `INFO_RULE_IMAGE_VIEW` (640, the seeded desktop list) and its own 960 width. 1× is one
    file pixel to one design pixel, so an image shrinks with the page on a smaller window.
  - **The room before the file.** Each registered image has a `loadedAssets` entry from the end of
    the boot load: an empty texture of the file's size, swapped for the file when it arrives. The
    card therefore needs no change — an image is its symbol-key sprite's texture, with
    `pictureScale` sizing the card's square box to the fitted image's longer edge.
  - **One trigger.** The game watches the info page on screen (the cursor the coded page and an
    authored screen share) and requests that page's images once. A file that fails leaves its room
    empty and is not retried.
- **`/config`.** The picture picker gains an **Images** tab: the project's images as thumbnails, an
  upload button, and a bin on an image no rule uses.

### 8.2 Phase 6B — automatic capture

- **Scripts.** `scripts/info-shots/<kind>.json`, one per slot kind, in the screen-script grammar the
  regression harness plays (`scripts/current-games/lib/play.mjs` ops, unchanged). They are their own
  files: the regression screens stay untouched, so this is not a harness edit. A capture names the
  rule it illustrates: `{ "op": "capture", "screen": "fs-trigger", "block": "freeSpins.award" }`.
  Starting set, each only where the game has the feature: scatter / free spins award (forced
  trigger), retrigger, expanding symbol, wild (a forced wild win), Hold and Win respins, jackpot,
  pots, buy feature (its confirm panel), line wins. Rules with no state to show (RTP, max win,
  malfunction, bet range) get none.
- **The shot.** Cropped to the board plus a margin, taken at a moment with no text banner or amount
  on it, so one picture serves every language and currency. The crop and the WebP encode happen
  where they need no harness edit: at capture if the player can clip and encode, else in the
  launcher on the callback (`sharp` is already a launcher dependency) from the board rect the play
  reports.
- **The play (the contract between the launcher and the draft-player).** The signed `/play` body
  gains `mode: 'infoShots'`: the player then reads `scripts/info-shots/<kind>.json` instead of the
  regression screens, and each `put.shots[]` entry carries `{ scenario, screen, block, key, url }`.
  Its report lists, per slot, `{ scenario, screen, block, ok, w, h, board?: { x, y, w, h } }` and a
  reason when a slot was not taken (the game has no such feature, the force was refused, a wait
  timed out). A play without `mode` is today's Director play, unchanged.
- **Keys.** A captured shot is stored as `info-shots/auto-<slug>.webp` = `infoShotAutoKey(blockId)`
  in `game-config`; `<slug>` = `infoShotAutoSlug(blockId)` (lower case, each run outside
  `[a-z0-9_-]` to one `-`, none at either end, cut to 58 characters so the key stays a valid image
  key, `rule` when nothing is left). Two ids can share a slug, so a key never states its rule: the
  index entry's `block` does. Uploads can never take an `auto-` key (`isInfoShotAutoKey`).
- **The job.** Its own table (`info_shot_jobs`), not a loosened `director_draft_jobs`: project, the
  frozen draft, status, slots, who asked, `basis`. It reuses the draft freeze, the signed `/play`
  call, presigned PUTs and the callback-then-poll watch that Director plays use (queued and resumed,
  never waited on), through one launcher module (`infoShotPlay.ts`) so neither caller copies the
  other. On the callback the launcher checks each file (the upload checks: type by bytes, size,
  edge), stores it, and writes its index entry with `source: 'capture'`, `block`, `scenario`,
  `screen`, `capturedAt`, `basis`.
- **Applying.** A captured shot is the rule's **default** picture: `resolveGameInfo` takes
  `ctx.featureShots` (`{ [blockId]: key }`) and a generated rule with a shot defaults to it
  instead of its symbol, drawn as any image is (large, above). An author's own pick or "no
  picture" still wins, and `info.autoShots: false` (stored only when off) turns the defaults off
  for a project. The map has one maker, `featureShotsFromIndex` in `game-config`: an index entry
  counts when it names a `block` and, where it states a `source`, that is `capture`; of two for
  one rule the newest `capturedAt` wins. The launcher runs it over the project's index. The game
  runs it over the index it was shipped: the exporter ships every image a shown rule shows, a
  defaulted shot included, and writes `block` on a captured entry of `deploy/info-shots/index.json`
  (`{ w, h, block? }`), which the bake and the runtime bundle already carry. So the game defaults
  only to a file it holds, and a bundle with no `block` draws as before. The stock-asset rules read
  the same map, at boot and at build, so a symbol only a replaced default pictured is not kept. A
  captured shot cannot be deleted while a shown rule of the saved config defaults to it.
- **`/config`.** **Capture feature pictures** on the Game info card, with a status that survives a
  reload (queued, playing, n pictures, failed + why), and a "the art changed since these were taken"
  note when `basis` no longer matches.
- **`basis`.** A hash of what a shot depends on, the art and the board: the symbols doc, the art
  manifests' versions, the main layout and the grid. The engine release is not in it (decided after
  review, 2026-12-07): every game would read as stale after each release and capture again at its
  next publish. The pictures taken before that change read as stale once.

**6B capture half — built (2026-12-07).** What exists, and where it differs from the plan above:
`scripts/info-shots/{lines,holdAndWin,cluster,scatter,ways}.json` + `slots.mjs` (`bookOf.json` folded into `lines.json` by book-feature Phase 7);
draft-player `mode: 'infoShots'` (`services/draft-player/src/playInfoShots.mjs`); the launcher module
`apps/launcher-api/src/lib/server/infoShotPlay.ts` (`freezeDraft` extracted from `request_draft`
into `draftFreeze.ts`; `planInfoShotSlots`, `freezeInfoShotSource`, `startInfoShotPlay`,
`applyInfoShotReport`, `infoShotBasis`). **The crop happens in the player, at capture**, not in the launcher: the game's
determinism probe reports the board rect and CDP clips + encodes WebP (no `sharp` round trip). The
launcher still re-checks every file with the 6A upload checks. Applying is idempotent (an unchanged
shot writes nothing). The jobs table and the routes are the job half, below. Not
captured: the plain `wild` rule outside the expanding-wild scenario, jackpot (no info rule exists for
it) and the buy-feature confirm panel. The crop shows the board only (HUD hidden), a pot rule's crop includes the pots, and the waits are
state-based (`waitState`, see `services/draft-player/README.md`). Still weak: the stand-in fixtures
have no respin cell art or frame, so a Hold and Win respin shot is coins on the stage; a held coin's
value is kept in the picture (`keepText`), so it carries the test currency's symbol.

**6B job half — built (2026-12-07).** Table `info_shot_jobs` (migration 0055), the module
`apps/launcher-api/src/lib/server/infoShotJobs.ts` (statements in `infoShotJobsStore.ts`, the
states and the page's wording in `$lib/infoShotCapture.ts`), the routes
`/api/game-config/info-shots/capture` (GET, POST) and `…/capture/callback`, and the button
(`InfoShotCapture.svelte`, in the `captureControls` seam). Where it differs from the plan above:

- **States.** `queued` → `playing` → `applied` | `failed` | `expired`. `queued` is the row before
  the play is handed over: the request answers as soon as the row exists, and the freeze and the
  signed `/play` run after it. `playing` is once the player answered 202.
- **The row holds no slot list and no draft.** It keeps the slot count, the draft id, the basis,
  and at the end the counts and each skipped slot's reason. The slots travel in the `/play` body
  and come back in the report.
- **One active job per project**, enforced by a partial unique index, so two requests at once
  cannot both start a play; the second is answered the running job. Publish (§8.3) and the button
  share that one slot.
- **Expiry.** A `playing` job is given up 20 minutes after it was created, a `queued` one (its
  hand-over never recorded) after 5. It is expired by the next read or request, lazily; its
  staging is deleted and the player is told to drop the play. A job a settle holds (below) is not
  expired until that claim lapses: expiring it would delete the staging the settle is reading.
- **A hand-over that goes wrong.** The signed `/play` is given 30 seconds. When it fails for any
  reason but a refusal, the player is sent `/cancel` (the request may have reached it) and the job
  fails. When the player took the play and the row cannot be moved to `playing`, the write is tried
  once more; if that fails too the play is cancelled and the job fails, rather than sitting
  `queued` (its callback refused) until it expires.
- **The poll is not a timer.** Director arms an in-process watch and re-arms it at boot. Here the
  fallback is one bounded `/progress` read made when someone reads the job's status
  (`resumeInfoShotCapture`, at most every 30 seconds per job), so nothing is armed at boot. A job
  whose callback was lost and whose status nobody reads stays `playing` until it is read; the
  player keeps a result for an hour. A player that no longer knows the play fails the job; it is
  not submitted again.
- **Settled once.** The callback and the `/progress` read both go through
  `completeInfoShotCapture`, which takes a claim on the row before applying the report. A
  redelivery, or a play that outlived its job, changes nothing. The claim lapses after 2 minutes
  (a settle that died), and it is a fencing token: the finish and the release are conditional on
  the `claimed_at` the settle set, so one that outlived its claim cannot end, or free, a job
  another settle has taken since. The "player lost the play" answer takes the same claim before it
  deletes the staging and fails the job.
- **A finished play that stored no picture ends `failed`**, with the slots' reasons kept. One
  whose report names no slot at all, for a play that was sent slots, fails too, and says the
  capture service is probably an old build (a draft-player from before `mode: 'infoShots'` plays
  the regression screens and reports none). It keeps no result, so the next publish tries again
  once the service is redeployed.
- **A picture deleted while it is captured.** A delete removes the index entry, then the file; a
  capture puts the file, then writes the entry. Either can run between the other's two steps, so
  each checks after its last one: the capture puts a file it finds missing back, and the delete
  removes an entry it finds written back over a missing file. The index never names a file that is
  not there.
- **Stale** is read off the index, not the job: the newest captured entry's `basis` against
  `infoShotBasis` now. A rule the game no longer has keeps its old picture, and that must not
  read as stale for ever. It is not judged while a job is active.
- **A kind with no script** and **a launcher with no capture service** are refused before a row
  is written. Everything that stops a play after that is the job's `failed` reason.

### 8.3 Phase 6C — at Publish

Publish stages its snapshot as today and never waits. If `autoShots` is on and the shots are missing
or stale, it queues a capture against that snapshot; when the shots land, the snapshot is re-staged
(a data-only republish, which finds the basis current and queues nothing). Game Maker shows
"feature pictures: capturing…" on the game until then. A failed capture leaves the published game as
it was, with its symbol pictures.

**Off by default.** The whole of this section runs only where the launcher has
`INFO_SHOT_PUBLISH_CAPTURE` set to `1` or `true` (`docs/INFRA.md`). Without it Publish reads and
writes exactly what it did before Phase 6C: no basis read, no job row, no line in Game Maker, and a
Publish capture that lands is stored in the project and re-stages nothing. The `/config` button
(§8.2) does not depend on it. It is turned on after one real project has been captured and
re-staged on Railway.

**6C — built (2026-12-07).** `infoShotPublish.ts` (the decision), `infoShotsRestage.ts` (the
re-stage), the route `/api/game-maker/feature-pictures` and Game Maker's `FeaturePicturesLine`.
Where it differs from the plan above:

- **What Publish waits for.** Before the assemble it starts reading the project's basis; after the
  snapshot is live it reads the image index and the latest job and writes at most one job row. The
  freeze, the `/play`, an old job's `/cancel` and everything after run once it has answered. A
  capture that cannot be queued is said in the publish's answer (`featurePictures`) and on the
  game's row; it never fails the publish.
- **When it starts one.** Only for a kind with a script, with the capture service set up, with
  "Use captured pictures" on, and with at least one rule that would show a captured picture (a
  rule the author gave a picture or removed one from is not counted). Then: a counted rule with no
  captured picture is _missing_; one whose picture carries another basis is _stale_. The decision
  is per rule (`infoShotPublishNeed`). A rule the last play could not picture, on the same basis,
  is not asked for again whether it has an older picture or none, so neither a feature the script
  cannot reach nor stale pictures that cannot be retaken capture at every publish: Publish tries
  again when the art changes, and its answer counts those rules (`untaken`) so Game Maker says
  "could not be captured" rather than "up to date". A play that failed with no per-rule result (the
  service down or an old build, an expiry) is tried again by the next publish.
- **Basis, per source.** A `/config` capture plays the project and records the project's basis
  when it starts. A Publish capture plays the snapshot and records the basis read before that
  snapshot was assembled, so art saved while it assembled, or since, reads as newer than the
  pictures. Nothing a publish, a capture or a re-stage writes is in the basis, so the next publish
  of unchanged art starts none.
- **The re-stage is a new snapshot, not new files in the old one.** A snapshot is served as
  immutable: its bundle answers under an ETag that is its id (a returning player would be told 304
  and keep the bundle without the pictures), and its files are cached for a year by URL. So when a
  Publish capture lands, the launcher stages the snapshot's successor — the snapshot's own
  `deploy/` objects copied server-side, each captured picture its published config shows copied
  from the project, `info-shots/index.json`, and the same bundle with `infoShots` set — and moves
  the pointer to it only if players are still on the snapshot it was made from (a compare-and-swap
  on the pointer). Nothing is assembled or exported; the config is the published one; an uploaded
  image stays the file that was published; the manifest, the game's row and its URL are not
  written. The first snapshot stays in the version list (the successor is tagged _+ feature
  pictures_), and the two count as ONE of the five retained versions (`retain` groups a snapshot
  with the one it was made from), so a landed capture costs no rollback depth: with five kept, the
  four publishes before the live one are still there. Pictures that are already what the snapshot
  ships make no successor. Each captured picture is copied pinned to the ETag it was listed with
  (the export pins its copies the same way, and sizes a file that is not the one the index
  describes from its own bytes), so a picture replaced meanwhile fails the copy instead of shipping
  under another one's size. Who is live is read past the 30-second pointer cache. A snapshot staged
  for a pointer write that then fails is deleted, unless the pointer turns out to name it (a write
  whose answer was lost).
- **Safe to repeat.** With players on the successor of the snapshot it is asked about, the
  re-stage answers `live` and writes nothing, so a settle that died after the pointer moved is
  recorded as having landed when it is tried again.
- **A capture that lands while the next publish assembles** is in the project but not in that
  publish's snapshot, whose export read the index before it. The publish finds the pictures
  current and starts nothing, so it re-stages its own snapshot, after it has answered; that writes
  nothing when the snapshot already ships them.
- **A snapshot players have left is not re-staged** (a rollback, or a publish of other art): the
  pictures stay in the project and ship with the next publish, and Game Maker says so. A publish
  of the same art that finds a Publish capture still running re-points that job at its own
  snapshot, so the newer version gets the pictures (`adoptInfoShotCapture`), also when it only
  found the job by losing the insert to it. Only the snapshot the pointer names takes a job, by a
  compare-and-swap on the snapshot the row names, so an older publish that gets there later cannot
  take it back; the publish's answer says whether it took it (`adopted`). The settle re-stages the
  snapshot the row names when it gets there, not the one it read with its claim, and its finish is
  conditional on that snapshot: a publish that takes the job between the two sends it round again.
- **No loop.** The re-stage calls nothing that starts a capture, and a publish that finds the
  pictures current starts none.
- **A capture started in `/config`** that Publish finds running is left to finish and is not
  doubled. Its pictures are of the project, so nothing published is re-staged; the next publish
  ships them.
- **Bulk publishes take no pictures.** Republish all / Republish stale and the Book-of migration
  publish many games in a row, and the player plays one game at a time.
- **A lost callback.** There is still no timer. Game Maker reads a game's capture status while a
  capture is active on its row (the same read as `/config`'s, which asks the player at most every
  30 seconds), and a publish that finds a job running asks too. With nobody on either page the job
  stays `playing` until the next read or publish, which expires it at its ceiling (§8.2), deletes
  its staging and, if it is a publish, starts another.

### 8.4 Costs and limits

- A play is 2–11 minutes and about $0.01 on the draft-player (`docs/INFRA.md`), one at a time.
- Kinds with no script (arcade, match-3, card) get no automatic pictures; images by hand still work.
- A game whose art changes needs a recapture; Publish does it, `/config` says so.
- Each shown image adds to what the info page downloads on first open (not to boot).

