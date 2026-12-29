# Invisible Game Config

Author **what a game plays** — its symbol dictionary and payouts, paylines, grid,
bet modes, win model and RTP. This is the frontend's **contract with the math**, not
the math itself: the server stays the authority on outcomes; this doc tells the
client what to draw and what to expect.

- **Where it runs:** Cloud (the launcher itself, Railway).
- **Access:** sign in at `app.invisiblewall.org`, then open `/config` (granted to
  `developer`, `artist` and `pipelineTester` by default; `admin` always).
- **Scope:** per **active project** (use the project selector on the launcher home).
  Each project has its own config.

## Why this exists

Every online project used to run one shared sample config — the same symbols, the
same 20 paylines, the same strips — because that config was compiled into the shared
engine bundle. Nothing a project authored could change it. That's what let a wild
symbol roll past the reels in a game whose math never deals one: the sample said the
game had a wild, and no project could say otherwise.

This tool is how a project says otherwise. Save a config here and the game runs
**yours** instead of the sample. Author nothing and the game is byte-identical to
before — an un-authored project still runs the compiled template.

## The panels

Every panel is a card with a **chevron** before its title: click either to fold it to its
header. Hover the title (or the **ⓘ** beside it) for what the panel is for — the descriptions
live in that tooltip, not on the page. Inside a panel, an **ⓘ** (often with a short label such as
_Stepped boards_ or _Swap styles_) does the same for one control. Text that reports the config's
current state — a warning, a "cannot use" note — stays on the page. The fold is remembered in this browser (for every project) and never saved to the config.
Respin and spins modes inside **Bonus modes** fold the same way, and a **bin** icon on a card's
header removes it (it always asks first).

- **Partner RGS** — read-only: which game on a partner's RGS the project's ▶ Partner buttons play
  it as (**Partner**, **Partner game ID**, **Delivery alias**, **Player**), or _Not set_. It is set
  with **Partner…** on the project's Game Maker card (**Edit in Game Maker →**), is not part of the
  saved config, and applies on the next launch without a Publish. A game that cannot be launched on
  a partner (free play, or not a slot) says why under it. Shown only when the launcher has a partner
  configured (`PARTNER_RGS`) or the project has one set.
- **Return to player** — the declared RTP. The Game Maker card renders it as the
  game's `97% RTP` chip, and the in-game info page's rules add an **RTP — 97.00%**
  rule — but only where the operator allows RTP display (`showTheoreticalPayback`);
  everywhere else it is left out. The rules' **MAX WIN** heading also states the cap
  (**MAX WIN — 5,000× BET**), taken from the base bet mode's _Max win ×_ — so set the
  real cap there. (A _provider / game name / game ID_ trio used to
  sit here too, under an **Identity** heading. Nothing on this stack read them — the
  info page renders from `infoManifest`, the RGS handshake sends none of them, and
  the on-screen title comes from the launcher's **project name** — so they asked for
  values that changed nothing and were removed. They remain in the config document
  itself, for a future Stake-RGS path.)
- **Currency symbol** — where every amount in the game prints its currency symbol: **Right of the
  amount** (`1.00 €`, the default), **Left of the amount** (`€1.00`) or **Not shown** (`1.00`). It
  covers the balance, bet, wins, buy prices, coin values, jackpots and the info page, in every
  language. The bet-menu tiles never print a symbol. A partner page that sends its own
  `currencyFormat` keeps that format. Publish to change an online game. Shown for every game played
  with money (not a free-play match-3, arcade or card game).
- **Grid** — reel count and visible rows, **per reel**. This is the board's size
  everywhere: the game renders this many reels and rows, the Scene Editor draws its
  preview at this size, and a dev game's mock RGS deals it. Changing the reel count
  re-shapes the row list but leaves paylines alone — mismatches surface as errors
  rather than silently trimming your work. Widening fills the new reels for you; after a shrink,
  _Strips or paylines don't match the N-reel grid_ shows with a **Match grid** button that cuts
  them down. A spins mode on a grid of its own (see _Bonus modes_) is measured against its own
  grid: its strips are never grown or cut to the base grid, and **Match grid** cycles or cuts them
  to its own.

  Give the reels **different row counts** for a **stepped board** — a `3/4/5/4/3`
  diamond, a `2/3/4/5/6` ramp. Each column then draws, and is dealt, at its own
  height. A **Short column sits** control appears once the heights differ:
  _Centred_ (the classic diamond — a 4-row reel beside a 5-row one sits half a cell
  down), _Top-aligned_, or _Bottom-aligned_ (a pyramid standing on a flat floor).
  Only the reels shorter than the tallest move.

  A stepped board composes with everything else the board can do — it can
  **cascade** (tumble), and it can carry a board **perspective** authored on its
  reel-grid node. See [stepped grids](../design/stepped-grid.md).

- **Bet modes** — each entry in the bet selector / buy-bonus menu, edited as a
  per-mode card: the **math** (cost, feature, buy-bonus, RTP, max win) plus the
  **presentation** (kind, menu order, and the copy the card shows). See _Bet
  modes: math + presentation_ below.
- **Coin board** — on a Hold and Win project: whether the base game is a **lines game** or the
  **coin board only**, and, for the coin board, which lines pay, how the coins pay, the trigger
  per line choice and the overlay over the cells that do not pay. See _Coin board_ below.
- **Coin overlay** — on every project, whatever its kind: an option the base game switches
  on. Its style, the pots and drops, what lands in the base game, and the **triggers** that
  start a bonus. See _Coin overlay_ below.
- **Bonus modes** — the games a bonus switches into: the reels modes (free spins…) with what
  starts each, one card per **respin mode** (a Hold and Win game of its own) with its rules, and
  one panel per **spins mode** (N spins of a game on its own strips). See _Bonus modes_ below.
- **Symbols** — the symbol **dictionary**: properties and paytable per symbol
  (`count:multiplier` pairs, e.g. `5:20, 4:10, 3:5`). Each row carries an
  **in play** / **unused** badge (see _The strips are the gate_ below); a pots
  overlay's coins are listed apart, under **Coins**. A **scatter** symbol's
  paytable is its scatter pay — × the total bet, anywhere on the board, never a
  line. Left empty it
  pays the default `3:2 4:20 5:200`, which the row's paytable box shows as its
  placeholder. **Import paytable from server** fills the paytable from what the
  game's server actually pays — see _Importing the paytable from the server_ below.
  **Import from a pasted capture**, beside it, does the same from a partner's server
  the launcher can't reach — see _Importing from a pasted capture_. Once a capture is
  kept, a line under the buttons reads _Partner reference: captured from <source> on
  <date> — matches_ (or _N rows differ_) with a **Forget it** link.
- **Coins** — on a project whose coin overlay has pots: the overlay's coins (its pot tokens), in
  pot order, each with the pot(s) it fills and its special properties. No **in play** /
  **unused** badge: the overlay decides whether a coin is used (see _The strips are the
  gate_ below). A coin pays nothing, so a line paytable left on one shows **Drop line
  pays**.
- **How wins are decided** — the **win model**: whether this game pays by **lines**,
  **ways**, **cluster** or **scatter**, plus that model's own settings (ways: which
  direction and the fewest reels; cluster: fewest cells and how they connect;
  scatter: fewest symbols). This is what makes a project a ways game rather than a
  lines one. See _Making a ways game_ below. The same panel carries **Winners
  tumble** — see _Tumbling (cascade)_ below.
- **Free spins** — whether the game has free spins at all, what triggers them
  (which symbol, how many) and how many spins they award. Shown for every kind but
  Hold and Win (no free spins); a Book-of game always triggers on its book. See
  _Free spins_ below.
- **Expanding wilds** and **Growing wild** — wilds that change the board when they land,
  before any win is counted. Shown on a lines game that does not tumble. See _Expanding wilds
  and the growing wild_ below.
- **Reel behaviour** — how a round **arrives** on the board: whether the reels roll
  at all, and if not, how the new symbols get there. See _Reel behaviour_ below.
- **Game modes** — every mode's board and presentation (base game, free spins, respin
  modes, your own). See _Game modes_ below.
- **Sounds** — moved to [Invisible Sound](sound.md). The panel here is a pointer.
- **Paylines** — a visual grid, one cell per reel per line, showing the **live server
  (RGS) line set** the game actually deals at runtime — **auto-loaded** when the page
  opens (best-effort; falls back to the saved config if the RGS is unreachable).
  **Read-only** shape; the one thing you _do_ author is the per-line **colour** swatch
  (see _Server-defined paylines_ below).
- **Big win tiers** — the big-win celebrations the game plays, as an ordered list.
  See _Big win tiers_ below. Leave it empty to keep the game's built-in tiers.
- **Testing** — aids for playing the game on the Invisible Test Server. See _Testing: win
  chance_ below.

## Game family: match-3, arcade and card

Every project so far is a **slot**, and a slot project's page is exactly as described above: it
has no family control at all. Three more families exist
([game-families.md](../design/game-families.md)), and their configs can be authored here, though
**none can be published yet** (below).

- **Where the picker shows:** only on a project whose kind is `match3`, `arcade`, `card` or `pack`, or whose
  config already names a family. [Game Maker](game-maker.md) creates a **Match-3** project with
  its config already set, by the answer to its **Who decides the result?**: for **Free play**,
  Match-3 decided by the game's rules, a 7×7 board of six gems, 20 moves, a score goal of 1500 and
  50 / 120 / 250 points for a run of 3 / 4 / 5; for **Real money**, Match-3 decided by the server,
  the same board and gems, one base bet mode, 10 moves (read by the test server's mock) and gem
  pays of 0.1 / 0.25 / 0.5× (low) or 0.2 / 0.5 / 1.5× (high) the whole bet for a run of 3 / 4 /
  5+. An **Arcade** project starts as Arcade decided by its rules, with no field size (the
  layout's design size), the sample's four bodies and two collisions (see [Game Maker](game-maker.md)). On any other
  project the way in is **raw JSON**: add `"family": "arcade"`, apply, and the page re-renders
  for that family. A **Card** project starts as Card decided by its rules, with the sample set
  of 24 cards and two 15-card decks (one for the player, one for the AI) and a deck size of 15. A
  **Pack** project starts as Pack, with the default shelf and rarities.
- **Game family** (the panel at the top): the **Family** (Slot / Match-3 / Arcade / Card / Pack) and **Who
  decides the result**:
  - **The server (RGS) — real money**: the server decides every gem that falls and every win, so
    the game has a stake, bet modes and a paytable.
  - **The game's rules — free play, no money**: no stake, no balance and no wins in money.
    An arcade game is always decided by its rules for now; one decided by the server is a later,
    optional step. A card game is always decided by its rules (a card config that says otherwise is
    refused). A pack game is always decided by the game server. Choosing **Slot** removes the family and every family field, and the page is a
    slot's again.
- **Only the family's sections are shown.** The rest are not rendered at all, and nothing they
  hold is checked, so a hidden section never blocks Save:

  | Section                                                                                                          | Slot | Match-3, RGS                  | Match-3, rules                       | Arcade                  | Card | Pack |
  | ---------------------------------------------------------------------------------------------------------------- | ---- | ----------------------------- | ------------------------------------ | ----------------------- | ---- | ---- |
  | Return to player, Bet modes, Big win tiers                                                                       | ✓    | ✓                             | —                                    | —                       | —    | —    |
  | Grid                                                                                                             | ✓    | ✓ (the board: columns × rows) | ✓ (the board)                        | —                       | —    | —    |
  | Symbols                                                                                                          | ✓    | ✓ (gems, with pays)           | ✓ (gems, no pays, no import buttons) | —                       | —    | —    |
  | How wins are decided                                                                                             | ✓    | ✓ (a read-only Match-3 line)  | —                                    | —                       | —    | —    |
  | Sounds                                                                                                           | ✓    | ✓                             | ✓                                    | —                       | —    | —    |
  | Free spins, Expanding symbol, Coins, Coin board, Coin overlay, Bonus modes, Game modes, Reel behaviour, Paylines | ✓    | —                             | —                                    | —                       | —    | —    |
  | Match-3                                                                                                          | —    | ✓                             | ✓                                    | —                       | —    | —    |
  | Arcade                                                                                                           | —    | —                             | —                                    | ✓                       | —    | —    |
  | Online room, Mouse and touch, Online rules, Bots                                                                 | —    | —                             | —                                    | ✓ (an online game only) | —    | —    |
  | Card game                                                                                                        | —    | —                             | —                                    | —                       | ✓    | —    |
  | Pack game                                                                                                        | —    | —                             | —                                    | —                       | —    | ✓    |

- **Match-3** — the board's rules. The board itself is the **Grid**: its reels are the columns,
  and every column must be the same height (a stepped match-3 board is refused).
  - **Minimum run** — the fewest gems of one kind in a row or column that match (default 3). A run
    longer than the board is refused.
  - **Refill strips** — one per column, as a comma list of gem ids: the order new gems fall in
    from the top. The gems in them are the game's **in-play** set, exactly as a slot's strips are.
  - Rules games only: **Moves per round** (empty = no limit, which warns), **Points per run**
    (`3:50, 4:120, 5:300`) and **Goals** — a score to reach, or a number of one gem to collect. A
    goal that can never be met (a gem no strip deals, a score with nothing that scores) is refused.
  - In an RGS game the server sends the moves, and the paytable in **Symbols** prices a run on the
    whole bet. **How wins are decided** says so; there is no win-model choice to make.
- **Arcade** — the play field and what collides:
  - **Field width / height** — the play field in design pixels; empty = the screen.
  - **Steps per second** — how often motion is simulated (default 60; outside 30–240 warns).
  - **Bodies** — by component id: a **box** (width × height) or a **circle** (radius), its
    **tags** (`player`, `enemy`, `pickup`), its **Edges**, whether it is **Solid**, **Ground**
    (ground level: a character in the air on a top-down hop passes over it) and **One-way** (a
    platform that stops a falling character from above only; disabled on a solid body, and
    ticking Solid clears it). **Edges**
    is what the body does at the field's edge: `clamp` stops it there (the default), `wrap`
    brings it back on the far side, `pass` lets it leave, which raises Flow's `leaveBounds`.
  - **Collisions** — a comma list of tag pairs, `player + hazard, player + pickup`. Two bodies
    carrying a pair's tags raise Flow's `collide` when they start touching. Bodies whose tags no
    pair names never collide. A pair naming a tag no body carries warns.
  - **Zones** — rectangles of the field, in design pixels. A body moving in or out raises Flow's
    `enterZone` / `leaveZone`. A zone wholly off the field warns.
    - **The zone map** draws the field (or, with no field, the zones' extent) with every zone
      coloured by what its rules make it: **The goal**, **Solid**, **Solid from one side**,
      **Pushes (a current)**, **A kind the rules module acts on** or **No rule** (an online
      game's zone rules; an offline game's zone forces). The legend under it counts each; hover a
      zone for its id. **−** / **Fit** / **+**, or Ctrl (⌘) and the wheel over the map, zoom
      about the pointer; scroll to move around a zoomed map.
    - **Click a zone** to select it: it gets handles; drag it to move it, or a handle to resize it
      (stored in whole pixels). **Drag on the empty field** to draw a new zone (`zone<N>`, a
      number no zone has); hold **Shift** to draw over other zones. Under the map, the selected
      zone's **Zone** id, **x**, **y**, **w**, **h** (type a value; a blank or taken id, an id with
      an `@` (kept for Zone art's scenery), or a size that is not above 0, is put back), a bin
      that deletes it, and its rules on one line. While someone else holds the project, the map
      only shows: a click names the zone.
    - **The table** under the map lists every zone: **Zone** id, **x** / **y** (its top-left
      corner) and **Width** / **Height**. Past 50 zones it shows 50 at a time, with a **Filter
      zones** box (by id) and **Show 50 more** / **Show all N**; a zone just added is shown
      wherever it falls (the filter is cleared for it), and the filter goes when the list is back
      to 50. **Add zone** adds a 200 × 200 square at the field's corner.
  - **Characters** — how many characters the config has, and **Edit in Invisible Characters**,
    which opens `/characters`: a character (its look, movement, controls and brain) is edited
    there, not here. Its problems still show under this section (a repeated id, two characters
    sharing a component, a brain naming a state it does not have; a played character whose
    component has no body warns). So do the problems of a character's **sheet** (its view, frame
    clips, draw box and actions, also made in Invisible Characters): frame clips with no width or
    no action block a save, the rest warn. A view is also checked against the project's screens
    (an isometric view on a project with no isometric screen, a side or top-down view on one with
    an isometric screen); a save does not check that, so that warning shows here only.
    See [Flow → Arcade](flow.md#arcade--the-play-field-signals-and-the-starter-flow) for the signals.
  - **Played online** — the game is played in rooms on the Invisible Game Server. Ticking it adds
    an empty online block and shows the three sections below; unticking it asks first, then removes
    the room, its rules and its bots. A class's link to its character sheet goes with the room (the
    question counts them); the sheets stay on their characters. Their problems show in their own
    sections.
- **Online room** (an online game only) — what a room is. Every empty number is its default:
  - **Room size** (16; 2–100) — how many players a room holds, people and bots together. It is
    the one number that sets a room's size; the ⓘ beside it says the same. Then **Steps per
    second** (30), **Sub-steps** (2), **States per second** (20; never more than the steps) and
    **Rejoin seconds** (60) — how long a dropped player's place is held.
  - **Netcode** picks who predicts your own player between the server's states: **Engine** (the
    default) is our own prediction and reconciliation; **Colyseus** is the Colyseus SDK's own
    `Predict` reconciler for your own player. The server is authoritative either way, and other
    players are drawn the same in both.
  - **Spawn x / y** (both, or neither for the field's centre), **Layer** (the spawn layer players
    are drawn in, `field`) and **Nearby width / height** (both, or neither: each device is sent
    only the players inside that box around its own; empty sends everyone).
  - **Nearby max width / height** (both, or neither; they need the box and cannot be typed without
    it). With a max, a device that says how much of the world its screen shows is also sent the
    players in that view: a window larger than the box was made for is sent more than the box, and
    no device is sent less. A player comes in as far as this size and, once sent, stays until a
    quarter past it, as with the box. A device that says nothing (a game not updated yet) and
    every bot have the box alone. Empty: every device has the box alone. A max smaller than the
    box on a side is played as the box's size there, and the section says so. The ⓘ beside the
    width says the same.
  - **Slide round corners (px)** (empty: off; 1–512) — a player stopped by a solid (a zone a zone
    rule makes solid: a bank, a rock) that ends within this many field px of the player is carried
    round that end instead of stopping, so it follows a bank drawn as a stair of zones and rounds
    a rock's corner. A push straight into a solid that goes on further still stops. Empty, players
    stop at a corner as before. The ⓘ beside it says the same.
  - **Characters** — what a player can be: its id, the **Body** (one from the Arcade section),
    **Speed** (px/s), **Most** (how many players may be it; empty for any) and **Spawns**
    (`x, y; x, y`, taken in turn; empty for the room's spawn). For a class the bots give a
    share (Bots, **By shares**), **Most** is greyed out and shows its places: they follow from
    its share of the room size. **Add character** needs a body
    first. Renaming a character renames it in every ability, zone rule and bot.
    **Sheet** is read-only: the character whose sheet draws this class, chosen in Invisible
    Characters. The name is a link that opens that character in Invisible Characters, on this
    project; `none` when the class names no sheet. A struck-through name is a sheet the game does not use (no such character, one with no
    sheet, or one drawn as another component); the warning under the table says which. A class and
    its sheet use the same component, so choosing a **Body** of another component removes the link
    and a line under the table says so (the sheet itself is untouched; link one again in Invisible
    Characters). Choosing the body the sheet's character is drawn as keeps it. Renaming a class
    keeps its sheet; removing a class removes the link only. Problems of one class (its body, its
    speed, its spawns, its sheet) are listed under the table.
  - **Test size** — under the Characters table. Type a size and the section shows the launch
    parameter, `room_size=<n>`, with **Copy**. Add it to the game's address (`&room_size=10`) to
    play a room of that many players instead of the room size, with the bots' shares worked out
    for it. A test room is a room of its own: never the public one, never in the room list, and
    never bigger than the room size. The smallest is one place for each class with a share
    (never under 2); a size outside the range is held to it here and refused by the game
    server. Nothing is stored in the config and no republish is needed. The game server holds
    only a few test rooms at once (4 unless set otherwise). Not for a 3D game.
- **Mouse and touch** (an online game only) — lets a player steer with the mouse or a finger as
  well as the keys (hover the header for what it does). Tick **Mouse and touch control** to turn it
  on; unticked (the default) the game reads the keyboard only.
  - The player heads for the point under the finger, or the cursor, at full speed and stops within
    **Stop within (px)** (24) of it; lifting the finger stops it. Held arrow keys win over the
    pointer.
  - **Mouse**: **Follows the cursor (no button)** — the original Salmons' hover-to-move, where a
    click is the tap — or **Only while the button is held** (the default), where a mouse is a
    finger.
  - A press that moves no more than **Tap within (px)** (12) on the screen before it lifts is a
    **tap**. The table picks what a tap presses for each online character: **Jump (Space)**,
    **Ability 1 (J)**, **Ability 2 (K)**, or **Nothing** (it only steers). A tap naming a button
    the character has no ability on warns.
  - The device turns the pointer into the same inputs the keys send, so the server still decides
    every move. Salmons ships it on: hover, 72 px, a tap jumps a salmon and swipes or casts with
    a bear or a fisherman.
  - **Touch schemes** (shown while Mouse and touch control is ticked) — what a finger's hold, tap
    and drag do on a phone, as named schemes a character is given. This card is the one place a
    scheme is edited. A character with no scheme, and the mouse always, play as the settings
    above say. Design: [`docs/design/arcade-touch-controls.md`](../design/arcade-touch-controls.md).
    - The character table has a third column, **Touch scheme**: **None**, or one of the project's
      schemes. Characters given the same scheme **share** it: one change to the scheme changes
      them all. The select is disabled until the project has a scheme. Invisible Characters'
      Online class card shows the same select, on the same entry.
    - Under the table, each scheme is a button with the number of characters that use it (hover
      for their names); click one to edit it. **＋ Add scheme ▾** lists the built-in presets
      (hover one for what it does): **Hold to steer**, **Hold or tap to head**, **Tap a target to
      act**, **Move by touch, act by button**, **Virtual stick**. A preset's settings are
      **copied** into a new scheme named after it (numbered when the name is taken), so tuning a
      scheme never changes a preset. A project holds 16 schemes.
    - The scheme being edited shows its **Name** (type a new one to rename it; every character
      that names it follows; a blank or taken name is put back), **Duplicate** (a copy named
      `<name> copy`, given to no character), a bin (**Delete this scheme**: it asks first when
      characters use it, and they are left with **None**), and **Used by …** or **No character
      uses it**.
    - Its settings, each with an ⓘ that says what it does and its default:
      - **Gestures** — **Hold to steer** (the default: the player goes where a held finger says),
        **Tap to head** (a tap sets a heading it keeps until the next tap, a tap on itself, a key
        or a wall), or **Both**.
      - **Hold steers** — **Towards the finger** (the default) or **Virtual stick from where the
        finger went down**.
      - **Lifting the finger stops** — ticked (the default), the player stops when a held finger
        lifts; unticked, it keeps going.
      - **Dead zone around the player (field px)** — a held finger this close keeps the heading,
        and a tap this close stops the player. Empty: the game's **Stop within**, shown as the
        placeholder.
      - **Tap length (ms)** — how long a press may last and still be a tap (300); 0 is any length.
      - **Tap distance (px)** — how far a press may move and still be a tap. Empty: the game's
        **Tap within**, shown as the placeholder.
      - **The ability is pressed by** — **Any tap** (the default), **A tap on a target** (it acts
        there and does not move the player), **A second finger** (a tap of another finger while
        one is held) or **An on-screen button**. "The ability" is the button the table's **A tap
        presses** names for the character.
      - **The ability is aimed** — **Where tapped** (the default) or **As a key press**.
      - **Target radius (field px)** — shown only for **A tap on a target**: how near a target a
        tap must land (72).
    - A value equal to its default is not stored, and a number over its limit is held to the
      limit.
    - Warnings (they never stop a save) are listed under the card: schemes while Mouse and touch
      control is off (they do nothing), a scheme that presses the ability by a target, a second
      finger or a button on a character with no tap button, and a second finger on a scheme with
      no hold.
    - Renaming an online character keeps its scheme; removing one takes its entry off. A config
      with no scheme stores nothing new.
- **Online rules** (an online game only) — what the server runs:
  - **Round seconds** (empty: until someone reaches the goal), **Pause between rounds** (15),
    **Goal score** (1) and a **Rules module** (a named module, e.g. `tag`, for what the data
    cannot say).
  - **Lobby** — tick it and a room waits before its first round, on the game's lobby screen,
    until **Players to start** (4) people are in or **Longest wait (s)** (60) has passed since the
    first one joined, whichever is first; then a **Countdown (s)** (10) runs and round 1 starts.
    Bots never count. Unticked, the first player to join starts the round. Rounds after the first
    follow on after the pause as before.
  - **Zone rules** — a zone (from the Arcade section) that **pushes** players (**Push x** / **Push
    y**, px/s: a current), is **Solid** (**every side**, or only a player coming **from below**,
    **from above**, **from left** or **from right**: a waterfall stops a salmon from below), has a
    **Kind** a rules module acts on (`sandbank`, `waterfall`, `bridge`; the column shows once the
    game has a **Rules module**), or is the round's **Goal**, for the listed **Characters** (empty
    for every one). A rule must do one of those. A rule's **Zone** is typed, with every zone id
    offered as you type, and must be one the Arcade section has. An edit that is not taken (a
    rule left doing nothing, a blank zone, a zone the field does not have) puts the control back,
    and a line under the table says which; the next edit taken clears it. Past 50 rules the table
    shows 50 at a time, with **Filter zone rules** (by zone, what it does or a character) and
    **Show 50 more** / **Show all N**, as the Zones table does. **Add zone rule** takes a zone id
    the same way and adds it as the goal.
  - **Abilities** — a **Character**'s **Button** (`ability1` / `ability2`) that **catches** or
    **stuns** players of its **Targets** (a comma list) within its **Reach** (px), holding them for
    **Holds ms** (3000), adding **Score** to the user per hit, usable again after **Cooldown ms**
    (1000). A **hook** hooks only the nearest target and hands it to the rules module's line
    (`fishingLine` or `salmons`: reeled in, then caught for Holds ms, Score at the landing); with
    no such module it does nothing, and the section warns.
  - **Hold and throw** — under the table, each **hook** ability has a checkbox, **_character_'s
    hook holds its catch, then throws it**. Ticked, the player the line lands is not out: it is
    alive in the user's hands, where nobody else can hit it. The user's next press of the ability
    (a click or a tap anywhere) throws it there; it is out where it lands, and the ability scores
    then. Unticked, it is out as soon as it is landed. Ticked, four more fields show; an empty one
    plays its default:
    - **Held for (ms)** (4000; 500–60000) — how long it stays in the hands when it is not thrown.
      After that it is dropped where its holder stands, and is out there. It is dropped at once
      if its holder is caught or leaves.
    - **Throw up to (px)** (384; 1–2000) — the furthest it is thrown, in field px from the
      holder. A click further away lands this far, in that direction.
    - **Flight (ms)** (600; 100–5000) — how long it is in the air, whatever the distance.
    - **Walks while holding** (ticked) — unticked, the holder stands still until it throws or
      drops what it holds.
  - **Marks on the field** — how the marks the rules leave are drawn (Salmons: a pool of blood
    where a salmon died). **Mark opacity** (0.3, which is 70 % transparent) runs from 0 (not
    drawn) to 1 (solid); a mark is drawn on top of the water. **Trail opacity** (0.3) is how solid
    the trail is where it starts (Salmons: the blood a salmon carries off after swimming through
    a pool); it fades from there. Drawing only: the server does not read them.
  - **A generated game's zone rules** (Salmons') are not edited here: each room's generator makes
    them with the zones (see **A field per room**). The section says so and counts what the level
    on the zone map has, grouped by what they do (`solid × 852`, `kind sandbank × 318`, …), with a
    link to the Scene Editor.
- **Bots** (an online game only) — bots fill a room's empty places while anyone is in it, and a
  joining player takes a bot's place. Each bot **Plays** an online character with a **Brain** (a
  character from Invisible Characters). **Fill room to** (20), **A bot can win** (off) and **Bot
  spawns** (`x, y; x, y`). **Add bot** needs an online character and a character with a brain;
  removing the last bot removes the bots.
  - **By shares** — tick it to give each class a share of the room instead of filling to a
    number. The room is then kept full while anyone is in it, and each class has its share of
    the **Room size** as places: bots hold them until people take them. A person takes the place
    of a bot of the class they pick, and a class whose places are all people's is full. Shares
    are relative: 60 / 25 / 15 and 12 / 5 / 3 say the same.
  - By shares, each row has a **Share** you type. Read-only beside it: **Of the room** (its
    percentage), **Places (N)** (its places at the room size N) and **At 10**, **At 20**, **At
    50** (the same in a smaller test room; a column shows only for a size a test room of this
    game could have). Places are rounded so they add up to the size and no class has none. "Room
    kept full: N" replaces **Fill room to**. One row per class: a second row for a class is not
    taken.
  - Ticking **By shares** converts what was there: one row per class, its share its **Most**
    when every class the bots play has one (else how many rows named it), and **Fill room to**
    and those classes' **Most** are removed. Unticking it writes each class's places back as its
    **Most** and fills the room to its size. A class no bot has a share for cannot be played
    (every place belongs to a share class); the section warns.
- **A field per room:** an online config may name a field generator in raw JSON
  (`arcade.online.generator`, e.g. `"salmonsMap"`). Each room then plays a field of its own made
  from a seed it picks, replacing the field's size, zones, zone rules and spawns. An unknown
  generator is refused. For such a game:
  - **Zones** and **Zone rules** have no tables and no add buttons. Each says, in one line, that
    the generator makes them per room, and how many the shown level has (hover **Made per room**
    for more), with **Levels in the Scene Editor**: pinned seeds and level overlays are edited
    there, in the Generated level card. The chips under the Zones line group the level's zones by
    id with the numbers taken out (`sandbank# × 318`, `band#Water × 113`, …).
  - **The zone map** shows the level a room with that **Seed** plays: the room's own generator,
    with the project's level overlays. It opens on the first pinned seed (else seed 1); type
    another, or the ⟳ button for a random one. It only shows: click a zone for its id, place,
    size and rules. Changing the seed changes nothing in the config.
  - **A stored snapshot.** A config can also hold the zones and zone rules of one level (Salmons'
    uploaded config does until it is exported again without them). No room plays them. The
    section says how many are stored, and the chevron beside it (**Show the snapshot**) opens them
    read-only, 50 at a time with a filter; nothing of them is drawn until it is opened.
- **Zone art** — what each zone family is drawn with
  ([zone-art.md](../design/zone-art.md)). The card shows for an arcade config with zones, its own
  or a generator's (the level on the zone map). Hover its title for what it does. One row per
  family: the zone ids with their numbers as `#` (`rock# × 41`), as the Zones chips group them.
  - **Drawn with:** **Default** (the family draws as it does today; the row shows what that is:
    Salmons' 9 built-in rocks as thumbnails from the project's `salmons_props` sheet; a swatch in
    the game's colours for what the river draws in code (bridges, sea, source); "Invisible (rules
    only)" for a rule-only family; "Nothing drawn" for a family no built-in art draws), **Sheet frame** (the Scene
    Editor's region picker, over the project's sheets), **Flipbook clip** (a list of the
    project's clips; greyed out when the project has none), or **Rig** (greyed out when the
    project has no rigs). Clips have an optional **fps** (blank: the clip's own). A thumbnail of
    the frame, or of the clip's first frame, sits beside it.
    - **Rig** shows the rig picker Invisible Characters uses (the project's rigs, then the shared
      library's marked "(shared)"), then **Animation**, a list of that rig's animations ("Reading
      its animations…" while they load). Picking another rig keeps the animation when the new rig
      has one of that name, and otherwise asks for one before anything is saved. **Loop** (on by
      default): on, every zone starts the animation at its own point, picked by the room's seed,
      so neighbours do not move in step; off, it plays once from its start and holds its last
      pose. A rig or animation the project no longer has shows "(not in this project)" or
      "(not in this rig)". There is no preview of the rig on the card. A family drawn with a rig on
      more than 100 zones of the level shown (Salmons' 318 sandbanks) shows an amber warning: as
      many rigs on screen cost a phone several milliseconds a frame.
    - **Component** (a zone family only, never a variant or scenery) lists the project's prop
      components of the family's kind: a `bridge#` row offers the bridge props, made with **⧉
      Duplicate** of the seed **Bridge (prop)** in the Components side of `/editor` (its collider
      is edited there: [component-editor.md § Props](component-editor.md#props-scenery-with-a-collider)).
      A Salmons game always lists a `tree#` row, × 0 until it is used: a tree prop (a duplicate
      of **Tree (prop)**) chosen there makes every level grow its riverside trees as zones, each
      trunk solid to the prop's characters and drawn among the players. Its pictures stay the
      **Trees** scenery row's. With no tree prop the art scatters its own trees as before. It is greyed out, with the
      reason, when the project has none. Picking one pins it at its latest version, shown as
      **v2** beside it. **Open** goes to it in `/editor`. When the component has a newer version,
      the row says so in amber and offers **Use v3**: the game plays the pinned version until you
      choose. **Collider** shows what the room plays for the family. That is the component's
      collider at the pinned version, compiled when you save (`arcade.online.props`), with the
      fields equal to today's bridge left out ("today's rule" when none differ). Before the first
      save it reads "compiled on save". Hover it for what it is. A component draws every zone of
      the family itself, so the row has no **＋ Variant** and no **Scale**. Saving warns, against
      the row:
      - of a component that is missing, not of the family's kind, or whose collider cannot be
        played (the family then plays today's rule);
      - of a newer version;
      - of a collider pasted in Raw JSON for a family no component draws (it is dropped).
  - **＋ Variant** adds a picture, a copy of the first, to change (at most 8). Each zone draws one
    of the pictures, chosen by the room's seed and the zone, the same on every device. A variant's
    **Remove variant** takes it out. Setting the first picture to **Default** moves the first
    variant up.
  - **Scenery → Trees** (Salmons' generators only): a row under the zone rows, with the same
    **Drawn with**, **＋ Variant**, **Scale** and bin, but no **Rig**: it is greyed out (hover it
    for why). Salmons draws about 430 trees, and as many rigs are too heavy for a phone. Hover
    **Scenery** for what it does. Trees
    are not a zone: the river places them itself (the forest past the source and the sea and
    beyond the banks, and the trees on the grass). **Default** reads "Built-in trees, 6 kinds",
    with `tree_0`–`tree_5` from the project's `salmons_props` sheet as thumbnails. With a picture
    chosen, every tree draws it in place of the built-in tree. Each tree takes one of the pictures,
    chosen by the room's seed and its place, the same on every device. It is drawn at a built-in
    tree's width times the scale, with its own ratio kept, standing on its foot. A clip sways
    on its own, and neighbouring trees start on different frames. A tree whose picture is not
    loaded draws the built-in tree. A config of another game that still holds trees' art (pasted
    in Raw JSON) shows the row in amber, to be binned: nothing draws it, and the save warns of it.
  - **Scale** (blank: 1; 0.05–20) multiplies the fitted size. Each picture is centred on its zone
    and fitted inside it, with its own ratio kept. In Salmons' river a rock's or a whirlpool's
    picture replaces the built-in one at its size times the scale. Any other family's picture
    stands on its zone.
  - **The bin** removes the family's entry, so it draws as before.
  - **Show rule-only zones** (Salmons' generators only): the families its art never draws (walls
    and currents such as `band#Water` and `waterfall#Bear`) are hidden until it is ticked.
  - A family that no stored zone has is listed in amber, and the save warns that it is never
    drawn. A generated level is not checked: its families depend on the seed.
  - The art is for the eye only: it changes no rule and no level, and a room does not check it.
    The frames, clips and rigs it names ship with the game though no scene places them. Raw JSON
    keeps a pasted `arcade.zoneArt`. A rig picture with no rig or no animation, or one on the
    trees, is dropped on save, and the save warns of it.
- **Pack game** (a Pack project only, and the only section it shows) — what a pack-opening game
  such as Pack Lab shows ([pack-template.md](../design/pack-template.md) §2). Each value is stored
  only when it departs from its default:
  - **Title**, **Line under the title**, **Currency** (a three-letter code, EUR) and **Locale**
    (en-IE), which set how prices are written.
  - **Shelf**: one row per price tier of pack, cheapest first: its name, price, colour, tagline
    and **Cards** (how many a pack holds in demo play; the game server decides the real number). **Add a tier** adds one at twice the dearest price; the last tier cannot be removed.
    Every tier needs its own price, because a won pack is always of a dearer tier. Where the game
    server sends a tier's price, the server's price wins.
  - **Rarity ladder**: one row per rarity (1 to 8), lowest first, moved with the arrows: its id (what the
    game server calls it), label, colour, **Foil** (none,
    glitter, metal, holo: what the card's face shines with) and **Glow** (0 to 1, how strongly the
    card's back glows).
  - **Cards**: the cards demo play deals, until the game server's own do. Each has its name, its
    **picture** (a frame of one of the project's sheets) and its **rarity** (**Any rarity** lets it come
    at every one). Unfold a card for what a collector reads on it: **Card game**, **Set**, **Number**,
    **Year**, **Language**, **Finish**, **Condition**, **Grade** (as its grader
    writes it, `PSA 10`) and **Artist**. A detail left empty is not shown in
    the game. A card's price is not set here: each opening decides what it is worth. The plus adds a
    card of the same card game, set, year and language as the last one; the bin removes one.
  - A name or number left empty or given a value that cannot be used (a price of 0) keeps what it had.
  - The wrapper art, card back, page colours, words, demo odds and the live page's opening are in
    **Raw JSON**.
- **Card game** — the duel's rules
  ([card-games.md](../design/card-games.md)). Each number is stored only when it departs from its
  default:
  - **Hero health** (30), **Opening hand** (3; the second player draws one more), **Hand limit**
    (10; a card drawn into a full hand is burned), **Board limit** (7 units a side), **Deck size**
    (30; every deck must hold exactly this many), **Copies per deck** (2 of one card), **Turn
    limit** (60; the match is a draw there).
  - **Resource at start** (1), **Resource per turn** (1) and **Resource cap** (10): what each side
    has to pay for cards, refilled each turn.
  - **Who goes first** — Random (the default), The player or The AI.
  - **Turn order** — **Play, then attack** (the default: cards are played first, then **End Turn**
    moves to the attacks and a second press ends the turn) or **Play and attack in any order** (one
    phase: play and attack as you like, and one **End Turn** ends the turn). Stored only when it is
    the second (`card.rules.turnOrder: "mixed"`).
  - **Cards and decks** — how many cards and decks the config has, and **Edit in Invisible Card
    Library**, which opens `/cards`: the cards (`card.library`) and the decks (`card.decks`) are
    edited there, not here (see [Invisible Card Library](invisible-card-library.md)). Their
    problems still show under this section: a card the rules cannot read, a deck of the wrong size,
    too many copies, a deck naming a card not in the library, or no player or no AI deck is
    refused; a card no deck uses warns.
    A card game's names, flavour text, generated rules text and deck names appear in
    [Localization](localization.md) under a **Cards** section.
- **Publishing:** a **match-3** config publishes from Game Maker to the test server, free play or
  decided by the server (against the test server's match-3 mock), and so does a free-play
  **arcade** or **card** config. An online arcade game's launch names the game server
  (`rooms_url`, the launcher's `GAME_SERVER_URL`); a launcher whose `GAME_SERVER_URL` is set empty
  refuses to publish one. A card or arcade config decided by the server is refused by Game Maker's publish and
  the desktop bake, with no override, while the game runtime cannot play it. Neither family can be
  built for a partner delivery: free play has no wallet, and live real money for a server-decided
  match-3 waits on a real provider's match-3 wire. Set the family back to Slot to publish or
  deliver the project as a slot.

## Coin board

The **Coin board** section sits after Bet modes, before Coin overlay, on a Hold and Win project
(and on any project whose config already has a coin board). It decides what the base game is
([plan](../design/hold-and-win-coin-board.md)):

- **Lines game** — the base game spins the reels, and enough coins start the Hold and Win. This
  is every Hold and Win game made before the coin board, and choosing it deletes the coin board
  settings.
- **Coin board only** — there is no line game. Every spin deals coins and blanks onto the board.
  A cell **pays** when at least one active line passes through it; only paying cells deal,
  trigger, stick and pay, and the other cells sit under the overlay. Choosing it starts every
  payline active, the **Coins on lines** rule and a trigger of 6 (fewer when the lines pay on
  fewer cells). The base strips should then deal only coins, jackpots and blanks: a line symbol
  on them is a warning.

With the coin board on, **Game modes** shows `basegame` on the respin board with the chip
`Coin board`, its Board locked. The coin board's settings:

- **Who picks the lines**
  - **Designer (fixed)** — a checkbox per payline; the ticked lines are the active ones. The
    player never sees a line control.
  - **Player** — **Line choices** (a comma list, e.g. `1, 3, 5`), the **Default** among them,
    and the **Order** lines switch on in (↑ / ↓ move a line): N lines are the first N. The total
    bet is lines × bet per line. Switching from Designer starts the order with the ticked lines.
    In the game, a **Lines** panel beside the Bet steps through the choices (− / +), starting on
    the Default. The bet steps are per line, and **Bet** shows the total, so changing the lines
    keeps the bet per line. The board's lines and covered cells change at once, and the panel is
    greyed while a spin or the feature plays. The choice lasts for the session. A server that
    sells a bet option (an ante or a buy) plays the Default and shows no panel.
- **Pay rule** — how the held coins pay when the feature ends:
  - **Coins on lines** — every held coin pays its value once (a classic Hold and Win).
  - **Line fill** — a paying line pays the sum of its coins in a run from the left, at least
    **Run length** long (default 3). A coin in no run pays nothing; one in runs on two lines
    pays on both.
  - **Per line** — every held coin pays its value × the number of paying lines through its cell.
- **Trigger minimum** — one row per line choice: the lines, the cells they pay on, and the
  fewest coins on paying cells that start the respins. A minimum above the paying cells can
  never trigger and is an error (the middle line alone pays on 5 cells on a 5×3 board).
- **Inactive overlay** — the colour and alpha over the cells no active line passes through
  (default black at 0.6; **Use the default** clears an edited one).

Under the settings, a small board shows the paying cells at the default line count. The checker
lists the coin board's problems in the section: a line that is not a payline or is listed twice, a
choice outside 1 to the number of paylines, a default that is not a choice, an order shorter than
the largest choice, a missing trigger minimum, a run longer than the reels, an alpha outside 0 to 1,
a coin board with no Hold and Win respin mode, and pots or dropped tokens (not built for a coin
board: the coin overlay's pots presets are refused on it).

The game plays the coin board against the local Hold and Win mock. The partner's server does not
deal it yet ([status](../status/hold-and-win.md)).

Switching the base game here changes the game, not the project's screens, Flow or Symbols. A project
created in Game Maker with **Base game: Coin board only** has the coin board's own screens (the
board and the Jackpot bar up from the start, a placed **Line Overlay**, a **Lines selector** anchor
in the HUD) and starter Flow. One switched here keeps what it was created with: it plays, but the
board's frame and tiles show only during the feature and the lines draw in their coded look. For the
coin board's own screens, create the game in Game Maker with **Coin board only**.

## Coin overlay

The **Coin overlay** section sits after Bet modes, before Bonus modes, on every project. It is an
option the base game switches on: what lands in the base game — coins on the reels, tokens dropped
over them, pots that fill — and what **starts** a bonus. Every trigger, pot and meter names the mode
it starts; the bonus games themselves are edited in _Bonus modes_ below. Why the config is split
this way is in [the bonus games plan](../design/bonus-games.md); how the pots and drops work is in
[the pots overlay plan](../design/pots-overlay.md).

Adding a preset **merges** its parts into the config — it never resets the doc or replaces anything
already there. If a name it brings (a symbol, a pot id) is already used, it takes the first free
`_2`, `_3`… suffix everywhere the preset names it, and the section says which names changed.
Nothing is stored until you **Save**.

After saving an overlay change, **reload any open game tab**: a tab keeps the overlay it booted
with, and the test server goes on dealing it that game until it reloads. Adding one here puts its
symbols in the config only. Their art is seeded only by Game Maker's **＋ Coin overlay…** (or
**Coin overlay parts…**); otherwise bind it in Symbols. Until then a token, a coin or a Hold and
Win special draws a coded placeholder disc.

**Style** — once the project has an overlay, pick how it plays:

- **Classic** — coins land on the reels; enough start the bonus;
- **3 Pots** — tokens fill pots; a full pot starts its bonus;
- **Collector** — a collector beside coins starts the bonus.

The overlay has three panels: _Pots and drops_ (only when it drops something), _Base game_ and
_Triggers_.

### Adding one

With no overlay yet, the section offers two ways in:

- Pick a preset and how many **pots** it starts with (0–5; the preset's own count is picked for
  you), then press **＋ Coin overlay**. It adds the overlay with its pots and drops (below).
- **＋ Coin overlay without drops** — a Classic overlay with no pots and nothing dropped: coins
  land on the reels, and its triggers (below) start the bonus.

An overlay without drops keeps the preset row, its button now reading **＋ Pots and drops**, so you
can add them later. The presets:

- **3 Pots (each pot a Hold and Win with its special)** — three pots, each starting a Hold and Win
  respin mode with a different special active.
- **Pots to free spins** — one pot that starts free spins.
- **Coins only (6+ value coins start a classic Hold and Win)** — no pots. A tenth of spins drop 1
  to 8 value coins, and 6 or more start the Classic Hold and Win (about one spin in 27, mock math).
- **Collector (a full pot starts a Hold and Win with its collector)** — one pot, `green` (token
  `POT_GREEN`), whose full pot starts a Hold and Win with its collector on. Its style is
  **Collector**.

It adds the overlay and its **token** symbols. Tokens go in the Symbols dictionary only — a strip
never deals them. The 3 Pots, Coins only and Collector presets also add a Hold and Win respin mode
(its rules, the symbols its respin board deals and its respin strips; Collector brings the Collector
Hold and Win) — unless the project already has one, in which case the overlay uses that one. If that
one lacks a special the preset's pots start (the plain Hold and Win, Classic or Collector under
3 Pots, for example), the preset adds that special's rules, its symbol (renamed on a clash) and one
cell of it on each respin strip. **Coins only is refused on a Hold and Win game**: its Hold and
Win is started by the coins landing on its reels, so dropped coins would start nothing (for the
same reason, a value-coin drop on such a game gets a warning).

### Pots and drops

Tokens drop over the symbols during a spin and fly to pots; a full pot starts its bonus. Value
coins can drop too: enough of them on one spin start Hold and Win with those coins held. Pots and
value coins are each optional, but the panel needs at least one of the two:

- **pots only** — tokens fill pots, and a full pot starts its bonus;
- **coins only** — no pots: value coins drop over the host's symbols. Enough on one spin (the coin
  count trigger, e.g. 6+) start Hold and Win with those coins held; fewer are shown, then cleared
  on the next spin;
- **both** — the 3 Pots shape.

**Pots** (the server keeps each player's level). **How many** sets the count, 0 to 5:

- Raising it adds pots at the end. Each takes the next free id of red, blue, green, gold, purple
  (the coded pots' colours), its own `POT_<ID>` token, the last pot's max level and size stages, a
  drop-table row at the last pot's weight, and the last pot's bonus. A Hold and Win pot takes the
  next special no other pot starts with (payer, collector, multiplier, then mystery…), or _no
  special_ once none is left.
- Lowering it removes pots from the end, with their drop-table rows and their tokens (a token you
  have given a payout or another role is kept).
- **0** leaves coins only (above). It is offered only when the Hold and Win is the overlay's bonus
  — not on a Hold and Win game, whose own respin mode counts only the coins landing on its reels.
  The overlay also needs a coin count trigger. A value-coin row is added if the table has none,
  and **Most per spin** is raised if it could not reach the trigger; the section says so, and it
  stays raised if you add pots back. Hover the picker when 0 is greyed out to see why.
- Lowering it, the section names the pots it removed. What you authored for them elsewhere (a Pot
  Meter, a Win Text name, a flight style) stays and comes back if a pot with that id returns.

One row per pot:

- **Id** — renaming a pot also renames it in the drop table.
- **Token** — the symbol that fills it. Untagged `meterSpecial` symbols, and symbols a strip
  deals, are marked in the list. **＋ new** makes a fresh token for the pot — `POT_<ID>`, tagged
  `meterSpecial`, on no strip.
- **Max level** — the level at which the pot is full.
- **Size stages** — the levels where the pot grows, as a comma list (e.g. `5, 9`).
- **Starts** — the bonus a full pot starts: any bonus mode, a respin mode or a reels mode such as
  free spins (see _Bonus modes_).
- **With** — for a respin mode, the special that starts active (or _no special_; a special that
  mode's rules haven't configured says so). For a reels mode such as free spins, the number of
  **spins** — mock only; the real count is the server's.

**+ pot** opens a draft row, up to 5 pots. Pick its token and its bonus, then press **Add pot** —
only then does it join the config, because a pot missing either would be dropped on save. **×**
discards a draft, or removes a pot along with its drop-table rows. The last pot's **×** works
exactly like setting **How many** to 0 (same rule, same coin row), and the last value-coin row can
go only while there is a pot (the **×** is greyed out otherwise; hover it for why) — to take out
both, use the **bin** on the Pots and drops header. With no pots the table says _No pots: value coins only_.
Changing **How many** discards open drafts first.

**Drops** — mock math; the real RGS decides what drops:

- **Chance per spin** (0–1) and **Most per spin**.
- The weighted **drop table** — each row drops _a token for a pot_ or _a value coin (Hold and
  Win)_, with a weight; its share is shown beside it. **+ drop** adds a row (a value coin when
  there are no pots). With value coins and a coin count trigger, a note under the table says how
  many coins on one spin start which mode. Keep **Most per spin** at or above that count, or the
  coins can never start it (a warning says so).
- **Reels a token can land on** — none ticked = every reel.
- **Modes that drop** — the base game by default; only modes on the reels are offered, since only
  they have a cell to drop on.

**Presentation → Tokens appear** — _after the last reel stops_ (the default), _as each reel
stops_, or _rolling with the reels_. With _rolling with the reels_, each token rolls in on its reel,
bounces and lands with it, and every so often a token rolls past on the spinning strip without
landing (about as often as the drop chance, never more than one cell in four). Switch back to
either other choice to turn it off. It changes only how the game shows a drop; the server never
sees it. A board that swaps in place instead of rolling always shows its tokens together.

**Pots stay full during their bonus** (off by default) — a full pot stays drawn full while the
bonus it started plays, and drains when that bonus ends, once its screens are down. Off, it drains
as the bonus starts. Either way the pot still pulses as its bonus starts, the `potsConsume` cue
fires and the modifier it activates is announced. No cue fires for the drain at the end, so a pot
component that animates its drain on `potsConsume` plays it as the bonus starts. A pot the server
fills again during its own bonus empties, then shows that level. Like the timing, it changes only
what the game shows; the server never sees it.

Problems show under the row or field they belong to, and that field gets a red border.

The **bin** on the Pots and drops header asks first, then takes out the pots, the drop table and their token
symbols. If the Hold and Win is the overlay's bonus, its respin mode goes too, with its respin
strips and symbols. Everything else in the config is kept.

### Base game

What lands in the base game. The panel shows once the project has a respin mode:

- **Specials in the base game** — one row per special that some respin mode configures:
  **Lands in the base game**, and for the collector and the multiplier, **… + coin in the base game
  pays at once**.
- **Coin values in the base game** — what a coin landing on the base reels, or a value coin the
  overlay drops, is worth. Unset, it is the coin table of the respin mode the coins start. **Set the
  base game's own** starts a table from the first respin mode's: each row is a **cash** value or a
  **jackpot** coin naming any respin mode's tier, with a **Weight**. **Use the respin mode's table**
  removes it. The coins keep their value when they start the feature.

### Triggers

What starts a respin or spins mode — any one of these. Each has a **starts →** picker listing the
project's respin modes; the picker of a buy tier, Lucky Spin and the random metre also lists its
spins modes, shown as _label (N spins)_. The coin count, a pattern and a meter start respin modes
only. With neither kind of mode, the panel is greyed out and asks you to add a respin or spins mode
in **Bonus modes** first; with only spins modes it stays usable and says what can start them.
(Free spins are started by their scatters, in _Free spins_.) On a game that is not a Hold and Win
game, the **Coin count** and a **Pattern** count the value coins the overlay drops; a buy, Random
metre and Lucky Spin start the mode over the game's own spin.

- **Coin count** — **At least** N symbols of the roles you tick, anywhere on the board.
- **Pattern** — **+ requirement** adds a row: a reel, **At least** N, and the roles; every
  requirement must hold on the same spin.
- **Buy tiers** — **+ buy tier** picks a buy-bonus bet mode (its price is that mode's cost, shown
  beside it — change it in Bet modes; with no buy-bonus mode the button is off). Tick **Specials
  land more often in this feature** if they do, and list what is **Guaranteed on entry** (a count
  and a role, **+ guaranteed**).
- **Random metre** — the server triggers it, dressed as a metre; give it a **Name**.
- **Lucky Spin** — a server-announced spin that guarantees the trigger.
- **Meters** — filled by a landing symbol; the server keeps each player's level. On a game that
  is not a Hold and Win game (the coin overlay's own pots and drops start the bonus), a meter is
  refused: make it a pot instead. **+ meter** adds
  a row: **Id**, **Filled by** (a symbol; one not tagged `meterSpecial` says so), **Max level**,
  **Size stages**, the special it **Activates**, and the mode it **Starts**. With meters and no
  pots, **Pots stay full during their bonus** sits under the table and works on the meters as it
  does on pots.

**Symbols get their role in the Symbols panel**, through their special properties: `coin`,
`jackpot`, `collector`, `coinMultiplier`, `payer`, `mystery`, `addRespins`, `upgrade`,
`meterSpecial`, `blank`, `unlock`. The role checkboxes above use those roles.

## Bonus modes

The **Bonus modes** section follows Coin overlay. It lists the games a bonus switches into:

- **On the reels** — a table of the reels bonus modes (free spins and your own) with what starts
  each (_nothing yet_ if nothing does). Free spins are set in _Free spins_, other reels modes in
  _Game modes_.
- One card per **respin mode** — a Hold and Win game of its own, with its own rules, respin strips
  and symbols. A project can have several.
- One panel per **spins mode** — N spins of a lines, ways, cluster or scatter game on its own
  strips, then back to the base game. See _Spins modes_ below.

What starts each one — a coin count, a pot, a buy, Lucky Spin — is set in _Coin overlay_.

**A respin mode's card:**

- **Id** — renaming it carries what starts it along. Re-tag its screens (the role _game mode_ in
  the [Scene Editor](invisible-editor.md), see "Game mode screens") and its tab in
  [Flow](flow.md#game-modes--one-graph-per-mode). The
  `holdAndWin` id is locked: its screens and its Flow tab know the mode by that name.
- Its **respin strips** (the game type they pad from, and how many reels) and what it is **started
  by** (or _nothing yet — route a trigger or a pot to it in Coin overlay_).
- The **chevron** before its name folds its rules editor (below).
- The **bin** asks first, then takes out its rules, every trigger and meter that starts it, its
  respin strips and the Hold and Win symbols only they deal. A pot that started it is re-routed to
  free spins — or, with free spins off, removed with its drops; a note under the heading says which.
  The rest of the config is kept.

**The game plays every respin mode** (bonus-games Phase 4): a pot or trigger plays the mode it
starts, on that mode's own rules, respin strips and screens. One respin mode plays at a time.

A respin mode without rules says so, and **Start empty rules** gives it a default set to edit (one
cash coin). Without rules it is an error only when something starts it (nothing could play it);
otherwise a warning. A respin mode nothing starts never blocks a save: its issues are warnings, and
its card says to route a trigger or a pot to it in Coin overlay.

**Add a respin mode** — type an id (left blank it is `holdAndWin`, or `holdAndWin_2`, `_3`… when
that is taken), pick a preset or **Empty rules (no strips)**, and press **＋ Respin mode**. A preset
brings its rules, respin strips and symbols; then route something to it in Coin overlay. A bad or
taken id is refused beside the button.

- **Pots (3 Pots of Egypt)** — 5×3, 25 lines, decimal coin values, four specials, three pots,
  Lucky Spin, a full board pays GRAND.
- **Classic sticky (Grand)** — 5×3, 5 lines, a BOOST multiplier, G-R-A-N-D column letters, Buy and
  Super Buy.
- **Collector streak (Super Hotfire Diamonds)** — 3×3, coins on reels 1 and 3 only, a COLLECT on
  reel 2, only collectors stick, a pre-feature wheel.

To replace the whole config with one of these games, pick it in the banner's preset menu and press
**Reset to preset** (it asks first; a lines project's menu offers the **Book of Thermopylae**, see
_Free spins_, and **Fairy Clover** — 5×4, fifty lines, the fairy `W` (an expanding wild) and the
clover `CL` (a growing wild),
free spins on two `S`, from Slotmotion's _Fairy's Charm_; its RTP is a placeholder until the maths
is tuned). On a Hold and Win project the menu lists **Plain (Jackpots on)** and **Plain
(Jackpots off)** first, the game Game Maker's template creates (coins only, no pots or specials),
then **Coin board only (no line game)** (the template with _Base game: Coin board only_, see
_Coin board_), then **Collector + enhancements** (the template with _Base game: Lines game:
collector + enhancements_, the partner's collector bonus), then the three games above. A new Hold and Win project already has its own config: Game Maker
saves the plain Hold and Win with the Jackpots choice picked at **Create**, so the page opens on an
authored doc, not the template. Pots and Collector are not offered at Create: add a coin overlay
from the project's card, or reset to one of these presets here. To switch a plain game's jackpots
on or off, reset to the other **Plain** entry.

A Hold and Win project has no **Reset to template default** link: the kind's template default is
the legacy Pots game, which **Reset to preset → Pots** already gives. Use **Reset to preset →
Plain** for the game Game Maker creates.

### The rules

Each respin mode's rules editor holds the tables for each symbol role, and each special's card
lists the symbols carrying its role (or asks you to tag one). A symbol with a Hold and Win role
shows its value table in the paytable instead of line pays — it never pays on a line. Problems are
reported under `modes.<id>.holdAndWin`.

- **Respins** — what sticks (every coin, or only collectors), the starting count, what resets it
  (a new coin, or any new coin or special), an optional cap, and **Play**:
  - **Automatic** (the default) — the respins follow each other on their own, and a tap speeds them
    up;
  - **Manual** — the player presses **SPIN** for each respin. Under autoplay or hold-to-spin the
    respins still run on their own.

  The intro and the outro advance on their own either way.

  Under them, **The server draws enhancements (Expand · Boost · Multiply · Respin)** marks a
  feature whose server draws the partner's enhancements (`enhancements: true`). It is presentation
  only: our mock never draws them. With it on, the Scene Editor's **Add missing screens** offers the
  **Enhancements** screen (four Enhancement Dials and the collectors' total), the banner popups
  offer the two enhancement banners, and the reel grid reserves 5 rows. Then show the screen at
  game start in Flow (see [Flow](flow.md)). A project made with Game Maker's **Lines game:
  collector + enhancements** has it all already.

  **Boost and Multiply values** (shown when the server draws enhancements) lists what a Boost
  adds (× the bet) and what a Multiply multiplies by (×2–×5), each with a weight. Every respin the
  Boost and Multiply dials roll through these values and a miss, and stop on what the server
  dealt. The server owns every hit: the values are what the roll shows, and they pace the test
  server. Not listed, the dials roll through 1, 3, 6, 10 and ×2–×5.

  **Collector roll** (optional, off by default; a collector bonus with enhancements on) turns on a roll for every held
  collector on every respin: a text reel over it stops on nothing, an **Add** (× the bet, put on
  that collector's total) or a **Multiplier** ×2–×5 (on the cash coins it gathers that respin).
  Each row is one stop with its weight. With it on, the server draws no Boost and no Multiply, and
  the Scene Editor's **Add to layout** offers the **Collector roll** screen. The table is math.

  **Rows added** (shown with enhancements or a board expansion) says where the board draws the rows
  it adds: Expand's or the super bonus's, or an unlocked row. **Below the board** is the default,
  as every game has always drawn them. **Above the board** draws them on top instead, and
  **Alternating** puts the first below, the next above, and so on; either way the respin counter
  and the coded dials move up with the top row; an Enhancements screen placed in the Scene
  Editor stays where you put it, so move its dials up yourself. It is presentation only: what the
  server opens, and the rows the cells keep, are the same either way. Game Maker's **Lines game:
  collector + enhancements** sets **Above the board** (`addRowsAt`), as the partner's Getting Hot
  adds Expand's row and both of Force 5's on top.

  **A row opens with** (same place) is the coded fade (the default) or **the Locked Row component's
  open**: each opening row's locked cells play their component's `open`, row by row, with **Between
  rows** ms between them (the checker refuses more than 5000). The Scene Editor's Locked Row needs a
  **lockedComponent**; without one the rows still fade. Presentation only, like **Rows added**.

- **Board end** — none, a **full board** jackpot (and which roles count as filling), or **column
  letters** (one letter per reel; a full column lights its letter and, if you tick it, clears;
  every letter lit pays the jackpot).
- **Board expansion** — tick **Rows unlock during the feature** to grow the respin board below the
  base grid (or where **Rows added** says). **Starts at** must be the grid's rows (the base game plays them); **Grows to** is the
  most rows it reaches. **A row opens when**:
  - **the bottom open row is full** — every cell of it held;
  - **an unlock symbol lands** — a symbol tagged `unlock` (pick the reels it may land on); it opens
    one row and leaves;
  - **enough symbols are held** — one threshold per row that can open, rising, each reachable on
    the rows open before it.

  **An unlock resets the respins** (on by default). Where the opened rows draw and how they open
  are **Rows added** and **A row opens with**, above. **Row jackpots** pay a jackpot once when that
  many rows are open (e.g. 6 rows → GRAND). With a full-board jackpot, a full board means every
  cell of **all** the rows it can grow to. The checker refuses column letters with expansion (a
  letter needs a fixed column height) and the full-row rule when only collectors stick (a row could
  never fill). No preset expands — the `pots-expansion-fullrow`, `pots-expansion-unlock` and
  `pots-expansion-count` mock fixtures exercise it.

- **Coin values** — cash coins (× total bet; 1.5 is fine) and jackpot coins, each with a weight
  (its share is shown) and the reels it may land on (none ticked = every reel).
- **Jackpot tiers** — name and × total bet. Renaming a tier renames every reference. Untick
  **Fixed** for a **progressive** tier: it gets a pool with a **seed** (where it starts, and goes
  back to when won), **+ per bet** (what every bet adds, × total bet) and an optional **cap**. The
  server keeps the pool per player and pays it when the tier is won; the jackpot bar shows it live.
  No preset has one — the `pots-progressive` mock fixture exercises it.
- **Specials** — collector, multiplier, payer, mystery, add respins, upgrade; each switched on
  separately with its own table. Then the **apply order** for specials landing on the same respin
  and which are **active when the feature starts**. A mystery can reveal any of the others.
  - **Add respins** — the respins it adds when it applies (whole numbers, weighted). **Also raises
    the count a reset fills back to** makes every later reset fill to the higher count too (the
    respin **cap** — most respins played — is never raised). **Sticky** keeps it on the board
    afterwards, holding its cell and worth nothing; off, its cell clears once it has added. Plus
    the reels it may land on.
  - **Upgrade** — the rules it may apply, each with a weight (one is drawn per landing): **every
    cash coin** by its step, **the cash coins in the 8 cells around it** by its step, or **the
    lowest jackpot coin, one tier up** (MINI → MINOR; never past the top tier — needs at least two
    jackpot tiers). The **step** table is × total bet, decimals allowed; the jackpot-tier rule
    ignores it. Jackpot coins are never raised by a step. Plus the reels it may land on.
- **Wheel** — prizes spun once as the feature starts: coin boost, extra collect, or a jackpot.

Whether a special also lands in the base game is set in _Coin overlay → Base game_; a landing there
only counts toward a trigger that counts its role.

The win model is locked to **lines** on a Hold and Win game — a Hold and Win base game pays by
lines (not when the Hold and Win is the overlay's bonus). The checker names impossible setups (a
pattern on a reel that doesn't exist, only collectors sticking with no sticky collector, a letters
word that doesn't match the reel count, a jackpot name no tier has…).

### Spins modes

A spins mode plays N spins of a lines, ways, cluster or scatter game on its own strips, then goes
back to the base game. Game Maker's **Add a bonus mode…** can also bring another project's base game
in as one (see [Game Maker](game-maker.md#add-a-bonus-mode-from-another-project)).

**Add a spins mode** — type an id (left blank it is `spinsBonus`, or `spinsBonus_2`… when that is
taken) and press **＋ Spins mode**. A bad or taken id is refused beside the button. The new mode
starts as the base game: 10 spins, the base game's win model, grid, paylines and pays, and a copy
of the base strips under a game type named after the mode id. Nothing starts it yet: route a pot, a
buy, Lucky Spin or the random metre to it in _Coin overlay_.

On a **Hold and Win** project, or one of the older **Book of** game type, the row is disabled and
says why: those games play their bonuses on their own board, not N spins of a lines, ways, cluster
or scatter game. (A lines game with the expanding symbol can have spins modes.) A spins
mode such a project already has shows an error, which blocks Save.

**A spins mode's panel** — its label, id and what starts it (or _nothing yet — route a pot, a buy,
Lucky Spin or the random metre to it in Coin overlay_), then:

- **Spins** — how many spins it plays.
- **Game** — _the base game's_ (its win model), or **lines**, **ways**, **cluster** or **scatter**.
  Each model shows its threshold: **Fewest reels** and **Direction** (_left to right_ / _both
  ways_) for ways, **Fewest cells** and **Touching** (_side by side_ / _also diagonally_) for
  cluster, **Fewest anywhere** for scatter.
- **A grid of its own** — tick it for its own **Reels** and the rows of each reel (**Reel 1**,
  **Reel 2**…). Its strips are cycled or cut to that grid. Unticked, it plays on the base grid.
- **Paylines of its own** — lines games only. Tick it to start from a copy of the base lines; each
  **Line** is a list of rows, one per reel, typed with 1 = top. **＋ Line** adds one, **×** removes
  one. Unticked, it plays the base game's lines.
- **The symbols on its strips** — one row per symbol its strips deal, with the **Base pays** and an
  **Its own pays** box (`count:pay, …`, e.g. `5:20, 4:10, 3:5`). Empty, the symbol pays its base
  pays.
- **Strips** — which strip set it plays and how many reels it has. When that does not match its
  grid, **Fit strips to N reels** cycles or cuts them; with no strips, **Copy the base strips**
  copies the base game's.
- The **bin** asks first, then takes out its game, its strips and every route to it. A pot that
  started it is re-routed to free spins, or removed when free spins are off.

A field left on the base game's is not stored: the mode follows the base game for it, so a later
change to the base game reaches the spins mode too.

## Expanding wilds and the growing wild

Two optional sections, each with an **on/off** select: on adds the block to the config, off
removes it. They show on a **lines** game that does **not tumble**, and not on a Book-of or Hold
and Win project. Anywhere else, a block the config already has shows only a **Remove** link, so
its error never blocks Save for good. Their problems are listed under each section.

Which reels a wild lands on is always set by the **reel strips** — these sections only say what
it does once it has landed. The Invisible Test Server deals both from the config; a partner
server deals them by its own math.

### Expanding wilds

A wild that fills its whole reel when it lands.

- **The table** lists every wild in the dictionary (a symbol with the _wild_ property that is
  not a scatter or a Hold and Win symbol). Tick **Expands** for each wild that expands. **Dealt
  on reels (base game)** is read-only: the reels the base game's strips deal it on, or _none_.
- **Show every expansion** — off by default. A wild always expands before the wins are counted;
  off, the player sees the expansion only when a win uses that reel (the reel otherwise keeps its
  landed symbols on screen), as in the reference game. On, every expansion is drawn.

### Growing wild

A wild that copies itself onto the cells around it when it lands, after any expanding wild has
expanded. It never covers a scatter or a Hold and Win symbol, and a copy does not grow again.

- **Wild** — the one wild that grows. A wild either expands or grows, not both. A line under the
  select shows the reels the base game's strips deal it on.
- **Pattern** — which cells it copies onto: _Plus_ (up, down, left, right — the default),
  _Vertical_, _Horizontal_ or _All 8 around_. Cells off the board are skipped.
- **Base game reels it grows from** — tick the reels (1 to N). None ticked means the centre
  reel, which the row says.
- **Free spins reels it grows from** — on a game with free spins. None ticked means the same
  reels as the base game.

## Reel behaviour

Most slots roll. This panel is where a project says it does something else — and it
lives here, rather than in the Scene Editor beside the board's shape, because it is
**one fact about the game**. A reel grid node is authored per aspect ratio, so
putting the switch there would have allowed a board that rolled in portrait and
swapped in landscape.

Everything in the panel is off by default. A project that never opens it stores
nothing, and its board behaves exactly as it always has.

**Swap symbols in place — no spinning reels.** The board stops rolling. _How_ the
new symbols arrive is the swap style below. Because there is no roll left to
describe, the reel-shaped behaviours stand down while this is on — **reel
anticipation** (and its camera), **sequential reel stop** and **stacked pictures**.
None of them is lost; untick this and they come back. Everything below only applies
while this is on.

**Swap style** — how the new board gets there.

- **Drop in** — the whole board falls at once. This is the shipped behaviour and
  what you get if you never touch the field.
- **Column cascade — left to right** — the standing board drains out of the bottom
  column by column, and each column refills from the top as it empties. This is the
  "the symbols fall, and when a column is empty new ones drop in" reading.
- **Emerge — appear in place, no travel** — nothing falls, slides or drains. Each
  symbol appears on its own seat and plays its **Intro** animation right there.

**About Emerge.** The other two styles answer _"where does the board come from"_;
this one answers _"nowhere — it surfaces where it stands"_. It is the style for a
game whose symbols rise out of water, fade up, or grow into place, and you cannot
get there by shortening a fall: a fall that lands instantly is still a fall, and it
still plays its **Land** animation _after_ the movement rather than instead of it.

The animation is the whole arrival, so it is authored per symbol as the **Intro**
state in the Symbols tool — a column that only appears there once this style is on.
A symbol with no Intro binding falls back to its **Land** animation, so switching
the style on before any art is bound gives you a board that appears and plays its
ordinary landing, not an empty board.

Pair it with **Clear the board** below for the full picture: the old symbols play
their Explosion and leave, then the new ones surface.

**It governs a win as well as a spin.** On a cascading game the refills after a win
appear in place too, so the board never drops symbols in from the top — one behaviour,
not two. The symbols that did _not_ win still slide, because they are relocating rather
than arriving: the refills stack above them, so a surviving symbol genuinely changes cell
and has to be seen doing it.

**Column stagger (ms)** — shown for **Column cascade** and **Emerge**, the two
styles whose columns arrive on their own beat. It is the one knob for _"the columns
arrive at different times"_ — the gap between one column starting and the next:

- **blank** — the style's own default. For a **cascade** that is 140 ms, which sits
  beside the reels' own per-reel stagger so the sweep reads at a familiar speed. For
  an **emerge** it is **0**: "the board appears" is the style, and a sweep is a
  flourish on top of it rather than part of it.
- **short** (under a whole column's worth) — more overlap, a faster wave.
- **long** (roughly 1000 ms or more on a 5-reel board) — column 2 does not start
  until column 1 has finished: strictly **sequential**.
- **0** — every column starts together, so the whole board arrives as one.

The panel tells you what the last column pays: _"on 5 reels the last column starts
560 ms after the first"_. Past about a second in total you get a warning, because
every round is that much slower.

**Clear the board before the new symbols fall in** — available for **both** styles, and what it
does follows the style, because what is being replaced does:

- **Drop in** — the whole board clears at once, ahead of the fall.
- **Column cascade** — each column clears **on its own beat, instead of draining**. The column pops
  away rather than sliding out of the bottom of the window; the sweep, the stagger and the refill
  are otherwise identical. It is one or the other, never both — a column that popped _and_ slid out
  would play the beat twice.
- **Emerge** — each column clears **on its own beat, ahead of the symbols surfacing there**. This is
  the half that makes the old board _leave_ rather than blink out; without it, a column's old
  symbols are gone the instant its new ones appear.

However it is reached, the outgoing symbols play their **Explosion** state, authored per symbol in
the Symbols tool. A symbol with no Explosion state vanishes rather than popping.

So the three styles give you six pictures: drop-in replace, drop-in clear-then-drop, cascade
drain-and-refill, cascade pop-and-refill, emerge-in-place, and sink-then-surface.

Settings you switch off are **kept**, not deleted: tick the clear step, switch to a
column cascade to compare, and switching back restores it. The panel and the
warnings tell you when a saved setting is currently inert.

## Game modes

A mode is a different game a bonus switches into — its own board, screens, HUD and
music. The **Game modes** panel (below Reel behaviour) lists every mode the project
has, one row each:

- **Built-in** rows (chip `built-in`) are the modes every game has without authoring:
  `basegame` and `freeSpins` (game type `freegame`). Their values show greyed as
  placeholders; type into a field to override just that field, clear it to go back. An
  edited row shows `built-in · edited` and a **Reset** button.
- **The base game of a coin board** (chip `Coin board`) plays on the respin board; its
  **Board** is locked, and the _Coin board_ section switches it back to the reels.
- **Respin modes** (chip `Hold and Win · Bonus modes`) are listed here for their
  presentation fields only — label, HUD, music and the rest. They are added, renamed and
  removed in _Bonus modes_, so their **Board** is locked to the respin board and they
  have no **×**.
- **Your own modes:** type an id under the table and click **+ mode** (or Enter). The
  id must start with a letter and use only letters, digits, `_` and `-`, and must not
  already exist. **×** removes it.

The columns (in brackets, what a blank field means on your own mode):

- **Board** — what it plays on: reels, wheel, none — or the respin board, which only a
  respin mode plays on. Switching another mode's board never offers the respin board: add
  a respin mode in _Bonus modes_ instead.
- **Label** — the name the tools show (the id).
- **Game type** — the `gameType` the game runs while the mode is on; a reels mode
  pads from the padding strips of that key (the id).
- **HUD** — a Scene Editor `hud_*` screen id (the base HUD).
- **Music** — the cue played on entering (music unchanged).
- **Counter** — where the mode's counter reads from (no counter).
- **Values** — comma list of the values the mode exposes to the flow and HUD.

To show screens only while a mode plays, tag them in the Scene Editor with the role
**game mode** and this id. Only departures are saved: a field that restates a
built-in is dropped on save, so a project that never touches the panel stores no
`modes` at all. Issues appear under the panel with a `modes.<id>` path — the base
game must stay on the reels (error), and a reels mode whose game type has no padding
strips warns.

## Sounds

**Moved to [Invisible Sound](sound.md).** Which cue the game plays at each named moment
— the cascade pop, the reel-stop ladder, the landing cues, the per-symbol exceptions,
the win-tier stings — is chosen there, next to the library the cues come from and the
button that plays them.

It moved because splitting "which sound" from "the sounds" across three tools is what
let names sit bound to nothing for the whole life of the fork: the audiosprite shipped a
five-rung cascade ladder that no code path ever played, and 26 of its 53 regions had
never been heard at all.

A project set up before the move keeps playing exactly what it played. Its choices are
read out of this doc until someone saves in the sound tool, which moves them for good.

## Tumbling (cascade)

A **tumbling** (cascading) game removes the symbols that just paid, drops the ones
above them into the gap, refills from the top, and pays again on the new board — for
as long as the new board keeps paying.

The chain runs until a board pays nothing, and the round pays the **sum of every**
board in it. A spin that pays nothing to begin with does not tumble at all — the
board simply sits until the next spin.

**You normally do not set this.** It follows the win model, because for two of them
it is not a variant but the mechanic itself:

| Win model   | Winners tumble |
| ----------- | -------------- |
| **Lines**   | no             |
| **Ways**    | no             |
| **Cluster** | **yes**        |
| **Scatter** | **yes**        |

The **Winners tumble** dropdown is there for the cases that depart from that — a
cluster game you want to settle like a normal reel game, or a lines game you want to
give the tumble to. The hint under the panel tells you when the project is
overriding its type's default. Only a departure is saved, so a project that agrees
with its win model stores nothing.

**Authoring the explosion.** As a winning symbol leaves the board it plays its
**Explosion** state from the [Symbols tool](symbols-state-machine.md) — an ordinary authorable
symbol state, like Land or Win. A project that has not authored one will see the
winners simply vanish, which reads as a bug and is not one.

**Reload the game after changing it.** The tumble is dealt by the server, and the
Invisible Test Server re-reads this config on its own (see _Reaching the server_
below) — so a save plus a reload of **Live ↗** is enough to try it. Players get it
when you **Publish**.

### Collecting multipliers

A **scatter** game that tumbles also collects. Multiplier symbols land in the
refills during a cascade; when the chain ends they play their **Win** state where
they sit, fly to the middle of the board, and their values add up into one board
multiplier that multiplies the round.

There is nothing to switch on. It happens when all of this is true:

- the win model is **Scatter**;
- **Winners tumble** is on (multipliers land _in_ a tumble — with no tumble there is
  nowhere for them to land);
- the project has a symbol whose **special properties** include `multiplier`, and that
  symbol appears on a reel strip.

That last one is the gate worth knowing about: a multiplier symbol sitting in the
dictionary but on no strip can never be dealt, so the game will tumble and never
collect. The stock **scatter** template already ships `M` as a multiplier symbol and
puts it on the strips, so a project seeded from it collects out of the box.

## Free spins

The **Free spins** section sits right under _How wins are decided_. It decides
whether the game has the free-spins feature at all, and what lands it.

- **Free spins** — _on_ (the default) or _off — no free spins; scatters only pay_.
- **Trigger symbol** (only while on) — _Scatter (default) — S_ follows whichever
  symbol is your in-play scatter; or pick any symbol on the reel strips. A symbol
  that is not on the strips is listed with _(not on the strips)_ and is an error:
  it is never dealt, so free spins could never trigger.
- **How many** (only while on) — the fewest trigger symbols, **anywhere on the
  board**, that award the feature. Default **3**. Free spins retrigger on the same
  rule, so **1 or 2** is allowed only when the game has **freegame** reel strips and,
  measured exactly on them, a retrigger adds under **0.5** spins per free spin played
  (the error names the measured figure); with no freegame strips 3 is the least. More
  than the board has cells is an error too.
- **Random amount** (only while on) — _off — each row awards a fixed number_ (the
  default) or _on — a random number between two values_. It applies to both tables
  below.

Two small tables under the fields set **how many spins** are awarded:

- **Free spins awarded** — the spins for entering the feature, one row per trigger
  count. Default: one row, _3+ S → 10_.
- **Retrigger adds** — the spins added when the trigger lands again during free
  spins, the same way. Default: _3+ S → 5_ (a Book-of game: _3+ S → 10_).

A row may award at most **200** spins (its **To** too), and a table may have no
more rows than the board has cells — both errors past that. **200** is also the most
one free-spins round reaches on the Invisible Test Server: a retrigger that would
pass it awards nothing, so every round ends.

Each row is **Trigger symbols** (an editable count, shown as _3 + S_), **Spins** and,
with Random amount on, **To** — the top of the range, both ends included. A row
awards for its own count **and every count above it, up to the next row**: with rows
_3 → 1 to 3_ and _4 → 3 to 5_, three scatters award 1–3 spins and four or more award
3–5. **+ row** adds a row one count above the highest; **×** removes one (removing
the last row puts the default back). With nothing authored the table shows the
default row, so you edit from what the game does now; editing it back to the
default leaves nothing stored. A range is kept while Random amount is off — that row
then awards its **Spins** — so switching it back on restores the range.

Rows stay where you typed them while you edit; they are put in count order when you
**Save**. Two rows with the same count are an inline error under the table (and
Save stays off) rather than one of them being dropped. Also flagged: a table whose
first row starts above **How many** (that landing would award nothing — an error), a
row that is never used because a later row below the trigger count takes over (a
warning), a **To** below its **Spins** (an error), and Random amount on with no row
that has a range (a warning — the switch does nothing).

The line under the tables states the rule in force, e.g. _3 S award 1–3 free
spins, 4+ award 3–5; +5 when they land again during free spins_. The trigger is
counted on its own: a scatter keeps paying its **scatter pay** whatever triggers the
feature, and a trigger symbol that pays nothing is fine. The info page's rules state
the trigger but not the award.

**The expanding symbol (Book-of).** On a game that pays by lines, with free spins on, the section
ends with an **Expanding symbol** switch: _off — free spins play like the base game_ (the default)
or _on — one symbol is drawn to expand (Book-of)_. When free spins start, the server draws one
paying symbol; on each free spin, once it covers enough reels it fills them and pays on every line,
then the other symbols pay their lines. Switched on, a table lists every symbol that can be the
special — on the reel strips, with a line paytable, and no scatter, wild or Hold and Win symbol:

- **Weight** — its share of the draw; every symbol starts at **1**. **0** leaves it out.
- **Chance** — the weight as a percentage of the draw (_never_ at 0).
- **Expands from** — the fewest reels it must cover to expand and pay (default **3**; the Book of
  Thermopylae's top symbol expands from 2).

A line under the table states the rule in force, e.g. _H1 9.0% from 2 reels, H2 9.0% from 3
reels, …_. Its problems show under it: a weight on a symbol that cannot be the special, nothing left
to draw, **Expands from** above the reel count (errors); a threshold on a symbol that is never drawn,
or a symbol that would expand and pay nothing at that many reels (warnings). With free spins off the
switch is hidden and the block is kept; a warning says it does nothing. A project with the symbol
gets the book columns in Invisible Symbols and the expanded-win line in Win Text, and its rules page
explains the expanding symbol.

The usual trigger is the **book** — a symbol that is both **scatter** and **wild** (a game may have
only one): it lands anywhere to trigger free spins and substitutes on lines. To start a whole game
from the captured one, pick **Book of Thermopylae** in the banner's preset menu (a lines project)
and press **Reset to preset**: 5×3, ten lines, the book `S`, the captured paytable, weights and
thresholds, +10 on a retrigger and a 100× buy. Game Maker's **Create** offers the same as
_Lines → Book of Thermopylae_. Every Book-of game is a lines game with this block; there is no
separate Book-of kind any more.

**Turning free spins off.** No spin enters the feature on the Invisible Test
Server — not a natural one, not a forced one. Scatters still land and still pay
their scatter pay; to remove them altogether, take the scatter symbol off the reel
strips. The trigger and award settings are kept, so switching back on restores
them. A **coin overlay** pot whose bonus is free spins is a blocking error while they are off
(route it to another bonus, or switch free spins back on). A
**buy** mode now has nothing to sell, so it becomes a **blocking error** —
_Free spins are off, so the "bonus" buy mode has nothing to buy. Remove it in Bet
modes._ — and the config cannot be saved until you remove it (the stock templates
ship a `bonus` buy). A project with a **Hold and Win** or **pots** bonus is exempt:
a buy can buy that instead. The Bet modes section repeats a one-line reminder while
free spins are off.

**What the player reads.** The info page's rules follow the setting. With free
spins off, the **SCATTER** rule drops "3 or more trigger the Free Spins feature". With the
**Expanding symbol** on, an **EXPANDING SYMBOL** rule follows the free-spins rules ("When Free Spins
start, one symbol is chosen at random to be the expanding symbol…"); its heading and body are
translated in [Localization](/docs/localization) like the other rules.
With a trigger other than 3 scatters, it drops that sentence too and a **FREE
SPINS** rule states the trigger (_FREE SPINS — 4+ SCATTER_, or _4+ H1_ for a symbol
with no scatter/wild role).

**A game played against a partner server** (Play4Fun) is not dealt by these
settings — the partner's own math decides its free spins. They change only the
rules page and the Invisible Test Server, so on such a game set them to match the
partner's rules. The section says so on every project: the launcher cannot tell
reliably which projects a partner deals.

**The Flow does not switch free spins off.** Removing the free-spin chain in the
Flow only stops the game _presenting_ the feature — the server still decides to
enter it. This section is the switch.

**Reaching the server.** The test server's mock reads this from the game's config
like the rest of the math (see _Reaching the server_ below): **save, reload Live
↗** to try it; players get it at the next **Publish**. A trigger symbol the test
server has no name for (outside the standard `H1`–`H5`, `L1`–`L5`, `W`, `M`, `S`)
cannot reach it: the server keeps its own 3-scatter rule and the launcher logs a
warning naming the project. A **partner server** (Play4Fun) decides its own
outcomes — a game played there must have the same rule in the partner's math.

## Big win tiers

By default the game uses a built-in table of win levels (BIG / SUPER / MEGA / EPIC /
MAX and the smaller bands below them), and the win each spin lands on is computed
from a fixed threshold ladder. The **Big win tiers** panel lets a project replace the
CELEBRATIONS with its own — however many big tiers it wants, named, with its own
thresholds.

This panel owns tier **structure only** — how many big tiers there are, their names,
thresholds, order, and escalation. Each tier's **presentation** — the rig bundle,
intro / idle / outro animations, duration, and SFX / BGM — is authored on the **Win
Overlay** component in the Scene Editor, which reads these tiers **by alias** and
renders one presentation group per tier, so the two stay in sync (see
[the component guide](./component-editor.md)).

The panel shows only the **big-win** tiers. The smaller win bands (the floor that
makes modest wins present as a plain count-up number) are engine plumbing, so they
are **managed automatically** from the game type's default and hidden here — a note
under the list reports how many are in effect. This keeps the ladder valid (a big
tier always sits above a low floor) without asking the author to tune plumbing.

Each big tier has:

- a **name** (the caption, e.g. "BIG WIN") and its **alias** (a stable id, set when
  you add the tier — the key the Win Overlay component's presentation group binds to);
- an amount **threshold** — the win as a multiple of the total bet at or above which
  the tier applies. Thresholds ascend down the list.

The rig bundle, animation names and duration are **not** on this panel — set them on
the Win Overlay component per tier (a rig picker + intro / idle / outro dropdowns of
that rig's animations + duration). A tier's **sounds** are in
[Invisible Sound](sound.md) → **Win tiers**.

Reorder tiers with the ↑ / ↓ arrows. **Load default big wins** (shown when empty)
seeds the game type's default ladder — managed floor plus its big tiers — so you can
rename, trim, or retune. Removing every big tier reverts to the built-in behaviour.
The read-out strip at the top previews the big tiers.

**Sequential escalation** (the checkbox): when on, a win that lands on tier N plays
each tier from the escalation start up to N in sequence — tier A's intro + idle,
then tier B's, … then the final tier's intro + idle + outro (the outro plays only on
the final tier), all over ONE continuous count-up to the final amount. **Start from**
picks where the chain begins (default: the first big tier). Off ⇒ a win plays only
its own tier, exactly as the built-in table does.

Leaving the whole panel empty keeps the built-in table and the built-in ladder —
byte-identical to a game that never touched it.

## Game info

The **Game info** card (slots only) edits the in-game info pages — what the **PAYTABLE** and
**INFO** buttons open. The rules text is generated from this config (it follows the features,
counts and figures you set above); this card orders, hides and renames the pages, rewords or hides
a rule, gives a rule its picture, adds your own rules and pages, and sets the page's font, colours
and height. It saves with the rest of the config (**Save**). The **globe** icon on its header opens
[Invisible Localization](localization.md) for the project, where every one of these strings is
listed for translation.

- **Font and colours** (top row) — _Font_ lists the project's web fonts from Invisible Font Maker
  and the shared library (a bitmap font cannot draw the coded page); _Engine default_ stores
  nothing. Five colours: _Title_ (the page's name), _Heading_ (each rule's heading — it follows the
  title's colour until you pick one), _Text_ (rule bodies), _Accent_ (buttons, the scrollbar) and
  _Background_ (the dim drawn over the game behind the page). Each shows the colour the game draws
  with "default" until you pick one; the **reset** icon beside a picked colour goes back to the
  default. _Opacity_ (0–100%) is how much of the game the background hides: 100% hides it, 0%
  leaves it in full view; the engine's is 92%, and setting it back to 92% stores nothing. The
  preview follows the slider as you drag; the config changes when you let go.
- **Page bottom** (second row) — one field per layout (_Desktop_, _Landscape_, _Tablet_,
  _Portrait_): where the info page and its background stop, in pixels up from the bottom of that
  layout's reference screen, so the bottom HUD (balance, bet, spin) stays visible under the page.
  An empty field is the engine's default, shown in grey (278 / 297 / 362 / 714): just above the
  whole stock HUD, its Balance / Win / Bet readouts included, so you only need a figure when your
  own HUD is taller or shorter. (On Landscape the stock AUTO SPIN / BET / TURBO column beside the
  board is not part of the bottom HUD: the page stops to the left of it on its own, so it stays visible too.) The **reset** icon beside a filled field goes back to the default, and so does
  typing the default itself. A figure typed past the layout's limit (540 on Desktop and
  Landscape, 900 on Tablet and Portrait) is brought back to it when you leave the field, and a
  negative one to 0.
- **Page right** (third row) — the same four fields for the page's right edge: where the info
  page, its background and its own buttons stop, in pixels in from the right edge of that layout's
  reference screen, so a HUD column beside the board stays visible. The grey default is 0 on
  _Desktop_, _Tablet_ and _Portrait_ (no right edge: the page fills the screen) and 227 on
  _Landscape_, just left of the stock AUTO SPIN / BET / TURBO column. Type a larger figure when
  your own HUD has a wider column, or 0 on _Landscape_ when it has none. The **reset** icon and
  typing the default go back to the default, as for the bottom. A figure typed past the layout's
  limit (768 on Desktop, Landscape and Tablet, 432 on Portrait — the page keeps 60% of the
  width) is brought back to it when you leave the field, and a negative one to 0.

  A config pasted in with a bottom or a right past the limit is not rewritten: the reason shows in
  red under that row, and the config cannot save until the figure is fixed.

- **Use captured pictures** (fourth row, a tick box, on by default) — a _captured_ picture is a
  screenshot of a rule's feature in play, taken by the pipeline in the game's own art and kept
  with the project's images. While the box is ticked, a rule that has one shows it by default in
  place of its symbol, large and above its text. A picture you pick for a rule, or removing its
  picture, still wins. Unticked, every rule goes back to its symbol; the captured images stay in
  the project (the **Images** tab) and ticking the box brings them back. Beside the box: how many
  captured pictures the project holds (_2 captured_, or _None captured yet_).

  **Capture feature pictures** (the camera button at the end of that row; hover its ⓘ for what it
  does) takes them. The pipeline plays each feature of the game in a headless browser and keeps
  one picture of the board per rule: the scatter, the free spins award and retrigger, line wins,
  how wins pay, and — where the game has them — expanding or growing wilds, a Book-of expanding
  symbol, Hold and Win respins and pots. It takes a few minutes and runs on the server, so you can keep editing, switch tools or close the
  page; the row shows where it stands when you come back. A new capture replaces the earlier
  picture of the same rule.

  - **It plays the saved config.** Unsaved edits are not in the pictures, and capturing does not
    save: press **Save** first if they should be. With unsaved edits the button's tooltip says so.
  - **What the row says:**
    - nothing — no capture has run for this project;
    - _Preparing the capture…_, then _Capturing 5 pictures…_ — one is running. The button is off
      until it ends: a project has one capture at a time, whoever started it;
    - _Up to date_, or _Up to date, 1 skipped_ — the last capture's result (the number of
      pictures is the count beside the tick box). **Why**, beside it, lists each skipped
      rule and the reason (a wait timed out, the game has no such feature in play…). The new
      pictures show on their rules straight away, without a reload;
    - _This game has no feature to picture_ — none of its rules has a capture;
    - _Capture failed: …_ or _Capture timed out: …_, in red — nothing was taken, with the reason
      (**Why** lists the rules when they failed for different reasons). The rules keep the
      pictures they had. A capture is given up after 20 minutes. Press the button to try again.
      A reason that says the capture service is _probably an old build_ is one for an admin: the
      service has to be redeployed before a capture can take anything;
    - _Pictures are older than the game's art — capture again_, in amber — the symbol art, the
      main layout or the grid changed since the newest capture. The old pictures still show;
      press the button to retake them. Text, paytable and RTP changes never cause it, and
      neither does a new engine release;
    - _Capture is not set up_ — this launcher has no capture service; the button is off. Images
      you upload yourself (the **Images** tab) still work.
  - The button is also off while another author holds the config (read-only).
  - **Publish can take them too.** Where an admin has switched it on for this launcher (it is
    off by default), publishing from [Invisible Game Maker](./game-maker.md) captures the
    pictures when a rule has none or the art has changed, after the game is live, and the row
    here shows that capture the same way. You then only need the button to see the pictures
    before you publish. Until it is switched on, this button is the only way to take them.

- **Pages** (left list) — every page in the order the game shows them, hidden ones too (greyed,
  tagged _hidden_). By default: PAYTABLE, GAME RULES, your own pages, PAYLINES. **INFO** in the game
  opens on the first page after the paytable (GAME RULES unless you move another above it). Click one to edit it; drag a row, or use its **↑ / ↓**, to reorder. An amber
  **!** marks a page with a problem or a stale rewording. **＋ Rules page** adds a page of your own.
- **The selected page** — _Title_ renames it (empty goes back to the generated title); _Hide_
  leaves it out of the game. The **GAME RULES** page cannot be hidden (it holds the max win, RTP
  and malfunction rules). A page you added has a **bin** to delete it. The PAYTABLE and PAYLINES
  pages are drawn from the math, so they only rename, hide and reorder. The PAYTABLE lists symbols
  from the highest pay to the lowest, whatever their order in **Symbols**; a scatter is placed by
  what it pays at the same bet.
- **Rules** (one card per rule on a rules page) — the heading, its id, and tags: _operator_ (shown
  only when the operator turns it on — the RTPs, bet range, credit value), _custom_, _hidden_,
  _stale_. A generated rule shows its generated text; tick **Reword** to write your own heading and
  body (an empty or unchanged field keeps the generated one; unticking drops your wording). Your
  wording remembers the generated text it was written against: when that text later changes (a
  figure moved — say the award went from 10 to 12 spins), the rule is tagged **stale** and an amber
  bar offers **Accept new text** (keep your wording, now checked against the new text) or
  **Revert** (back to the generated text). _Hide_ leaves a rule out; MAX WIN, RTP and MALFUNCTION
  cannot be hidden. Drag a rule's **⋮⋮** or use **↑ / ↓** to reorder. **＋ Rule** adds a rule of
  your own (heading, body, picture; a rule needs a body); its **bin** deletes it. A text field
  takes what you type and writes it when you leave the field (or press Enter), so the preview
  follows then. An **orphaned override** row under the rules names a
  rule you reworded or hid that the game no longer generates (the feature was turned off); it does
  nothing, and its **bin** removes it.
- **A rule's picture** (the row under its heading) — the button shows the picture the game draws
  beside the rule: a thumbnail and its name, tagged _default_ when it is the one the game gives the
  rule by itself (the wild on WILD, the scatter on SCATTER, the trigger symbol on the free-spins
  rules, a coin on Hold and Win…), or _No picture_. A rule with a captured picture defaults to
  that instead (see **Use captured pictures**): the button then reads `auto-<rule>.webp`, tagged
  _default_ and _captured_. Click it to open the picker, which has three sources:
  - **Symbols** — every symbol of the dictionary, drawn in its static art from
    [Invisible Symbols](symbols-state-machine.md). Click one to use it. A symbol whose box shows
    only its id has no static art the info page can draw (none bound, or a flipbook).
  - **Art** — any region of the project's atlases and sheets, through the same region picker the
    Scene Editor uses: open a sheet, click a frame. Its **×** goes back to the default. A picked
    region ships with the game on the next publish even if no scene places it.
  - **Images** — image files kept with this project, for a screenshot of the feature a rule
    explains. The **+** icon uploads (several files at once), and so does dropping files on the
    tab; the count beside it is how many the project holds, of 24. A file must be a PNG, WebP or
    JPEG, at most 1 MB and 1600 px on its longer side, and not an animation. What is refused is
    listed under the bar, by file, with the reason ("An info image is at most 1 MB; this one is
    2.4 MB."); the other files of the same upload still go in. The name is made from your file's
    name (lower case, spaces to `-`, numbered when taken — `Free Spins.PNG` becomes
    `free-spins.png`), and the extension is the file's real type, whatever it was called. A
    JPEG photo is stored without what its camera wrote into it (where and when it was taken, the
    device, comments); the picture itself is not re-encoded, and it stays turned the way it was.
    Click a
    thumbnail to use it; hover for its pixel size and weight. An image no shown rule uses has a
    **bin** on its thumbnail: it asks first, then removes the file from the project. An image a
    rule shows has no bin — give that rule another picture and **Save** first (the server refuses
    the delete while the saved game info still shows it, and says so). Images are uploaded and
    deleted at once, not on Save; picking one for a rule is saved with the config. The game
    ships only the images its shown rules use, and loads one when its info page first opens.
    A captured picture is listed here too, tagged _captured_ (hover names the rule it was taken
    for), and any rule can pick it. It has no bin while a shown rule shows it by default: give
    that rule another picture or none, or untick **Use captured pictures**, and **Save** first.

  While a rule has a picture, two menus beside the button set its **size** (_Small_, _Medium_,
  _Large_) and its **side** (_Left_, _Right_ of the text, or _Above_ it). The **bin** at the end
  of the row removes the picture (also a default one, captured or not); the **reset** icon, shown
  when the rule has a default picture and is not showing it, brings that back — the captured one
  when the rule has one and the box is ticked, else its symbol. Problems show in the rule's card: a
  picture naming a symbol the game does not have (amber — it draws nothing), an image the project
  does not have (amber — it draws nothing; upload it again or pick another), or an art picture
  that does not name its sheet (red — pick it again in the Art tab).

  **Size and side for an image.** A symbol or art picture is a small square beside its text, so
  it starts _Medium_, _Left_. A screenshot starts **_Large_, _Above_**: it stands over its text,
  as wide as the rules column allows. For an image the size is how much of the rules list's
  height the picture may take — _Small_ 20%, _Medium_ 30%, _Large_ 45% — and, when it stands
  _Left_ or _Right_ of the text, the same share of the column's width; _Above_ it may use the
  whole column. The image is fitted inside that box at its own proportions and is never drawn
  larger than the file, so a small file stays small: on Desktop a 1280 × 720 screenshot at
  _Large_, _Above_ is about 503 × 283 of the 1920 × 1080 screen, and a 400 × 225 one stays
  400 × 225. The box follows the layout (a taller page gives a taller picture), so check each
  one in the preview.

- **Preview** (right) — the selected page as the coded info screen states it, with every operator
  figure on (a sample bet range and credit value), in the chosen font and colours, over a chequered
  stand-in for the game so the background's opacity reads. Pictures are drawn at their size and
  side; a rig symbol is a still of its static animation; an image is drawn at the share of the
  rules column the game gives it on the layout picked under the preview, so switching the layout
  resizes it. Under it, a small frame draws the page
  on one layout — pick _Desktop_, _Landscape_, _Tablet_ or _Portrait_ (clicking into a _Page
  bottom_ or _Page right_ field picks that layout): the page's background, the strip left to the
  HUD below the dashed line, a second strip on the right when the page has a right edge on that
  layout, and the figures under the frame. The preview above stops at the same right edge, so on
  _Landscape_ the page is narrower and the chequered game shows beside it. The frame is the
  layout's default reference screen (1920 × 1080, 1920 × 1920 for tablet, 1080 × 1920 for
  portrait).

Your wording never changes a figure, and the generated text keeps following the config: change the
award table and the generated sentence changes with it (your wording is flagged, not rewritten).
An un-touched card stores nothing, so the game shows the generated pages.

## Testing: win chance

The **Testing** panel's **Win chance** makes a game win more often **while you test it on the
[Invisible Test Server](test-server.md)**: _Off (×1)_, _×2_, _×3_, _×5_ or _×10_. At ×N, a base
spin that pays nothing (no line, ways, cluster or scatter win, no scatter pay, and no free-spins
trigger) is dealt again, up to N deals in all, for a board that **pays a win without triggering the
bonus**; the first such board is kept, else the spin's own deal. So the boost adds line (ways,
cluster, scatter) wins and the bonus keeps its own rate: ×5 turns a lines game that pays one spin in
seven into one that pays about one in two, and ×10 into about three in four.

- It changes **only what the Test Server's mock deals**. The pays, the strips and the RTP stay as
  authored, and a delivered game or a real game server never reads it.
- Bought rounds, forced rounds and free spins are never boosted.
- An authoring link plays it as soon as you **save**; the published game's players get it on the
  next **Publish**, like every other config change.
- A Hold and Win game is dealt by its own mock, which ignores it; the panel says so.
- _Off_ stores nothing, so a project that never touched the panel is unchanged.

## Server-defined paylines

The **paylines** panel is **read-only** and reflects the **server (RGS)**: at runtime
the game takes its active lines from the RGS's declared `availablePayLines`, and the
in-play symbol set from the RGS's `symbols`. So the panel doesn't render the saved
config's lines — when the page opens it **auto-loads the game's real line set from its
mock RGS** (a best-effort, side-effect-free read of a fresh heartbeat) and shows those,
so the tool reflects what actually ships (e.g. Book of Borut deals 10 lines, not 20
authored). If the project has no mock RGS, or the RGS is unreachable, the panel falls
back to rendering the saved config's lines and says so. Either way the shape is a
view, not an editor. **Reel strips are no longer a panel** — the cosmetic spin strips
are server-defined / auto-generated from the in-play set at runtime, so there was
nothing left to author.

You still author **one** thing on the paylines panel: each line's **colour** swatch.
The game draws that line's win in this colour and broadcasts it so assets shown on the
win can pick it up (leave it unset to use the single default from the Symbols tool).
Colours are keyed by line **index**, so they line up with the server's lines in order
(a line past the end of the authored config keys its colour by its 1-based position).

When there is **no** server declaration (a stock dev build, or the real engine RGS),
the game falls back to the authored/compiled paylines and strips exactly as before.

## The strips are the gate

The **dictionary** (Symbols panel) describes every symbol the game _can draw_ — art,
properties, payouts. The **strips** describe what the game _actually deals_. A symbol
can legitimately sit in the dictionary and appear on no strip; when it does, the tool
marks it **unused** and warns that its paytable advertises a payout no one can win.
This is the one rule that keeps a game from advertising symbols it never deals. With
the strips now server-defined, the in-play set — and so the **in play** / **unused**
badges — reflect the server's declared symbols at runtime.

Clicking **unused** puts the symbol on the strips. A line symbol (one with no Hold and Win
role) goes on every strip except a respin mode's, so it never shows on the Hold and Win
board; a coin, jackpot, blank or other role symbol goes on every strip. A line symbol
already on a respin strip is flagged with a warning: set it **unused**, then **in play**
again, and it comes back on the base strips only.

A coin overlay's pot token is the one symbol that reaches the board without a
strip: it drops **over** a cell and flies into its pot. So it is not in the Symbols table
but in a section of its own, **Coins**, with no badge: whether a coin is used, and which
pot it fills, is the overlay's call. Add or remove its pot under **Coin overlay**. (A coin
cannot go on the reels: it would land as a symbol, which the validator refuses.)

The badges also decide what [Invisible Symbols](symbols-state-machine.md) lists: every
symbol **in play** gets a row there to bind its art, and an **unused** one does not
appear at all. The overlay's coins get rows too, grouped under **Coins** after the
symbols. Save here, then reload that page. The same set fills every symbol dropdown in
[Invisible Flow](flow.md), in the same order.

They decide the game too: once saved, an **unused** symbol is never dealt by our test
server (any kind, its Book-of expanding special and Hold and Win coins, specials and
meters included, forced outcomes too), never flickers past on the spinning reels and
never shows in the book shuffle. A Hold and Win game needs its coins, so taking its
coin symbol off the reels is refused while its coin table pays cash coins. Until a
project saves its config the game plays the engine's built-in lines config, as the
banner at the top says (for lines, cluster, Book-of and custom kinds that is this
template). A partner's own server deals what its math says. Our test server deals a
lines game only the engine's own symbol names (`H1`–`H5`, `L1`–`L5`, `S`, `W`, `M`) and
a Book-of game only `H1`–`H4`, `L1`–`L5` and `S`: a symbol named otherwise is never
dealt, and a project with none of those in play is dealt its default set.

> The generated spin strips are **cosmetic** — the blur filler the reels cycle
> through. They are **not** the real weighted math strips (the math team owns those,
> and they never reach the client). A symbol's presence on a strip is only whether it
> flickers past during a spin, not a hit rate or an RTP contribution.

## Bet modes: math + presentation

Each bet mode is one card, read top to bottom as four labelled blocks:

| Block             | What it holds                                                                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Math**          | Cost × (a multiple of the base bet), RTP, Max win ×, and the **Feature** / **Buy bonus** toggles — the engine config shape the math team ships. |
| **Menu**          | **Kind**, **Order**, the **Card** component; on a non-base mode **HUD switch** (ante only), **Operator can switch off** and **Filler symbols**. |
| **Copy**          | **Title**, **Button**, **Bet label**, **Description**, **Dialog**.                                                                              |
| **Card graphics** | Per-mode overrides of the card component's params, clustered by the group each param declares (Panel · Icon · rig · Button).                    |

The card is **colour-coded by kind** — a blue rail for `base`, gold for `buy`, teal
for `ante` — matching the chip this mode gets in the menu preview above, so a card
and its chip are recognisably the same mode. The header repeats the kind and the
mode's cost as tags.

- **Kind** — `base`, a persistent `ante`, or a one-shot `buy`. Leave it on
  **auto → <derived>** and the tool derives it from the math (a Buy-bonus mode ⇒
  `buy`, otherwise `base`). `ante` — a stake toggle that stays on across spins —
  **must be set explicitly**; the math's two booleans can't express a persistent
  toggle, so nothing derives it for you.
- **Order** — the mode's position in the menu. Leave it blank (**auto**) and the
  card keeps its authoring order; set a number on one card to move just that one
  without renumbering the rest.
- **HUD switch** (an `ante` only) — the ante is armed by an on/off button in the HUD
  instead of being a card in the buy menu. Place a Button in the HUD scene with action
  **ante on/off** and **Shows during** = **Ante switch available**: it lights while the
  ante is on, greys out while a round plays, and the bet readout shows the ante's price.
  The buy-bonus button then always opens the menu.
- **Filler symbols** — tick the symbols the reels show while they **spin** with this
  mode as the stake (e.g. COIN, COLLECT and BLANK for an ante that only deals coins).
  Each reel rolls its own base strip with every other symbol taken out, so a symbol
  that only lands on reel 3 still only rolls there. Presentation only: what lands is
  the server's. None ticked ⇒ the reels roll the base strips.
- **Operator can switch off** — tick it when the operator may turn this ante or buy
  off (the server then refuses its bet). A refusal then drops that card or switch for
  the session, returns to the base bet, keeps the board on screen and shows "This
  option is not available right now." in the game's message host (translate it in
  Invisible Localization, HUD texts). Unticked, a refusal is an error, as before.
- **Copy** — the text the card shows: **Title**, **Button** (the call-to-action,
  e.g. PLAY / BUY / ACTIVATE), **Bet label** (the HUD "BET" caption), plus a
  **Description** and a **Dialog** (the buy-confirmation body). Blank fields fall
  back to a legible default — the mode's key as its title and a verb matched to
  its kind — so an un-authored mode still renders a working menu.
- **Card graphics** — override any param the mode's card declares (panel frame and
  tint, the card's main image, a rig accent, the button/ribbon frame, …). Blank
  inherits the card component's own authored default, so you only set what differs
  between modes.

> **If a word is painted into the artwork, no field here can change it.** A ribbon
> frame whose image already reads "BUY FEATURE" will keep saying that whatever you
> type in **Button** — and it can't be translated either. Point the frame at a blank
> ribbon and let the Button text draw on top, or ship per-language art.

Above the cards, a read-only **menu preview** shows the resolved, ordered menu as
chips — each chip shows the resolved **title** and **cost×**, coloured and
labelled (on hover) by its **kind** — so you can see the effect of your Kind and
Order choices as you edit, exactly as the game will build the menu.

The copy is authored here as **source text** only. It's translated in the
**Invisible Localization** tool, which auto-collects these strings into its "Bet
modes" section; a translation you write there lands in-game.

## Importing the paytable from the server

The info page shows the paytable authored **here**; the server pays its **own** math.
When they disagree the game warns in the browser console at boot, but it never fixes
it for you. **Import paytable from server** (Symbols panel, above the table) is how
you fix it on purpose:

1. Click **Import paytable from server**. The tool reads the paytable your published
   game's server declares (a read-only heartbeat — no bet, no round). If the project
   has several published games, pick which server in the dialog.
2. Review. Each dictionary symbol the server prices shows **Now** → **Server**, or
   **unchanged** when they already agree. The server's own name is shown next to
   yours (e.g. `H1 PIC1`). The server's **scatter** row is imported too: it lands on
   your scatter symbol's paytable and carries a small **scatter** tag in the table.
   Line rows pay × the line bet, scatter rows × the total bet. Below the table:
   - **Skipped** — symbols the server prices that this project's dictionary does not
     have (or a scatter row naming a symbol that isn't a scatter here). They are
     never added; add the symbol first if you want it.
   - **Left as authored** — symbols you price that the server declares no line row for.
     The import doesn't touch them.
3. **Apply N changes** writes the changed rows into the page (the page shows
   **Unsaved**). Nothing is stored until you **Save**, which runs the same
   conflict check as any other edit. **Cancel** changes nothing.

The button is disabled — with _Publish the game first_ — until the project has a
published game on the Invisible Test Server. Rows are imported as `count:multiplier`
pairs in ascending order, with zero pays dropped.

### Naming symbols by what the server pays

The dialog can also rename your line symbols after what the server pays, so the
names tell the artist which symbols are the big ones. Tick **Name symbols by what
the server pays**. Each server symbol is listed with its top pay (the longest run),
a **Tier** and its new name:

- **H** — pays at least 40% of the top symbol; **M** — at least 15%; **L** — the
  rest. Within a tier the higher payer gets the lower number (`H1` is the top
  symbol).
- Change a symbol's **Tier** to move it by hand; the numbers follow.

**Apply** renames the symbols everywhere in this config (paytable, strips, bet
modes, triggers…), remembers which server symbol each name stands for, and writes
the pay rows. The game then reads the server through these names. Once a project
uses them, the box stays ticked, so every later import keeps the names in step with
the server. Art you already made in Invisible Symbols stays under the old name: the
dialog lists it, and you move it there. Projects that never tick the box keep the
usual names (`H1`–`H5`, `L1`–`L5`).

## Importing from a pasted capture

A partner's server can't be read from the launcher — it turns away requests that
don't come from a real browser. So for a partner game you bring its paytable in by
hand: **Import from a pasted capture** (Symbols panel, beside the server import).

1. On the partner's game, open the browser's developer tools → **Network**, reload,
   and copy the **response** of the first game request — the one carrying the
   `config` event. A `copy(eaSniffed)` dump from `scripts/console-sniffer.js` works
   too.
2. Click **Import from a pasted capture**, paste it into the box, and optionally fill
   **Captured from** (which partner game it came from). Click **Read the capture**.
3. The same review dialog as the server import opens. Its button reads **Apply N
   changes and keep as reference**, or **Keep as reference** when nothing differs.
   Either way the capture is kept as the project's **partner reference** (below).
   Nothing is saved until you **Save**.

If the paste isn't JSON, or has no `config` in it, the dialog says so and nothing
changes.

## The partner reference and the Publish check

Once a capture is kept, `/config` compares the paytable you've authored — line rows
and the scatter row — against it, live, including unsaved edits. When they disagree,
a **red box** at the top of the page lists every row that differs.

That disagreement also stops the game shipping, because the info page would quote
prices the partner's server doesn't pay:

- **Publish** in [Invisible Game Maker](game-maker.md) refuses the game. An admin
  can publish anyway after confirming.
- **Desktop publish / delivery builds** stop at the bake too, listing the rows, unless
  run with `--allow-paytable-drift`.

Fix the rows (or re-import the capture) and Save to clear it. **Forget it**, on the
Partner reference line, removes the reference altogether. A project that never kept
a capture is never blocked.

## Pasting in a config from the math team

A Invisible Engine config arrives as JSON. Click **raw JSON** (top of the page), paste
it, and **Apply** — the same validation a save runs checks it first. The snake_case
fields the export uses (`special_properties`, `max_win`) are kept verbatim.

A config with the older `holdAndWin` / `potsOverlay` blocks is fine to paste: the page turns
them into the **Coin overlay** and **Bonus modes** form (`coinOverlay`, and a respin mode's rules
on its `modes` entry), and that is what it saves. The server writes the older blocks back
alongside on every save, for what still reads them.

A 3D game's config holds two blocks no section of this page edits: `arcade.world3d` (its level,
motion and spawns) and `models` (the project's model defaults). Raw JSON shows both, and **Apply**
takes them as the text has them: leave a block in and it is kept, edit it and the edit is applied,
delete it and the next Save stores the config without it.

The same goes for a character's sheet (`view`, `source`, `draw` and `actions` on an
`arcade.characters` entry) and an online class's `sheet`: **Apply** takes them as the text has
them.

## Errors vs warnings

- **Errors block a save.** A payline pointing off the grid, a reel-count mismatch, a
  strip dealing a symbol with no dictionary entry — the game would visibly
  misbehave, so the config can't ship until they're fixed. They're listed at the top
  and against the panel that owns them.
- **Warnings don't block.** A config that renders but lies — a paytable row for a
  symbol no strip deals — saves, but the tool says so.

## Template default & reset

A project that has never authored a config opens on its **game-type template
default** (the banner says so). Save to make it the project's own. **Reset to
template default** restores that starting point at any time.

**Reset to template default** and **Reset to preset** both keep a 3D game's `arcade.world3d` and
`models` blocks (see _Pasting in a config from the math team_) exactly as they are; the preset's
confirmation says so when the config holds one.

A reset replaces the characters, so the character sheets on them and the online classes' links
to those sheets go with them. When the config holds any, both resets ask first and say how many
(**Reset to template default** otherwise resets without asking). Nothing is saved until you
press Save; once saved, **History** can bring the previous config back. Changing the **Family**
of an arcade game with sheets asks the same way.

## Version history

**History…** in the top bar lists earlier saved versions of this project's config, newest
first. Each save keeps a copy of the version it replaces (at most one every five minutes; the
newest 20 are kept), and an **Overwrite** of someone else's save always keeps one. Pick a
version and **Restore**: it is saved like any other save — refused with a reload prompt if
someone else saved since you opened the page — and it keeps a copy of the version it replaces,
so a restore can be undone from the same list. The page reloads afterwards. Restoring is
disabled while another author holds the project.

## Making a ways game

Three steps, and step 3 is the one people miss.

1. **Set the project's game type to `ways`** (project settings). This decides which
   template the config opens on and which mock RGS the game is dealt by.
2. **Open this tool.** A project that hasn't authored a config yet opens on the
   `ways` template, which already has the win model set (pays left to right, from
   3 adjacent reels).
3. **Save.** ⚠️ **This is required, even if you change nothing.** The game only ever
   ships an **authored** config — a project that has never saved one ships no config
   at all and falls back to the compiled lines template. A game type set but never
   saved is exactly why a "ways" project still plays like lines.

Then reload the game. For a project that **already has a saved config** (so it won't
pick up the ways template), just set _How wins are decided_ → **Ways** and save.

**How to tell it worked**, in the running game:

- Wins cover **several cells on the same reel** — a payline can only ever light one
  row per reel, so this is the visible proof.
- The info page has **no payline diagram** (there are no lines to draw).
- The browser console carries a `[game-config]` note saying the config declares a
  ways win model.

## How it reaches the game

Pure config, no assets, so it travels verbatim through the bake — no export/pull
step. On save it lands in the project's cloud storage and the game resolves **your
authored config → the baked config → the compiled template**, in that order. An
un-authored project falls all the way through to the compiled template and is
byte-identical to a stock build.

Who sees a save when:

- **You, on the game's Live ↗ link** (and the launcher's Games cards) — within seconds.
- **Players** (the Game Maker's **Play ↗** / the published URL) — only after the next
  **Publish**, which freezes the config into a new published version. See
  [Game Maker](game-maker.md).
- **A desktop build** — on its next build.

## Reaching the server

The half of this config that is **math** — the grid, paylines, which symbols are in
play, the win model, tumbling, free spins — has to be dealt by the RGS, not just drawn by the
client. On the Invisible Test Server it is, and the server always deals **the same
version of this config the game you opened is drawing**:

- **Live ↗** (and the game cards on the launcher home) open an _authoring_ boot:
  the game draws the config as you last **saved** it, and the server's authoring mock
  re-reads the saved config within a few seconds. So to try a change: **save, reload
  Live ↗, done** — no publish needed.
- **Play**, and the URL you copy for players, open the **published** game: it draws
  the config as it was at the last **Publish**, and the server deals exactly that,
  however much you have edited since. Your change reaches players when you Publish
  (and a rollback in Game Maker takes the server back with it).

There is no way for either game to be dealt a different board from the one it draws.

Two cases where client and server disagree, both of which the game says out loud in
the browser console as a `[game-config]` error naming both boards:

- **A game published before this existed** (or built through the desktop launcher).
  Its server entry has no pointer back to this config, so it keeps dealing whatever
  the last publish froze. **Publish it once** and it follows from then on.
- **A real RGS.** A production server owns its own certified math and does not
  follow the client — there, the config has to be set to the board the server deals.

## Traps

- **You changed the math, reloaded with Play ↗, and nothing changed.** — Working as intended: a
  player's game (**Play ↗**, **Copy URL**) and the board the server deals it both stay on the
  last Publish. Test config changes with **Live ↗** in [Game Maker](game-maker.md), and
  **Publish** when players should get them.
- **A change to the board broke the round that was open in another tab.** — When the board a game
  is dealt changes (a save, for **Live ↗** tabs; a Publish or rollback, for **Play ↗** tabs), the
  test server drops rounds dealt on the old one (balances are kept). Reload those tabs.
- **You removed the free-spin chain in the Flow and free spins still happen.** — The Flow only
  presents the feature; the server decides to enter it. Turn free spins off in the **Free spins**
  section (see _Free spins_ above), save, and reload **Live ↗**.
- **A mode's Card graphics don't show in the Scene or Component Editor.** — Both editors draw each
  card with its component's own defaults; a mode's **Card graphics** are applied only when the
  running game builds its buy menu. Open the buy menu in the game (Game Maker's **Live ↗**) to
  check them.

See the design plan in `docs/design/invisible-game-config.md`.
