# UI / feature inventory — reuse catalog

> **Purpose:** stop re-implementing things we already have (file browsers, tables, layouts, item UIs, selectors).
> Before building any recurring UI surface, find it here first. The `reuse-check` skill drives this.
> Keep this updated whenever a pattern is added, moved, or extracted into a shared component.

## Two reuse domains — you CANNOT share components across them

| Domain | Stack | Where shared code goes |
|---|---|---|
| **A — Launcher** | `apps/launcher-api`, SvelteKit 2 + Svelte 5 runes | extract to `packages/components-*` (e.g. `components-shared`, `components-ui-html`, `components-layout`) and import |
| **B — Python tools** | `services/atlas-tool`, `services/sheet-tool` — server-rendered HTML strings (`ui_server.py` / `sheet_server.py` + `ui.html`) + vanilla JS | extract to a shared module per the `iw_pipeline_common` plan (STATUS health-eval #3) |

A file browser can be one shared Svelte component **within** the launcher, but the Python `/fsbrowse` is a different world — do not try to "reuse" across the A/B line. The catalog tags each entry with its domain.

## Patterns

### 1. File browser / R2 picker
| # | Impl | Domain | File(s) | Status |
|---|---|---|---|---|
| | atlas-tool `/fsbrowse` R2 browser (returns INPUT_DIR-relative paths; reused by SETTINGS pickers + B10 card "Pick from R2") | B | `services/atlas-tool/ui_server.py` (`/fsbrowse`) | canonical for domain B |
| | Launcher **FTP Browser** (navigate/upload/download/delete/move, project-scoped) | A | `lib/server/ftpScope.ts` + `api/files/{list,download,upload,delete,move}/+server.ts` + `(app)/files/+page.svelte` | most complete A impl; **extract from here** |
| | Launcher **Editor asset library** (atlas/sheet/rig listing + region thumbnails + drag) | A | `lib/server/projectAssets.ts`, `api/editor/{assets,asset,regions}/+server.ts`, `(app)/editor/+page.svelte` | overlaps FTP browser; consolidate |
| | Rig viewer skeleton/project list | A | `static/rig-viewer/view.html` + `api/rig-viewer/skeletons` | bespoke (static page) |
| | **Region picker** `RegionPicker.svelte` — pick ONE frame of a project atlas or sheet: a closed bar naming the pick (`placeholder` while there is none, a × to clear), opened a list of the sheets, each unfolding to its frames as `RegionThumb`s (read lazily, one sheet at a time, through `editorRegions.client` `fetchRegions` → `GET /api/editor/regions`). `scoped` makes the pick `<manifest key>::<frame>` (`pickSheets.ts` says which key) | A | `(app)/editor/RegionPicker.svelte`; its sheet list is `pickSheetsFrom(...)` (`$lib/pickSheets.ts`). Hosts: the Scene Editor's properties and tilemap, `/symbols`, `/config`, `/cards`, and **Invisible Characters** (a still image in a cell, `(app)/characters/sheet/CellEditor.svelte`, and *One image for everything*, `SourceStills.svelte`), whose sheet list comes with the page's one read (`GET /api/characters/whole` `sheets`, `charactersRig.ts` `listCharacterSheets`) | **canonical region picker for domain A: import it, never write another.** Still under `(app)/editor/` and imported by relative path (as `RegionThumb` is, §5); extract to `$lib` with it |
| | **Rig select** `RigSelect.svelte` — a `<select>` of the project's rigs by bundle name, the shared library's marked `(shared)`, a stored name the project lacks kept and marked; an optional empty choice (`blank`) | A | `$lib/characters/RigSelect.svelte`. Hosts: Invisible Characters' Animation source card (the one rig, a rig per facing) and its rig cell editor. The list is the caller's (`GET /api/characters/whole` `rigs`) | new (2026-11-20): the first shared rig picker. `/config` (`data.spines`) and `/symbols` (`data.assets.spines`) each still build their own rig `<select>`; move them here when next touched |
| | **Touch scheme select** `TouchSchemeSelect.svelte` — a `<select>` of the project's touch schemes by name, with **None**; it gives one online class its scheme (`arcade.online.touch.characters`). No style of its own: each host gives it its selects' look. The labels and the one-line summary of a scheme are beside it (`touchSchemeText.ts`) | A | `$lib/touch/TouchSchemeSelect.svelte`. Hosts: Game Config's Mouse and touch card (the character table) and Invisible Characters' Online class card; both write the pick with `config/touchDoc.ts` `setClassTouchScheme` | new (2026-11-21, in review). A scheme is edited in `/config` only; any other page that names a class's scheme uses this select and links there |

→ **Target shared component:** `<R2Browser>` (domain A) backed by one gated, project-scoped list endpoint. The FTP version (`ftpScope.ts`) is the reference for scoping.

⚠️ **A 5th browser was deliberately NOT built (2026-08-26).** The Flipbook Video mode needs a
source-image picker whose returned paths the atlas-tool's ref resolver can consume (`sheets/…`,
`sheet_src/…`, input-rooted `refs/…`). A launcher-side picker would have to reproduce that
per-root relativization and would drift from it, so `/flipbook`'s picker **proxies the domain-B
`/fsbrowse`** through `api/flipbook/video/[...path]` instead. Precedent worth copying when a
domain-A surface needs paths only a domain-B resolver defines — but note it does NOT make
`/fsbrowse` a domain-A component: it is reachable only through that gated, allow-listed proxy.

**Still true after the picker grew two more sources (2026-08-27).** The Flipbook video picker now
offers three tabs — project files, an atlas REGION, and a file from the author's computer — and the
first is unchanged: it is still the proxied `/fsbrowse`, precisely because that is the only thing
that knows the per-root relativization. The other two are not browsers. A region is not a file and a
local file is not in the project, so each has to BECOME one: both are written to
`input/refs/flipbook/<name>` by a presigned PUT (`api/flipbook/source-url`, which mints the key and
the matching `refs/…` ref in one place so the two cannot drift) and the tool resolves the result
through its normal INPUT_DIR routing. The rule to carry forward: **do not add a fourth browser —
add a source that ends in a ref the tool already resolves.**

**Nor is `/comfyui`'s volume model list (2026-11-16).** `$lib/comfyui/VolumeModels.svelte` lists the RunPod Network Volume's model files inside "What's installed", grouped by folder. It reuses that panel's folder `<details>` shape, `ConfirmDialog` for the two-step delete, `askText`, `IconButton` and `InfoTip`. It isn't a browser: there's no navigation, the store is not R2, and nothing is project-scoped. Its upload is a source that ends in the R2 mirror, the same rule as the Flipbook picker's.

**Nor is the Invisible Model Viewer's model list (2026-11-18).** `(app)/models/+page.svelte` lists a project's 3D models (`models/<id>/model.json`) as the Characters page lists characters: one row per record, opened on the right, no folders and no navigation. A master GLB enters through its own dialog (`UploadDialog.svelte`, a `ConfirmDialog` with a `body`): a presigned PUT to a staging key, then a register that validates and commits it. To browse or delete the files themselves, the FTP Browser is the tool.

### 2. Table / data-grid view
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| Localization grid (rows = strings, cols = languages, editable cells) | A | `(app)/localization/+page.svelte` | bespoke |
| Admin tables ×7 (users, roles matrix, projects, clients, games, sessions) | A | `(app)/admin/+page.svelte` (1279 lines) | bespoke, monolithic |
| Win Text grid (rows = symbols, cols = match counts, editable cells; placeholder shows the inherited value) | A | `(app)/win-text/+page.svelte` | bespoke — 3rd instance; **extract next** |
| Pipeline Changes **Check 2 games table** (rows = current games, cols = Build / Game tests / Looks the same; read-only, "Show all N" fold) | A | `(app)/pipeline/+page.svelte` | bespoke — 4th matrix instance (read-only, so the simplest to move first); copied from the admin tables' styling, logged for the `<DataTable>` extraction in `docs/status/launcher.md` "Open items" |
| Profiler **Readings** table (two-row header: Idle / Spinning / Round × fps / p95 / >33, a Keep checkbox), **Devices** table (the same two-row header per device group and, opened, per build; cells coloured by budget verdict, lines on hover) and **Builds** table (a stacked category bar per row, verdict-coloured Shipped / GPU MB, a Devices column of verdict pills, Keep, links), plus the build detail's category and readings-on-build tables; the **Findings** table (Severity pill / Finding with detail lines / Saving or "unmeasured" / Owner / Evidence links, Owner and Device filter selects in the `SectionCard` header) and the **Compare** table (two reading pickers, rows grouped by phase, A / B / B − A coloured better or worse); the **Budgets** grid (rows = metric × phase per device-class card, warn / fail number inputs pre-filled with the effective line, the studio default beside them, a reset `IconButton` on an overridden row) | A | `(app)/profiler/+page.svelte`, `DevicesTab.svelte`, `BudgetsTab.svelte`, `FindingsTab.svelte`, `CompareTab.svelte`, `VerdictBadge.svelte` | bespoke — the read-only tables count toward the `<DataTable>` extraction; the Budgets grid is the **2nd instance** of the Win Text grid's "show the inherited value" need (here pre-filled, the default in its own column). `VerdictBadge` (pass / warn / fail / not enough data / no budget pill) is Profiler-local. The page's **tab bar** (Readings / Devices / Builds / Findings / Compare / Budgets, arrow keys, `?tab=`) is copied from Pipeline Changes' `role="tablist"`: no shared tab component exists yet |
| Model Viewer **Tiers** table (rows = quality tiers: published, LODs, top-level triangles, download, GPU memory; the chosen tier's levels and maps under it; read-only), the **validator report** tables (a state dot, the fact, its value, a note and the issue code, one `SectionCard` per part) and the **Overrides** grid `ProfileGrid.svelte` (rows = LOD window and each map, columns = tiers; every cell a select showing the value in effect, the layer it comes from under it — This model / Game Config / Default — and a reset `IconButton` when this layer sets it) | A | `(app)/models/TiersCard.svelte`, `ReportCards.svelte`, `ProfileGrid.svelte`, `SettingsCards.svelte`, `ProjectDefaultsCard.svelte` | bespoke — the read-only tables count toward the `<DataTable>` extraction; the Overrides grid is the **3rd instance** of "show the inherited value" (after Win Text and the Profiler's Budgets), here with the SOURCE of the value named per cell. `ProfileGrid` takes its layer as a prop: the model's own Overrides card and the Game Config layer (`ProjectDefaultsCard.svelte`, per class) are the same grid, and both cards' LOD screen sizes are `ScreenSizeFields.svelte`. The tier switcher is `<CanvasModeBar inline>` (§9) |

| Flipbook **Characters** mode: the **Clips grid** (rows = a character's states, or its sheet's actions; columns = its facings in two groups, drawn and mirrored, the second group absent when nothing is mirrored; each cell's glyph the game's own answer for that cell, a cell the sheet names a clip for in a double border) and the **plan** table of Make clips from a sheet (a tick, the run with its first frame's `RegionThumb`, the clip it makes, a status chip) | A | grid: `$lib/flipbook/CharacterClipsGrid.svelte`. It takes a block (`look`) or a character sheet (`sheet`), with `grid` = `characterGrid` of that same one, and has three hosts: Flipbook's Characters mode (`onOpen`: a cell that plays a clip opens it), Invisible Characters' Actions card (`onCell` + `selected`: every cell is a button, an empty one too, and the host shows its own cell editor, `(app)/characters/sheet/CellEditor.svelte`; `onCell` is read before `onOpen`) and Invisible Characters' Whole view (neither ⇒ cells are not buttons). Plan: `(app)/flipbook/CharacterPanel.svelte`; what each cell says is `$lib/flipbook/characterSet.ts` (`characterGrid`, `cellKey`, `planCharacterClips`) | bespoke — the grid itself edits nothing (the host's cell editor does) and counts toward the `<DataTable>` extraction; its extra needs are a visible gap between two column groups and a selected cell. **Its table is extracted (2026-11-20): `$lib/flipbook/FacingGrid.svelte`** owns the markup and every style (rows, the two facing groups, the cell box in its four looks `made` / `mirrored` / `standIn` / `none`, the double border of a named cell, the selected outline); a host says what a cell is and renders its inside as a snippet (`.mark`, `.fr`, `.dot`). Two hosts: `CharacterClipsGrid` (clips and still images) and **`$lib/characters/RigActionsGrid.svelte`** (a character drawn as a rig: each cell the rig animation the game resolves, `characterSheetRigGrid.ts` `rigGrid`; an empty cell shows what it finds by name). A third grid of actions × facings uses `FacingGrid`; do not copy its CSS |

→ **A long table pages; it does not render every row.** Game Config's Zones and Zone rules tables
(`(app)/config/PagedRows.svelte`, 2026-11-24) show 50 rows, then a filter box and **Show 50 more**
/ **Show all N**; the host still renders its own `<table>` (a snippet), and each row keeps its
index in the list, which is what a setter takes. A row just added is shown past the page, and the
filter applies only while the table pages. Its pure half is `config/zones.ts` `pageRows`.
Fold it into the `<DataTable>` extraction when that happens. **A picker of every id in every row
is rows × ids DOM:** Salmons' 1,293 zone rules each held a `<select>` of its 1,307 zone ids, 1.69 M
`<option>`s and 28 s to first paint. Give the rows one `<datalist>` and an `<input list>` each.

→ **Target:** a small `<DataTable>` (columns def + rows + per-row actions) in `components-shared`. Would simplify admin (health-eval #3), localization, and win-text. The win-text grid adds a requirement the other two don't have: a cell's **placeholder** renders its inherited/effective value, so the extraction needs a per-cell "fallback display" hook.

⚠️ **The Invisible Sound library list is NOT a 4th instance** — do not count it toward the extraction. Every impl above is a MATRIX (rows × columns of same-typed cells, one entity per row and one attribute per column); `/sound` is a per-entity row of heterogeneous controls (play button, text, select, number, toggles, a `<details>` metadata panel). A `<DataTable>` built to cover both would be a layout engine, not a table. See §13.

### 13. Per-entity editable list (row = one record, mixed controls)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| Invisible Sound library — sectioned rows: audition button, name/kind/section, duration, volume, loop, approve pill, delete, plus a collapsible provenance panel | A | `(app)/sound/+page.svelte` | first instance — build the 2nd against this, extract on the 3rd |
| Director **Art plan** rows — one row per (region group, chain): a chain line, the regions it covers, then per step a pipeline / size / variants select row, the card's purpose and licence chip, a collapsible settings panel, a remove button; red rule errors under the row | A | `(app)/director/[runId]/+page.svelte` (`artPlanPanel` snippet) + `(app)/director/artPlan.ts` (pure view and edits) | 2nd instance (built against `/sound`'s layout, not shared: the page's scoped styles) — extract a per-entity list on the 3rd |
| Invisible Characters **Actions** table — one row per action of a character sheet: ↑ / ↓ order buttons, id and name inputs, a list of trigger chips (each its own select or input by kind, a × to remove, a "＋ Add" select), play / cut-by / again / stands-in selects, a priority number whose placeholder is the value in effect, a bin; an add row at the foot; refusals and notes under the table | A | `(app)/characters/sheet/ActionsCard.svelte` + `$lib/characters/characterSheetActions.ts` (pure edits, each returning why it is refused) | **3rd instance — the extraction is due and not done**: it is a `<table>` with the sheet cards' shared `table.rows` styles (`SheetCards.svelte`), built against neither earlier one. The Variants and Points tables of the same sheet (`SourceCard.svelte`, `DrawCard.svelte`) are the same shape in small. Tracked in `docs/status/game-families.md` open item 16 |
| **Audio audition** — ONE shared `<audio>` element for the whole list (not one per row), src swapped on play, plays at the row's authored volume so what you hear is what the game plays | A | same file | the reusable bit if a second tool ever previews audio |
| **Upload drop-zone** — drag/drop + "choose files", `accept` derived from the shared extension whitelist, per-file progress, client-side duration measured with `decodeAudioData` before the POST | A | same file | ditto |

→ Distinct from §2: there are no columns, and a row's controls differ by field type. If a second tool needs one, copy from `/sound` rather than reinventing, and extract on the third (the rule §2 is living out). The third now exists (the Actions table): the next per-entity list is built on the extraction, not copied.

⚠️ **The Invisible Sound library list is NOT a 4th instance** — do not count it toward the extraction. Every impl above is a MATRIX (rows × columns of same-typed cells, one entity per row and one attribute per column); `/sound` is a per-entity row of heterogeneous controls (play button, text, select, number, toggles, a `<details>` metadata panel). A `<DataTable>` built to cover both would be a layout engine, not a table. See §13.

### 14. Generated-variant gallery (N AI results for one prompt, pick one)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| Atlas Maker per-region variant gallery (thumbs + seed lock + delete) | B | `services/atlas-tool/ui_server.py` (`/vthumb/`, `/vfull/`, `_serve_variant`) | reference B impl |
| Flipbook **Video mode** results grid (self-playing animated-WEBP tiles on a checkerboard, seed copy, per-tile status/error) | A | `apps/launcher-api/src/routes/(app)/flipbook/VideoMode.svelte` | first A impl |
| Director **Live run region gallery** (per-group tiles with a status chip and the art director's pick as the thumb; the region detail puts the mockup crop beside the variants A–H on a checkerboard, marks the pick, puts the finished tile beside them, lists "How this was made" (one thumbnail per recipe step, through the same `variant` route), and opens any image full size in a `<dialog>` lightbox; images come through owner-scoped launcher routes `…/runs/<id>/{image,variant}`, never from R2 or atlas-tool directly) | A | `apps/launcher-api/src/routes/(app)/director/[runId]/+page.svelte` (`regionDetail` snippet, `.tiles`, `.variants`, `.lightbox`) + `liveRun.ts` (the event folding) | 2nd A instance — extract a `<VariantGallery>` with the Flipbook grid on the 3rd |

→ Same idea either side of the A/B line (generate N, browse, pick one), so keep them visually
consistent like §4 — but they cannot share code. The A impl needs no `<video>`: an animated WEBP
plays and loops in a plain `<img>`, and the checkerboard is load-bearing (it is how the author
sees whether the cutout produced real alpha).

### 13. Per-entity editable list (row = one record, mixed controls)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| Invisible Sound library — sectioned rows: audition button, name/kind/section, duration, volume, loop, approve pill, delete, plus a collapsible provenance panel | A | `(app)/sound/+page.svelte` | first instance — build the 2nd against this, extract on the 3rd |
| **Audio audition** — ONE shared `<audio>` element for the whole list (not one per row), src swapped on play, plays at the row's authored volume so what you hear is what the game plays | A | same file | the reusable bit if a second tool ever previews audio |
| **Upload drop-zone** — drag/drop + "choose files", `accept` derived from the shared extension whitelist, per-file progress, client-side duration measured with `decodeAudioData` before the POST | A | same file | ditto |

→ Distinct from §2: there are no columns, and a row's controls differ by field type. If a second tool needs one, copy from `/sound` rather than reinventing, and extract on the third (the rule §2 is living out).

### 3. Page layout
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| Full-bleed page shell (B16/B17) — home, admin, tool pages | A | `(app)/+page.svelte`, `(app)/admin/+page.svelte`, tool pages | pattern, not componentized |
| 3-pane editor grid (library / canvas / properties) | A | `(app)/editor/+page.svelte` | bespoke |

→ **Target:** a `<FullBleedPage>` / section primitives so the B22 beauty-pass sectioning is defined once.

### 4. Item UI / floating toolbar (attached to a selected object)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| Editor item overlay (W×H, name, delete/lock, anchor, scale, z-order; tracks pan/zoom) | A | `apps/launcher-api/src/lib/.../EditorItemOverlay.svelte` | reference A impl |
| Sheet Maker selected-sprite panel + bottom toolbar | B | `services/sheet-tool/ui.html` | the visual model B18 says to mirror |

→ These two are **intentionally meant to look alike** (B18). Keep them visually consistent; can't share code across A/B.

### 5. Region thumbnail (crop a frame from an atlas/sheet page)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| Editor `RegionThumb.svelte` (9-arg drawImage crop, trim offsets) | A | `apps/launcher-api/src/lib/.../RegionThumb.svelte` | reference A impl |
| `regionCrop.ts` — the same geometry, but at NATIVE size and out to a PNG blob (`cropRegionToPng`), for feeding a region to an image model, or to its pixels (`cropRegionToImageData`, one canvas path for both) | A | `(app)/editor/regionCrop.ts` | 2nd A consumer of the geometry; used by `/flipbook`'s video source picker and the Prop card's Fit to picture (a tree's alpha, `treeFit.client.ts`) — read a region's pixels here, never a new loader |
| Flipbook **Characters** directions preview — `RegionThumb` itself, at a FORCED scale instead of a fit: a clip drawn with its box a given width (a block's `displayWidth`, a sheet's `draw.width`), its feet on a fixed point, mirrored by a CSS scale about that point. The thumbnail is handed a window that holds the box and all the art (`box` prop, through `applyClipBounds`) and sized so that window lands at the wanted scale; the overlay is `boundsFit`'s `boxRect` | A | `$lib/flipbook/CharacterDirections.svelte` (shared by Flipbook's Characters mode, Invisible Characters' Whole view and its Actions card) + `$lib/flipbook/characterStage.ts` (`clipStage`, pure) + `$lib/flipbook/clipDrawing.ts` (`clipDrawing`: a clip's frames stated against its stage with the feet on the drawn canvas, and `clipMirror`; pure). Like the grid it takes `look` or `sheet`; the compass has only the facings the character has (`compassAreas`: a side view is two tiles). `picked` is bindable (the state shown), and with `onCell` + `selected` every facing is a button that tells the host which cell was pressed, so the grid and the preview select the same cell | reuse, not a new renderer — copy this when a thumbnail must be drawn at a known scale rather than fitted. A sheet's **still image** is drawn too, as the clip of one frame the game makes of it (`characterSet.ts` `clipsWithStills`, added by the preview itself so every host gets it). A character drawn as a **rig** has its own preview on the same compass, `$lib/characters/SheetRigPreview.svelte` (the game's rig look on one Pixi canvas). **One character turning** (Invisible Characters' View card) is `$lib/characters/SheetTurnPreview.svelte`: the same parts through `clipDrawing.ts`, driven by the game's animator (`sheetTurn.ts`), with a sheet's lean as a CSS rotation about the feet outside the mirror; its rig is `SheetTurnRig.svelte` (the game's look, drawn on demand, no ticker). Reuse `clipDrawing` for any new host that draws a character's clip on its place; do not copy the stage maths. Remaining: `RegionThumb` / `editorRegions.client` still live under `(app)/editor/` and are imported from `$lib` by relative path; extract them to `$lib` |
| Sheet Maker region rendering | B | `services/sheet-tool/ui.html` (canvas) | **reference B impl** — `computeBbox` (alpha-bbox scan) + the `#viewport` cursor-anchored wheel zoom |
| Atlas Maker **Region Overlay Inspector** (`/atlasview`) — rect + measured art alpha bbox + trim frame over a composed page, zoom/pan, FILLS/INSET verdict | B | `services/atlas-tool/ui_server.py` (`ATLASVIEW`, `_view_region`, `_atlasview`) | ported from the Sheet Maker's idiom above; the only atlas-side region renderer |

→ **Backlog (domain B, not done here):** the two B impls now both carry an
alpha-bbox scan + a cursor-anchored wheel zoom, and `ATLASVIEW`/`ui.html` each
duplicate the `.iw-toolbar` chrome. Extraction into `services/_shared/iw_common`
(alongside `banner`/`context`/`imgcache`/`storage`) is the obvious next step —
an `iw_common.regionview` (bbox scan + footprint/trim geometry for
rotated/trimmed frames) and an `iw_common.chrome` (tool-bar HTML+CSS). Deferred:
the inspector was scoped as a diagnostic. Within `ui_server.py` the tool-bar CSS
is at least now single-sourced (`IW_TOOLBAR_CSS`, shared by `PAGE` + `ATLASVIEW`).

### 6. Client/project selector (header)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| Launcher two-step CLIENT→PROJECT header selector | A | `(app)/+page.svelte` | ⚠️ **buggy — see STATUS B23**; rebuild before reusing |
| atlas-tool / sheet-tool top-bar project dropdown | B | `ui_server.py` / `sheet_server.py` top bar | |

### 7. Tool top bar / cross-tool nav
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| **`ToolTopBar.svelte`** — emblem (→ home) + current tool name + online-tool switcher (`TOOL_BAR_ORDER`); now OWNS the `<header class="iw-toolbar">` chrome + a `meta` snippet for page right-side content, so consumers no longer wrap it — they just render `<ToolTopBar>` and pass page meta via `{#snippet meta()}` | A | `apps/launcher-api/src/lib/ToolTopBar.svelte` + `roles.ts` (`TOOL_BAR_ORDER`, `toolBarItems`) | **canonical for domain A** — used by all launcher tool pages |
| **Bar twin** (`.iw-toolbar`) — same emblem/name/switcher, vanilla HTML/CSS/JS, fed by `?home`+`?tools` | B + static | `apps/launcher-api/static/rig-viewer/view.html` (rig viewer), `services/atlas-tool/ui_server.py` (`IW_TOOLBAR`), `services/sheet-tool/ui.html` | **canonical twin** — mirror `ToolTopBar.svelte`; copy the `ICON` map + renderer from `view.html` when adding a new non-Svelte tool |
| Launcher Emblem header | A | `$lib/Emblem.svelte` | brand mark (consumed by `ToolTopBar`) |

→ **Design + decisions:** `docs/design/unified-tool-bar.md`. The launcher bakes the role-gated tool list into the redirect (`toolBarParams` in `lib/server/toolBar.ts` → `?home`+`?tools`); every switcher link routes back through the launcher (no per-tool secret baked). The B/static twin is kept visually identical to the Svelte original by convention (B18-style).

### 8. Server gate + active-scope resolution (not UI, but the #1 duplicated thing)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| Shared `gate()` + `assertAllowed` + `allowedPrefixes` (session-bound R2 routes) | A | `lib/server/toolScope.ts` (`ftpScope.ts` is the FTP browser's thin wrapper over it) | **canonical — use this** |
| `resolveToolScope` (tool page loaders) · `resolveActionScope` (their save actions — a refused `?project=` is a 403, never a fallback) · `requireProjectScope(user, project)` / `requireOptionalProjectKey` (API routes that take a project from the request — 403 unless `canAccessProject`; the optional form for routes where no project means the shared library) · `sessionProjectScope(user, token)` (the session's stored project, re-checked — for a route that reads the session outside `gate()`) | A | `lib/server/toolScope.ts` | **canonical — use this**; never resolve a request's project on the tool grant alone, and never read the stored session project raw via `getActiveProjectKey` / `getActiveScope` (`check:launcher-gates` scans for both) |
| Inline duplicate gates (editor, localization, atlas, sheet, rig, storybook) | A | each route's `+page.server.ts` / `+server.ts`; `lib/server/storybooks.ts` (`requireStorybookAccess`, mirrors rig's) | duplicated; consolidate (health-eval #4) |

→ Two divergent `allowedPrefixes()` exist (editor allows `spines/_shared/`, ftp doesn't). Reconcile into one parameterized definition.

### 9. Floating canvas mode/device bar (segmented control over a canvas)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| **`CanvasModeBar.svelte`** — generic floating segmented control, top-centre of a `position:relative` canvas (`options`/`value`/`onChange`, generic over the value type) | A | `apps/launcher-api/src/lib/CanvasModeBar.svelte` | **canonical for domain A** — used by the editor's device selector (`DESKTOP/TABLET/LANDSCAPE/PORTRAIT`) |
| Rigger `#modeBar` (`Preview/Setup/Animate`) — same `.seg` look, vanilla HTML/CSS | static | `apps/launcher-api/static/rigger/view.html` | the visual model `CanvasModeBar` mirrors; can't share code across the Svelte/static line |

| **Choice tiles** — a choice of a few kinds where each needs a line saying what it is (a segmented control has room for a word): a row of `role="radio"` tiles, name over one line of description, the one in force tagged | A | `(app)/characters/sheet/SourceChoice.svelte` (a character's animation source: frame clips, a rig, still images; the kinds and their lines are `sheetCore.ts` `SOURCE_KINDS`). Used on the Animation source card and, as ways to start a sheet, on the Character sheet card | bespoke, one tool (2026-11-20). A second such choice should lift it to `$lib/ui` with the options as a prop |

→ Build any new on-canvas mode/device switcher (Svelte tools) with `<CanvasModeBar>` — don't re-roll header pills. The static rigger twin is kept visually identical by convention (like the tool-bar twin in §7).

### 10. Save-state machine + save-status pill (etag/dirty/conflict/autosave)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| **`SaveState`** (rune helper) — the save/dirty/etag/conflict/autosave state machine: injected transport, held ETag re-adopted per save, `idle/saving/saved/error/conflict/scope-mismatch`, no-re-arm-on-conflict, force, create-path, two debounce semantics (`resetDebounceOnEveryEdit`: flow trailing / editor leading) | A | `apps/launcher-api/src/lib/saveState.svelte.ts` | **canonical for domain A** — every authoring tool's save logic routes here (multi-user-concurrency Phase 2a) |
| **`SaveStatusBadge.svelte`** — the shared save pill (saving/saved/dirty/error/conflict/scope-mismatch + Save/Retry/Reload theirs/Overwrite actions), driven by a `SaveState`; parameterized for the editor/flow pill drift (`okAccent`, `actionClass`, `overwritable`) | A | `apps/launcher-api/src/lib/SaveStatusBadge.svelte` | **canonical for domain A** — the pill for editor + flow-v2 (doc + library); banner/`confirm()` tools drive their bespoke conflict UX off the same `SaveState` |
| **`LeaseState`** (rune helper) — the CLIENT soft-lease lifecycle (acquire → heartbeat → takeover → release) against `POST /api/lease`; exposes reactive `held` / `readOnly` / `heldBy`; `enabled:false` no-ops; fails open (never wedges) before acquire / on error; a lost heartbeat flips read-only + stops beating | A | `apps/launcher-api/src/lib/leaseState.svelte.ts` | **canonical for domain A** — a tool wires `blockWhen: () => lease.readOnly` into its DOC `SaveState`; wired into editor + flow-v2 (multi-user-concurrency Phase 2c); the per-item tools re-key it to the open item with `switchDoc` (fx, flipbook, components, shaders, and the Model Viewer per model); other tools = later 2c-rest |
| **`leaseOnce()`** — a doc's edit lease taken for ONE write from a tab that does not have the doc open, and given back (`{ held, release }`, or the holder's name). A `LeaseState` started and released; it fails open as `LeaseState` does, so the write's ETag stays the floor | A | `apps/launcher-api/src/lib/flipbook/leaseOnce.ts` | used by `/flipbook` Characters (a Bounds box put on many saved clips; a character's facings saved into its component). Move it beside `leaseState.svelte.ts` when a second tool writes docs it does not have open |
| **`PresenceBanner.svelte`** — the read-only banner shown when another user (or your own other tab, `heldBy.mine`) holds the edit lease: names the holder, "active N ago", and an always-enabled **Take over**; driven by a `LeaseState`, renders nothing when `!lease.readOnly` | A | `apps/launcher-api/src/lib/PresenceBanner.svelte` | **canonical for domain A** — the presence/takeover surface; sits in the tool chrome next to `SaveStatusBadge` |

→ Any new authoring tool with a save MUST build on `SaveState` (thread the ETag, adopt the lease via `LeaseState` + `blockWhen`) rather than re-rolling dirty/etag/conflict — a hand-rolled `fetch`+`putObjectText` is the regression the review gate exists to catch. Render the common pill with `<SaveStatusBadge>` and the read-only/takeover surface with `<PresenceBanner>`; keep a bespoke conflict UX (like components' versioned `confirm()`) driven off `state.status`/`state.message`, not re-invented. Lease only the tool's OWN per-project doc — GLOBAL `_shared/*` keys (flow-v2 library, editor templates/kinds) stay unleased (a per-project lease can't cover them; their `If-Match` CAS is the floor). The transport callback is the seam where a form action and a `fetch` both fit.

### 11. Colour picker (swatch + popover) + gradient editor (multi-stop ramp)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| **`ColorField.svelte`** — Photoshop-style picker: swatch button → fixed-position popover (SV square + hue slider + hex entry). Click-drag with pointer capture (keeps tracking outside the picker), stays open while picking, commits & closes on click-away, Esc reverts. `#rrggbb` in/out via `bind:value` **or** `value` + `oninput`/`onchange(hex)`; `disabled`; `title`; `class`. | A | `apps/launcher-api/src/lib/ColorField.svelte` | **canonical for domain A** — used by config (paylines, bet-mode card params), editor (fills/tints/strokes/shadow/rect), symbols (highlight/win-line/glow/text/overlay tint), fx (particle tint), fonts (fill/gradient/outline/shadow) |
| **`color-field.js`** — vanilla twin (no framework): an *enhancer* that upgrades every `<input type="color">` into the same popover, keeping the native input as a hidden value-holder (preserves id/class/value, fires `input`/`change`). Auto-runs on load + MutationObserver for dynamically-added inputs. Same HSV maths + behaviour as the Svelte one. | static / Python | `apps/launcher-api/static/shared/color-field.js` (canonical) · `services/atlas-tool/color-field.js` (inlined copy — separate origin) | used by rig `view.html` (bg) and the atlas-tool FX `color` param; a separate-origin copy can't be shared, kept identical by convention (like §7/§9) |

| **`GradientBar.svelte`** — Photoshop-style gradient editor: chequered ramp + a rail of house-shaped colour stops. Click the rail to add a stop (seeded with the colour the ramp already shows there), drag to move, drag it off the rail or press Delete to remove, arrow keys nudge; a diamond per gap is Photoshop's **midpoint** (where the 50/50 blend lands); per-stop **opacity**; `Delete` / `Reverse`. Props: `bind:stops` (`GradientStop[]`), `startLabel` / `endLabel` (what the ramp's ends mean in the caller's space), `disabled`. Uses `<ColorField>` for the stop colour. | A | `apps/launcher-api/src/lib/GradientBar.svelte` + `$lib/gradient.ts` (model + maths) | **canonical for domain A** — used by fonts (the Generate tab's gradient fill) |

→ **`$lib/gradient.ts` is the renderer-agnostic half** — keep the model there, not in the tool. A `GradientStop` is `{ at, color, alpha, mid }`; neither CSS nor Canvas has a midpoint, so `flattenStops()` resolves that power curve into plain offset/`rgba()` samples and **every** consumer paints the identical ramp: `cssGradient(stops)` for HTML/CSS, `applyStops(target, stops)` for anything with `addColorStop` (Canvas 2D's `CanvasGradient`, PIXI 8's `FillGradient` — the `ColorStopTarget` interface is structural for exactly that reason). `normalizeStops()` salvages arbitrary parsed JSON and `stopsFromPair()` upgrades a legacy two-colour doc, so a tool adopting the bar can migrate its saved docs without inventing a shape. To re-plug it anywhere in the launcher: store `GradientStop[]` in your doc, render `<GradientBar bind:stops={…} startLabel=… endLabel=… />`, and paint with the helper for your renderer. No domain-B (Python/static) twin exists yet — a vanilla one would follow the `color-field.js` pattern in this section.

### 12. Tool loading screens (boot splash vs in-tool overlay)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| **`BootSplash.svelte`** — the CRT boot splash: black screen, phosphor green, scanlines + vignette + power-on sweep, ASCII emblem + BIOS dateline, then a typed `> phrase ..... [ OK ]` loop. Props `tool` / `version` / `phrases` / `ready` / `minMs` / `onfinished`; the parent flips `ready` and the splash finishes its line (never before `minMs`) and calls `onfinished`. Mounted by `(app)/+layout.svelte` for every client-side navigation to a TOOL route (>200 ms) | A | `apps/launcher-api/src/lib/BootSplash.svelte` + `bootPhrases.ts` (per-tool WORK pools) | **canonical for domain A** |
| **`boot-splash.js`** — vanilla twin: auto-installs on parse (`<script data-tool="…" data-phrases="a\|b" [data-settle-ms]>` first in `<body>`), lifts on `IWBoot.done()`, falls open on `window.load`+`data-settle-ms` (400 ms) and a 20 s cap | static | `apps/launcher-api/static/shared/boot-splash.js` — used by `static/{rig-viewer,rigger}/view.html`, and injected into the launcher shell by `hooks.server.ts` for a HARD load of a tool page (`data-settle-ms="8000"`; the root `+layout.svelte` calls `IWBoot.done()`) | canonical for the static line |
| **`splash_html()`** — Python twin, served as the instant first byte for `GET /` (the real UI is background-fetched at `?fast=1` and swapped in) | B | `services/_shared/iw_common/splash.py` — used by atlas-tool + sheet-tool | canonical for domain B |
| **`BusyOverlay.svelte`** — the in-tool loader: dimmed veil + card (spinner, `label`, `detail`, optional `progress` bar), `position: 'absolute' \| 'fixed'` | A | `apps/launcher-api/src/lib/BusyOverlay.svelte` — reference use: the Editor canvas' asset-load overlay | **canonical for domain A** |
| Rigger `#loadingOverlay` (`showLoading()`/`hideLoading()`) — same idea, vanilla | static | `apps/launcher-api/static/rigger/view.html` | the static twin; keep visually aligned |

→ **Both halves of "a tool is opening" are covered:** a CLIENT-SIDE navigation mounts `<BootSplash>` from `(app)/+layout.svelte`; a HARD load — typed URL, refresh, a link out of a static tool, or an in-tool full navigation (Flipbook's `window.location.href = '/flipbook?clip=…'`) — has no app running yet, so `hooks.server.ts` injects the vanilla twin into the shell at `<!--iw-boot-splash-->` and the root `+layout.svelte` lifts it on mount (the root, so an error page lifts it too). Tool pages are `ssr = false`, so without this a hard load sits on a blank shell. Any new full-page navigation to a tool inherits this for free — it is keyed off `TOOLS[].url`, not per-page wiring.

→ **One OPEN, not one document — the splash latches across a hop:** the `handsOff` rule above covers a launcher route that redirects to a *different origin*, but plenty of tool opens legitimately span two documents on the SAME origin: `/rigger` → `/rigger/view.html`, and every in-tool full navigation (`/fx?effect=…`, `/flipbook?clip=…`, Editor → Component Editor). Each document boots its own splash, so the second replaying the power-on sweep, ASCII logo and BIOS dateline is what reads as the CRT firing twice. `splashTrail.ts` (Svelte) and the inlined twin in `boot-splash.js` (vanilla) share a `sessionStorage` heartbeat — per-TAB, and it survives a document navigation — rewritten on every 60 ms poll tick, so it means *a splash was on screen a moment ago* rather than *a splash started recently* and the latch holds however long the first one ran. Within `HANDOFF_MS` (1500) the new splash CONTINUES: no sweep (`.warm` / `.iw-warm`), no logo, no BIOS, no `minMs` floor — it picks up at the phrase loop and the two documents read as one boot. Cross-origin (the Python tools) can't see the storage, which is exactly why `handsOff` still exists. Covered by `node scripts/verify-boot-splash.mjs`, which runs the real splash source over stubbed DOM with one shared storage and asserts cold→full, hop→continue, expired→full again.

→ **The trail is the diagnostic.** A double crosses a document boundary, so no single page can be watched to catch it and "it happens every now and then" never turns into a reproduction. Every splash start is recorded — URL, nav type (`navigate`/`reload`/`back_forward`), impl — and a continuation logs the document it continued FROM. After a suspected double, read `window.__IW_SPLASH_TRAIL__` in the console: the two halves name themselves.

→ **Exactly ONE splash per open — a tool that redirects out of the app is flagged `handsOff`:** `/atlas`, `/sheet`, `/rig-viewer` and `/rigger` don't render a launcher page, they `redirect(303)` to another document (the Python origin, or the static `view.html`) that boots this same CRT itself. A client-side click still starts as a SvelteKit navigation, and SvelteKit finishes a redirect to a non-route URL with `location.href` — so without the flag `<BootSplash>` plays for the hop and the destination then plays its own from the top: the screen runs twice. `ToolDef.handsOff` marks them and `(app)/+layout.svelte` skips the splash; the destination owns the loading screen. Set it on any new tool whose route redirects to a document that carries its own splash.

→ **The split is the rule, not the styling:** a tool that is still OPENING (nothing usable on screen yet) shows the **CRT boot splash** — the same screen on every stack, so opening any Invisible tool feels identical. A tool that is ALREADY open and is loading/updating a part of itself (assets, a document, a publish) shows the **dimmed overlay + card**. Never boot-splash an in-tool load, and never spinner-card a tool boot. The three boot-splash impls exist only because the three origins can't share code — keep them visually identical (same convention as the tool-bar §7, mode-bar §9, and colour-field §11 twins).

→ Every colour input in a Svelte tool uses `<ColorField>`; every colour input in a static/Python tool is covered by `color-field.js` — do NOT reach for a bare `<input type="color">` (the OS picker closes on the first click, can't be click-dragged, and looks different per platform; that inconsistency is exactly what this replaced). Svelte callers that store a NUMBER keep their `hexFrom()` / `fromColorInput()` conversions around the `#rrggbb` boundary; the vanilla enhancer needs no wiring — include the script and it upgrades native inputs in place, so existing `.value` reads and `input`/`change` listeners keep working. `services/atlas-tool/color-field.js` is a byte-identical copy of the canonical file (separate Railway origin can't reference it); keep them in sync, same as the tool-bar/emblem twins in §7.

### 16. Run picker (choose one of N past generations)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| **`RunPicker.svelte`** — popover list; each row is a lazy thumbnail + the line you recognise the run BY + dim meta, with a live/bad status dot | A | `apps/launcher-api/src/lib/RunPicker.svelte` | **canonical for domain A** — used by `/flipbook` 🎬 Video's session rail |
| Atlas Maker region-variant strip (thumbs of one region's generations) | B | `services/atlas-tool/ui_server.py` (`/vthumb/`) | reference B impl — see also §14 |

→ Built because a native `<select>` cannot show a picture, and a list of generated runs is close
to unusable without one: every row renders as the same recipe name plus a count and an age, which
identifies the RECIPE and not the run (owner report on 🎬 Video, 20+ rows all reading
"Wan 2.2 I2V — flipbook source · 10 · 3d ago"). The two things that tell runs apart are what was
ASKED FOR and what CAME OUT, so a row carries both. The component knows nothing about sessions,
prompts or R2 — the caller maps its own records into `RunPickerItem` **and derives the title**, so
a title stays a caller policy (🎬 Video cuts the prompt on a word boundary). Two things to keep
if you reuse it: thumbnails are `loading="lazy"` (opening a picker must not fetch every run's
render), and it closes on a full-screen backdrop, not on its own clicks — the §"submenu stays
stuck open" bug.

### 15. Bounds box (a declared size frame drawn over art)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| **`BoundsBox.svelte`** — the draggable declared-size frame: an absolutely-positioned rect with 8 edge/corner handles + a move body, pointer-captured drag computed from the box as it was at pointer-down (no rounding drift), edges normalised so dragging one past its opposite flips rather than inverts. Props `bounds` (`{x,y,w,h}` in ART pixels, top-left relative to the art's ORIGIN), `fit` (`{scale,originX,originY}` — the host's art→stage mapping), `stage` (the positioned host element), `onchange`, `color`. | A | `apps/launcher-api/src/lib/BoundsBox.svelte` | **canonical for domain A** — used by `/flipbook` (a clip's box), the Scene Editor's `ArtBoundsEditor` (a region's box) and Game Config's zone map (a selected zone) |
| Game Config **zone map** — an SVG of the arcade field with every zone a rect coloured by what its rules make it, a legend, a `<title>` per zone; the selected zone gets `BoundsBox` (field px, `fit = {scale, originX: −area.x·scale, …}`, `stage` = the exactly-sized pane the SVG fills), a drag on the empty field draws a new zone, an inspector under it. Zoom resizes the pane (§16's rule) with `clampZoom`, about the pointer inside a scrolling view. The area is held from pointer down to up: a zone dragged past the field grows it, and a live area would move the pane's origin under the pointer, so the zone ran away. A generated game's map is read-only and draws the level a room plays (`config/zones.ts` `generatedZones`) | A | `(app)/config/ZoneMap.svelte` + `config/zones.ts` (pure: roles, area, whole-px rects, the preview), `familyDoc.ts` `addZone(doc, rect)` / `setZoneRect` | 3rd `BoundsBox` host; the first to write in whole px (the setter rounds by edges, so a dragged edge never moves the other) |
| Component Editor **prop view collider** — the deck, ramps, snap band, hole and solids of a prop drawn as SVG on the projected (isometric) ground, ramp / snap handles and solids moved and resized by their corners, the pointer unprojected to the ground | A | `(app)/editor/EditorPropStage.svelte` + `$lib/editor/propEdit.ts` (pure: `propColliderOverlay`, `dragColliderHandle`, `setPropSolidBox`) | not a `BoundsBox` host on purpose: a solid is a box on the ground, which the projection turns into a rhombus; `BoundsBox` is screen-axis aligned |
| Rigger **Bounds** button + `drawBoundsOverlay`/`boundsHit`/`applyBoundsDrag` — the same frame in skeleton-world y-up, drawn through the rig renderer's `line`/`circle` overlay rather than the DOM | static | `apps/launcher-api/static/rigger/view.html` | the ORIGINAL; a separate origin (static page, WebGL overlay, y-up space) so it cannot share the component — keep the interaction identical |

→ **One concept, three homes, one meaning:** a rig declares `skeleton.{x,y,width,height}`, a
flipbook clip declares `FlipbookClip.bounds`, and a sprite region declares an entry in
`editor/art-bounds.json`. All three say the same thing — *this is the box every consumer sizes and
anchors by, whatever the pixels happen to be* — and all three are ART pixels, top-left relative to
the art's own origin (its centre), so a centred box is `x = -w/2`.

→ **The overlay is parented to the THUMBNAIL, never to the stage around it.** Both hosts centre a square thumbnail inside a larger stage; positioning the box against the stage puts it `(stageWidth − thumbnail) / 2` px from the art it describes and drags it by the same offset, because `BoundsBox` measures pointers against the element it is handed. That shipped once and was unusable on first contact (562px of drift on a 1400px window). Each host wraps the thumbnail and the overlay in ONE exactly-sized element; the art→screen maths lives in `$lib/boundsFit.ts` and is pinned by `node apps/launcher-api/boundsFit.fixture.ts`, which simulates both layouts.

→ **The arithmetic has exactly one implementation:** `applyClipBounds` in `engine-flipbook`
(`bounds.ts`) re-states a frame as `orig` (the box) + `trim` (the art inside it). The runtime calls
it to rebuild a clip's textures, the editor canvas calls it to draw, `RegionThumb` takes the result
as its `box` prop, and `editorArtExport` calls it to write a region's `sourceSize`/`spriteSourceSize`
into the shipped sheet. A fourth hand-written copy is how the editor and the game start disagreeing
about where a boxed frame lands — don't add one.

→ **A box SMALLER than the art is legal and load-bearing**, not a validation gap: it is how a symbol
is sized by the part that reads while a wide invisible flourish hangs outside the cell. PIXI draws
it correctly (`updateQuadBounds` positions the quad from `trim` and takes only the anchor from
`orig`) — pinned by `pnpm --filter flipbook-spike run pixi-bounds` against the real pixi build.

### 16. Pan/zoom canvas viewport (a positioned pane inside a clipping window)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| **`panZoom.ts`** — the arithmetic: `paneSize` (zoom → pixel size, clamped), `zoomAbout` (anchored zoom — what is under the cursor stays under it), `centrePane`, `toPane`. Pure, offline-fixtured (`panZoom.fixture.ts`). The `/flipbook` preview consumes it | A | `apps/launcher-api/src/lib/panZoom.ts` | **canonical for domain A** |
| Scene Editor canvas — its own `panX`/`panY`/`zoom` with `clientToWorld` / `worldToScreen`, wheel zoom and drag pan, wired into a 2D canvas draw rather than into DOM elements | A | `(app)/editor/EditorCanvas.svelte` | predates the module; different enough (it transforms a `ctx`, not a positioned element) that sharing was not forced — revisit if a third viewport appears |
| Rigger **workspace camera** (`wsCamera` … `wireWorkspaces`) — 🎞 Frame to rig's and 🗺 From my sheet's three 2D canvases drawn through `{ k, x, y }` (canvas px = x + picture px × k; 100% = devicePixelRatio): anchored wheel / pinch zoom (this section's rule), Space / middle / pen-barrel / two-finger pan, Fit and 1:1, following its picture until moved by hand; each canvas sized from its box by a `ResizeObserver`, never read back | static | `apps/launcher-api/static/rigger/view.html` | the third ctx viewport. A static page cannot import `panZoom.ts`, and it zooms a ctx to 3200%, past `SIZE_MAX`. The arithmetic is `zoomAbout`'s; extract a shared ctx camera if a fourth appears |

→ **Nothing measured is ever written back into what is measured.** A resize observer that read a
stage's BORDER-box height and assigned it as the CONTENT-box height added the 2px border on every
pass and grew the preview without limit, in a shipped build (248px → 650px in 200 ticks). The rule
that replaced it: the height is owned by a drag grip writing pointer DELTAS, the observer writes
only `contentRect` into values no style reads back, and the pane inside is absolutely positioned so
it cannot size its parent.

→ **Zoom by changing the pane's SIZE, not by a CSS `scale` on an ancestor.** Anything positioned
inside a scaled element — a bounds box, a handle, a hit-test — has its pixel numbers and its
pointer offsets silently multiplied, so it drifts at every zoom but 100%. Sizing the pane keeps its
children in plain screen pixels and keeps a redrawn canvas sharp instead of upscaled.

### 17. Confirmation / destructive-action dialog
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| **`ConfirmDialog.svelte`** — native `<dialog>` + `showModal()`. Snippet `body`, plain-text `message` (newlines preserved), optional `requireText` typed guard, `input` (the `prompt()` shape), `hideCancel` (the `alert()` shape), `busy` (holds it open + un-dismissable while the action runs), `blocked` (a precondition typing can't defeat), `error` (a failed attempt rendered inside), `danger` fill. `onconfirm(typed)` hands the guard/input text back so the SERVER can re-validate it | A | `apps/launcher-api/src/lib/ConfirmDialog.svelte` | **canonical for domain A** — rendered directly by admin project delete + purge (the two that need `busy`/`error` across the action), and `/config`'s paytable import review (a rich `body` + `busy` while it reads the server + `blocked` when nothing differs) |
| **`askConfirm()` / `askMessage()` / `askText()`** — promise-returning helpers over ONE `<DialogHost>` mounted in the `(app)` layout. FIFO queue, so an un-awaited ask can't be dropped. Reads like the `confirm()` it replaced: `if (!(await askConfirm({…}))) return;` | A | `apps/launcher-api/src/lib/dialogs.svelte.ts` + `DialogHost.svelte` | **canonical for domain A** — every tool page; 46 native pop-ups across 11 route files went through here (2026-09-18) |
| **`guardUnsavedWork()`** — the unsaved-work leave guard. `beforeNavigate` is synchronous and a dialog is not, so it CANCELS first and re-issues on confirm (`goto` for link/`goto`, `history.go(delta)` for Back/Forward) | A | `apps/launcher-api/src/lib/unsavedGuard.ts` (+ `unsavedGuardCore.ts`: one question and one re-issue ticket per navigation, however many guards a page holds — `check:unsaved-guard`) | **canonical for domain A** — every authoring tool with unsaved state, incl. `flow-v2` and `/editor` (layout, Timeline panels, Components side) |
| `window.confirm()` / `alert()` / `prompt()` | A | — | **gone from `src/`**, pinned by `apps/launcher-api/nativeDialogs.fixture.ts` (`pnpm --filter launcher-api check:native-dialogs`). Only `static/rigger/cinematic.js` still has them: vanilla JS served as-is, it cannot import a Svelte component |
| Hand-rolled `.modal-backdrop` divs | A | `(app)/game-maker/+page.svelte` (×3), `(app)/config/+page.svelte`, `(app)/editor/+page.svelte` (`.lp-modal-backdrop`) | **legacy** — same target; these are rich panels, not questions, so they need `ConfirmDialog`'s `body` snippet rather than the promise helpers |

→ **`showModal()` is the reason to use the native element, and it is not cosmetic.** It makes the
rest of the page *inert* — neighbouring buttons cannot be clicked, focused or tab-reached — so a
misclick during an in-flight action is impossible without maintaining a list of `disabled`
attributes. It also brings a real focus trap, Escape as a cancellable `cancel` event, and the top
layer (above every `z-index`). This replaced a bare `<button class="danger">Delete</button>` sitting
one button away from Rescaffold, with no confirmation at all, which is exactly how a project with
2,488 R2 objects got deleted by accident.

→ **A client-side guard is decoration.** Whatever `requireText` demands, the action re-checks it
server-side (`purgeProject` compares the posted `confirmKey` to the project key) — and re-runs its
own preconditions at the moment of the write, because the dialog may have sat open for minutes.

→ **`open` is ONE-WAY and `oncancel` is REQUIRED** — the dialog never closes itself. It was briefly
a `$bindable` no consumer bound, which meant Cancel wrote a local override that only re-synced
because `oncancel` happened to change the parent expression; a consumer omitting `oncancel` would
have got a dialog that closed once and could never reopen, silently.

→ **Don't hand a value to a submit through a bound hidden `<input>`.** Svelte flushes template
effects in a microtask, but `requestSubmit()` dispatches `submit` synchronously and SvelteKit's
`enhance` builds `new FormData(form)` before its first `await` — so the POST carries the PREVIOUS
value and only a second click works. Set it on the `FormData` inside the enhance callback.

### 18. Before / after / diff screen compare
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| **`ScreenCompare.svelte`** — the three images of one changed screen (before = main, after = the branch, diff) side by side on a checkerboard, a segmented switch to one large view, each image a link to itself, "image unavailable" when the artifact expired | A | `apps/launcher-api/src/routes/(app)/pipeline/ScreenCompare.svelte` | first instance (Pipeline Changes, Check 2). Director's Live run (PLAN 4.3) turned out not to be a second use: a region review is one mockup crop beside N variants with a pick, not a before/after/diff of one screen, so it went into §14 instead; the checkerboard frame and the "open the image itself" link are kept visually identical |

→ The images come through the launcher (`GET /api/pipeline/changes/<n>/report/<path>?artifact=<id>`), never from GitHub directly: the artifact store needs the App's token, which never reaches the browser.

### 19. Menu button (a button that opens a grouped action menu, with submenus)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| **`MenuButton.svelte`** — a button whose menu lists `MenuGroup`s (optional heading; groups with no items are left out), each item an action (`label`, dim right-aligned `hint`, `title`, `onSelect`) or a submenu (`items`). Portalled to `<body>` and `position: fixed`, so a scrolling panel never clips it; flips above the button when there is no room below. Optional `badge` count on the button. `role="menu"`/`menuitem` with the full keyboard model: Enter/Space/↓ open (↑ opens on the last item), ↑/↓/Home/End move, → or Enter opens a submenu, ←/Esc close one level, Tab or a click elsewhere closes; focus returns to the button | A | `apps/launcher-api/src/lib/MenuButton.svelte` | **canonical for domain A** — used by the Scene Editor's Screens panel (`＋ Add screen ▾` and `⋯`) and Game Config's Mouse and touch card (`＋ Add scheme ▾`: the touch scheme presets, each with its `title`; `config/OnlineSection.svelte`) |
| Outline row context menu (right-click) | A | `apps/launcher-api/src/routes/(app)/editor/EditorOutline.svelte` | inline, opens at the pointer, no keyboard navigation. Same look as `MenuButton`. Fold it in if it ever needs groups or keyboard support |

→ **Every key inside the menu is the menu's own** (`stopPropagation`): the editor stage listens on `window` for the arrows (nudge), Delete and Escape, so a press meant for the menu must not reach it. The menu also carries `data-esc-owner`, so the page-level Escape handlers stand down while it is open.

### 20. Node-graph canvas (typed nodes, wires, drag from a palette)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| **`GraphCanvas.svelte`** — the `@xyflow/svelte` shell every launcher node graph sits in: bindable `nodes`/`edges`, the page's own `nodeTypes`, `isValidConnection` + `onConnect` (the page decides what a wire may join), delete/select/drag-stop/pane-click callbacks, a `fitSignal` counter that refits the view, and a drop target that hands the page the dragged payload and its flow position. **`dnd.ts`** carries a palette drag: `writeDrag(event, mime, payload)` on the palette, `readDrag(raw, accept)` in the drop | A | `apps/launcher-api/src/lib/graph/GraphCanvas.svelte`, `apps/launcher-api/src/lib/graph/dnd.ts` | **canonical for domain A** — lifted out of `/flow-v2` (whose `FlowCanvasV2.svelte` is now a thin wrapper with Flow's styles) for Invisible Shader Graph's `/shaders` canvas |

→ **The canvas knows nothing about either graph.** What a node looks like, which ports a wire may join and what a drop adds stay in the page's own model (`flow-v2/*`, `shaders/shaderEditor.ts`); the shell only draws and reports. A third graph tool imports it the same way.

### 21. Section card (foldable, description in a tooltip, icon actions)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| **`SectionCard.svelte`** (`scope` = the tool, e.g. `config`) — a bordered card with a chevron + title header that folds the body (unmounted while folded; fold kept per tool + section id in `localStorage` (`iw-<scope>-collapsed-sections`), restored after mount; the module export `unfoldSection(scope, id)` clears a stored fold BEFORE the card mounts, for a link that must open on one card whatever the user last left it as — `/characters?card=`, which then scrolls to it). Its `info` snippet is the section's description, shown as a styled tooltip when the title or the ⓘ is hovered (or the ⓘ is keyboard-focused); it is always in the DOM, so SSR and the fixtures still see the text. The tip is `position: fixed` and placed when it opens (as `InfoTip`), so a card in a narrow scrolling panel neither clips it nor gains a sideways scrollbar. `actions` snippet for right-aligned header controls. **`IconButton.svelte`** — 24 px icon button (`chevron` / `trash` / `reset` (back to a default) / `history` (opens `DocHistoryModal`) / `undelete` (opens `DeletedDocsModal`) / `play` / `pause` (a preview's clock) / `reverse` (turn about) / `reroll` (a new random pick: a generated level's seed) / `replay` (play a preview again from its start: the `/symbols` payline preview) / `up` / `down` (move a list entry: the Biomes card's kinds) / `translate` (open a section's strings in `/localization`: Game info) / `migrate` / `link` (the admin pod fleet's Migrate and Re-link) / `capture` (take pictures: Game info's Capture feature pictures) / `popout` / `dock` (float a panel over the layout / put it back: §23), `danger`, `label` = tooltip + accessible name) | A | `apps/launcher-api/src/lib/ui/SectionCard.svelte`, `IconButton.svelte`, `InfoTip.svelte` | **canonical for domain A** — every launcher tool's sections and help text |
| Rigger **`ctlCardShell`** — the static twin for the control layer's cards in a bone's or a constraint's panel (the Control card, the Limb card): a `<details class="sec ctlCard">` whose summary's tooltip is the description and whose actions are `ctlIcon`s, a body of `row`s (label + controls) disabled with a notice while the control layer cannot be edited; fold kept per card in `localStorage` (`rigger.<key>`) | static | `apps/launcher-api/static/rigger/view.html` | canonical for the Rigger's control layer (C2's Control card, K2's Limb card); a static page, so it cannot share `SectionCard` — keep the look aligned |

**`InfoTip.svelte`** is the field-level twin: an ⓘ with an optional short label beside a control, its explanation in the same tooltip (`alignEnd` near a right edge).

→ **The pipeline rule (CLAUDE.md hard rule 10):** a section's intro paragraph is a tooltip, never body text; the body keeps controls and live status only. Game Maker's client groups fold with the same chevron look (`game-maker/+page.svelte`).

### 22. Settings + live preview (a field panel beside the preview it drives)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| **`EditorPreviewLayout.svelte`** — snippets `list?` (a leading 200 px column, e.g. one row per kind), `editor` (rendered in the framed panel: `#0d0d14`, 1 px `#1d1d26`, radius 8, a column of fields), `preview` (the live preview), `about?` (what the preview shows, in an `InfoTip` under it); props `previewLabel` (`Preview`) and `aboutLabel` (`About the preview`). A wrapping flex row, so a narrow window stacks it; the preview column is sticky (`top: 12px`) beside a long panel | A | `apps/launcher-api/src/lib/ui/EditorPreviewLayout.svelte` | **canonical for domain A** — lifted out of `/symbols` Flights; used by Flights and Payline style |

→ **The standard for any "settings + live preview" section.** The preview owns its own controls (pickers, replay) and should size to its column (keep the aspect ratio, cap the width, no sideways scroll — `PaylinePreview` measures its frame). A preview's long caption widens the column and pushes it under the panel; keep captions short or capped.

### 23. Editor workspace panels (side panels that resize and hide, a bottom dock that detaches)
| Impl | Domain | File(s) | Status |
|---|---|---|---|
| **`PanelResizers.svelte`** — the two dividers of a `left · stage · right` grid: drag to resize, an arrow tab / double-click / drag past the minimum to hide, arrow keys and Enter on a focused divider. It writes the grid's `grid-template-columns` (`columns`) and the `leftCollapsed` / `rightCollapsed` flags (the host sets `inert` on a hidden panel), scales both panels down on screen when the window cannot hold them beside 240 px of stage, and persists widths and flags under `storageKey` | A | `$lib/ui/PanelResizers.svelte` | **canonical** — Scene Editor, the Components side and the Poser |
| **`DetachableDock.svelte`** — the panel under the stage: docked (top edge resizes, one height per `sizeKey`), floating (`position: fixed`; its bar moves it, edges and corners resize it, kept inside the window) or minimised to its bar; `tabs` snippet for the bar, bound `dockHeight` for the host to lift the stage by. Children stay mounted in every mode | A | `(app)/editor/DetachableDock.svelte` (+ `IconButton` `popout` / `dock`) | **canonical for the editor family** — the Timeline (both sides) and the State machine |

→ **A tool with a stage between panels mounts these, it does not write its own splitter.** Both follow §16's rule: a measured size is only ever applied on screen, never written back into what is stored. `PanelResizers` lives in `$lib/ui/` (the Poser mounts it); move `DetachableDock` there when a tool outside `(app)/editor` needs it.
