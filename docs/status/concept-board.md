# Invisible Concept Board — status

> Design: [docs/design/invisible-concept-board.md](../design/invisible-concept-board.md) · Guide: [docs/tools/concept-board.md](../tools/concept-board.md) · Agent: `launcher-studio` (the page), `atlas-python-tools` (the picker refresh)

**One-line state (2026-12-29):** B1 is built: a per-project board of pictures, notes and sections
that every role can edit, with a button that sends a picture to the Atlas Maker's references. A
section can be marked as the guide for a repaint (the first half of B3).

## Current state

- **The tool** (`board`, Create stage, every game family, every role).
  `apps/launcher-api/src/routes/(app)/board/`, `/api/board` (+ `images`, `image/[file]`,
  `reference`), `src/lib/server/boardStorage.ts`, the doc rules in `src/lib/board/boardDoc.ts`.
- **Storage:** `<client>/<project>/board/board.json` (backups under `board/backups/`), originals in
  `board/images/`, previews in `board/thumbs/`. Not exported, baked or pulled.
- **Saving:** autosave by compare-and-swap; a lost race merges item by item and saves again; an
  idle page polls every 15 s.
- **Atlas Maker link:** Send copies the original to `input/refs/board/`; the atlas-tool's R2 picker
  pulls that folder before listing it for `style_ref` and `shape_ref`.
- **Repaint link:** a section's `look` (`main`, `ui`, `card`) marks its pictures as a repaint's
  guide. `boardLooks` (`boardDoc.ts`) is the one reading of it: approved pictures only where there
  are any, six a section, the one nearest the top-left corner first. Director's Repaint tab reads the
  GAME's board and copies the pictures onto the repaint copy (`director/repaintBoard.ts`).
- **Gates:** `pnpm --filter launcher-api check:concept-board` (the doc rules, the merge, file
  names, the view arithmetic); `services/atlas-tool/test_board_refs.py` (the folder name both
  sides use, the picker refresh). `check:doc-backups` covers the `board` stem.
- **Checked in a browser** (headless Chromium, the real page over an in-memory stand-in for the API
  and R2, 2026-12-28): upload of three pictures with their previews, drawing and naming a section,
  a note, Approved, Send to Atlas Maker, a section carrying its items, Undo, a lost race merged
  with another person's note and move, Delete, pasting text, zoom, and the poll adopting someone
  else's edit. No console errors.

## Open items / next

1. **Not opened on the deployed launcher.** Nothing here has touched real R2: the presigned
   uploads (the bucket's CORS already allows the Poser's PUTs), the picture endpoint's caching and
   the copy into `input/refs/board/`. First thing to do: open `/board`, upload a picture, reload,
   send it, and pick it in the Atlas Maker.
2. **The Atlas Maker picker has not listed a board picture for real.** The refresh is tested with
   R2 replaced; a render using one has not run.
3. Picture files stay in the project after their picture leaves the board. Nothing sweeps them
   (design B6).
4. No History button in the page, though every save keeps a backup.
5. Nobody can see who else is on the board, and there are no comments (design B2, B6).
6. Pictures only. No PDFs, links or videos.
7. **Card look drives a pack game's wrappers and card back** (2026-12-29, ADR-0016 "As built (cards
   and packs)"). No card or pack has been painted from a board picture on the deployed launcher yet.
8. A section's pictures reach a repaint when somebody presses Bring in, not by themselves: the
   ownership tick is a person's.
9. Touch is untested, and pinch-zoom and two-finger pan are not handled.

## Recent changes

- 2026-12-29 — **A section can guide a repaint.** "Repaint uses it as" on a picked section, a badge
  on the section and in the Sections list, `boardLooks`, and section 5 of `check:concept-board`.
  Checked in headless Chromium over a stand-in API: marking a section saves `look`, Not used removes
  the key (a key left as `undefined` would read as a change in the merge), Undo brings it back. Not
  tried on the deployed launcher or on a real board.

- 2026-12-28 — **B1 built.** The page, the doc, the routes, the Atlas Maker link, both gates, the
  guide. The merge compares items with their keys sorted: the page and the server spell an item's
  keys in different orders, and a plain `JSON.stringify` compare read every stored item as
  "changed by me", which dropped the other person's edits (caught by the browser test).
