# Invisible Concept Board

One shared board per project for the **pictures, concepts and designs** the game is built from.
Drop them in, group them, write notes next to them, mark what is agreed, and send any picture to
the Atlas Maker as a reference. Everyone on the project sees the same board.

![The board with three sections, pictures, notes and a picked picture](img/concept-board.png)

## What it is

The board is in the middle and has no edges. The left side lists its **Sections**, a **Show**
filter and **Add**. The right side shows whatever you picked. Hover a card's title or its ⓘ to
read what it is for. Drag the edge of either side to resize it, or use the arrow tab to hide it.

It saves by itself a moment after every change; the pill at the top right says **Saved**.

## Adding things

- **Upload pictures** (top left of the board, and under Add) opens a file picker. You can pick
  several.
- **Drop** picture files anywhere on the board. They land where you drop them.
- **Paste** a picture you copied. Pasting text makes a note.
- **Note** (or `N`), then click the board: a sticky note, ready to type in.
- **Section** (or `S`), then drag a box: a named area such as _Symbols_ or _Backgrounds_. Type its
  title and press Enter.

Pictures can be PNG, JPG, WebP or GIF, up to 25 MB each.

## Moving around and arranging

- **Drag** anything to move it. Dragging a section moves the pictures and notes sitting on it.
- Drag the **orange corner** of a picked item to resize it. A picture keeps its shape.
- Drag the **empty board** to pick several things, or Shift-click to add one. `Ctrl+A` picks
  everything.
- **Scroll** to zoom. Hold **Space** and drag (or use the middle or right mouse button, or the
  **Pan** tool, `H`) to move around. **Fit** (or `F`) shows the whole board.
- **Double-click** a note, or a section's title, to type in it.
- **Delete** removes what is picked. **Undo** and **Redo** are `Ctrl+Z` and `Ctrl+Shift+Z`.
- **Bring to front** puts the picked pictures and notes on top of the others.
- Click a section in the **Sections** list to go to it.

## A picked picture

- **Name** and **Caption**. The caption shows under the picture.
- **Approved** marks the picture as the agreed look; it gets a green badge.
- **Open full size** and **Download original** give you the file as it was uploaded. The board
  itself draws a lighter preview.

**Show** fades every picture that is not _Approved_, or not _Sent to the Atlas Maker_, so the ones
that are stand out.

## Using a picture in the pipeline

Pick a picture and press **Send to Atlas Maker as a reference**. It gets a blue _In Atlas Maker_
badge. In the Atlas Maker, on a region's style or shape reference, press **Pick from R2** and open
`input/refs/board`: the picture is listed under its name.

**Take back from the Atlas Maker** removes it from that list. If a region already uses it, give
that region another reference first.

## A section as the guide for a repaint

Pick a section and set **Repaint uses it as**. The section gets a badge, and Director's Repaint tab
lists it for this game under **Concept board**.

- **Overall look**: the game's main style.
- **UI and buttons**: what its buttons, panels and frames follow.
- **Card look**: what a pack game's wrappers and card back follow
  ([Cards and packs](director.md#cards-and-packs)). In a game with no packs the pictures only come
  in as style pictures you can pick by hand.
- **Not used** takes the mark off.

Where some pictures of the section are **Approved**, only those are used. Otherwise all of them
are, six at most. The one nearest the section's top-left corner leads: it becomes the style. Nothing
reaches a repaint until somebody presses **Bring in** there and confirms that the pictures are ours
or the client's ([Repaint a game](director.md#repaint-a-game)).

Removing a picture from the board does not take it back from the Atlas Maker.

## Working on it together

Several people can work on the board at once. Changes to different pictures and notes are all
kept. If two people change the same item at the same moment, the later save wins for that item
only. Other people's changes appear within about 15 seconds; when they do, your Undo history
starts fresh.

## Who has it

Every role: admin, developer, artist, animator, pipeline tester, localization reviewer and audio.
Everyone who has it can edit.
