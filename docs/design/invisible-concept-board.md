# Invisible Concept Board — design

> Status: [docs/status/concept-board.md](../status/concept-board.md) · Guide: [docs/tools/concept-board.md](../tools/concept-board.md)

Owner's ask, 2026-12-28: a board like Miro inside the pipeline, where the images, concepts and
designs a game will be built from are kept, so the pipeline's tools can use them and designers and
animators can look at them at any time.

## 1. What it is

One board per project: an endless canvas holding **pictures**, **notes** and **sections** (named
areas). Every role that works on a project has the tool, and everyone who has it can edit. It is
reference material: a game ships the art made from these pictures, never the pictures, so the board
is outside export, deploy, bake and pull (CLAUDE.md rule 8 does not apply to it).

It is not a file store. The FTP Browser stays the way to move raw files; the board is where the
team agrees what the game looks like.

## 2. The document

`<client>/<project>/board/board.json`, one whole document, rules in
`apps/launcher-api/src/lib/board/boardDoc.ts` (dependency-free; the page, the storage module and
the gate all run it):

- `items[]`, each with `id`, `x`, `y`, `w`, `h`, `z` in world units and one of three types:
  `image` (`file`, `name`, `pw`, `ph`, optional `caption`, `approved`, `ref`, `addedBy`,
  `addedAt`), `note` (`text`, `color`), `section` (`title`, `color`).
- A section owns nothing. It **holds** the items whose centre is inside it, worked out when it is
  dragged or listed, so no parent link can go stale.
- At most 1500 items. Numbers are clamped, text is cut, an unknown type or a duplicate id refuses
  the save.

Pictures are files beside it: the original at `board/images/<id>.<ext>` (PNG, JPG, WebP or GIF, at
most 25 MB) and a WebP preview at `board/thumbs/<id>.webp`, at most 1024 pixels on its longer side,
made in the browser. The canvas draws previews; the original is for Open full size, Download and
the Atlas Maker. A picture's id is made once and its bytes never change, so the picture endpoint
answers `private, immutable`.

Removing a picture from the board leaves its files in the project, so Undo and a version restore
both still find them. Nothing sweeps them yet (§6).

## 3. Many people on one board

Two layers, no lease, because a board has no single author:

1. **Compare-and-swap.** Every save carries the ETag the page holds (`writeBaseEtagJson`), and the
   doc it replaces is kept as a backup (`putDocWithBackup`, stem `board`).
2. **Merge on a lost race.** A 409 makes the page read the stored board and merge by item
   (`mergeBoards(base, mine, theirs)`): an item I changed, added or removed keeps my version, every
   other item follows theirs. Two people working on different pictures both keep their work; on
   the same picture the later save wins that one picture. The page then saves the merge.

An idle page asks every 15 seconds whether the board changed (`GET /api/board?etag=`) and adopts
it. Adopting other people's edits clears Undo, so Undo can never step back over their work and
save that.

This is not live cursors. Someone else's move shows up within 15 seconds, or at once on your own
next save.

## 4. Use in the pipeline

**Send to Atlas Maker as a reference** copies the original to
`<client>/<project>/input/refs/board/<name>-<id6>.<ext>`, inside the Atlas Maker's `input/`
mirror, the way Invisible Poser's pose pictures land in `refs/poses`. A region's `style_ref` or
`shape_ref` then takes it through **Pick from R2**. The atlas-tool pulls that folder before the
picker lists it (its `input/` mirror is read once per process); a render already fetches a
reference missing from staging by its key. **Take back** deletes the copy.

A copy and not a pointer, on purpose: the Atlas Maker's `input/` is mirrored and listed whole, so a
board of hundreds of working pictures must not all land there, and a region keeps rendering when a
picture leaves the board.

## 5. Routes

| Route                             | What                                                               |
| --------------------------------- | ------------------------------------------------------------------ |
| `/board`                          | The page. Gated on the `board` tool, scoped by `resolveToolScope`. |
| `GET /api/board`                  | The doc and its ETag; `?etag=` answers `{ unchanged }`.            |
| `PUT /api/board`                  | `{ doc, baseEtag \| force }`. 409 on a lost race.                  |
| `POST /api/board/images`          | Presigned PUTs for new originals and previews.                     |
| `GET /api/board/image/<id>.<ext>` | The preview; `?full=1` the original; `?download=1`.                |
| `POST /api/board/reference`       | Send a picture to the Atlas Maker, or take it back.                |

Every key is built on the server from the session's project and a validated id and extension.

## 6. Build plan

- **B1 — the board (built 2026-12-28).** Everything above.
- **B2 — comments.** A comment pinned to a point or a picture, with who and when, a count on the
  picture and a "with open comments" filter. Needs its own document so a comment never loses a
  merge to a move.
- **B3 — Director.** A section marked with a look (`BoardSection.look`: overall, UI and buttons,
  cards) gives its pictures to the game's repaint, which copies them in as style pictures after
  the ownership check (Director ground rule 6) and follows the leading one (built 2026-12-29,
  ADR-0016 "As built (concept board)"). Still to do: a board picture as a mockup.
- **B4 — Scene Editor.** A board picture as a tracing guide over the stage, never shipped.
- **B5 — more to put on it.** From this project's atlases and Atlas Maker variants without a
  download; PDFs and links if the owner wants them.
- **B6 — upkeep.** Who else is on the board now; a sweep of picture files no board version names;
  History and restore in the page (the backups already exist).
