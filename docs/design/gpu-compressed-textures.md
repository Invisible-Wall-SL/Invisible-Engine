# GPU-compressed textures (KTX2) + quality tiers

## Problem

Shipped atlas PAGES are WebP/PNG that the browser decodes to **full RGBA in VRAM**: a
2048×4096 page = 32 MB. The Book of Borut remake holds ~160 MB in just five
background/UI pages (measured live: `S_Game_Background`, `S_Game_UI`, `S_Game_UI2`,
`S_Game_UI2_2`, `S_Game_Freespin`), before rig symbol atlases. That exceeds iOS
Safari's per-tab memory ceiling, so the WebContent process is jettisoned ("A problem
repeatedly occurred") — the game runs (buttons/sound/flow) but the canvas is dead.
Desktop and Samsung survive on headroom. (Renderer is already WebGL — PR #169 — this is
memory, not the backend.)

## Approach

Ship **KTX2 (Basis Universal, UASTC)** twins of large pages. KTX2 stays compressed into
VRAM — the loader transcodes per-device to ASTC/ETC2/BC — cutting texture memory **4–8×**
at the SAME resolution. One `.ktx2` is universal (transcodes on any WebGL2 device), so no
per-device page variants. A `?quality=high` tier opts high-memory targets (arcade / kiosk)
back into the uncompressed full-res pages.

**Fail-safe / parity:** every hop degrades to today's WebP/PNG when a KTX2 twin is absent
(un-encoded project, encoder off, page skipped) or when `?quality=high` is set — and, at load,
when the twin was chosen but fails (transcoder unreachable or invalid, `.ktx2` 404): the entry's
`fallback` is loaded instead (see "Load").

## Pipeline (produce → carry → load)

- **Encode** — `apps/launcher-api/src/lib/server/ktx2Encode.ts` wraps `ktx2-encoder`
  (bundles the Binomial `basis_encoder.wasm`; runs in Node). `encodePageToKtx2(bytes)`
  decodes via `sharp` → raw RGBA, encodes **UASTC q1 + Zstd, no mipmaps** (validated sweet
  spot: ~9 s, ~3.5 MB, ~345 MB peak for a 2048×4096 page). The encoded size comes from
  `targetSize()` in `ktx2Dimensions.ts`: every page is **padded** to whole 4×4 blocks with
  transparent texels past its right and bottom edges, and only a page over 4096 px on a side is
  downscaled first (see "Block alignment" and "Automatic downscaling" below). The encoder reports
  the twin's size and where the page's pixels sit in it (`contentWidth`/`contentHeight`); a
  descriptor declares the padded size and rescales its coords only onto a downscaled content. A
  page over the encoder's ~12 Mpix cap is encoded in bands and joined (see "Big pages"). The pixels
  are **premultiplied** before encoding and the twin is named `<stem>.r<revision>.pm.ktx2`
  (`twinFileName`, see "Alpha" and "Block alignment"). Returns null (→ ship WebP) when a page is
  under a 256×256 page's area (`MIN_ENCODE_PIXELS`; 1 Mpix until 2026-11-12, see "Coverage"), or
  on any failure. stdout is silenced (the wasm spams per-slice). With `noDownscale: true` a page
  that would need a downscale gets no twin, for a descriptor whose coordinates are whole pixels a
  rescale cannot keep (a bitmap font's glyph rects); fonts and the engine's stock art use it.
- **Export funnel** — `PageStore.ensure()` (`pageStore.ts`) gives every sheet, image and rig page
  its twin, once per content hash: `_pages/<hash>.r4.pm.ktx2` beside the shared WebP (an
  already-premultiplied rig page gets its own `<hash>.srcpm.r4.pm.ktx2`, see "Alpha"). A sheet then
  writes a SECOND spritesheet JSON whose `meta.image` points at the twin (frame rects unchanged,
  `meta.size` the padded size; rescaled only for a downscaled page), recorded as
  `EditorArtSheet.ktx2Json`; a standalone image records `EditorArtImage.ktx2` (no JSON) and, when
  the twin is padded, `ktx2Frame`, the texels the image covers, which the runtime frames the twin's
  texture to (`pixi-svelte` `assetLoad.ts`, `Asset.frame`); a rig writes a `.ktx2.atlas` (see
  "Rig"). A rig exported
  without a store (`bootSplashExport`) encodes each page beside its atlas. Gated by
  **`ENV.KTX2_ENCODE`** (default OFF — encoding is CPU/memory-heavy and blocks the loop; enable
  deliberately per bake, verify launcher RAM).
- **Transport** — unchanged: `bake-editor-doc.mjs` embeds the index, `pull-project-assets.mjs`
  mirrors every `deploy/` byte, `runtimeBundle.ts` carries the same `EditorArtIndex`. The new
  `ktx2Json`/`ktx2` fields ride along.
- **Load** — `pixi-svelte/InitialiseApplication.svelte` registers Pixi's KTX2 loader
  (`import 'pixi.js/ktx2'`) and **self-hosts the transcoder** (Pixi's default is an external CDN —
  forbidden). The `libktx.{js,wasm}` files are vendored INTO the engine package
  (`pixi-svelte/src/lib/transcoders/ktx/`) and imported via Vite `?url`, so they emit into every
  consuming build's own `_app/immutable/assets/` — reaching standalone game builds too (whose
  `static/` comes from the game repo, NOT the engine). They are **real files, not inlined**:
  `config-vite`'s `assetsInlineLimit` inlines everything else but returns `false` for libktx
  (~520 KB gz that only the compressed tier ever fetches). Every game build is an ES-module
  bundle (`_app/immutable/bundle.<hash>.js`, imported by the `index.html` shell or the embed's
  `game.js`), so their URL is Vite's `new URL(…, import.meta.url)`: beside the bundle, i.e.
  `<page dir>/_app/immutable/assets/…` online and in an inline delivery, the CDN folder `game.js`
  came from in an embed. (The old inline `iife` build needed `config-vite/assetUrls.js` to anchor
  them; it went with that build, 2026-11-03.)
  `ktx2Transcoder.ts` fetches both files on the FIRST `.ktx2` load (a page on the uncompressed
  tier never downloads them), refuses a non-OK answer, an HTML page or an invalid wasm, and hands
  Pixi's worker same-origin `blob:` URLs of the checked bytes — Pixi's own failure modes are an uncaught
  `TypeError` (script 404) or a load that never settles (wasm 404). `apps/lines/src/editor-scenes.ts`
  registers the `ktx2Json`/`ktx2`/`ktx2Atlas` variant unless `?quality=high`, keying the
  loadedAssets entry off the WebP path so lookups are tier-identical, and records the WebP/PNG as
  the entry's `fallback`; `AssetsLoader` loads it when the `.ktx2` path fails and warns once per
  session (`[ktx2] …`, a Sentry breadcrumb when reporting is on). Guarded by
  `pnpm check:ktx2-transcoder` (runtime on the test server, inline delivery, embed; transcoder
  blocked, wasm blocked, wasm stalled, `.ktx2` missing, `?quality=high` fetching no transcoder).
  Each transcoder fetch times out after 30 s and a failed check is retried once before the session
  settles on the WebP/PNG twins.
- **What a host must allow** for the compressed tier to stay compressed (otherwise it degrades to
  the WebP/PNG twins, never to missing art): (1) **CORS on the transcoder files.** `libktx.*` is
  fetched by the page with `fetch()`, so a delivery whose files sit on a partner CDN on another
  origin needs that CDN to answer `Access-Control-Allow-Origin` for them, exactly as it already
  must for the textures. (2) **`blob:` under a CSP.** Pixi's KTX2 worker is itself a `blob:`
  worker and loads the checked transcoder with `importScripts(blob:…)`, so a page with a Content
  Security Policy must allow `blob:` in `worker-src` and `script-src`.

## Coverage: what the compressed tier loads compressed

Everything that is a page loaded from a file, since 2026-11-12. Measured on the compressed tier
before that change (headless Chromium, iPhone UA, 390×699 DPR 3, the live snapshots), 7–67 MB a
game was still uncompressed RGBA from three gaps, each closed here:

- **The engine's stock art** (`apps/lines/src/game/assets.ts`: `reels_frame`, `symbols2/3`,
  `SD2_Coin`, `fs_screen`, the stock fonts…), registered for every game, had no twins at all.
  `scripts/check-stock-ktx2.mjs --write` encodes every stock page with the launcher's encoder,
  padded, beside the page in `apps/lines/static/assets/`, writes a twin descriptor beside each
  descriptor (`x.ktx2.atlas`, `x.ktx2.json`, `x.ktx2.xml`) and records the hash of every file a
  twin came from in `apps/lines/src/game/stockTwins.json`; the same script without `--write` is
  the gate (in `check:all`). A build ships a twin only beside the engine's own bytes: `config-vite`
  `stockTwins.js` copies the twins a game repo's `static/` lacks, skips any stock file the game
  replaced, and names what shipped in `__IE_STOCK_TWINS__`. On the compressed tier
  `stockAssetsOnTier` (`apps/lines/src/game/stockTwins.ts`) points each shipped twin's entry at it,
  the original as its `fallback`; the stock skip compares against that same table. One standalone
  stock image (`payFrame`, 1001×996) keeps no twin: padding it would draw it larger.
- **Pages between 256×256 and 1 Mpix** (baked FX flipbooks, the shared static symbol sheet) were
  under the old floor. They get a twin at the next assemble: a page with no twin is re-tried on
  every assemble, so no encoder revision bump is needed.
- **Bitmap font pages** never had twins. `fontExport.ts` now encodes each page padded (a glyph rect
  is whole pixels, so it cannot be rescaled), writes `<descriptor>.ktx2.<ext>` beside it, content-
  cached by the page's ETag + size and the encoder revision (`<page>.meta.json`), and records it as
  `FontEntry.ktx2DescriptorFile`; `bakedFontAssets(…, compressed)` loads it with the plain
  descriptor as fallback. It rides the existing chain: `editor-fonts/` is an export-generated
  subtree, so bake embeds the catalog, the pull mirrors it and a version freezes it.

What stays uncompressed, because it is drawn at runtime: render targets (the back buffer, filter
and `cacheAsTexture` targets: ~5 MB at a phone's 780×1398 idle, more during an FX-heavy win), text
textures (Pixi `Text`, ~1–2 MB), and a page under the floor.

`?perf=1`'s Copy (`perf: 7`) lists every texture by source, kind, size and format
(`textureList`) and every `.ktx2` that fell back to its WebP/PNG with the reason
(`ktx2Fallbacks`), so a device's reading names what it holds uncompressed.

## Adaptive quality tier

ONE build serves every device. **Every phone and tablet** (WebKit's per-tab memory cap is why this
exists), **low `deviceMemory` (≤4 GB)**, and since 2026-11-29 **a desktop or laptop whose GPU takes
the twins as BC7 or ASTC** → load the compressed KTX2 variants (4× less VRAM, **same
resolution**); an **arcade cabinet / kiosk**, a desktop without BC7 or ASTC and a software renderer
→ the uncompressed full-res originals. `?quality=high` / `?quality=low` force it. `textureTier` in
`deviceClass.ts` decides, and `?perf=1` reports why (`device.textures`).

Which device is a phone is decided once, at boot, in `pixi-svelte` `deviceClass.ts` (owner's rule,
2026-11-12: a touch device is a phone unless it is an arcade):

1. the user agent names iOS or Android, or a Mac reports touch (an iPad, or an iPhone asking for
   desktop sites): a phone;
2. no touch, or a mouse or touchpad as the primary pointer (`pointer: coarse` false): a desktop;
3. a touch screen with a finger as its primary pointer is a phone when the browser zoomed the page
   out to fit (it ignored the page's `width=device-width`: a phone browser showing the desktop
   site), or when its GPU is a phone family (Adreno, Mali, Immortalis, PowerVR, Apple, Xclipse,
   Maleoon) not driven through Direct3D. The GPU's name comes from a throwaway 1×1 WebGL context,
   made only here; a desktop GPU, a masked name or no WebGL leaves it a desktop.

Before 2026-11-12 only step 1 existed, so a phone browser in "Desktop site" mode (a Linux desktop
UA; the default on Android tablets and foldables) got the uncompressed pages — which is how one
Android phone could look different from another (2026-10-15, below in "Alpha").

**A desktop's art** (owner, 2026-11-29: "Compressed textures on desktop next"; until then every
desktop loaded the uncompressed pages). Asked only of a desktop with no touch or with a mouse or
touchpad first (`no-touch`, `fine-pointer`), not under 4 GB, from the same throwaway context
(`gpuSupport`, one per page for the class and the art):

| GPU                                                                             | Art             | Why                                                                                     |
| ------------------------------------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------- |
| ASTC (`WEBGL_compressed_texture_astc`: Apple silicon, an ARM laptop)            | KTX2 → ASTC 4×4 | UASTC is ASTC's own block layout                                                        |
| BC7 (`EXT_texture_compression_bptc`: every D3D11 / GL 4.2 / Vulkan desktop GPU) | KTX2 → BC7      | the same 8 bpp, near-direct from UASTC                                                  |
| neither (a D3D10-class GPU: BC1–BC3 only)                                       | uncompressed    | UASTC → BC3 bands at the same 8 bpp; ANGLE's ETC2 is decoded on the CPU, saving nothing |
| a software renderer (SwiftShader, llvmpipe, Microsoft Basic Render)             | uncompressed    | no GPU memory to save; the transcode is CPU; keeps the current-games renders            |
| no WebGL for the probe                                                          | uncompressed    |                                                                                         |

A **touch-first desktop** (`windows-gpu`, `desktop-gpu`, `gpu-unknown`, `gpu-hidden`: by the
2026-11-12 rule an arcade cabinet, or a Windows tablet without its keyboard) keeps the uncompressed
pages: the art it was made for, at the size it is shown, with no memory to save. Pixi's own target
order (`bc7 → astc → etc2 → bc3 → rgba8`) then picks the row's format: `ktx2TranscodeTarget.ts`
drops BC where ASTC exists, except on a `desktop-bc7` page (ASTC beats BC7 only on an Apple GPU or
without BC7, as a desktop driver may offer an ASTC it only emulates). Pixi's list is what WebGL
**and**, where there is an adapter, WebGPU both offer; a desktop whose WebGPU adapter lacks texture
compression would be handed neither, so its `.ktx2` loads fail before the transcoder is fetched and
each loads its WebP/PNG twin, named in `ktx2Fallbacks`.

**What it costs a desktop.** One 1×1 WebGL context at art registration (a touch-first desktop already
made it for its class; it is shared), and on the compressed tier what a phone already pays: the
transcoder (`libktx`, ~520 KB gz, fetched once, cached), Pixi's WebGPU adapter probe and a wasm
transcode per page in a worker, off the main thread.

**The trade, measured.** The twins are UASTC q1 + Zstd. Drawn 1:1 against the shipped WebP they are
not lossless (2026-11-03, `overlay-buffaloduel`: PSNR 34–38 dB, worst 76–107/255, the loss in the
UASTC encode, not in the transcode), and that is why desktop had stayed uncompressed. The owner took
the trade for the memory (Salmons on an Intel Arc: 117–144 MB of `bgra8` against ~38 MB of ASTC on a
phone). The lever if a desktop shows it is the encoder (`uastcLDRQualityLevel`, then
`KTX2_ENCODER_REVISION`), not this rule. Raising the UASTC level was measured at ~0.5 dB and
rejected; what did move it was padding instead of flooring and banding instead of downscaling
(revision 4: `test6`'s worst measured page 32.8 → 38.9 dB, Salmons' 31.7 → 41.5 dB, BC7 and ASTC
alike; [status/engine](../status/engine.md), 2026-11-29). The change's own measurements (memory, transcode, pixel
differences per game) are in [status/engine](../status/engine.md), 2026-11-29.

So the low/high split is **compressed vs uncompressed at full resolution**, not a resolution cut —
arcade keeps pristine art, iPhone fits in memory. A page over 4096 px on a side IS downscaled for
its twin; its sheet JSON then carries `meta.scale` = the ratio, so every frame keeps its logical
size (`sheetOnPage.ts`, since 2026-11-09 — before that a natural-size frame drew smaller on the
compressed tier), and a standalone image records `ktx2Resolution` (since revision 4 always, not
only once a resolution tier knew the source's size; see [arcade-4k-builds](arcade-4k-builds.md)
Phase 1). KTX2 is encoded **without mipmaps** (a 2D game draws near 1:1; mips add ~33% VRAM + transcode
cost), and a banded page could not join a mip chain anyway (see "Big pages").

## Rig / rig atlases (the dominant VRAM)

The rig atlas pages — NOT the editor-art sheets — are the bulk (~490 MB in the remake,
dominated by full-screen backgrounds/UI used as rig atlases). `rig.ts` `exportRigBundle`
encodes a `.ktx2` twin of each atlas page and writes a second `.atlas` whose page-name lines
point at the twins and whose `size:` lines are the padded twin sizes (region coords unchanged,
rescaled only for a downscaled page); carried on
`ExportedRigEntry.ktx2Atlas`. The rig runtime's own atlas loader loads each page via `loader.load({src})`
**by extension**, so a `.ktx2` page routes through our KTX2 loader with no rig-runtime change.
The game swaps `atlas`→`ktx2Atlas` on the compressed tier (`bakedEditorArtAssets` rig loop).

## Block alignment (the one hard constraint)

BC7, ASTC 4×4 and ETC2 — every target Basis transcodes to — store pixels in **4×4 blocks**, so an
encoded page whose width or height is not a multiple of 4 has no valid encoding. It uploads with
**no error** and samples as **fully black**: no exception, no console warning, a valid `.ktx2` file
served 200. Indistinguishable from "the art failed to load", and only on the compressed tier — the
one phones get and desktops do not.

It shipped that way. Measured on the live Book of Borut build: of the nine KTX2 pages on the board,
the three that were not 4-aligned rendered black — `1851×2800` (R_Board → the reel interior and
cabinet) and `3250×2048` twice (the UI sheet → panel frames, and the UI button rig page → spin, ±,
turbo, auto, buy bonus) — while all six aligned pages rendered correctly. The old rule aligned only
on the DOWNSCALE path and only to a multiple of **2**; `3250` is even, so it passed, and
`3250 / 4 = 812.5`, so the GPU did not.

`ktx2Dimensions.ts` makes both axes whole blocks on **every** path. Until revision 4 (2026-11-29)
it FLOORED them and every referencing atlas/sheet rescaled its coords to the floored size, which
made the twin a resample of the whole page: measured on `test6`, whose 47 shared pages included 22
floored by 1–3 px, those pages drew at 33–41 dB against the WebP where the pages encoded at their
own size drew at ~43 dB (the UASTC q1 encode alone). Since revision 4 it PADS them past the right and bottom edges, the way the stock and font twins
already did: every pixel keeps its coordinate, and each descriptor declares the padded page size
(`size:` in a `.ktx2.atlas`, `meta.size` in a sheet, `ktx2Frame` on an image) and rescales nothing.
The padding REPEATS the last column and row (`decodeToTarget`), not transparent texels: Pixi does
not inset UVs, so a frame flush with the page edge drawn larger than its pixels (a full-page
background on a high-DPR screen, a half-tier image) reads half a texel past it with the bilinear
filter, which the WebP clamps to its edge texel; transparent padding would fade that edge on the
twin alone. Guarded by `pnpm check:ktx2-alignment` (36 checks, including a 14,000-case sweep and the band
join) and `pnpm --filter launcher-api check:ktx2-padded-pages` (the real page store, rig export and
encoder, the twin's texels read back through the runtime's own transcoder).

**The twin's name carries the revision** (`<stem>.r4.pm.ktx2`, `ktx2Alpha.ts` `twinFileName`). A
twin's descriptor keeps its name across a revision (`<sheet>.<version>.ktx2.json` hashes the
regions, not the encoder) while revision 4 changed the coordinates in it, and `deploy/` files are
served `max-age=60`: under one name, a tab holding the old descriptor could load the new texture, and
on the 4096² page, which revision 3 shrank to 3316², every frame would sample the wrong art. Under
its own name an old descriptor finds its own twin or, once the prune took it, a 404 and the WebP
fallback.

**`KTX2_ENCODER_REVISION` is what makes a fix like this reach existing projects.** `PageStore`
content-addresses a twin by its SOURCE ETag+size, so art that has not changed is never re-encoded —
which would have left every already-baked project serving the broken twin forever. The revision
rides in the `_pages/<hash>.meta.json` sidecar; a mismatch re-encodes. Bump it for any change that
alters the bytes produced for an unchanged source.

## Alpha: twins are premultiplied (`.pm.ktx2`)

A PNG/WebP page is premultiplied by the browser on upload; a compressed page cannot be, so Pixi's
KTX2 loader marks every texture it makes `no-premultiply-alpha` and Pixi switches that node's blend
to the `-npm` variant (`add` → `SRC_ALPHA, ONE`). Pixi's batch shader has already multiplied the
colour by the node's alpha, so the `-npm` blend applies it a SECOND time: a layer at opacity α
drew at α² on the compressed tier, i.e. on every phone. Opaque art at full opacity is unaffected,
which is why it hid: it is the glows, fades and particles that go dim. Owner-reported 2026-10-15
(a pink backdrop glow missing on a Pixel, present with `?quality=high` and on a Samsung that was in
Desktop-site mode, so loading PNGs). Rig pages declaring `pma: true` were worse off: already
premultiplied bytes, labelled straight.

The contract:

- **Encode** (`ktx2Alpha.ts`, `ktx2Encode.ts`): every twin is premultiplied with the browser's
  8-bit rule, unless its source already is (a rig atlas page with `pma: true` —
  `atlasPremultipliedPages`), and is named `<name>.pm.ktx2`. The NAME is the contract because it
  travels through every reference (a sheet's `meta.image`, a rig atlas page line, an image `src`)
  and because a twin from before it keeps its `.ktx2` name and its straight treatment, so bytes and
  label never disagree.
- **Load** (`pixi-svelte` `ktx2AlphaMode.ts`, installed by `InitialiseApplication`): a `.pm.ktx2`,
  or any page whose rig atlas declares `pma: true` (the loader's `data.alphaMode`), is marked
  `premultiplied-alpha`, so it takes exactly the PNG's blend path.
- **Guard:** `pnpm check:ktx2-premultiplied` pins the writer's suffix to the reader's matcher, the
  premultiply rounding and the `pma` page parse.

Measured in headless Chromium on pixi 8.22, a soft glow at opacity 0.5 over `#321c31`: the straight
twin added half of what the PNG added (`add` centre red 100 vs 150), and the `.pm.ktx2` matched the
PNG to within 1/255 under both `add` and `normal`. Real art (8 pages of `apps/price`) encodes ~6%
SMALLER premultiplied (8.3 → 7.9 MB), because transparent texels become zero.

**Rollout.** Two things change at different times:

- **On the runtime release, without a republish:** a page whose rig atlas declares `pma: true`. Its
  old plain `.ktx2` twin already held premultiplied bytes (the old encoder passed them through), and
  the loader now honours the atlas's `data.alphaMode` for it — so those rigs stop double-darkening
  on phones in every live game. Intended: it is the same correction, and it needs nothing re-encoded.
- **On republish:** everything else. `KTX2_ENCODER_REVISION` 3 makes the next assemble (authoring
  boot or Publish) re-encode every twin as `.pm.ktx2`. A published snapshot keeps its old straight
  `.ktx2` twins, which the new runtime still reads as straight.

The re-encode is the expensive part: ~9 s of synchronous wasm per page that blocks the launcher's
event loop, so a project's first assemble after the deploy takes minutes and can outrun the 90 s
client budget (`gotcha_runtime_assemble_outruns_client_timeout`). Re-bake the active projects right
after the launcher deploys, before authors or Publish need them — as for the WebP migration.

**Do not roll the runtime back past this change once projects have re-encoded.** A pre-fix engine
reads `.pm.ktx2` as straight and darkens every soft edge further than before the fix. The same holds
for a game pinned to a pre-fix release, and briefly for a publish landing between the launcher
deploy and the runtime release (it corrects itself when the release promotes). See
`docs/guides/release-and-rollback.md` §4.

## Automatic downscaling, and big pages

`targetSize` downscales the COMPRESSED variant only when its longest side is over
`DEFAULT_MAX_DIMENSION` (4096, every iPhone GPU's `MAX_TEXTURE_SIZE`): uniformly, the long side to
4096, each side rounded to a whole pixel, then padded to blocks — a 4096×8096 cinematic → content
2072×4096 in a 2072×4096 twin — **in the pipeline, so no source art is touched**. Callers rescale
the matching coords onto the content: `sheetOnPage(…, contentWidth, contentHeight)` for sheets
(`meta.scale` = the ratio), `rewriteAtlasForKtx2` for rig (page-aware: rewrites each such page's
`size:` line to the padded size and rescales its region `bounds`/`offsets`/`orig`/… — uniform
scale, so rotated regions stay correct), `ktx2Resolution` for an image. Verified on the real
`R_Cinematic1` rig (all coords stay in-bounds). Rig attachment sizes come from the SKELETON, not the
atlas, so a downscaled rig page renders at the authored world size regardless — the reason this is
safe.

**Big pages are banded, not downscaled** (revision 4). The bundled Basis encoder refuses more than
12,582,912 texels in one call ("Reduce resolution or split the input"), and until revision 4 a page
over `MAX_ENCODE_PIXELS` (11 Mpix) was downscaled to fit: a 4096² page shipped at 3316², 36.7 dB on
`test6`. Now `encodeBands` splits such a page into bands of whole block rows under the cap (a 4096²
page: two 4096×2048 bands), each band is encoded on its own, and `ktx2Stitch.ts` joins them: a UASTC
level is the page's 4×4 blocks in row-major order, each encoded independently, so the bands' level
data laid end to end IS the whole page's (measured: 0 of 262,144 blocks differ between a 2048²
`test6` page encoded whole and in halves). The joined file is band 0's header, descriptor and
key/value data with the full height and the level supercompressed again (Zstd level 6, within 0.5 %
of the encoder's own). One twin, one texture, so no consumer's frame lookup changes. Splitting the
page into several textures was the alternative, and it would have broken every whole-page consumer:
a frame or region that straddles the split, a standalone image, a font page. Cost on the 4096²
`test6` page: 6.1 s and 593 MB peak RSS against 4.4 s and 567 MB for the downscale, 1.9 MB against
1.3 MB on disk.

## Rollout

1. Set `KTX2_ENCODE=1` on the launcher; re-bake + pull + Runtime release + republish +
   admin Reconcile the remake (`reference_runtime_release`,
   `gotcha_online_remake_stale_until_republish_reconcile`).
2. The transcoder ships automatically with the engine bundle (Vite `?url`) — no static-file
   step. It only needs a fresh build of the game so the emitted `libktx.*` assets are present.
3. Verify: Browser-pane memory walk (five 32 MB pages → ~4–8 MB each), then a clean load on
   the affected iPhone (iOS 18+) and Pixel.

## Page dedup (the over-time leak fix)

The rig atlas pages were the dominant VRAM, and worse, each rig carried its OWN copy of
its page — the same full-screen image (`S_Game_UI2` → R_SpinButtonNew + R_Turbo + R_Auto + the
sheet) loaded as 3–4 separate 32 MB textures, and MORE loaded as features mounted over play, a
monotonic climb that OOM-crashed iOS after a while (confirmed live: `managedTextures` grew
25→41). `pageStore.ts` is a **content-addressed page store**: `PageStore.ensure(sourceKey, ext)`
writes each unique page (keyed by source ETag+size) ONCE to `deploy/_pages/<hash>.{webp,ktx2}`
and every sheet/rig references it by the base-independent relative path `../../_pages/…`
(verified to resolve through Pixi's `path.normalize` + the spritesheet loader, baked + runtime).
So a page shared by N rigs + the sheet becomes ONE GPU texture. `editorArtExport.ts` (sheets +
standalone images), `exportRigBundle` (rigs, via a shared `pageStore` param) and
`symbolExport.ts` (symbol rigs and, since the tier was wired end to end, symbol SHEETS) all dedup
through the one store the runtime assemble owns. A downscaled shared
ktx2 page reports its dims so every referencer rescales coords by the SAME factor (composes with
#179). Content-cached (skip-if-exists, meta sidecar) so the per-boot `/api/editor/runtime`
assemble stays fast. **`_pages/` is pruned in exactly ONE place** — `runtimeBundle.ts`'s
`prune:pages`, against `pageStore.written`, after every exporter has joined. No individual
exporter prunes it, not even one that made its own store: a page is stale only once every
exporter that could claim it has run, and on the BAKE path art and symbols are separate HTTP
endpoints that cannot see each other. Whatever an offline bake leaves behind is reclaimed by the
next publish.

## Follow-ups

- Optional per-device RESOLUTION downscale tier (encode a smaller ktx2 variant + scale atlas
  coords) if compression-at-full-res ever isn't enough for a very low-memory device.
- Isolate the encode in a worker/child process (non-blocking + memory-isolated + stdout
  captured) so it's safe to run inline on the shared launcher without the OFF default.
- The engine's one standalone stock image without a twin (`payFrame`, 1001×996): the runtime can
  now frame a padded image twin (`Asset.frame`), but `stockTwins.ts` does not pass one yet.
- Free each `ktxTexture` after its transcode. Pixi 8.22's KTX2 worker never calls `delete()`, so
  its wasm heap holds every twin it transcoded for the session (97 MB after
  `overlay-buffaloduel`'s 26 twins in Node, 33 MB when each is freed). A suspect for an iPhone
  loading most twins as WebP, not shown on a device: read the `perf: 7` Copy's `ktx2Fallbacks`
  first.
