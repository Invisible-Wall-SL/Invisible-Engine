# Invisible Font Maker

Create, view, and save the fonts your games use. Upload a normal TTF/OTF/WOFF font
the game draws with as is, import an existing BMFont, or bake a fresh bitmap font from a
TTF/OTF in the browser — all writing into the project's R2 font catalog that the engine reads.

## What it is

A launcher-native authoring UI for the project font catalog (`fonts.json` in the
shared `invisibleassets` R2 bucket). It has five tabs:

- **View** — lists the project's fonts (with a `_shared` library fallback) and
  live-renders each one with PIXI so you can read it before you commit to it.
- **Upload font** — upload a normal font file (`.ttf`/`.otf`/`.woff`/`.woff2`) and use
  it **as is**, with no bitmap: the game draws text with the font itself. Saved as a `web`
  font.
- **Import** — upload an existing **BMFont** descriptor + page image(s), preview it,
  and save.
- **Generate** — upload a **TTF/OTF**, pick a character set + size + effects, and
  bake a BMFont (XML descriptor + page PNG) entirely in the browser, then save.
- **Swap** — replace one font with another **everywhere in the project**: make the
  new font in Upload font, Import or Generate, then point every use of the old one at it.

**Bitmap or normal font?** A bitmap font (Import / Generate) is pictures of each letter, so
gradients, outlines and shadows are baked in and a counting win amount stays cheap to redraw;
it only has the characters it was baked with. A normal font (Upload font) has every character
the font file has and stays sharp at any size, but effects come only from the text node's own
style, and the game re-renders the text each time it changes — fine for titles, labels and
info pages, not the best choice for an animated counter.

Bitmap output is byte-compatible with what the games already load: a BMFont `.xml`
descriptor + page PNG. Games and the Scene Editor pick a font by its catalog **id**
(the Folder / id you set when saving), so two fonts that share a typeface name — say,
two gradient variants of one family — stay separate.

- **Where it runs:** the launcher itself, at `/fonts` — a real full-page route
  inside `(app)`, behind the auth + role gate. It is **never an iframe** and
  never a redirect; the page is client-only (`ssr = false`) because it renders
  fonts live with PIXI, but its `load` still runs server-side to resolve the
  active client/project and your publish entitlement.
- **Access:** the `fontMaker` tool, granted by default to `admin`, `developer`,
  `artist` and `pipelineTester` roles (overridable per role/user in the admin panel like any
  tool). Every authenticated Font Maker user can **read** the shared `_shared/fonts/`
  library, but **publishing** to it (save/overwrite/delete a shared font) needs
  the separate `fontPublish` capability — default-ON for `admin` only. The
  Save-target selector (Project vs Shared library) only appears for holders of
  that capability; `includeSharedFonts` alone widens the read allow-list and is
  **not** a write gate, so the font endpoints check `fontPublish` explicitly.

## How to use it

The page header shows the active **client / project** — every save, delete, and
the View catalog are scoped to that project (set it from the launcher project
selector before you start). Two shared controls at the top — **Sample text** and
a **Size** slider — drive every live preview across the View, Generate and Swap tabs.

### View — see what the project already has

1. The View tab loads the project's catalog on open. Each font is a card with its
   `name`, a `bitmap`/`web` badge (and a `shared` badge if it came from the
   `_shared` fallback), its catalog `id`, a page-image thumbnail (bitmap), and a
   live PIXI render of your Sample text at the current Size.
2. **Edit** (bitmap fonts baked here only) reopens that font's saved bake recipe
   in the Generate tab so you can tweak params and re-bake.
3. **Delete** removes the entry and its R2 files after an inline **Delete? → Yes,
   delete** confirm. Delete is hidden for `_shared` fonts unless you hold
   `fontPublish`.
4. **Swap…** opens the Swap tab with that font picked as the one to replace.

### Upload font — use a normal font as is

1. Open the **Upload font** tab and drop (or choose) one or more `.ttf`/`.otf`/`.woff`/`.woff2`
   files. Several files (Regular, Bold, Italic) can go under one family. Anything else is
   refused with a pointer to the right tab. The ⓘ **How it works** tip sums up the trade-offs. Switching
   to another tab before saving clears the dropped files.
2. Set the **Family name** (defaults to the first file's name) and each file's **Weight** /
   **Style**. The live preview renders your Sample text with the real face.
3. Set the **Folder / id** and save, as for Import below.
4. The font now appears in every picker that takes a normal font: Scene Editor and Component
   Editor text (`name [web]`), Game Config's Game info pages, and Rigger text. It ships with
   the game through the same export as bitmap fonts. Symbols' win-amount font list is
   bitmap-only on purpose (the counter is bitmap text).

### Import — bring in an existing BMFont

1. Open the **Import** tab and drop (or choose) a BMFont descriptor
   (`.xml`/`.fnt`/`.json`) **plus** every page image it references
   (`.png`/`.webp`/`.jpg`). The panel lists the detected face name, glyph count, and
   each declared page, flagging any page you haven't supplied — you must supply
   **every** declared page before saving. A TTF/OTF dropped here is refused with a
   pointer to Upload font (use as is) or Generate (bake to bitmap).
2. Preview it live with PIXI `BitmapText`.
3. Set the **Folder / id** (1–64 chars: letters, digits, `-`/`_`, starting with a
   letter or digit). It defaults to a slug of the face/family name.
4. Pick the **Save target** (Project, or Shared library if you can publish) and
   click **Save to project** / **Save to shared library**. If the id is already taken,
   the panel says so and Save stays disabled until you pick a new id or tick
   **Overwrite the existing** font.

### Generate — bake a bitmap font from a TTF/OTF

1. Open the **Generate** tab and drop/choose a TTF or OTF. `opentype.js` reads the
   real glyph outlines, metrics, and kerning.
2. Set the **Family name** (becomes both the catalog `name` and the descriptor's
   `<info face>`) and the **Folder / id** (tracks the family name until you edit
   it by hand).
3. Pick a **character set** preset:
   - **Digits (0-9)**
   - **Currency** — digits plus `. , $ € £ ¥ ¢ + -` and space. ⚠ This preset
     bakes **no letters** (see [Traps](#traps)).
   - **Alphanumeric** — digits + A–Z + a–z.
   - **ASCII printable** — `0x20`–`0x7E`.
   - **Custom** — type the exact characters in the textarea.
4. Set **glyph size**, **page max width/height**, toggle **kerning**, and
   configure **effects** (fill — **Solid** or **Gradient**; outline width/color;
   drop shadow offset/blur/color), then **Bake**.
   - **Gradient** opens a Photoshop-style ramp editor. The bar runs **glyph top →
     glyph bottom** (each glyph's own ink box, so the whole ramp fits inside every
     letter). **Click the rail under the bar to add a colour stop** — it starts as
     the colour the ramp already shows there — **drag** it to move, and **drag it
     off the rail** (or select it and press Delete) to remove it; arrow keys nudge
     the selected stop, Shift for bigger steps. The selected stop's **Color**,
     **Opacity** and **Location** sit under the bar, with **Delete** and
     **Reverse**. The small **diamond** between two stops is their midpoint — drag
     it to shift where the 50/50 blend lands, exactly like Photoshop. A stop's
     opacity bakes into the PNG's alpha, so a ramp can fade a glyph out.
5. The preview renders through the **same** load path a game uses (`BitmapText`
   built from the baked descriptor + page blob), so it doubles as a metrics
   self-check. The panel reports page size, page count, glyph count, kerning
   count, and any characters the font lacked (skipped).
6. Pick the **Save target** and click **Save to project** / **Save to shared
   library** (a taken id needs the same **Overwrite the existing** tick as Import).
   Generated fonts also persist an
   authoring-only re-bake recipe (the source font + bake params) so they can be
   reopened via **Edit** later; the recipe is never shipped to a game.

### Swap — replace a font everywhere in the project

1. Make the replacement first (Upload font, Import or Generate) if the project does not have it yet.
2. Open **Swap** (or **Swap…** on a View card). Pick the font to **Replace** and the
   font to swap in **With**. Both lists hold every font the game renders: the
   project's own and the `_shared` library's. Each pick live-previews.
3. **Find references** is a dry run. It lists, per tool, every place that uses the
   font, and writes nothing:
   - **Scene Editor**: text node fonts (and their per-ratio overrides), component
     instance font params, bound HUD components' fonts;
   - **Project components**: font param defaults and text inside the component;
   - **Component project defaults**: the per-project font param values;
   - **Flow**: text message fonts, in the event graph and every mode's graph;
   - **Symbols**: the win-line amount font, the coin label and each jackpot tier.
   A reference counts when the game would resolve it to that font, by id or by name.
   Another font that shares its face name, and built-in families such as
   `proxima-nova`, are left alone.
4. **Swap N references → Yes, swap** writes them. The swap reads every doc again
   first: if the count is no longer the N you confirmed, nothing is written and the
   new list is shown to confirm. If another author has the Scene Editor, Flow, Symbols
   or one of those components open, nothing is written and the page names them. Each
   doc is then saved under its ETag with a full backup, so it can be restored from that
   tool's backups. One saved by someone else in that moment is reported **not
   swapped**, with what did land: run the swap again. A tool your role cannot edit
   (Scene Editor and components need `editor`) is reported **skipped**. The swap runs
   only on the project the page loaded: if you switched project in another tab, reload.
5. The old font stays in the catalog. Delete it from View once nothing needs it.
   Published games pick the swap up on their next publish.

Not swapped, by design:
- **Rig text** is pixels baked from the font. Rigs that use it are listed with their
  elements: re-bake them in the Rigger.
- **Shared library** components and flow functions belong to every project. To change
  a shared component's font for this project only, set it in its project defaults.
- A component instance **pinned to an older version** keeps that version's font until
  it is re-pinned.
- **Fonts used by default** are not references. The Symbols win-line amount and coin
  label draw `gold` when no font is set, and an instance with no font param uses its
  component's default. If the font you swap is one of these defaults, set the font
  explicitly (in Symbols, or the component's project defaults) to change those uses.
- In Symbols, a replacement that shares its face name with another font is stored by
  id, so the Symbols font picker (which lists names) shows it blank. It still renders.

### Saving (how it lands in R2)

Save is a three-step sequence shared by Upload font, Import and Generate: the browser mints
presigned PUT URLs (`/api/fonts/upload-urls`), PUTs each file straight to R2
(BMFont PNGs exceed the adapter-node body limit, so direct-to-R2 is required),
then calls `/api/fonts/save`, which is **authoritative** — for a bitmap font it
re-reads the uploaded descriptor from R2, re-derives the `name`/pages itself
(never trusting the client), verifies every page landed, and upserts the
`fonts.json` entry keyed by `id === folder`.

## Traps

- **An uploaded font ships inside the game.** Use only a font whose licence allows embedding it
  in an app or game (many desktop licences don't). Open-licence fonts (SIL OFL, Apache) are
  safe. A baked bitmap font ships only pictures of the letters.

- **Letters or symbols are missing from in-game text.** The game draws only the characters the
  font was baked with and silently drops the rest — so `5 FREE SPINS` in a font baked from the
  **Currency** preset shows as `5`. Currency has no letters, **Digits** has only `0-9`, and
  **Alphanumeric** has no punctuation. **ASCII printable** still has no `×`, `€` or accented
  letters, so a translated game (`é`, `ñ`, `ü`…) needs them added too. Re-bake with the exact
  characters every language's text needs via **Custom** — **Edit** reopens the font with its
  recipe — and save over it (confirm the overwrite).

## Known limitations / TODOs

- **id collisions are guarded, not silent.** A font's catalog `id` is its
  `folder`. Saving a new font whose id already exists requires an explicit
  **Overwrite** opt-in in the UI. Server-side the folder is claimed for you before
  any file is uploaded: a taken id is refused with a **409** unless `overwrite: true`
  is set, and if someone else is saving a font with that id at that moment the
  panel names them — pick another id or try again in a few minutes (a save that
  was abandoned frees the id after 15 minutes).
- **Saving alone does not ship a font to a game.** The Font Maker writes into the
  project's R2 catalog and the editor reads it directly, but a published game
  only registers fonts that travelled the full **export → `deploy/editor-fonts/`
  → bake → pull → register** chain (`fontExport.ts`, mirroring `editorArtExport.ts`).
  A shipped game must also have `EDITOR_DOC_SECRET` in its build env (the "token
  trap") or the export is skipped and stale/built-in fonts ship instead.
- **Generate baker scope:** kerning and multi-page atlases are supported; **rename**
  (moving a font's R2 objects under a new id) is deferred — change the id by
  deleting + re-saving for now.
- **Browser-verification partly done.** Upload font was verified end to end on 2026-12-04
  (upload → Scene Editor picker → runtime export → the game renders the face). The BMFont
  Import, Generate, delete and shared-library flows have not all been smoke-tested live.
