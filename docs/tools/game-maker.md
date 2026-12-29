# Invisible Game Maker

Turn an online-authored project into a published, playable game — no desktop
launcher, no per-game repo, no build. Pick a client and a game type, name it, and
the tool creates the project + its cloud scaffold; author it with the editor and
asset tools, then click **Publish** and the game is immediately playable against a
mock RGS.

## What it is

The missing rung in the all-online pipeline. Everything else is already authored
in the browser — create the project, lay out scenes from a game-type template,
make atlases / sheets / fonts / symbols / strings — but until now the only way to
_ship_ that into a runnable game was to drop to the CLI, stand up a standalone
GitHub repo, and click **Build & publish** in the desktop launcher. Game Maker
closes that gap.

It does so with **one prebuilt generic engine runtime** that boots any project
from its authoring data. "Publish" is therefore a **data + manifest operation, not
a build** — it freezes the project's current data as a **published version** and
re-registers the game; it never rebuilds a bundle. Players always get the published
version; your later edits reach them only when you publish again.

- **Where it runs:** the launcher itself, at `/game-maker` — a real full-page
  route inside `(app)`, behind the auth + role gate. It is **never an iframe** and
  never a redirect; it renders the shared tool top bar like every other launcher
  tool. The published game plays elsewhere, on the Invisible Test Server at
  `https://games.invisiblewall.org/<key>/`.
- **Access:** the `gameMaker` tool, granted by default to `admin`, `developer` and
  `pipelineTester` roles (overridable per role/user in the admin panel like any tool). **Creating**
  a project is available to any holder of the tool; **Publishing** additionally requires the
  **Build & publish games** (`gamePublish`) capability, which is default-ON for `admin` **only** —
  a `developer` or `pipelineTester` sees the page but gets a 403 on Publish until it is granted per
  role or per user in `/admin → Roles`. The same one capability
  covers the whole chain — this page's Publish, the bulk republish, and every step of a
  desktop ☁ Publish — so a granted role works end to end.

## How to use it

The page has two cards: **Create a game** and **Your projects**. Each project in
the second card shows what kind of game it is and which features it uses, can be
filtered/sorted/grouped by client, can be duplicated onto a new key, and can take the pots
overlay add-on.

### Create a game

1. Fill in the **Name** (e.g. `Book of Borut`). As you type, a URL-safe **Key**
   is auto-derived (lowercased, non-alphanumerics collapsed to `-`); it stops
   auto-following once you edit the Key by hand. The key must match
   `a-z 0-9 _ -` (max 64 characters) and becomes the project key **and** the
   eventual game key.
2. Pick a **Client** from the dropdown, or leave it **Unassigned**.
3. Pick a **Game type**. The list is the same union the `/admin` create-project
   action offers — the built-in scene sets (`lines`, `ways`, `cluster`,
   `scatter`, `holdAndWin`, `match3`, `arcade`, `card`, `pack`) plus any author-created custom kinds. The game type seeds
   the project's starting layout template. There is no **Book of** game type: a Book-of game is a
   **Lines** game with the expanding symbol.
   - **Lines** shows a **Preset** dropdown: _None — the lines template_ (the default) or **Book of
     Thermopylae** — a copy of the captured Book of Thermopylae: 5×3, ten lines, the book `S` as
     scatter and wild, the captured paytable, the expanding symbol's weights and thresholds, +10 on a
     retrigger and a 100× buy. It is saved as the project's own [Game Config](/docs/game-config) and
     the project's screens are scaffolded from the Book-of reference layout (Borut's look), saved as
     a lines layout. Change it later in Game Config (Free spins → Expanding symbol).
     Or **Fairy Clover** — a lines game whose maths starts from Slotmotion's _Fairy's Charm_: 5×4,
     fifty lines, its paytable (H1–H5, L1–L5), the fairy `W` and the clover `CL` as wilds (`CL`
     has no art until you bind it in [Symbols](/docs/symbols-state-machine)), the scatter `S`
     paying 1× for two, 10 free spins on two `S` and +10 on two more, one base mode with no buy.
     Its strips are the reference's boot-config base set and its free-spin set, so its RTP is not
     the reference's until the maths is tuned. Scaffolded from the lines reference layout. On the
     Invisible Test Server its scatters are dealt from its strips, so the feature opens on about one
     base spin in 27 and retriggers on about one free spin in 50, as the strips say. The fairy
     expands over its reel (reels 2–4) and the clover grows a plus from reel 3 (reels 2–4 in free
     spins); the test server lands them at the reference game's rates, a fairy on about one spin in
     12 and a clover on about one in 8.
   - **Hold and Win** shows a **Base game** dropdown: **Lines game** (the default), **Coin board
     only**, or **Lines game: collector + enhancements**. With **Lines game** it also shows a
     **Jackpots** dropdown:
     **On (MINI · MINOR · MAJOR · GRAND)** (the default) or **Off**. Either way you get the plain
     Hold and Win: a 5×3, 5-line base game with
     coin symbols on the base reels; 6 or more coins start 3 respins, every coin sticks, a new coin
     resets the count to 3, and the coins pay at the end. No pots, no dropped tokens, no collector,
     no specials. **On** adds four fixed jackpots (MINI 15×, MINOR 30×, MAJOR 100×, GRAND 1000×),
     jackpot coins on the reels, and a full board pays GRAND; **Off** has no jackpots, no jackpot
     coins and no full-board prize. With **Off** the jackpot coins on the base reels become plain
     coins, so 6+ coins land (and the respins start) a little more often. This is saved as the
     project's own [Game Config](game-config.md), so the mock RGS deals the feature from the
     first spin: a lines base game, its coin trigger (Game Config's **Coin overlay**, style
     Classic) and one `holdAndWin` respin mode under **Bonus modes**. The coin symbols are bound
     to placeholder art in the project's own [Symbols](symbols-state-machine.md) doc, so they draw
     from the first spin; replace that art in Symbols. Win Text starts on the engine's defaults.
     The project has no **Pots** screen, and with Jackpots **Off** no **Jackpot bar** either (its
     starter Flow does not show them). Pots come from a coin overlay (step 4, or **＋ Coin
     overlay…** on the card later). To switch Jackpots later, or for one of the three reference
     games (Pots, Classic sticky, Collector streak), use **Reset to preset** in Game Config (the
     symbols doc is not re-seeded — bind any new preset symbol in Symbols). Projects created
     before 2026-10-09 keep the preset they were made with.

     **Coin board only** makes a Hold and Win with no line game
     ([plan](../design/hold-and-win-coin-board.md)): 5×3 with the 5 lines all paying, and only the
     coin (`BONUS`), jackpot (`JACKPOT`) and blank (`BLANK`) symbols. Every spin deals coins and
     blanks onto the board; 6 or more coins on the paying lines start the same respins as the
     plain game with Jackpots **On**, and every held coin pays once. Jackpots are always on (the
     dropdown is hidden). The config is saved with Game Config's **Coin board** section set to
     _Coin board only_, where the lines, the pay rule, the trigger and the overlay are changed;
     the coin and jackpot symbols are bound to placeholder art as for the plain game, so the coins
     draw from the first spin. The project gets the coin board's own screens and starter Flow:
     the board (a **Coin board** screen with the cell tiles and a placed **Line Overlay**) and
     the **Jackpot bar** are up from the start, the base game screen holds no reels, and the
     respin counter and **Total win bar** show only in the feature (see
     [Scene Editor](invisible-editor.md) and [Flow](flow.md)). The HUD bar
     also gets a **Lines selector** anchor, where the player's Lines panel sits when Game Config
     lets the player pick the lines. The game plays the coin board against the local Hold and Win
     mock; the partner's server does not deal it yet. Ticking **Add a coin overlay** with it
     reads _No coin overlay preset fits this game type._: pots and dropped tokens are not built
     for a coin board. A project switched to the coin board later, in Game Config, keeps the
     screens and Flow it was created with.

     **Lines game: collector + enhancements** makes the shape of the partner's collector bonus
     game ([plan](../design/hold-and-win-enhancements.md), Getting Hot): 5×3 with 5 lines and the
     partner's line paytable; coins (`COIN`, coin and jackpot) land on reels 1, 2, 4 and 5 and the
     collector (`COLLECT`) on reel 3, which collects every coin in view in the base game. 3 coins
     or collectors in a row start 3 respins where only the collectors stick; the server draws the
     enhancements (Expand, Boost, Multiply, Respin) and the super bonus. The four MINI–GRAND
     jackpots are always on (the Jackpots dropdown is hidden). The bet modes are keyed by the
     partner's option names so its server reads them: an ante (**HEAT UP**, 5×, a HUD switch whose
     reels roll only coins, collectors and blanks) and two buys (**COLLECTOR SPIN** 50×, **BUY
     BONUS** 100×), each marked _Operator can switch off_. Rename the titles in Game Config → Bet
     modes; the keys must stay. Every number other than the line pays is mock pacing: the partner's
     server owns the math. The coin and collector are bound to placeholder art in Symbols. The
     project gets an **Enhancements** screen (the four **Enhancement Dial**s above the board and a
     **Collectors total** text) that the starter Flow shows from the first spin, as on the partner's
     game: the dials stand unlit in the base game, light when a bonus draws them, and go back to
     unlit when it ends; the total shows only in the bonus. It also gets an **ANTE** button
     in the HUD bar, and a reel grid that leaves room for the 5 rows Expand and the super bonus
     open. The two enhancement banners play their built-in look until you add their screens from
     the banner popups in the [Scene Editor](invisible-editor.md). On the Invisible Test
     Server it is dealt by the mock of the partner's wire (enhancements drawn, dials and beams
     shown) with nothing to set up: its authoring links at once, its players from its next
     **Publish**.

   - **Match-3** shows a **Who decides the result?** dropdown, with one line under it describing
     the choice. It starts on **Free play (rules)**:
     - **Free play (rules)** — _The game's own rules, no wallet._ (below).
     - **Real money (RGS)** — _The server deals every board and win — publishes to the test
       server's mock. Live real money is not switched on yet._ (below).

     **Free play** makes a free-play match-3 game: no stake, no balance, no wins in money — the
     game's own rules decide every round. It is saved with its own [Game Config](game-config.md)
     (Game family → Match-3, decided by the game's rules): a 7×7 board of six gems, 20 moves a
     round, a score goal of 1500, and 50 / 120 / 250 points for a run of 3 / 4 / 5. Its screens
     are the match-3 set (see [Scene Editor](invisible-editor.md)): **Loading / logo**,
     **Background**, **Board** (the gem grid, which never spins), **Score and moves** (SCORE,
     MOVES and TARGET readouts, each a Text Box fed by the Flow variable `var:score`,
     `var:movesLeft` or `var:target`), **Round won** and **Round lost** (a dimmed tap-to-continue
     with one line of text). There is no slot HUD — no spin button, bet or balance. Its starter
     [Flow](flow.md#match-3--the-board-signals-and-the-starter-flow) keeps the score, spends the
     moves and ends the round. The player swaps two neighbouring gems by dragging one onto the
     other, or by tapping one and then its neighbour.

     **Real money** makes a match-3 game the server decides: the Spin button places the bet that
     opens a round, the server deals the board, resolves every swap and prices every win, and the
     round ends when the server says so. Its [Game Config](game-config.md) is Match-3 decided by
     the server: the same 7×7 board and six gems, one **base** bet mode, 10 moves a round (the
     test server's mock reads it; a real server sends its own), and a paytable that prices a run
     of 3 / 4 / 5 or more as a multiple of the whole stake — 0.1 / 0.25 / 0.5× for the low gems
     (L1, L2), 0.2 / 0.5 / 1.5× for the high gems (H1–H4). Its screens are **Loading / logo**,
     **Background**, **Board**, **Moves** (one MOVES readout, a Text Box fed by `var:movesLeft`),
     and the standard slot HUD — **HUD — bottom bar** (balance, win and bet; the spin, menu and bet
     buttons) and **HUD — corners**. There is no score, no target and no round won / lost screen.
     Its starter Flow sets the moves when a board lands, spends one per accepted swap and locks the
     board when the round ends. It plays in the authoring preview against the test server's match-3
     mock; publishing it is refused (see below).

   - **Arcade** asks nothing more: an arcade game is always free play, decided by its own rules —
     no stake, no balance, no wins in money. You get a playable sample, _Salmon Run_: a salmon
     swims along the bottom of the river, steered with the arrow keys or **A** / **D**; bears and
     hooks fall towards it and cost a life each, fish drift down and score 10, and the round is
     over at no lives (three to start). Its [Game Config](game-config.md#game-family-match-3-and-arcade)
     is Arcade: no play field size (the field is the layout's design size), a body for each of the four sample components (the salmon
     tagged `player`, the bear and the hook `hazard`, the fish `pickup`) and the collisions
     `player + hazard`, `player + pickup`. Its screens are the arcade set (see
     [Scene Editor](invisible-editor.md)): **Loading / logo**, **Background**, **Play field** (a
     [Spawn layer](invisible-editor.md#spawn-layer--a-field-flow-fills-while-the-game-runs) named
     `field`), **Score and lives** (SCORE and LIVES readouts, Text Boxes fed by `var:score` and
     `var:lives`) and **Round over** (a dimmed tap-to-continue with one line of text). There is no
     board and no slot HUD. Its starter [Flow](flow.md#arcade--the-play-field-signals-and-the-starter-flow)
     spawns the bodies, keeps the score and the lives and ends the round. The four components —
     **Salmon**, **Bear**, **Hook** and **Fish (placeholder)**, flat coloured shapes — are the
     project's own; re-skin them in the Component Editor. It plays in the authoring preview;
     publishing it is refused (see below).
   - **Card** asks nothing more: a card game is a duel against the device, always free play. You get
     a playable sample, _Ember and Grove_: 24 invented cards and two 15-card decks (one for the
     player, one for the device at `normal`), in [Game Config → Card game](game-config.md) (the
     cards and decks are edited in [Invisible Card Library](invisible-card-library.md)). Its screens are the card set:
     **Loading / logo**, **Background**, **Table** (the four zones as
     [Spawn layers](invisible-editor.md#spawn-layer--a-field-flow-fills-while-the-game-runs) `hand`,
     `board`, `enemyBoard`, `enemyHand`; the two hero portraits; HEALTH, ENEMY, RESOURCE, MAX, DECK,
     ENEMY DECK and TURN readouts; an **END TURN** button), **Deck pick**, **Match won** and
     **Match lost**. Its starter [Flow](flow.md#card--the-match-signals-and-the-starter-flow) shows the
     table, deals a match on the deck pick's tap and shows the result. Every card is drawn in the
     project's **Card frame (placeholder)** component; re-skin it in the Component Editor. The player
     drags a card onto the board or a target (or taps it, then the target).
   - **Pack** asks nothing more. You get a card-pack opening game whose every screen and animation is
     the project's own: the shop, the opening, keep-or-sell and the collection as screens in the
     [Scene Editor](invisible-editor.md); the pack, the card, the tiles and the button as components
     with state machines and a timeline per state in the [Component Editor](component-editor.md); and
     the order of it all as one [Flow](flow.md#pack--the-shop-and-the-opening). Its sounds are in
     [Invisible Sound](sound.md) and its bursts of particles in [Invisible FX](fx.md), each set off by a
     cue on a component's timeline. The shelf,
     the prices and the rarities are in [Game Config](game-config.md). The cards have no pictures yet
     and the outcomes are a demo's: no game server deals packs.
4. Optionally tick **Add a coin overlay** and pick its preset from the dropdown beside it. The
   new project then gets the same add-on as the card's **＋ Coin overlay…** (see
   [Add a coin overlay](#add-a-coin-overlay-to-a-project) below), run on its fresh scaffold.
   This route never grafts the Flow, so the overlay plays its coded beats. On a new Hold and Win
   game the presets that fit are **3 Pots**, **Pots to free spins** and **Collector** (see the style
   list below). With **Pots to free spins** the test server deals a full gold pot as approximate
   free spins (plain line spins on its board).
5. Click **Create project**. This creates the launcher project and scaffolds its
   cloud tree (the same scaffold the `/admin` create action produces:
   `editor/scenes.json`, `editor/flow-v2.json` — the game type's starter
   [flow](/docs/flow) — `atlas_config.json`, `manifests/`, `input/refs/`,
   `sheet_config.json`, `localization/strings.json`; a **Hold and Win** project
   also gets the plain Hold and Win (or the coin board one) as its own [Game Config](game-config.md)
   and `symbols/symbols.json` binding its Hold and Win symbols, so its first publish
   already deals and draws the feature; a **Match-3** project gets the config of the result you
   picked the same way, and an **Arcade** project its config and its four placeholder components; a **Pack** project gets its config, its components (the pack, the card, the light, and every tile, button and panel) and their
   timelines, its sounds, and its particle sheet and effects). A confirmation appears and
   the project shows up under **Your projects** below. With the overlay ticked, the confirmation
   reads _"… with the coin overlay"_ and the add-on's report shows under the form.

From here you author the game with the existing online tools — the Scene Editor,
Atlas Maker, Sheet Maker, Font Maker, Symbols State Machine, and Localization —
all scoped to this project. Nothing about authoring lives in Game Maker itself; it
is the create-and-publish surface.

### Reading a project card

Every card under **Your projects** answers "what _is_ this game?" in two rows of
chips, derived live from the project's own authoring data — nothing to fill in and
nothing that can go stale:

- **Game** — its identity: the game kind, how it pays (line pays / _N_ ways /
  cluster / scatter, with the threshold and direction), the board (`5 × 3`, or
  `5 reels · 3/4/5/4/3 rows` for a stepped one), payline count, RTP, max win, and
  — once published — _shared runtime_ plus which mock-RGS protocol it is dealt.
  A last chip says whether the project has authored its own Game Config or is
  still inheriting its game type's template.
- **Using** — the optional mechanics and presentation features it actually has
  switched on: wild / scatter / multiplier symbols, cascading (tumble) reels,
  multiplier collect, expanding book symbol, buy feature, ante bet, stacked
  pictures, the win-line display and full-payline trace, per-line win colours,
  winning-symbol replay (and its dim / hold-after-big-win variants), win-frame
  highlight, free-spin board glow, book-symbol VFX, reel anticipation, explosion
  animations, named symbols, and big-win tiers and tier escalation.

Hover any chip for what it means and where it comes from. A project that has
switched nothing on says _"no optional features yet"_ rather than listing the
engine's whole menu — the list reports what a game **uses**, not what it could.

Two of those chips deserve a note, because they are the only ones that do **not**
read live state:

- **`shared runtime`** names no game type on purpose. Every online game is served
  from the same prebuilt bundle, so printing its id said nothing about _this_
  game — and the id is historically `lines`, which read as a game type (a cluster
  game showing "lines runtime" looks misconfigured). If a second bundle ever
  exists, that one _is_ named.
- **An amber `re-publish — dealing …, kind wants …` chip** means the mock-RGS
  protocol is behind the game kind. `protocol` is stamped into the test-server
  manifest at **publish** time, while the kind chip beside it is live, so the two
  drift whenever a kind changes — or gains a protocol it did not have when the
  game was last published. While it shows, the test server decides that game's
  wins the old way (a cluster game paid by paylines). **Publish** clears it.

The feature list grows with the engine: each new optional mechanic adds one entry
to the detector table in `src/lib/server/gameProfile.ts`, so a shipped mechanic is
never invisible here.

### Finding a project

Above the list is a browse toolbar, because the list only grows:

- **Search** matches the name, key, client **and the profile chips** — so
  `stacked`, `cluster` or `buy feature` finds the games that use them. Multiple
  words all have to match.
- **All clients** / **All types** / **Any status** narrow the list. _Status_ covers
  Published, Not published, and **Engine stale** (the amber badge below) so you can
  pull up exactly the games that need a republish.
- **Sort** by recently edited (default), recently published, name, or key.
- **Group by client** (on by default) splits the list into per-client sections with
  a count each. Turn it off for one flat, globally sorted list; the client then
  shows as a pill on each card instead.
  Click a client's heading (chevron, name, count) to fold its cards away; the fold is
  remembered per client in this browser.

The heading shows `N of M` whenever a filter is narrowing the list, and **Clear**
resets every filter at once.

### Play it on the partner's RGS (Partner…)

A game the partner hosts (their Play4Fun RGS deals it; we build the client) needs the partner's
own ID for it. **Partner…** on the card asks for it once:

- **Partner game ID** — the partner's number for this game (Getting Hot is `8`, Book of Borut
  `2`). Empty, or **Remove**, takes the buttons away again.
- **Partner** — shown only when the launcher knows more than one partner; with one, it is used.
- **Delivery alias** (optional) — the name our deliveries for this game are filed under. Empty
  means the card's name without spaces, the partner's convention (`GettingHot`).
- **Partner player** (optional) — the player id on the partner's side this game launches as, for
  everyone. Empty uses the launcher's player pool. Set it when the partner bans a test player
  (the refusal tab says "Player is banned") and names another one to use. One launch can also try a
  player with `&player=<id>` on the ▶ Partner link.

Setting it needs the same access as **Publish**, and the button shows only when the launcher has a
partner configured (`PARTNER_RGS`). Once set, the card shows **Partner: game 8…** and two buttons,
each opening a new tab with a fresh session on the partner:

- **▶ Partner** — our published game, dealt by the partner's RGS. Disabled until the game is
  published. It opens in the language and currency picked beside **Play ↗**.
- **▶ Partner page** — the partner's own page, loading the latest version we delivered for the
  alias (📦 Deliver in the desktop launcher). Disabled, with the reason on hover, until something
  has been delivered.

The setting lives on the project, not in its game config, and is read at every ▶ Partner click, so a
change applies on the next launch with no Publish. It also shows, read-only, as the **Partner RGS**
card in Invisible Game Config, and as a second **partner** card for the game on the launcher home.

When the partner refuses, the tab says why and what to do rather than showing raw JSON — for
example _"The partner has banned your test player"_, naming the player and the fix: ask the
partner to unban it, or add another of their pre-created players to `PARTNER_RGS.players`.

### Share it with someone who has no launcher account (Share link…)

To show the game to someone outside the pipeline (the partner themselves, say), **Share link…**
beside ▶ Partner makes a link that opens our published game on the partner's RGS, with the
partner's math, **without a launcher login**. It shows only when the card has a partner game set
and you have the same access as **Publish**, and it is disabled until the game is published.

- **Make one:** pick how long it lives (**1 day**, **7 days** — the default — or **30 days**) and
  **Make link**. The link (`https://app.invisiblewall.org/play/…`) appears once with **Copy**:
  copy it then, because it cannot be shown again (only a fingerprint of it is stored). Send it
  however you like.
- **What opening it does:** every open mints a **fresh session** on the partner's server, so the
  link keeps working for its whole life — unlike a copied game URL carrying `sid=`, which the
  partner expires within hours. It plays on the partner's **test wallet**, as the card's Partner
  player (or the launcher's player pool), never real money. A link plays exactly the card's
  partner game: nothing added to the link changes the game, partner or player.
- **Limits:** one link opens at most 5 times a minute (so a leaked link cannot hammer the
  partner's server); past that it says to wait a minute. Pasting it into a chat is safe: a link
  preview does not start a session.
- **Live links and Revoke:** the dialog lists the card's live links — who made each, when it
  expires, when it was last opened and how many times — with a bin to **revoke** one. A revoked
  or expired link opens a plain page saying so; make a new one. Revoking stops new opens; a game
  already open keeps its session until the partner expires it. Removing the card's partner game
  (**Partner…** → **Remove**) revokes every link for it.

**Repaint…** (shown when you also have Invisible Director) opens the game in
[Director’s Repaint tab](director.md#repaint-a-game), which gives its UI new art on a copy, then puts it on the game.

### Duplicate (reskin for another client)

**Duplicate…** on a card copies the whole game onto a new project key — the same
client for a variant, a different client to reskin it for them. You choose:

- **New name / new key / client** — name and key start empty, and **Duplicate** stays
  greyed out until both are filled. The key auto-follows the name until you edit it,
  same as the create form; typing a key never fills in the name. To rename a copy
  afterwards, use **/admin → Projects**.
- **What to copy:**
  - **Game setup only (no art, sounds or fonts)** (default) — scenes, both flow
    docs, Game Config, symbols, win text, strings, the project's editor components
    and their defaults, plus the atlas/sheet config seeds. It copies **no art,
    sounds or fonts**: the copy plays on placeholder art until you add your own, and
    everything that used the original's art draws blank. Pick it only when new art
    is coming. The message after the copy says so again.
  - **Everything, including atlases, rigs, fonts and sounds** — the whole project:
    every asset folder, the Atlas Maker's deployed pages, effects, clips and
    cinematics. The copy plays as the original does and you replace art in place.
    Use it to try something on a copy of a working game (the
    [pots overlay walkthrough](../guides/add-pots-overlay.md) does). The original's
    published versions and its rolling doc backups stay with the original. Over 4000
    files the copy is refused outright, before anything is written; only files that
    are copied count. Move a bigger project with the [FTP Browser](ftp-browser.md).
    The copy is never silently truncated.

Asset references **inside** the copied documents are re-pointed at the new project
as they are copied, so the duplicate never quietly reads the original's files (and
does not break when the original is edited or deleted). The copy inherits the
source's game type, starts unpublished with either choice (no published versions,
nothing for players until you Publish it), and mints its own read token on its
first publish.

You need the Game Maker tool and access to the source project; unlike Publish, it
needs no extra capability.

Invisible Director creates its projects through this same duplicate (**Everything**),
from a published game an admin marked as a
[Director template](director.md#mark-a-game-as-a-director-template).

### Add a coin overlay to a project

A coin overlay lays coins over a game you already have: value coins (and, with pots, tokens) drop on
top of the board's symbols, tokens fly into pots, and a full pot (or enough coins on one spin)
starts a bonus. The game keeps its own kind, lines and features. A walkthrough from duplicate
to playtest is in [Add a pots overlay to an existing game](../guides/add-pots-overlay.md).

Try it on a **duplicate**, never on a live game: the add-on writes to the project's Game Config at
once. **Live ↗** shows it straight away and players get it with the next Publish, except on a game
published before versioned snapshots (the amber note on its card): its players boot the live
authoring data, so they get the overlay at once. It needs the tools whose docs it writes, beside the Game Maker:
Game Config, Symbols and the Scene Editor (and Invisible Flow for the Flow steps). Without one, the
dialog says which, and the new-game checkbox creates the game without the overlay. It also adds
nothing while someone else has this project's Game Config, Scene Editor, Symbols (or, with the Flow
steps, Flow) open: the dialog names who is editing, and you try again once they close it.

1. On the project's card, click **＋ Coin overlay…**. (On a project that already has the overlay the
   button reads **Coin overlay parts…**; see _Running it again_ below.)
2. Pick a **Style**, then a **Preset** of that style:
   - **Classic** — value coins drop; enough start a Hold and Win. Preset **Coins only (6+ value
     coins start a classic Hold and Win)**: no pots, and enough coins on one spin start a classic
     Hold and Win with those coins held.
   - **3 Pots** — tokens fill pots; a full pot starts its bonus. Presets **3 Pots (each pot a Hold
     and Win with its special)** — red, blue and green pots, each starting the Hold and Win feature
     with a different special active, plus value coins — and **Pots to free spins**, one gold pot
     that starts free spins.
   - **Collector** — a full pot starts a Hold and Win with its collector. Preset **Collector (a full
     pot starts a Hold and Win with its collector)**: one green pot (token `POT_GREEN`). On a lines
     game, or any game without a Hold and Win, it brings the Collector Hold and Win as the bonus.
     The collector lands in the respins, never on the base reels.

   Only the presets that fit the game's Game Config are offered; a style with none shows why in red.
   On a Hold and Win game the **Classic** style is not offered: that game is the Classic style
   already (its coins land on its reels), and the dialog says so. **3 Pots** and **Collector** fit
   every Hold and Win game: when its rules lack a special their pots start (the plain template,
   Classic or Collector under 3 Pots, for example), the preset adds that special's rules, its symbol
   (renamed on a clash) and one cell of it on each respin strip. So the plain Hold and Win template
   is offered **3 Pots**, **Pots to free spins** and **Collector**. On a Hold and Win game the
   overlay brings no value coins, for the same reason as Classic.

3. Leave **Also add the overlay steps to the Flow** off unless you want them. Without the Flow
   steps the overlay plays its built-in beats, so the game needs no flow edit. Ticked, it adds the
   steps [Invisible Flow](flow.md#pots-overlay-and-hold-and-win-on-any-kind--add-ons)'s **＋ Add
   overlay steps** adds, to a flow the project has stored.
4. Click **Add**. When the report appears, click **Done**.
5. **Reload your own open Game Config, Scene Editor, Symbols or Flow tabs for this project.** A tab
   opened before the add-on still holds the old doc, and its next save is refused as a conflict.

**What it adds.** It first merges the overlay into the project's
[Game Config](game-config.md#coin-overlay), where it shows under **Coin overlay** (the 3 Pots,
Coins only and Collector presets also bring a Hold and Win bonus, unless the project already has a
Hold and Win block; then they bring only the specials it lacks). Each preset is self-contained: it
brings everything its pots start. Then it seeds the parts a playable overlay needs:

- **Symbols** — placeholder art for each token and for the Hold and Win bonus's symbols, so they
  draw from the first spin. Replace it in [Symbols](symbols-state-machine.md#pots-overlay-projects).
- **Screens** — the Scene Editor's **＋ Add screen ▾ → Add overlay screens**, done for you: the **Pots** screen
  (one Pot Meter per pot) and, with a Hold and Win bonus, the Jackpot bar and the feature's screens.
  Coins only has no pots, so it adds no Pots screen and no token. A pot that already has a Pot Meter
  on any screen gets no second one. On a Hold and Win game it adds the Pots screen when the project
  has none (a game made from the plain template), else appends a Pot Meter for each new pot beside
  the existing ones.
- **Win Text** — nothing. Every pot, jackpot and respin line already has a built-in default that
  [Win Text](win-text.md) and Localization offer once the config has the overlay. Writing the
  defaults in would freeze them as your own copy, so name the pots in Win Text yourself.
- **Flow** — only when you ticked the checkbox.

**It only adds.** It never overwrites a layout, a Flow, a symbol binding or any config setting you
authored, and it never reseeds a layout or Flow the project already has: it merges in the screens
and steps that are missing and leaves the rest alone. A Flow graft never touches a node you made.

**Reading the report.** One line per part:

- **Game Config** — _coin overlay added_, or _already has the overlay_.
- **Renamed** — shown when the project already used a name the preset brings (a symbol or a pot
  id). The new one takes the first free `_2`, `_3`… suffix everywhere the overlay names it, and the
  line lists each change, e.g. `red → red_2`. Use the new names in the other tools.
- **Symbols / Screens / Win Text / Flow** — _added_ (with what was added), _nothing to add_,
  _changed meanwhile_, _skipped_ or _failed_, with a note when there is something to do by hand.
  For example, a project with no stored flow skips the Flow graft (the built-in beats play), and a
  custom game kind skips the screens (add them with **＋ Add screen ▾ → Add overlay screens** in the
  [Scene Editor](invisible-editor.md)).

**Running it again.** Each part is saved separately and only if nobody saved that doc in between.
A part that lost that race reads **changed meanwhile** (or **failed** on an error), and the dialog
offers **Run again for the rest**. Running again is safe: it adds only what is still missing and
never duplicates a part. The same goes for **Coin overlay parts…** on the card later: it has no
style or preset, only the Flow checkbox and **Seed missing parts**. A run that does not add the
overlay never adds a screen, so a screen you deleted stays deleted: it only adds a Pot Meter for a
pot that has none on any screen (or names it, when there is no Pots screen to put it on). If the
Game Config itself was saved by someone else meanwhile, the dialog says so and nothing was added;
click **Add** again.
**Seed missing parts** binds placeholder art to every token or bonus symbol that has no binding,
including one you cleared on purpose.

To tune the pots, the drops and each pot's bonus, or to remove the overlay, use
[Game Config → Coin overlay](game-config.md#coin-overlay). The Game Maker only adds it.

### Add a bonus mode from another project

Every project card has **Add a bonus mode…**: it copies one bonus mode of another project of the
**same client** into this one as a **new** mode. It never replaces a mode this project has. The other
project is only read.

1. On the card, click **Add a bonus mode…**.
2. Pick the source project under **From**, then the **Mode**. The list starts with the source's
   base game, **Base game (_type_), as N spins** (see _A base game_ below), then its bonus modes. A
   Hold and Win (respin) mode with rules, or a free spins on the reels, can be added. Any other (a
   wheel, a respin mode with no rules, one with no strips) is marked **(not yet)**, with the reason
   under the picker.
3. Under **What starts it**, tick what should start the new mode. Each line shows the mode it starts
   now as **(now _mode_)**:
   - this project's coin overlay **pots**;
   - its triggers: **Coin count**, **Pattern**, **Lucky Spin**, **Random metre**;
   - its **meters**;
   - a **Buy** tier on each buy-bonus bet mode.

   Scatters are never offered. Only what this game actually plays is listed. On a **Hold and Win**
   project every route above is offered: its own reels deal the triggers, the buy and the meters,
   and the coin overlay over it deals its pots and dropped coins. On any other game the coin overlay
   deals the bonus over the game's own spins: a **pot**, a **Buy** tier, **Lucky Spin** and
   **Random metre** are offered; the **Coin count** and a **Pattern** count dropped value coins, so
   they are offered once the overlay drops some; a **meter** fills from a symbol landing on the base
   reels, so it is not offered. A Book of… game sells only its own buy, so no **Buy** tier is offered
   there. A **free spins** is started only by a pot, so it needs a coin overlay with pots first
   (**＋ Coin overlay…** → **3 Pots**). A **base game** is started by a **pot**, a **Buy** tier,
   **Lucky Spin** or the **Random metre**; only those are offered, and it can be left with nothing
   ticked and routed later. A **Hold and Win** mode can be left with nothing ticked and
   routed later in
   [Game Config → Coin overlay](game-config.md#coin-overlay), except when it would be this project's
   only Hold and Win: then something must start it, and the dialog refuses with that reason.

4. Click **Add**, read the report, then **Done**, and reload your own open tabs of the tools below
   for this project.

**A Hold and Win mode** arrives under a new id. An id this project already uses takes `_2`, `_3`…:
adding `hw-classic-sample`'s `holdAndWin` to a project that already has `holdAndWin` makes
`holdAndWin_2`. What travels with it:

- its rules, including **Play** (Automatic / Manual), shown in
  [Game Config → Bonus modes](game-config.md#bonus-modes);
- its strips and the symbols they deal (a name this project already uses is renamed, listed under
  **Renamed**), with those symbols' [Symbols](symbols-state-machine.md) art. Rigs the art or screens
  use are copied into the shared library under `imported/<this project>/<source project>/…`, so they
  ship with the game;
- its screens, copied as `<screen id>-<new mode id>` (e.g. `featureIntro-holdAndWin_2`); this
  project's other screens stay;
- its [Flow](flow.md) tab, re-pointed at the new mode and its screens, into a flow the project has
  stored. If the source has no tab for it and this flow has none either, the new mode gets the Hold
  and Win starter tab;
- its [Win Text](win-text.md) lines, under the new mode. If it becomes this project's first Hold and
  Win, its lines become the project's Hold and Win lines; the pot lines stay this project's.

**A free spins** arrives as a mode of this project's own, beside its own free spins: the source's
name with `_2` added (`freeSpins_2`), playing on its own strips with this game's free-spin
presentation. A symbol this project defines exactly as the source does is shared rather than
copied, so only what differs arrives. The source's mode screens are copied for the new mode, and its
Flow section with it. Win Text is not copied: the added free spins speak this game's own free-spin
lines.

**A base game** arrives as a new **spins mode**: N spins of the source's game, then back to this
one (edit it in [Game Config → Bonus modes](game-config.md#spins-modes)). It is self-contained: it
copies the source's win model, grid, paylines (a lines game's) and every symbol's pays, so nothing
follows this project's own game. Its strips arrive under a game type of its own, and the symbols
they deal come with their [Symbols](symbols-state-machine.md) art (a name this project already uses
takes `_2`, listed under **Renamed**). It brings no screens, Flow tab or Win Text: it plays on this
game's screens. It starts at 10 spins; change the count in Game Config. A **Hold and Win** project,
or one of the older **Book of** game type, cannot take one: the dialog says why and **Add** stays
off. Nor can such a project's base game be added elsewhere: it is listed with the reason, greyed
out.

Adding the same source mode twice is refused: the dialog names the mode it already is here and says
**Re-sync it instead**.

**Re-sync.** Each added mode puts a **Re-sync _mode_ from _project_…** button on the card. It copies
that mode again as the source is now and touches no other mode: its rules (with Play), strips and
symbols, screens, Flow tab and Win Text. Its id, label, HUD and everything that starts it stay. A
pot that starts it with a special the re-synced rules no longer deal starts it plain (**Special
dropped**). A base game added as a spins mode copies only the source's game again; everything else
of the mode (id, label, HUD, music, counter, the spin count set here), its symbol names and every
route stay. A mode renamed in Game Config
since is re-synced under its new name, and its pieces under the old one are cleared. A bonus brought in by the older **Import a bonus…** re-syncs exactly
as before.

**Re-sync replaces what you changed here.** Any edit made in this project to that mode's rules,
symbols, screens, Flow tab, Win Text or presentation (music, counter…) is overwritten by the
source's; only its label and HUD are kept. Only the Game Config keeps a backup of the version
before (in [Game Config](game-config.md)'s backups): the screens, the Flow tab and the Win Text
have none. Make lasting changes in the source project, then re-sync.

**Who else is editing.** Nothing is written while someone else has this project's Game Config,
Symbols, Scene Editor, Flow or Win Text open. The report has one line per part (Symbols, rigs,
Screens, Flow, Win Text): _added_, _nothing to add_, _changed meanwhile_, _skipped_ or _failed_. A
part that lost a race to someone else's save is filled in by running **Re-sync**.

### Publish (and Re-publish)

Each project card under **Your projects** carries a **Publish** button (it reads
**Re-publish** once the game already exists). Clicking it runs the server-side
publish, which:

1. **Freezes a published version.** It exports the project's current layout, art,
   fonts, sounds, symbols, flow and config once, checks the flow it is about to
   ship (see the refusals below), and stores the result — the game data plus a copy
   of every asset file it uses — as an **immutable version**. Players boot that
   version: nothing they load changes until the next publish, however much you edit
   in the meantime. The last five versions are kept, for rollback.
2. **Mints (or reuses) a per-project read-only token** that gates the public
   fetches the running game makes back to the launcher (its game data + asset
   files). The shared deploy token is never exposed to the browser.
3. **Merges the test server's manifest** (`test_server/games.json`,
   read-modify-write so siblings are never dropped) with this game's
   `{ protocol, name, runtime }` — `protocol` is the mock RGS to spin against, from
   the game kind (`book` for book-of games, `ways` / `cluster` / `scatter` for those
   kinds, otherwise `lines`); `runtime` is the shared engine bundle id. It also writes
   the pointer (launcher origin + read token) the test server uses to re-read the
   project's [Game Config](/docs/game-config), so the **mock** deals each game the board it
   draws: **Live ↗** is dealt your saved config, picking up a new grid, payline set or win
   model within seconds of a save, and players are dealt the published version's math. A math
   change therefore reaches players, game and server together, at the next **Publish**. The
   board/cascade values written here are only the fallback for when the launcher can't be
   reached.
4. **Registers the portal game** with a launch URL that points the generic
   runtime at _this_ project's published version
   (`…/<key>/?runtime=1&project=<key>&k=<readToken>&…`), gated by the read token,
   wired to the per-key mock RGS proxy.
5. **Refreshes the test server** (best-effort — a slow or failed refresh never
   fails the publish; the server re-hydrates on its own cadence too).

A publish takes as long as one export of the project (about 20–30 s for a full
game) plus a few seconds to copy its files.

**Publish can refuse, before anything is written:**

- **A Director repair run is live on the project.** Invisible Director is changing the game to fix a
  bug, and a publish now would ship its edits as they stand. The dialog **Publish while a repair run
  is live?** asks "A Director repair run for BUG-`<n>` is live on this project. Publish anyway?".
  Anyone who may publish can choose **Publish anyway**; it only warns. A publish that goes through
  also resolves the project's game bugs that a repair run has fixed ("Fixed, waiting on publish"
  in [Game Bug Reports](game-bugs.md)).
- **Flow errors.** The saved [flow](/docs/flow) is validated the way its Validation panel does,
  and any red error stops the publish with the list. It is checked again on the exact flow the
  version freezes, so an edit saved while the publish runs cannot slip an error past it. An **admin** gets a **Publish anyway**
  button (a flow error can hang or skip a round for players); anyone else is told to fix it in
  Invisible Flow or ask an admin.
- **A flow left from a kind change.** Final, with no override: a project whose kind was changed in
  `/admin` while its flow stayed another family's (a Book-of flow in an arcade project) is refused
  with _"This project's kind is "arcade" but its flow is a "bookOf" flow (left from a kind
  change)…"_. Re-scaffold it in `/admin` (the old flow stays in Invisible Flow's **History…**) or
  change the kind back. The desktop bake refuses it the same way.
- **Paytable drift.** Only when the project keeps a captured partner paytable as a reference
  ([Game Config](game-config.md#the-partner-reference-and-the-publish-check) → Symbols → import
  from a pasted capture): if the paytable the info page would show disagrees with it, the dialog
  lists the differing rows. Same rule as flow errors — an **admin** gets **Publish anyway**;
  anyone else fixes the rows in `/config` or asks an admin.
- **A flipbook clip missing frames.** A clip that names frames no shipped sheet packs (a sheet
  re-packed without them) would play short and still look plausible, so the dialog lists each clip
  and its missing frames. Same rule as flow errors: an **admin** gets **Publish anyway**; anyone
  else re-picks the frames in Invisible Flipbook, re-packs the sheet, or asks an admin. The desktop
  bake stops on the same thing.
- **A game with its own desktop build.** Final — republish it from the desktop launcher.
- **A game the runtime cannot play yet.** Final, with no override: today an arcade game decided by
  the server, refused with _"This game's config is an arcade game, and the game runtime cannot
  play an arcade game yet, so it is not published. Set it back to a slot in Invisible Game Config
  to publish it as one."_ The desktop bake's config export refuses it the same way. A match-3
  game publishes, free play or real money, to the test server, and so does a free-play arcade
  game: free play takes no request there, and a real-money match-3 plays the test server's
  match-3 mock. Neither family can be built for a partner delivery: the delivery build refuses a
  game that is not a slot (free play has no wallet; real-money match-3 waits on a real provider's
  wire).

Step by step, with what to do after each refusal: the
[publish and deliver runbook](../guides/publish-and-deliver.md).

A project with **no** saved flow still publishes, with a note under the card that it plays
without the free-spin intro and outro (see [Flow](/docs/flow) for how to give it one).

Sounds still marked draft in Invisible Sound never stop a publish: they ship, and a note under
the card names them — **⚠ Shipped N sounds still marked draft: …** Approve them in
[Invisible Sound](./sound.md#draft-and-approved) when they are final.

After a successful publish, notes under the card can also flag (never blocking): sounds with a
non-commercial or missing licence, and **⚠ rig bundles that resolved to nothing** — a rig
placed in a scene or bound to a symbol that will be missing in-game. Re-pick the rig in the
Scene Editor or Invisible Symbols and publish again. **⚠ N placed images are in no shipped atlas**
lists placed regions and bound symbol frames that will be blank in-game (usually an atlas re-packed
without them): re-pack the atlas so it has them, or re-pick the frame. **⚠ Shipped N flipbook clips
short of frames** follows an admin's **Publish anyway**. **⚠ The flow names N screens the Scene Editor
no longer has** lists flow screens whose scene was deleted (or lost to a bad save): nothing draws
for them, and a step waiting on one never continues, so a game can sit on its background forever.
Restore the screen from the Scene Editor's **History…**, or remove it from the flow (its
Validation panel marks each step that uses one). A **Hold and Win** game whose Game Config has
no Hold and Win block (a project created before its config was seeded) gets **⚠ dealt plain
lines** — open Game Config, save, and publish again.

**Feature pictures.** A _feature picture_ is a screenshot of one of the game's features in play,
shown beside its rule on the info pages (see
[Game Config](./game-config.md), **Use captured pictures**). Where the launcher has this switched
on (it is off until an admin turns it on — `INFO_SHOT_PUBLISH_CAPTURE`, see
[INFRA](../INFRA.md); until then Publish takes no pictures and shows no line, and Game Config's
**Capture feature pictures** button is the way to take them), Publish takes them when a rule that
shows one has none, or when the game's art has changed since they were taken. A new engine
release does not count as a change. It does not wait
for them: the game is published at once with the pictures it had, the capture runs on the server
for a few minutes, and the published game gets the pictures when they land. One quiet line beside
the publish notes says where that stands (hover its ⓘ for the reason or the detail):

- _Capturing feature pictures…_ — a capture is running. You can leave the page; the line is there
  again when you come back, for as long as the capture runs.
- _5 feature pictures captured_ — they are in the published game. The row reloads on its own:
  **Published versions** now has one more entry, tagged **+ feature pictures** (below). **Why**
  lists any rule that could not be pictured, with the reason.
- _5 feature pictures, up to date_ — nothing needed capturing.
- _5 feature pictures, 2 could not be captured_, in amber — the last capture ran on this art and
  could not picture those rules, so Publish did not start another. It tries again when the game's
  art changes; **Capture feature pictures** in Game Config tries now.
- _5 feature pictures captured for an earlier version_, in amber — they landed after players had
  moved to another version (you rolled back, or published other art meanwhile). They are kept
  with the project: publish again to ship them.
- _5 feature pictures captured in Game Config_, in amber — a capture someone started from Game
  Config was already running, so Publish started none. Its pictures are not in the published
  game yet: publish again to ship them.
- _Feature pictures not captured_, in red — the capture failed, timed out or could not be queued;
  **Why** has the reason, and says what happens next: a capture that never ran (the service was
  down or is an old build, it timed out) is tried again by the next publish; one that ran and
  could take no picture is tried again when the game's art changes. The game is published and
  keeps the pictures it had.
- _Feature pictures: capture is not set up_, in grey — this launcher has no capture service.

No line means there is nothing to capture: capturing at Publish is not switched on for this
launcher, the game's kind has no automatic pictures (arcade, match-3, card), **Use captured
pictures** is off in Game Config, or no rule would show one. A
project has one capture at a time, shared with Game Config's **Capture feature pictures** button.

When it finishes, the page reloads the row to show the new state: a **Play ↗**
link that opens the game exactly as players get it (the published version), a
**Live ↗** link that opens the same game on your **current, unpublished** authoring
data (use it to check edits before you publish them), a **Copy URL** button, and
the full play URL beneath. The game also appears in the launcher portal's **Games** section — whose cards,
like **Live ↗**, open your current authoring data, not the published version — and
plays at `https://games.invisiblewall.org/<key>/`, spinning against the mock RGS
(fake money, no real spend).

An **online** game (played in a room on the Invisible Game Server) gets the game server's address
added to both places' links, including a card the desktop launcher's ☁ Publish registered. When
it cannot be played that way (the launcher has no game server address, or the project has no
published online config for the server to deal), the row and the card show why in red instead of
a link.

The two small dropdowns beside **Play ↗** choose the **language** and the
**currency** both links open the game in (`?lang=` / `?currency=`) — the same pair
of pickers as the portal's **Games** section, and the choice is remembered across
both. Currency changes only how amounts are _formatted_: the mock wallet holds the
same fake money whatever you pick, so this is the way to check a HUD in `EUR`,
`BRL`, or a long code like `XGC` without touching the RGS. The **Copy URL** button
deliberately copies the _player's_ URL, without these authoring overrides.

A language the project has no translations for renders in the source language — an
untranslated locale falls back by design, so the game looks like it "ignored" the
setting. Check the row is actually translated **and reviewed** in `/localization`:
only reviewed strings reach a player or the published bake. (**Live ↗** also shows
unreviewed machine translations, so you can see them in context before vetting.)

### Published versions and rollback

Under a published game's buttons, a line says which version players get —
_"Players get the version published Sep 29 by …"_ — and adds **Scenes edited since —
publish to ship them** when the scene layout has been saved after that version.

When the game has more than one retained version, **Published versions (n)** opens
the list: date, who published it, **engine <commit>** (the engine release that was
live when it was published), a red **flow errors** tag on one an admin published
past the flow check, **+ feature pictures** on a version the launcher made itself (the version
published at that time, with the feature pictures that were captured after it — nothing else in
it differs from the entry below it), and **live** on the one players get. **Make live**
on any other version switches players back to it after a confirmation. Nothing is
rebuilt — it takes effect on each player's next load (the mock RGS deals players that
version's math too), and you can switch forward again the same way. Making a version live changes the game's DATA only: the game
stays on the engine that is live now, and the confirmation names the engine the
version was published on. Taking the engine back is a separate step — the
**Runtime rollback** workflow (see [games-deploy](../design/games-deploy.md)).
Publishing always creates a new version and makes it live.
Five versions are kept: the newest ones, except that the live one is always among
them even when you have rolled back further than that. A version and its **+ feature
pictures** entry count as one of the five, so the list can show up to ten entries and
captured pictures never cost you a version to go back to. A version tagged **flow
errors** can be made live again only by an admin — the same rule as publishing
past the flow check.

A game last published **before versions existed** shows an amber note instead:
its players still get live authoring data (slower to load, and every save reaches
them). **Republish** it — or use **Republish all** — to freeze its first version.

If a player's game cannot load its published data at all (the launcher is
unreachable, the link's token is wrong), the game stops on a **"This game could
not load"** screen with a **Reload** button — it never falls back to showing the
engine's sample game in its place.

### Build breakdown (what a version shipped)

**Build breakdown** on the "Players get the version…" line, and **breakdown** on each row of
**Published versions**, open a full page for that version
(`/game-maker/breakdown/<project>/<version>`) that lists what it shipped. Use it after a publish to
check that the right packages went out. A **Version** picker switches between retained versions.

- **Tiles:**
  - **Total incl. engine:** everything a first-time player could download (the game's files,
    `runtime.json` and the engine).
  - **Game files:** the version's own files.
  - **Engine (shared):** the engine release the version runs on (runtime, release, file count).
  - The size of `runtime.json` (loaded before any asset).
  - The number of assets.
  - An estimate of GPU memory: every PNG/WebP page whose pixel size is known, × 4 bytes.
  - The bytes nothing loads.
  - The change in size since the previous version.
- **By category:** a bar and a table of size and file count per category (Engine (shared runtime),
  Scene art, Symbols, Atlas pages (shared), Fonts, Sounds, Loading screen, Game data, Other).
  Clicking a row filters the two tables below to that category. Shares are of the game's files plus
  the engine.
- **The engine is shared.** Every online game runs the same engine runtime, so a player who already
  played another of our games has it cached. Its files are listed under `engine/…` in **Files**, but
  never counted as dead or duplicate game files. The engine size is from the release the version was
  published on. A version published before that was recorded uses the release live now, and
  **Checks** says so.
- **Checks:** files the bundle or another file points at that were not shipped (errors);
  placed art no sheet packs, rigs that resolved to nothing, missing flipbook frames, files nothing
  loads, and textures over 4096 px (warnings); identical files shipped twice, region names packed by
  more than one sheet, and assets no scene, component, symbol or flow names (info).
- **Assets:** each sheet, image, rig, font, sound and the loading splash, with every file it pulls
  in (expand the name), its size (`*` when part of it is atlas pages it shares with other assets),
  **Uses** (how many times the game data names it) and **Used in** (which scenes, components,
  symbols, flow, effects…). Search, filter by type, sort by size, uses or name.
- **Files:** every shipped file with its kind, size, **Refs** (how many references the bundle and
  the other shipped files hold to it), who references it, and its pixel size when a spritesheet or
  rig atlas states it. A `dup` tag marks identical content. **Unreferenced only** narrows to dead
  files.
- **Changes since the previous version:** files added, removed and changed, and the size delta.
- **Game content:** game type, scenes, components, symbols, fonts, sounds, languages, text strings,
  clips, effects, shaders, cinematics, and whether the flow, game config and win text are authored.
- **Assets CSV**, **Files CSV** and **JSON** download the lists.
- **What a version holds:** only the files a player can load. That is the exporters' output (scene
  art, symbols, atlas pages, fonts, sounds, the loading screen, effects, clips, shaders) and any
  other file `runtime.json` names. The Sheet Maker's and Atlas Maker's source folders (`sprites/`,
  `spines/`) stay out. A version published before 2026-11-12 still carries them, so its totals,
  file count and **Same bytes shipped twice** are higher than what a player downloads.

The first open of a version takes a few seconds (it reads the version's files); the result is then
stored with the version and opens instantly. It is read-only: any Game Maker user with access to
the project can open it.

### Engine update available (the staleness badge)

Online games all run **one shared engine runtime bundle**, not a per-game build,
so an engine change reaches a live game only through a **Runtime release** — not
your Publish. To stop the "my fix built and shipped but the game still runs the
old behavior" ghost-chase, each published project row shows an engine-freshness
signal:

- **Amber "Engine update available" badge** — the shared engine runtime shipped
  _after_ this game was last published, so the running game may still be on the
  old engine. It carries a **Republish + Reconcile** button (the same publish flow
  as above — it re-exports the project and refreshes the test server, which
  re-hydrates it against the current runtime). Admins also get a _"still stale?
  purge edge cache"_ link to `/admin` for the rarer case where the Cloudflare edge
  is holding a stale file. The badge clears itself once you republish. Hover it for
  the exact runtime-release vs. last-publish dates.
- **Subtle "engine up to date"** — the game was published against (or after) the
  current runtime; nothing to do.
- **Nothing** — the tool can't compare (e.g. the game has no shared-runtime entry,
  or timestamps are missing); it deliberately stays silent rather than false-alarm.

This is a read-only indicator: it never changes how a game runs, only tells you
when a republish would pick up newer engine code.

### Republish every game at once (bulk)

After an engine release, every published game is stale at once, and pressing
**Republish + Reconcile** on each row in turn is the chore this replaces. The
**Your projects** header carries two bulk buttons (the same gate as Publish itself:
`gamePublish` and the Game Maker tool):

- **Republish N stale games** — appears only while at least one game shows the
  amber badge. It runs the exact same publish flow, once per stale game.
- **Republish all (N)** — every published game you can access, stale or not.

Both cover **all** your projects, not just the ones the current filters show —
the confirmation dialog says so, and states how many games and roughly how long
(a publish re-exports the project, so budget ~20 seconds each).

The run happens **on the server, one game at a time**. A progress panel appears
under the header with a bar, a live per-game list (_queued · publishing… ·
republished · skipped · failed_), and who started it. Because the work is a
background job you can **leave the page** — come back and the panel re-attaches to
the run in progress. **Stop after this game** ends the run cleanly: the game being
published finishes (a half-written publish would half-register a game), and the
rest stay queued. Only the person who started the run, or an admin, can stop it.
Someone else's run shows you the games of projects you can open; the rest are a
count (_N more in projects you cannot open_).

Games that have their own desktop build are **skipped** with the reason shown,
never overwritten — so are games whose flow has validation errors (a bulk run
never overrides a refusal; publish those one at a time) — and a game that fails is reported in place while the run
carries on — one bad project can't strand the other twenty. A game with sounds still marked
draft is **republished**, and its row says **shipped with N draft sounds** (hover it for the
names). While a bulk run is
going, the per-project Publish buttons are disabled: publishes are deliberately
serialised, because a publish is the launcher's most memory-hungry operation.

A bulk run captures no feature pictures (the capture service plays one game at a time): each
game is republished with the pictures its project holds. Publish a game on its own to retake
them.

Only one bulk run exists at a time; a second admin pressing the button gets told
one is already going, and sees the same panel.

## The model (no repo, no build)

A game does **not** need rebuilding to change its art, layout, fonts, strings,
symbols, or math — those are all authoring data in R2. Game Maker leans on that:
it ships **one** prebuilt generic engine runtime and boots a specific game by
fetching that project's authoring data at load time. So:

- **Authoring stays in the existing online tools** (editor / atlas / fonts /
  symbols / localization). Game Maker neither replaces nor embeds them.
- **No desktop launcher** is involved (the desktop launcher remains only for the
  submodule-repo publishing path).
- **No per-game GitHub repo and no build** — publishing re-exports + re-registers
  data, it does not compile a bundle.

The standalone submodule-repo path (see
[`../design/games-deploy.md`](../design/games-deploy.md)) still exists for games
that outgrow this — those that need bespoke compiled code or pin a specific engine
version and ship on their own cadence. A project can start in Game Maker and
graduate later; its R2 authoring data carries over.

## Traps

- **A Hold and Win game plays plain lines (no coins, `PIC*` symbols).** — The project has no
  Game Config of its own, so the mock deals its base game as lines. Projects created before the
  scaffold seeded it (2026-10-01) can be in this state; Publish warns **⚠ dealt plain lines**. Open [Game Config](/docs/game-config), press
  **Save** (or **Reset to preset**), then **Publish**.
- **Hold and Win coins show only their value, no art (`[game-config] … no entry in the symbol
map`).** — The project's Symbols doc does not bind its coin and special symbols. Projects
  created before the scaffold seeded them (2026-10-01) have no such doc: ask an admin to
  **Rescaffold** the project in `/admin` (it writes the bindings only if the project has no
  symbols doc yet), or bind each symbol in [Symbols](/docs/symbols-state-machine); then **Publish**.
- **A game plays like its old kind after an admin changed its kind (an arcade game driven by a
  Book-of flow).** — Changing a project's kind in `/admin` does not change its flow or scenes. Ask
  an admin to **Rescaffold** it: it replaces the flow and the scenes when they belong to a kind
  of another family (a slot flow in an arcade project) with the project's kind's starters, and says
  so. The old versions are in [Invisible Flow](/docs/flow)'s and the Scene Editor's **History…**.
  A flow or layout of the project's own kind, or of another slot kind, is never replaced. Then
  **Publish**.
- **A pack project lacks something newer pack projects have.** — A project owns its copy of the pack
  starter's screens, components, timelines and flow. Ask an admin to **Rescaffold** it in `/admin`:
  each part nobody changed since the starter made it becomes the newest one, each part you changed
  stays as it is, and the message names those. The flow also stays when a screen you changed lacks a
  part the newest flow uses. The replaced flow and screens are in **History…**. Then **Publish**. Its
  Game Config, sounds, effects and pictures are not changed.

- **A save is refused as a conflict right after adding a coin overlay or a bonus mode.** — The tab was open
  before the add-on wrote the project's docs. Reload it (your unsaved edits in it are lost), redo
  them, and save.
- **A pots overlay token draws nothing.** — The token has no art bound in
  [Symbols](symbols-state-machine.md#pots-overlay-projects). The add-on binds placeholder art, and
  its report names any symbol it found none for; bind those by hand. A token added by hand in Game
  Config gets no art until you bind it, or run **Coin overlay parts…**.

- **"My edit isn't in the game."** — **Play ↗**, **Copy URL** and every player link boot the
  _published_ version, so anything saved since the last Publish is missing there by design. Check
  the edit with **Live ↗** (or the portal's Games card), then **Publish** to ship it.
- **No "Scenes edited since" note, yet players still get the old wording, sound or math.** — That
  note watches the scene layout only. Edits to Game Config, Win Text, strings, sounds, symbols and
  the flow are not tracked by it; if you changed any of them after the version shown, publish.
- **Live ↗ sits on "Fetching from R2…" for a minute or more.** — A live load rebuilds all of the
  project's data every time it opens, and a big project takes that long. Players never wait for
  it, because they read the frozen published version. Let it finish; if it ends on "This game
  could not load", press **Reload** — the retry usually picks up the rebuild already under way.
- **The engine's sample game (sample art, sample board) appears instead of yours.** — The game was
  opened without its launch parameters, most often from the list on the test server's own page
  (`games.invisiblewall.org`). Open it from here (**Play ↗** / **Live ↗**) or from the portal's
  **Games** section.
- **"This game could not load" on a link someone sent you.** — The link's read token (the `k=`
  value) is wrong, usually because the URL was retyped by hand, or the launcher was restarting
  for a moment. Reload once; if it stays, send the link from **Copy URL** instead of retyping it.

## Known limitations / TODOs

- **One shared runtime for every kind.** There is a single prebuilt engine bundle (its id is
  historically `lines`); it adapts to the win model the project's
  [Game Config](game-config.md) declares and stands payline-only surfaces down off-lines, so
  ways, cluster and scatter games play as themselves — once that config is **saved** (see
  _Making a ways game_ there). A kind that needs bespoke compiled code the shared bundle cannot
  carry would need a bundle of its own; none exists yet.
- **Reskin / template games, not yet fully custom behavior.** Background, scenery,
  HUD, free-spin intro/counter/outro, loading splash, board position/shape/spin
  feel, fonts, localized text, and per-instance prefab art are already driven by
  the online doc + R2 assets, so reskins and template-composed games work. Truly
  **novel** game behavior — the per-event animation timeline — is still per-game
  TypeScript; the declarative behavior-track format that unlocks it fully online
  is the **Phase 4** engine project (`tracks?: BehaviorTrack[]`, reserved but not
  built).
- **Per-game math is not authored here.** Symbols, paytable, paylines, win model, bet modes, reel
  strips and board size live in [Invisible Game Config](game-config.md); a project that never
  saves a config there runs the engine's compiled `lines` template, whatever its game type.
- **Match-3 and arcade publish to the test server only.** A match-3 game (either answer to **Who
  decides the result?**) and a free-play arcade game publish there, but neither can be built for a
  partner delivery (see _Publish can refuse_ above). Changing a match-3 answer later is Game
  Config's **Who decides the result**; the screens and Flow stay the ones the project was created
  with. There is no real-money arcade game.
- **A custom kind saved as `match3` before Match-3 was built in is hidden.** The built-in kind
  takes its place in every kind picker; the custom kind is never overwritten (the server log
  warns that it is hidden).
- **Publish needs a capability, not just the tool** — see **Access** above. Granting
  **Build & publish games** to `developer` / `pipelineTester` is an explicit act in
  `/admin → Roles`.
- **Mock RGS only.** Published games spin against the faithful-but-fake mock RGS
  on the Invisible Test Server (a fake balance per browser tab, resets on
  restart). This is a test/preview surface, not a real-money deploy. See
  [`test-server.md`](test-server.md).
- **The pots overlay is dealt on every host.** The test server's mock deals the overlay over a
  `lines` (Book-of games included), `ways`, `cluster`, `scatter` or Hold and Win game (a stepped
  board excepted). On a
  Hold and Win game a pot starts one of its own respin modes, or an approximate free spins (plain
  line spins on its board).
- **Pots overlay on a Hold and Win game:** a project created before 2026-10-09 (or a sample) already
  has its Pots screen, so the add-on only appends a Pot Meter for each new pot (`red_2`…) beside the
  existing ones; a plain one gets the Pots screen added. Arrange them in the
  [Scene Editor](invisible-editor.md). **Coins only** is not offered there: the game's own Hold and
  Win starts from its reels, so dropped coins alone would start nothing.
- **Only a Hold and Win mode with rules or a reels free spins can be added.** A wheel, a `none`
  mode or a respin mode with no rules is listed as **(not yet)**: nothing plays one yet.
- **A free spins is added only on a project with pots.** It is started only by a pot, never by a
  trigger, meter or buy tier.
- **A pot route needs a game whose base reels deal no Hold and Win symbols.** On a project whose
  base strips deal coins or other Hold and Win symbols, or on a stepped board, the overlay's pots
  are not dealt (the same limit as the older import), so a pot route there starts nothing.
- **Added free spins look like this game's free spins** unless the source has mode screens for
  them: a source's free-game screens that show by the free-game gate rather than as mode screens
  are not copied.
- **The coin overlay can only be added here.** Tuning and removing it are in
  [Game Config → Coin overlay](game-config.md#coin-overlay). The new-game checkbox never grafts
  the Flow; use **Coin overlay parts…** with the checkbox, or **＋ Add overlay steps** in
  Invisible Flow.
- **A published version freezes data, not the engine.** Every online game runs the live
  engine release; after an engine change that needs new game data, republish (the amber
  badge above is the prompt). Rolling a game back to an old version does not roll its engine
  back.
