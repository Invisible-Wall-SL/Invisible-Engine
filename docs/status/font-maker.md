# Invisible Font Maker — status

> Design: [docs/design/invisible-font-maker.md](../design/invisible-font-maker.md) · Guide: [docs/tools/font-maker.md](../tools/font-maker.md) · Agent: `.claude/agents/launcher-studio.md`

**One-line state:** shipped — the launcher-native `/fonts` route views, uploads normal fonts (used as is, no bitmap), imports BMFonts, generates (multi-stop gradients, kerning, multi-page) and saves into the project catalog, and saved fonts travel the full export → bake → pull chain into games. Upload font is browser-verified end to end; the bitmap flows are still owed a live-verify.

## Current state
Works today on `main` (code complete; Upload font browser-verified, the bitmap flows not yet):
- **Launcher-native `/fonts`** — a real full-page `(app)` route (never an iframe/redirect), `ssr=false`, behind the `fontMaker` gate (`admin`, `developer`, `artist`, `pipelineTester` by default). Writes into the project R2 font catalog (`fonts.json`) that the engine already consumes; no new Railway/Python service.
- **View** — lists the project's fonts + a `_shared` library fallback, live-rendered with PIXI `<BitmapText>` at an editable sample-text/size.
- **Upload font** — a normal font (`.ttf`/`.otf`/`.woff`/`.woff2`, several files per family) saved as a `kind: 'web'` entry and drawn by the game with `<Text>` + `FontFace`, no bitmap; preview → save. Listed by every picker that takes a normal font (Scene/Component Editor text, Game info, Rigger text); Symbols' win-amount list stays bitmap-only on purpose.
- **Import** — a BMFont descriptor (`.xml`/`.fnt`/`.json`) + its page image(s); preview → save. A font file dropped here is refused with a pointer to Upload font / Generate.
- **Generate** — upload a TTF/OTF (`opentype.js`) → charset preset (digits / currency / alphanumeric / ASCII / custom) + size + **effects** (fill — solid or a **multi-stop Photoshop-style gradient** — outline, drop-shadow) → bake a BMFont XML + page PNG **in the browser** (Canvas 2D + shelf packer), live-preview through the real game load path. Supports **kerning + multi-page** atlases; persists an authoring-only re-bake recipe for **Edit**.
- **Save** — `/api/fonts/upload-urls` claims the font's folder for the author and only then signs the PUT URLs (BMFont PNGs exceed adapter-node's body limit, so files go direct to R2); an **authoritative** `/api/fonts/save` re-reads the uploaded descriptor, re-derives `name`/pages server-side, upserts by `id === folder` and releases the claim.
- **Delete** + **shared library** — delete removes entry + R2 files (confirm); saving/deleting a `_shared` font needs the separate admin-default `fontPublish` capability (`includeSharedFonts` only widens the READ allow-list).
- **id-collision guard** — a new font whose `id`/`folder` already exists is rejected **409** unless `overwrite: true` (explicit UI opt-in), **before anything is uploaded**: the folder is claimed first (`$lib/server/fontClaim.ts`, an R2 object at `<fonts>/_claims/<folder>.json` created `If-None-Match`), so of two authors saving one name only one gets upload URLs. Project and shared library alike. `save` keeps its own 409 as the backstop. Gate: `check:font-claim`.
- The consume side ships: coded HUD/label text honours authored bitmap fonts via the shared `CatalogText` (fixed 2026-07-03).
- **Ship chain** — `fontExport.ts` writes `deploy/editor-fonts/`, both bundle assemblies carry it (the live runtime via `runtimeBundle.ts`, the desktop bake via `/api/editor/export-fonts`), and `pull-project-assets.mjs` mirrors + prunes `editor-fonts/`.
- **Swap** — replaces one font with another across the project's docs (Scene Editor, project components and their defaults, Flow v2, Symbols) with a dry-run report first. Rig text is reported for a Rigger re-bake, not rewritten.
- **Missing glyphs are dropped, not fatal** — `packages/pixi-svelte/src/lib/sanitizeBitmapText.ts` removes characters the bitmap font lacks before layout, so a narrow preset (e.g. `currency`) renders without them instead of blanking the screen.

## Open items / next
1. **Browser live-verify** — BMFont Import / Generate / delete / shared-library landed **code-only (2026-06-12)** and have not all been smoke-tested live. (Upload font: verified 2026-12-04.)
2. **Rename deferred** — changing a font's `id` means moving its R2 objects; for now delete + re-save. Its own task.
3. **Open a Director bake request** — `fonts.bake_from_ttf` stages a bake at `<client>/<project>/director/fonts/<folder>/request.json` (the recipe the Generate tab reopens, plus its source font), but the Font Maker cannot list or open one yet; the owner's approval step needs it (Director Phase 4).

## Blocked (owner / external)
- None.

## Recent changes
- 2026-12-28 — **A normal (web) font shows in the game, not only in the editor** (owner report; a
  runtime release on merge, every online game). Three faults in the runtime's loading, each
  reproduced in Chromium:
  - **The file name.** `registerBakedWebFonts` built a bare `url(…)`, so a file called
    `Bebas Neue.ttf` was invalid CSS and the browser refused the face without requesting it. The
    editor encodes its URLs. `bakedWebFaces` now encodes and quotes (the editor's loader quotes
    too, for brackets).
  - **The timing.** Nothing waited for the font, and pixi rasterises a `<Text>` once, so text drawn
    first kept the fallback for good. `InitialiseApplication` now waits for `stateApp.fontsReady`;
    a font that fails is reported and skipped.
  - **The id.** Docs store the font's id (`BebasNeue`), and the coded parts drawing a plain `<Text>`
    (loading bar percent, logo, info pages) pass it through, while the face was registered only
    under its name (`Bebas Neue`). It is now registered under both.
  - **Verified** by `bakedFonts.fixture.ts` (cases 4–5) and `apps/lines` in live-runtime mode with a
    font named `Bebas Neue (1).ttf`: refused before, drawn after. Not verified on the owner's game.
- 2026-12-19 — **A font's name is claimed before its files are uploaded (audit finding C1).**
  `upload-urls` signed PUT URLs for any folder and only `save` refused a taken id, so two authors
  baking the same family both uploaded: the second one's descriptor, pages, source and recipe
  replaced the first one's, and only then was the second told "already exists". The first author's
  catalog entry pointed at the other's files, with no backup; in the shared library that crossed
  projects, where no lease applies. Now:
  - **The claim** is `<fonts>/_claims/<folder>.json` (`{ by, name, at }`) beside the catalog,
    project or `_shared/fonts/`. A folder name cannot start with `_`, and the catalog readers and
    `fontExport.ts` go by catalog entries, so a claim is never listed or shipped. Taking it is an
    `If-None-Match: *` write; renewing it, or taking over a stale one, is `If-Match` on the version
    read — R2 picks the one winner.
  - **`upload-urls`** validates the request, takes the claim, then reads the catalog (in that
    order: a save commits its entry before it releases, so the next holder always sees it) and
    answers 409 `exists` for a listed name unless `overwrite`, 409 `claimed` naming the holder when
    another author holds the folder. Only then does it sign. A refusal leaves no claim behind.
  - **`save`** must hold the claim: it renews it, validates, commits the catalog entry under its
    existing `If-Match` retry, then deletes the claim. Without one it answers 409 `claim-lost`.
  - **Overwrite** (re-baking a font over itself) sends `overwrite: true` to both calls as before.
    What guards it: the explicit flag, the claim (two overwrites of one font cannot upload at
    once) and the catalog's conditional write. It is **not** pinned to the version the author's
    page loaded, and the files are replaced in place, so an overwrite that dies mid-upload still
    leaves the stored font torn until it is saved again (as before this change).
  - **An abandoned claim** (tab closed before saving): its author resumes it at any time; anyone
    else takes it over after 15 min (`FONT_CLAIM_TTL_MS`, longer than the 10 min the upload URLs
    live, so the previous holder can no longer write into the folder). No background job.
  - **Client:** `fonts.client.ts` sends `overwrite` with the upload request and throws
    `FontSaveError` with the 409's code; on `exists` the tab adds the id to its taken list, so the
    existing "already exists" note and Overwrite checkbox appear. No new UI.
  - **A tab opened before the deploy** cannot overwrite (its upload request carries no
    `overwrite`) until it is reloaded; new fonts save from it as before.
  - Authorization is unchanged: `gate()`, `assertAllowed`, and `fontPublish` for the library.
  - **Verified** by `check:font-claim` (45 checks over the real `upload-urls` and `save` handlers,
    `resolveEditorFonts` and `exportEditorFonts`, in-memory R2 with real conditional writes; 25
    fail with the fix removed). **Not verified:** real R2, and a live two-browser run.
- 2026-12-04 — **Upload font tab: use a normal TTF/OTF/WOFF font as is, no bitmap.** The
  capability already existed but was hidden inside Import, which silently switched to a "web"
  mode when a TTF was dropped (the Generate tab takes the same file to bake a bitmap). Now
  `FontImport.svelte` takes a `variant` (`'web'` on the new **Upload font** tab, `'bitmap'` on
  Import): each tab accepts only its own files and refuses the other kind with a pointer to the
  right tab. The bitmap-vs-normal trade-offs and the embedding-licence warning live in an
  `InfoTip` (rule 10). Swap and the View empty state link the new tab. No storage, export or
  runtime change. **Verified end to end in a browser** against a local launcher (Postgres + an
  in-memory S3 stand-in for R2): uploaded `EricaOne-Regular.ttf` → saved to `fonts.json` (`kind:
  'web'`) → View renders it from R2 → Scene Editor's font picker lists `EricaOne-Regular [web]`
  and draws a text node in it → `/api/editor/runtime` carries it in `fonts.catalog` (prefix
  `editor-fonts`, so `fontExport.ts` ran) and `/api/deploy/f/…` serves the file byte-identical
  with CORS → `apps/lines` in live-runtime mode against the local test server fetches it,
  `document.fonts` reports it `loaded`, and the scene's text renders in the face.
- 2026-10-30 — **Generate no longer bakes broken glyphs (missing strokes, filled counters).**
  The baker built each glyph's `Path2D` from opentype.js 2.0's `toPathData(3)`, whose rounding
  writes `NaN` for a coordinate whose fraction stringifies in exponent form (`1e-7` →
  `"1e-7e+3"`); the browser stops parsing the path there, so the glyph lost its tail (a `3` or `7`
  vanished, an `O` filled solid). Which glyphs broke depended on the bake size; AntiquaBold (CFF)
  and PFEuroset Bold (TrueType) both hit it. `outlineToPath2D()` now draws from `path.commands`
  directly. Verified by rendering both fonts at size 70 in a browser, string path vs commands, from
  opentype.js 2.0.0's real `dist`: the string path reproduced the reported artefacts and the commands
  path drew every ASCII glyph. Saved fonts baked before this keep their broken pages until
  re-baked (Edit → Bake → Save).
- 2026-10-29 — **Swap tab: replace a font everywhere in the project.** `POST /api/fonts/swap`
  (`lib/server/fontSwap.ts`) reports (dry run) or rewrites every reference to one font so it names
  another. A ref matches when `findFont` resolves it to the swapped entry against the renderable
  catalog, so id refs, legacy name refs and the Symbols tool's name refs are all caught, while a
  face-name twin or a built-in family is not. The pure rewriters live in `fontSwapRewrite.ts`,
  covered by `check:font-swap`. Writes go through each doc's own save with `'always'` backups and
  its ETag; open Scene Editor / Flow / Symbols leases block the apply, and a doc whose tool the
  caller's role lacks is skipped (the component docs gate on `editor`, as their own routes do).
  Component defs are rewritten from their STORED bytes (`loadStoredProjectComponent`), never the
  coded-param merge; Component Editor leases on each touched def block the apply too. The apply
  refuses when its re-read count differs from the dry run the user confirmed, and when the page's
  project is no longer the session's (409). Writes are per object, so a partial write says what
  landed. Rig text, shared-library defs, version-pinned instances and fonts used only as an
  implicit default are out of scope (reported or documented). `GET /api/fonts/swap` lists the renderable fonts with
  preview URLs. Not browser-verified yet.
- 2026-10-05 — **Invisible Director can drive this tool.** Invisible Director's `fonts.list` reads
  the fonts a game renders (`loadRenderableFonts`). Its `fonts.bake_from_ttf`
  (`apps/launcher-api/src/lib/server/director/ops/fonts.ts`) cannot bake, since the bake runs in the
  browser, so it STAGES one for the owner: the source TTF/OTF (from the project or `_shared/fonts/`,
  at most 20 MB) and the Font Maker's own recipe in
  `<client>/<project>/director/fonts/<folder>/request.json`, status `awaiting_owner`, stamped
  `saved_by` (`tool: 'director'`, the agent, the run). Nothing is added to `fonts.json`, so nothing
  ships until the owner bakes and saves it. The page is unchanged.
- 2026-10-02 — **The `_shared/fonts/` library is merged into every project's renderable fonts**
  (editor, Symbols, export — `loadRenderableFonts`), not read only by a project with no catalog; the
  Font Maker's own list is unchanged. First library font: `Tungsten-Bold`. Detail:
  [editor status](editor.md).
- 2026-09-29 — **Guide refreshed to match the UI** ([tools/font-maker](../tools/font-maker.md)).
- 2026-09-23 — **the gradient fill is a real multi-stop ramp, edited on a Photoshop-style bar.** The fill was a two-colour top→bottom lerp (`gradient: boolean` + `color`/`color2`), which can't express the metallic/bevel ramps a slot font actually needs — those want three-plus stops and a shifted blend point. Now `FillEffect` is `{ mode: 'solid' | 'gradient', color, stops }` where a `GradientStop` is `{ at, color, alpha, mid }`, and the Generate tab renders the new shared **`$lib/GradientBar.svelte`**: click the rail to add a stop (seeded with the colour the ramp already shows there), drag to move, drag off the rail / Delete to remove, arrow-key nudge, per-stop Color + **Opacity** + Location, Reverse, and a **midpoint diamond** per gap. Per-stop alpha bakes into the page PNG, so a ramp can fade a glyph out. The ramp still maps over each glyph's OWN ink box (unchanged from the two-colour fill) — a whole-line span would be a separate knob. **The model is deliberately not font-specific:** `$lib/gradient.ts` owns `GradientStop` + the maths, and `flattenStops()` resolves the midpoint curve into plain offset/`rgba()` samples so `cssGradient()` (the editor bar) and `applyStops()` (the bake) paint the identical ramp; `applyStops` takes a structural `ColorStopTarget`, so PIXI 8's `FillGradient` works as well as Canvas 2D's — see `docs/ui-inventory.md` §11 for re-plugging it into another tool. Saved recipes migrate on Edit: `normalizeEffects()` turns a legacy `{gradient, color, color2}` doc into the equivalent two-stop ramp (opaque, linear), so reopening an old font re-bakes to the same pixels. Verified: 26 offline checks over the real `gradient.ts` (clamped/monotonic canvas offsets, the midpoint lands the 50/50 blend where it claims, reverse round-trips, junk salvages) + 15 over the real `normalizeEffects` (legacy gradient/solid, explicit mode beats the stale flag, junk), then the real component driven in a browser: add/move/re-sort/drag-off-to-delete, midpoint drag, opacity → canvas alpha, and a `ColorField` pick writing through the binding.
- 2026-08-04 — **`fonts.json` save/delete are now race-safe (multi-user-concurrency Phase 0).** The catalog was read-modify-written unguarded; the existing 409 id-collision guard is only a *within-request* check, so two users adding fonts at once — or one adding while another deletes — silently dropped an entry. Worst on the SHARED-scope `_shared/fonts/fonts.json`, a global key no lease can cover. `/api/fonts/save` and `/api/fonts/delete` now read the catalog with its etag, mutate, and PUT under `If-Match` (`If-None-Match: '*'` when absent), with a bounded CAS retry. The id-collision guard re-runs against a FRESH read on every retry, so a cross-user same-id race surfaces as the descriptive collision 409 instead of a clobber; a genuine lost CAS returns `{ error: 'conflict' }` (never `error()`). A present-but-corrupt catalog is overwritten deliberately via `ifMatch`, not wedged behind the create precondition. **Kept as an R2 blob, not moved to Postgres** — the catalog is read on the export→deploy asset-shipping path (`fontExport.ts`), by `resolveEditorFonts`/`runtimeBundle.ts`, and by `r2-sync-fonts.mjs`, so a table would carry asset-shipping blast radius (the same reasoning that keeps `skeletons.json` in R2). Verified offline with a CAS port-test over the real `precondition`/`ConflictError` semantics (create, sibling-preserving concurrent add, same-id race → 409 winner preserved, overwrite, delete-with-concurrent-sibling, delete-unknown → 404).
- 2026-07-28 — **fonts now resolve by unique `id`, not the shared BMFont `<info face>`.** Two fonts that share a family face (e.g. gradient variants of one typeface) used to collide everywhere — the Scene Editor dropdown showed identical labels + stored an identical `fontFamily` (picking a variant was a no-op), the editor preview + the game both keyed the PIXI cache on the face so only the last-loaded survived. Now: `findFont`/`fontFamilyForRef` (engine-layout `fontCatalog.ts`) resolve `id`-first with a `name` fallback (legacy docs); `mergeBakedFontCatalog` keys by `id`; `bakedFontAssets` carries `family: id` and pixi-svelte's `AssetsLoader`/`getProcessed` register the loaded `BitmapFont` under `${id}-bitmap`; `CatalogText` rewrites a node's font ref to the registered family (bitmap→id, web→name); the editor builds/loads its preview font under `${id}-bitmap`; the Scene Editor font dropdowns are `value={id}` + labelled `name · id [kind]`. Verified by an offline contract fixture over the real modules; full browser live-verify pending.
- 2026-07-03 — coded HUD/label text now honours authored bitmap fonts via shared `CatalogText` (`fbf2f6f`) ([detail in history](../history.md)).
- 2026-06-12 — Phases 1–4 landed code-only: View, Import + Save, Generate baker (kerning + multi-page), delete + web-font import + shared target ([detail in history](../history.md)).
