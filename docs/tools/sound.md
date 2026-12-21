# Invisible Sound

**Every sound the game makes, and every sound it owns.** Choose what plays at each
moment of the game, upload the music and SFX to choose from, listen to them, record
where each one came from, and approve the ones that are cleared to ship.

- **Where it runs:** Cloud (the launcher itself, Railway).
- **Access:** sign in at `app.invisiblewall.org`, then open `/sound` (granted to
  `music/SFX`, `developer`, `artist` and `pipelineTester` by default; `admin` always).
- **Scope:** per **active project** (use the project selector on the launcher home).
  Each project has its own library.

## The two halves

**The moments** — the sections at the top. Every beat the game sounds, with a picker
for what plays there and a ▶ to hear it.

**The library** — underneath. The files this project owns, their names, and what we
know about each one.

The only thing connecting them is the **name**, which is why the name matters more
than it looks.

## The moments

### Game moments

Every named beat the engine sounds: the reel stop, the cascade pop, a symbol landing,
a scatter landing, and so on. Each row says **what fires it** in plain words.

**Every one of these already has a sound.** They are the engine's own bindings, not
blanks — a game nobody has ever opened this tool for still makes all of them. Change
one only to depart from the default; a moment you leave alone keeps tracking the
engine's choice, so it improves when the engine's does. A changed moment shows a
**changed** tag and a **reset to default** link.

Some moments are a **ladder**: several sounds played in order so repeats escalate
rather than repeating. The cascade climbs `tumble_win_1…5` as a tumble chains; the
reels stop up the scale left to right. Each row says what decides the rung. Add or
remove rungs with **+ rung**, and pick **— none —** on a rung to drop it. Past the last
rung the ladder **holds** there — a sixth reel keeps playing rung five rather than
falling silent.

To play **nothing** at a moment, switch it to **silent**. That is deliberately a
different gesture from clearing the picker (which is not offered for a moment's only
cue), so that "I meant nothing here" stays distinguishable from "I emptied it by
accident" — a distinction the game itself cannot make, because a missing sound and a
silenced one both just… don't play.

### The two music beds

Two of those moments are not one-shots, and they are the ones to set first if your
game has its own music:

- **Base game music** — the track the game **comes back to**: after a win-level
  count-up, when free spins end, and when the bet mode goes back to normal.
- **Free-spin music** — the bed that plays through the free-spin feature, and what a
  SUPERSPIN bet mode switches to.

Until you point these at your own track they stay on the engine's `bgm_main` /
`bgm_freespin`. That is what made a big win end in the engine's music — or in silence,
if your build no longer carries it — however carefully you had authored the start of
the game. Set **Base game music** and every one of those returns follows it.

> **These two decide what the game comes BACK to, not what starts it.** If your game
> is driven by a flow, the opening music is the `soundMusic` cue wired to Game Signals'
> **tapToStart** pin — point that node at the same track, or the game opens on the
> engine's music and only switches to yours after the first win.

> **Tick `loop` on a bed's library row.** A music bed that does not loop plays once and
> the game goes quiet underneath itself. The engine's own beds are looping; an uploaded
> one is not until you say so. See _The row_ below.

### Per-symbol cues

A noise **one** symbol makes at a moment, instead of the game-wide cue above. Optional
and normally empty — add a row only for a symbol that should sound like itself.

Only the states the engine actually asks about are offered. A dropdown for a state nothing
plays would let you bind a cue that can never be heard, and never be told.

- **Land** — always.
- **Clear reel** — when the project **cascades _or_ clears its board** on a swap. Two
  different things play that state, and gating it on the cascade alone used to hide it from
  exactly the projects authoring the second: a swap-in-place board with _"clear the board"_
  ticked runs it every single round.
- **Intro** — when the swap style is **Emerge**, the only thing that fires it. Heard
  _alongside_ the ordinary landing cue rather than instead of it: an emerge has no game-wide
  slot of its own, so there is nothing for it to replace.

The wild's explosion sound is not a state cue: it fires from an event named `wildExplode` on
the wild's **Win** animation, so a custom wild rig must carry that event
([Symbols traps](./symbols-state-machine.md#traps)).

### Overlay tokens

Shown only on a project with a **pots overlay** (`/config` → Add-ons). One row per token, in pot
order — the same list as the **Coins** group in [Invisible Symbols](./symbols-state-machine.md).
Tokens never sit on a reel strip, so they are not offered under **Per-symbol cues**.

- **Land** — the token lands on its cell. Unset, it plays the game-wide landing cue.
- **Take off** — the token leaves its cell for its pot (its **Fly to meter** state).
- **Reach the pot** — the token arrives at its pot.

Take off and Reach the pot have no game-wide cue, so an unset one is silent. Each token in a
volley plays its own, on its own stagger.

### Hold and Win coins

Shown only when the config has Hold and Win symbols. One row per symbol with a Hold and Win role
(the coins, jackpots, collectors and other specials; not the blank or a pot's token).

- **Starts collecting** — a collector begins to gather the coins, once per collect. On a
  collector's row only.
- **Collected by a collector** — the coin's head reaches the collector. Each coin plays its own.
- **Collected into the total** — the coin lands in the Total Win bar when the respins end. Each
  coin plays its own, so a board of eight coins plays it eight times.

The two collect moments are listed only when the config has a collector symbol. They play in the
base game (a collector lands beside coins) and on every respin of the feature that collects.
Unset, each is silent.

**Separate collect sounds for base game and bonus** (off by default) splits each of the two collect
moments into a **(base game)** and a **(bonus)** column. A bonus cell left empty plays the base
game's sound. Turning the option off clears the bonus sounds.

### Reel anticipation

The tease while a big win is still reachable on the reels yet to stop: a **sting** when
it starts, a **loop** that holds under it. Whether the tease runs at all, and how hard
it ramps per tier, is in [Invisible Symbols](./symbols-state-machine.md); what it
sounds like is here.

### Win tiers

What a celebration sounds like at each tier — the one-shot **sting** that opens it,
the **music** that runs under the count-up and the **loop** that plays with it. Left on
its default, a big tier loops the engine's coin sound and a smaller tier loops nothing;
pick another sound to replace it, or **off** to remove it. Which tiers exist, and at what
multiple, is [Invisible Game Config](./game-config.md). A project that has not set its own
tiers there lists its game type's default big tiers here.

### Flow cues — read-only

A cue placed on the [flow graph](./flow.md) has wires, a condition and a position in a
sequence, so it stays where it can see them. They are listed here, with a link out, so
this page can still show _every_ sound the game makes.

Every part of the flow counts: the main graph, each game mode's graph, the inside of a
group, and a shared function the flow calls. Each row names the cue node, then, in
brackets, where it sits, for example `soundMusic · fireCue-1 (holdAndWin mode)`. A cue whose
sound comes in on a wire is not listed, because its sound is only known while the game runs.

> **Moved here.** These choices used to live in Invisible Game Config, Invisible
> Symbols and the Scene Editor. If this project was set up before the move, the page
> opens showing what it already plays — read out of those tools — and says so. Your
> first **Save** moves them here for good and those tools stop deciding.

## Adding a sound

Drop files onto the box at the top, or click **choose files**. You can add several at
once. Accepted: `mp3`, `ogg`, `m4a`, `wav`, `webm`, up to 25 MB each. There is no
separate upload button — picking or dropping a file **is** the upload, and it starts
straight away. Anything that fails is listed in the box with its reason, one line per
file.

**It takes a few seconds per file, and the box tells you where it is up to** — it names
the file in flight and counts the ones behind it, then confirms what was added. A few
megabytes is a real wait: the browser measures the sound's length before a single byte
is sent. **Stay on the page until it says "Added …".** Leaving mid-upload loses that
file entirely — there is nothing to resume, and nothing is stored. The page now asks
before letting you go, but the fastest way past that prompt is to wait the five seconds.

Each file gets a starting **name** taken from its filename, cleaned up to letters,
numbers, `_` and `-` (so `Tumble Pop 01.mp3` becomes `tumble_pop_01`). If that name is
already taken, a number is added rather than reusing it — see _Names_ below for why
that matters.

> **A file is stored the moment it uploads, but it only joins the library when you
> press Save.** If you close the tab without saving, the audio stays in storage with
> nothing pointing at it. Re-upload it; nothing is broken, it just isn't listed.
>
> Until you press Save, **nothing else can see the sound** — not Invisible Flow's cue
> nodes, not the moments above, not the game. Every sound picker in the launcher reads
> the saved library, so an unsaved upload is invisible everywhere except this page.

### Checking a sound really is there

Three answers, in increasing order of certainty:

1. **This page's list.** If a sound has a row here after a reload, it is saved.
2. **Any sound picker.** Open the moments above, a cue node in
   [Invisible Flow](./flow.md) (`/flow-v2`), or an `sfx:` / `music:` cue's **name**
   dropdown on a Scene Editor timeline — your project's sounds are listed **first**
   (marked ★ on the timeline, with **▶** to hear them at the cue's settings), above the
   engine's built-in names. If it is not in that dropdown, it is
   not in the library. (Draft sounds are offered too; approval never stops picking or
   publishing.)
3. **The files themselves**, if your role has the [FTP Browser](./ftp-browser.md)
   (`/files` — admins, developers, pipeline testers and audio; **not** artists). It
   shows what is actually in storage: look under `<client>/<project>/sounds/`.
   `sounds.json` is the library, `files/` holds the audio. A file in `files/` with no
   row on this page is an orphan from an upload that was never saved — harmless, and
   safe to delete there.

## Names

The name is what everything else in the pipeline uses to ask for this sound. It may
contain **letters, numbers, `_` and `-`** — nothing else, no spaces, up to 64
characters.

Two rules the tool will warn you about, because both silently lose work otherwise:

- **An unusable name is dropped on save.** If a name has a space or a dot in it, that
  row does not survive. The page tells you before you save, and outlines the row in
  red.
- **Two sounds cannot share a name.** If they do, only the last one survives a save —
  the other disappears from the library (its file stays in storage, unreferenced). The
  page names the clash so you can rename one first.

**Renaming a sound does not update the moments that play it.** If the reel stop plays
`reel_stop_1` and you rename that sound, the moment still asks for `reel_stop_1` — its
picker turns red and says the sound no longer exists. Repoint it, or rename back.

## The row

| Control              | What it does                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **▶**               | Play/stop. Plays at the volume **and loop** set on this row, so you hear what the game will. A looping sound keeps going until you press ■. |
| **name**             | The name bindings use (above).                                                                                     |
| **SFX / Music**      | Which player this is meant for — grouping and a sanity check; the game still decides.                              |
| **section**          | A free-text group ("Reels", "Wins", "UI"). Purely for browsing this page.                                          |
| duration             | Measured from the file. Read-only.                                                                                 |
| **vol**              | Base volume, `0`–`1`. Blank means full. This scales with the player's own volume setting — it doesn't override it. Anything outside `0`–`1` is discarded, so `50` (meaning percent) stores nothing; there is no way to make a sound *louder* than its file. |
| **loop**             | Whether the sound repeats while it plays. **Required for a music bed** — without it the track plays once and the game falls silent underneath itself. Wrong for one-shots. It is the small checkbox just right of **vol**. |
| use                  | Whether the game uses this sound: **played by N** (hover to see what plays it), **replaces a built-in**, **ships** (nothing on this page binds it, but something else names it, such as a screen timeline, a cinematic or a component, so a build carries it), or **unused** (nothing names it, so a build leaves it out). |
| **Draft / Approved** | See below.                                                                                                         |
| **×**                | Remove from the library. The file itself stays in storage.                                                         |

> **One sound, one level — with two exceptions.** `vol` is the track's mix everywhere it
> is ever played, which is where a mix belongs. If you need the *same* bed quieter under
> one particular screen, a `soundMusic` / `soundOnce` cue node in
> [Invisible Flow](./flow.md) has an optional **volume** input for that one firing, and
> an `sfx:` / `music:` cue on a timeline has a **volume** option (see the
> [Scene Editor guide](./invisible-editor.md#report-events-visibility-and-text)). Both
> multiply with the row's level rather than replacing it.

**Where it came from** (the fold-out) records provenance: whether it's AI-generated,
commissioned, or from a library; the model or the musician; the licence and where its
terms live; and free-text notes.

This is not paperwork for its own sake. A sound with an unclear or non-commercial
licence sitting in a shipped game is a real problem, and nothing else in the pipeline
records where audio came from.

## Draft and Approved

Every sound starts as a **Draft**. Approving it is a human saying "this is the take,
and we're clear to use it".

**A draft still plays.** In the game, in a test build, here — everywhere. Approval does
not mute anything.

It does not stop **publishing** either. Every publish names the drafts it ships, after
the fact: a **⚠ Shipped N sounds still marked draft** note under the game's card in the
[Game Maker](./game-maker.md), **shipped with N draft sounds** on a bulk republish's row,
and a warning in a desktop build's log and **📊 Build breakdown**. Approve them here when
they are final. (Until 2026-11-13 Publish stopped on them and asked; the owner chose to
ship drafts.)

Only sounds the build actually **ships** are named. Those are the sounds something
names: a moment, symbol or tier on this page (even a moment you switched off, because its
choice is kept), a flow cue, a screen timeline, a cinematic cue or one of its random
alternates, or a component. A sound named after a built-in ships too, even though nothing
"binds" it, because the engine plays it. A draft nothing names is never named: a build
leaves it out, and that's what a library is for.

The warning at the bottom of the page, **"N sounds the game ships are not approved"**, is
the same list Publish names. Reading the whole game takes a few seconds, so until it has
the page says **"Still reading the rest of the game…"** and lists only what this page binds.

If Invisible Sound **can't tell** which sounds the game plays (a flow cue builds its
sound's name while the game runs, or part of the game could not be read), a build ships
every sound, so Publish names every draft, and the page says so.

A successful publish also tells you what it just shipped, licence-wise: a warning when a
shipped sound has a non-commercial licence, or a note listing any shipped sounds with no
licence recorded at all.

This is deliberately the opposite way round from
[Invisible Localization](./localization.md), where unreviewed text simply doesn't ship.
An unreviewed _string_ falls back to English — visible, obviously provisional. An
unapproved _sound_ would fall back to **silence**, and silence is invisible: nobody
notices it in testing. So drafts ship, and every publish names them, instead of quietly
removing audio.

Un-approving a sound clears the review — an approval you can't take back would be
worthless.

## Saving

Press **Save**. If someone else saved the library while you had it open you'll see a
conflict banner: your edits stay on the page, and you choose between taking their
version (reloading) or overwriting with yours. Nothing you typed is thrown away without
you asking.

While another person has the library open for editing you'll see a read-only banner
naming them, with **Take over** always available.

## How a sound reaches the game

Nothing extra to do — this happens on publish:

1. Your files are copied out of the library into the project's deploy tree.
2. A build (or the live runtime) picks them up along with the art and fonts.
3. The game loads each one, and any sound named the same as a built-in engine sound
   **replaces** it.

A sound you remove or rename leaves the game the same way: the next publish (or desktop
build) no longer carries the old file.

Only the sounds the game can **play** are copied: one a moment here, a flow cue, a timeline
cue or a component names, or one named after a built-in. A sound nothing plays stays in the
library, where you can still audition and bind it, but players no longer download it. It
ships the moment something plays it. When that can't be told (a flow cue whose sound comes
from a wire rather than the dropdown, say), every sound ships.

That last point is how you re-skin the engine's default audio: upload a sound named
`sfx_reel_stop_1` and the game plays yours instead of the shipped one, with nothing to
bind.

## Storage

`<client>/<project>/sounds/sounds.json` is the library; the audio sits beside it in
`<client>/<project>/sounds/files/`. Both are visible in the
[FTP Browser](./ftp-browser.md) if you ever need to look.
