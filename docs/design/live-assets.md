# Live Assets — R2 `deploy/` as the game asset contract (design)

The missing link in the pipeline: a game edited in the tools (Atlas Maker / editor)
must **build with the latest edits**, not with stale assets baked into the game repo.

## The problem (as observed)

You change a static-symbol atlas online, republish Book of Borut, and still see the
old graphic. Cause: the game never reads R2. Its atlas is a TexturePacker spritesheet
(`symbolsStatic.json` + page image) committed in the game repo's `static/assets/` and
baked into `build/` by `vite build`. The editor writes your edits to a *different* R2
location (`<C>/<P>/atlas` / `deploy/`) in a *different* format (libGDX `.atlas`).
`publish-game-bundle.mjs` only re-uploads the already-built `build/`. Nothing bridges
the two, so a republish re-ships the old baked file.

This was registered-but-parked work: `unified-project-repo.md` already documents
`<C>/<P>/deploy/` as "deploy-ready final assets (game pulls from here)". This finishes it.

## The contract

**`<C>/<P>/deploy/` is the single game-loadable asset directory.** It mirrors the
game's `static/assets/` subtree and holds assets in **exactly** the shape the engine
loads (TexturePacker `frames`+`meta` spritesheet JSON + sibling page image; libGDX
`.atlas`+skeleton+page for rigs). Every game sources its art from here.

### Naming convention (owner decision 2026-06-04)

No per-game mapping file. The R2 `deploy/` path **mirrors** the local
`static/assets/` path, so the basename is the asset's folder/stem:

```
R2:    <C>/<P>/deploy/sprites/symbolsStatic/symbolsStatic.{json,webp,png}
local: static/assets/sprites/symbolsStatic/symbolsStatic.{json,webp,png}
R2:    <C>/<P>/deploy/spines/symbols/symbols.{atlas,webp}  + <symbol>.json
local: static/assets/spines/symbols/symbols.{atlas,webp}   + <symbol>.json
```

The puller mirrors `deploy/<rel>` → `static/assets/<rel>` verbatim. Renaming an asset
folder means renaming on both sides — convention over config, no silent indirection.

**A build pulls only what the game loads** (2026-10-13). The export-generated subtrees
(`editor-art/`, `_pages/`, `editor-fonts/`, …) are already limited to what the game's scenes, flow
and symbols reach. Every other folder is pulled only if the game's code names it
(`assets/sprites/reelsFrame/…`), or a kept file names it. A local file nothing loads is deleted
— in a game repo even when committed (its `static/assets/` is only a mirror of `deploy/`); in the
engine's own apps a committed one is left and reported. `--no-prune` restores mirror-everything.
Rules and their safety limits: `apps/launcher-api/scripts/lib/assetReachability.mjs`.

## Adding an asset class — one registry entry (2026-11-09)

Every asset class a game ships from R2 is ONE entry in the exporter registry,
`apps/launcher-api/src/lib/server/exporters.ts` (`EXPORTERS`): `{ id, label, run, emptyResult }`
plus the route's messages and, where it applies, `body` (the route's JSON), `gate` (a refusal
before anything is written) and `claimsPages` (writes into the shared page store). Both bundle
paths walk that one list, so rule 8 holds by construction:

- **online** — `runtimeBundle.ts` runs every entry in one pass (`startExports`), sharing the page
  store and the authored cinematics, and prunes `_pages/` once every `claimsPages` entry is done;
- **desktop / standalone bake** — `bake-editor-doc.mjs` POSTs `/api/editor/export/<id>`
  (`exportRoute.ts`) for each entry of `scripts/lib/bakeExports.mjs` and hands the body to its
  reader. The legacy `/api/editor/export-<id>` URLs are stubs over the same handler, because a
  game repo's older engine submodule still calls them; a new class gets no legacy stub.

An exporter writes its own `deploy/<subtree>/` through a `DeployMirror` (`deployMirror.ts`):
`put` / `putAll` / `copy` / `claim` record what the pass shipped, `commit` deletes everything else
under the prefix. `pull-project-assets.mjs` lists all of `deploy/` but keeps a file only when the game
source names it or its subtree is in `GENERATED_SUBTREES` (`scripts/lib/assetReachability.mjs`), so a
new subtree MUST be added there or the pull silently skips it (found adding `models`, 2026-11-17).

**To add a class:** (1) write the exporter (`<thing>Export.ts`, writing through a `DeployMirror`);
(2) add its registry entry — `emptyResult` is what it returns for a project that authored none;
(3) add `{ asset, label, policy }` to `bakeExports.mjs` and a reader in the bake that embeds
nothing for an empty answer; (4) embed it in `RuntimeBundle` and register it in the game
(`editor-scenes.ts`); (5) add the subtree to `GENERATED_SUBTREES`. `check:exporter-registry` fails until (2) and (3) agree, `buildRuntimeBundle`
runs it, an un-authored project yields `emptyResult` from both the pass and the route, and the bake
of that empty answer adds no bundle section.

## Two gaps to close

### 1. Producer — deploy must emit game-ready spritesheets

Atlas Maker's deploy (`services/atlas-tool/ui_server.py::_deployatlas`) currently writes
`<basename>.{png,webp,atlas}` where `.atlas` is a rig/libGDX region map — NOT the
`frames`+`meta` JSON the game loads. Fix: deploy ALSO writes `<basename>.json` in
TexturePacker json-hash format, reusing the proven writer
`services/sheet-tool/atlas_writers.py::write_texturepacker_json` (Sheet Maker already
emits exactly the game's format). Deploy writes under the mirrored subpath
(`deploy/sprites/<name>/…`), not flat, so the convention holds.

Watch-outs: game `frames` keys carry extensions (`h1.webp`, `explodedW.png`); `meta.image`
must equal the deployed page filename; reconcile the writer's auto-`.png` suffix with the
game's mixed `.webp`/`.png` frame keys.

### 2. Transport — build-time pull + runtime override (owner decision 2026-06-04: BOTH)

- **Build-time (default).** `apps/launcher-api/scripts/pull-project-assets.mjs` (sibling to
  `publish-game-bundle.mjs`): given a project key, mirror its R2 `deploy/` into the game
  repo's `static/assets/` before `vite build`. Wire as a `prebuild`/`predeploy` hook so
  **every build grabs latest**. This is the default path — assets still served fast from
  the bundle.
- **Runtime override.** A flag (`PUBLIC_LIVE_ASSETS=1` / `?liveAssets=1`) makes the engine
  asset loader resolve each `assetKey` to its R2 `deploy/` URL instead of the baked local
  file — for fast iteration/preview without a rebuild. Off by default in shipped builds.
  Engine touch point: `packages/pixi-svelte/.../AssetsLoader.svelte` + the game's
  `assets.ts` src resolution (swap base URL when the flag is set).

### 3. Cache-bust

`symbolsStatic.png` has a stable name and can serve stale from a browser cache even after a
correct republish. **Closed** — see "Asset cache-busting" (2026-07-03) and "Published snapshots"
(2026-09-29) below. (Neither host has a Cloudflare cache in front: `app.` and `games.` are
DNS-only, so there is no edge copy to purge.)

## Build order

1. **Producer:** `_deployatlas` emits TexturePacker JSON into the mirrored `deploy/` subpath
   (share `write_texturepacker_json`). Verify `deploy/` now holds a game-loadable spritesheet.
2. **Puller:** `pull-project-assets.mjs` — list+mirror `deploy/` → `static/assets/`. Manual run first.
3. **Wire prebuild** hook in the game, so `pnpm build` pulls then builds.
4. **Cache-bust** on publish (done — see below).
5. **Runtime override** in the engine loader (last — biggest engine surface).
6. Prove end-to-end: edit atlas online → `pnpm build` → republish → new graphic shows.

## Open decisions

- **Project key source for the puller** — env var in the game repo (`PUBLIC_PROJECT_KEY` =
  `borut/bookofborut`) vs a field in the game's `package.json`. Recommend env, mirrors the
  editor-scenes fetch which already keys by project.
- **Rigs/audio/fonts** — same convention applies; v1 can start with sprites/atlas and extend.

## Layout-doc bake (build-time freeze) — added 2026-06-09

The puller above freezes **assets**. This freezes the **layout doc + custom component defs**,
closing the same class of "authored online but not in the shipped bundle" gap for the editor doc.

**Why.** A running game fetches `/api/editor/doc` at boot (bundled fallback on failure) — a
runtime latency + a hard dependency on the launcher. Worse, at game runtime only the *built-in*
ComponentDefs are registered (`registerComponents({...})` in `Game.svelte`); a component
**customized in the Component Editor** (extra nodes, author params) is saved only to R2
(`_shared/editor-components/<id>.json` / `editor/<project>/components/<id>.json`) and seen only by
the editor — so a built game renders the coded built-in and the per-instance override never shows.

**How.** A build-time bake mirrors the live fetch into the bundle:

1. **Endpoint** — `GET /api/editor/doc?...&components=1` (the existing `EDITOR_DOC_SECRET`-gated,
   token-only endpoint a build runner can call) additionally returns `componentDefs`: the
   transitive closure of referenced defs (`collectComponentIds` in `engine-layout`, resolved via
   `loadComponent` through built-in → shared → project precedence — so an edited `button` shadows
   the coded one). Omitted unless `&components=1`, so the runtime boot fetch stays lean.
2. **Bake script** — `apps/launcher-api/scripts/bake-editor-doc.mjs` (sibling to
   `pull-project-assets.mjs`, fetch-only, `--optional`/`--dry-run`) writes
   `{ doc, componentDefaults, componentDefs }` to the game's `src/baked-editor-bundle.json`.
3. **Game boot** — `editor-scenes.ts` imports that JSON. A non-null `doc` flips the game to the
   **baked path**: `registerBakedComponents()` (called after the built-in `registerComponents`, so
   baked defs shadow built-ins) + `loadEditorScenes()` returns the baked doc, **skipping the live
   fetch**. The checked-in placeholder has `doc: null` → un-baked repos (incl. `apps/lines` dev)
   keep fetching live, byte-identical. Self-describing — no env flag.

**Wire it (per game repo):** add a `bake:doc` script
(`bake-editor-doc.mjs --project <client>/<project> --dest ./src/baked-editor-bundle.json
--optional`) and chain it into `build` after `build:engine`. `new-game.mjs` scaffolds the script
entry. Authoring stays dynamic (editor); production ships static + self-contained.

## Editor-art export — doc-referenced art reaches the build automatically (added 2026-06-10)

The bake above freezes the doc, but the ART the doc references was still manual: a sprite
placed from the editor Library keeps `assetKey = <R2 manifest key>` + `region`, which the
editor renders straight from R2 — while the game resolves textures ONLY from spritesheets
declared in `assets.ts`. Nothing exported those atlases to `deploy/`, so editor-placed
sprites (and image-param art on component instances) rendered as `Texture.EMPTY` in a
shipped game.

**How it works now (no manual steps):**

1. **Export (server)** — `$lib/server/editorArtExport.ts` walks the doc + its referenced
   ComponentDefs and collects: sprite-node manifest keys, region names set via image-kind
   params (located among the project's atlases), and standalone image keys (dropped atlas
   pages). For each referenced atlas it writes a TexturePacker json-hash sheet (frames keyed
   by the editor REGION NAMES — the engine's exact lookup keys) + a copy of the page under
   `deploy/editor-art/<stem>/`, plus an `index.json`. Stale objects from a previous export
   are pruned; the export is idempotent.
2. **Trigger** — `POST /api/editor/export/art?project=<key>&k=<token>` (same
   `EDITOR_DOC_SECRET` gate as the doc endpoint). `bake-editor-doc.mjs` calls it right
   before writing the bundle and embeds the returned index as `bundle.editorArt`.
3. **Transport** — unchanged: `pull-project-assets.mjs` mirrors `deploy/` →
   `static/assets/`, now including `editor-art/`. ⚠ Build-order: `bake:doc` must run
   BEFORE `pull:assets` so the freshly exported art is mirrored in the same build.
4. **Game** — `editor-scenes.ts#bakedEditorArtAssets()` turns `bundle.editorArt` into
   asset entries (`type:'sprites'` per sheet; `type:'sprite'` keyed by the node's full
   `assetKey` for standalone images); `stateApp.ts` spreads them into `createApp({assets})`.
   Un-baked repos get `{}` — dev parity.

## Font export — Font Maker fonts reach the build automatically (added 2026-06-12)

Same gap as editor-art, for fonts. A font made in the **Invisible Font Maker** is written to
R2 `<client>/<project>/fonts/<folder>/` + a `fonts.json` catalog. The **editor** renders it
by streaming straight from R2 (`/api/editor/fonts`), so it "works in the editor" — but the
**game** loads fonts only from files in its own `static/assets/`, and nothing exported the
font tree to `deploy/`. So a Font Maker font showed in the editor and was MISSING from the
shipped game. This mirrors the editor-art transport exactly:

1. **Export (server)** — `$lib/server/fontExport.ts#exportEditorFonts` reads the project's
   `fonts.json` (per-project, with the `_shared/fonts/` fallback) and copies each font's
   descriptor + page images (bitmap) or web-font files into `deploy/editor-fonts/<folder>/`,
   preserving file names so a bitmap descriptor's relative page refs resolve. Writes an
   `index.json` (the exported `FontCatalog`); prunes stale objects; idempotent.
2. **Trigger** — `POST /api/editor/export/fonts?project=<key>&k=<token>` (same
   `EDITOR_DOC_SECRET` gate). `bake-editor-doc.mjs` calls it right after the art export and
   embeds the returned catalog as `bundle.fonts.catalog`.
3. **Transport** — `pull-project-assets.mjs` mirrors `deploy/` → `static/assets/`, now
   including `editor-fonts/` (the prune step covers it too). ⚠ Same build-order rule:
   `bake:doc` BEFORE `pull:assets`.
4. **Game** — `editor-scenes.ts#bakedFontAssets()` turns each **bitmap** font into a
   `{type:'font'}` asset (preloaded by `AssetsLoader` before first paint; pixi installs the
   `BitmapFont` under its `<info face>`), spread into `createApp({assets})` via `stateApp.ts`.
   `bakedFontCatalog()` is merged into the boot `registerFontCatalog` (a baked family
   overrides a built-in of the same name) so the engine routes that `fontFamily` to
   `<BitmapText>`. **Web** fonts load via `registerBakedWebFonts()` (FontFace API). Un-baked
   repos keep only the game's hardcoded built-in fonts — dev parity.

## Asset cache-busting + dangling-binding guard — added 2026-07-03 (closes gap #3)

Symptom (observed on `bookofborutremake`): re-author an atlas (change the source
image, re-pack the sheet), and the running game keeps loading the OLD frame set —
`Sprite: key "T_Icon_Hat.png" is not found in the loadedAssets`. Re-saving the
Symbols State Machine appeared to fix it, but that's a red herring: saving the doc
has no server side-effect (`PUT /api/editor/symbols` only writes `symbols.json`),
and both the tool preview and the exporter resolve a frame the SAME way — a live
by-name scan of the current atlases. What actually healed it was the fresh page
load that came with re-saving. The real cause is the unclosed gap #3 above:

- **Stable URL + mutable content.** The editor-art / symbol exporters wrote each
  sheet to a STABLE deploy URL (`editor-art/<stem>/<stem>.json` + page). Re-packing
  overwrote the same URL, so any browser / Cloudflare copy served stale
  (`deployServe.ts` sets `cache-control: public, max-age=60`). The runtime
  re-exports every boot, but a cache at a stable URL never re-fetches.

**Fix — content-versioned filenames.** `sheetVersion()` (`assetVersion.ts`) stamps a
short content hash into every exported sheet's filenames
(`<stem>.<hash>.json` / `<stem>.<hash>.<ext>`, with `meta.image` pointing at the
versioned page). The hash covers the region set (names + rects + page dims — a
re-pack that changes geometry) AND the source page's R2 ETag (a pixel-only
re-export). One `headObject` HEAD per sheet — no page bytes stream through the
process, so the memory-flat `copyObject` path is preserved. A changed atlas ships
at a NEW URL the cache has never seen; the exporter's existing prune drops the old
version. Runtime + bake share the exporters, so both paths version identically.
Where the stable-name case stands now: rig atlas **pages** are content-addressed through
`deploy/_pages/<hash>` (`pageStore.ts`), and **players** never read the live tree at all — they
boot a published snapshot whose files are served `immutable` under a new id per publish (below).
What still keeps a stable name is a rig bundle's `.json`/`.atlas` and a Font Maker page inside the
live `deploy/` tree, which only **authoring** boots read, under `max-age=60`; a standalone build
bakes them in and the test server serves them `no-store`.

**Fix — dangling-binding guard.** The exporters already knew both the bound names
and the shipped names but never compared them. They now emit `missing: string[]` —
every placed region (`editorArt.missing`) / bound symbol frame
(`symbols.index.missing`) that NO shipped atlas packs (so it would render blank).
Surfaced loudly at both ends: `bake-editor-doc.mjs` warns per publish, and the game
warns once at boot (`warnMissingAssets` in `editor-scenes.ts`) — turning a silent
runtime lookup-miss into an explicit "re-pack the atlas or re-pick the frame".

## Standalone-build optimization (opt-in) — added 2026-07-27

The pull mirrors `deploy/` **verbatim** on purpose — the ONLINE runtime must stay faithful to
what the editor shows, so it ships assets uncompressed/redundant (both `.png` + `.webp` twins,
audiosprites in every format Howler can fall back to). A shipped **standalone** build doesn't
need that redundancy, so an **opt-in** pass trims the provably-dead bytes without touching the
online path.

- **`apps/launcher-api/scripts/optimize-build-assets.mjs`** — runs over a mirrored
  `static/assets/` in place. Two safe, idempotent transforms, plus a report:
  1. **Dead image twins.** When `<name>.png` and `<name>.webp` sit together and only ONE is
     referenced by any atlas / sprite descriptor / loader `import`, delete the other. Both (or
     neither) referenced → leave alone. Reference detection is a generic basename scan over
     `.atlas`/`.json`/`.ts`/`.js`/`.svelte`, so no per-game hardcoding.
  2. **Redundant audio formats.** Keep only the requested formats (default `mp3,ogg`; `mp3`
     alone for max savings), delete the rest, and rewrite the audiosprite manifest `src` so the
     loader never chases a removed file.
  3. **Reports** (never deletes) images referenced by no descriptor — genuinely-unused art that
     may still be loaded dynamically by name, so a human decides.
- **`pull-project-assets.mjs --optimize [--audio-formats mp3,ogg]`** runs the same pass right
  after the mirror, so a lean build is one command. **Never in the default path** — online
  publishes and the runtime override are untouched.
- Measured on Book of Borut (2026-07-27): 61 MB → ~26 MB static/assets (28 dead PNG twins +
  2 audio formats = 34.8 MB), with the `mmBG.*` authoring duplicate surfaced for review.

## Boot-splash export — the pre-canvas marks reach the build (added 2026-08-20)

The one asset class that CANNOT ride the runtime bundle: the two boot splashes
(engine mark, then the game's own) paint at frame 0, long before
`/api/editor/runtime` resolves, so they cannot be told where their own art lives.

`bootSplashExport.ts` therefore mirrors both rig bundles to **fixed** paths and
writes an index beside them:

```
deploy/_boot/boot.json      { engine?: {...}, game?: {...} }
deploy/_boot/engine/…       from _shared/spines/<bundle>            (admin-set, global)
deploy/_boot/game/…         from <C>/<P>/spines/<bundle>            (GameSettings.bootLoader)
```

Because the paths are fixed, the splash needs no lookup — it fetches
`assetBase + '_boot/boot.json'` and follows the entries. `assetBase` is the
page-relative `assets/` on a baked build and the launcher's **path-form**
`/api/deploy/f/<token>/<client>/<project>/` in runtime mode; both preserve file
extensions, which `Assets.load` requires to select a rig parser (the
query-form `?rel=` would not — see `gotcha_pixi_assetsload_querystring_url`).

It is the `boot` entry of the exporter registry, so Publish and the live assemble share one
export path, and it reuses `exportRigBundle` rather than owning any copying of
its own — a boot logo is an ordinary rig that happens to be read early.

Two constraints it must keep:

- **No shared `_pages/` dedup.** `editorArtExport` prunes that store against its
  own written set, so a boot page deduped in there would be deleted by the next
  art export. Per-bundle page copies keep `_boot/` self-contained.
- **Prune `_boot/` only** — symmetrically, never `editor-art/` or `_pages/`.

Everything fails open: a missing index, a renamed bundle, or a tier that won't
render skips that splash instead of blocking boot.

## Rigs join the dangling-binding guard — added 2026-09-18

The 2026-07-03 guard above covers a placed sprite REGION and a flipbook CLIP frame. Rigs had
none, and they are the one class addressed by a bundle PREFIX rather than a name — which is
where a reference can point somewhere this project cannot reach:

`bundleFromAssetKey` resolves a bundle in the reading project's `spines/` root or
`_shared/spines/`, and answers `null` for anything else. `exportRigBundle` returns `null` on
that `null`, and the export used to `continue` past it. `resolveRigKeysForGame` skips on the
SAME condition, so the doc keeps the full foreign prefix as its runtime lookup key: export
nothing, look up something, and the game throws `Rig: key "…" is not found in loadedAssets`
with nothing said at publish time. (Shared SHEETS have no such gap — a sheet is addressed by
the full manifest key and read verbatim, per `sharedSheetsPrefix`.)

`EditorArtIndex.spinesMissing` now carries every PLACED rig `assetKey` that names a bundle
prefix and resolved to nothing; `bake-editor-doc.mjs` warns per publish, `warnMissingAssets`
warns once at boot. `parseRigBundleKey` (`projectPaths.ts`) is what scopes it: only a real
bundle ADDRESS is reportable, so a coded/game-bundled key (`bigwin`, `fsIntroNumber`) and a
bundle NAME supplied by a `spine`-kind param are both excluded — the false-alarm class
`isBuiltinRegion` prevents for regions.

Reportable is narrower than "unresolved" a second time: `staticRigKeyIsReachable` drops a
static key the runtime can never request, because `LayoutNodeView` falls back to it only when
the bound param is empty and `resolveComponentParams` seeds every param from its def default.
A pinned component snapshot is immutable, so without this a def fixed today would keep warning
about its frozen past forever.

**The export deliberately does NOT follow a foreign prefix.** Copying another project's bundle
into this game's `deploy/` would put one client's art in another client's bundle, against
`r2-client-isolation-and-scaffold.md`, and `sharedRigPromote`'s "COPY, DON'T REFERENCE" already
answers the question: promote the bundle to `_shared/spines/` and bind it there. The authoring
side closes the loop — `saveComponent` re-points a foreign rig ref at the shared copy when one
exists, clears it when a param supersedes it, and refuses otherwise. It cannot simply refuse:
nothing in the editor can re-point a rig node's `assetKey` after it is created.

## Published snapshots — the ONLINE chain's own `deploy → bake` step (added 2026-09-29)

The online Game Maker path used to have no freeze at all: every player boot ran the whole export
chain live (`/api/editor/runtime` → `buildRuntimeBundle` → every `exporters.ts` entry, ~20-26s for a
real project) and was handed `assetBase` = the live `deploy/` tree. So any autosave — including a
flow the publish gate would refuse — reached the next player, and the tree a running game was
loading from could be rewritten or pruned under it.

Publish now does, once, what a standalone build does with `bake` + `pull`:

```
<C>/<P>/published/pointer.json            { current, snapshots[≤5] }   CAS-written, the only mutable key
<C>/<P>/published/<id>/runtime.json       the RuntimeBundle as assembled at publish
<C>/<P>/published/<id>/deploy/**          server-side copy of what a player loads of deploy/ (same lock)
```

- **Players** (`/api/editor/runtime` without `authoring=1`) get `runtime.json` of the pointer's
  `current`, with `assetBase = /api/published/f/<token>/<project>/<id>/` — files served
  `immutable` for a year, because a republish is a new id, never an overwrite. The response
  carries `ETag: "<id>"` + `no-cache`, so a reload revalidates to a 304.
- **Authoring boots** (`ie_authoring=1`, launcher links only) keep the live assemble + live
  `deploy/`, unchanged.
- **Unsnapshotted games** (published before this) fall back to the live assemble, logged
  (`no published snapshot — LIVE assemble for a player boot`), until republished.
- **Rollback** is a pointer flip to a retained id (`POST /api/game-maker/rollback`).

**Why a copy of `deploy/`, not content-hashed names.** The exporters rewrite `deploy/` in
place (stems keep their names; `_pages/` is pruned to the latest export's set), so a snapshot
pointing into the live tree would change or 404 under a running game. Content-hashing every
exporter's output means rewriting ~10 exporters and re-pointing every parent → child relative
reference (atlas → page); sharing `_pages/` with a pin set the prune must honour couples the
exporters to the snapshot store, where a mistake deletes a referenced page — the worst failure the
prune has. A copy keeps the relative tree intact, is correct by construction, and garbage-collects
as "delete a prefix". Cost (measured 2026-09-29): 130-200 MB / 240-430 objects per project, copied
with `CopyObject` (no bytes through the launcher, ~430 Class A ops per publish); five retained
snapshots ≈ ≤1 GB per project — cents per month. Revisit if projects grow an order of magnitude.
Since 2026-11-12 the copy is only what a player loads (`versionFiles`, the build pull's rule):
the exporters' subtrees plus what the bundle names, so the Sheet Maker's and Atlas Maker's source
folders (`sprites/`, `spines/`) stay behind — 776 → 503 MB over the 17 versions current then.

**Consistency.** Every assemble — authoring boots and Publish — runs under
`runtimeBundleCache.withDeployWrite`: one per project at a time (so the copy is of exactly the tree
its own assemble wrote) and at most two across the launcher (the container has OOM'd mid-bake).
Writers OUTSIDE the launcher's assembles (the desktop bake's `/api/editor/export/<id>` calls, the
Python atlas/sheet tools) are not under that lock; see `docs/status/game-maker.md` for what that
leaves open.

The build-time chain (`bake` + `pull` for standalone builds) is untouched: it reads `deploy/`
directly and never sees `published/`.

## The shared build/deploy token (admin-managed)

All of the build-time endpoints above (`/api/deploy`, `/api/editor/doc`,
`/api/editor/export/<id>`, `/api/localization/strings`) and the
runtime layout fetch share ONE token (`?k=` / `secret`). The desktop launcher fetches it from
`GET /api/launcher/deploy-token` and injects it into game builds so `bake:doc` / `pull:assets`
/ the exports run authenticated on any machine.

**Source of truth (since 2026-06-12):** the token is resolved by
`$lib/server/appSettings.ts#getDeployToken()` — the admin-managed DB value
(`app_settings.deployToken`) if set, else the `EDITOR_DOC_SECRET` env var as the bootstrap
default/fallback. Every call-site reads `getDeployToken()`, so behaviour is identical to the
old env-only setup when no DB row exists. Manage it in **`/admin` → Settings → Deploy token**
(view masked, reveal once, set a typed value, or rotate to a strong random value). Only admins
can view/set/rotate; the secret is never logged and reveals are one-shot (re-mask on reload).

**`GET /api/launcher/deploy-token` is capability-gated:** it now requires the `gamePublish`
("Build & publish games") capability (managed in `/admin` → Roles, default-ON for `admin`).
This is an intentional behaviour change — previously every signed-in user could fetch the
token. Admins keep working; other publishers need the grant.

**Per-project build token (since 2026-12-21, permissions audit A4):** the shared token reads and
re-exports every project, so a publisher granted one project should not be handed it.
`GET /api/launcher/deploy-token?project=<key>` answers that project's **build token** instead, to
a publisher who can open the project (403 otherwise). It is derived from the shared token and the
project key (`$lib/server/buildToken.ts`; nothing is stored), and every build endpoint
(`requireBuildToken`, and `projectReadClient` for the doc, runtime and file routes) takes it as
`?k=` for that one project and answers 401 for any other. The build scripts need no change: they
send whatever `EDITOR_DOC_SECRET` / `--token` holds. With it, `/api/deploy` reads the project's
own client tree whatever `<client>` the caller names. It is not the project's public read token
(the one in game URLs), which still cannot run an export. Without `?project=` the endpoint still
answers the shared token, until the desktop launcher asks per project; then that form becomes
admin-only. Gate: `check:project-build-token`.

**Rotation:** rotating the shared token also retires every project build token. Rotating requires game rebuilds to pick up the new token. Already-deployed
(baked) games are unaffected — the baked bundle embeds its assets and does not call these
endpoints at runtime. (The runtime layout fetch on the launcher home rides `&k=` from the
freshly resolved token, so it tracks rotations automatically.)
