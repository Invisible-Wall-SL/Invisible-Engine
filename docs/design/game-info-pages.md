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
	icon?: string;           // a config symbol id whose static art is drawn beside the block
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
the heading, exactly as `infoRulesWithFigures` draws them; every NEW block inlines its figures.

`resolveGameInfo(doc, ctx)` is pure. `ctx` carries what only the runtime knows (operator gates:
`displayRTP`, `showBuyBonusPayback`, `showHighChancePayback`, `disabledBuyFeature`, bet range,
credit value, a number formatter) so the SAME function runs in `/config`'s preview, the harvest
(with the most-permissive ctx, so every string that can appear is harvested) and the game.

### 2.2 The generator — per kind and per feature

Each block appears only when the config has the feature (read through the existing `resolve*`
helpers, never the raw fields). The table lists them by topic; the PAGE order keeps today's lines
page order so its blocks read as before: wild, expanding/growing wild, scatter, free spins (trigger,
award, retrigger), expanding symbol (+ reels), tumble, Hold and Win, pots, buy, ante, how wins pay
(+ line wins on lines, a total-bet block on the others), max win, RTPs and operator figures,
malfunction.

| Block id | When | Reads |
|---|---|---|
| `howWinsPay` | always | `resolveWinModel` — lines (left→right, adjacent, highest per line, line count), ways (ways count, adjacent from leftmost), cluster (`minCluster`, adjacency), scatter-pays (count anywhere) |
| `wild` | a wild is in play | `getSymbolsInPlay` + `special_properties` |
| `expandingWilds` / `growingWild` | configured | `resolveExpandingWilds`, `resolveGrowingWild` |
| `scatter` | a scatter is in play | scatter row |
| `freeSpins` | free spins on | `resolveFreeSpins` — trigger count + symbol, award table (random range), retrigger table |
| `expandingSymbol` | Book-of special | `resolveExpandingSymbol` (+ `minReels`) |
| `cascade` | tumbles | `resolveCascade` |
| `holdAndWin` / `pots` / bonus modes | configured | `resolveGameModes`, `resolveBonusModes`, `resolveMeters` |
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
			hidden?: true; heading?: string; body?: string; icon?: string;
			basis?: string;                                // the generated text the reword was written against
		}>;
		blockOrder?: string[];
		custom?: { id: string; heading: string; body: string; icon?: string }[];
	}>;
	customSections?: { id: string; title: string }[];   // extra rules pages
	theme?: { fontFamily?: string; titleColor?: string; textColor?: string; accentColor?: string };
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
bitmap font cannot; info screens (§4) pick any font. Built (`config/GameInfoSection.svelte`,
`config/gameInfoDoc.ts`); state in the status file.

## 4. Scene Editor — info screens

Same pattern as the bet menu / auto spin (`hudMenuScenes.ts`): role-tagged `canvas`-space takeover
screens, seeded, then rebuilt by the author with their own art and fonts.

- **Role `infoPage`** with `infoSection: <section id>` (like `mode` + `modeId`). One screen per page;
  ＋ Add screen ▾ → "Info pages" seeds one per resolved section. The screen's order in the list is
  not the page order — the page order is `info.order` (one fact, one home).
- **Shown by the engine**, not by Flow: when the player presses PAYTABLE / INFO and the project has an
  `infoPage` screen for the target section, `<InfoScreens>` mounts it (gated on `stateModal`, like
  `<BuyFeatureScreen>`); otherwise the coded `InfoOverlay` opens, byte-identical. Pages without a
  screen fall back to the coded page for that section, so an author can do one page at a time.
- **Repeater sources** (`REPEATER_SOURCE_CATALOG`): `infoPaytable` (one item per paying symbol:
  `iconKey`, `payouts` text, per-count `pay5`…`pay2`), `infoPaylines` (one item per line: `index`,
  `pattern`, `color` — drawn by a built-in `paylineGrid` component), `infoBlocks` (the screen's own
  section's blocks: `heading`, `body`, `iconKey`). Built-in components `infoSymbolRow`,
  `infoRuleBlock`, `paylineGrid` are the seeds' item cards; authors restyle them on the Components
  side (font, colours, art) like any component.
- **Navigation actions**: `infoNext`, `infoPrev`, `close` (registered actions, each projecting a flow
  pin as usual). Long rules pages scroll: the `infoBlocks` repeater lays out in a `column` inside a
  `scroll` box (wheel / drag), so text is never shrunk to fit.
- **Fonts**: every text node already has the Font Maker font dropdown; the seeds use
  `info.theme.fontFamily` when set, so `/config`'s font choice and the screens start the same.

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
| 4 | Scene Editor: `infoPage` role, sources, built-in cards, seeds, `<InfoScreens>` takeover, nav actions | invisible-components, engine-pixi-svelte | `check:info-screens`; game without info screens byte-identical |
| 5 | Optional: an HTML/PDF rules document export from the same `GameInfo` for certification | invisible-game-config | — |

Each phase is an engine/pipeline change: a branch, every current game builds and looks the same
when it has no `info` and no info screens (parity), runtime release on merge.
