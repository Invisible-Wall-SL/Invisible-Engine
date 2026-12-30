# Invisible Component Editor

Author reusable game components — overlays, UI groups, and scenery you build once
and drop across screens. You compose a component's element tree on a canvas, declare the
engine variables it consumes, and save it to the project's component library.

The Component Editor is no longer a separate page. It is the **Components side** of the
[Invisible Scene Editor](invisible-editor.md#the-components-side), on the same stage as your
screens. This guide covers authoring a component once it is open; how to get there, the
breadcrumb, Esc and editing nested components in place are in the Scene Editor guide.

## What it is

The authoring view for **components** (prefabs): a named tree of layout
elements — text, containers, atlas regions, rigs — that the Scene Editor places
as a single reusable instance. It reuses the Scene Editor's own canvas, outline,
and properties machinery, so editing a component feels exactly like editing a
scene — except you are editing one self-contained object in a fixed `desktop`
design box rather than a whole game screen. A component is one design; the Scene
Editor owns the responsive per-layout overrides when an instance is placed.

Each component is a `ComponentDef` with a `root` container and three kinds of
metadata you author here:

- **Params** — typed inputs an instance (or the engine) feeds in: engine-provided
  values (bet, win, balance, …), an `action` for a button, or custom author
  params you bind to a node's image / tint / text.
- **Signals** — named moments the engine fires (enter, exit, win, …). You declare
  the names; the game wires book events to them in code.
- A **category** (`UI`, `Overlay`, or `Scenery`) used to group it in the library.

The tool only **declares** the engine contract — the game supplies the values and
fires the signals. This is the "declare ≠ implement" split from the editor design
(`docs/design/invisible-editor.md` §8): the editor says _"show the live `value`
of `win` here"_; the game says _"`win` is the `winInfo` book event."_

- **Where it runs:** inside the Scene Editor at `/editor`, full-page in the launcher, behind the
  auth + role gate, never an iframe. The **Invisible Component Editor** card on the launcher home
  opens `/editor?view=components` (the components home); `/editor?component=<id>` opens one
  component. The old `/components` address no longer exists.
- **Access:** granted to the `admin`, `developer`, `artist` and `pipelineTester`
  roles — the same roles that get the Scene Editor. It gates on the **`editor`** tool
  (the component storage + `/api/editor/component[s]` API are gated there too), so
  anyone who can open the Scene Editor can always read and write its components. The
  separate `componentEditor` tool entry only controls whether the home grid shows
  the tool card. Both are overridable per role/user from the admin panel.
- **Scope:** components are loaded for the session's **active client/project**
  (shown in the top bar as `client/project`). The library is the project's
  components plus the shared global library; a project component shadows a shared
  one of the same id. A component you create here is **project**-scoped, and **Save component**
  saves to the open project: a component opened from the shared library (every built-in is one)
  is saved, once you have changed it, as **this project's copy** under the same id, which takes
  its place in this game only — other games keep the shared one. (With no project open, a shared
  component saves to the shared library.) To change it for every game, use **Promote to
  shared**; see [Traps](#traps).

## How to use it

### 1. Create or open a component

Open the components home: the **Invisible Component Editor** card on the launcher home, or
**＋ New component…** in the Scene Editor's left pane. Its sidebar has three sections:

- **Screens** — the editor's screens. Click one to go back to it.
- **New component** — type a name, choose a **type** and (for blank) a **category**,
  then **Create**:
  - **Blank** — an empty root in the category you pick (`UI` / `Overlay` /
    `Scenery`). You drop your own art onto it.
  - **Button** — a pre-wired clickable component (always filed under `UI`). It
    starts blank too, but is pre-declared with the `action` param: drop your art
    on the canvas and the whole component becomes the click area; you then pick the
    **Action** (spin, menu, turbo, …) on each placed instance back in the Scene
    Editor. No extra wiring needed.
  - **HUD readout** — an empty value readout (filed under `UI`), pre-declared with a
    **source** (balance / win / bet …) and the engine-fed **value**. Drop your own
    background and text, then on the text that shows the number set **Bind to param →
    Text ← value**. You pick the **source** on each placed instance.
  - **Free-Spin Counter** — a project copy of the built-in counter (frame, **FREE SPIN**
    caption and **X OF Y** value), already wired to the engine. Swap the frame art,
    restyle the text or edit the label, then save.
  - **Pot Meter**, **Respin Counter**, **Jackpot Tile**, **Jackpot Bar**, **Total Win Bar**,
    **Letters Strip**, **Letter Tile**, **Wheel**, **Prize Wheel**, **Wheel Segment**, **Wheel
    Label**, **Wheel Landed**, **Respin Cell Tiles**, **Cell Tile (Hold and Win)**, **Locked Cell**,
    **Line Multiple**, **Inactive Cell**, **Flight Label** and **Line Overlay (Hold and Win coin
    board)** — project copies of those built-ins. Put
    your own nodes inside the coded part of the Pot Meter, Respin Counter, Jackpot Tile, Total Win
    Bar, Letter Tile, Wheel or Cell Tile (see [Skin a coded part](#skin-a-coded-part)). Offered in
    a Hold and Win project, or one whose Game Config has a Hold and Win bonus; the Pot Meter also
    with the pots overlay.
- **Components** — existing components grouped by category. Click a row to open it for
  editing; **✎** renames one of the project's own components (see
  [Rename a component](invisible-editor.md#rename-a-component)); **⧉** duplicates it (see
  [the Components side](invisible-editor.md#duplicate-a-component));
  the `✕` button deletes it from R2 and the list. The confirm asks you to type the
  component's name, and every saved version goes with it.

Creating opens the new component immediately. You can also open a component straight from a
screen (double-click a placed instance, or the Scene Editor's component list); see
[the Components side](invisible-editor.md#the-components-side). A newly created component lives
only in memory until you save it — leaving it warns you it will be discarded.

### Copy of: what a copy follows

A component you made with **⧉** from a built-in (HUD Readout, Text Box, Button, …) keeps getting
the options that built-in gains later: the new settings appear on your copy and on its placed
instances, wired as they are in the built-in. Nothing of yours is changed or removed, and a
setting you already have stays as you made it.

With a project component open, the **Copy of** card at the top of Properties shows which built-in
it follows:

- **The select** lists _— none —_ and every built-in. Pick one to follow it; pick _— none —_ to
  stop (the options already added stay).
- **Follow ‹name› · N new options** appears when the component follows nothing yet and looks like
  a copy of one built-in (a copy made before 2026-12-30 has no link). One click links it and adds
  the options.

Either choice is an edit of the open component: it shows at once, `Ctrl+Z` undoes it, and **Save
component** stores it. The card is disabled while you inspect an older version, in Animate, and
when someone else is editing the component. A component stored under a built-in's own id (you
saved the built-in itself, not a ⧉ copy) has no card: it already follows that built-in.

Only a built-in can be followed, and only for what it adds. A copy of one of your own or a shared
authored component does not pick up later edits to its original, and a setting you removed from a
linked copy comes back.

### 2. Build the element tree

With a component open, the layout switches to the familiar three-pane editor:

- **Left** has three tabs:
  - **Library** — drag elements onto the canvas: a **Text** node, a **Rect** fill,
    atlas pages, **rigs**, and sheet/atlas-manifest **regions** (expand
    a sheet or manifest to see its named regions and drag one in).
  - **Outline** — the open component's node tree; click to select (shift/⌘/ctrl-click
    to multi-select), and rename a node's outline label.
  - **Browse** — the screens and every component, to jump to another.

  **Finding a component.** Every component list (Library, Browse, the components home and the
  Screens side's two lists) has the same bar on top once it holds 8 or more:
  - **Find a component** — type any words of the name, in any order; case, accents and dashes do
    not matter ("free spin" finds "Free-Spin Counter"). **Esc** empties the box.
  - **A–Z** — lit = sorted by name; click it for the order the library lists them in. The choice is
    shared by every list and kept between visits.
  - **UI / Overlay / Scenery** — show one category; **This project** — only the components this
    project made or copied. Each shows how many it holds.
  - **Clear** — back to the whole list.

  In the Library tab a row's tag is its category.

- **Centre** is the canvas: a fixed standard design frame around just this
  component. Drag, transform, and arrange nodes exactly as on a screen.
  **Rulers** (canvas toolbar → **View ▾**) and guides work as on a screen (see the Scene Editor guide's "Rulers and
  guides"); here the guides are saved with the component.
  Selecting a node here drives the right panel — no tab switch needed. Double-click a component
  placed inside this one to edit it in place.
- **Right** is **Properties** for the selected node, plus the **Component variables**
  block at the top (see below).

The side panels resize and hide, and the Animate panel (Timeline and State machine tabs) resizes,
minimises and detaches to float over the editor, exactly as on the Screens side: see
[Make room on a small screen](invisible-editor.md#how-to-use-it). Sizes persist separately from the
Screens side, and the Timeline and State machine tabs each keep their own docked height.

The editor bar above the panes shows the breadcrumb ending in the open component (**◇ name**)
and a **Space** selector:

- **Game (main box)** — the default. The component is positioned in the game's main box,
  relative to the board, so the canvas matches this project's layout.
- **Canvas (full-window overlay)** — for a full-window layer such as a free-spin intro dim
  or a modal backdrop, authored in raw window pixels. Place a Canvas component on a
  Canvas-space screen in the Scene Editor so the editor and the game match.

### 3. Bind the engine variables

The **Component variables** block at the top of Properties is where you declare the
component's contract — the _declare_ half; the game supplies the values and fires the
signals. It has two lists, each with its own add button:

- **Variables in use** — click **+ Add variable** to open a searchable picker with two
  groups:
  - **Live game values** — Bet, Win, Balance, Total Win, Free Spins, Free-spin Outro Total,
    Message, Loading Progress, the Auto Spins values and the rest of the engine catalog. A
    value already added shows _in use_. Adding one only **declares** it — it does not feed a
    hand-built component (see [Traps](#traps)).
  - **Custom input** — type a name (e.g. `bg`), pick a kind (**string / image / number /
    color / boolean**) and click **Add**.

  Each row shows a badge — **engine** or **yours** — and its kind, and **×** removes it
  (_Unsubscribe value_ / _Delete custom input_). A custom input also gets a **default**
  field (a region picker for an image, a colour field, a checkbox, a number or text box; a
  font dropdown when the input drives a font), and a string input gets an **options** box:
  type comma-separated values and every placed instance shows that input as a dropdown.
  A component that already carries a live-value **source** (a Text Box, a HUD Readout) has
  no **+ Add variable** — the block says it is _Engine-fed_ and names the source options
  instead.

- **Signals in use** — click **+ Add signal** to open a searchable picker of the signals this
  project's kind fires, grouped by family. Every kind gets Enter, Win, Big Win, Win —
  count-up complete, Free-spin start / end, the Free-spin outro signals, Book reveal / hide,
  Board glow show / hide and **Platform jackpot won**. A Hold and Win project (or one whose Game
  Config has a **Hold and Win** bonus) also gets the families below; a **Pots overlay** block
  brings just **Pots**:
  - **Pots**: specials take off, special lands, level up, size stage up, full, activate.
  - **Respins**: counter reset, last respin.
  - **Coins**: land, collected, boosted, upgraded.
  - **Jackpots**: jackpot won.
  - **Letters**: letter lit.
  - **Wheel**: spin, land.
  - **Feature**: enter, exit.

  The game fires all of these from its own beats; no Flow wiring is needed. The Hold and Win
  ones are fired only in a game with that feature (the Pots ones also with the pots overlay), so
  elsewhere those names stay free for your own Flow cues. The symbol-state pickers follow the same
  rule: the Hold and Win states are offered only with the feature. Under **Flow cue**
  you can type any name a Flow **Fire Cue** node broadcasts (e.g. `frogCheer`) and click
  **Add**. A row marked _per meter_, _per tier_ or _per reel_ is a scoped signal (see
  **scoped by** below). **×** removes a signal.

  A declared signal is a suggestion, not a requirement. The **signal** field of a rig's or a
  flipbook's **Plays on signal** cue, a node's **hidden until signal** and a Tap to Continue's
  arming signal are all free text, and they suggest the declared names first. Any name works.

- **scoped by** … **as a** — the param that says which part of a repeated feature a placement
  stands for, and what kind of part it is (**meter**, **tier** or **reel**). Picking a param
  named `meter`, `tier` or `reel` fills in the kind for you.

  A placement then hears only its own part's signals of that kind. Put the component on the red
  pot (`meter` = `red`, as a meter), give its frog rig a cue on **Pot — activate**, and it
  plays when the red pot activates and stays idle when the blue one does.

  Everything inside it is scoped the same way: its cues, its reveal gates, a component nested in
  it, and an Invisible FX effect placed in it. Two kinds of signal still reach every placement:
  those about another kind of part (the red pot still hears **Jackpot won** on GRAND) and those
  about no part (Win, Feature — enter). **(none)** means every placement hears every fire.

  A source key scopes by its id: `jackpot.grand` is `grand`, `meter.red.level` is `red`. The
  built-in **Pot Meter** is scoped by `meter` as a meter, and the **Jackpot Tile** by its
  `source` as a tier.

Between the two lists, **Show button images** opens the per-state image set for a button:
tick the interaction states you need and pick each state's art (bind your background
sprite's region to **normal**; the engine swaps it on hover / press / selected / …). Each
state can still be overridden per placement.

A **rig** in a button component has **Plays on button state** instead: one animation per
state (hover, pressed, selected, downstate, spinning, stop hover, stop pressed), each with two
ticks. **loop** repeats the clip while the state lasts. **play to end** plays it once, in
full, every time the state starts, even if the state ends first. Use it for **pressed** and
**stop pressed**: a click is held for only about 100 ms, so without the tick the spin starts
and its **spinning** clip cuts the press clip a few frames in. With it, the press clip
finishes and then the button shows whatever state it is in by then. A new press restarts the
clip. The two ticks exclude each other, and both can be set per placement.

A custom input does nothing until a node reads it. Select a node and use its **Bind to
param** section to point a field at an input: **Image — atlas frame ← param** or the tint
on a sprite, **Text ← param** and the font / size / colour fields on a text node. Then set
the value per placement when you drop the component in a scene; until then the default
applies.

Most of the time you skip the manual steps and use the **one-click button per node
kind**, which creates the inputs and binds them for you:

- **text** — **✨ Expose text as params (per instance)** creates inputs for the node's
  content, font, size and colour, grouped under the node's name.
- **sprite** — **✨ Expose image as param (per instance)** creates an `image` input bound to
  the frame; the current frame becomes its default. Tick **Keep image ratio** in the
  sprite's **Sprite** section and a frame of another shape picked on an instance fits
  inside the sprite's width × height instead of being stretched to it.
- **rig** — **✨ Expose rig as param (per instance)** does the same for the rig.

Each has an undo button — **Remove exposed parameters**, **Remove exposed image**, **Remove
exposed rig** — that drops the binding and the input it made and restores the fixed
value. A field bound by hand shows a _"bound to … — static value ignored in instances"_
note, so you know the placement's value, not the one typed above, is what shows.

**A replaced coded part's params are hidden.** A component that replaces a coded part
with its own node (say a HUD Readout whose coded background tile was swapped for a
project frame) still carries the coded params — the engine adds them to every saved
copy of a built-in — but nothing in _your_ copy reads them, so the instance panel and
**This game's defaults** leave them out (the HUD Readout's **Background** group, for
one). Bind a node to one of them by hand and it is offered again. **If an instance
control still does nothing, the node is not bound** — expose or bind it.

**A HUD Readout styles its two texts on the instance.** Its Caption and Value are coded parts,
not text nodes, so they cannot be exposed. Their options are already on every placement, in the
**Caption** and **Value** groups: fill, size, font, font weight, outline colour and width, align,
vertical align, box width, box height, box padding and **auto-fit font to box**. A blank field
inherits the readout's shared style. A blank **box width** means the readout's **align width**
(the background's width), so ticking auto-fit alone shrinks a long amount to stay inside the
background. Vertical align needs a box height.

Inside the readout, selecting its **Caption** or **Value** part shows a **Text** section with the
same options. The part is marked **text · coded**: it is a coded text, so the values are kept on
the component as this game's defaults for every readout, and a placement still overrides them.

### 3b. Drive a node from a number (Bind to value)

**Bind to param** sets a field once per placement. **Bind to value** makes a node follow a
number while the game runs: a pot's liquid fills with its level, a character's belly bone
grows, a badge shows once the pot is full, a bar drains as the respins run down. Select a
node and use the **Bind to value** section at the bottom of Properties. **+ drive…** adds a
binding; a node can carry several. Each binding has these parts:

- **drives** — what the number changes:
  - **Move x / Move y** — pixels added to the node's position (y positive moves down).
  - **Scale / Scale x / Scale y** — multiplies the size; 1 is the size as drawn.
  - **Rotate** — degrees added, clockwise.
  - **Opacity** — multiplies the node's alpha.
  - **Show / hide** — shows the node while the number is at or above a **threshold**, or
    below it with **show below instead**. Pot size stage ≥ 2 and pot full ≥ 1 are typical. A
    hidden node is taken out like any hidden node, so when it shows again a rig starts its
    animation from the top and a component plays its _enter_.
  - **Fill (reveal)** — sprite, flipbook and rect only. Shows the node from one edge
    (**left → right**, **bottom → top**, …): 0 is hidden, 1 is whole. This is how a bar or a
    pot's liquid fills.
  - **Width** — rect only. Sets the rect's width in pixels, the number mapped onto the **out**
    range; the left edge stays put (with a left anchor) and the rounded corners stay round. This is
    how a rounded level bar grows, where a fill would cut its end square.
  - **Clip frame** — flipbook only. Holds the clip on one frame instead of playing it; the
    frame counts the clip as authored, first frame = 0.
  - **Scrub animation** — rig only. Holds one of the rig's animations at a point: 0 is its
    first frame, 1 its last. It sits over whatever the rig is playing (only the parts that
    animation moves are held, so the rest keeps moving), and it fires none of that animation's
    events.
  - **Rig bone** — rig only. Offsets one **bone**'s scale, rotation or position on top of
    whatever the rig is playing.
  - **⚡ <parameter>** — effect only, one entry per number or on/off parameter the placed effect
    exposes (made with ⚡ in [Invisible FX](fx.md#exposed-parameters)). It sets the parameter
    itself: a number's **out** range is left blank so it follows the parameter's own min and max
    (shown greyed, even after they change in /fx), and an on/off one is on while the number passes
    a **threshold** (or is below it), like **Show / hide**. The test
    value moves the live particles on the stage. A colour parameter is not offered yet; a
    binding whose parameter the effect no longer has says _Does nothing_ and is ignored.
- **from** — where the number comes from:
  - **This component's inputs** — a number or on/off input of the component's state machine, as it is
    now. A listener can set one from the pointer (**set input from pointer**), so a drag moves
    whatever the input drives.
  - **This component's params** — a number or boolean param of the component.
  - **Pot (this instance's meter)** — offered when the component has a `meter` param (the Pot
    Meter, or your own pot). The level, maximum, size stage and full flag are each read for the
    meter the placed instance names, so one pot design serves every pot.
  - **Hold and Win** — respins left and the respins cap, cells held and cells open, rows open
    and rows at most (an expanding board), collector level, letters lit, feature total, feature
    worth (`featureWorth`: what the feature is worth so far, moving every respin; 100 = 1× total
    bet — see [featureWorth or featureTotal](invisible-editor.md#the-state-machine)).
  - **Game values** — the readout feeds: bet, win, balance, free-spin counts, jackpots…
  - **Custom source…** — any engine source by name. `{key}` reads one of the component's
    params, so `meter.{meter}.level` is the level of the instance's own meter.
- **divide by (normalise)** — a second source to divide by. It is filled in when the
  source has a known maximum (pot level ÷ pot maximum, respins left ÷ cap), so the number
  runs 0..1. Clear it to read the raw number.
- **in from / in to → out from / out to** — the input range maps onto the output range, in
  the unit the line under it names. By default the input stops at its ends (**stop at the
  ends of the in range**). **curve** shapes the mapping (ease in / out, overshoot, five
  steps). **glide (s)** makes the output travel to each new value over that many seconds
  instead of jumping.
- **test value** — drag it to preview the binding on the canvas: the input it stands for,
  and what it turns into. It is never saved, and it clears when you select another node.
  **Stop preview** puts the node back as authored. Selection handles and dragging always use
  the authored position. A binding that still lacks a number (or its animation / bone) says
  _Does nothing yet_.

The node is drawn as authored until its source reports, and in a game that doesn't
register the source at all (a pot source with no meter of that id in the Game Config).
A binding changes nothing you save but the binding itself.

### 4. Set this game's defaults

A **shared** component is one design used by several games, and a game usually needs
its own art and copy in it. **This game's defaults** — the teal block under
_Component variables_ — is how you do that **without forking the def**: it stores the
open component's param values for the **active project only**, in a small sidecar
beside the component (`editor/<project>/component-defaults/<id>.json`), so the shared
def itself is untouched and every other game keeps its own look.

The panel lists **every settable param** of the open component (everything the engine
does not feed itself), grouped exactly like the instance panel in the Scene Editor —
images get the region picker, colours the colour field, fonts the font dropdown, a
param with a fixed option list its dropdown, booleans a checkbox, and everything else
a text or number box. It is hidden when no project is active, and while you are
inspecting a historical version (that canvas is a read-only snapshot) — entering an
inspect drops any unsaved default back to its last saved value, after warning you.

One gap to know about: the **rig animation / slot / bone** and **symbol state**
params fall back to a free-text box here, while the same param on a placed instance
in the Scene Editor gets a validated dropdown. Type those carefully, or set them per
instance instead.

**Inherit is the empty state.** A field you have not set reads _(inherit default: …)_
or shows the component's own default as its placeholder, and that key is simply
**absent** from the sidecar. Set one and a **×** appears next to it — click it to drop
back to inherit. Clearing a text box does the same thing. So the sidecar only ever
contains the handful of values this game actually overrides.

The canvas updates as you type, because the preview resolves the same three layers the
game does:

> component's own default ◁ **this game's defaults** ◁ the placed instance's override

so a placement in a scene can still override anything you set here.

**Saving.** The defaults are a different file from the component, with their own version,
so the panel has its own **Saved / Unsaved** badge and its own **Save for this game**
button, which writes only the defaults. **Save component** in the editor bar writes both:
the component, and these defaults when they are unsaved. The pill then reads _Component and
this game's defaults saved_. When only the defaults changed, it saves just them (_This game's
defaults saved_) and leaves the component alone. A value saved here shows on the instances placed on your
screens straight away, without a reload. If someone else changed this game's defaults for the same component
while you had the panel open, the badge turns into a conflict with **Reload theirs**
and **Overwrite with mine** rather than quietly clobbering their values. Leaving the
tool (closing the component, or navigating away) warns while either store is unsaved.

**History…** next to _Save for this game_ lists earlier saved versions of this game's
defaults for the open component, newest first. Each save keeps a copy of the version it
replaces (at most one every five minutes; the newest 20 per component are kept), and an
**Overwrite with mine** always keeps one. Pick a version and **Restore**: it is saved like
any other save — refused if someone else saved these defaults since you opened them — and
it keeps a copy of the version it replaces, so a restore can be undone from the same list.
The panel then shows the restored values; the component you are editing is left as it is.

### 5. Save

Click **Save component** in the editor bar. It saves the draft to the active project, and
this game's defaults (§4) too when they have unsaved edits; the pill beside it shows
_Saving… → Component saved_ (or a _Save failed_ pill with the error — including a component
that saved while its defaults did not, whose badge then says why).
On success the component lists update without a reload, and instances placed on your screens
redraw. Use **← All components** (or Esc) to return to the components home; it confirms first if
the component or this game's defaults have unsaved edits.

If someone else saved the component after you opened it, Save asks **Save yours as a NEW
version on top of theirs?** — **Save on top** keeps their save as its own version, so
nothing is lost. Only one person edits a component at a time: when someone else (or
another tab of yours) has it open, a banner reads "_name_ is editing this — read-only",
Save is disabled, and **Take over** moves editing to you.

The server **bumps the component's `version`** automatically when the saved draft
differs from the stored one (a re-save with no change keeps the version, and so does a change of
the name alone; a brand-new component keeps its starting version). Every placed instance
draws the **latest** saved version — on the screen's canvas, in the bake and in the game — so a
save shows on every screen that places the component, with nothing to update per instance (a
published game shows it after its next publish). Every save also **retains the superseded def**
(a `<id>.v<N>.json` snapshot beside the `<id>.json` latest pointer): the history you browse
below.

**Browse older versions.** While a component is open, the editor bar has a **Version**
dropdown listing every saved version (the latest is marked). Pick one and click
**Inspect** to load it **read-only** onto the canvas — an amber **◷ Inspecting vN
(read-only)** pill shows, and Save, Promote and editing are blocked. **← Back to latest**
returns to the editable current version. Inspecting never changes what is saved.

**Restore an older version.** While Inspecting, **↺ Restore this version** puts that version
on the stage as your editable draft. Nothing is saved yet: change it if you like, then press
**Save component**, which stores it as a new version on top of the latest. The versions in
between stay in the list, and the component keeps its current name. **Undo** right after a
restore brings the latest back.

**Undo and redo.** `Ctrl/⌘+Z` and `Ctrl/⌘+Shift+Z` (or `Ctrl+Y`), or the **↶ ↷** buttons above
the stage, step through every change to the open component: the stage, the Outline, Properties,
Component variables, the bar's Space and Size, and the State machine. A drag or a burst of typing
is one step. A save is not a step, so you can undo past it and save again. The steps are
forgotten when you open another component, Inspect a version or go back to the latest. A text
field you are typing in keeps its own undo. **This game's defaults** are a separate file and are
not part of it. On the Timeline tab the keys undo the timeline instead.

**Copy, cut, paste and duplicate.** `Ctrl/⌘+C / X / V / D` on the selected elements, or **Copy** and
**Paste** in an Outline row's right-click menu. A copy lands just above the selected element, in the
same container and a small step to the side; with nothing selected it goes back to the container it
came from. Elements you cut keep their place and name when you paste them back. Each action is one
undo step. Locked elements can be copied but not cut.

- **Between components.** The clipboard is kept when you open another component, so you can copy in
  one and paste in the other. Exposed params the elements use come along (renamed if the component
  already has a different one by that name), and the bar says which were added. Inputs and events do
  not: the bar names what is missing. A component can't be pasted inside itself.
- **Names.** A copy of a named element gets the next free name (**Title 2**), because timelines find
  elements by name. So a copy is not animated until you key it.
- Copying also works while you Inspect an older version. All of it is off in Animate, where the
  same keys copy timeline keys. The Screens side has its own clipboard.

**Rigs from another project are re-pointed on save.** A rig node's rig belongs to the
project it was rigged in, and the build only ever ships rigs from the project being built (or
from the shared rig library). So if a component holds a rig under a _different_ project's
prefix, that art would be missing in every game — the component would render, the rig simply
would not be there, and the browser console would say `Rig: key "…" is not found in
loadedAssets`. On save the server fixes it for you where it can:

- the same rig is already in the **shared rig library** → the node is re-pointed at it,
  silently, and everything keeps working;
- the node's rig is driven by a **rig variable** → the stale rig on the node is cleared, since
  the variable is what actually picks the rig;
- otherwise the save is **refused**, naming the rig. Ask an admin to promote it in
  **/admin → rigs**, then save again — the component will then point at the shared copy by
  itself. (This also applies to **Promote to shared** below: once shared, a component is
  inherited by every project, so it may not depend on any one project's rigs.)

**Promote to shared.** Holders of the **`componentPublish`** capability (admin by
default, grantable per role/user in `/admin`) also see a **Promote to shared** button
in the editor bar while a component is open. It saves a repo-wide copy to the shared
library (`_shared/editor-components/<id>.json`) that every project inherits, gated
behind a confirm. It is a **snapshot**: the component you keep editing here stays a
**project** component, and a project component of the same id still **shadows** the
shared copy wherever it loads — promoting does not move or delete your project copy.
Users without the capability never see the button (the API enforces the same gate
server-side, so there is no button that would 403).

### 6. Use it on a screen

Go back to a screen (the **←** crumb at the left of the editor bar, Esc, or a screen in
**Browse**) and find the component in
the left pane's **Components** list or the Library tab's Components panel. From there you can:

- **Place** an instance into the active screen (drops a `componentInstance` node),
  then edit its param overrides and per-layout transform in the screen's Properties.
- **Edit it again** — double-click the placed instance, click **◇ Edit component in place** in
  its Properties, or click its row in a list.
- **See your save everywhere.** Every placed instance draws the component's latest saved
  version, so the screens show your change as soon as you save it here.

You can also start a component from **◇ Edit as component** on a container: it is saved as a new
component and opened here in place.

### 7. Animate it (timelines)

Click **Animate** in the editor bar to key the component's nodes on a Timeline. Every placed
instance plays it in the game when its **Plays on** signal fires there: **enter** (the instance
appears), one of the signals you declared in step 3, a rig cue's complete signal, or any name you
type (a Flow **fireCue** name, say). **Also on** plays the same timeline on other components that
name their nodes alike. How to author, reuse and check one is in the Scene Editor guide under
[Animate a component](invisible-editor.md#animate-a-component).

A timeline can also carry **cues**. Select one and its inspector offers names from dropdowns: for a
`signal:` / `event:` cue, this component's signals, its events (`event:<id>`), its _On cue_ Element
FX and your flow's cues; for an `sfx:` / `music:` cue, your project's sounds (★ uploads first, with
**▶** to listen) and the engine's. A sound cue also takes options (volume, rate, pan, fades, loop,
random alternates, or ⏹ stop) — see
[Report events](invisible-editor.md#report-events-visibility-and-text). In the game the component's
sound cues play on each instance through the game's sound player, with its mute and SFX / music
volumes.

**Place a component inside another.** Library → **Components** lists every other component of the
project; drag one onto the canvas to place an instance of it (at the component's root, or inside a
part you are editing). A component that holds the open one, directly or through another, is left
out, since that would loop. The game draws nesting two components deep.

**Expose a placed component's params on this one.** Select a placed component: Properties →
**Component instance → Params** lists its params, and the values you set there belong to this
component, the same in every placement of it. To set one per placement instead, use the **⇡**
picker beside the param:

- **Expose on ‹this component› (new param ‹key›)** adds a param of the same kind to this component
  (it shows under Component variables). Its default is the value the piece shows now. The key is
  the piece's own (`lightAt`), or `lightAt_2`, `lightAt_3`… when that is taken, so five pieces get
  five params.
- **Take from ‹this component›'s** lists this component's params of the same kind: pick one to
  make several pieces share it, such as one `pieceArt` for every firecracker.

The row then shows `⇡ from ‹this component› · ‹key›` in place of its value. **×** stops it, and the
piece uses its own value again. The param stays on this component; remove it under Component
variables if nothing else uses it. On a screen, each placement of this component lists the exposed
params in its Params, and **This game's defaults** sets them per game. **🔥 Light order** sets an
exposed `lightAt` through its param's default. The pickers are disabled while you Inspect a version.

**A placed component's rig and flipbook picks.** Properties → **Rig (this placement)** works on a
placed component here as it does on a screen: its resting animation, **loop** and skin, the
animation for each button state with its ticks, and the signal that drives a cue. A pick belongs to
this component and is saved with it, the same in every placement of it. Before this, these rows
changed nothing on the Components side. `check-editor-panel-wiring` (run by `pnpm check:all`)
fails if the panel gains a per-placement row that either side does not connect.

**Expose a placed effect's parameters on this one.** Select a placed effect (an Invisible FX
effect, inside a part too): Properties → **Effect → Parameters** lists every parameter the effect
exposes, with a value for each. That value is the same in every placement of this component. The
**⇡** picker beside each one works as it does for a placed component's params:

- **Expose on ‹this component›** adds a param of the matching kind (a number, an on/off as a
  boolean, a colour as a colour) at the value the effect shows now, keyed by the parameter's id
  (`BeamAlpha`, then `BeamAlpha_2`…).
- **Take from ‹this component›'s** lists this component's params of the matching kind.

The row then shows `⇡ from ‹this component› · ‹key›`; **×** stops it and the effect uses its own
value again. On a screen, each placement of this component sets the param under its Params (so a
red pot and a blue pot can tint the same beam differently), and **This game's defaults** sets it
per game.

**State machine — where an input's value comes from.** Each bool or number input under
Component variables → **Inputs** has a **from** dropdown listing what it can follow in the game:
your flow's variables of a matching type (a bool input a bool variable, a number input an int or
float one), then every engine value (win amount, balance, a jackpot, an enhancement's state…), each
shown with its name. A bool input switches on at 1 and off at 0, and ignores any other number.
**In bonus** (`inBonus`) tells the base game from a bonus: 1 while free spins, a Hold and Win respin
board or a bonus mode is on screen, else 0, so a bool input following it is on for the bonus.
**(none — Flow sets it)** leaves it to Flow. **Custom…** opens a text box for a name the list does
not offer (a templated `enhancement.{kind}.state`, say); a saved name that is not in the list shows
there.

**State machine — a threshold per placement.** In Animate → **State machine**, a condition on a
number input can compare with a fixed **value** or with one of the component's number params, shown
as `{lightAt}`. Each placed instance then uses its own param, so one component lights at a different
point in every placement. The ops are `==` `!=` `<` `>` `<=` `>=`. Two or more instances of a
component with a `lightAt` param show **🔥 Light order: bottom → top** (in the editor bar, and in
Properties on a container holding them), which sets each one's `lightAt` from its height. Worked example: [build a pot from pieces](../guides/pot-from-pieces.md).

## Props (scenery with a collider)

A **prop** is scenery that the game places on every zone of one family, such as Salmons' bridges
and riverside trees. It carries its own collision. A bridge has a deck, two ramps, a snap band, a
hole in the water and optional solids. Any prop may also have **footprints**: solid boxes at the
foot of its pieces, such as a tree's trunk. The rules play that collision and the game draws the
art. You place a prop with
[Game Config → Zone art → Component](game-config.md). Design:
[arcade-prop-components](../design/arcade-prop-components.md).

To start one, use **⧉ Duplicate** on the built-in **Bridge (prop)** or **Tree (prop)** in the
Components list. The copy is your project's, and Zone art offers it (a tree on the `tree#` row:
with one chosen, Salmons' levels grow their riverside trees as zones, each trunk solid). Or open any component and use **Make a prop** (the
**＋** on the **Prop** card).

### The Prop card

The **Prop** card is in Properties, under **Component variables**. Hover its ⓘ for what it is.
On a component that is not a prop, the card says "Not a prop" and its **＋** makes it one. That
adds a bridge with today's collider, the zone params (`length`, `height`, `zone`), the scope by
zone, and the three engine inputs. The bin stops the component being a prop; its params and
inputs stay.

| Field                                   | What it sets                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Zone kind**                           | The kind of zone it stands on: `bridge` or `tree`. A tree shows only the rows below that every prop has (Preview length, Characters, Footprints), and its own Forest clear. Making a tree a bridge gives it today's deck.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Preview length** / **Preview height** | The zone the stage previews it on, in whole cells. Editor only; never shipped.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Snap**                                | Cells either side of the deck's row within which a character is put on the deck (at most 1).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Near ramp** / **Far ramp**            | Cells each slope runs onto its bank. **param** makes it a param of the component (`nearRamp` / `farRamp`, made at the value shown). Unticked, it is a number again and the param goes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Height**                              | The deck's height in cells. **param** (on by default) follows the zone's height from the level; the value here is the preview's.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Hole**                                | Where the water opens under it: the deck and its ramps, the deck only, or none.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Side exit**                           | The owner's switch, off by default. On, a character walking across the deck's row steps off its side, unless a solid stops it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Solid N**                             | A solid's box in the deck's cells (x, y, w, h). It stops a character from every side, or from one side only. The bin removes it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Characters**                          | Who the prop carries (a bridge) or who its footprints stop, as character ids separated by commas (`bear, fisherman, salmon`). Empty: the zone kind's own (a bridge's fisherman, a tree's bear and fisherman). Adding an id here is how a new character kind collides with the prop.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Footprints**                          | The **＋** adds a solid box at the foot of a piece (a root child): its piece, then x, y, w, h in cells from the middle of the cell the piece stands on, then its own characters (empty: the card's). A piece on every cell (a repeater) gets one box per cell. A prop holds at most 4; the bin removes one. A footprint stops a character's feet (half a cell square at where it stands), not its whole body, so a trunk does not stop one walking past it on the next row. A piece with a footprint sorts among the characters at its own foot, so one coming from the front stays in front. On a tree, **⤢ Fit to picture** sizes the first footprint to the trunk of the project's Trees pictures (Game Config → Zone art → Scenery → Trees, every variant): how wide the opaque pixels are just above their lowest row, as drawn at the row's Scale. With several pictures it takes the median, and a line under the row lists each picture's size (and any held to the 0.16–2 cell bounds, as wide as the picture, or with its trunk off the foot). The box stays a ground square centred on the tree's foot, never the picture's outline. A picture standing on its own patch of grass measures the patch: crop it out, or set the box by hand. Undo takes it back. The button is off, with its tooltip saying why, when the project has no Trees picture. |
| **Forest clear**                        | A tree only (ⓘ). The grass cells before the forest's edge that no tree grows on, 0 to 4; 1 when unset. Keeps a trunk from standing right in front of the forest wall.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

The card lists every problem with the collider in an amber box, live: a ramp of 0, a deck that
does not span its zone, a bad solid, a footprint on no piece. A collider with a problem cannot be played; Zone art then
warns and the family plays today's bridge.

### The prop view

On a prop, the editor bar shows **Prop view**, **Collider** and **Show a character**.

- **Prop view** (on by default) draws the prop on its preview zone, piece by piece as the game
  draws it, on Salmons' mirrored isometric ground. Turn it off to see the component's nodes and
  arrange them.
- **Collider** draws a bridge's collision on the ground under the prop (footprints are not drawn
  on the stage yet; set them on the card):
  - the deck (green);
  - the ramps (amber, dashed);
  - the snap band (blue, dotted);
  - the hole (pale blue);
  - the solids (red).

  Drag a ramp's white handle along the row to set its length in whole cells. Drag the middle
  handle across the row to set the snap. **＋ Solid**, then a drag on the ground, draws a solid.
  Click a solid to select it, drag it to move it, or drag a corner to resize it. A prop holds at
  most 8 solids. At 8, **＋ Solid** is greyed out, with an InfoTip beside it saying why: a room
  sends its colliders to every player, so they are kept short. A collider past the cap (pasted, or
  saved by an older launcher) is refused at save, and Game Config's save warns of it and plays
  today's bridge.

- **Show a character** drops a stand-in fisherman. Drag him under, onto and over the prop. The
  bridge rule lifts him onto the deck and its ramps, the same rule the room plays. The corner reads
  **occupied N** and how many cells up he stands.

The prop view also shows in **Animate** beside the **State machine** tab. There the stand-in
drives the open component's own `occupied` input and fires `stepOn` / `stepOff` as he steps on and
off, so the preview steps its states. The seed bridge's machines are on its pieces (the water's
sway, the deck's dip), not on the prop itself. Open a piece to preview its machine with
**Preview inputs**.

### Depth, and the pieces

A prop's root children are its **pieces**:

- a count-mode repeater gives one piece per cell of the zone, with the cell's `index`;
- a component instance gives one piece at its **Cell**.

Select a node to set its **Depth** card:

- **Band**: _On the water_, _Behind characters_, _Sorted with characters_ or _Over characters_.
  Empty takes the parent's band.
- **Z offset**: for _Behind_ and _Sorted_. Empty is 1100 sorted (the deck's) or 0 behind.
- **Stands at**: for a component instance at the root, _its cell_, _the near ramp's foot_ or
  _the far ramp's foot_. A piece at a ramp's foot gets the ramp's length as its `run` param, so it
  follows the collider: drag the near ramp to 3 and the seed's near slope draws 3 cells long, in
  the game and in the prop view. The seed's two slopes stand at their ramps' feet.
- **Cell**: for a component instance at the root that stands at its cell. A number (`-2`), or a
  param plus cells (`length+1`).

The Outline shows each node's band as a chip. The chip is dim when the band is inherited.

### Inputs

On a prop, `occupied`, `stepOn` and `stepOff` show in **Inputs** with an **engine** badge and no
✎ or ×. The game sets them from the room, so their id and kind are locked.

### What a piece can be drawn with

The seed draws its pieces with **PropGraphic** nodes: polygons, rectangles and lines with a fill
and a stroke. A PropGraphic node is edited as data; there is no shape tool. To paint the bridge
with your own art, **⧉ Duplicate** a piece (**Bridge water**, **Bridge pillar**, a **Bridge deck**
cell, **Bridge slope**). Replace its nodes with sprites from your atlases, or clips, and point your
prop's repeater or slope at the copy.

| Band                                        | Node kinds the game draws                                                                                                                                                                                                                                                                                        |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| _On the water_, _Behind characters_         | PropGraphic, **sprite** (an atlas region, or the image param its frame is bound to) and **flipbook** (the clip, played at its rate). Each has its anchor, size, scale, rotation, alpha and tint, and may sit in a container. The river draws these into its own layers, so other node kinds are not drawn there. |
| _Sorted with characters_, _Over characters_ | Any node a component can hold: each piece is a real component instance among the players.                                                                                                                                                                                                                        |

Each band keeps its depth, and its state machine's visibility keys and looping keys still play. The
node canvas and the prop view draw sprites and clips too; the prop view shows a clip's first frame.
The art a piece names ships with the game: its sheets, its clips.

## Win Overlay — per-tier presentation

The built-in **Win Overlay** (`win`) component owns the big-win **presentation**,
split from the **structure** the `/config` **Big win tiers** panel owns (count / name
/ threshold / escalation — see [the Game Config guide](./game-config.md)). Its
Properties panel is **generated from the active game config's big tiers**: one
collapsible group **per tier, keyed by the tier's alias**, so authoring `big` / `mega`
/ `max` in `/config` yields exactly those three presentation groups (an un-authored
project shows the built-in default tiers). Each group has:

- a **rig bundle** picker (the tier's art);
- **intro / idle / outro** dropdowns of that rig's animations (no blind typing —
  when a tier's rig is unset the dropdowns list the base `winSpine` bundle's
  animations);
- a **duration** (ms) and **sfx** / **bgm** dropdowns of the game's real sounds (BGM lists the
  `bgm_*` music beds, SFX lists the one-shot cues). Empty ⇒ the config/coded sound.

Above the per-tier groups sit the base params (`winSpine` big-win bundle, count
`slotName`, coin-fountain toggle) and a shared **Animations (all tiers)** group that
applies to every tier unless a per-tier group overrides it.

**Live preview:** focusing a tier's rig or intro/idle/outro dropdown previews that bundle
playing that animation on the canvas (a rig field previews the bundle's idle), so the pick
is WYSIWYG. It's preview-only — nothing is written until you actually change a value.

**Resolution / fallback** (per field): the per-tier value ?? the shared set ?? the
config/coded tier's own value (`spineKey` / `animation` / `durationMs` / `sound`).
Every per-tier field is empty by default, so an un-authored Win Overlay renders
byte-identically to the built-in table. The animation + rig are consumed inside the
overlay; the duration + sound are bridged to the out-of-tree consumers (the win gate's
hold time and the win-level sound cues) at boot.

## Skin a coded part

Some built-ins draw a **coded part**: the game draws it, and the canvas shows a grey stand-in box.
The Hold and Win **Pot Meter**, **Respin Counter**, **Jackpot Tile**, **Total Win Bar**, **Letter
Tile**, **Wheel** and **Cell Tile** have parts you can skin.

The Pot takes two ways, which you can use together.

**1. Pick art on the placed pot.** Select a Pot Meter instance in the Scene Editor. Its
**Pot art** group sets that one pot's look, so red, blue and green can each have their own art:

- **pot**: the pot body.
- **fill**: revealed by the meter's level. **fill grows towards** picks the edge it grows to:
  **up** for liquid rising in a pot, **right** for a bar.
- **frame**: drawn over the fill.
- **pot from size stage 1–3**: the body from that size stage on. A stage with no image keeps the
  one below it.
- **width / height**: a box for every layer. Blank means each image's own size.

Any pot image replaces the coded bar as a whole. The **Label** group shows or hides the level
(`RED 3/12`) and what a full pot activates, and sets their font, colour and size. The **Motion**
group sets the growth per size stage (0 = none) and the pulse when the pot fills (1 = none). Tick
**pulse on every coin collected too** to play the same pulse as each coin lands in the pot. It is
off by default. With nothing set, the pot draws exactly the coded bar. The canvas shows the art, with the fill drawn
part-full so you can see which way it grows. The labels and the size stages show only in the game.

**2. Put your own nodes inside the part.** Create a component of type **Pot Meter (Hold and Win)**,
a copy of the Pot Meter for this project. Click **Edit inside Pot ›** in the editor bar. The canvas,
Outline and Library now work on the part's own nodes. Drop a rig, an effect, sprites, text or
another component (Library → **Components**) there, at positions relative to the pot's centre. In the game, your nodes replace the coded bar and
both labels. Any art picked on the instance still draws under them. The part keeps its behaviour:

- It follows its meter's level.
- It grows at each size stage and pulses when the pot fills (and on every coin, if ticked).
- The specials still fly into it.
- It still counts as that meter's pot, so the game does not draw its own pot for that meter.

You can also delete the **Pot** part and draw the pot entirely with your own nodes. The
component still counts as that meter's pot, and the specials fly to the centre of your nodes. It
no longer grows or pulses on its own. To make your nodes follow the level, use
[Bind to value](#3b-drive-a-node-from-a-number-bind-to-value) on `meter.{meter}.level`.

**↩ Back to …** returns to the component. Save it, then in the Scene Editor select each Pot Meter
on the **Pots** screen and switch its **component** to yours in Properties. It keeps its position
and its **meter** param.
Do not skin the built-in **Pot Meter** itself: saving it writes the shared library (see
[Traps](#traps)).

**The Respin Counter.** Its frame, caption and value sit inside its **Counter** part. Create a
component of type **Respin Counter (Hold and Win)** and click **Edit inside Counter ›** to restyle
them, or add your own nodes there. The part keeps its behaviour:

- The "+N" of an add-respins special flies to it.
- It counts as the respin counter, so the game does not draw its own.
- It pulses on every reset and "+N" when you set **pulseScale** on the instance (the game's own
  counter uses 1.35). The default, 1, keeps it still, as it always was.

Delete everything inside the part and it draws the game's own counter look, "RESPINS 3" with the
active modifiers under it, at your position. On the **Respin counter** screen, switch the Respin
Counter's **component** to yours.

**The Jackpot Tile and Bar.** A tile's frame, caption and value sit inside its **Tile** part.
Create a **Jackpot Tile (Hold and Win)** and click **Edit inside Tile ›** to restyle them or add
your own nodes. The part pulses the tile when its own tier is won, if you set **winPulseScale** on
the placement; the default, 1, keeps it still. Its tier comes from **source**: `jackpot.grand`
pulses on a GRAND jackpot win, `platformJackpot.grand` on the platform's.

The bar is four tiles. Create a **Jackpot Bar (Hold and Win)** to skin it:

- Add your own frame around the tiles.
- Restyle each tile on its placement (frame image, label, colours).
- To use your own tile, select a tile and switch its **component** to your Jackpot Tile copy.

On the **Jackpot bar** screen, switch the Jackpot Bar's **component** to yours.

**The Total Win Bar.** Its frame, caption and value sit inside its **Bar** part. Create a **Total
Win Bar (Hold and Win)** and click **Edit inside Bar ›** to restyle them or add your own nodes. Two
settings on the placement, both off by default:

- **catchesCoins** — the feature end's coins, and a swept Grand column's, fly into this bar instead
  of the win meter. While the bar is hidden they still fly to the win meter.
- **landPulseScale** — the bar pulses on each coin that lands (1 = still).

On the **Total win bar** screen, switch the Total Win Bar's **component** to yours.

**The Letters Strip and the Letter Tile.** The strip draws Grand's letters, one per reel. To skin
them, create a **Letter Tile (Hold and Win)** and click **Edit inside Letter ›**. Inside sit the
art and the letter for each state:

- **Dim and lit art.** Pick them as the **default** of **tileImage** and **litTileImage** under
  **Variables in use**. The strip creates each tile itself, so there is no placed tile to set them
  on.
- **Dim and lit letter**, styled like the game's own letters.

Each node shows while its letter is dim or lit, through a [Bind to
value](#3b-drive-a-node-from-a-number-bind-to-value) on **Letter lit** (`letter.{reel}.lit`).
Give your own nodes the same binding. The part pulses the tile as its letter lights
(**pulseScale**). A cue on **Letter lit** inside the tile plays on that letter only.

Then create a **Letters Strip (Hold and Win)**, or select the strip on the **Letters** screen, and
set its **tile** to your Letter Tile. Every letter then draws as your tile. Blank keeps the game's
own letters. Swap the strip's **component** to your copy if you made one.

**The Wheel.** It works like the Pot: art on the placement, nodes inside its part, or both. Pick
the art in the **Wheel art** group of the placed Wheel's Properties:

- **faceImage** turns with the spin, in place of the coloured segments.
- **rimImage** stays put over the face.
- **pointerImage** stays put at the top. Its bottom edge is the tip that points at the prize.
- **artSize** sizes the face and the rim. Blank, they fill the wheel (twice its **radius**), which
  keeps them lined up with the prize labels.

Create a **Wheel (Hold and Win)** and click **Edit inside Wheel ›**. Nodes inside turn with the
face, in place of the coloured segments. They draw over the face and under the rim. Place them
relative to the wheel's centre. The canvas shows them still; only the game turns them.

The prize labels come from the Game Config and the outline from the server's result, so they stay
the game's. Switch them off with **showLabels** and **showLanded**, or restyle the labels in the
**Labels** group. Decoration that should not turn, such as lights or a stand, goes beside the part
in the component, not inside it. A cue on **Wheel — spin** or **Wheel — land** can drive it. On
the **Wheel** screen, switch the Wheel's **component** to yours.

**The Respin Cell Tiles and the Cell Tile.** The Respin Cell Tiles draw a tile under every respin
cell. To skin them, create a **Cell Tile (Hold and Win)** and click **Edit inside Cell ›**. Inside
sit the cell's tile and a **held** overlay, on one cell's box (120 square, centred). The game fits
the box to every cell, shrunk by the **gap**.

- **Tile and held art.** Pick them as the **default** of **tileImage** and **heldImage** under
  **Variables in use**. The board creates each tile itself, so there is no placed tile to set them
  on.
- **Held.** The overlay shows while a coin holds the cell, through a [Bind to
  value](#3b-drive-a-node-from-a-number-bind-to-value) on **held**. Give your own nodes the same
  binding to show them only on a held cell.
- **Pulse.** The part pulses the tile when a coin lands on its cell (**landPulseScale**; 1, the
  default, keeps it still).

A cue on **Coins land** inside the tile plays on every tile, not just the landed cell's, because one
landing can fill several cells. Use **held** for what a single cell shows.

Then create a **Respin Cell Tiles (Hold and Win)**, or select the tiles on the **Respin board**
screen, and set its **tile** to your Cell Tile. Every cell then draws on your tile. Blank keeps the
**tileImage**. The **gap** still applies. Selecting the tiles on a screen previews the
**tileImage**, not your Cell Tile; see it by opening the Cell Tile, or in the game. A Respin Cell Tiles
placed inside a Cell Tile does nothing.

**The Line Overlay.** A coin board's paying lines are drawn by the game on the board's own cells,
so the **Line Overlay**'s coded **Lines** part has nothing to put art inside. Restyle the lines with
its params instead (on the placed instance, or as the defaults of your copy): **lineWidth**,
**lineAlpha**, **lineColor** (one colour for every line; blank keeps each line's payline colour),
**showTabs**, **tabScale** and **tabTextFill**. To draw the lines yourself, create a **Line Overlay
(Hold and Win coin board)** copy, delete its **Lines** part and add your own nodes: the game then
draws no lines of its own while your copy is on screen. Nodes you add **inside** the Lines part draw
where the instance is placed, not on the board.

## Foil Card, Foil Pack and Foil Light

Three built-in components: a 3D trading card, a sealed foil pack, and the rays and halo to stand
behind either. They play nothing by
themselves: make your own copy (**⧉ Duplicate**), select its **Card**, **Pack** or **Light** node and animate
it in **Animate**, with timelines and a state machine, as any other node.

Beside position, scale, rotation and alpha, the timeline offers these on the node:

| On the card              | What it does                                                      |
| ------------------------ | ----------------------------------------------------------------- |
| `flip`                   | turns the card over, in degrees: 0 is the face, 180 the back      |
| `tiltX`, `tiltY`, `lift` | lean it, turn it a little, bring it closer                        |
| `follow`                 | how much it leans toward the pointer, or as the phone is tilted   |
| `tint`, `glow`           | colour the back, light its rim (the colours are component params) |
| `foil`, `glare`          | how strongly the foil shows, and the highlight that moves over it |

| On the pack                        | What it does                                                               |
| ---------------------------------- | -------------------------------------------------------------------------- |
| `tiltX`, `tiltY`, `lift`, `follow` | as on the card                                                             |
| `guide`                            | the dotted line to slice along                                             |
| `sliceAt`, `sliceBy`               | a slice the player drags: where it starts, and how far it runs either way  |
| `cut`                              | how far the cut has run; it finishes a dragged slice from where it stopped |
| `tear`, `light`                    | the strip flying off, and the light pouring out                            |

On the light: `strength` and `reach` (how bright the rays are, how far they run) and `halo` (the soft
glow in the middle). Its colour and size are component params.

**A pack with no wrapper art prints itself**, in its **light colour** with the **printed name**, **price**
and **line** you give it; **print the mystery wrapper** draws the question-mark one. Pick a **wrapper
art** picture to replace it. A card with no face art shows its name, and **how strong its foil is** (0
to 1) dims the foil of a plain card.

**Light from inside** gives the opening its own colour, such as a rarity's; unset, it is the light
colour. **Packs fanned out** (1 to 10) draws that many of the same pack, cut, torn and lit as one: the
first upright in front, each one behind turned a little further to the left so all can be counted. They
stand as large as **room for several** lets them, with a room of its own for portrait.
**Cards standing out of each pack once it is torn** shows the tops of that many card backs in the
opening, with **back of the cards inside** as their picture; a pack game feeds both.

**A pack the player tears.** Give the component two number inputs, one for where the slice starts and
one for how far it runs. On a rect over the pack add two listeners: on **down**, **set input from
pointer** _place, across_, from the pack's left edge to its right edge in pixels; on **drag**, the
same with _dragged, across_, from 0 to the pack's width. Bind the pack's `sliceAt` and `sliceBy` to
them, and let the state machine move on when the second passes 0.8 or −0.8. The starter's **Pack**
component of a pack project is built this way.

`follow` shows in the game only: the stage does not lean toward your mouse while you edit.

**Bind to value** drives the same ones. The art, sizes, foil style and colours are the component's
params, so each placement can differ. The stage shows the game's own card and pack. Nodes placed
inside the **Card** or **Pack** node are not drawn: put a name or a value beside it in the component.

## The Prize Wheel

The **Prize Wheel** is the coded wheel built from nodes you can edit. New Hold and Win games place
it on their **Wheel** screen. Its **Wheel** part spins what is inside it and lands it on the
server's prize. Inside, in drawing order:

- **Segments**: a **Repeat (count)**, direction **radial**, of **Wheel Segment**s, one per prize
  (**count from** `wheelPrizes`). A segment is a wedge in each of nine looks, one per kind of
  prize, each shown by **Bind to value** on `wheel.prize.{index}.look`: 0 / 1 a prize on the 1st,
  3rd… / 2nd, 4th… segment, 2 / 3 a coin boost on the same, 4 MINI, 5 MINOR, 6 MAJOR, 7 GRAND, 8
  any other jackpot. Recolour a look, or hide its wedge and put art in its place.
- **Rim** and **Hub**: two gold circles (rects with a corner radius of half their size).
- **Labels**: a ring of **Wheel Label**s. Each reads its prize's text (**source**
  `wheel.prize.{index}.label`), 58% of the way out and turned with its segment. Restyle the text in
  the Wheel Label.
- **Landed**: a ring of **Wheel Landed** outlines, each shown on `wheel.prize.{index}.landed` once
  the wheel stops on its segment.

The **Pointer** sits beside the part, so it does not turn. It is a triangle rect shown on
`wheelPrizes` (while a wheel is up). To change the wheel, open a copy of the Prize Wheel (or of a
segment, label or outline), edit it and save. Then point the **Wheel** screen's instance, or the
ring's **segment**, at your copy.

## The Locked Cell

The **Locked Cell** is the plate an expanding respin board shows on each cell of a row that has not
opened yet: a **Plate** rect (black at 0.55, rounded, ringed white) and a **Text** reading LOCKED.
New Hold and Win games draw every locked cell as it: their **Locked rows** screen's Locked Row has
**lockedComponent** set to Locked Cell. It is drawn on one cell's box, 120 square around its
centre, and the board fits it to each cell. To change the plate, open a copy of the Locked Cell,
edit it and save, then set the Locked Row's **lockedComponent** to your copy.

## Line Multiple, Inactive Cell and Flight Label

Three more pieces the game stamps where it needs them, each placed once by a component of the same
name in the plural (**Line Multiples**, **Inactive Cells**, **Flight Labels**) whose **component**
picks what each one draws as. Blank, or nothing placed, keeps the game's own look.

- **Line Multiple**: the gold "×3" a coin board puts on a held coin's corner, a **Text** whose text
  is its `mark` param. It sits at the top right of one cell's box, 120 square.
- **Inactive Cell**: a coin board's cell that no active line crosses, a **Fill** rect 120 square
  whose colour is its `color` param and opacity its `alpha` param. The game feeds both from Game
  Config → Coin board → the inactive overlay, and fits the rect to each cell.
- **Flight Label**: the "+2" an add-respins special carries to the counter, a white **Text** with a
  black outline, centred on the flight's head, whose text is its `label` param.

New Hold and Win games place the three, each on its own screen. To change one, open a copy, edit
it and save, then point the placer's **component** at your copy.

## The Lines Selector

A coin board whose player picks the lines shows a **Lines** panel by the bet: − / the lines played
/ +. A new coin board draws it as a **Lines Selector** on its **Lines selector** screen, plain nodes
with the built-in look:

- **Panel**: a black rect, 200 × 135, rounded 35.
- **Caption**: "Lines", white proxima-nova 45, hung from its top centre (the component's origin).
- **Fewer** and **More**: two **Lines Step** instances, 63 either side, 67.5 down. Each one's
  **action** (`linesFewer`, `linesMore`) is what a press does, and its **label** is its sign (−, +).
  The whole step is the button.
- **Lines**: a **Text Box** on the `coinBoardLines` source (Lines Played), between the two.

A **Lines Step** has two looks, **On** and **Off**: a 50-square rect rounded 15 (dark grey, or a
lighter grey when off), a white 3 px border (at 0.8, or 0.3 when off) and the sign (at 1, or 0.4
when off). **Off** shows while the game greys the step out: a round is in play, or there is no
count further that way. Restyle either look in a copy, or put your art in it.

To change the panel, open a copy of the Lines Selector, edit it and save, then switch the screen's
instance to your copy. The game draws its own panel only while no Lines Selector is on screen.

## Traps

- **You edited a built-in or shared component and the other games did not change.** Save
  stored it as this project's copy (the pill says _"Saved as this project's copy"_), so only this
  game uses your edit. That is what lets a copy place this project's own rigs and art. To change
  it everywhere, use **Promote to shared**; a shared component may not place one project's rigs,
  so promote the rig in **/admin → rigs** first. To vary a shared component per game without a
  copy, use [This game's defaults](#4-set-this-games-defaults).
- **A project copy stops following the shared component.** Later changes to the shared or
  built-in one (an engine update, someone's promote) do not reach this game while its copy
  exists. To go back, delete the project component; the shared one returns on reload. Saving a
  shared component you have not changed makes no copy. The one exception is a built-in's new
  options, which a copy still gets: see [Copy of](#copy-of-what-a-copy-follows).
- **Your copy of a built-in is missing an option the built-in has** (a HUD Readout copy with no
  auto-fit). Open the copy and use **Follow ‹name›** in the **Copy of** card, then save.
- **Save failed.** The pill shows the server's reason in full; fix what it names and save again.
  Nothing is written by a refused save.
- **You added a live game value with + Add variable, and the game still shows the placeholder.**
  Adding a live value only _declares_ it; nothing feeds a hand-built component by that name. The
  only live feed is a **source** param, which the built-in **Text Box** carries. Place a Text Box
  in the Scene Editor, pick its **live value source**, and remove the unused variable.
- **A placed instance has no Tap to continue section.** Tap to continue (and On loaded) are offered
  only on instances of an **Overlay** component, and a component's category is chosen once, when
  you create it — a Button is always UI. Create it as **Blank** with category **Overlay**.
- **An instance control does nothing.** The node it should drive isn't bound — see the note at the
  end of [Bind the engine variables](#3-bind-the-engine-variables).
- **A value-bound node never moves in the game.** Its source isn't registered there. A pot source
  needs a meter with that id in the project's Game Config, and the Hold and Win sources exist only in
  a Hold and Win game. Check the instance's `meter` param, or pick the source from the list rather
  than typing it.
- **A Fill binding shows the whole sprite in the game.** The fill is measured from the art's size,
  so it waits until the art has loaded. A cover node (a full-bleed background) never fills.

## Known limitations / TODOs

- **The collider overlay is drawn on the ground,** under the raised deck.
- **The prop view previews Salmons only:** its mirrored projection, its 48 px cell and a fisherman
  stand-in. A prop of another zone kind would need its own.

These reflect the registered editor design (`docs/design/invisible-editor.md`
§8.5–§8.10) and the current build:

- **Placements follow the latest version (since 2026-12-03).** Saving bumps the `version`
  on a changed def and keeps every historical version as the component's history, but no
  placement pins one: every instance, top-level or nested, draws the latest def in the
  editor, the bake and the game. An older doc's `componentVersion` on a placement is
  ignored and dropped by the Scene Editor's next save. The version browser (§5) is
  read-only: there is no "restore to this version" action yet (restoring would just be a
  normal save of the inspected def, which bumps a new version on top — deliberately left
  out so browsing stays purely non-destructive).
- **Nesting depth is capped at 4.** Components-inside-components expand to
  `MAX_COMPONENT_DEPTH = 4` (`engine-layout` `registerComponents.ts`), enough for a
  reel frame that holds a row of dials, each with a Dial Roll in its art (frame → row → dial → roll). Every
  renderer applies it with a transitive cycle guard (`ComponentInstance.svelte`); beyond that,
  expansion stops rather than recursing. The stage counts the open component as one level, as
  the game does once it is placed, so it cuts at the same place the Scene Editor and the game
  do. Editing in place follows the same cap: a component nested deeper than the game draws is
  not opened from its parent.
- **Unsaved drafts are in-memory only.** A never-saved component exists only as the
  open draft; leaving it discards it (you are warned first). There is no autosave. **This game's
  defaults** (§4) are a second file: **Save component** writes them too, _Save for this game_
  writes them alone, and leaving with them unsaved warns the same way.
- **A shipped game only picks up new defaults on its next publish.** Both editor
  canvases resolve the sidecar live, but a built game reads the defaults baked into
  its bundle — so re-publish (or re-bake) the game after changing them.
- **Save writes to this project; promote-to-shared is exposed.** The primary **Save
  component** writes the component to the project: a project component in place, a shared or
  built-in one as the project's copy under the same id (which shadows the shared one here). With
  no project open, a shared component still saves to the shared library. A separate
  **Promote to shared** button — gated on the `componentPublish` capability (admin-only by default, grantable per role in
  `/admin`) — writes a `scope:'shared'` snapshot to the `_shared/editor-components/`
  library. Creating a component straight into the shared library (no project copy), and a
  promote-from-the-Library-row affordance for components you are not currently editing,
  are not built yet.
