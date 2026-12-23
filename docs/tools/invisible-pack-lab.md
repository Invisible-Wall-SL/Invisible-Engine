# Invisible Pack Lab

Author a **pack-opening game**: the packs on the shelf, the rarity ladder, the page's colours and
words, and above all **the opening**, beat by beat on a timeline. The pack on show is drawn by the
game's own code, so what you see is what the player gets.

- **Where it runs:** Cloud (the launcher itself, Railway), full-page at `/packs`.
- **Access:** sign in at `app.invisiblewall.org`, then open `/packs` (granted to `developer`,
  `artist` and `pipelineTester` by default, the same roles as Invisible Game Config; `admin`
  always). It needs the Game Config grant as well.
- **Scope:** per **active project**, and **pack projects only**. Create one in
  [Invisible Game Maker](game-maker.md) with the game type **Pack**. Any other project does not list
  the tool, and a direct link shows "Invisible Pack Lab is not used by slot games" (or the project's
  own family) with a link back to the launcher.

## Where the work is stored

Everything here lives **inside the game config** (its `pack` block). **Save** writes the whole config
through the same save as [Invisible Game Config](game-config.md), with the same conflict check and
the same **History**. The two tools share **one edit lease**: while someone has either open on the
project, the other is read-only. An error elsewhere in the config keeps **Save** disabled, and a note
says so.

A value you never touch is not stored: it follows its default, or the preset you chose.

## The live pack (left)

**Opening** plays one opening by itself, as if nobody tapped:

- **Play / Pause**, **Play from the start**, and the time.
- **Pack** is the tier being opened. **Cards** is how many cards are in it, and the row of dropdowns
  under it sets the rarity of each. **Won packs** (0 to 3) come out at the end. **Typical pack** goes
  back to the tier's own number of cards. These are for looking only and are never saved.
- **The timeline** has a line for the pack, one per card, and one for all the cards together. Click
  or drag the ruler to look at any moment; click a beat to edit it on the right.

**Play the game** is the real page with its demo backend: buy, slice, tap and flip as a player does.
It restarts when you change something. **Phone shape** shows either view in a tall frame.

The cards are placeholders. The game server owns the real cards, their odds and how many a pack holds.

## The settings (right)

### Opening

- **Preset**
  - _Slice and rise_: the player slices the pack and the card rises out of it.
  - _Reveal each, then all_: each card flies out of the pack, flips, and flies away; then all of them
    come back together.

  Choosing a preset again drops the changes made to the opening, and asks first.

- **Card order**: **As dealt**, or **Best card last**.
- **The beats.** Pick one with its button or on the timeline. A changed value's name turns green. The
  arrow button puts the beat back to the preset.

| Beat                | What you set                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Open the pack**   | slice, tap or by itself; how long the wrapper takes to tear; shake, flash, sparks                            |
| **Rarity build-up** | on or off; seconds per rarity step; shake and flash                                                          |
| **Card flies in**   | **Rise** out of the pack, or **Fly in** from the pack, the stack or off any edge; seconds, easing, arc, spin |
| **Flip**            | on a tap, by itself after a delay, or the card arrives face up; seconds                                      |
| **Hold**            | on a tap, or by itself after some seconds                                                                    |
| **Card flies out**  | to the stack, the pack or off any edge; seconds, easing, arc, spin                                           |
| **All together**    | grid, row or fan; where the cards come from; seconds, the stagger between cards, easing, arc, spin           |

**Every card** can be changed to **Only Legendary** (or any rarity), so a beat plays differently for
that rarity: a longer build-up, a slower flip. It is offered for the beats that belong to one card,
not for Open the pack or All together.

A pack of one card has no flight out and no "All together".

### Shelf and rarities

The same tables as Game Config's **Pack game** section.

- **Shelf**: each tier's name, price, colour, tagline and **Cards** (demo play only).
- **Rarity ladder**, lowest first, 1 to 8 rarities: each one's id, label, colour, foil and glow. **Add
  a rarity** adds one at the top; the arrows move it and **×** removes it. The **id** is what the game
  server calls the rarity, so the two must match: a card whose rarity is not on the ladder is shown as
  the lowest one. Renaming an id keeps what the opening plays differently for it.

The opening follows the ladder: the build-up has one step per rarity, and the longer, stronger build-up
of "Reveal each, then all" belongs to the top two, whatever they are called.

### Page colours and Words

The colours of the page around the packs, its title and the line under it, and the words on its
buttons and hints. The currency and the locale are in Game Config.

## Not here yet

- **Art**: the wrapper pictures, the card back and the mystery pack's picture are in Game Config's
  **Raw JSON**.
- **Sound**: the opening's sounds are built in.
- **Publish**: a pack project can be made, edited and played here, but Game Maker refuses to publish it
  until the pack game has its own runtime. The page at `games.invisiblewall.org/packrip/` is a
  separate build and does not follow a project's config.
