# Invisible Flow

An online node editor for a game's **presentation flow**, built as a Blueprint-style
graph. You wire **event → logic → presentation** the way Unreal wires Blueprints: nodes
carry **exec pins** (control flow — "do this, then that") and typed **data pins** (values),
and the game runs the graph you author at runtime. The document you build (a **FlowDoc**)
auto-saves to the project's cloud storage and drives the real game.

## What it is

A single wiring graph over one game. The game dispatches **events** into the flow — book
events from the RGS (`reveal`, `winInfo`, `freeSpinTrigger`, …), lifecycle signals
(`load`, `tapToStart`, `idle`), and player **intents** (`spin`, `stop`, `buyBonus`). Each
event node is an **entry point**: you run an exec chain off it that fires the game's real
**actions** (state effects and mechanic commands), broadcasts **cues** (presentation
signals that components — and rigs placed on a screen — listen for), waits with
**delays**, forks on **branches**, loops with **forEach**, and **shows / hides containers**
(screens, stacked by an author-assigned z-order).

- **Nodes store a reference, pins are derived.** An event / action / cue / function node
  stores only a _name_; its pins are **derived** from the template's vocabulary (the
  contract of what the game can react to and fire). You never hand-declare a pin, so a
  node can't render pins that disagree with the effect it calls. Rename or retype the
  underlying event and the node's pins follow.
- **Exec pins vs data pins.** **Exec** pins are the white/square control handles that
  sequence what happens; **data** pins are the colored round handles that carry typed
  values (`int`, `float`, `bool`, `string`, `ms`, template `enum`s like `SymbolName`,
  `struct`s like `Win`, and `list<T>`). A wire's color reads the same as the dot it leaves,
  so a value's type is legible from the wire alone. Wires are **type-checked at connect
  time** — an incompatible wire simply won't drop.
- **It validates against a template vocabulary.** The flow is written against the game
  template's declared **events / actions / cues / collections** — `book-of`, `ways`,
  `cluster`, `scatter`, `holdAndWin`, `match3` and `arcade` are registered. The palette offers exactly those names, and a live
  **Validation** panel flags anything unresolved or mis-wired.
- **Deterministic preview.** Pick one of your event nodes and run its handler headlessly
  against a fixed sample; the panel lists the resulting ordered timeline (each effect /
  cue / delay / show / hide with its virtual millisecond stamp). It proves the **order and
  timing** of your graph — it is not a live visual of the game animating.

- **Where it runs:** the launcher itself, at `/flow-v2` — a real full-page tool inside the
  authed `(app)` area, **never an iframe**. The route gates on auth + the `flow` tool
  entitlement and resolves the active project, then renders the graph client-side (SSR is
  off because the canvas touches `window`).
- **Access:** the `admin`, `developer`, `artist` and `pipelineTester` roles get it by
  default (`ROLE_TOOLS` in `src/lib/roles.ts`); the `animator` role does not. Like any tool it is overridable
  per role/user in the admin panel. The save endpoint (`POST /api/flow-v2/save`) is
  `flow`-gated and scoped to your session's active project.

## How to use it

### Open it and pick a project

Sign in to the launcher (`app.invisiblewall.org`) and open **Invisible Flow** (the top-bar
switcher lists it as **Flow**). The FlowDoc is scoped to the project selected in the top
bar's project selector; switching projects loads that project's saved flow. If a project has
no saved flow yet, the editor opens on its game type's **starter flow** (loading → tap → base
game → win; the `book-of` one for a type without its own) so you start from something that
works. The save pill then reads **New — unsaved**, and your first edit saves it as the
project's own flow.

### Read the sub-bar

Across the top the sub-bar shows the **section tabs** — **Global** plus one tab per game mode
and a **＋ Mode** button (see [Game modes](#game-modes--one-graph-per-mode)). While you edit a
function body they give way to a breadcrumb, **&lt;tab&gt; ↳ &lt;function&gt;**. Next come an
**exec / data** legend and the buttons **＋ Comment**, **⤵ Collapse** and **▣ Group** (plus
**⤴ Expand group** when a group is selected; see [Comment boxes and inline
groups](#comment-boxes-and-inline-groups)). These three work on the Global tab only. On the
right are **↶ Undo**, **↷ Redo** and **History…** (see [Undo, redo and version
history](#undo-redo-and-version-history)), the **save pill**, a live **node / exec / data**
count, and a validation pill (**✓ valid** or **⚠ N issues**). An amber **⚠ Flow is for another
kind** joins them when the flow was built for another family of game than the project's kind (see
[Validation](#validation)).

The save pill reports the auto-save state — **Saving…**, **Unsaved changes**, **Saved**, or
**Save failed — retry** (click to retry). If someone else saved the flow while you were
editing it reads **⚠ Someone else saved this** and autosave pauses with your changes still on
screen: **Reload theirs** discards yours and loads their version, **Overwrite with mine**
replaces theirs. When another person (or another tab of yours) is editing the flow, a banner
reads "_name_ is editing this — read-only" instead; **Take over** moves editing to you.

### Add nodes (the palette)

When no node is selected, the left panel is the **Add node** palette. Its sections are
projected live from the template's vocabulary plus the flow's own containers and the shared
function library:

- **Events** — one entry per template event the game can dispatch (book events, lifecycle
  signals, intents). Adds an **event** entry-point node.
- **Sources** — a single **Game Signals** node: one exec-out per book and lifecycle moment
  the game emits. A flow has one, so the section disappears once you have added it. Wiring
  one of its pins hands that moment to the flow — read the trap below before you do.
- **Actions** — the game's real effects and mechanic commands (`revealBoard`, `winShow`,
  `stopReel`, `startSpin`, `setBetAmount`, `startAutoSpins`, …), each tagged with its
  category.
- **Cues** — presentation signals to broadcast (`boardShow`, `specialBookReveal`,
  `freeSpinIntroShow`, `soundMusic`, …). Adds a **fireCue** node. The list is the engine's
  own cues **plus every signal name authored on a rig or a flipbook in this project's
  screens**, including the ones inside a component placed on them and a placement's own
  signal override, **and every cue an Element FX entry plays or stops on** (on any node or on a
  screen; see "Element FX" below). A cue you invented in the Scene Editor or the Component Editor is waiting
  here to be dragged out (see below). The two sound cues — `soundMusic` and `soundOnce` — also take an optional
  **volume** (`0`–`1`) for that one firing; leave it unfed and the sound plays at the level
  set on its row in [Invisible Sound](./sound.md), which is where a track's mix belongs. It
  multiplies with that row's level, so it can only ever make a sound quieter.
- **Functions** — reusable sub-graphs from the shared library (see _Collapse to Function_).
  Each row also has **✎** (edit its body) and **✕** (delete it, blocked while it is in use).
- **Containers** — a **show** and a **hide** button per container the flow declares
  (`show basegame`, `hide loading`, …). Adds a **showContainer** / **hideContainer** node.
- **Components** — every **named** component instance placed on a screen, grouped under its
  screen (see [Components](#components-placed-instances-as-nodes)). The named entry adds a
  **component instance** node; **wait** adds a **wait for state** node for it. An unnamed
  placement is not listed — name it in the Scene Editor first.
- **Variables & time** — **Set variable**, **Change variable**, **On variable**, **On tick**,
  **Start timer**, **Stop timer**, **Pause timer**, **On timer** and **On input** (see
  [Variables, timers and keys](#variables-timers-and-keys)).
- **Presentation** — a **Text Message** node: one line of on-screen text you author right on
  the node (see below).
- **Modes** — **Mode trigger**, **On all modes finished**, **Enter mode** and **Exit mode**
  (see [Game modes](#game-modes--one-graph-per-mode)). Not offered inside a function body.
- **Control** — the flow-control kinds: **Delay**, **Branch**, **ForEach**, **Sequence**,
  **Parallel**, **Compute**.

#### Scene cues — animate a placed character

A character placed in the **Invisible Scene Editor** carries its own **Plays on signal** rows —
each pairing a signal name with what that node plays. It does **not** have to be a rig: a
rig cue names an animation, and a placed **Invisible Flipbook** clip takes the same rows,
naming another clip to swap to. Every name used on this project's screens, on either kind, is
collected into the **Cues** section here, so a name an author invented becomes a node you can
drag onto the canvas — and one validation accepts as a real reference. Nothing else connects
the two tools: the names match, or nothing fires.

The whole recipe, for a character that idles, plays a spin loop while the reels turn, then
returns to idle:

1. **In the Scene Editor**, select the character — its rig, or its placed flipbook clip — and
   give it a resting state: a rig's **default animation** set to the idle animation with
   **loop** ticked; a flipbook's **clip** set to the idle clip.
2. In the same panel's **Plays on signal** block, **+ add cue** twice: one row
   `characterSpin` naming the spin animation (or spin clip), one row `characterIdle` naming
   the idle one. Set both to loop — a tick box on a rig, the **loop** option on a flipbook.
   (A looping cue holds until another cue replaces it, and a fired cue is never cleared —
   which is why returning to idle is a second cue, not an "off".)
3. **Here in the Flow**, open the palette's **Cues** section: `characterSpin` and
   `characterIdle` are now in it. Drag both onto the canvas.
4. Splice `characterSpin` into the exec chain that already runs when the spin starts, and
   `characterIdle` into the chain that already runs at the end of the round — **in series**,
   between two nodes that are already wired to each other.

**Trap 1 — insert in series; never wire a fresh Game Signals pin.** The **Game Signals** node
exposes an exec-out for _every_ book and lifecycle moment, but wiring one **hands that moment
to the flow and switches the game's own coded handling of it off**. Connect a pin the flow does
not otherwise drive — `reveal`, say — and the board stops revealing, because the flow now owns
it and the flow does nothing else with it. So take a chain the flow already drives and splice
the cue node _into_ it: delete an existing exec wire, run it into the cue's exec-in, and run
the cue's exec-out on to the node that used to follow. You would have to anyway — **an exec-out
carries one wire**: drawing a second one from the same pin replaces the first, so wire the cue in
series rather than beside the existing step.

**Trap 2 — the character's screen has to be showing.** A cue fired while its screen is not
mounted is **lost**, not queued: there is no replay when the screen later appears. If the
character lives on a screen the flow shows, fire its cue _after_ the **show**, never before.

**Waiting for one.** Tick **Wait for this cue to finish** in the inspector and the chain holds
until the animation the cue starts is done, so the next node does not land on top of it — the
answer to "why does my second cue fire immediately?". A scene cue has no listener that can
report back (nothing is subscribed to an invented name but the artwork itself), so the wait is
**measured**: the longest clip any cued rig or flipbook plays for that signal, on a screen
this flow is currently showing.

Things that follow from _measured_, each deliberate:

- A **looping** cue waits **one cycle**. A loop has no end, but you ticked the box on that
  node, so one pass is the only finite answer — and it is the one the idle → spin → idle recipe
  above wants.
- If **nothing showing** names the cue, there is **no wait at all** — the same "the screen has
  to be showing" rule as Trap 2, so a cue that reached nobody cannot stall the round.
- The wait scales with **turbo** and a **slam** collapses it, exactly like a **Delay**. An
  authored wait never outlives a round the player chose to skip.
- A clip that has **not loaded yet** measures nothing, and so does not wait. Fire the cue after
  the screen is up and its assets are in.
- A node **hidden in the current orientation** (its _Visible for_ gate) is not measured — it
  would never draw, so its animation never plays.

**Two limits worth knowing before you rely on it.**

**"Shown" means shown by this flow.** The wait is measured over the screens _this_ flow
mounted with **Show**. If the character lives on a screen the game puts up by itself, and no
**Show** for it appears anywhere in this flow, nothing is measured and the wait is zero. The cue
still fires and the character still animates; only the _waiting_ is unavailable — pair it with a
**Delay** there.

**An engine cue is not affected by any of this.** A cue the engine already owns
(`specialBookReveal`, `winShow`, the sounds) waits for its real listeners, exactly as it always
has, even if one of your screens happens to name the same signal on a rig. The two never
stack.

The Scene-Editor half — the block's fields, and exactly what **loop** does on each kind — is in
[the Scene Editor guide](invisible-editor.md#plays-on-signal--a-rig-or-flipbook-that-changes-what-it-plays).

#### Text Message — in-game prompts

A **Text Message** node shows a single line of text during play. Unlike a container, it
carries its _own_ text — type it into the node's **Message text** in the inspector; that text is
both the default and the string that auto-appears in **Invisible Localization** (a read-only _Flow
messages_ section) for translation.

Choose **where** it appears with **Placement**:

- **Info bar** (default) — routes the text through the game's shared **message line**, the exact
  place win messages and other toasts already appear. It looks and sits like every other message.
  This is a single slot, so a state-gated info-bar message (e.g. a "press spin" prompt set to
  **Visible while: Idle**) acts as the bar's **resting text**: it shows only when the bar is
  otherwise empty and yields automatically to win presentation — so a standing prompt appears only
  when the game is completely idle, never on top of a win message. _(Requires the game's HUD to have
  a message/info-bar component — the same one win messages use.)_
- **Fixed position** — draws the text as its own overlay at the **Anchor X/Y** (0–1 fractions of
  the screen). Use it for a persistent, specifically-placed prompt that shouldn't share the single
  slot — e.g. a standing _"Click spin button to start"_ centered above the buttons. Pick a **Font**
  (the project's fonts — the same list the Scene Editor offers; **Game default** matches the rest of
  the game's text) plus optional **Text size** and **Color**.

Decide _when_ it shows in one of two ways (a message shows when **either** is true):

- **Visible while** — a state gate: **Idle** (reels not spinning), **Spinning**, **Free spins**, or
  **Always**. Use this for a persistent prompt — e.g. _"Click spin button to start"_ set to
  **Idle** appears whenever the game is waiting and disappears the moment a spin starts. No wiring
  needed.
  In a game with a **Hold and Win** bonus the list has its moments too (see below).
- **Show / Hide** exec inlets — drive it from the graph like anything else. Wire an exec into
  **Show** to reveal it and set **Auto-hide after (ms)** so it clears itself — e.g. a _"Good luck"_
  flash wired from the spin/`reveal` signal with auto-hide `1200`. Leave **Visible while** on
  **None** for a purely flow-driven message.

**Hold and Win moments.** In a game with a Hold and Win bonus, **Visible while** also offers these.
None needs a wire, and none replaces what the game already plays there:

| Moment                             | The message is up                      |
| ---------------------------------- | -------------------------------------- |
| **Hold and Win (the whole bonus)** | from the start of the bonus to its end |
| **Bonus starts (respins awarded)** | as the respins are awarded             |
| **Respins reset**                  | when the counter goes back up          |
| **Extra respins added**            | when a symbol adds respins             |
| **Last respin**                    | while one respin is left               |
| **Coins collected**                | when coins are collected               |
| **Boost or Multiply hit**          | when one of them hits                  |
| **Jackpot won**                    | when a jackpot is won                  |
| **Bonus total (at the end)**       | from the total until the round is over |

The passing ones (reset, added, collected, hit, jackpot) stay up for at least 1.5 seconds, less in
turbo. On the **Info bar** the most specific moment wins, so "Last respin" replaces a message for the
whole bonus while it is on. A message placed in a bonus's own tab shows in that bonus only; one in
the **Global** tab shows in every Hold and Win bonus.

**Live values.** Mix words and numbers in one message by writing a value's name in braces:
`Respins {respinsLeft} of {respinTotal}` shows as _Respins 2 of 3_ and follows the counter. Pick a
name from **Add a live value** to insert it at the cursor:

- **Hold and Win:** `{respinsLeft}`, `{respinTotal}` (what the counter resets to), `{respinsPlayed}`,
  `{featureWorth}` (the bonus win so far), `{respinsAdded}`, `{collected}`, `{enhancementHit}`,
  `{jackpot}`, `{jackpotAmount}`.
- **Free spins:** `{freeSpinsRemaining}`, `{freeSpinsTotal}`.
- **Any game:** `{win}`, `{bet}`, `{balance}`.

Money values already carry the currency. In **Invisible Localization**, keep the braces and move them
where the translation needs them. A name that is not a value shows as written, and **Validation**
warns about it.

A **Filter…** box narrows every section as you type. **Drag** a palette entry onto the
canvas to drop the node at the cursor, or **click** it to add near the centre of the graph.

### Wire the graph

Drag from a pin on one node to a pin on another. Two wire classes:

- **Exec wires** (white, arrow-headed) sequence control: an exec-out → an exec-in. An
  exec-in accepts at most one incoming exec edge, and an exec-out drives at most one: drawing
  a new wire from an exec-out that already has one **replaces** it (the game only ever runs one
  wire per exec-out). To run two things, chain them in series or use a **Sequence** node. A flow
  saved before this rule that still has two wires on one exec-out shows `exec-out-fanout` in
  Validation — delete the one you don't want.
- **Data wires** (thin, dashed, colored by type) carry a value: a data-out → a data-in. A
  data-in accepts at most one incoming data edge; a data-out can fan out to many.

Wiring is **strict** — a wire only drops if it is legal: exec must meet exec and data must
meet data, directions must be right, the data types must be assignable, and the target
in-pin must be free. An illegal wire is simply refused (nothing stray is created).

To **delete** an edge, click it (it highlights) and press **Delete** / **Backspace**; the
same keys delete selected nodes (and their incident edges).

### Edit a node (the inspector)

Click a node to open its **Inspector** in the left panel (the **✕** returns you to the
palette). It shows the node's derived pins and a kind-specific editor:

- **Reference** — for event / action / cue / functionCall / show/hideContainer nodes, a
  dropdown of the valid names from the vocabulary (or the library / declared containers).
- **Data-in Inputs** — for each unwired data-in, a source editor: **literal** (a typed
  value — number, text, checkbox, or an enum dropdown), or **accessor** (a read-only read
  of `$item` / `$index` / `$engine.<key>` / `$input`, or `$var` — one of the flow's
  [variables](#variables-timers-and-keys), picked from a list). A data-in that is **fed by a
  wire** shows a **wired** tag instead (the wire supplies it).
- **Symbol dropdowns** — every symbol picker (a symbol data-in, a branch-guard operand typed
  as a symbol) lists **this project's** symbols from
  [Invisible Game Config](game-config.md): the symbols **in play** there, then the pots
  overlay's coins in pot order — the same set [Invisible Symbols](symbols-state-machine.md)
  shows. A symbol `/config` marks **unused** is not offered. Save `/config`, then reload this
  page. A node that names a symbol no longer in play keeps it: the dropdown shows it in amber as
  `W — not in play` with a note, and Validation lists a `symbol-not-in-play` warning. Pick an
  in-play symbol, or put it back on the reels in Invisible Game Config; nothing changes until
  you do.
- **Fire Cue** — a **Wait for this cue to finish** tick. Off, the cue is broadcast and the
  chain runs straight on; on, the chain pauses until the cue finishes. Turn it on when a later
  node undoes what the cue starts (a hide that would erase a win line before its symbols finish
  animating). What "finishes" means depends on the cue: an **engine** cue waits for its
  listeners, while a **scene cue you named** waits for the animation it starts — see
  [Scene cues](#scene-cues--animate-a-placed-character).
  Every Fire Cue also has an optional **scope** data-in. Leave it unfed and every listener
  reacts, as before. Feed it a part of a repeated feature — a meter id (`red`), a jackpot
  tier (`grand`), a reel — and only the components **scoped by** that part react (the red
  pot's Pot Meter, your own component scoped by `meter`), plus the effects inside them. Prefix
  the kind (`meter:red`) to leave components scoped by another kind of part alone. It rides
  the cue as its `scope` field, so an Invisible FX layer with a **Scope** filter matches it
  too. Wire it from the event that started the chain, e.g. a `meterUpdate`'s `meter`.
- **ForEach** — a **Mode** toggle (**sequence** = one item at a time, **parallel** = all
  at once).
- **Sequence / Parallel** — a **Count** (how many ordered / concurrent exec-outs to
  expose).
- **Compute** — an **Op** (`add` / `sub` / `mul` / `div`, or `member` to read a struct
  field) plus its operands. Compute is the _only_ place arithmetic and member-reads live
  (accessors only read, they never compute).
- **Branch** — a **Guard** as an _all-of_ list of comparisons; add rows with **+ add**,
  each a left source, an operator (`eq` / `ne` / `lt` / `lte` / `gt` / `gte`), and a right
  source. With no comparisons the branch always takes **then**. Either side can be an
  **accessor** reading live game state, which is what makes a branch worth having — see
  below.

#### Reading live game state (`$engine`)

Set a guard operand — or any data-in — to **accessor** → **$engine** and the dropdown
lists what the game answers at runtime. The **values** come first:

| Value                                  | Type                               | What it reads                                                       |
| -------------------------------------- | ---------------------------------- | ------------------------------------------------------------------- |
| `balance`                              | number                             | The player's wallet.                                                |
| `bet`                                  | number                             | The current total stake (bet × cost multiplier).                    |
| `win`, `totalWin`                      | number                             | The win the book event carried. Two names, one read.                |
| `gameType`                             | `basegame` / `freegame` / `respin` | The game type of the mode on screen.                                |
| `activeMode`                           | text                               | The game mode on screen (`basegame`, `freeSpins`, `holdAndWin`, …). |
| `modeDepth`, `queuedModes`             | number                             | Modes on the stack (`0` at the base game), and modes waiting.       |
| `isFreeGame`                           | true/false                         | The free-spin feature is running.                                   |
| `freeSpinsRemaining`, `freeSpinsTotal` | number                             | Spins left, and spins awarded.                                      |
| `autoSpinsRemaining`                   | number                             | Autoplay rounds left; `0` when no run is live.                      |
| `isAutoSpinning`                       | true/false                         | An autoplay run is live.                                            |

A **Hold and Win** project has no free-spin values (the kind has no free spins) and these instead:

| Value                            | Type   | What it reads                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `respinsLeft`                    | number | Respins left on the counter.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `respinTotal`                    | number | What the counter resets to when a coin lands.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `featureWorth`                   | number | What the open feature is worth so far (banked jackpots + every held coin), as the server counts it, in the same units as `win`. It is the server's figure, restated after every respin (so it rises respin by respin, with no count-up), unlike the Total Win bar a screen binds (`featureTotal`), which only climbs in the end tally. It is 0 before a feature, holds the final worth after the feature ends, and reads 0 again once the next spin starts. A component reads the same value as its `featureWorth` source. |
| `activeModifiers`                | list   | The specials active in the feature (`payer`, `multiplier`, `collector`, `mystery`).                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `jackpot.mini` … `jackpot.grand` | number | Each jackpot's prize in the same units as `win`; `0` when the game has no such tier. A progressive tier reads its live pool (the server's). A screen's `jackpot.<tier>` source shows the same prize in currency.                                                                                                                                                                                                                                                                                                           |

Every project, whatever its kind, also reads the **operator platform jackpot**:

| Value                                            | Type   | What it reads                                                                                                                      |
| ------------------------------------------------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `platformJackpot.mini` … `platformJackpot.grand` | number | Each tier of the casino platform's own jackpot, in money like `balance`, refreshed by the server. `0` when the operator runs none. |

Then the **collections** (`reels`) — the iterables a **ForEach** walks, rather than things
to compare. You pick a name from the list instead of typing it, so there is nothing to
mis-spell, and each value carries its type, so where an `$engine` read feeds a node's
**data-in** Validation flags a mismatch.

**Comparing in a guard.** Set one side and the other follows its type. Pick
`$engine.isAutoSpinning` and the opposite operand turns into an **on / off** select; pick
`$engine.gameType` and it turns into a `basegame` / `freegame` dropdown; leave both sides
numeric and it stays a number box. So `isFreeGame eq on`, `gameType eq freegame`,
`balance lt 100` and `autoSpinsRemaining ne 0` are all one row. (Only a _literal_ is
re-typed like that — an accessor on the other side is left alone, because that is a choice
you made.)

A **`$trigger` field** follows the event the Branch's chain starts on — the **Event** node or
**Game Signals** pin its exec wires lead back to, through any groups. On a `meterUpdate` chain
`$trigger.full` gives **on / off**, `$trigger.meter` a text box and `$trigger.level` a number,
so `meterUpdate → fillMeter → Branch($trigger.full eq on)` takes **then** on the spin that fills
the pot. Where the event can't be told, the literal stays a number box: a Branch on a chain no
Event node or Game Signals pin starts (a Mode trigger's, a screen button's, a component event's,
one nothing starts, a function body), on a `complete:` event or any other the template doesn't
declare, or one several events reach that don't all declare the field with the same type.

Two runtime rules decide which operator you want:

- **`eq` / `ne` are exact; `lt` / `lte` / `gt` / `gte` read both sides as numbers.** The
  exactness is why the typing above matters: a true/false value compared against a number
  is never equal to it. A row that does it — one saved before its side was typed, like
  `$trigger.full eq 1` — gets an amber `guard-type-mismatch` in Validation, and in the
  guard's **all of** list a **Use on / off** button under the row, which turns `1` into **on**
  (and `0` into **off**). The same goes for a text or dropdown value compared with `eq` / `ne`
  against a number.
- **An unbounded value is not a finite number.** Autoplay set to `∞` makes
  `autoSpinsRemaining` infinite, which no `gt` / `lt` test matches — `ne 0` catches it,
  `gt 0` silently doesn't.

### Element FX (effects on one element)

An **Element FX** moves, bends, lights or breaks one element — a node, a whole screen or the
reels — where `cameraEffect` moves the whole game. There are two ways to fire one from a flow:

- **A `fireCue` node** naming a cue an Element FX entry listens for. The entry is authored on the
  element in the Scene Editor (its **Element FX** section, trigger _On cue_), and its cue is in the
  **Cues** list here. Use this when the effect is part of the element's design.
- **The `elementEffect` action** (Actions), for a one-off effect with nothing authored:
  - **target** — a dropdown of what the game can aim at in this project: `reels` (the default),
    `stage` (the whole game, HUD included: a post FX), every screen (`screen:<id>`), and every node that is a group, a component placement, a coded mount, or
    carries Element FX of its own.
  - **kind** — the effect (shake, flip, sphericon, wave, melt, glow, freeze, burn to ashes, poison, electrocute, petrify, turn to gold, crash, crumble, shatter, crystallize, dissolve to / assemble from particles, … 50 in all), then the project's own
    `custom:<id>` effects from [Invisible Shader Graph](shader-graph.md).
  - **durationMs**, **intensity** (1 = the effect's reference strength, capped at 4), **repeat**
    (plays; `0` = until stopped) and **color** (`#rrggbb`, for glow / outline / shine / flash /
    dissolve) are optional.
  - **blocking** waits for the effect to play out before the next node. One that plays until
    stopped never blocks.

  **`stopElementEffect`** with the same **target** stops what the flow played there and puts the
  element back at rest. An exit effect (pop out, fade out, dissolve out, burn to ashes, melt, crash, crumble, shatter, dissolve to particles) leaves the
  element hidden until then.

- **Pack reveal** — open a card pack on a placed **Pack Reveal** component
  ([design](../design/pack-reveal.md)), in any slot kind:
  - **`packRevealOpen`** — **target** is the component's **name** param (`packReveal` unless you
    changed it; leave it empty when the screen has only one). **cards** is a list of `RevealCard`
    (`id`, `name`, `image`, `rarity`, `value`, `foilMask`), one pack per card: wire it from the
    event that carries the cards. `image` is a URL or an art key of the project; `rarity` must
    equal one of the component's rarity ids. **auto** slices, flips and moves on without the
    player; **holdOnReveal** stays on each card until a **`packRevealNext`**; **blocking** waits
    until the last pack has left.
  - **`packRevealNext`** leaves the revealed card. **`packRevealSkip`** jumps to the current
    pack's card, and on a revealed card moves on. The player's stop press also cuts to the card.
  - Events back: **`packRevealSliced`** (`index`), **`packRevealTeased`** (`index`, `step`,
    `rarity`), **`packRevealRevealed`** (`index`, `id`, `rarity`, `value`) and
    **`packRevealDone`** (`count`), each with the component's name as `target`.
  - The game's turbo shortens every beat. No such component in the showing screen, or an empty
    list, does nothing.

An unknown target or kind does nothing, as an unknown `cameraEffect` kind does. A target that is
not on screen when the action runs does nothing either. On `stage`, exit, enter, motion-only and
break kinds do not play, and at most two effects (four filters in all) play there at once. With
the target set to `stage`, the **kind** dropdown marks each of those kinds _— does not play on the
whole stage_ (still pickable); picking one shows the reason under the inputs, and Validation lists
a `stage-fx-refused` warning. A light, distortion or loop kind with a pixel pass plays there.

### Screen transitions (from one screen to the next)

A **screen transition** plays from the screen that was up to the one the flow shows next — a
dissolve, a burn, a shatter, or a [Shader Graph](shader-graph.md) effect that reads both screens.

- **`screenTransition`** (Actions):
  - **kind** — a dropdown in two groups: **Built-in (exit)** (Pop out, Fade out, Melt, Burn to
    ashes, Dissolve out, Crash, Crumble, Shatter (glass), Crystallize (ice shards), Dissolve to
    particles), then **Custom (Shader Graph)**, the project's own effects by name. A built-in plays
    on a frozen picture of the old screen as it leaves; a Shader Graph effect that reads the
    **Screens** node gets both screens.
  - **durationMs** (50 ms to 5 s), **intensity** (capped at 4), **color** and **reverse** are
    optional.
  - **blocking** — off by default: the old screen is frozen, the flow goes on at once, and the
    nodes after it change the screen underneath (show / hide). Set it on for a flourish over a
    screen that does not change.
- **`waitForScreenTransition`** holds the chain until no transition is playing (goes on at once
  when none is).

**The inspector.** Under a `screenTransition`'s inputs, once a kind is picked, the inspector shows
its load on the reference phone (390 × 844 at 2×): its cost × the phone's 1.32 M pixels against
the transition budget (cost 200, 8 reads a pixel), amber when over. A built-in is costed as its
Shader Graph twin (Dissolve out 80, Melt 71, Burn to ashes 222, which is over); a break shows no
load, and so does a Shader Graph effect compiled without its cost. Then the hint: _Freezes the
screen and goes on at once. Put the screen change right after this node, then **Wait for
transition**._ With a Shader Graph kind picked, **Open in Shader Graph ↗** opens its graph in
[Invisible Shader Graph](shader-graph.md) (if your role has it).

Only one transition plays at a time; a second one ends the first. A slam (the player's stop
press) cuts a playing transition straight to the new screen. If the effect can't play (not
shipped, refused, no WebGL), the game fades or cuts instead — it never goes black or stalls.

**The transition cue.** A project can also play one on every `transition` cue (free-spin entry and
exit) instead of the wipe, set in the Scene Editor's
[Game Settings → Screen FX](invisible-editor.md#game-settings--screen-fx) (**The transition cue
plays**), with no Flow edit. While it is on, the coded Transition stands down, and Game
Maker shows a **Transition cue: screen transition** chip. On free-spin exit the screen is already
back on the base game when the cue fires, so that transition plays over the base game, not out of
the free spins. With that row on, a flow that never fires `transition` gets an amber note above
the Validation panel (_… this flow never fires transition, so it never plays_); Game Maker warns
the same way (**Transition cue: the flow never fires transition**).

### Containers (screens as z-ordered layers)

A **container** is a Scene-Editor scene given an author-assigned **z** (a fully orderable
stack position, not a fixed band). **showContainer** mounts a container at its z;
**hideContainer** unmounts it. Because z is explicit, a celebration screen layers _over_ a
live board simply by having a higher z. The set of containers a flow can show/hide is part
of the FlowDoc; the palette and the show/hide reference dropdowns are built from it. Every
Scene-Editor screen is a container — a **background-space** screen too: its space only sets
the coordinate frame (cover-fit to the window). When the flow drives the screens, nothing
is on screen until you **show** it, so a background screen needs its own **show** (usually
off `load`), and a splash on a background-space screen hides exactly when you **hide** it.

#### A Show node also carries its screen's presses

A **showContainer** node's pins are not just exec-in / exec-out. Everything interactive on
the backing screen fuses onto that same node as an extra **exec-out**, captioned
`on<Action>`: a spin button becomes `onSpin`, a confirm dialog becomes `onConfirm` and
`onCancel`, and a whole **Repeater** of tiles becomes a single `onSelect`. Some bring
**data-outs** with them — a repeater's `onSelect` publishes which item was pressed. Three
things follow:

- **Wiring a pin takes that press over.** The button's coded behaviour is _suppressed_ and
  your chain runs instead, so the two never both fire. Leave the pin unwired and the game
  behaves exactly as it always has. Ownership is decided by the wire existing — not by
  when, or whether, that Show node runs.
- **Pins are captioned by action, not by node.** A screen with three repeaters shows three
  exec-outs all reading `onSelect` (and three copies of each data-out caption). They are
  listed **in the order those nodes appear on the screen**, so check the Scene Editor's
  outline before you wire.
- **A screen only surfaces what is configured.** A decorative sprite contributes no pin; a
  button contributes one only once it has been given an **Action** in the Scene Editor.

### Components (placed instances as nodes)

A component placed on a screen in the Scene Editor and given a **name** is a node here: drag
it from the palette's **Components** section. Its pins are the component's own **interface**
— what it declares under **Inputs** and **Events** on the Components side of `/editor`, and its
state machine's layers — so they follow the component:

- **Set** (exec-in) applies every input you fed (a wire or a typed value) to that placement and
  continues. **▸ ‹trigger›** inlets, one per trigger input, apply the inputs _then_ fire the
  trigger on that placement — its rig cues play, its state machine and its timelines hear it,
  exactly as a listener on the component would fire it.
- **‹input›** data-ins, one per bool / number / text input, all optional: an input you leave
  unfed is left alone. A **text** input takes a **localization key** (its source text, at least
  one letter), never a sentence — a typed key is harvested into [Invisible
  Localization](./localization.md) (the **Flow component inputs** section) like a Text Message.
- **on‹Event›** (exec-outs), one per declared event, start their own chain when the component
  raises the event (a listener, a state's _On enter_, a timeline `event:` cue), with a data-out
  per payload field. An event is never a press: a `confirm` event and a `confirm` button press are
  different pins, and an event chain runs with no press sound.
- **‹layer›.state** (data-outs) read the current state of each state-machine layer — feed one
  into a Branch, or use a **wait for state** node (pick its layer and state in the inspector) to
  hold the chain until the placement reaches it.

What happens when the placement is **not on screen** when the chain gets there: a trigger is
**dropped** (a win heard while hidden must not play minutes late), a value reads empty, a wait
does not hold, and an input you set is **kept** and applied the moment the placement next
appears — so "set the amount, then show the screen" works in that order. A wait is also released
when the placement hides or its screen is taken down, and by a slam. With `?flowlog=1` the game
traces each case.

**Jumps.** Double-click a component node or a wait node (or the inspector's **◇ Edit
component**) to open its component in the Scene Editor, in place — a confirmation asks first.
The hop refuses unless the flow and its function library are clean and saved: while a save is
still running, your edits are not saved yet, or a save pill wants a decision (Reload theirs /
Overwrite, Retry, Take over), a message says so and nothing moves — settle the pill, then try
again. From the Scene Editor, select a placement and
use Properties → **↗ Show in Flow** (or right-click it on the stage): Flow opens on the node that
names it, or lights its palette entry when no node does yet. Both keep the project pinned in
the address bar. A node you have just placed reads **loading pins…** for a moment while Flow
fetches the exact interface of the version the placement pins.

**Pins follow the component.** Rename or remove an input, event or layer on the component and
the node's pins change: a wire to a pin that is gone stays on the canvas as a **red, dashed wire
to a ⚠ pin**, and Validation lists it (`instance-pin-missing`) — rewire it or delete it. Pins
refresh when you come back to this tab after editing in `/editor`. Two nodes naming the same
placement must not both wire the same event (`instance-event-duplicate`: only the first wire
would run). A node for a placement the screen no longer has, or whose component (or pinned
version) is gone, is `instance-missing`. All of these are errors, so Publish refuses them.

### Variables, timers and keys

A flow can keep its own values — a score, lives, moves left — run timers, react to time passing
and to the keyboard. None of it is needed for a slot: a flow that declares no variable, timer,
tick or key mapping runs exactly as before.

**Declare variables.** With no node selected, the **Variables** panel sits above the Add node
palette on the Global tab and on every mode tab (not in a function body). **+ Add** creates a
row; give it an **id**, a **type** (`int`, `float`, `bool`, `string` or `enum` — an enum lists
its values comma-separated and starts at one of them) and its starting value. On the Global
tab each variable also has a **scope**: **game** keeps its value for the whole session,
**round** restarts at its starting value each spin. A mode tab declares that mode's own
variables, which restart each time the mode starts. **✕** removes a row.

**The nodes** (palette section **Variables & time**; each one's fields are in the inspector):

- **Set variable** — pick the variable; its **value** data-in takes the new value, typed like
  the variable.
- **Change variable** — **Add** or **Subtract** its **by** data-in (leave it blank for 1), or
  **Toggle** a bool. An optional **Min** / **Max** clamps the result.
- **On variable** — an entry point with **value** and **previous** data-outs. **It changes**
  fires once a frame with the latest value, however many writes happened. **It crosses a
  threshold** fires when the value passes a **Threshold** going **Up**, **Down** or **Either
  way**: "lives reaches 0" is **Down** through 0.
- **On tick** — fires every **Every (ms)**, with a **dt** data-out (milliseconds since the
  last fire). Leave it blank for every frame, which Validation warns about. Ticks are for game
  rules (spawn every 800 ms, speed up every 10 s), and a tick chain may not wait.
- **Start timer** — name the **Timer**, feed **ms**, and tick **Repeat** to restart it each
  time it runs out. Starting a timer that is already running restarts it.
- **Stop timer**, **Pause timer** (wire **Pause** to hold it, **Resume** to let it run on) and
  **On timer** (an entry point that fires when the named timer runs out).
- **On input** — an entry point for an **Action** from the key map, when its key goes **Down**
  or **Up**.

**Key map.** Below the variables on the Global tab, **Key map** maps actions to keys: an action
name, then its keys as a comma list of browser key names (`ArrowLeft, a`; type `Space` for the
space bar). An **On input** node names the action, never the key, so rebinding a key leaves the
graph alone. In the game a key is not heard while you type in a text field, and a held key's
repeats are not new presses.

**Read a variable** anywhere with the `$var` accessor (see
[Edit a node](#edit-a-node-the-inspector)), or from an **On variable** node's data-outs.

**Show a variable on a component — no wire.** In the Component Editor, a bool, number or text
input's **from** field names where it reads its value in game. Type `var:<id>` (`var:score`) and
the input follows that Flow variable; the field suggests this project's variables of the input's
kind (number, bool, or string / enum for text).

**In the game** timers and ticks run on the game's frame, so they stop while its tab is hidden.
A menu or a dialog that keeps the game drawing does not pause them.

### Spawning — create and remove components in play

A flow can create component instances while the game runs (an enemy, a coin) and remove them
later. They appear in a **Spawn layer** placed on a screen in the Scene Editor, which lists the
components it may spawn (see
[Spawn layer](./invisible-editor.md#spawn-layer--a-field-flow-fills-while-the-game-runs)). The
palette's **Spawning** section shows only when a screen of this flow places one, and never in a
function body. The engine design is in [game families §3.3](../design/game-families.md).

- **Spawn ‹component›** — one entry per layer and component it lists. In the inspector pick the
  **Spawn layer**, the **Component** and **Place at**: a point (**x** / **y** data-ins, in the
  layer's space) or, on a grid layer, a cell (**col** / **row**). Its **instance** data-out is the
  new instance's handle; **spawned** is off when the layer refused it: it is full (its cap), does
  not list the component, or the cell is off its grid. A refused spawn is dropped.
- **Despawn** — removes the instance fed to **instance**. One already gone is ignored.
- **Instance ref** (the component's entry under **Spawned instances**) — the component's own pins,
  as on a [placed instance](#components-placed-instances-as-nodes), plus an **instance** data-in
  (the handle to address) and a **handle** data-out. Its **on‹Event›** outlets run when ANY spawned
  instance of that component raises the event; on that chain a blank **instance** means the one
  that raised it, also on **handle** and `$trigger.instance`.
- **wait** (beside it) — a **Wait for state** on a spawned instance: pick the layer and state, and
  feed **instance** (blank on an event chain: the raising instance).

**Read the live set.** The accessor picker offers **`$live`** once a layer exists: pick the layer
to read every instance alive in it right now. Feed it to a **forEach** to visit each one; `$item`
is its handle (with `id`, `x`, `y`, `col`, `row`, …). Despawning inside that loop is safe.

**In an arcade game spawned instances move.** Each one is a body the game's arcade loop moves at a
fixed step: the shape and tags Game Config gives its component, or a point that touches nothing.
Its `x` / `y` is its centre, and `$live` (and a handle read later) gives where it is now. See
[Arcade](#arcade--the-play-field-signals-and-the-starter-flow).

### Free-spin intro and outro — the flow holds the round

The engine no longer draws a free-spin intro or outro of its own, and it no longer waits for the
player's tap on either. Both are screens this flow shows, and the pause is a **Show** node that
holds. A game whose screens are not driven by a flow gets no intro or outro at all: the feature
still starts and ends, but nothing is drawn and nothing waits.

Each screen is shown only around its moment, as four beats on its event's chain:

1. **show Free-spin intro** mounts the screen.
2. The presentation runs — the cues and actions that animate it.
3. A second **show Free-spin intro**, with **Hold until this screen completes (tap)** ticked in the
   inspector, stops the chain until the screen completes.
4. **hide Free-spin intro** takes it down once the player has tapped.

The screen completes when the player taps the **Tap to Continue** component placed on it. Only a
tap that _starts_ after the component is armed counts: a press already down when it arms — or a
Space key already held — is ignored, so the player lifts and taps again. The hold
has no timeout, so a held Show whose screen has no tap is the `hold-without-release` error in
[Validation](#validation). Don't show either screen from a start-up chain: a screen shown at start
stays up, and with a Tap to Continue on it, it sits over the idle game waiting for a tap.

**What a new project starts with.** Creating (or duplicating) a project saves its game type's
starter flow as `editor/flow-v2.json` straight away, so it ships even if nobody opens this editor.
A project created before that, never opened here, has **no** flow: it publishes with a note that
it plays without the free-spin intro and outro. Open it here and make any edit to save the starter,
or have an admin **Rescaffold** it in `/admin` (then check Validation: an older project's screens
may not match the starter, and Publish refuses a flow with errors). The starter flow and the scaffold screens already
have this shape:

- The **Free-spin intro** and **Free-spin outro** screens each carry a **Tap to Continue** (**Tap
  to continue** on, **Dim opacity** `0.5`) and the engine's coded visual — `FreeSpinIntroVisual` /
  `FreeSpinOutroVisual` — which draws the spins won or the total. Both are **Always on top**, so
  the dim covers the HUD.
- `freeSpinTrigger` shows the intro just before its `freeSpinIntroShow` cue, holds after the
  `freeSpinIntroUpdate` cue, and hides after the `freeSpinIntroHide` action.
- `freeSpinEnd` shows the outro just after its `freeSpinOutroShow` cue, holds after the
  `freeSpinOutroCountUp` action, and hides after the `freeSpinOutroHide` cue.

Keep that order if you rewire them. The intro is shown _before_ its show cue, or its visual misses
the cue ([Trap 2](#scene-cues--animate-a-placed-character) — a cue is not replayed). The outro is
shown _after_ its show cue, because that cue resets the "count finished" signal; an outro shown
first can arm its tap on the previous bonus's count.

**The outro's count-up.** The engine still runs it: the `freeSpinOutroCountUp` action counts the
total up and lets the chain move on once the count lands. Waiting for the player is the held
Show's job. The outro is a two-tap screen — the first tap shows the total, the second continues:

- The count-up action's `tapToSkip` input is **on** in the starter flow, so a tap during the count
  jumps it to the total.
- The outro's Tap to Continue has **Arm tap after signal** set to `freeSpinOutroCountUpComplete`,
  so it ignores taps until the count has finished. Its dim arrives with it — the outro is not
  dimmed while it counts.

The skip happens as the finger goes down, and that lands the count and arms the Tap to Continue
while the finger is still on the screen. Because a tap only counts if it starts after the arming,
lifting that finger does not close the outro — the player sees the total, and the next tap
continues. The same holds for `holdToSpeedUp` (a held press fast-forwards the count): letting go
after the count lands does not close the screen.

**Loading screens that auto-advance.** The first Tap to Continue tap of a session is the player's
"tap to start": it fires the Game Signals **tapToStart** pin, which the starter flow uses to start
the base music. A loading screen normally spends it. If yours has **On loaded** ticked instead of a
tap, the first tap-to-continue the player meets later — the free-spin intro — fires it, and the
base music starts over the bonus. Keep a tap on the loading screen, or don't wire music to
**tapToStart**.

**The book reveal plays through.** The chosen symbol's reveal (the coded `SpecialBook` shuffle, or
your own reveal on the `specialBook` screen) plays and the round moves on when it ends — the
starter flow's `setExpandingSymbol` chain fires `specialBookReveal` with **Wait for this cue to
finish** on. There is no press gate any more, and the `bookRevealGateShow` cue that armed one is
gone. A **Fire Cue** node that still names it shows in Validation as an unresolved reference; in
the game it reaches nothing and holds nothing, so delete it. To make the player tap on the reveal,
use the pattern above with a screen shown just for that beat. Don't put the tap on `specialBook`
itself: the starter flow shows that screen at start-up and never hides it (the chosen book stays
on it through the bonus), so its tap would sit over the idle game.

**Projects created before this change** need a one-time update. Their intro and outro screens were
scaffolded for the engine's old press-to-continue screens, so the bonus now plays with no pause —
and, where the screen binds the retired `FreeSpinIntro` / `FreeSpinOutro` (the Book-of scaffold
and the engine skeleton did), with no intro or outro drawn at all. Nothing hangs. To bring one up
to date:

1. In the [Scene Editor](invisible-editor.md), open **Free-spin intro**, delete its existing
   _Free-spin intro_ node (if any), and place the **Free-spin intro** component from the
   [**Components**](invisible-editor.md#advanced-modes-optional) tab in its place.
2. Place a **Tap to Continue** on the same screen, tick **Tap to continue**, and set **Dim opacity
   (0–1)** (the scaffold uses `0.5`). Tick the screen's
   [**Always on top**](invisible-editor.md#layer-order-and-always-on-top).
3. Do the same on **Free-spin outro** with the **Free-spin outro** component, and set its Tap to
   Continue's **Arm tap after signal** to `freeSpinOutroCountUpComplete`.
4. Here, older starter flows showed both screens on their start-up chains (after
   `complete:loading` and off `tapToStart`). Splice those Show nodes out — wire the node before
   each one to the node after it — then add the show, hold and hide beats to `freeSpinTrigger` and
   `freeSpinEnd` at the points listed above, and set the `freeSpinOutroCountUp` action's
   `tapToSkip` to true for the two-tap outro.

### The bet menu and the auto spin menu — a worked example

The player's two HUD menus — tapping the **bet** readout to change the stake, pressing
**auto spin** to set autoplay up — used to be coded dialogs with no authoring surface.
They are now screens someone builds in the
[Invisible Scene Editor](invisible-editor.md#the-bet-menu-and-the-auto-spin-screens)
(**＋ Add screen ▾ → Bet menu screen** / **Auto spin screen**), and this flow decides _when_
each one opens. Every Scene-Editor screen is a container, so both appear in the palette's
**Containers** section by themselves, as **show Bet Menu** / **show Auto Spin**.

> **Until you wire the two HUD pins, nothing changes in the game** — the coded dialogs keep
> opening and the authored screens never mount. Seeding the screens is safe on a live game;
> this graph is what switches it over.

The actions involved, all in the palette's **Actions** section:

| Action                 | Takes             | What it does                                                                                        |
| ---------------------- | ----------------- | --------------------------------------------------------------------------------------------------- |
| `setBetAmount`         | `amount` (number) | Stakes that amount.                                                                                 |
| `setAutoSpins`         | `option` (text)   | Picks the round count, without starting a run.                                                      |
| `setAutoSpinLossLimit` | `option` (text)   | Picks the loss limit.                                                                               |
| `setAutoSpinWinLimit`  | `option` (text)   | Picks the single-win limit.                                                                         |
| `startAutoSpins`       | —                 | Starts a run from whatever is currently picked.                                                     |
| `stopAutoSpins`        | —                 | Ends a running autoplay.                                                                            |
| `openBetMenu`          | —                 | Opens the **coded** bet dialog — for moving that press elsewhere without authoring a screen at all. |

**The bet menu, in four wires.** Drop a **show HUD — bottom bar** node (you will usually
already have one) and a **show Bet Menu** node, then:

1. The HUD node's **`onBetMenu`** exec-out — the bet readout's press — into **show Bet
   Menu**'s exec-in.
   It is on whichever HUD screen holds the **bet** readout, not only the seeded bottom bar,
   including a readout placed before the bet menu became authorable. The readout must sit
   directly on the screen: one inside a group gets no pin.
2. **show Bet Menu**'s own **`onSelect`** exec-out into a `setBetAmount` action, and its
   **`selectedValue`** data-out into that action's **`amount`** data-in.
3. `setBetAmount`'s exec-out into **hide Bet Menu**.
4. **show Bet Menu**'s **`onClose`** exec-out — the CANCEL button — into a **second hide
   Bet Menu** node. It has to be its own node: an exec-in takes one predecessor, so the
   two chains cannot share a hide.

```
exec   show HUD ▸onBetMenu       ──▶  show Bet Menu
exec   show Bet Menu ▸onSelect   ──▶  setBetAmount  ──▶  hide Bet Menu
exec   show Bet Menu ▸onClose    ──▶  hide Bet Menu   (a second one)
data   show Bet Menu ▸selectedValue  ──▶  setBetAmount ▸amount
```

**The auto spin menu** is the same shape, except the screen collects three picks before it
starts anything:

1. **show HUD — bottom bar**'s **`onAutoSpin`** exec-out (the auto-spin button) into **show
   Auto Spin**.
2. The **show Auto Spin** node carries three `onSelect` pins — one per grid, in screen
   order: round counts, then loss limits, then single-win limits. Wire them into
   `setAutoSpins`, `setAutoSpinLossLimit` and `setAutoSpinWinLimit`, feeding each action's
   **`option`** data-in from that pin's **`selectedKey`** data-out.
3. The START button projects **`onAutoSpinStart`**. Run it into `startAutoSpins`, then
   **hide Auto Spin**.
4. The CANCEL button projects **`onClose`**. Run it into a **hide Auto Spin** of its own.

**`selectedKey` or `selectedValue`?** A repeater's `onSelect` offers both, plus
`betModeKey`. `selectedKey` is the text on the tile that was pressed; `selectedValue` is
the same choice as a number. Take the **number** for a bet amount, because `setBetAmount`
wants one. Take the **text** for the three autoplay ladders: their `∞` option is a
perfectly good `Infinity`, but it reads far better as a string, and the three pickers take
text and quietly ignore anything they don't recognise. (`betModeKey` carries the same
string as `selectedKey` under its original buy-feature name — old graphs wire it, new ones
needn't.)

**Stopping a run.** The HUD auto-spin button is _dual_: pressed while autoplay is running
it stops the run, pressed when idle it opens the menu. Wiring `onAutoSpin` straight to a
**show**, as in step 1, takes that press over wholesale and loses the stop half — so put a
**Branch** in between and let it ask whether a run is live:

```
exec    show HUD ▸onAutoSpin  ──▶  Branch
exec    Branch ▸then  ──▶  stopAutoSpins
exec    Branch ▸else  ──▶  show Auto Spin
guard   $engine.isAutoSpinning   eq   on
```

That reproduces the coded button exactly. (`autoSpinsRemaining ne 0` reads the same state
as a number if you prefer it — but not `gt 0`, which an `∞` run fails; see
[Reading live game state](#reading-live-game-state-engine).)

**Don't skip the CANCEL wires.** Both seeds carry that button because these screens are
full-canvas takeovers: leave `onClose` unwired and the only way off the screen is
committing to a choice. Put `stopAutoSpins` in front of the auto-spin one if you want
cancel to end a running autoplay as well.

**An autoplay countdown.** To show the rounds left counting down while autoplay runs, build
a small screen in the [Scene Editor](invisible-editor.md) (e.g. _Autoplay Counter_) with a
**text box** whose **source** is **Auto Spins Remaining**, then wire its show and hide off the
two autoplay pins on **Game Signals** (`onAutoSpinsStart`, `onAutoSpinsEnd`):

```
exec    Game Signals ▸onAutoSpinsStart  ──▶  show Autoplay Counter
exec    Game Signals ▸onAutoSpinsEnd    ──▶  hide Autoplay Counter
```

`autoSpinsStart` fires when a run begins, however it was started (the coded menu, your own
auto-spin screen, or `startAutoSpins`), and carries the picked `count` (Infinity for `∞`).
`autoSpinsEnd` fires when the run is over: its last round has finished, the player stopped it, or
a loss limit, win limit or low balance ended it. The text box counts itself down each round, and an
`∞` run reads `∞`. Neither pin has any coded handling of its own, so wiring them takes nothing away
from the game (unlike Trap 1 above).

### Reusable functions (Collapse to Function)

Select two or more nodes (marquee-drag or shift-click) and the sub-bar's **⤵ Collapse**
button becomes active. Name the new function and it is extracted into a **functionCall** node in
its place, with its logic moved into a reusable **function body**. Functions live in a
**shared library** (global across every project, not project-scoped), so a function you
collapse in one project is available everywhere.

Changing the library — collapsing to a function, editing a body, renaming or deleting a function —
needs the **`componentPublish`** capability (admin by default; an admin grants it per role in **/admin → Roles**). Without it **⤵ Collapse** is disabled (use **▣ Group**, which
stays in this flow), a function body opens read-only, and the palette shows no **✕**. Placing and
calling functions works for everyone.

- **Edit a function's body** by double-clicking its call node, clicking **✎** in the
  palette's Functions section, or using the crumb. The sub-bar breadcrumb reads
  **&lt;tab&gt; ↳ &lt;FunctionName&gt;** while you edit a body; **← Back to flow** returns you
  to the tab you opened it from. A
  body has fixed **Entry** and **Result** nodes (the function's signature) that you wire
  between; those two can't be deleted.
- **Rename** the open function inline in the breadcrumb (its id stays stable, so existing
  call sites keep resolving). **Delete** a function from the palette's **✕** — blocked with
  a message while any call site still references it.

### Comment boxes and inline groups

- **＋ Comment** adds a labelled box for grouping and annotating part of the flow. With nodes
  selected, the box is sized to wrap them (the nodes stay where they are); with nothing
  selected, it drops into open space above the graph. Comments are notes only — the game
  ignores them.
- **▣ Group** collapses the selected nodes (two or more) into one **inline group** node in
  this flow. Unlike **⤵ Collapse**, a group stays in this project's flow and does not go into
  the shared function library. Select a group and **⤴ Expand group** puts its nodes back
  inline. If the selection cannot be grouped, the reason appears as a ⚠ note beside the
  buttons.

Comments, **⤵ Collapse** and **▣ Group** belong to the **Global** tab. On a mode tab the three
buttons are greyed out and comment boxes are hidden.

### Game modes — one graph per mode

A bonus is a different game: free spins, a Hold and Win respin feature, a wheel. Each one gets
its own **mode tab** with its own graph, so `reveal` can do something else on the respin board
than in the base game without a Branch on the game type. The design is in
[hold-and-win.md §4.5](../design/hold-and-win.md).

**The tabs.** **Global** is the graph every flow already had. **＋ Mode** opens a picker with
this project's modes that have no tab yet. The list is the [Game Config](./game-config.md)
mode registry: **Base game**, **Free spins**, **Hold and Win** when the project has a Hold and
Win block, and any mode the project declares. A mode the registry does not list can be typed
into the box under the list; an id is a letter followed by letters, digits, `_` or `-`. A new tab
opens with one **Mode trigger** on **enter** for that mode, ready to wire. **✕** on a tab
removes it. A tab still holding only that starting node goes without asking; otherwise you
confirm, and **↶ Undo** brings it back. A tab with issues shows their count.

**Several respin modes.** A project can declare more than one Hold and Win respin mode in Game
Config (e.g. `holdAndWin` and `holdAndWin_2`), and each gets its own tab. Every respin mode's tab
offers the full Hold and Win palette, whatever its id. The tab of any other mode (Base game, Free
spins, …) leaves out the events that fire only while a respin mode is on screen (`respinReveal`,
`coinsLand`, … `holdAndWinEnd`). The ones that can also arrive outside the feature stay:
`jackpotWin` (a base-game jackpot), `holdAndWinTrigger` and `holdAndWinWheel`. **Global** offers
everything.

**How the game picks a graph.** A signal goes to the graph of the mode **on screen** first. When
that graph has no handler for it, the **Global** graph handles it. A mode with no tab uses Global
for everything, so a flow without mode tabs plays exactly as before.

**The four mode nodes** (palette section **Modes**; in a mode tab, Mode trigger and Exit mode
start with that tab's mode filled in):

| Node                      | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                  | Fields                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| **Mode trigger**          | An entry point. It fires when the engine's mode stack moves its mode: **enter** when the mode actually starts playing (a queued mode starts after the modes before it finish, not when the book announces it), **exit** when it finishes, **resume** when a mode played on top of it finishes. Outputs `mode`, `cause` (why it was entered, as the book named it) and `total` (what it won, set on exit). Reads e.g. `On enter · holdAndWin`. | **Mode** (pick from the list or type one), **Fires on** |
| **On all modes finished** | An entry point. It fires when no mode is playing or queued, so the game is back at the base game. Collect, big win and idle hang off it. It only fires from the **Global** or the **Base game** tab, so the palette does not offer it on other mode tabs.                                                                                                                                                                                     | —                                                       |
| **Enter mode**            | Asks the engine to enter a mode. **Nest** plays it now, on top of the current mode. **Queue** plays it after the current modes finish. A mode already playing or queued merges. Optional data-in `cause`. Reads e.g. `Enter holdAndWin (queue)`.                                                                                                                                                                                              | **Mode**, **Policy**                                    |
| **Exit mode**             | Closes a mode. With **Mode** blank it closes the mode the chain is about (the Mode trigger's mode), else the mode on screen. Optional data-in `total`, which its exit trigger reads.                                                                                                                                                                                                                                                          | **Mode**                                                |

A mode transition runs the matching triggers in that mode's own tab and in **Global**. The book
stays the source of truth: Enter mode orders the presentation and never invents a feature.

An Enter mode or Exit mode wired off a Mode trigger takes effect once that transition has finished
presenting, so it never moves the stack under a trigger that is still playing. A mode a flow
enters must also be exited within the same round: each new bet starts at the base game.

Validation covers every tab at once. An issue found in a mode tab carries the tab's name, and
clicking it opens that tab before selecting the node. Three codes are specific to modes:
`mode-unset` (red) is a Mode trigger or Enter mode with no mode, or a tab whose id is not a mode
id. `mode-entry-scope` is a warning: a Mode trigger for another mode inside a mode tab, or On all
modes finished outside Global and Base game, never fires. `respin-event-off-board` is a warning:
a respin feature event (`respinReveal`, `coinsLand`, …) handled in a tab that is not a respin
mode's never fires there — move it to the respin mode's tab or to Global. Warnings never block
Publish.

The **Preview** panel runs only the Global graph, and only on the Global tab.

### Hold and Win — the starter flow and its beats

A new **Hold and Win** project starts on a flow that plays the whole feature with the engine's
own presentation, so it runs with no authoring. Its vocabulary is the standard one without free
spins or stacked pictures, plus the feature's events, beats, cues and values (the design is
[hold-and-win.md §5](../design/hold-and-win.md)).

**One action per beat.** Each Hold and Win event has one action that presents it exactly as the
engine does when no flow owns it — the same code runs either way. Each takes the event itself on
its **bookEvent** pin: set it to accessor **$trigger** with no field. Left unfed it is a red
Validation error (`unfilled-data-in`), because the beat has nothing to present. Put each action
on its own event's chain (the table below; the pin's tooltip names the event). Validation cannot
see which chain a node sits on, so a beat fed another event does nothing in the game and logs
an error to the browser console.

| Event                                | Action                                                                                                                                                                                                                                                                                 | Where the starter flow wires it                                                  |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `luckySpin`                          | `playLuckySpinIntro` (no bookEvent)                                                                                                                                                                                                                                                    | Global, inside the `luckySpin` screen                                            |
| `meterUpdate`                        | `fillMeter`                                                                                                                                                                                                                                                                            | Global                                                                           |
| `coinInstantCollect`                 | `instantCollect`                                                                                                                                                                                                                                                                       | Global                                                                           |
| `jackpotWin`                         | `showJackpotWin`                                                                                                                                                                                                                                                                       | Global; and the Hold and Win tab, inside the `jackpotWin` screen                 |
| `holdAndWinTrigger`                  | `showRespinBoard`                                                                                                                                                                                                                                                                      | Hold and Win tab                                                                 |
| `holdAndWinWheel`                    | `spinWheel`                                                                                                                                                                                                                                                                            | Hold and Win tab, inside the `wheel` screen                                      |
| `respinReveal`                       | `spinRespin`                                                                                                                                                                                                                                                                           | Hold and Win tab                                                                 |
| `coinsLand`                          | `stickCoins`                                                                                                                                                                                                                                                                           | Hold and Win tab                                                                 |
| `mysteryReveal`                      | `revealMystery`                                                                                                                                                                                                                                                                        | Hold and Win tab                                                                 |
| `coinPay` / `coinBoost`              | `payCoins` / `boostCoins`                                                                                                                                                                                                                                                              | Hold and Win tab                                                                 |
| `featureTopUp`                       | `topUpFeature` (base game, a surprise trigger: after the reels stop, the coins and collectors the server added drop onto their cells one by one under the "SURPRISE!" line, each playing Coin top-up; cue `respinTopUp` carries the cells and the server's `state`)                    | Not in the starter flow: the game presents it itself unless a chain wires it     |
| `enhancementHit` / `enhancementMiss` | `hitEnhancement` (a collector bonus's boost or multiply: its dial lights with what it adds, a beam flies to each landing coin, which plays Coin enhance while its value counts up; cue `respinEnhancementHit`) / `missEnhancement` (the dial shows its X; cue `respinEnhancementMiss`) | Not in the starter flow: the game presents them itself unless a chain wires them |
| `respinsAdded` / `coinUpgrade`       | `addRespins` (the "+N" flies to the counter) / `upgradeCoins` (a beam to each coin it raises)                                                                                                                                                                                          | Hold and Win tab                                                                 |
| `specialBecomesCoin`                 | `turnSpecialIntoCoin`                                                                                                                                                                                                                                                                  | Hold and Win tab                                                                 |
| `coinCollect`                        | `collectCoins`                                                                                                                                                                                                                                                                         | Hold and Win tab                                                                 |
| `cellsCleared`                       | `clearRespinCells` (a streak's collect, or a non-sticky add-respins or an unlock symbol leaving — the cue's `reason`)                                                                                                                                                                  | Hold and Win tab                                                                 |
| `rowsUnlocked`                       | `unlockRows` (an expanding board opens rows: the unlock symbol flies into its row, the locked cells fade; cue `respinRowsUnlocked`)                                                                                                                                                    | Hold and Win tab                                                                 |

| `columnComplete` | `lightLetter` | Hold and Win tab |
| `respinUpdate` | `setRespinCounter` | Hold and Win tab |
| `holdAndWinState` | `restoreRespinBoard` (rebuilds the board on a resume) | Hold and Win tab |
| `holdAndWinEnd` | `hideRespinBoard` (the coins fly into the Total Win bar, then the reels return) | Hold and Win tab |

A collector bonus with **enhancements** (the partner's collector game, Phase 14b) opens through the
same `showRespinBoard`: the dials light one by one (cue `enhancementOn`, scoped by the
enhancement), "SUPER BONUS" first for the super bonus (cue `superBonusEnter`), then an Expand or
the super bonus opens its rows. The `enhancements` value lists what the open feature drew. The
starter flow of a project made with Game Maker's **Lines game: collector + enhancements** shows
the **Enhancements** screen (the dials and the collectors' total) at game start, with the base
game's screens, and never hides it: the dials stand unlit above the reels in the base game, as on
the partner's game. An older project that adds the screen in the Scene Editor adds one
**Show container → enhancements** step after the base game's own shows at game start; until it
does, the game draws its own row of dials in the bonus only. A project whose flow shows the screen
on the `holdAndWin` mode's **Mode trigger (enter)** and hides it on **(exit)** (a project created
before 2026-11-11) keeps the dials to the bonus; to show them in the base game too, see
[Scene Editor](invisible-editor.md) (the screen's **role** and the dials' **visibleSource**), then
add the game-start step and delete the **Hide container → enhancements** step on **(exit)**.

`respinReveal` and `holdAndWinState` carry an optional `mode` field: the respin mode they play
in (absent ⇒ the primary respin mode — `holdAndWin` when declared, else the first).

`meterLevels` and `randomMetreTrigger` have no beat; left unwired, the engine records them. Each
beat fires its own cues (`respinCoinsLand`, `potFill`, `potLevelUp` and `potStageUp` as a pot
rises, `wheelSpin`, `flightArrive`, …), so a **Fire cue** of one of them only notifies your sound
or FX; it does not move the board. The cues about one pot, tier or column carry it as `scope`.
The same beats also reach components with no Flow at all: a cue on **Pot — activate**, **Coins
land**, **Jackpot won**… authored in the Component Editor plays on the beat, and on the pot or
tile it sits on only (see the Component Editor guide's **scoped by**). To fly
something yourself, use **flyTo**. Its sources come on three pins, one per kind of cell list a book
event carries: `cells` (e.g. `coinsLand`), `cellAmounts` (a collect, an instant collect, the
feature tally) and `positions` (a column, cleared cells); or one `reel` + `row`. Then a `target`
layout node id or `total` (a Total Win Bar with **catchesCoins** on, else the win meter), a
`flight` name reported in each `flightArrive`,
`avoid` positions the routes bend around, and `await`.

**The tabs and screens.** The Global graph shows `jackpotBar` and `pots` with the game. The
**Hold and Win** tab's **Mode trigger (enter)** shows the feature's screens (`respinBackground`,
`respinBoard`, `respinCounter`, `totalWinBar`, `letters`) and starts the feature music; its
**Mode trigger (exit)** hides them after the end beat, so the coins have landed. **On all modes
finished** in Global brings the base music back. A resumed feature starts without an enter, so
the tab's `holdAndWinState` chain (the snapshot a resume replays first) shows the same screens and
starts the music too; on every other snapshot that changes nothing. `luckySpin`, `wheel` and
`jackpotWin` are shown
for the length of their beat only: while one of them is up, the engine's own banner or wheel
steps aside, so nothing draws twice. The other banner screens (`coinJackpotBanner`,
`featureTotalBanner` and the rest, [Banner screens](invisible-editor.md#banner-screens)) need no
node: the game shows each itself while its banner is up. A flow that shows one takes it over.
`featureIntro` and `featureOutro` are not wired, because the
engine's feature has no tap at its start or end. To add a tap before the feature, show
`featureIntro` with a held Show at the top of the tab's **Mode trigger (enter)** chain, before the
Show `respinBackground` the starter flow puts there, so nothing of the feature is on screen under
it. On the `holdAndWinTrigger` chain the feature's screens are already up. Its **Respins** text
reads the respins just won, from the moment the feature is recorded. A STOP pressed on the trigger
spin does not cut a held intro short: an entry that holds re-arms it, as the free-spin intro does.
The outro goes around `holdAndWinEnd` with a held Show, as the free-spin outro does.

**A coin board's starter flow.** A Hold and Win project created with **Base game: Coin board
only** ([plan](../design/hold-and-win-coin-board.md)) starts on the same template and the same
beats, with the coin board's screens: the Global graph shows `basegame`, `jackpotBar` and
`respinBoard` with the game (the board IS the base game; `basegame` holds no reels, but the game
draws the board only while it is up, so keep it shown). The **Hold and Win** tab's enter and exit
show and hide only `respinBackground`, `respinCounter`, `totalWinBar` and `letters`, so the board
never swaps out. `holdAndWinTrigger` (`showRespinBoard`) keeps the board and its coins, and
`holdAndWinEnd` (`hideRespinBoard`) flies the tally and then clears the board to blanks instead of
returning to reels. Every base spin's `reveal` spins the board's paying cells. There is no `pots`
screen and no `winInfo` chain (a coin board pays no line in its base game; one that arrived would
play its coded beat). The palette is the Hold and Win one. A project switched to the coin board
later in Game Config keeps its stored flow: it plays, with `respinBoard` shown only during the
feature.

### Match-3 — the board signals and the starter flow

A **match-3** project (a Game Maker **Match-3** game) has its own palette. It keeps the standard
palette's presentation surfaces — screens, camera and element effects, sounds, the UI cues and the
`load` / `tapToStart` / settings events — and drops every reel, spin, bet and payline one: the
board never spins, and a free-play game has no wallet. What it adds is the board.

A cell is `{reel, row}`: the column, and the row counted from **0 at the top visible row**.

**Board signals** (the order a move plays them in):

| Signal        | Payload                    | When it fires                                                                                                                                            |
| ------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `boardReady`  | `moves`, `target`          | A fresh board is on screen: the first deal and every new deal. `moves` is Game Config's moves per round, `target` its score goal (0 with none).          |
| `swap`        | `from`, `to`, `accepted`   | Two gems traded places, or tried to. `accepted` is true when the swap made a match; a refused swap has already snapped back.                             |
| `match`       | `groups`, `points`, `step` | Gems matched and are about to explode, once per cascade step. `points` comes from the score table; `step` is 1 for the swap itself, 2+ for each cascade. |
| `cascadeStep` | `step`, `groups`           | One step has played: the matched gems exploded, the rest fell and the refills landed.                                                                    |
| `settled`     | `steps`, `points`          | The move is over and nothing more matches. The place to check the goal and the moves left.                                                               |
| `noMoves`     | —                          | No swap on the board can make a match.                                                                                                                   |
| `roundEnd`    | `totalWin`, `reason`       | A match-3 decided by the server only; a free-play game never receives it.                                                                                |

Each match group carries its `symbol`, its `cells` and its `shape` (`line2` … `line5`, `L`, `T`).

**Board actions:**

- `boardSelect` (`cell`) — picks a cell as a tap does: the first pick is selected, a neighbour
  picked next swaps with it, the same cell again drops the selection.
- `boardHint` — lights one legal swap (its gems play their **Hint** state in
  [Symbols](symbols-state-machine.md)).
- `boardSwap` (`from`, `to`) — swaps two cells.
- `boardSetInput` (`enabled`) — opens the board to the player or locks it.
- `boardResolve` — resolves whatever matches on the board now.
- `boardRefill` — deals a whole new board, which is a new round (`boardReady` fires again).
- `boardShuffle` — reshuffles the gems on the board.

The palette also has the seven **tumble cues** a cluster game has (`tumbleBoardShow` …
`tumbleBoardSlideDown`), since every step after a swap is the same cascade.

**The starter flow.** A new match-3 project opens on a flow that plays a whole free-play game, with
three Global variables of scope **game** — `score`, `movesLeft` and `target` — which the **Score
and moves** screen's readouts show (`var:score`, `var:movesLeft`, `var:target`):

- `load` shows the **Loading / logo** screen; its completion, or `tapToStart` (which also starts
  the music), hides it and shows the board and the **Score and moves** screen.
- `boardReady` sets the score to 0, the moves left to `moves` and the target to `target`, then
  opens the board to input. The variables are reset here, not by a spin, because a match-3 round
  starts at a deal.
- `swap`, when `accepted` is true, takes one from the moves left (never below 0); `match` adds its
  `points` to the score.
- `settled` checks the goal first — a goal above 0 that the score has reached wins the round, even
  on the last move — then the moves left: none left loses it. Either way the flow locks the board,
  shows **Round won** or **Round lost** and waits for the player's tap, hides it and calls
  `boardRefill` for a fresh board.
- `noMoves` calls `boardShuffle`.

### Arcade — the play-field signals and the starter flow

An **arcade** project (a Game Maker **Arcade** game) has its own palette. Like match-3 it keeps the
standard palette's presentation surfaces and the `load` / `tapToStart` / settings events, and drops
every reel, spin, bet and payline one: there is no board and no wallet. Its play field is the
spawned instances in a [Spawn layer](#spawning--create-and-remove-components-in-play), moved by the
game at a fixed step. Their shapes, tags, edges, the collision pairs and the zones are set in
[Game Config → Arcade](game-config.md#game-family-match-3-and-arcade). Timers, **On input** and
spawning work as in any flow.

**Play-field signals** (each raised on the step it happens):

| Signal           | Payload                               | When it fires                                                                                                                                                                                                     |
| ---------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `collide`        | `a`, `b`, `tagA`, `tagB`              | Two bodies started touching and a collision pair names their tags. `a` carries the pair's first tag, `b` its second. Once per touch, not while they stay touching.                                                |
| `enterZone`      | `instance`, `zone`                    | A body moved into a zone (`zone` is its id).                                                                                                                                                                      |
| `leaveZone`      | `instance`, `zone`                    | A body moved out of a zone it was in.                                                                                                                                                                             |
| `leaveBounds`    | `instance`, `edge`                    | A body whose Edges are `pass` was on the field and is now wholly off it, by `edge` (`left`, `right`, `top`, `bottom`). One spawned off the field to come in has not left it. It stays alive until you Despawn it. |
| `characterState` | `instance`, `character`, `from`, `to` | A character's brain moved to another state on its own (a guard spotted the player: `patrol` → `chase`). `character` is its id in the config. Not raised for **Set Character State**.                              |

**Ability signals offline** (a game whose characters have abilities, Invisible Characters →
Abilities): `ability`, `hit` and `caught` (the table below) are raised by the play field itself, on
the step they happen, from the same code an online room runs. `player`, `by` and `target` are then
instance ids, and three fields are added: `instance` on `ability` (the character that used it), and
`byInstance`, `targetInstance` and `points` (the ability's Score) on `hit` / `caught`. Add `points`
to your score variable in the flow: offline the score is the flow's. `mine` / `me` mean a character
the player drives. A caught character is hidden and back where it spawned when the catch ends.

**Online-room signals** (in a game with `arcade.online`; the room decides them, the flow only
shows them. `ability`, `hit` and `caught` also fire offline, above). A player is its room id; `me` / `mine` say whether it is this device's own:

| Signal                        | Payload                                                        | When it fires                                                                                                                                                                                                                                                             |
| ----------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `playerJoined` / `playerLeft` | `player`, `me`                                                 | A player joined or left the room.                                                                                                                                                                                                                                         |
| `hit`                         | `by`, `target`, `effect`, `mine`, `me`                         | An ability stunned a player (or passed `tag` on).                                                                                                                                                                                                                         |
| `caught`                      | `by`, `target`, `effect`, `mine`, `me`                         | An ability caught a player. It is out, and not drawn, until it respawns.                                                                                                                                                                                                  |
| `roundStart`                  | `round`                                                        | A round started: everyone is back at the spawn with no score.                                                                                                                                                                                                             |
| `roundEnd`                    | `round`, `winner`, `won`                                       | A round ended, at the goal or on its clock; the next one starts by itself.                                                                                                                                                                                                |
| `lobby`                       | `player`, `me`                                                 | A game with a lobby (Game Config's Online rules): a person joined while the room waits for its first round. Show the lobby screen on `me`. A device still loading misses it, so also check the `phase` room value (`waiting`) once the game shows, as Salmons' flow does. |
| `countdown`                   | `seconds`                                                      | The lobby has its players, or has waited long enough: round 1 starts when `secondsLeft` reaches 0.                                                                                                                                                                        |
| `ability`                     | `player`, `character`, `button`, `x`, `y`, `mine`, `predicted` | A player used an ability (a swipe, a cast) at `x`, `y`. This device's own fires on the key press (`predicted`), before the room answers, so draw it here; everyone else's when the room tells.                                                                            |
| `climbed` / `grounded`        | `player`, `zone`, `x`, `y`, `me`                               | A rules module (Salmons): a player climbed a waterfall, or is held on a sandbank (`zone` is its id) until it jumps.                                                                                                                                                       |
| `jumped`                      | `player`, `x`, `y`, `me`                                       | A grounded player jumped off its sandbank.                                                                                                                                                                                                                                |
| `hooked` / `escaped`          | `by`, `target`, `x`, `y`, `mine`, `me`                         | A `hook` ability hooked `target` (it is reeled in until it is landed, which is `caught`), or it got away / the line broke. `x`, `y` is the player on the line. The runtime draws the line itself.                                                                         |
| `held`                        | `by`, `target`, `x`, `y`, `mine`, `me`                         | A `hook` ability with a `carry` (Game Config's Online rules) landed `target` into the hands of `by`, alive. `x`, `y` is the holder. It stays there until it is thrown or dropped. The runtime draws it in the hands itself.                                               |
| `thrown`                      | `by`, `target`, `x`, `y`, `mine`, `me`                         | The holder threw the player in its hands. `x`, `y` is where it will land.                                                                                                                                                                                                 |
| `landed`                      | `by`, `target`, `x`, `y`, `dropped`, `mine`, `me`              | A carried player came down at `x`, `y` and is out there; its `caught` (effect `hook`) follows. `dropped` is true when it was not thrown: held too long, or its holder was caught, dropped or left. Salmons leaves its bloodstain at this place.                           |
| `golden`                      | `player`, `x`, `y`, `me`                                       | A player became the room's marked one (Salmons' golden salmon). The runtime draws it gold itself.                                                                                                                                                                         |

**Room values.** A variable can mirror a value the room owns: give it `server` — `score` or `status`
(this device's player), `round`, `phase` (`waiting` in a lobby), `secondsLeft` (in the round, until the next, or in a lobby's countdown), `winner`
or `won`. The game writes it from every room state, so a HUD Text Box bound to `var:<id>` shows it.
Flow only reads it: a Set or Change of it is refused (`variable-server-owned`). `server` is set in the
flow's file (the Salmons export writes it), not in the Variables panel, which keeps it when you
change the variable's type.

**Actions** — each aims at the instance fed to **instance**, or, with **instance** unwired, at
every body carrying the tag in **tagged** (`player`):

- `setVelocity` (`vx`, `vy`) — its speed in px per second; an unwired one keeps its value.
- `moveTo` (`x`, `y`) — puts it at a place on the field; an unwired one keeps its value.
- `setTag` (`tag`, `on`) — gives it the tag, or takes it away with **on** off.
- `setCharacterState` (`state`) — puts a character's brain in that state (a state its brain does
  not have is ignored), overriding what the brain decided.
- `setCharacterControl` (`control`) — `controller`: the player drives the character; `brain`: it
  runs on its brain (a bot). A character without that one keeps what it has.
- `useAbility` (`button`: `ability1` / `ability2`) — the character uses that ability on the next
  step, if it is free and the ability is off its cooldown. A played character also uses one while
  the key map's `ability1` / `ability2` action is held, and one on its brain whenever a target is in
  reach.

**Characters.** A spawned instance whose component is a character's look (Game Config's
`arcade.characters`) moves by itself: its controller reads the key map's `left` / `right` / `up` /
`down` (and a held touch), its brain picks a behaviour, and walls whose body is **solid** stop it.
Flow keeps the game (score, lives) and steers characters only through the two actions above.

**`$engine` values:** `random` (a seeded number from 0 up to 1, new on every read, so a run
replays), `randomX` (a seeded x on the field, from 0 up to its width), `fieldWidth` and
`fieldHeight` (the play field in px).

**The starter flow.** A new arcade project opens on a flow that plays the _Salmon Run_ sample, with
three Global variables of scope **game** — `score`, `lives` and `playing` — and a key map of
`left` (`ArrowLeft, a`) and `right` (`ArrowRight, d`). The **Score and lives** screen shows
`var:score` and `var:lives`.

- `load` shows the **Loading / logo** screen; its completion, or `tapToStart` (which also starts
  the music), hides it, shows the **Play field** and **Score and lives**, and starts a round.
- A round sets the score to 0 and the lives to 3, spawns the salmon at the middle of the field's
  bottom (from `fieldWidth` / `fieldHeight`) and starts three repeating timers. Each spawns a
  bear, a hook or a fish at `$engine.randomX` just above the field and sets it falling. Both
  `tapToStart` and the loading screen's completion ask for a round through one timer
  (`startRound`), so a tap starts one.
- Holding `left` or `right` sets the salmon's speed (`setVelocity` on `tagged` = `player`);
  letting go stops it.
- `collide` with `tagB` = `hazard` despawns the hazard and takes a life (never below 0); with
  `pickup` it despawns the fish and adds 10 to the score.
- `leaveBounds` despawns whatever fell off the field.
- When `lives` crosses 0 (an **On variable** node), the timers stop, the **Round over** screen waits for the player's tap, a **forEach**
  over `$live` despawns everything left on the field, and a new round starts.

### Card — the match signals and the starter flow

A **card** project (a Game Maker **Card** game) has its own palette. It keeps the standard palette's
presentation surfaces and drops every reel, spin, bet and payline one. The rules are all in the game
(`cards.js` and its AI): the flow presents the match and never decides it.

**Match signals:** `matchReady {first}` (true when the player starts), `turnStarted {mine, turn}`,
`phaseChanged {phase}`, `cardDrawn {card, mine, burned}`, `cardPlayed {card, mine}`,
`unitAttacked {attacker, target}`, `damaged {target, amount}`, `healed {target, amount}`,
`unitSummoned {card, mine}`, `unitDied {card}` and `matchEnded {won, reason}`. A card is its id in
the library; a target is a unit's card id, `myHero` or `enemyHero`.

**Actions:** **End phase** (`cardsEndPhase`), **Concede**, **New match** (`deck`: a player deck's id,
empty for the first), **Set input** (`enabled`: hold the player's input during a cutscene) and
**Hint** (light a playable card). **`$engine` values:** `myHealth`, `enemyHealth`, `resource`,
`resourceMax`, `deckCount`, `enemyDeckCount`, `turn`, `phase`; a readout binds the same numbers as
`cards.<name>`.

**The starter flow** shows the loading screen and the table on load, then the deck pick on the tap;
its tap deals a match. `matchEnded` shows **Match won** or **Match lost**, whose tap deals the next.

### Pack — the shop and the opening

A **pack** project (a card-pack opening game) has its own palette: the standard palette's
presentation surfaces plus the shop and the opening. The game server decides what is in a pack (a
demo does until there is one); the flow only shows it.

**Signals:** `shelfReady {packs}`, `packBought {tier, name, price, won, count}` (a sealed pack is in the
player's hands), `packOpened` (the same, with `cards`, `wonPacks`, `bestFromTop` and `value`),
`cardsKept {count, value}`, `cardsSold {count, value}` and `packRefused {reason}`.

**Actions in the shop:** `selectPack {tier}` turns the shop to a pack; `setPackQuantity {count}` sets
how many are bought at once, 1 to 10 (or `along`, a slider's 0 to 1); `buyPack {tier, count}` buys
(both empty: what the shop shows); `takeWonPack {pack}` (empty for the oldest); `lookInside` fills the
`packContents` list with the selected pack's possible cards; `setDemoOpening {opening}` picks what the
next packs hold, in demo play only: `random`, `noMystery` (cards only) or `mystery` (always a mystery
pack too). `card`, `cards`, `cardPack` and `cardsPack` also fix how many cards.

**Actions in the opening:** `openPack`, `seeCard {card}` (this card has now been shown), `keepCards
{card}` and `sellCards {card}` (empty for every card not chosen yet), `focusCard {card}` (look at one
closely; `by` moves to the next, all empty closes it) and `inspectCard {card}`, the same for the
collection. `sellCollected {card}` sells the card at that place of the collection (`$engine.inspectedCard`
is the one looked at), or all of it when empty. `arrangeCards {across, acrossPortrait, down, downPortrait, largest}` says how many cards
stand side by side and in how many lines before you loop them; more than fit stand smaller.

`showCard {instance, card, size}` and `showPack {instance, pack}` give a component you spawned that
card's or pack's values. It receives the ones it declares as fed by the engine: `name`, `price`,
`rarity`, `fromTop`, `rarityLabel`, `frontImage`, `foilStyle`, `foilStrength`, `tintColor`, `glowColor`
and `glowAmount` for a card; `title`, `description`, `price`, `packImage` and `lightColor` for a pack.
`lightPack {instance, card, step}` makes a spawned pack glow from inside in that card's rarity colour,
or in the colour of one step of its climb; the pack keeps its own look.
A pack in the player's hands is also fed `cardsInside`, how many cards stand out of it once torn, and
`cardBackImage`. `takeCards {instance, count}` takes that many out of it (one when `count` is unset):
the starter calls it as each card comes out, and for all of them when several packs are opened.
A card also gives what a collector reads: `game`, `set`, `number`, `year`, `language`, `finish`,
`condition`, `grade` and `artist`, each with a `<name>Known` that is 1 when the card has it, so a line can hide.

**Turbo:** `$engine.turbo` is true while the player has it on. The starter's flow branches on it as a
pack is bought: it opens the pack at once and shows all its cards, with nothing to slice.

**Lists for a For Each:** `$engine.cards`, `$engine.cardsBestLast` (the same, the best rarity last),
`$engine.cardsByValue` (from the highest value down), `$engine.wonPacks`, `$engine.shelf`. Each card has `steps`, the rarities it climbs from the lowest to
its own, for a tease per step: `showCard` with that step's `card` and `rarity` (as `step`) shows the
card only that far. `column` and `line` are its place counted from the middle, in lines as wide as
`arrangeCards` asked (one line until it does); each times a distance, they centre any number of cards. `along` runs from 0 to 1 through the list and
`fromEnd` from 1 to 0, for a delay per card. `fromTop` is 0 for
the best rarity however many there are, so test that and not a name. The same lists fill a repeater
as `packShelf`, `packCards`, `wonPacks`, `packContents` and `packCollection`.

**Values:** `balance`, `cardCount`, `cardsLeft`, `cardsLeftValue`, `wonPackCount`, `packCount`,
`packQuantity`, `focusedCard` (-1 for none) and `collectionCount`; a readout binds them as `packs.<name>`, and the balance as `balance`.

### Pots overlay and Hold and Win on any kind — add-ons

A project of any kind (a Book-of game, say) can carry a **Pots overlay** block and/or a **Hold and
Win** block in its [Game Config](./game-config.md). Each block adds its entries to the palette on
top of the kind's own, and a flow that uses them publishes. A project with neither block sees no
change.

- **Pots overlay** adds the event `overlayDrop` (tokens dropped on cells, over whatever symbol is
  there), `meterUpdate` and `meterLevels`; the pot cues `potFill`, `potLevelUp`, `potStageUp`,
  `potFull`, `potsConsume` and `flightArrive`; the actions `flyTo`, `fillMeter` (each token flies
  into its pot as its own flight's head), `showTokens` (the dropped tokens land and settle — the
  coded `overlayDrop` beat), `liftTokens` (a fill's tokens leave their cells without flying, for a
  fill you present another way) and `drainPots` (the pots that started the mode drain — see below);
  and, per pot, the values `meter.<id>.level`,
  `meter.<id>.max`, `meter.<id>.stage` and `meter.<id>.full`. Each beat takes its event as
  `bookEvent` = `$trigger`.
- **Hold and Win** adds the whole Hold and Win vocabulary described in the section above.

Nothing here has to be authored. An overlay event you leave unwired plays with the game's coded
default, so the game runs without a flow edit.

**Where the pot drains.** A pot drains once, as the mode it started begins. Left alone, the drain
plays at the start of the mode's entry event: inside `showRespinBoard` for Hold and Win, and before
your `freeSpinTrigger` or `modeEnter` chain when your flow owns that event. An owned
`holdAndWinTrigger` chain with neither `showRespinBoard` nor `drainPots` shows no drain: the pot
keeps its level until the next event, then reads empty. To place the drain yourself, put
`drainPots` (`bookEvent` = `$trigger`) on the mode's **Mode trigger (enter)** chain or on its entry
event's chain (`freeSpinTrigger`, `modeEnter` or `holdAndWinTrigger`). The drain then plays there
and nowhere else: the entry's own beat that follows plays none. Mode trigger (enter) runs first, so
it is the place for anything that must come before the mode's screens. One exception: a mode the
book queues behind another starts, and runs its Mode trigger (enter), only after the modes before
it, and by then its entry event has drained the pot. For such a mode, put `drainPots` on the entry
event's chain. On a Mode trigger exit or resume chain `drainPots` drains nothing; fed any other
event, it drains nothing and logs a console error.

A project can keep the pots full through their bonus instead: Game Config → **Pots stay full
during their bonus** ([Game Config](./game-config.md)). Then the drain beat (`drainPots`, or the
coded one) only pulses the pot, fires `potsConsume` and announces what it activates. The pot keeps
its level until the bonus ends, then drains once the mode's exit chain has run. No cue fires for
that drain.

**A tap between the pot and its bonus.** Celebration, then the drain, then a screen that waits for
the player, then the bonus. In the bonus mode's tab (`holdAndWin`, or the mode's own id), rewire
**Mode trigger (enter)**:

1. Delete the wire from the Mode trigger to its first Show (`respinBackground` in the starter
   flow).
2. Wire Mode trigger → **drainPots** (`bookEvent` = `$trigger`) → **Show `featureIntro`** with
   **Hold until this screen completes (tap)** ticked → **Hide `featureIntro`** → that first Show,
   and on through the rest of the chain.

To animate the intro, key it in the Scene Editor's Animate mode (see the
[editor guide](invisible-editor.md#animate-mode--the-timeline)) and wire **Show `featureIntro`**
(not held) → **playCinematic** (its timeline, **Wait for it to finish**) before the held Show.

The pot fills and celebrates on `meterUpdate`, drains, and the intro waits for a tap; only then do
the feature's screens and board appear. The Scene Editor's **＋ Add screen ▾ → Add missing screens** gives a
project with a Hold and Win the `featureIntro` screen, with its Tap to Continue. Leave out
`drainPots` to drain after the tap instead. While the feature's entry holds like this, the spin
button is inert from the drain to the tap, and a STOP pressed on the trigger spin does not cut it
short, as with the free-spin intro. An entry with no held Show keeps fast-forwarding after a STOP,
as before. The intro is not replayed on a resume: a resumed feature starts without an enter.

**＋ Add overlay steps.** This toolbar button shows only when the Game Config has one of these
blocks or a spins mode. It adds the steps your flow does not have yet:

- with a Pots overlay, the drop chain (`overlayDrop` → `showTokens`) and the pot-filling chain
  (`meterUpdate` → `fillMeter`) in the Global graph, placed to the right of your nodes, each only
  if nothing there handles its event yet;
- with Hold and Win, a mode tab taken from the Hold and Win starter flow for **each** respin mode
  the flow has no tab for yet (the primary first), plus the screen containers each tab shows. Each
  tab's Mode triggers name its own mode and its node ids get their own prefix (`hw`, `hw2`, …).
  The `holdAndWin` mode shows the starter screens (`respinBoard`, `wheel`, …); any other mode
  shows its own copies, `<screen>-<modeId>` (e.g. `respinBoard-holdAndWin_2`) — the ones the Scene
  Editor's **＋ Add screen ▾ → Add missing screens** creates, so run that too;
- with a spins mode (a Game Config bonus that plays N spins of its own lines/ways/cluster/scatter
  game), a tab for each spins mode the flow has no tab for. It presents `freeSpinTrigger`,
  `updateFreeSpin` and `freeSpinEnd` on that mode's own intro, counter and outro screens
  (`freeSpinIntro-<modeId>`, …; the intro and outro hold the round until a tap). In a flow that
  drives the screens, its **Mode trigger**s also swap the base game's free-spin counter for the
  mode's own on **enter** and back on **exit**. Every other event of its spins falls back to
  **Global**. The tab is offered the base game's vocabulary, without the respin feature events.
  Run the Scene Editor's **＋ Add screen ▾ → Add missing screens** first: until the mode's intro and outro exist, the
  tab's holds on them are an error and the flow does not publish.

It never changes a node you authored and leaves an existing mode tab alone. Hover it to see
what it will add; when there is nothing left to add it is disabled and its tooltip says so. It works
from the Global tab only, like **＋ Comment**. It is one **↶ Undo** step, and Save keeps it like any
other edit.

The editor reads the Game Config when the page loads, so after adding a block in Game Config,
reload the Flow editor to see the new entries and the button.

### The operator platform jackpot — any kind

Some casino platforms run their own jackpot above every game. When the server reports a hit, the
round's book carries **`platformJackpotWin`** (`tier`, `amount`) after everything the round itself
presents: after the free spins or the Hold and Win feature, before the round closes. Left unwired,
the engine celebrates it: the large jackpot banner a Hold and Win jackpot uses, with the Win Text
**Platform jackpot** copy. An authored **Platform jackpot banner** screen draws it instead, else a
**Jackpot win** screen the flow is showing ([Banner screens](invisible-editor.md#banner-screens)). Then
the win, which the balance held back until now, is added in. The **`platformJackpotCelebration`**
cue (`tier`, `amount`) fires as it starts, for your sound or FX. A flow that wires the event takes
the presentation over. The engine then adds the held win as the round closes (its `finalWin`), or
at the next spin on a round the server leaves open.

### Validation

The left **Validation** panel lists every issue from the live type-checker (unresolved
reference, unfilled data-in, type mismatch, fan-in violation, unresolved accessor,
function-vocabulary requirement, …) as a code + message. Node- and pin-located issues are
**click-to-focus** — clicking one selects and highlights the offending node on the canvas.
The sub-bar's **⚠ N issues** / **✓ valid** pill mirrors the count. Validation never blocks
authoring; it is a running honesty check.

**Errors block Publish.** Game Maker's **Publish** (and the bulk republish) and the desktop
launcher's build run the same validation over the saved flow and refuse a flow with any **red**
error, listing them. Warnings and blue hints never block. An admin can publish anyway from the
refusal dialog; a desktop build takes `--allow-invalid-flow` (or `ALLOW_INVALID_FLOW=1`). The
check uses the project's saved screens and the shared function library the game ships with, so
fix what the panel shows and save. Each Publish freezes the flow into the published version players
boot, so a later save reaches players only on the next Publish — Game Maker's **Live ↗** plays your
current saved flow before then (see [Publish and deliver](../guides/publish-and-deliver.md)).

**A flow left from a kind change blocks Publish, with no override.** Changing a project's kind in
`/admin` does not rewrite its flow. A flow built for another family of game (a Book-of flow in an
arcade project, an arcade flow in a slot project) still validates clean, because validation reads
the flow's own vocabulary, but the game cannot play it. The sub-bar shows **⚠ Flow is for another
kind** (hover for the reason), and Publish and the desktop bake refuse it. Re-scaffold the project
in `/admin` to replace it with the kind's starter flow (the old one stays in **History…**), or
change the kind back. A slot flow in another slot kind is fine: a `lines` project runs the Book-of
flow, and a cluster, scatter or Hold and Win project made before its kind had its own starter keeps
the Book-of one.

Two of them read your **screens**, not just the graph. A Show Container with **Hold until this
screen completes (tap)** ticked holds the round until that screen completes, and there is no
timeout by design — so `hold-without-release` (red) means nothing can ever complete it: its
screen has no _Tap to continue_ (or _On loaded_) component, no Hide Container for it can run
while the chain is waiting — one further down the SAME chain cannot, it never gets there — and
there is no `complete:<screen>` event. `tap-without-hold` is the blue **hint** for the mirror: the
screen has a tap surface but nothing waits for it, so the tap advances nothing (it still fires its
tap signal); the hint's "Wait for this screen" is that same **Hold until…** tick. Both stay silent
for a screen the editor could not resolve, so a brand-new project is never reddened by them.

`startup-tap-surface` (red) is a screen your flow shows at start-up — on `load`, `tapToStart` or
the splash's `complete:loading` — and never hides, whose scene has a _Tap to continue_ that is
armed the moment it mounts. In the game it lays a full-screen tap surface over the idle board and
Space can no longer spin. Show that screen only around its moment (Show → Show with **Hold until
this screen completes (tap)** → Hide, as the starter flow does for the free-spin intro and outro),
or set the tap's **Arm tap after signal** in the Scene Editor. Publish refuses it.

`container-scene-missing` (amber) is the screen you cannot see: a Show or Hide Container for a
screen the Scene Editor no longer has (deleted, or lost to a bad save — the flow keeps the
container either way). In the game it draws nothing, and any step waiting on it never continues,
so a start-up chain that shows a lost `loading` screen leaves the game on its background forever.
Restore the screen from the Scene Editor's **History…**, or remove the step. It is a warning, so
Publish still ships (and lists the screens in a note); the game logs it to the console at boot.

`guard-type-mismatch` (amber) is a Branch row that compares an on/off or text value with `eq` /
`ne` to a literal of another kind, so it is always false (`eq`) or always true (`ne`) — see
[Comparing in a guard](#edit-a-node-the-inspector). It never blocks Publish.

`screen-transition-unwaited` (blue hint) is a `screenTransition` that is not blocking and whose
chain never reaches a **Wait for transition** (in the graph or in a function it calls): it plays
under whatever comes next. That can be what you want; if the next beat should wait for it, put a
`waitForScreenTransition` after the screen change. A blocking one, or one whose **blocking** is
wired, gets nothing. `stage-fx-refused` (amber) is an `elementEffect` on `stage` whose kind the
stage refuses (see [Element FX](#element-fx-effects-on-one-element)). Neither blocks Publish.

`symbol-not-in-play` (amber) is a symbol the flow names that the project's Game Config no longer
has in play (taken off the reels in Invisible Game Config). The flow keeps it as authored, so it
still loads and runs; the warning names the node and the symbol. It never blocks Publish.

The [variable](#variables-timers-and-keys) checks (red unless noted): `variable-unknown` (a node
names a variable the flow does not declare), `variable-type` (no id, no known type, an enum with no
values, a starting value of the wrong type, a threshold on a non-number, a set to a value the enum
lacks), `variable-scope` (a mode's variable used outside that mode, or a scope that doesn't match
where it is declared), `variable-duplicate` (two variables with one id), `variable-shadows-money`
(in a real-money game, a variable named `balance`, `win`, `totalWin` or `bet`, or one fed into a
money amount — money comes only from the server), `variable-server-owned` (a Set or Change of a
variable the online room owns, one whose `server` names no room value, or one not `game`-scoped),
and `tick-async` (a tick chain reaches a Delay,
an awaited cue or cinematic, a held Show or a Wait for state; start a timer instead). Two are
warnings: `tick-fast` (a tick under 100 ms, or every frame) and `input-unknown` (an **On input**
action no key is mapped to).

The **component instance** checks (all red): `instance-missing` (the node names a placement the
screen does not have with a name, or its component or pinned version is gone), `instance-pin-
missing` (a wire or a typed value to an input, event or state layer the component no longer has
— drawn red and dashed on the canvas), `instance-state-unknown` (a wait for a state its layer
never enters), `instance-text-key` (a typed value for a text input that is not a localization
key), `instance-event-duplicate` (two nodes for one placement wire the same event). A broken wire
is still an error when it targets any node: it reads `edge-endpoint` there.

The [spawning](#spawning--create-and-remove-components-in-play) checks (all red):
`spawn-layer-unknown` (a Spawn or a `$live` read names a layer no screen of this flow places),
`spawn-not-spawnable` (a Spawn names a component its layer does not list, or an Instance ref or a
spawned wait names one no layer lists), `spawn-cell-free` (a Spawn at a cell into a free layer,
which has no grid). An Instance ref or a spawned wait also gets the component instance checks.

### Preview (deterministic timeline)

The left **Preview** panel runs a chosen **event** node's handler headlessly through the
real interpreter on a virtual clock. Pick an event, pick a **speed** (**1×** or **2×**),
and click **Run**: the panel lists the ordered side-effect timeline — each **effect / cue /
delay / show / hide** with its resolved payload and virtual **at** stamp, plus the total
step count and duration. A **component instance** node shows as **instance** rows: each input
set, trigger fired and state waited for (a wait does not hold the headless run). Changing the
graph clears a stale run. This proves the **order and timing** of your flow; it is **not** a live
visual of the game — that is the running game's job.

**Variables, timers and ticks.** A flow that uses any of them previews on a virtual clock for as
long as the **ms** box beside the speed says (5000 by default), so its timers fire and its ticks
repeat. The event list then also offers **No event — ticks and timers**, which runs only those.
The timeline adds **var** rows (`lives = 2`) and **timer** rows (`spawn ran out`); it has **key**
rows too, but the panel can't press a key yet (see
[Known limitations](#known-limitations--todos)). A flow with none of them previews exactly as
before.

**Screen transitions.** A `screenTransition` row ends with its length (`· 900 ms`, the set
**durationMs** or the kind's own, ÷ the speed; _its effect's own length_ for a Shader Graph kind
whose length the page does not know), and _holds the chain_ when it is blocking, which moves the
clock by that length. A `waitForScreenTransition` row says how long it holds (`· holds 900 ms`,
until the last transition ends) or _nothing playing_.

**Spawns.** A Spawn shows as a **spawn** row (`coin → Field · <instance>`), or, when the layer
refused it, a highlighted row naming why (`refused: the layer is full`). A Despawn shows as a
**despawn** row with the instance it removed.

**Drive the editor stage.** With a component node in the flow, a tick appears beside Run. Open
the same project's component in the Scene Editor (Animate → **State machine**, ▶ Run) in another
tab, tick it, and **Run** here: every trigger the run fires and every bool / number input it sets
on that component plays on that stage through the panel's own preview inputs, each at its time
on the preview timeline (so fire → wait → fire paces as the run did) — logic here, animation
there. A **text** input's key is sent but not played: the stage has nothing to show it on yet.
A panel open on another component ignores it; nothing happens with the tick off, and a new run
or unticking cancels what was still to play.

### Auto-save

There is **no Save button** — the editor **auto-saves**. Every edit marks the doc dirty and
(re)starts a short (~0.8s) debounce; when it settles the editor POSTs the current FlowDoc to
`/api/flow-v2/save`, which gates on the `flow` tool + your session's active project and
writes the project's `editor/flow-v2.json`. A burst of edits coalesces into one save. The
save pill in the sub-bar reflects the state (**Saving… / Unsaved changes / Saved / Save
failed — retry**). The shared **function library** auto-saves the same way to its global
key, shown as a separate **Library …** pill; because the library is shared by every project,
its conflict pill reads **⚠ Library changed elsewhere**.

The game reads the saved `editor/flow-v2.json` through the bake → bundle chain, so authoring
here is what the shipped game actually runs — from the next Publish on.

### Undo, redo and version history

**Undo / redo.** **Ctrl+Z** (⌘Z) undoes, **Ctrl+Shift+Z** or **Ctrl+Y** redoes — or use the
**↶ Undo** / **↷ Redo** buttons in the sub-bar. Every change is a step: adding, deleting,
wiring and moving nodes, comment boxes, collapsing to a function or group, and edits in the
inspector. A burst of typing in one inspector field, or repeated edits to one comment box,
counts as a single step, and so does dragging a wire off a pin to spawn a connected node.
Undo and redo switch the canvas to wherever the change was — the main flow or the function
body it edited — so you always see what changed. The last 100 steps are kept for as long as the tab is open (a
reload starts fresh). Undo covers the shared function library too, so undoing **Collapse to
Function** removes the function and restores the nodes in one step. An undo is saved like
any other edit — it auto-saves, and if someone else saved in the meantime you get the usual
conflict banner rather than overwriting them. While the text cursor is in a field, Ctrl+Z
undoes the typing in that field instead. Undo, redo and restore are disabled while another
author holds the flow (read-only mode).

**History….** Opens the list of earlier saved versions of this project's flow, newest
first. Each save keeps a copy of the version it replaces — at most one every five minutes
while you work, the newest 20 kept — so History reaches further back than undo, across
reloads and sessions. Pick a version and **Restore**: the restore is guarded like a save
(refused with a reload prompt if someone else saved since you loaded), it keeps a copy of
the version it replaces so it can be undone from the same list, and the page reloads onto
the restored flow. History covers the project's flow only — the shared function library has
no version history yet.

## Traps

The two cue traps (splice in series; fire after the screen shows) are in
[Scene cues](#scene-cues--animate-a-placed-character). These are the others.

- **Show / Hide nodes do nothing and the game runs its old screens.** The flow only drives the
  screens when it handles `load` — a `load` event node or a wired Game Signals **load** pin.
  Without it the game ignores the flow's Show / Hide (and logs `HALF-ON FLOW IGNORED` in the
  console) so it can still reach the base game. Handle `load`, then **show every screen the game
  needs** — base game, HUD, overlays — because once the flow drives the screens, anything it
  doesn't show stays off.
- **Taking over `winInfo` made the win line disappear.** Owning an event switches off everything
  the engine did for it, including the traced win line, its stamped amount and the lit paying
  symbols. Re-author them: a **ForEach** over the event's `wins`, and per win `showWinLine` →
  `animateWinSymbols` → … → `hideWinLine`, as the starter flow's `winInfo` chain does.
- **The flow owns `setWin` and the big-win celebration never plays.** The big-win overlay and its
  count-up are started by the `winUpdate` action. Keep it in the `setWin` chain, with `amount` and
  `winLevel` fed from Game Signals `setWin`.
- **After tidying the flow, the engine's own presentation came back — say, a second count-up just
  before the free-spin outro total.** The flow runs only the moments it has an **event** node (or
  a wired Game Signals pin) for; delete the `setWin` event node and the engine's own win count-up
  and big-win overlay run again for every winning spin, the last free spin included. Keep the
  event node for any moment you mean to control, and trim its chain instead of deleting it.
- **The free-spin outro shows nothing, or sits at 0.00 with no tap.** The outro's total and its tap
  both hang off the `freeSpinOutroCountUp` action: the visual draws nothing until it runs, and the
  Tap to Continue arms only when that count finishes. A held **show Free-spin outro** placed
  _before_ the action waits for a tap that can never arm, and Validation cannot see it. Keep the
  order in [Free-spin intro and outro](#free-spin-intro-and-outro--the-flow-holds-the-round): show,
  count-up, held show, hide.
- **A Game Signals value reads nothing (`signal-cross-event` in Validation).** A Game Signals data
  pin carries the payload of _its own_ event, so wired into a node on another event's chain it is
  empty every time. Move the node onto that event's chain, or feed it from the event it already
  runs on. Pulling an event's data without wiring its exec pin does not take that moment over.
- **Tapping outside an authored menu doesn't close it.** The seeded dim backdrop is a picture, not
  a button. For an outside tap to close the menu, add a button covering the window behind the
  menu's own buttons, give it the **close (dismiss screen)** action in the Scene Editor, and wire
  the extra `onClose` pin it adds to the menu's **show** node into a **hide** of the menu.
- **The music you started never hands back, or an old track resumes mid-song.** There is one music
  channel: a `soundMusic` cue pauses whatever was playing, and nothing resumes it except the
  engine's own returns ([the two music beds](sound.md#the-two-music-beds)). Asking for a paused
  track again resumes it where it stopped. Fire a second `soundMusic` for the track to return to,
  with a `soundStop` for it first if it should restart from the top.

## What it does not do yet

- **It does not edit the platform state machine or the math.** The XState platform FSM
  (bet / balance / auto-spin / RGS protocol) and the RGS-determined outcomes are off-limits
  — Flow rides on top of them, reacting to the lifecycle and book events they emit. It can
  _drive_ them through the actions they expose (`setBetAmount`, `startAutoSpins` fire the
  same commands the coded buttons do); it cannot change how they behave.
- **No live visual preview.** The Preview panel is a _deterministic timeline_ of the
  effects, cues and delays you authored — useful for verifying order and timing, but it
  does not show the game actually animating.

## Known limitations / TODOs

- **Containers and the template are data-only.** The set of containers (scene id + z) and
  the flow's `templateId` are part of the FlowDoc but are not yet editable in the UI — the
  palette shows/hides whatever containers the document already declares. `book-of`, `ways`,
  `cluster`, `scatter`, `holdAndWin`, `match3` and `arcade` vocabularies are registered, and each ships its own
  starter flow (a `lines` project starts on the `book-of` one); an unknown template id falls back
  to `book-of`. A cluster, scatter or Hold and Win project created before 2026-10-01 keeps the
  `book-of` flow it was scaffolded with, because nothing in the editor changes a flow's template.
  Its game plays the same (the events that flow does not own fall through to the engine), but its
  palette lacks the kind's own events and beats. A Hold and Win project scaffolded before its
  Scene Editor template (2026-10-01) has none of the template's screens, so if its flow was never
  saved, the starter flow `/flow-v2` opens on shows ids its scenes lack and Validation flags them.
  Run **Add missing screens** in the Scene Editor first.
- **Cues inside a component instance aren't offered.** The **Cues** section collects signal
  names from rigs and flipbooks placed **directly on a screen**; a character that lives
  inside a reusable component instance keeps its cue names in the component's own
  definition, so they never reach this palette. Such a name is only firable from here if it
  is also one of the engine's cues or is used by a node placed directly on a screen —
  otherwise place the character on the screen itself.
- **A guard operand can't be wired.** Each side of a **Branch** comparison is a literal or
  an accessor chosen in the inspector, so you can't compare against something a **Compute**
  node worked out. Compute what you need into a data-in instead, or restate the test
  against a value `$engine` already exposes.
- **Preview can't press a key.** The Preview panel has no control for key presses, so an **On
  input** chain does not run there and no **key** row appears from the panel; try it in the game.
- **Function inputs/outputs are fixed once created.** A function body's **Entry** / **Result**
  signature (its inputs/outputs) can't be edited yet; adding or removing a function's
  parameters is a later feature.
- The `/flow-v2` editor replaced the old v1 `/flow` graph. A v1 flow saved before 2026-11-02 is
  no longer read by the game; a project without a v2 flow boots the default loading screen and
  the coded presentation, so re-author its flow here. Verify an authored flow against the live
  game before relying on it.

## For developers

- **Design + schema:** [`../design/invisible-flow-v2.md`](../design/invisible-flow-v2.md)
  and `invisible-flow-v2-schema.md` are the source of truth (the Blueprint model, the three
  artifacts, the pin/type taxonomy, the phased plan). Current state + the cutover track are
  in [`../STATUS.md`](../STATUS.md).
- **The tool page:** `apps/launcher-api/src/routes/(app)/flow-v2/` — `+page.server.ts`
  gates on the `flow` entitlement, resolves the active project (`resolveToolScope`) and
  loads the project's FlowDoc (`loadFlowV2Doc`, R2 `flowV2DocKey`) plus the global function
  library (`loadFlowV2Library`, `_shared/flow-v2/functions.json`); `+page.svelte` is the
  authoring canvas (Svelte Flow / `@xyflow/svelte`), owns the doc `$state`, the debounced
  auto-save, and function-view navigation. `FlowCanvasV2.svelte` hosts the flow render +
  drop-at-cursor on the shared `$lib/graph/GraphCanvas.svelte` (also Invisible Shader Graph's); `FlowV2Node.svelte` renders a generic node with derived pins;
  `AddNodePalette.svelte` is the palette; `NodeInspector.svelte` is the per-node editor;
  `ValidationPanelV2.svelte` and `PreviewPanelV2.svelte` are the two panels, and
  `VariablesPanelV2.svelte` declares the variables and key map; `graphOps.ts`
  holds the pure graph mutations; `dnd.ts` is the palette→canvas drag payload (carried by `$lib/graph/dnd.ts`); `palette.ts`
  is the type → color/label map.
- **The starter flow and the free-spin screens:**
  `packages/engine-flow-v2/src/reference/drivenSeed.ts` (`withFreeSpinScreenHolds` splices the
  intro/outro show → hold → hide) and
  `packages/engine-layout/src/lib/freeSpinScenes.ts` (the scaffold intro/outro screens).
- **Save endpoints:** `POST /api/flow-v2/save` (FlowDoc → project `editor/flow-v2.json`)
  and `POST /api/flow-v2/library/save` (the shared library → `_shared/flow-v2/functions.json`),
  both `flow`-gated.
- **The shared package:** `packages/engine-flow-v2` — the schema (`types.ts`), pin
  derivation (`pins.ts`), connect-time type checking (`assignable`), validation
  (`validateFlowDoc` / `validateFunctionDef`), the `collapseToFunction` op, the deterministic
  `previewFlowEvent`, and the runtime interpreter the game backs. The reference `book-of`
  vocabulary — the events, actions, cues and collections an author works with — is in
  `src/reference/bookOf.ts` (`BOOK_OF_VOCAB`), transcribed verbatim from the `apps/lines`
  game so the contract is honest.
